import { parseFormRequest } from '../form-request-engine';
import {
  validateFields,
  validCalendarDate,
  type StringRule,
} from '../form-schema';
import type { Database } from './store';

export type BusinessRecord = {
  id: number;
  type: 'income' | 'expense' | 'mileage';
  date: string;
  label: string;
  amount_cents: number;
  miles_tenths: number;
  minutes: number;
  status: 'planned' | 'actual';
  updated_by: number;
  created_at: number;
};
export type RecordFields = Record<
  | 'type'
  | 'date'
  | 'label'
  | 'amount'
  | 'miles'
  | 'minutes'
  | 'status'
  | 'submission_key',
  string
>;
const keys = [
  'type',
  'date',
  'label',
  'amount',
  'miles',
  'minutes',
  'status',
  'submission_key',
] as const;
export const validBusinessDate = (value: string) =>
  validCalendarDate(value) && value >= '2020-01-01' && value <= '2099-12-31';

/** Decimal text to integer units, without floating-point money multiplication. */
export function decimalUnits(
  text: string,
  places: number,
  maximum: number,
): number | null {
  if (!new RegExp(`^\\d{1,9}(?:\\.\\d{1,${places}})?$`).test(text)) return null;
  const [whole, fraction = ''] = text.split('.');
  const value =
    Number(whole) * 10 ** places + Number(fraction.padEnd(places, '0'));
  return Number.isSafeInteger(value) && value <= maximum ? value : null;
}
const integer = (value: string, max: number) =>
  /^\d{1,7}$/.test(value) && Number(value) <= max;
const rules: Record<keyof RecordFields, StringRule> = {
  type: { allowed: new Set(['income', 'expense', 'mileage']) },
  date: { validate: validBusinessDate },
  label: { min: 1, max: 250 },
  amount: { validate: (value) => decimalUnits(value, 2, 100_000_000) !== null },
  miles: { validate: (value) => decimalUnits(value, 1, 1_000_000) !== null },
  minutes: { validate: (value) => integer(value, 1440) },
  status: { allowed: new Set(['planned', 'actual']) },
  submission_key: { pattern: /^[a-f0-9]{64}$/ },
};
async function readPost(request: Request) {
  if (request.method !== 'POST') return { ok: false as const, status: 405 };
  if (request.headers.get('Origin') !== new URL(request.url).origin)
    return { ok: false as const, status: 403 };
  return parseFormRequest(request, {
    maxBytes: 8192,
    trapField: 'website',
    repeatableFields: new Set(),
    multilineFields: new Set(),
  });
}
export async function listBusinessRecords(
  db: Database,
  from: string,
  to: string,
) {
  if (!validBusinessDate(from) || !validBusinessDate(to) || from > to)
    throw Error('Invalid business period');
  const result = await db
    .prepare(
      'SELECT id, type, date, label, amount_cents, miles_tenths, minutes, status, updated_by, created_at FROM business_records WHERE date BETWEEN ? AND ? ORDER BY date DESC, id DESC',
    )
    .bind(from, to)
    .all<BusinessRecord>();
  return result.results;
}
export function businessTotals(records: BusinessRecord[]) {
  const blank = () => ({
    income: 0,
    expense: 0,
    net: 0,
    miles_tenths: 0,
    minutes: 0,
  });
  const totals = { planned: blank(), actual: blank() };
  for (const record of records) {
    const total = totals[record.status];
    if (record.type === 'income') total.income += record.amount_cents;
    if (record.type === 'expense') total.expense += record.amount_cents;
    if (record.type === 'mileage') total.miles_tenths += record.miles_tenths;
    total.minutes += record.minutes;
    total.net = total.income - total.expense;
  }
  return totals;
}
export type RecordResult =
  | { outcome: 'done' }
  | { outcome: 'blocked'; status: number }
  | { outcome: 'check'; fields: RecordFields; problems: string[] };
