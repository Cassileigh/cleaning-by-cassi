import type { FeedEvent } from '../calendar-feed';
import { appleClientName, appleVisits, DAYS_AHEAD } from './apple';
import { listKept, titleKey } from './apple-regulars';
import { addDays, TIME_ZONE, validDay, weekday } from './calendar';
import { defaultClientFields, listClients, type Client } from './clients';
import type { Database } from './store';

export type AppleReview = {
  event: FeedEvent;
  name: string;
  matches: Client[];
};

const key = (name: string) => titleKey(name).replace(/\s+/g, ' ');

/** Only owners call this. A regular's explicit link takes priority over a name. */
export async function reviewApple(
  db: Database,
  from: string,
  to = addDays(from, DAYS_AHEAD),
  profiles?: Client[],
) {
  const events = await appleVisits(db, TIME_ZONE, from, to);
  if (!events.length) return [];
  const [clients, kept] = await Promise.all([
    profiles ?? listClients(db, true),
    listKept(db),
  ]);
  // Older imports may have saved the full title. Match them without renaming them.
  const names = Map.groupBy(clients, (client) =>
    key(appleClientName(client.name)),
  );
  const ids = new Map(clients.map((client) => [client.id, client]));
  const links = new Map(
    kept.map((item) => [titleKey(item.title), ids.get(item.client_id)]),
  );
  return events.map((event) => {
    const name = appleClientName(event.title);
    const linked = links.get(titleKey(event.title));
    const matches = linked
      ? [linked]
      : name
        ? (names.get(key(name)) ?? [])
        : [];
    const atHome =
      matches.length > 1 && event.place
        ? matches.filter((client) => key(client.address) === key(event.place))
        : [];
    return { event, name, matches: atHome.length === 1 ? atHome : matches };
  });
}

/** One reminder per person, with the first date needing attention. */
export function appleReminders(reviews: AppleReview[]) {
  const groups = Map.groupBy(
    reviews,
    ({ event, name }) => key(name) || event.on + ' ' + event.time,
  );
  return [...groups.values()].flatMap((group) => {
    const missing = group.filter(
      (item) => item.event.amountCents === undefined,
    );
    const unmatched = group.find(
      (item) => item.matches.length !== 1 || !item.matches[0].active,
    );
    const item = unmatched ?? missing[0];
    return item ? [{ ...item, missing: missing.map((row) => row.event) }] : [];
  });
}

/** A visit-specific link, with no name, address, payment or feed URL in the query. */
export async function appleRef(event: FeedEvent) {
  const bytes = new TextEncoder().encode(
    JSON.stringify([
      event.on,
      event.time,
      event.minutes,
      event.title,
      event.place,
      event.amountCents,
    ]),
  );
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(hash, (byte) => byte.toString(16).padStart(2, '0')).join(
    '',
  );
}

export async function reviewForAdd(db: Database, day: string, ref: string) {
  if (!validDay(day) || !/^[a-f0-9]{64}$/.test(ref)) return null;
  const reviews = await reviewApple(db, day, day);
  for (const item of reviews) {
    if (item.name && (await appleRef(item.event)) === ref) return item;
  }
  return null;
}

export function fieldsFromApple(event: FeedEvent) {
  return {
    ...defaultClientFields(),
    name: appleClientName(event.title),
    address: event.place,
    minutes: String(Math.max(30, event.minutes)),
    preferred_day: String(weekday(event.on)),
    preferred_time: event.time,
    rate:
      event.amountCents === undefined
        ? ''
        : (event.amountCents / 100).toFixed(2),
  };
}
