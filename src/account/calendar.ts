import { parseFormRequest } from '../form-request-engine';
import {
  validateFields,
  validCalendarDate,
  validPhone,
  type StringRule,
} from '../form-schema';
import { HOME_BASE } from '../consts';
import { appleClientName, appleVisits } from './apple';
import type { FeedEvent } from '../calendar-feed';
import {
  openSlots,
  planDay,
  plannedProblems,
  span,
  toMinutes,
  toTime,
  WORTH_MOVING,
  zipOf,
  type DayPlan,
  type Stop,
} from './route';
import type { Database } from './store';
import { findClient, type Client } from './clients';
import { blockProblems, listBlocks } from './schedule';
import { getImportDraft, importRowClaim } from './planner-import';

const DAY_MS = 86_400_000;
export const TIME_ZONE = 'America/Chicago';
export const REPEATS = [
  ['none', 'Just once'],
  ['weekly', 'Every week'],
  ['every-2-weeks', 'Every 2 weeks'],
  ['every-4-weeks', 'Every 4 weeks'],
  ['monthly', 'Monthly, same weekday'],
] as const;
const STEP_DAYS: Record<string, number> = {
  weekly: 7,
  'every-2-weeks': 14,
  'every-4-weeks': 28,
};
const DAY_NAMES = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
];
export const DURATIONS = Array.from(
  { length: 24 },
  (_, index) => (index + 1) * 30,
);

export type Cleaning = {
  id: number;
  client: string;
  phone: string;
  address: string;
  notes: string;
  starts_on: string;
  start_time: string;
  minutes: number;
  repeats: string;
  repeats_until: string | null;
  client_id?: number | null;
  rate_cents?: number;
};
/** Visits read from Apple have no record here, so they can't be opened or changed. */
export type Visit = Cleaning & {
  on: string;
  apple?: boolean;
  appleEvent?: FeedEvent;
  completed?: boolean;
};
export type Fields = Record<
  | 'client'
  | 'phone'
  | 'address'
  | 'notes'
  | 'date'
  | 'time'
  | 'minutes'
  | 'repeats'
  | 'until',
  string
>;

const number = (day: string) => Date.parse(`${day}T00:00:00Z`) / DAY_MS;
const text = (day: number) => new Date(day * DAY_MS).toISOString().slice(0, 10);
export const addDays = (day: string, count: number) =>
  text(number(day) + count);
export const weekday = (day: string) => (((number(day) + 4) % 7) + 7) % 7;
export const localDay = (now = Date.now()) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: TIME_ZONE }).format(now);
export const validDay = (day: string) =>
  validCalendarDate(day) && day >= '2020-01-01' && day <= '2099-12-31';

/** The same weekday of a month: "second Tuesday", with a fifth meaning the last. */
function monthlyVisit(start: string, month: string) {
  const place = Math.ceil(Number(start.slice(8)) / 7);
  const first = `${month}-01`;
  const day =
    number(first) +
    ((weekday(start) - weekday(first) + 7) % 7) +
    (place - 1) * 7;
  return text(day).startsWith(month) ? text(day) : text(day - 7);
}
export function nextMonth(month: string, count = 1) {
  const [year, index] = month.split('-').map(Number);
  return new Date(Date.UTC(year, index - 1 + count, 1))
    .toISOString()
    .slice(0, 7);
}

/** Every day a cleaning falls on between two days, both included. */
export function visitDays(
  cleaning: Pick<Cleaning, 'starts_on' | 'repeats' | 'repeats_until'>,
  from: string,
  to: string,
) {
  const start = cleaning.starts_on;
  const last =
    cleaning.repeats_until && cleaning.repeats_until < to
      ? cleaning.repeats_until
      : to;
  const days: string[] = [];
  if (cleaning.repeats === 'none')
    return start >= from && start <= to ? [start] : [];
  const step = STEP_DAYS[cleaning.repeats];
  if (step) {
    const skip = Math.max(0, Math.ceil((number(from) - number(start)) / step));
    for (
      let day = number(start) + skip * step;
      day <= number(last);
      day += step
    )
      days.push(text(day));
    return days;
  }
  let month = (from > start ? from : start).slice(0, 7);
  for (; month <= last.slice(0, 7); month = nextMonth(month)) {
    const day = monthlyVisit(start, month);
    if (day >= start && day >= from && day <= last) days.push(day);
  }
  return days;
}

