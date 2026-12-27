import { parseFormRequest } from '../form-request-engine';
import { addDays, homeZip, listVisits, localDay, type Visit } from './calendar';
import { defaultClientFields, type ClientFields } from './clients';
import {
  knownPlace,
  LOOK_WEEKS,
  newClientDays,
  type DayChoice,
} from './new-client-days';
import { townOf, zipOf } from './route';
import { listBlocks } from './schedule';
import type { Database } from './store';

export const KEEP_DAYS = 60;
const KEEP_MS = KEEP_DAYS * 86_400_000;
/** A first guess for planning only; the request doesn't say how long a visit takes. */
export const USUAL_MINUTES = 180;
/** Keeps the page quick; older requests can still use the New client page. */
const SUGGEST_FOR = 10;

export type QuoteRequest = {
  id: number;
  name: string;
  email: string;
  phone: string;
  address: string;
  frequency: string;
  answers: [string, string][];
  received_at: number;
  client_id: number | null;
  client: string | null;
};
type Row = Omit<QuoteRequest, 'answers'> & { answers: string };

/** Keeps an accepted request. A repeated send of the same request is kept once. */
export async function saveQuoteRequest(
  db: Database,
  key: string,
  request: Pick<
    QuoteRequest,
    'name' | 'email' | 'phone' | 'address' | 'frequency' | 'answers'
  >,
) {
  await db
    .prepare(
      `INSERT INTO quote_requests (delivery_key, name, email, phone, address, frequency, answers, received_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (delivery_key) DO NOTHING`,
    )
    .bind(
      key,
      request.name,
      request.email,
      request.phone,
      request.address,
      request.frequency,
      JSON.stringify(request.answers.filter(([, answer]) => answer)),
      Date.now(),
    )
    .run();
}

/** Removes every copy older than 60 days, whether or not it became a client. */
export async function clearOldQuoteRequests(db: Database, now = Date.now()) {
  await db
    .prepare('DELETE FROM quote_requests WHERE received_at <= ?')
    .bind(now - KEEP_MS)
    .run();
}

const COLUMNS = `q.id, q.name, q.email, q.phone, q.address, q.frequency, q.answers,
  q.received_at, q.client_id, c.name AS client
  FROM quote_requests q LEFT JOIN clients c ON c.id = q.client_id`;
const read = (row: Row): QuoteRequest => ({
  ...row,
  answers: JSON.parse(row.answers),
});

/** Newest first. A copy past its 60 days is never shown, even before it is cleared. */
export async function listQuoteRequests(db: Database, now = Date.now()) {
  const { results } = await db
    .prepare(
      `SELECT ${COLUMNS} WHERE q.received_at > ?
       ORDER BY q.client_id IS NOT NULL, q.received_at DESC, q.id DESC LIMIT 200`,
    )
    .bind(now - KEEP_MS)
    .all<Row>();
  return results.map(read);
}
export async function findQuoteRequest(
  db: Database,
  id: string | null,
  now = Date.now(),
) {
  if (!/^[1-9]\d{0,14}$/.test(id ?? '')) return null;
  const row = await db
    .prepare(`SELECT ${COLUMNS} WHERE q.id = ? AND q.received_at > ?`)
    .bind(Number(id), now - KEEP_MS)
    .first<Row>();
  return row && read(row);
}
export async function countWaitingQuotes(db: Database, now = Date.now()) {
  const row = await db
    .prepare(
      'SELECT count(*) AS waiting FROM quote_requests WHERE client_id IS NULL AND received_at > ?',
    )
    .bind(now - KEEP_MS)
    .first<{ waiting: number }>();
  return row?.waiting ?? 0;
}

const REPEATS: Record<string, string> = {
  'one-time': 'none',
  weekly: 'weekly',
  'every-2-weeks': 'every-2-weeks',
  monthly: 'monthly',
};
/** How often they asked for, or null while they aren't sure. */
export const askedRepeat = (request: Pick<QuoteRequest, 'frequency'>) =>
  REPEATS[request.frequency] ?? null;

