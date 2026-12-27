import { parseFormRequest } from '../form-request-engine';
import {
  addDays,
  asStop,
  DURATIONS,
  homeZip,
  listVisits,
  localDay,
  REPEATS,
  visitDays,
  weekday,
  type Visit,
} from './calendar';
import {
  DAY_END,
  DAY_START,
  driveMinutes,
  planDay,
  plannedProblems,
  toMinutes,
  toTime,
  townOf,
  UNKNOWN_DRIVE,
  zipOf,
} from './route';
import {
  blockProblems,
  blocksOn,
  listBlocks,
  type TimeBlock,
} from './schedule';
import type { Database } from './store';

export const LOOK_WEEKS = 8;
const HALF_HOUR = 30;
const MOST = 4;
/** How many different first days a repeat has, before they come around again. */
const FIRST_DAYS: Record<string, number> = {
  none: 14,
  weekly: 7,
  'every-2-weeks': 14,
  'every-4-weeks': 28,
  monthly: 28,
};
export type NewClient = {
  place: string;
  minutes: number;
  repeats: string;
  /** Only this weekday, when the client asked for one. */
  day: number | null;
};
export type DayChoice = {
  starts: string;
  time: string;
  visits: number;
  /** Estimated extra driving for each visit that fits. */
  added: number;
  /** Visit days that already have other cleanings. */
  shared: number;
  clashes: string[];
  /** False when a neighboring visit has no known place. */
  known: boolean;
};

/** A ZIP code or Wisconsin town with a known center, written the way a profile can use it. */
export function knownPlace(text: string) {
  const zip = /^\d{5}$/.test(text) ? zipOf(text) : null;
  if (zip) return zip;
  const name = text.replace(/[\s,]+(?:WI|Wisconsin)\.?$/i, '').trim();
  return /^[a-z .'-]+$/i.test(name) && townOf(`${name}, WI`) === plain(name)
    ? `${name.replace(/\b[a-z]/g, (letter) => letter.toUpperCase())}, WI`
    : null;
}
const plain = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^a-z]+/g, ' ')
    .trim();

/**
 * Ranks first days and times for someone new by the driving they add around the
 * visits already booked. It moves nobody and writes nothing.
 */
export function newClientDays(
  person: NewClient,
  visits: Visit[],
  blocks: TimeBlock[],
  from: string,
  home: string,
): DayChoice[] {
  const to = addDays(from, LOOK_WEEKS * 7 - 1);
  const byDay = Map.groupBy(visits, ({ on }) => on);
  const drives = new Map<string, number | null>();
  const drive = (other: string) => {
    if (!drives.has(other))
      drives.set(other, driveMinutes(other, person.place));
    return drives.get(other)!;
  };
  const between = new Map<string, number>();
  const pair = (a: string, b: string) => {
    const key = `${a}\n${b}`;
    if (!between.has(key))
      between.set(key, driveMinutes(a, b) ?? UNKNOWN_DRIVE);
    return between.get(key)!;
  };

  /** What one visit adds to a day, or null when it doesn't fit there. */
  const fit = (day: string, start: number) => {
    const others = byDay.get(day) ?? [];
    const end = start + person.minutes;
    let before: Visit | undefined;
    let after: Visit | undefined;
    for (const other of others) {
      const begins = toMinutes(other.start_time);
      if (begins < end && begins + other.minutes > start) return null;
      if (begins < start) before = other;
      else after ??= other;
    }
    const known =
      (!before || drive(before.address) !== null) &&
      (!after || drive(after.address) !== null);
    const there = drive(before?.address ?? home) ?? UNKNOWN_DRIVE;
    const onward = drive(after?.address ?? home) ?? UNKNOWN_DRIVE;
    const idleBefore = before
      ? start - toMinutes(before.start_time) - before.minutes - there
      : 0;
    const idleAfter = after ? toMinutes(after.start_time) - end - onward : 0;
    // The booking form ignores a gap beside an unknown address, so this does too.
    if (known && (idleBefore < 0 || idleAfter < 0)) return null;
    if (blocksOn(blocks, day).length) {
      const plan = planDay(
        [
          ...others.map(asStop),
          {
            client: 'New client',
            address: person.place,
            start,
            minutes: person.minutes,
            planned: true,
          },
        ],
        home,
      );
      if (
        plannedProblems(plan).some(
          ({ problem }) => problem === 'overlap' || problem === 'tight',
        ) ||
        blockProblems(plan, blocks, day).length
      )
        return null;
    }
    return {
      added:
        there +
        onward -
        (others.length
          ? pair(before?.address ?? home, after?.address ?? home)
          : 0),
      wait: Math.max(0, idleBefore) + Math.max(0, idleAfter),
      shared: others.length > 0,
      known,
    };
  };

  const best: (DayChoice & { score: number })[] = [];
  for (let offset = 0; offset < FIRST_DAYS[person.repeats]; offset++) {
    const starts = addDays(from, offset);
    const name = weekday(starts);
    if (name === 0 || name === 6) continue;
    if (person.day !== null && name !== person.day) continue;
    const dates = visitDays(
      { starts_on: starts, repeats: person.repeats, repeats_until: null },
      starts,
      to,
    );
    let top: (typeof best)[number] | null = null;
    for (
      let start = DAY_START;
      start + person.minutes <= DAY_END;
      start += HALF_HOUR
    ) {
      const clashes: string[] = [];
      let [added, wait, shared, known] = [0, 0, 0, true];
      for (const day of dates) {
        const value = fit(day, start);
        if (!value) {
          clashes.push(day);
          // One odd day shouldn't rule out a good weekday; more than that should.
          if (clashes.length > dates.length / 4) break;
          continue;
        }
        added += value.added;
        wait += value.wait;
        shared += Number(value.shared);
        known &&= value.known;
      }
      if (clashes.length > dates.length / 4) continue;
      const count = dates.length - clashes.length;
      const score = (added + wait / 4) / count + clashes.length * 10;
      if (!top || score < top.score)
        top = {
          starts,
          time: toTime(start),
          visits: dates.length,
          added: Math.round(added / count),
          shared,
          clashes,
          known,
          score,
        };
    }
    if (top) best.push(top);
  }
  return best
    .sort(
      (a, b) =>
        Number(b.known) - Number(a.known) ||
        a.score - b.score ||
        a.starts.localeCompare(b.starts),
    )
    .slice(0, MOST)
    .map(({ score: _score, ...choice }) => choice);
}

