import { parseFormRequest } from '../form-request-engine';
import {
  isValidEmail,
  validPhone,
  validateFields,
  type StringRule,
} from '../form-schema';
import type { Database } from './store';

export type Client = {
  id: number;
  name: string;
  phone: string;
  email: string;
  address: string;
  notes: string;
  pets: string;
  frequency: string;
  preferred_day: number | null;
  preferred_time: string;
  minutes: number;
  rate_cents: number;
  flexibility: string;
  zone: string;
  active: number;
  updated_by: number | null;
  created_at: number;
  updated_at: number;
};
export const CLIENT_FREQUENCIES = [
  ['none', 'No regular schedule'],
  ['weekly', 'Every week'],
  ['every-2-weeks', 'Every 2 weeks'],
  ['every-4-weeks', 'Every 4 weeks'],
  ['monthly', 'Monthly, same weekday'],
] as const;
export type ClientFields = Record<
  | 'id'
  | 'name'
  | 'phone'
  | 'email'
  | 'address'
  | 'notes'
  | 'pets'
  | 'frequency'
  | 'preferred_day'
  | 'preferred_time'
  | 'minutes'
  | 'rate'
  | 'flexibility'
  | 'zone'
  | 'active',
  string
>;
export const defaultClientFields = (): ClientFields => ({
  id: '',
  name: '',
  phone: '',
  email: '',
  address: '',
  notes: '',
  pets: '',
  frequency: 'none',
  preferred_day: '',
  preferred_time: '',
  minutes: '180',
  rate: '',
  flexibility: 'fixed',
  zone: '',
  active: '1',
});
export const clientFields = (client: Client): ClientFields => ({
  id: String(client.id),
  name: client.name,
  phone: client.phone,
  email: client.email,
  address: client.address,
  notes: client.notes,
  pets: client.pets,
  frequency: client.frequency,
  preferred_day:
    client.preferred_day === null ? '' : String(client.preferred_day),
  preferred_time: client.preferred_time,
  minutes: String(client.minutes),
  rate: `${Math.floor(client.rate_cents / 100)}.${String(client.rate_cents % 100).padStart(2, '0')}`,
  flexibility: client.flexibility,
  zone: client.zone,
  active: String(client.active),
});
const validId = (id: string) => /^\d{1,15}$/.test(id) && Number(id) > 0;
export const cents = (value: string) => {
  const [whole, decimal = ''] = value.split('.');
  return Number(whole || 0) * 100 + Number(decimal.padEnd(2, '0'));
};
/** A dollar amount, or empty while it isn't agreed yet. */
export const validRate = (value: string) =>
  /^(?:\d{1,7}(?:\.\d{1,2})?)?$/.test(value) && cents(value) <= 100000000;
const RULES: Record<keyof ClientFields, StringRule> = {
  id: { validate: (value) => !value || validId(value) },
  name: { min: 1, max: 100 },
  phone: { max: 40, validate: (value) => !value || validPhone(value, 40) },
  email: { max: 254, validate: (value) => !value || isValidEmail(value) },
  address: { max: 250 },
  notes: { max: 1000 },
  pets: { max: 500 },
  frequency: { allowed: new Set(CLIENT_FREQUENCIES.map(([value]) => value)) },
  preferred_day: { pattern: /^[0-6]?$/ },
  preferred_time: { pattern: /^(?:([01]\d|2[0-3]):[0-5]\d)?$/ },
  minutes: {
    pattern: /^\d{2,3}$/,
    validate: (value) => Number(value) >= 30 && Number(value) <= 720,
  },
  rate: { validate: (value) => validRate(value) },
  flexibility: { allowed: new Set(['fixed', 'day', 'time', 'flexible']) },
  zone: { allowed: new Set(['', 'A', 'B', 'C', 'D', 'E']) },
  active: { allowed: new Set(['0', '1']) },
};
export const CLIENT_PROBLEMS: Record<keyof ClientFields, string> = {
  id: 'This client could not be found.',
  name: 'Add a name, using 100 characters or fewer.',
  phone: 'Check the phone number, or leave it empty.',
  email: 'Check the email address, or leave it empty.',
  address: 'Use 250 characters or fewer.',
  notes: 'Use 1,000 characters or fewer.',
  pets: 'Use 500 characters or fewer.',
  frequency: 'Choose a cleaning frequency.',
  preferred_day: 'Choose a weekday, or no preference.',
  preferred_time: 'Choose a time, or leave it empty.',
  minutes: 'Use a whole number from 30 to 720 minutes.',
  rate: 'Use a dollar amount from 0 to 1,000,000 with no more than two decimal places.',
  flexibility: 'Choose how flexible the schedule is.',
  zone: 'Choose a zone, or leave it unassigned.',
  active: 'Choose an active or archived client.',
};
const COLUMNS =
  'id, name, phone, email, address, notes, pets, frequency, preferred_day, preferred_time, minutes, rate_cents, flexibility, zone, active, updated_by, created_at, updated_at';