const NOTE_LIMIT = 1000;
/** A new profile filled in from a request, for the owner to check before saving. */
export function profileFrom(request: QuoteRequest): ClientFields {
  const notes = `From their quote request:\n${request.answers
    .map(([question, answer]) => `${question}: ${answer}`)
    .join('\n')}`;
  return {
    ...defaultClientFields(),
    name: request.name,
    email: request.email,
    phone: request.phone,
    address: request.address,
    frequency: askedRepeat(request) ?? 'none',
    notes: request.answers.length
      ? notes.length > NOTE_LIMIT
        ? `${notes.slice(0, NOTE_LIMIT - 1)}…`
        : notes
      : '',
  };
}

const digits = (phone: string) => phone.replace(/\D/g, '').slice(-10);
/** Clients who share this request's email or phone number, archived ones included. */
export function sameContact<T extends { email: string; phone: string }>(
  request: Pick<QuoteRequest, 'email' | 'phone'>,
  clients: T[],
) {
  const phone = digits(request.phone);
  return clients.filter(
    (client) =>
      (client.email &&
        client.email.toLowerCase() === request.email.toLowerCase()) ||
      (phone.length === 10 && digits(client.phone) === phone),
  );
}

export type Suggestion = { place: string; choices: DayChoice[] };
/** Best days for the newest waiting requests with a known place. It writes nothing. */
export async function suggestDays(
  db: Database,
  requests: QuoteRequest[],
  today = localDay(),
) {
  const from = addDays(today, 1);
  const to = addDays(from, LOOK_WEEKS * 7 - 1);
  const [visits, blocks, home]: [
    Visit[],
    Awaited<ReturnType<typeof listBlocks>>,
    string,
  ] = await Promise.all([
    listVisits(db, from, to),
    listBlocks(db, from, to),
    homeZip(db),
  ]);
  const found = new Map<number, Suggestion>();
  for (const request of requests) {
    const place = placeOf(request.address);
    if (!place || request.client_id) continue;
    if (found.size === SUGGEST_FOR) break;
    found.set(request.id, {
      place,
      choices: newClientDays(
        {
          place,
          minutes: USUAL_MINUTES,
          repeats: askedRepeat(request) ?? 'every-2-weeks',
          day: null,
        },
        visits,
        blocks,
        from,
        home,
      ).slice(0, 3),
    });
  }
  return found;
}
/** The known ZIP code or town in an address. The street is never used. */
export function placeOf(address: string) {
  const zip = zipOf(address);
  if (zip) return knownPlace(zip);
  // Many people leave the state out.
  const town = townOf(address) ?? townOf(`${address}, WI`);
  return town ? knownPlace(`${town}, WI`) : null;
}

/** Joins a request to the profile made from it. An earlier link is never replaced. */
export async function linkQuoteRequest(
  db: Database,
  id: number,
  clientId: number,
) {
  await db
    .prepare(
      'UPDATE quote_requests SET client_id = ? WHERE id = ? AND client_id IS NULL',
    )
    .bind(clientId, id)
    .run();
}

/** Deletes one request early, after its page asked to be sure. */
export async function deleteQuoteRequest(
  db: Database,
  personId: number,
  request: Request,
): Promise<number> {
  if (request.headers.get('origin') !== new URL(request.url).origin) return 403;
  const parsed = await parseFormRequest(request, {
    maxBytes: 2_000,
    trapField: 'faxNumber',
    repeatableFields: new Set(),
    multilineFields: new Set(),
  });
  if (!parsed.ok) return parsed.status;
  const value = (name: string) => String(parsed.data.get(name) ?? '');
  if (
    value('do') !== 'delete' ||
    value('confirm') !== 'yes' ||
    !/^[1-9]\d{0,14}$/.test(value('id'))
  )
    return 400;
  await db
    .prepare(
      `DELETE FROM quote_requests WHERE id = ? AND EXISTS
       (SELECT 1 FROM people WHERE id = ? AND role = 'owner' AND active = 1)`,
    )
    .bind(Number(value('id')), personId)
    .run();
  return 303;
}
