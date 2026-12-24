import { contentDigest } from '../form-engine';

export type Database = import('../../worker-configuration').Env['ACCOUNTS'];

const MINUTE = 60_000;
export const CODE_MINUTES = 10;
export const CODE_ATTEMPTS = 5;
export const CODES_PER_HOUR = 10;
export const SESSION_DAYS = 30;
const SESSION_MS = SESSION_DAYS * 24 * 60 * MINUTE;
const SEEN_EVERY_MS = 10 * MINUTE;

export type Person = {
  id: number;
  email: string;
  name: string;
  role: 'owner' | 'customer';
};
export type Device = {
  public_id: string;
  device: string;
  last_seen_at: number;
  current: number;
};

export function randomToken() {
  return Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
}
export const isToken = (value?: string): value is string =>
  /^[0-9a-f]{64}$/.test(value ?? '');

// Eight digits, drawn without modulo bias.
export function randomCode() {
  const limit = 4_200_000_000;
  const value = new Uint32Array(1);
  do crypto.getRandomValues(value);
  while (value[0] >= limit);
  return String(value[0] % 100_000_000).padStart(8, '0');
}

// The browser's own token is part of the digest, so a copy of the database is
// not enough to work a code out.
const codeDigest = (browser: string, code: string) =>
  contentDigest(['code', browser, code]);
export const tokenDigest = (token: string) => contentDigest(['token', token]);
const digest = tokenDigest;

/** Saves a code for a known, active address. Null when nothing may be sent. */
export async function issueCode(
  db: Database,
  email: string,
  browser: string,
  now = Date.now(),
): Promise<{ code: string; person: Person } | null> {
  const code = randomCode();
  const hashes = [await digest(browser), await codeDigest(browser, code)];
  await db.batch([
    db
      .prepare('DELETE FROM sign_in_codes WHERE created_at < ?')
      .bind(now - 24 * 60 * MINUTE),
    db.prepare('DELETE FROM sessions WHERE expires_at < ?').bind(now),
  ]);
  const saved = await db
    .prepare(
      `INSERT INTO sign_in_codes (person_id, browser_hash, code_hash, expires_at, created_at)
       SELECT people.id, ?1, ?2, ?3, ?4 FROM people
       WHERE people.email = ?5 AND people.active = 1 AND (
         SELECT COUNT(*) FROM sign_in_codes
         WHERE person_id = people.id AND created_at > ?6
       ) < ?7
       RETURNING person_id`,
    )
    .bind(
      ...hashes,
      now + CODE_MINUTES * MINUTE,
      now,
      email,
      now - 60 * MINUTE,
      CODES_PER_HOUR,
    )
    .first<{ person_id: number }>();
  if (!saved) return null;
  const person = await db
    .prepare('SELECT id, email, name, role FROM people WHERE id = ?')
    .bind(saved.person_id)
    .first<Person>();
  return person && { code, person };
}

/** Spends one try, then the code itself. Returns whose code it was. */
export async function redeemCode(
  db: Database,
  browser: string,
  code: string,
  now = Date.now(),
): Promise<number | null> {
  // Counted before comparing, so parallel guesses cannot share a try.
  const row = await db
    .prepare(
      `UPDATE sign_in_codes SET attempts = attempts + 1
       WHERE id = (
         SELECT id FROM sign_in_codes WHERE browser_hash = ?1
         ORDER BY id DESC LIMIT 1
       ) AND used_at IS NULL AND expires_at > ?2 AND attempts < ?3
       RETURNING id, person_id, code_hash`,
    )
    .bind(await digest(browser), now, CODE_ATTEMPTS)
    .first<{ id: number; person_id: number; code_hash: string }>();
  if (!row || row.code_hash !== (await codeDigest(browser, code))) return null;
  const spent = await db
    .prepare(
      'UPDATE sign_in_codes SET used_at = ? WHERE id = ? AND used_at IS NULL',
    )
    .bind(now, row.id)
    .run();
  return spent.meta.changes === 1 ? row.person_id : null;
}