export async function listClients(
  db: Database,
  includeArchived = false,
): Promise<Client[]> {
  const { results } = await db
    .prepare(
      `SELECT ${COLUMNS} FROM clients ${includeArchived ? '' : 'WHERE active = 1'} ORDER BY name COLLATE NOCASE, id`,
    )
    .all<Client>();
  return results;
}
export async function findClient(
  db: Database,
  id: string | number | null,
): Promise<Client | null> {
  if (!validId(String(id ?? ''))) return null;
  return db
    .prepare(`SELECT ${COLUMNS} FROM clients WHERE id = ?`)
    .bind(Number(id))
    .first<Client>();
}
export type ClientChange =
  | { outcome: 'done'; id: number }
  | { outcome: 'refused'; status: number }
  | {
      outcome: 'check';
      fields: ClientFields;
      problems: (keyof ClientFields)[];
    };
export async function changeClient(
  db: Database,
  personId: number,
  request: Request,
  appleName?: string,
): Promise<ClientChange> {
  if (request.method !== 'POST') return { outcome: 'refused', status: 405 };
  if (request.headers.get('origin') !== new URL(request.url).origin)
    return { outcome: 'refused', status: 403 };
  const parsed = await parseFormRequest(request, {
    maxBytes: 30_000,
    trapField: 'faxNumber',
    repeatableFields: new Set(),
    multilineFields: new Set(['notes', 'pets']),
  });
  if (!parsed.ok) return { outcome: 'refused', status: parsed.status };
  const value = (name: string) => String(parsed.data.get(name) ?? '').trim();
  const action = value('do');
  if (!['save', 'archive', 'reactivate'].includes(action))
    return { outcome: 'refused', status: 400 };
  const id = value('id');
  if (
    appleName !== undefined &&
    (action !== 'save' || id || value('name') !== appleName)
  )
    return { outcome: 'refused', status: 409 };
  const existing = id ? await findClient(db, id) : null;
  if ((id && !existing) || (action !== 'save' && !existing))
    return { outcome: 'refused', status: 404 };
  const now = Date.now();
  if (existing && action !== 'save') {
    await db
      .prepare(
        'UPDATE clients SET active = ?, updated_by = ?, updated_at = ? WHERE id = ?',
      )
      .bind(action === 'reactivate' ? 1 : 0, personId, now, existing.id)
      .run();
    return { outcome: 'done', id: existing.id };
  }
  const defaults = defaultClientFields();
  const fields = Object.fromEntries(
    Object.keys(RULES).map((name) => [
      name,
      parsed.data.has(name)
        ? value(name)
        : defaults[name as keyof ClientFields],
    ]),
  ) as ClientFields;
  const problems = validateFields(fields, RULES) as (keyof ClientFields)[];
  if (problems.length) return { outcome: 'check', fields, problems };
  const values = [
    fields.name,
    fields.phone,
    fields.email,
    fields.address,
    fields.notes,
    fields.pets,
    fields.frequency,
    fields.preferred_day === '' ? null : Number(fields.preferred_day),
    fields.preferred_time,
    Number(fields.minutes),
    cents(fields.rate),
    fields.flexibility,
    fields.zone,
    existing ? existing.active : 1,
    personId,
    now,
  ];
  const row = existing
    ? await db
        .prepare(
          `UPDATE clients SET name = ?1, phone = ?2, email = ?3, address = ?4, notes = ?5, pets = ?6, frequency = ?7, preferred_day = ?8, preferred_time = ?9, minutes = ?10, rate_cents = ?11, flexibility = ?12, zone = ?13, active = ?14, updated_by = ?15, updated_at = ?16 WHERE id = ?17 RETURNING id`,
        )
        .bind(...values, existing.id)
        .first<{ id: number }>()
    : await db
        .prepare(
          `INSERT INTO clients (name, phone, email, address, notes, pets, frequency, preferred_day, preferred_time, minutes, rate_cents, flexibility, zone, active, updated_by, updated_at, created_at)
           SELECT ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15, ?16, ?16
           WHERE ?17 = 0 OR NOT EXISTS (SELECT 1 FROM clients WHERE name = ?1 COLLATE NOCASE)
           RETURNING id`,
        )
        .bind(...values, appleName === undefined ? 0 : 1)
        .first<{ id: number }>();
  if (!row)
    return { outcome: 'refused', status: appleName === undefined ? 404 : 409 };
  return { outcome: 'done', id: row.id };
}
