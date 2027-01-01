import type { FeedEvent } from '../calendar-feed';
import { parseFormRequest } from '../form-request-engine';
import { appleClientName, appleVisits, DAYS_AHEAD } from './apple';
import {
  addDays,
  localDay,
  TIME_ZONE,
  visitDays,
  weekday,
  type Cleaning,
} from './calendar';
import { cents, listClients, validRate, type Client } from './clients';
import type { Database } from './store';

/** Fewer than this could be a coincidence rather than a regular client. */
const ENOUGH = 3;
const REPEATS = ['weekly', 'every-2-weeks', 'every-4-weeks', 'monthly'];
/** How a regular's day and time may change when the month is planned. */
export const FLEXIBILITY = new Set(['fixed', 'day', 'time', 'flexible']);

export type Pattern = Pick<
  Cleaning,
  'starts_on' | 'start_time' | 'repeats' | 'repeats_until'
>;
export type Regular = Pattern & {
  /** Names this exact pattern, so a page opened earlier can't save another. */
  key: string;
  title: string;
  name: string;
  address: string;
  minutes: number;
  visits: number;
  rate: string;
  missingAmounts: number;
  variedAmounts: boolean;
  /** Days the pattern lands on that Apple doesn't have. */
  missing: string[];
};
export type Kept = Pattern & {
  title: string;
  client_id: number;
  client: string;
};
export const titleKey = (title: string) => title.trim().toLowerCase();

const most = <T>(values: T[]) => {
  const counts = new Map<T, number>();
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1])[0][0];
};

/** Coming Apple events that follow a repeat this calendar can keep. */
export function findRegulars(
  events: FeedEvent[],
  today: string,
  taken: ReadonlySet<string> = new Set(),
): Regular[] {
  const horizon = addDays(today, DAYS_AHEAD);
  const groups = Map.groupBy(
    events.filter(({ on, title }) => on >= today && title.trim()),
    ({ title }) => titleKey(title),
  );
  const found: Regular[] = [];
  for (const [key, group] of groups) {
    if (taken.has(key)) continue;
    const name = appleClientName(group[0].title);
    if (!name) continue;
    const time = most(group.map((event) => event.time));
    const same = group
      .filter((event) => event.time === time)
      .sort((a, b) => a.on.localeCompare(b.on));
    const days = [...new Set(same.map(({ on }) => on))];
    const minutes = most(same.map((event) => event.minutes));
    if (days.length < ENOUGH || minutes < 30 || minutes > 720) continue;
    const last = days.at(-1)!;
    let best: { pattern: Pattern; missing: string[]; off: number } | null =
      null;
    for (const repeats of REPEATS) {
      const pattern = {
        starts_on: days[0],
        start_time: time,
        repeats,
        repeats_until: null as string | null,
      };
      const planned = visitDays(pattern, days[0], last);
      const missing = planned.filter((day) => !days.includes(day));
      const extra = days.filter((day) => !planned.includes(day)).length;
      const off = missing.length + extra;
      if (off * 5 > days.length || (best && off >= best.off)) continue;
      // Apple's copy stops at the horizon; a repeat that stops sooner has ended.
      if (visitDays(pattern, addDays(last, 1), addDays(horizon, -1)).length)
        pattern.repeats_until = last;
      best = { pattern, missing, off };
    }
    if (!best) continue;
    const amounts = new Set(
      same.flatMap((event) =>
        event.amountCents === undefined ? [] : [event.amountCents],
      ),
    );
    const missingAmounts = same.filter(
      (event) => event.amountCents === undefined,
    ).length;
    const rate = amounts.size === 1 ? ([...amounts][0] / 100).toFixed(2) : '';
    found.push({
      ...best.pattern,
      rate,
      missingAmounts,
      variedAmounts: amounts.size > 1,
      key: [
        best.pattern.starts_on,
        time,
        best.pattern.repeats,
        minutes,
        rate,
        missingAmounts,
        key,
      ].join(' '),
      title: same[0].title.trim(),
      name,
      address: most(same.map(({ place }) => place)).trim(),
      minutes,
      visits: days.length,
      missing: best.missing,
    });
  }
  return found.sort((a, b) => a.starts_on.localeCompare(b.starts_on));
}

export async function listKept(db: Database): Promise<Kept[]> {
  const { results } = await db
    .prepare(
      `SELECT r.title, r.client_id, r.starts_on, r.start_time, r.repeats,
         r.repeats_until, c.name AS client
       FROM apple_regulars r JOIN clients c ON c.id = r.client_id
       ORDER BY c.name COLLATE NOCASE`,
    )
    .all<Kept>();
  return results;
}

export async function loadRegulars(db: Database, today: string) {
  const [events, kept, clients] = await Promise.all([
    appleVisits(db, TIME_ZONE, today, addDays(today, DAYS_AHEAD)),
    listKept(db),
    listClients(db, true),
  ]);
  return {
    regulars: findRegulars(
      events,
      today,
      new Set(kept.map(({ title }) => title)),
    ),
    kept,
    clients,
  };
}

export type RegularChange =
  | { outcome: 'done'; notice: 'kept' | 'returned' }
  | { outcome: 'changed' }
  | { outcome: 'check'; key: string; message: string }
  | { outcome: 'refused'; status: number };

