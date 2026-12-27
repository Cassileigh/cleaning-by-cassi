import {
  importPushKeys,
  readSubscription,
  sendPushes,
  type PushMessage,
  type PushSubscriptionKeys,
} from '../web-push-engine';
import site from '../../engineering.config.json';
import type { AccountBindings } from './actions';
import { tokenDigest, type Database, type Person } from './store';

export const MAX_PUSH_DEVICES = 10;
export type PushDevice = { id: number; device: string; current: number };
type SavedDevice = PushSubscriptionKeys & { id: number };

// Never a name, address or anything else from the request: this shows on a locked phone.
const NEW_QUOTE = {
  title: 'New quote request',
  body: 'Someone just asked for a quote. The details are in your email.',
  url: '/clients/quotes',
};

/** Saves this browser for the signed-in person. False when it isn't a real subscription. */
export async function savePushDevice(
  db: Database,
  person: Person,
  token: string,
  json: string,
  device: string,
  now = Date.now(),
) {
  const subscription = readSubscription(json);
  if (!subscription) return false;
  await db.batch([
    db
      .prepare(
        `INSERT INTO push_devices (person_id, device_id, endpoint, p256dh, auth, device, created_at)
         SELECT ?1, public_id, ?2, ?3, ?4, ?5, ?6 FROM sessions WHERE token_hash = ?7
         ON CONFLICT (endpoint) DO UPDATE SET
           person_id = excluded.person_id, device_id = excluded.device_id,
           p256dh = excluded.p256dh, auth = excluded.auth, device = excluded.device`,
      )
      .bind(
        person.id,
        subscription.endpoint,
        subscription.p256dh,
        subscription.auth,
        device,
        now,
        await tokenDigest(token),
      ),
    // The newest ones stay, so an old browser can never keep a new phone out.
    db
      .prepare(
        `DELETE FROM push_devices WHERE person_id = ?1 AND id NOT IN (
           SELECT id FROM push_devices WHERE person_id = ?1 ORDER BY id DESC LIMIT ?2
         )`,
      )
      .bind(person.id, MAX_PUSH_DEVICES),
  ]);
  return true;
}

export async function removePushDevice(
  db: Database,
  personId: number,
  by: { endpoint: string } | { id: number },
) {
  const [column, value] =
    'id' in by ? ['id', by.id] : (['endpoint', by.endpoint] as const);
  await db
    .prepare(`DELETE FROM push_devices WHERE person_id = ? AND ${column} = ?`)
    .bind(personId, value)
    .run();
}

export async function listPushDevices(
  db: Database,
  personId: number,
  token: string,
): Promise<PushDevice[]> {
  const { results } = await db
    .prepare(
      `SELECT id, device, device_id = (SELECT public_id FROM sessions WHERE token_hash = ?) AS current
       FROM push_devices WHERE person_id = ? ORDER BY id DESC`,
    )
    .bind(await tokenDigest(token), personId)
    .all<PushDevice>();
  return results;
}

async function deliver(
  db: Database,
  setting: string | undefined,
  devices: SavedDevice[],
  message: PushMessage,
) {
  const keys = await importPushKeys(setting);
  if (!keys || !devices.length) return 0;
  const results = await sendPushes(devices, message, keys, site.origin);
  const changes = devices.flatMap(({ id }, index) =>
    results[index] === 'gone'
      ? [db.prepare('DELETE FROM push_devices WHERE id = ?').bind(id)]
      : results[index] === 'sent'
        ? [
            db
              .prepare('UPDATE push_devices SET last_sent_at = ? WHERE id = ?')
              .bind(Date.now(), id),
          ]
        : [],
  );
  if (changes.length) await db.batch(changes);
  return results.filter((result) => result === 'sent').length;
}

/** Tells every active owner's devices about a quote the business email already holds. */
export async function announceQuote(env: AccountBindings) {
  const db = env.ACCOUNTS;
  if (!db || !env.WEB_PUSH_KEYS) return 0;
  const { results } = await db
    .prepare(
      `SELECT push_devices.id, endpoint, p256dh, auth
       FROM push_devices JOIN people ON people.id = push_devices.person_id
       WHERE people.active = 1 AND people.role = 'owner'
       ORDER BY push_devices.id DESC LIMIT 40`,
    )
    .all<SavedDevice>();
  // A tag of its own, so two quotes show as two notifications.
  const tag = `quote-${crypto.randomUUID().slice(0, 8)}`;
  return deliver(db, env.WEB_PUSH_KEYS, results, { ...NEW_QUOTE, tag });
}

/** Sends a test to one of this person's own devices. */
export async function testPushDevice(
  env: AccountBindings,
  personId: number,
  endpoint: string,
) {
  const db = env.ACCOUNTS;
  if (!db) return 0;
  const { results } = await db
    .prepare(
      `SELECT id, endpoint, p256dh, auth FROM push_devices
       WHERE person_id = ? AND endpoint = ?`,
    )
    .bind(personId, endpoint)
    .all<SavedDevice>();
  return deliver(db, env.WEB_PUSH_KEYS, results, {
    title: 'Notifications are on',
    body: 'You’ll hear about new quote requests on this device.',
    url: '/account',
    tag: 'test',
  });
}