const COLUMNS =
  'id, client, phone, address, notes, starts_on, start_time, minutes, repeats, repeats_until, client_id, rate_cents';

export async function listVisits(
  db: Database,
  from: string,
  to: string,
  feed?: FeedEvent[],
): Promise<Visit[]> {
  const [apple, cleanings, skipped, completed, regulars] = await Promise.all([
    feed
      ? feed.filter((event) => event.on >= from && event.on <= to)
      : appleVisits(db, TIME_ZONE, from, to),
    db
      .prepare(
        `SELECT ${COLUMNS} FROM cleanings WHERE starts_on <= ?2
         AND (repeats_until IS NULL OR repeats_until >= ?1)
         AND (repeats != 'none' OR starts_on >= ?1)`,
      )
      .bind(from, to)
      .all<Cleaning>(),
    db
      .prepare(
        'SELECT cleaning_id, visit_on FROM skipped_visits WHERE visit_on BETWEEN ? AND ?',
      )
      .bind(from, to)
      .all<{ cleaning_id: number; visit_on: string }>(),
    db
      .prepare(
        'SELECT cleaning_id,visit_on FROM visit_completion WHERE visit_on BETWEEN ? AND ?',
      )
      .bind(from, to)
      .all<{ cleaning_id: number; visit_on: string }>(),
    db
      .prepare(
        'SELECT title, starts_on, start_time, repeats, repeats_until FROM apple_regulars',
      )
      .all<
        Pick<
          Cleaning,
          'starts_on' | 'start_time' | 'repeats' | 'repeats_until'
        > & { title: string }
      >(),
  ]);
  const gone = new Set(
    skipped.results.map((row) => `${row.cleaning_id} ${row.visit_on}`),
  );
  const done = new Set(
    completed.results.map((row) => `${row.cleaning_id} ${row.visit_on}`),
  );
  const own: Visit[] = cleanings.results
    .flatMap((cleaning) =>
      visitDays(cleaning, from, to).map((on) => ({
        ...cleaning,
        on,
        completed: done.has(`${cleaning.id} ${on}`),
      })),
    )
    .filter(({ id, on }) => !gone.has(`${id} ${on}`));
  // The same visit written in both places is shown once, as the one kept here.
  const key = (visit: { on: string; start_time: string; client: string }) =>
    `${visit.on} ${visit.start_time} ${visit.client.toLowerCase()}`;
  const kept = new Set(own.map(key));
  // Apple's copies of a regular now kept here, only on the days that were brought in.
  const here = new Set(
    regulars.results.flatMap((regular) =>
      visitDays(regular, from, to).map(
        (on) => `${on} ${regular.start_time} ${regular.title}`,
      ),
    ),
  );
  const read = apple
    .filter(
      ({ on, time, title }) =>
        !here.has(`${on} ${time} ${title.trim().toLowerCase()}`) &&
        !kept.has(
          key({ on, start_time: time, client: title || 'Apple event' }),
        ),
    )
    .map((event) => ({
      id: 0,
      client: appleClientName(event.title) || event.title || 'Apple event',
      phone: '',
      address: event.place,
      notes: '',
      starts_on: event.on,
      start_time: event.time,
      minutes: event.minutes,
      repeats: 'none',
      repeats_until: null,
      on: event.on,
      apple: true,
      appleEvent: event,
    }));
  return [...own, ...read].sort((a, b) =>
    `${a.on} ${a.start_time} ${a.client}`.localeCompare(
      `${b.on} ${b.start_time} ${b.client}`,
    ),
  );
}