export type NewClientFields = Record<
  'place' | 'minutes' | 'repeats' | 'day',
  string
>;
export const emptyNewClient = (): NewClientFields => ({
  place: '',
  minutes: '180',
  repeats: 'every-2-weeks',
  day: '',
});
export type NewClientAnswer =
  | { outcome: 'refused'; status: number }
  | { outcome: 'check'; fields: NewClientFields }
  | {
      outcome: 'days';
      fields: NewClientFields;
      person: NewClient;
      choices: DayChoice[];
      /** Driving for a trip to this place and back home, with nothing else that day. */
      alone: number | null;
    };

/** Answers one question about someone new. Nothing asked here is kept. */
export async function askNewClientDays(
  db: Database,
  request: Request,
  today = localDay(),
): Promise<NewClientAnswer> {
  if (request.headers.get('origin') !== new URL(request.url).origin)
    return { outcome: 'refused', status: 403 };
  const parsed = await parseFormRequest(request, {
    maxBytes: 4_000,
    trapField: 'faxNumber',
    repeatableFields: new Set(),
    multilineFields: new Set(),
  });
  if (!parsed.ok) return { outcome: 'refused', status: parsed.status };
  const value = (name: string) => String(parsed.data.get(name) ?? '').trim();
  const fields: NewClientFields = {
    place: value('place'),
    minutes: value('minutes'),
    repeats: value('repeats'),
    day: value('day'),
  };
  // Only a changed page can send choices that aren't in its lists.
  if (
    !DURATIONS.map(String).includes(fields.minutes) ||
    !REPEATS.some(([repeat]) => repeat === fields.repeats) ||
    !/^[1-5]?$/.test(fields.day)
  )
    return { outcome: 'refused', status: 400 };
  const place = fields.place.length <= 60 ? knownPlace(fields.place) : null;
  if (!place) return { outcome: 'check', fields };
  const person = {
    place,
    minutes: Number(fields.minutes),
    repeats: fields.repeats,
    day: fields.day ? Number(fields.day) : null,
  };
  const from = addDays(today, 1);
  const to = addDays(from, LOOK_WEEKS * 7 - 1);
  const [visits, blocks, home] = await Promise.all([
    listVisits(db, from, to),
    listBlocks(db, from, to),
    homeZip(db),
  ]);
  const drive = driveMinutes(home, place);
  return {
    outcome: 'days',
    fields,
    person,
    choices: newClientDays(person, visits, blocks, from, home),
    alone: drive === null ? null : drive * 2,
  };
}
