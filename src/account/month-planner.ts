import { parseFormRequest } from '../form-request-engine';
import {
  addDays,
  asStop,
  homeZip,
  listVisits,
  localDay,
  moveLaterVisits,
  visitDays,
  weekday,
  type Visit,
} from './calendar';
import { listClients, type Client } from './clients';
import {
  blockProblems,
  blocksOn,
  listBlocks,
  type TimeBlock,
} from './schedule';
import type { Database } from './store';
import {
  DAY_END,
  DAY_START,
  driveMiles,
  driveMinutes,
  planDay,
  plannedProblems,
  toMinutes,
  toTime,
  type Stop,
} from './route';

/** Four whole weeks, so weekly, two-week and four-week patterns count evenly. */
export const PLAN_DAYS = 28;
/** Driving saved over those weeks before asking a client to change for good. */
export const WORTH_ASKING = 20;
const MOST_CHANGES = 12;
/** Keeps the work small and predictable, however full the calendar is. */
const MOST_CHECKS = 60_000;

export type Move = {
  id: number;
  clientId: number;
  client: string;
  /** The first visit it changes. This and later visits move together. */
  on: string;
  time: string;
  toDate: string;
  toTime: string;
  visits: number;
};
/** One client moving, or two trading places. Approved and saved as a whole. */
export type Step = {
  key: string;
  moves: Move[];
  savesMinutes: number;
  /** False when an earlier step has to be saved first. */
  ready: boolean;
  /** Days after these four weeks where the new pattern would clash. */
  clashes: string[];
};
export type MonthPlan = {
  now: { minutes: number; miles: number };
  proposed: { minutes: number; miles: number };
  steps: Step[];
  days: { date: string; before: Stop[]; after: Stop[] }[];
  /** Repeating bookings that were left alone, and why. */
  kept: { client: string; reason: string }[];
  /** Every client with a repeating booking, and whether their day may change. */
  people: {
    clientId: number;
    client: string;
    on: string;
    time: string;
    dayStays: boolean;
  }[];
  /** Days left out of the totals because an address has no ZIP code or town. */
  unknownDays: number;
};
type Item = Stop & { series: number | null; place: number };
type Series = {
  visit: Visit;
  client: Client;
  dates: string[];
  time: number;
};
type Choice = { dates: string[]; time: number };

/** Clients whose weekday is promised to them. Only an owner changes this. */
export const dayStays = ({ flexibility }: Pick<Client, 'flexibility'>) =>
  flexibility === 'fixed' || flexibility === 'day';

/** The Monday at least three days away, so clients get some notice. */
export function planStart(today: string) {
  const soonest = addDays(today, 3);
  return addDays(soonest, (8 - weekday(soonest)) % 7);
}

/**
 * Looks across every client's repeating visits for changes that cut driving:
 * one client moving, or two trading places. It takes the best one, then looks
 * again. It writes nothing, and can't promise that no better plan exists.
 */