/** One visit, only if it is really on the calendar that day. */
export async function findVisit(
  db: Database,
  id: string | null,
  on: string | null,
): Promise<Visit | null> {
  if (!/^\d{1,15}$/.test(id ?? '') || !on || !validDay(on)) return null;
  const cleaning = await db
    .prepare(
      `SELECT ${COLUMNS} FROM cleanings WHERE id = ?1 AND NOT EXISTS (
         SELECT 1 FROM skipped_visits WHERE cleaning_id = ?1 AND visit_on = ?2
       )`,
    )
    .bind(Number(id), on)
    .first<Cleaning>();
  if (!cleaning || !visitDays(cleaning, on, on).length) return null;
  const completed = await db
    .prepare(
      'SELECT cleaning_id FROM visit_completion WHERE cleaning_id = ? AND visit_on = ?',
    )
    .bind(cleaning.id, on)
    .first();
  return { ...cleaning, on, completed: !!completed };
}

export const visitFields = (visit: Visit): Fields => ({
  client: visit.client,
  phone: visit.phone,
  address: visit.address,
  notes: visit.notes,
  date: visit.on,
  time: visit.start_time,
  minutes: String(visit.minutes),
  repeats: visit.repeats,
  until: visit.repeats_until ?? '',
});
export const emptyFields = (date: string): Fields => ({
  client: '',
  phone: '',
  address: '',
  notes: '',
  date,
  time: '09:00',
  minutes: '180',
  repeats: 'none',
  until: '',
});

const RULES: Record<keyof Fields, StringRule> = {
  client: { min: 1, max: 100 },
  phone: { max: 40, validate: (value) => !value || validPhone(value, 40) },
  address: { max: 250 },
  notes: { max: 1000 },
  date: { validate: validDay },
  time: { pattern: /^([01]\d|2[0-3]):[0-5]\d$/ },
  minutes: { allowed: new Set(DURATIONS.map(String)) },
  repeats: { allowed: new Set(REPEATS.map(([value]) => value)) },
  until: { validate: (value) => !value || validDay(value) },
};
export const PROBLEMS: Record<keyof Fields, string> = {
  client: 'Add a name.',
  phone: 'Check the phone number, or leave it empty.',
  address: 'Use 250 characters or fewer.',
  notes: 'Use 1,000 characters or fewer.',
  date: 'Choose a date.',
  time: 'Choose a start time.',
  minutes: 'Choose how long it takes.',
  repeats: 'Choose how often it repeats.',
  until: 'Choose a last day on or after the first visit.',
};

export type Offer = {
  date: string;
  time: string;
  added: number;
  near: string;
  known: boolean;
};
export type Fit = {
  plan: DayPlan;
  problems: string[];
  /** Set when somewhere else saves enough driving to be worth a look. */
  tip: string;
  sameDay: Offer[];
  otherDays: Offer[];
};
export type ChangeResult =
  | {
      outcome: 'plan';
      fields: Fields;
      fit: Fit;
      held: boolean;
      later: boolean;
      clientId?: string;
      draft?: string;
      row?: string;
    }
  | { outcome: 'done'; notice: string; day: string }
  | { outcome: 'refused'; status: number }
  | { outcome: 'missing' }
  | {
      outcome: 'check';
      fields: Fields;
      problems: (keyof Fields)[];
      later: boolean;
      clientId?: string;
      draft?: string;
      row?: string;
    };

export const asStop = (visit: Visit): Stop => ({
  client: visit.client,
  address: visit.address,
  start: toMinutes(visit.start_time),
  minutes: visit.minutes,
  apple: visit.apple,
  appleEvent: visit.appleEvent,
  href: visit.apple
    ? undefined
    : `/calendar/edit?id=${visit.id}&on=${visit.on}`,
});

/** Where the day starts: the map's starting landmark unless an owner chose another ZIP. */
export async function homeZip(db: Database) {
  const row = await db
    .prepare('SELECT home_zip FROM planner WHERE id = 1')
    .first<{ home_zip: string }>();
  return row?.home_zip ?? HOME_BASE.name;
}

/** Remembers where the day starts. Only a ZIP code is accepted; blank goes back to home base. */
export async function saveHomeZip(
  db: Database,
  request: Request,
): Promise<'saved' | 'unknown' | number> {
  if (request.headers.get('origin') !== new URL(request.url).origin) return 403;
  const parsed = await parseFormRequest(request, {
    maxBytes: 2_000,
    trapField: 'faxNumber',
    repeatableFields: new Set(),
    multilineFields: new Set(),
  });
  if (!parsed.ok) return parsed.status;
  const zip = String(parsed.data.get('home') ?? '').trim();
  if (zip && (!/^\d{5}$/.test(zip) || !zipOf(zip))) return 'unknown';
  await (
    zip
      ? db
          .prepare(
            'INSERT OR REPLACE INTO planner (id, home_zip) VALUES (1, ?)',
          )
          .bind(zip)
      : db.prepare('DELETE FROM planner')
  ).run();
  return 'saved';
}