/** Brings one reviewed regular in, or hands one back to the Apple calendar. */
export async function changeRegulars(
  db: Database,
  personId: number,
  request: Request,
  now = Date.now(),
): Promise<RegularChange> {
  if (request.method !== 'POST') return { outcome: 'refused', status: 405 };
  if (request.headers.get('origin') !== new URL(request.url).origin)
    return { outcome: 'refused', status: 403 };
  const parsed = await parseFormRequest(request, {
    maxBytes: 8_000,
    trapField: 'faxNumber',
    repeatableFields: new Set(),
    multilineFields: new Set(),
  });
  if (!parsed.ok) return { outcome: 'refused', status: parsed.status };
  const value = (name: string) => String(parsed.data.get(name) ?? '').trim();
  const today = localDay(now);

  if (value('do') === 'return') {
    const kept = (await listKept(db)).find(
      ({ title }) => title === value('title'),
    );
    if (!kept || value('sure') !== 'yes') return { outcome: 'changed' };
    await db.batch([
      // Past visits stay; coming ones are Apple's again.
      db
        .prepare('DELETE FROM cleanings WHERE client_id = ? AND starts_on >= ?')
        .bind(kept.client_id, today),
      db
        .prepare(
          `UPDATE cleanings SET repeats_until = ?1, updated_by = ?2, updated_at = ?3
           WHERE client_id = ?4 AND repeats != 'none'
             AND (repeats_until IS NULL OR repeats_until > ?1)`,
        )
        .bind(addDays(today, -1), personId, now, kept.client_id),
      db.prepare('DELETE FROM apple_regulars WHERE title = ?').bind(kept.title),
    ]);
    return { outcome: 'done', notice: 'returned' };
  }
  if (value('do') !== 'keep') return { outcome: 'refused', status: 400 };

  const { regulars, clients } = await loadRegulars(db, today);
  const key = value('regular');
  const regular = regulars.find((one) => one.key === key);
  if (!regular) return { outcome: 'changed' };
  const [name, address, rate, flexibility] = [
    appleClientName(value('name')),
    value('address'),
    value('rate'),
    value('flexibility'),
  ];
  if (!FLEXIBILITY.has(flexibility)) return { outcome: 'refused', status: 400 };
  if (!name || name.length > 100)
    return {
      outcome: 'check',
      key,
      message: 'Add a name of up to 100 letters.',
    };
  if (address.length > 250)
    return { outcome: 'check', key, message: 'Use a shorter address.' };
  if (!validRate(rate))
    return {
      outcome: 'check',
      key,
      message: 'Use a dollar amount like 120, or leave the price empty.',
    };
  const matches = clients.filter(
    (client) => titleKey(appleClientName(client.name)) === titleKey(name),
  );
  if (matches.length > 1 || matches[0]?.active === 0)
    return {
      outcome: 'check',
      key,
      message:
        'Review the matching or archived profiles in Clients before adding this regular.',
    };
  const known = matches[0];
  const { starts_on, start_time, repeats, repeats_until, minutes } = regular;
  const title = titleKey(regular.title);
  await db.batch([
    known
      ? db
          .prepare(
            `UPDATE clients SET flexibility = ?, preferred_day = ?, preferred_time = ?,
               updated_by = ?, updated_at = ? WHERE id = ?`,
          )
          .bind(
            flexibility,
            weekday(starts_on),
            start_time,
            personId,
            now,
            known.id,
          )
      : db
          .prepare(
            `INSERT INTO clients (name, address, frequency, preferred_day, preferred_time,
               minutes, rate_cents, flexibility, updated_by, updated_at, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?10)`,
          )
          .bind(
            name,
            address,
            repeats,
            weekday(starts_on),
            start_time,
            minutes,
            cents(rate),
            flexibility,
            personId,
            now,
          ),
    // A title can be kept once, so a repeated tap undoes this whole batch.
    db
      .prepare(
        `INSERT INTO apple_regulars (title, client_id, starts_on, start_time, repeats,
           repeats_until, created_at)
         VALUES (?1, coalesce(?2, last_insert_rowid()), ?3, ?4, ?5, ?6, ?7)`,
      )
      .bind(
        title,
        known?.id ?? null,
        starts_on,
        start_time,
        repeats,
        repeats_until,
        now,
      ),
    db
      .prepare(
        `INSERT INTO cleanings (client, phone, address, notes, starts_on, start_time, minutes,
           repeats, repeats_until, updated_by, updated_at, created_at, client_id, rate_cents)
         SELECT c.name, c.phone, ?1, c.notes, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?8, c.id, ?9
         FROM apple_regulars r JOIN clients c ON c.id = r.client_id WHERE r.title = ?10`,
      )
      .bind(
        address,
        starts_on,
        start_time,
        minutes,
        repeats,
        repeats_until,
        personId,
        now,
        rate || !known ? cents(rate) : known.rate_cents,
        title,
      ),
    // Visits Apple doesn't have stay off this calendar too.
    ...(regular.missing.length
      ? [
          db
            .prepare(
              `INSERT INTO skipped_visits (cleaning_id, visit_on)
               SELECT last_insert_rowid(), value FROM json_each(?)`,
            )
            .bind(JSON.stringify(regular.missing)),
        ]
      : []),
  ]);
  return { outcome: 'done', notice: 'kept' };
}