export function planMonth(
  clients: Client[],
  visits: Visit[],
  blocks: TimeBlock[],
  from: string,
  home: string,
  locked: ReadonlySet<number> = new Set(),
): MonthPlan {
  const to = addDays(from, PLAN_DAYS - 1);
  const inside = visits.filter(({ on }) => on >= from && on <= to);
  const places: string[] = [home];
  const placeOf = (address: string) => {
    const known = places.indexOf(address);
    return known >= 0 ? known : places.push(address) - 1;
  };
  const days = new Map<string, Item[]>();
  for (let index = 0; index < PLAN_DAYS; index++)
    days.set(addDays(from, index), []);
  for (const visit of inside)
    days.get(visit.on)!.push({
      ...asStop(visit),
      series: visit.apple || visit.repeats === 'none' ? null : visit.id,
      place: placeOf(visit.address),
    });
  for (const list of days.values()) list.sort((a, b) => a.start - b.start);
  const drives = places.map((a, row) =>
    places.map((b, column) =>
      !home && (!row || !column) ? 0 : driveMinutes(a, b),
    ),
  );
  const drive = (a: number, b: number) => drives[a][b] ?? 0;
  const unclear = new Set(
    [...days]
      .filter(([, list]) => planDay(list, home).unknown)
      .map(([day]) => day),
  );

  const kept: MonthPlan['kept'] = [];
  const people = new Map<number, MonthPlan['people'][number]>();
  const movable: Series[] = [];
  const own = Map.groupBy(
    inside.filter((visit) => !visit.apple && visit.repeats !== 'none'),
    ({ id }) => id,
  );
  for (const [, list] of own) {
    const visit = list[0];
    const client = clients.find(({ id }) => id === visit.client_id);
    const dates = list.map(({ on }) => on);
    const reason = !client
      ? 'Not linked to a client profile.'
      : client.flexibility === 'fixed'
        ? 'Their day and time always stay the same.'
        : dates.some((day) => unclear.has(day))
          ? 'An address on one of these days has no ZIP code or town.'
          : // Moving a run would bring back a visit that was cancelled or moved.
            locked.has(visit.id) ||
              visitDays({ ...visit, starts_on: visit.on }, from, to).length !==
                dates.length
            ? 'One of their coming visits was already changed on its own.'
            : '';
    if (client && !people.has(client.id))
      people.set(client.id, {
        clientId: client.id,
        client: client.name,
        on: visit.on,
        time: visit.start_time,
        dayStays: dayStays(client),
      });
    if (reason) kept.push({ client: visit.client, reason });
    else
      movable.push({
        visit,
        client: client!,
        dates,
        time: toMinutes(visit.start_time),
      });
  }

  const loops = (list: Item[]) => {
    let sum = list.length ? drive(0, list[0].place) : 0;
    for (let index = 1; index < list.length; index++)
      sum += drive(list[index - 1].place, list[index].place);
    return list.length ? sum + drive(list.at(-1)!.place, 0) : 0;
  };
  /** The same rules the booking form applies, on whole numbers for speed. */
  const works = (list: Item[], day: string, item: Item) => {
    const end = item.start + item.minutes;
    if (item.start < DAY_START || end > DAY_END) return false;
    for (const other of list) {
      if (other === item) continue;
      if (other.start < end && other.start + other.minutes > item.start)
        return false;
    }
    const index = list.indexOf(item);
    const before = list[index - 1];
    const after = list[index + 1];
    if (
      before &&
      item.start - before.start - before.minutes <
        drive(before.place, item.place)
    )
      return false;
    if (after && after.start - end < drive(item.place, after.place))
      return false;
    if (!blocksOn(blocks, day).length) return true;
    const plan = planDay(
      list.map((stop) => (stop === item ? { ...stop, planned: true } : stop)),
      home,
    );
    return (
      !plannedProblems(plan).some(
        ({ problem }) => problem === 'overlap' || problem === 'tight',
      ) && !blockProblems(plan, blocks, day).length
    );
  };

  let checks = 0;
  type Change = { one: Series; to: Choice };
  /** What the days would look like, or null when a visit wouldn't fit. */
  const attempt = (changes: Change[]) => {
    const moving = new Set(changes.map(({ one }) => one.visit.id));
    const next = new Map<string, Item[]>();
    const list = (day: string) => {
      if (!next.has(day))
        next.set(
          day,
          days.get(day)!.filter(({ series }) => !moving.has(series!)),
        );
      return next.get(day)!;
    };
    const items: [string, Item][] = [];
    for (const { one, to: choice } of changes) {
      checks += choice.dates.length;
      for (const day of one.dates) list(day);
      for (const day of choice.dates) {
        if (!days.has(day) || unclear.has(day)) return null;
        const item = {
          ...asStop(one.visit),
          start: choice.time,
          series: one.visit.id,
          place: placeOf(one.visit.address),
        };
        list(day).push(item);
        items.push([day, item]);
      }
    }
    for (const day of next.values()) day.sort((a, b) => a.start - b.start);
    if (!items.every(([day, item]) => works(next.get(day)!, day, item)))
      return null;
    let saves = 0;
    for (const [day, after] of next)
      saves += loops(days.get(day)!) - loops(after);
    return { changes, next, saves };
  };
  type Attempt = NonNullable<ReturnType<typeof attempt>>;
  /** Asking two clients has to be worth twice as much as asking one. */
  const worth = ({ changes, saves }: Attempt) => saves / changes.length;
  /** On a tie, the change closest to today's time wins. */
  const shift = ({ changes }: Attempt) =>
    changes.reduce(
      (sum, { one, to: { time } }) => sum + Math.abs(time - one.time),
      0,
    );
  const better = (next: Attempt | null, top: Attempt | null) =>
    next &&
    worth(next) >= WORTH_ASKING &&
    (!top ||
      worth(next) > worth(top) ||
      (worth(next) === worth(top) && shift(next) < shift(top)))
      ? next
      : top;

  /** The run's dates if its first visit in these weeks were on this day. */
  const datesFrom = ({ visit, dates }: Series, start: string) => {
    const moved = visitDays({ ...visit, starts_on: start }, start, to);
    return moved.length === dates.length ? moved : null;
  };
  const respects = ({ client, dates, time }: Series, choice: Choice) =>
    (client.flexibility !== 'day' ||
      weekday(choice.dates[0]) === weekday(dates[0])) &&
    (client.flexibility !== 'time' || choice.time === time);
  const choices = (one: Series) => {
    const { visit, client } = one;
    const at = placeOf(visit.address);
    const monday = addDays(one.dates[0], -((weekday(one.dates[0]) + 6) % 7));
    const starts =
      client.flexibility === 'day'
        ? [one.dates[0]]
        : [0, 1, 2, 3, 4].map((index) => addDays(monday, index));
    return starts.flatMap((start) => {
      const dates = datesFrom(one, start);
      if (!dates) return [];
      const times = new Set([one.time]);
      if (client.flexibility !== 'time') {
        times.add(toMinutes(client.preferred_time || '09:00'));
        for (const day of dates)
          for (const item of days.get(day) ?? []) {
            if (item.series === visit.id) continue;
            const trip = drive(item.place, at);
            times.add(Math.ceil((item.start + item.minutes + trip) / 15) * 15);
            times.add(
              Math.floor((item.start - trip - visit.minutes) / 15) * 15,
            );
          }
      }
      return [...times]
        .filter((time) => start !== one.dates[0] || time !== one.time)
        .map((time) => ({ dates, time }));
    });
  };
  /** Two clients swapping places, which a full calendar often needs. */
  const trade = (a: Series, b: Series) => {
    const [first, second] = [
      datesFrom(a, b.dates[0]),
      datesFrom(b, a.dates[0]),
    ];
    if (!first || !second) return null;
    const toA = { dates: first, time: b.time };
    const toB = { dates: second, time: a.time };
    return respects(a, toA) && respects(b, toB)
      ? attempt([
          { one: a, to: toA },
          { one: b, to: toB },
        ])
      : null;
  };

  const original = new Map(days);
  const steps: Step[] = [];
  const accepted: Change[][] = [];
  // Each client is asked at most once, so every step still works when it's reached.
  const open = new Set(movable);
  while (checks < MOST_CHECKS && movable.length - open.size < MOST_CHANGES) {
    let top: Attempt | null = null;
    const left = [...open];
    for (const [index, one] of left.entries()) {
      for (const choice of choices(one))
        top = better(attempt([{ one, to: choice }]), top);
      for (const other of left.slice(index + 1))
        top = better(trade(one, other), top);
    }
    if (!top) break;
    const moves = top.changes.map(({ one, to: { dates, time } }) => ({
      id: one.visit.id,
      clientId: one.client.id,
      client: one.visit.client,
      on: one.dates[0],
      time: toTime(one.time),
      toDate: dates[0],
      toTime: toTime(time),
      visits: dates.length,
    }));
    steps.push({
      key: moves
        .map((move) =>
          [move.id, move.on, move.time, move.toDate, move.toTime].join('_'),
        )
        .join('.'),
      moves,
      savesMinutes: top.saves,
      ready: true,
      clashes: [],
    });
    accepted.push(top.changes);
    for (const [day, list] of top.next) days.set(day, list);
    for (const { one } of top.changes) open.delete(one);
  }
  // A step is ready when it also works on today's calendar without the others.
  const proposed = new Map(days);
  for (const [day, list] of original) days.set(day, list);
  steps.forEach((step, index) => {
    step.ready = !!attempt(accepted[index]);
    step.clashes = laterClashes(step, visits, blocks, addDays(to, 1), home);
  });

  const total = (source: Map<string, Item[]>) => {
    let minutes = 0;
    let miles = 0;
    for (const [day, list] of source) {
      if (unclear.has(day) || !list.length) continue;
      const plan = planDay(list, home);
      minutes += plan.driving;
      const route = plan.stops.map(({ address }) => address);
      if (home) (route.unshift(home), route.push(home));
      for (let index = 1; index < route.length; index++)
        miles += driveMiles(route[index - 1], route[index]) ?? 0;
    }
    return { minutes, miles };
  };
  return {
    now: total(original),
    proposed: total(proposed),
    steps,
    days: [...proposed]
      .filter(([day, list]) => list !== original.get(day))
      .map(([date, after]) => ({ date, before: original.get(date)!, after })),
    kept,
    people: [...people.values()],
    unknownDays: unclear.size,
  };
}