/** How a visit sits in its day, what it clashes with later, and better places for it. */
export async function fitVisit(
  db: Database,
  fields: Fields,
  isReplaced: (visit: Visit) => boolean = () => false,
  today = localDay(),
  profile?: Client | null,
): Promise<Fit> {
  const { date } = fields;
  const last = addDays(date, 90);
  const since = addDays(date, -7) > today ? addDays(date, -7) : today;
  const from = since < date ? since : date;
  const home = await homeZip(db);
  const blocks = await listBlocks(db, from, last);
  const byDay = Map.groupBy(
    (await listVisits(db, from, last)).filter((visit) => !isReplaced(visit)),
    ({ on }) => on,
  );
  const stops = (day: string) => (byDay.get(day) ?? []).map(asStop);
  const planned: Stop = {
    client: fields.client,
    address: fields.address,
    start: toMinutes(fields.time),
    minutes: Number(fields.minutes),
    planned: true,
  };
  const plan = planDay([...stops(date), planned], home);
  const problems = [
    ...plannedProblems(plan).map(({ message }) => message),
    ...blockProblems(plan, blocks, date),
  ];
  if (planned.start < 480 || planned.start + planned.minutes > 1080)
    problems.push('This falls outside your 8 AM to 6 PM working day.');
  if (planned.start + planned.minutes > 1440)
    problems.push('A cleaning must finish on the day it starts.');
  const later = visitDays(
    {
      starts_on: date,
      repeats: fields.repeats,
      repeats_until: fields.until || null,
    },
    addDays(date, 1),
    last,
  ).filter(
    (day) =>
      plannedProblems(planDay([...stops(day), planned], home)).some(
        ({ problem }) => problem === 'overlap' || problem === 'tight',
      ) ||
      blockProblems(planDay([...stops(day), planned], home), blocks, day)
        .length > 0,
  );
  if (later.length)
    problems.push(
      `It also clashes on ${later.slice(0, 3).map(longDay).join('; ')}${later.length > 3 ? ` and ${later.length - 3} more` : ''}.`,
    );

  const others = planDay(stops(date), home);
  // What this visit adds to the day as entered; null while an address is missing.
  const added =
    plan.unknown || others.unknown ? null : plan.driving - others.driving;
  const offers = (day: string): Offer[] =>
    openSlots(stops(day), planned, home)
      .filter(
        (slot) =>
          !blockProblems(
            planDay([...stops(day), { ...planned, start: slot.start }], home),
            blocks,
            day,
          ).length &&
          (!profile ||
            profile.flexibility === 'flexible' ||
            (profile.flexibility === 'day' &&
              weekday(day) === (profile.preferred_day ?? weekday(date))) ||
            (profile.flexibility === 'time' &&
              toTime(slot.start) === (profile.preferred_time || fields.time)) ||
            (profile.flexibility === 'fixed' &&
              weekday(day) === (profile.preferred_day ?? weekday(date)) &&
              toTime(slot.start) === (profile.preferred_time || fields.time))),
      )
      .map(({ start, added, near, known }) => ({
        date: day,
        time: toTime(start),
        added,
        near,
        known,
      }));
  // A visit that already works is only worth moving for less driving.
  const saves = (offer: Offer) =>
    offer.known && added !== null ? added - offer.added : 0;
  const better = (offer: Offer) =>
    problems.length > 0 || saves(offer) >= WORTH_MOVING;
  const sameDay = offers(date)
    .filter((offer) => offer.time !== fields.time && better(offer))
    .slice(0, 3);
  // Other days only when the address is known and she is already close by.
  const otherDays = [...byDay.keys()]
    .filter(
      (day) =>
        day !== date &&
        day >= today &&
        day <= addDays(date, 21) &&
        !byDay.get(day)!.some(({ client }) => client === fields.client),
    )
    .flatMap((day) => offers(day).slice(0, 1))
    .filter((offer) => offer.known && better(offer))
    .sort((a, b) => a.added - b.added || a.date.localeCompare(b.date))
    .slice(0, 3);
  const most = Math.max(0, ...[...sameDay, ...otherDays].map(saves));
  const tip = problems.length
    ? ''
    : most < WORTH_MOVING
      ? ''
      : others.stops.length
        ? `This works, but another time saves about ${span(most)} of driving.`
        : `That’s a trip just for ${fields.client}. Another day you’re nearby saves about ${span(most)} of driving.`;
  return { plan, problems, tip, sameDay, otherDays };
}