export async function startSession(
  db: Database,
  personId: number,
  device: string,
  now = Date.now(),
) {
  const token = randomToken();
  await db
    .prepare(
      `INSERT INTO sessions (token_hash, public_id, person_id, device, created_at, last_seen_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      await digest(token),
      randomToken().slice(0, 24),
      personId,
      device,
      now,
      now,
      now + SESSION_MS,
    )
    .run();
  return token;
}

export async function findSession(
  db: Database,
  token: string | undefined,
  now = Date.now(),
): Promise<Person | null> {
  if (!isToken(token)) return null;
  const hash = await digest(token);
  const row = await db
    .prepare(
      `SELECT people.id, people.email, people.name, people.role, sessions.last_seen_at
       FROM sessions JOIN people ON people.id = sessions.person_id
       WHERE sessions.token_hash = ? AND sessions.expires_at > ? AND people.active = 1`,
    )
    .bind(hash, now)
    .first<Person & { last_seen_at: number }>();
  if (!row) return null;
  const { last_seen_at, ...person } = row;
  if (now - last_seen_at > SEEN_EVERY_MS)
    await db
      .prepare('UPDATE sessions SET last_seen_at = ? WHERE token_hash = ?')
      .bind(now, hash)
      .run();
  return person;
}

export async function endSession(db: Database, token: string | undefined) {
  if (!isToken(token)) return;
  const hash = await digest(token);
  // Its notifications stop too.
  await db.batch([
    db
      .prepare(
        `DELETE FROM push_devices
         WHERE device_id = (SELECT public_id FROM sessions WHERE token_hash = ?)`,
      )
      .bind(hash),
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(hash),
  ]);
}

/** Signs out this person's other devices: one by its id, or all of them. */
export async function endOtherSessions(
  db: Database,
  personId: number,
  token: string,
  publicId: string | null,
) {
  const values = [personId, await digest(token), publicId] as const;
  await db.batch([
    db
      .prepare(
        `DELETE FROM push_devices WHERE person_id = ?1
         AND device_id != (SELECT public_id FROM sessions WHERE token_hash = ?2)
         AND (?3 IS NULL OR device_id = ?3)`,
      )
      .bind(...values),
    db
      .prepare(
        `DELETE FROM sessions WHERE person_id = ?1 AND token_hash != ?2
         AND (?3 IS NULL OR public_id = ?3)`,
      )
      .bind(...values),
  ]);
}

export async function listDevices(
  db: Database,
  personId: number,
  token: string,
  now = Date.now(),
): Promise<Device[]> {
  const { results } = await db
    .prepare(
      `SELECT public_id, device, last_seen_at, token_hash = ? AS current
       FROM sessions WHERE person_id = ? AND expires_at > ?
       ORDER BY current DESC, last_seen_at DESC LIMIT 50`,
    )
    .bind(await digest(token), personId, now)
    .all<Device>();
  return results;
}

/** A short label such as "iPhone · Safari", with no version or other detail. */
export function describeDevice(userAgent: string | null) {
  const agent = (userAgent ?? '').slice(0, 512);
  const first = (names: [RegExp, string][]) =>
    names.find(([pattern]) => pattern.test(agent))?.[1];
  return (
    [
      first([
        [/iPad/, 'iPad'],
        [/iPhone|iPod/, 'iPhone'],
        [/Android/, 'Android'],
        [/CrOS/, 'Chromebook'],
        [/Macintosh/, 'Mac'],
        [/Windows/, 'Windows'],
        [/Linux/, 'Linux'],
      ]),
      first([
        [/Edg(e|A|iOS)?\//, 'Edge'],
        [/SamsungBrowser\//, 'Samsung Internet'],
        [/(Firefox|FxiOS)\//, 'Firefox'],
        [/(Chrome|CriOS)\//, 'Chrome'],
        [/Safari\//, 'Safari'],
      ]),
    ]
      .filter(Boolean)
      .join(' · ') || 'A browser'
  );
}