export async function changeBusinessRecords(
  db: Database,
  personId: number,
  request: Request,
): Promise<RecordResult> {
  const parsed = await readPost(request);
  if (!parsed.ok) return { outcome: 'blocked', status: parsed.status };
  const owner = await db
    .prepare(
      "SELECT id FROM people WHERE id = ? AND role = 'owner' AND active = 1",
    )
    .bind(personId)
    .first();
  if (!owner) return { outcome: 'blocked', status: 403 };
  const data = parsed.data;
  const action = data.get('action');
  if (action === 'delete') {
    const id = data.get('id');
    if (typeof id !== 'string' || !/^[1-9]\d{0,14}$/.test(id))
      return { outcome: 'blocked', status: 400 };
    await db
      .prepare(
        "DELETE FROM business_records WHERE id = ? AND EXISTS (SELECT 1 FROM people WHERE id = ? AND role = 'owner' AND active = 1)",
      )
      .bind(Number(id), personId)
      .run();
    return { outcome: 'done' };
  }
  if (
    action !== 'save' ||
    [...data.keys()].some(
      (key) => ![...keys, 'action', 'website'].includes(key),
    )
  )
    return { outcome: 'blocked', status: 400 };
  const fields = Object.fromEntries(
    keys.map((key) => [key, String(data.get(key) ?? '').trim()]),
  ) as RecordFields;
  const problems = validateFields(fields, rules);
  if (
    fields.type === 'mileage' &&
    decimalUnits(fields.amount, 2, 100_000_000) !== 0
  )
    problems.push('amount');
  if (
    fields.type !== 'mileage' &&
    decimalUnits(fields.miles, 1, 1_000_000) !== 0
  )
    problems.push('miles');
  if (problems.length) return { outcome: 'check', fields, problems };
  const values = [
    fields.type,
    fields.date,
    fields.label,
    decimalUnits(fields.amount, 2, 100_000_000)!,
    decimalUnits(fields.miles, 1, 1_000_000)!,
    Number(fields.minutes),
    fields.status,
  ];
  await db
    .prepare(
      `INSERT INTO business_records (type, date, label, amount_cents, miles_tenths, minutes, status, submission_key, updated_by, created_at)
    SELECT ?, ?, ?, ?, ?, ?, ?, ?, id, ? FROM people WHERE id = ? AND role = 'owner' AND active = 1
    ON CONFLICT (submission_key) DO NOTHING`,
    )
    .bind(...values, fields.submission_key, Date.now(), personId)
    .run();
  const saved = await db
    .prepare(
      'SELECT type, date, label, amount_cents, miles_tenths, minutes, status FROM business_records WHERE submission_key = ?',
    )
    .bind(fields.submission_key)
    .first<Record<string, unknown>>();
  if (!saved) return { outcome: 'blocked', status: 403 };
  if (
    [
      'type',
      'date',
      'label',
      'amount_cents',
      'miles_tenths',
      'minutes',
      'status',
    ].some((key, index) => saved[key] !== values[index])
  )
    return { outcome: 'blocked', status: 409 };
  return { outcome: 'done' };
}

export type CalculatorFields = Record<
  'revenue' | 'distance' | 'cleaningHours' | 'driveMinutes' | 'mpg' | 'gas',
  string
>;
export type Calculation = {
  fuel: number;
  revenueAfterFuel: number;
  totalHours: number;
  effectiveHourly: number;
};
export async function calculateBusiness(
  request: Request,
): Promise<
  | { fields: CalculatorFields; problems: string[]; calculation?: Calculation }
  | { status: number }
> {
  const parsed = await readPost(request);
  if (!parsed.ok) return { status: parsed.status };
  const names = [
    'revenue',
    'distance',
    'cleaningHours',
    'driveMinutes',
    'mpg',
    'gas',
  ] as const;
  if (
    parsed.data.get('action') !== 'calculate' ||
    [...parsed.data.keys()].some(
      (key) => ![...names, 'action', 'website'].includes(key),
    )
  )
    return { status: 400 };
  const fields = Object.fromEntries(
    names.map((key) => [key, String(parsed.data.get(key) ?? '').trim()]),
  ) as CalculatorFields;
  const bounds = {
    revenue: 1_000_000,
    distance: 100_000,
    cleaningHours: 24,
    driveMinutes: 1440,
    mpg: 1000,
    gas: 1000,
  };
  const schema = Object.fromEntries(
    names.map((key) => [
      key,
      {
        max: 16,
        validate: (value: string) =>
          /^\d+(?:\.\d{1,2})?$/.test(value) &&
          Number.isFinite(Number(value)) &&
          Number(value) <= bounds[key] &&
          (['distance', 'driveMinutes'].includes(key)
            ? Number(value) >= 0
            : Number(value) > 0),
      },
    ]),
  );
  const problems = validateFields(fields, schema);
  if (problems.length) return { fields, problems };
  const fuel =
    (Number(fields.distance) / Number(fields.mpg)) * Number(fields.gas);
  const revenueAfterFuel = Number(fields.revenue) - fuel;
  const totalHours =
    Number(fields.cleaningHours) + Number(fields.driveMinutes) / 60;
  const effectiveHourly = revenueAfterFuel / totalHours;
  return {
    fields,
    problems,
    calculation: { fuel, revenueAfterFuel, totalHours, effectiveHourly },
  };
}