/** How far past the four weeks a new pattern is checked. */
export const LOOK_AHEAD = 90;
function laterClashes(
  { moves }: Pick<Step, 'moves'>,
  visits: Visit[],
  blocks: TimeBlock[],
  from: string,
  home: string,
) {
  const to = addDays(from, LOOK_AHEAD - 1);
  const ids = new Set(moves.map(({ id }) => id));
  const others = Map.groupBy(
    visits.filter((visit) => visit.apple || !ids.has(visit.id)),
    ({ on }) => on,
  );
  const added = new Map<string, Stop[]>();
  for (const move of moves) {
    const visit = visits.find(({ id, apple }) => id === move.id && !apple)!;
    for (const day of visitDays({ ...visit, starts_on: move.toDate }, from, to))
      added.set(day, [
        ...(added.get(day) ?? []),
        { ...asStop(visit), start: toMinutes(move.toTime), planned: true },
      ]);
  }
  return [...added]
    .filter(([day, stops]) => {
      const plan = planDay(
        [...(others.get(day) ?? []).map(asStop), ...stops],
        home,
      );
      return (
        plannedProblems(plan).some(
          ({ problem }) => problem === 'overlap' || problem === 'tight',
        ) || blockProblems(plan, blocks, day).length > 0
      );
    })
    .map(([day]) => day)
    .sort();
}

