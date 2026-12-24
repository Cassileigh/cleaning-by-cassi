import { parseFormRequest } from '../form-request-engine';
import { validateFields, validCalendarDate } from '../form-schema';
import type { DayPlan } from './route';
import { toMinutes } from './route';
import type { Database } from './store';

export const BLOCK_KINDS = [
  'personal',
  'unavailable',
  'vacation',
  'holiday',
] as const;
export type TimeBlock = {
  id: number;
  title: string;
  starts_on: string;
  ends_on: string;
  start_time: string;
  minutes: number;
  kind: (typeof BLOCK_KINDS)[number];
};
export const validScheduleDay = (day: string) =>
  validCalendarDate(day) && day >= '2020-01-01' && day <= '2099-12-31';
export async function listBlocks(db: Database, from: string, to: string) {
  const result = await db
    .prepare(
      'SELECT id, title, starts_on, ends_on, start_time, minutes, kind FROM time_blocks WHERE starts_on <= ?2 AND ends_on >= ?1 ORDER BY starts_on, start_time, id',
    )
    .bind(from, to)
    .all<TimeBlock>();
  return result.results;
}
export const blocksOn = (blocks: TimeBlock[], day: string) =>
  blocks.filter((block) => block.starts_on <= day && block.ends_on >= day);

/** Blocks occupy time, never create a cleaning or a fictional driving destination. */
export function blockProblems(
  plan: DayPlan,
  blocks: TimeBlock[],
  day: string,
  plannedOnly = true,
) {
  const today = blocksOn(blocks, day);
  const problems: string[] = [];
  for (const block of today) {
    const start = toMinutes(block.start_time);
    const end = start + block.minutes;
    if (
      plan.stops.some(
        (stop) =>
          (!plannedOnly || stop.planned) &&
          stop.start < end &&
          stop.start + stop.minutes > start,
      )
    )
      problems.push(`This overlaps ${block.title}.`);
  }
  // There must also be one uninterrupted interval long enough to drive between stops.
  plan.legs.forEach((leg, index) => {
    const before = plan.stops[index];
    const after = plan.stops[index + 1];
    if (
      (plannedOnly && !before.planned && !after.planned) ||
      leg.drive === null ||
      leg.gap < 0
    )
      return;
    let free = before.start + before.minutes;
    let longest = 0;
    for (const block of [...today].sort(
      (a, b) => toMinutes(a.start_time) - toMinutes(b.start_time),
    )) {
      const start = Math.max(free, toMinutes(block.start_time));
      const end = Math.min(
        after.start,
        toMinutes(block.start_time) + block.minutes,
      );
      if (end <= free || start >= after.start) continue;
      longest = Math.max(longest, start - free);
      free = Math.max(free, end);
    }
    longest = Math.max(longest, after.start - free);
    if (today.length && longest < leg.drive && leg.gap >= leg.drive)
      problems.push(
        `Time off leaves too little uninterrupted driving time between ${before.client} and ${after.client}.`,
      );
  });
  return problems;
}

export type BlockFields = Record<
  'title' | 'from' | 'until' | 'time' | 'minutes' | 'kind',
  string
>;
export const emptyBlock = (date: string): BlockFields => ({
  title: '',
  from: date,
  until: date,
  time: '08:00',
  minutes: '600',
  kind: 'unavailable',
});
export async function changeBlocks(
  db: Database,
  personId: number,
  request: Request,
) {
  if (request.headers.get('origin') !== new URL(request.url).origin)
    return { outcome: 'refused', status: 403 } as const;
  const parsed = await parseFormRequest(request, {
    maxBytes: 8000,
    trapField: 'faxNumber',
    repeatableFields: new Set(),
    multilineFields: new Set(),
  });
  if (!parsed.ok) return { outcome: 'refused', status: parsed.status } as const;
  const get = (key: string) => String(parsed.data.get(key) ?? '').trim();
  const owner = await db
    .prepare(
      "SELECT id FROM people WHERE id = ? AND role = 'owner' AND active = 1",
    )
    .bind(personId)
    .first();
  if (!owner) return { outcome: 'refused', status: 403 } as const;
  if (get('do') === 'remove') {
    if (!/^\d{1,15}$/.test(get('id')))
      return { outcome: 'refused', status: 400 } as const;
    await db
      .prepare('DELETE FROM time_blocks WHERE id = ?')
      .bind(Number(get('id')))
      .run();
    return { outcome: 'done' } as const;
  }
  const fields: BlockFields = {
    title: get('title'),
    from: get('from'),
    until: get('until'),
    time: get('time'),
    minutes: get('minutes'),
    kind: get('kind'),
  };
  const problems = validateFields(fields, {
    title: { min: 1, max: 100 },
    from: { validate: validScheduleDay },
    until: {
      validate: (value) => validScheduleDay(value) && value >= fields.from,
    },
    time: { pattern: /^([01]\d|2[0-3]):[0-5]\d$/ },
    minutes: {
      validate: (value) =>
        /^\d{1,4}$/.test(value) &&
        Number(value) >= 15 &&
        Number(value) <= 1440 &&
        toMinutes(fields.time) + Number(value) <= 1440,
    },
    kind: { allowed: new Set(BLOCK_KINDS) },
  });
  if (problems.length) return { outcome: 'check', fields, problems } as const;
  await db
    .prepare(
      'INSERT INTO time_blocks (title, starts_on, ends_on, start_time, minutes, kind, updated_by, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    )
    .bind(
      fields.title,
      fields.from,
      fields.until,
      fields.time,
      Number(fields.minutes),
      fields.kind,
      personId,
      Date.now(),
    )
    .run();
  return { outcome: 'done' } as const;
}