/** Says so when a change leaves the weekday an owner promised a client. */
export function promiseProblems(
  profile: Client | null | undefined,
  visit: Visit,
  date: string,
) {
  if (!profile || !['fixed', 'day'].includes(profile.flexibility)) return [];
  const day = profile.preferred_day ?? weekday(visit.on);
  return weekday(date) === day || weekday(date) === weekday(visit.on)
    ? []
    : [`${profile.name} is set to always stay on ${DAY_NAMES[day]}s.`];
}

/** How a changed visit fits, leaving out the visits it would replace. */
export async function fitChange(
  db: Database,
  visit: Visit | null,
  fields: Fields,
  onlyThis: boolean,
  profile?: Client | null,
  today = localDay(),
): Promise<Fit> {
  const fit = await fitVisit(
    db,
    onlyThis ? { ...fields, repeats: 'none', until: '' } : fields,
    (other) =>
      !!visit &&
      other.id === visit.id &&
      (onlyThis ? other.on === visit.on : other.on >= visit.on),
    today,
    profile,
  );
  if (visit)
    fit.problems.unshift(...promiseProblems(profile, visit, fields.date));
  return fit;
}

export async function knownClients(db: Database) {
  const { results } = await db
    .prepare(
      'SELECT client FROM cleanings GROUP BY client COLLATE NOCASE ORDER BY client COLLATE NOCASE LIMIT 500',
    )
    .all<{ client: string }>();
  return results.map(({ client }) => client);
}

/** Moves a visit and every later one to a new day and time; earlier ones stay. */
export function moveLaterVisits(
  db: Database,
  personId: number,
  visit: Visit,
  to: { date: string; time: string },
  now: number,
) {
  if (visit.on === visit.starts_on)
    return [
      db
        .prepare(
          `UPDATE cleanings SET starts_on = ?, start_time = ?, updated_by = ?, updated_at = ?
           WHERE id = ?`,
        )
        .bind(to.date, to.time, personId, now, visit.id),
    ];
  return [
    db
      .prepare(
        `INSERT INTO cleanings (client, phone, address, notes, starts_on, start_time, minutes,
           repeats, repeats_until, updated_by, updated_at, created_at, client_id, rate_cents)
         SELECT client, phone, address, notes, ?, ?, minutes,
           repeats, repeats_until, ?, ?, ?, client_id, rate_cents
         FROM cleanings WHERE id = ?`,
      )
      .bind(to.date, to.time, personId, now, now, visit.id),
    db
      .prepare('UPDATE cleanings SET repeats_until = ? WHERE id = ?')
      .bind(addDays(visit.on, -1), visit.id),
  ];
}