export async function loadMonthPlan(db: Database, today: string) {
  const from = planStart(today);
  const to = addDays(from, PLAN_DAYS + LOOK_AHEAD - 1);
  const [clients, visits, blocks, home, skipped] = await Promise.all([
    listClients(db),
    listVisits(db, from, to),
    listBlocks(db, from, to),
    homeZip(db),
    db
      .prepare(
        'SELECT DISTINCT cleaning_id FROM skipped_visits WHERE visit_on >= ?',
      )
      .bind(from)
      .all<{ cleaning_id: number }>(),
  ]);
  const locked = new Set(skipped.results.map((row) => row.cleaning_id));
  return {
    from,
    to: addDays(from, PLAN_DAYS - 1),
    plan: planMonth(clients, visits, blocks, from, home, locked),
    find: (move: Move) =>
      visits.find((visit) => visit.id === move.id && visit.on === move.on)!,
  };
}

export type Approval =
  | { outcome: 'done'; notice: 'saved' | 'stays' | 'opened' }
  | { outcome: 'changed' }
  | { outcome: 'refused'; status: number };

/**
 * Saves one step the owner approved, or whether a client's day may change. The
 * plan is worked out again first, and only a step still in it is saved.
 */
export async function changePlan(
  db: Database,
  personId: number,
  request: Request,
  now = Date.now(),
): Promise<Approval> {
  if (request.method !== 'POST') return { outcome: 'refused', status: 405 };
  if (request.headers.get('origin') !== new URL(request.url).origin)
    return { outcome: 'refused', status: 403 };
  const parsed = await parseFormRequest(request, {
    maxBytes: 2000,
    trapField: 'faxNumber',
    repeatableFields: new Set(),
    multilineFields: new Set(),
  });
  if (!parsed.ok) return { outcome: 'refused', status: parsed.status };
  const { plan, find } = await loadMonthPlan(db, localDay(now));
  const choice = parsed.data.get('day');
  if (choice === 'stays' || choice === 'opened') {
    const person = plan.people.find(
      ({ clientId }) => String(clientId) === parsed.data.get('clientId'),
    );
    if (!person) return { outcome: 'changed' };
    // Only the day is decided here; whether the time may change is kept as it was.
    await db
      .prepare(
        choice === 'stays'
          ? `UPDATE clients SET flexibility = CASE flexibility WHEN 'time' THEN 'fixed'
               WHEN 'flexible' THEN 'day' ELSE flexibility END,
               preferred_day = ?1, updated_by = ?2, updated_at = ?3 WHERE id = ?4`
          : `UPDATE clients SET flexibility = CASE flexibility WHEN 'fixed' THEN 'time'
               WHEN 'day' THEN 'flexible' ELSE flexibility END,
               preferred_day = ?1, updated_by = ?2, updated_at = ?3 WHERE id = ?4`,
      )
      .bind(weekday(person.on), personId, now, person.clientId)
      .run();
    return { outcome: 'done', notice: choice };
  }
  const step = plan.steps.find(({ key }) => key === parsed.data.get('step'));
  if (!step?.ready || step.clashes.length) return { outcome: 'changed' };
  await db.batch(
    step.moves.flatMap((move) => [
      db
        .prepare(
          'UPDATE clients SET preferred_day = ?, preferred_time = ? WHERE id = ?',
        )
        .bind(weekday(move.toDate), move.toTime, move.clientId),
      ...moveLaterVisits(
        db,
        personId,
        find(move),
        { date: move.toDate, time: move.toTime },
        now,
      ),
    ]),
  );
  return { outcome: 'done', notice: 'saved' };
}
