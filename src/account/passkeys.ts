import { contentDigest } from '../form-engine';
import {
  checkPasskey,
  newPasskeyOptions,
  passkeySignInOptions,
  passkeySite,
  readNewPasskey,
  type Passkey,
} from '../passkey-engine';
import { SITE_TITLE } from '../consts';
import { isToken, type Database, type Person } from './store';

export const PASSKEY_MINUTES = 5;
export const MAX_PASSKEYS = 10;
export type SavedPasskey = {
  id: number;
  device: string;
  created_at: number;
  last_used_at: number | null;
};
const digest = (browser: string) => contentDigest(['passkey', browser]);

/** Saves a challenge for this browser: to add a passkey, or to sign in when no person. */
export async function passkeyOptions(
  db: Database,
  requestUrl: string,
  browser: string,
  person: Person | null,
  now = Date.now(),
) {
  const site = passkeySite(requestUrl);
  let options;
  if (person) {
    const { results } = await db
      .prepare(
        'SELECT credential_id AS id, transports FROM passkeys WHERE person_id = ?',
      )
      .bind(person.id)
      .all<Pick<Passkey, 'id' | 'transports'>>();
    if (results.length >= MAX_PASSKEYS) return null;
    options = await newPasskeyOptions(
      site,
      SITE_TITLE,
      {
        handle: `person:${person.id}`,
        account: person.email,
        name: person.name,
      },
      results,
    );
  } else options = await passkeySignInOptions(site);
  await db.batch([
    db.prepare('DELETE FROM passkey_challenges WHERE expires_at < ?').bind(now),
    db
      .prepare(
        `INSERT INTO passkey_challenges (browser_hash, person_id, challenge, expires_at)
         VALUES (?, ?, ?, ?)`,
      )
      .bind(
        await digest(browser),
        person?.id ?? null,
        options.challenge,
        now + PASSKEY_MINUTES * 60_000,
      ),
  ]);
  return options;
}

/** Deleted as it is read, so a challenge works once whatever happens next. */
async function takeChallenge(
  db: Database,
  browser: string | undefined,
  personId: number | null,
  now: number,
) {
  if (!isToken(browser)) return null;
  const row = await db
    .prepare(
      `DELETE FROM passkey_challenges WHERE browser_hash = ? AND expires_at > ?
       RETURNING person_id, challenge`,
    )
    .bind(await digest(browser), now)
    .first<{ person_id: number | null; challenge: string }>();
  return row && row.person_id === personId ? row.challenge : null;
}

export async function addPasskey(
  db: Database,
  requestUrl: string,
  browser: string | undefined,
  person: Person,
  response: string,
  device: string,
  now = Date.now(),
) {
  const challenge = await takeChallenge(db, browser, person.id, now);
  const made =
    challenge &&
    (await readNewPasskey(passkeySite(requestUrl), challenge, response));
  if (!made) return false;
  const saved = await db
    .prepare(
      `INSERT INTO passkeys (credential_id, person_id, public_key, counter, transports, device, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT (credential_id) DO NOTHING`,
    )
    .bind(
      made.id,
      person.id,
      made.publicKey,
      made.counter,
      made.transports,
      device,
      now,
    )
    .run();
  return saved.meta.changes === 1;
}

/** Returns whose passkey answered this browser's challenge. */
export async function redeemPasskey(
  db: Database,
  requestUrl: string,
  browser: string | undefined,
  response: string,
  now = Date.now(),
): Promise<number | null> {
  const challenge = await takeChallenge(db, browser, null, now);
  if (!challenge) return null;
  const checked = await checkPasskey(
    passkeySite(requestUrl),
    challenge,
    response,
    (id) =>
      db
        .prepare(
          `SELECT credential_id AS id, public_key AS publicKey, counter, transports, person_id
           FROM passkeys JOIN people ON people.id = passkeys.person_id
           WHERE credential_id = ? AND people.active = 1`,
        )
        .bind(id)
        .first<Passkey & { person_id: number }>(),
  );
  if (!checked) return null;
  await db
    .prepare(
      'UPDATE passkeys SET counter = ?, last_used_at = ? WHERE credential_id = ?',
    )
    .bind(checked.counter, now, checked.passkey.id)
    .run();
  return checked.passkey.person_id;
}

export async function listPasskeys(db: Database, personId: number) {
  const { results } = await db
    .prepare(
      'SELECT id, device, created_at, last_used_at FROM passkeys WHERE person_id = ? ORDER BY id',
    )
    .bind(personId)
    .all<SavedPasskey>();
  return results;
}

export async function removePasskey(
  db: Database,
  personId: number,
  id: number,
) {
  await db
    .prepare('DELETE FROM passkeys WHERE id = ? AND person_id = ?')
    .bind(id, personId)
    .run();
}