/** Saves or removes one visit, or that visit and every later one. */
export async function changeCalendar(
  db: Database,
  personId: number,
  request: Request,
  now = Date.now(),
): Promise<ChangeResult> {
  if (request.headers.get('origin') !== new URL(request.url).origin)
    return { outcome: 'refused', status: 403 };
  const parsed = await parseFormRequest(request, {
    maxBytes: 30_000,
    trapField: 'faxNumber',
    repeatableFields: new Set(),
    multilineFields: new Set(['notes']),
  });
  if (!parsed.ok) return { outcome: 'refused', status: parsed.status };
  const value = (name: string) => String(parsed.data.get(name) ?? '').trim();

  const id = value('id');
  const draftToken = value('draft');
  const draftRow = value('row');
  if (draftToken || draftRow) {
    const draft = await getImportDraft(db, personId, draftToken, now);
    if (
      id ||
      !/^\d{1,2}$/.test(draftRow) ||
      !draft?.rows[Number(draftRow)] ||
      draft.claimed.includes(Number(draftRow))
    )
      return { outcome: 'refused', status: 409 };
  }
  const visit = id ? await findVisit(db, id, value('on')) : null;
  if (id && !visit) return { outcome: 'missing' };
  if (value('do') === 'complete' || value('do') === 'reopen') {
    if (!visit || visit.on > localDay(now))
      return { outcome: 'refused', status: 400 };
    await (
      value('do') === 'complete'
        ? db
            .prepare(
              'INSERT OR REPLACE INTO visit_completion (cleaning_id,visit_on,completed_at,updated_by) VALUES (?,?,?,?)',
            )
            .bind(visit.id, visit.on, now, personId)
        : db
            .prepare(
              'DELETE FROM visit_completion WHERE cleaning_id = ? AND visit_on = ?',
            )
            .bind(visit.id, visit.on)
    ).run();
    return { outcome: 'done', notice: 'updated', day: visit.on };
  }
  const repeating = !!visit && visit.repeats !== 'none';
  const later = value('scope') === 'later';
  const onlyThis = repeating && !later;
  // From its first visit, "this and later" is simply the whole cleaning.
  const whole = !!visit && !onlyThis && visit.on === visit.starts_on;
  const skip = () =>
    db
      .prepare(
        'INSERT INTO skipped_visits (cleaning_id, visit_on) VALUES (?, ?)',
      )
      .bind(visit!.id, visit!.on);
  const endBefore = () =>
    db
      .prepare(
        'UPDATE cleanings SET repeats_until = ?, updated_by = ?, updated_at = ? WHERE id = ?',
      )
      .bind(addDays(visit!.on, -1), personId, now, visit!.id);

  if (value('do') === 'remove') {
    if (!visit) return { outcome: 'missing' };
    await db.batch(
      onlyThis
        ? [skip()]
        : whole
          ? [db.prepare('DELETE FROM cleanings WHERE id = ?').bind(visit.id)]
          : [endBefore()],
    );
    return { outcome: 'done', notice: 'removed', day: visit.on };
  }

  const fields = Object.fromEntries(
    Object.keys(RULES).map((name) => [name, value(name)]),
  ) as Fields;
  // The form always sends its choice; an empty one removes the link.
  const profileId = parsed.data.has('clientId')
    ? value('clientId')
    : String(visit?.client_id ?? '');
  const profile = profileId ? await findClient(db, profileId) : null;
  if (
    profileId &&
    (!profile || (!profile.active && profile.id !== visit?.client_id))
  )
    return { outcome: 'refused', status: 400 };
  // A tapped suggestion carries its own day and time.
  const [, day, time] = /^(\S+) (\S+)$/.exec(value('use')) ?? [];
  if (day) Object.assign(fields, { date: day, time });
  // Choosing "later" after a look at one visit must not end the whole pattern.
  const shown = () =>
    onlyThis
      ? {
          ...fields,
          repeats: visit!.repeats,
          until: visit!.repeats_until ?? '',
        }
      : fields;
  if (onlyThis) fields.repeats = 'none';
  if (fields.repeats === 'none') fields.until = '';
  const problems = validateFields(fields, RULES) as (keyof Fields)[];
  if (
    !problems.includes('time') &&
    toMinutes(fields.time) + Number(fields.minutes) > 1440 &&
    !problems.includes('minutes')
  )
    problems.push('minutes');
  if (fields.until && fields.until < fields.date && !problems.includes('until'))
    problems.push('until');
  if (problems.length)
    return {
      outcome: 'check',
      fields: shown(),
      problems,
      later,
      clientId: profileId,
      draft: draftToken,
      row: draftRow,
    };
  if (profile && !fields.phone && !fields.address)
    Object.assign(fields, { phone: profile.phone, address: profile.address });
  if (!visit && !fields.address && !fields.phone) {
    const known = await db
      .prepare(
        `SELECT address, phone FROM cleanings WHERE client = ? COLLATE NOCASE
         ORDER BY updated_at DESC, id DESC LIMIT 1`,
      )
      .bind(fields.client)
      .first<Pick<Cleaning, 'address' | 'phone'>>();
    if (known) Object.assign(fields, known);
  }
  if (value('do') !== 'anyway') {
    const fit = await fitChange(
      db,
      visit,
      fields,
      onlyThis,
      profile,
      localDay(now),
    );
    const asked = value('do') !== 'save';
    // Fixing a phone number or note shouldn't reopen the question of when to go.
    const before = visit && visitFields(visit);
    const moved =
      !before ||
      (['address', 'date', 'time', 'minutes'] as const).some(
        (name) => fields[name] !== before[name],
      );
    if (asked || fit.problems.length || (moved && fit.tip))
      return {
        outcome: 'plan',
        fields: shown(),
        fit,
        held: !asked,
        later,
        clientId: profileId,
        draft: draftToken,
        row: draftRow,
      };
  }

  const values = [
    fields.client,
    fields.phone,
    fields.address,
    fields.notes,
    fields.date,
    fields.time,
    Number(fields.minutes),
    fields.repeats,
    fields.until || null,
    personId,
    now,
  ];
  const clientId = profile?.id ?? null;
  // Editing a profile never rewrites a booked rate; linking another client does.
  const rate =
    visit && (visit.client_id ?? null) === clientId
      ? (visit.rate_cents ?? 0)
      : (profile?.rate_cents ?? 0);
  const add = () =>
    db
      .prepare(
        `INSERT INTO cleanings (client, phone, address, notes, starts_on, start_time,
           minutes, repeats, repeats_until, updated_by, updated_at, created_at, client_id, rate_cents)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?11, ?12, ?13)`,
      )
      .bind(...values, clientId, rate);
  // A corrected visit on the same day keeps its completed mark in the new record.
  const keepCompleted = () =>
    db
      .prepare(
        `UPDATE visit_completion SET cleaning_id = last_insert_rowid()
         WHERE cleaning_id = ? AND visit_on = ?`,
      )
      .bind(visit!.id, fields.date === visit!.on ? visit!.on : '');
  const changes = !visit
    ? [add()]
    : onlyThis
      ? [skip(), add(), keepCompleted()]
      : whole
        ? [
            db
              .prepare(
                `UPDATE cleanings SET client = ?1, phone = ?2, address = ?3, notes = ?4,
                     starts_on = ?5, start_time = ?6, minutes = ?7, repeats = ?8,
                     repeats_until = ?9, updated_by = ?10, updated_at = ?11,
                     client_id = ?12, rate_cents = ?13
                   WHERE id = ?14`,
              )
              .bind(...values, clientId, rate, visit.id),
          ]
        : [
            endBefore(),
            add(),
            keepCompleted(),
            // Visits already cancelled stay cancelled in the new run.
            db
              .prepare(
                `UPDATE skipped_visits SET cleaning_id = last_insert_rowid()
                   WHERE cleaning_id = ? AND visit_on > ?`,
              )
              .bind(visit.id, visit.on),
          ];
  if (draftToken)
    changes.unshift(
      importRowClaim(db, personId, draftToken, Number(draftRow), now),
    );
  await db.batch(changes);
  return { outcome: 'done', notice: 'saved', day: fields.date };
}

export function clock(time: string, minutes = 0) {
  const [hour, minute] = time.split(':').map(Number);
  const total = (hour * 60 + minute + minutes) % 1440;
  const hours = Math.floor(total / 60);
  return `${hours % 12 || 12}:${String(total % 60).padStart(2, '0')} ${hours < 12 ? 'AM' : 'PM'}`;
}
export function length(minutes: number) {
  const hours = minutes / 60;
  return minutes === 30
    ? '30 minutes'
    : `${hours} hour${hours === 1 ? '' : 's'}`;
}
export const longDay = (day: string) =>
  new Intl.DateTimeFormat('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(number(day) * DAY_MS);
export const longMonth = (month: string) =>
  new Intl.DateTimeFormat('en-US', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(Date.parse(`${month}-01T00:00:00Z`));
