import { listBusinessRecords, type BusinessRecord } from './business-records';
import { homeZip, visitDays, type Cleaning } from './calendar';
import { driveMiles, driveMinutes, toMinutes } from './route';
import type { Database } from './store';

export type Figures = {
  visits: number;
  /** Completed visits with no price, so their earnings aren't known. */
  unpriced: number;
  cleaningMinutes: number;
  /** Completed visits at each booking's price. */
  earned: number;
  received: number;
  expenses: number;
  milesTenths: number;
  /** ZIP and town estimates for days with completed visits; never mixed with recorded miles. */
  estimatedMiles: number;
  estimatedDriving: number;
  /** Days left out of those estimates because an address has no known place. */
  unknownDays: number;
};
export type ClientFigures = {
  id: number | null;
  name: string;
  visits: number;
  earned: number;
  received: number;
};
export type YearReport = {
  months: (Figures & { month: string })[];
  total: Figures;
  clients: ClientFigures[];
  records: BusinessRecord[];
};
type Done = Pick<
  Cleaning,
  | 'id'
  | 'client'
  | 'address'
  | 'start_time'
  | 'minutes'
  | 'starts_on'
  | 'repeats'
  | 'repeats_until'
> & {
  visit_on: string;
  rate_cents: number;
  client_id: number | null;
  profile: string | null;
};

const blank = (): Figures => ({
  visits: 0,
  unpriced: 0,
  cleaningMinutes: 0,
  earned: 0,
  received: 0,
  expenses: 0,
  milesTenths: 0,
  estimatedMiles: 0,
  estimatedDriving: 0,
  unknownDays: 0,
});
export const validYear = (text: string) => /^20[2-9]\d$/.test(text);

/** One year from completed visits and actual records. Planned entries are left out. */
export async function yearReport(
  db: Database,
  year: string,
): Promise<YearReport> {
  const [first, last] = [`${year}-01-01`, `${year}-12-31`];
  const [records, completed, home] = await Promise.all([
    listBusinessRecords(db, first, last),
    db
      .prepare(
        `SELECT c.id, c.client, c.address, c.start_time, c.minutes, c.starts_on, c.repeats,
           c.repeats_until, c.rate_cents, c.client_id, p.name AS profile, v.visit_on
         FROM visit_completion v JOIN cleanings c ON c.id = v.cleaning_id
         LEFT JOIN clients p ON p.id = c.client_id
         WHERE v.visit_on BETWEEN ? AND ? AND NOT EXISTS (SELECT 1 FROM skipped_visits s
           WHERE s.cleaning_id = v.cleaning_id AND s.visit_on = v.visit_on)
         ORDER BY v.visit_on, c.start_time, c.id`,
      )
      .bind(first, last)
      .all<Done>(),
    homeZip(db),
  ]);
  const months = Array.from({ length: 12 }, (_, index) => ({
    month: `${year}-${String(index + 1).padStart(2, '0')}`,
    ...blank(),
  }));
  const monthOf = (day: string) => months[Number(day.slice(5, 7)) - 1];
  const clients = new Map<string, ClientFigures>();
  const clientOf = (id: number | null, name: string) => {
    // Unlinked bookings are grouped by the name typed on them, and never merged with a profile.
    const key = id === null ? `name ${name.trim().toLowerCase()}` : `id ${id}`;
    if (!clients.has(key))
      clients.set(key, { id, name, visits: 0, earned: 0, received: 0 });
    return clients.get(key)!;
  };

  // A mark left on a day the booking no longer falls on isn't a visit.
  const done = completed.results.filter(
    (visit) => visitDays(visit, visit.visit_on, visit.visit_on).length,
  );
  for (const visit of done) {
    const month = monthOf(visit.visit_on);
    month.visits++;
    month.unpriced += Number(!visit.rate_cents);
    month.cleaningMinutes += visit.minutes;
    month.earned += visit.rate_cents;
    const client = clientOf(visit.client_id, visit.profile ?? visit.client);
    client.visits++;
    client.earned += visit.rate_cents;
  }

  const drives = new Map<string, [number, number] | null>();
  const drive = (from: string, to: string) => {
    const key = `${from}\n${to}`;
    if (!drives.has(key)) {
      const miles = driveMiles(from, to);
      const minutes = driveMinutes(from, to);
      drives.set(
        key,
        miles === null || minutes === null ? null : [miles, minutes],
      );
    }
    return drives.get(key)!;
  };
  for (const [day, visits] of Map.groupBy(done, (visit) => visit.visit_on)) {
    const stops = [...visits].sort(
      (a, b) => toMinutes(a.start_time) - toMinutes(b.start_time),
    );
    const places = [home, ...stops.map(({ address }) => address), home];
    const legs = places
      .slice(1)
      .map((place, index) => drive(places[index], place));
    const month = monthOf(day);
    const known = legs.filter((leg) => leg !== null);
    if (known.length < legs.length) {
      month.unknownDays++;
      continue;
    }
    for (const [miles, minutes] of known) {
      month.estimatedMiles += miles;
      month.estimatedDriving += minutes;
    }
  }

  const actual = records.filter(({ status }) => status === 'actual');
  for (const record of actual) {
    const month = monthOf(record.date);
    if (record.type === 'income') {
      month.received += record.amount_cents;
      if (record.client_id !== null)
        clientOf(record.client_id, record.client ?? '').received +=
          record.amount_cents;
    } else if (record.type === 'expense') month.expenses += record.amount_cents;
    else month.milesTenths += record.miles_tenths;
  }
  const total = blank();
  for (const month of months)
    for (const key of Object.keys(total) as (keyof Figures)[])
      total[key] += month[key];
  return {
    months,
    total,
    clients: [...clients.values()].sort(
      (a, b) =>
        b.earned - a.earned ||
        b.received - a.received ||
        a.name.localeCompare(b.name),
    ),
    records: actual,
  };
}

/** Text for one spreadsheet cell. A leading symbol could otherwise run as a formula. */
const cell = (value: string | number) => {
  const text = String(value);
  const safe =
    typeof value === 'string' && /^[\s]*[=+\-@\t\r]/.test(text)
      ? `'${text}`
      : text;
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
};
export function recordsCsv(records: BusinessRecord[]) {
  const rows = [
    ['Date', 'Type', 'Description', 'Client', 'Amount', 'Miles', 'Minutes'],
    ...[...records]
      .reverse()
      .map((record) => [
        record.date,
        record.type,
        record.label,
        record.client ?? '',
        (record.amount_cents / 100).toFixed(2),
        (record.miles_tenths / 10).toFixed(1),
        record.minutes,
      ]),
  ];
  // The mark at the start tells Excel the names are UTF-8.
  return `\ufeff${rows.map((row) => row.map(cell).join(',')).join('\r\n')}\r\n`;
}
