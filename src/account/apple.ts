import {
  feedAddress,
  parseFeed,
  readFeed,
  type FeedEvent,
} from '../calendar-feed';
import { parseFormRequest } from '../form-request-engine';
import type { Database } from './store';

// Visits read from the owners' published Apple calendar. Nothing is ever written back.
const FRESH_MS = 15 * 60_000;
const RETRY_MS = 5 * 60_000;
const DAY_MS = 86_400_000;
const DAYS_BACK = 100;
export const DAYS_AHEAD = 400;

type Row = {
  link: string;
  visits: string;
  skipped: number;
  unclear: number;
  read_at: number;
  tried_at: number;
};
export type AppleState = {
  visits: number;
  skipped: number;
  unclear: number;
  readAt: number;
  failing: boolean;
};
export type AppleChange =
  'connected' | 'disconnected' | 'link' | 'unreachable' | number;

const row = (db: Database) =>
  db
    .prepare(
      'SELECT link, visits, skipped, unclear, read_at, tried_at FROM apple_calendar WHERE id = 1',
    )
    .first<Row>();
async function load(link: string, zone: string, now: number) {
  const text = await readFeed(link);
  if (text === null) return null;
  const day = (offset: number) =>
    new Date(now + offset * DAY_MS).toISOString().slice(0, 10);
  return parseFeed(text, zone, day(-DAYS_BACK), day(DAYS_AHEAD));
}

export async function changeApple(
  db: Database,
  request: Request,
  zone: string,
  now = Date.now(),
): Promise<AppleChange> {
  if (request.headers.get('origin') !== new URL(request.url).origin) return 403;
  const parsed = await parseFormRequest(request, {
    maxBytes: 5_000,
    trapField: 'faxNumber',
    repeatableFields: new Set(),
    multilineFields: new Set(),
  });
  if (!parsed.ok) return parsed.status;
  if (parsed.data.get('do') === 'disconnect') {
    await db.prepare('DELETE FROM apple_calendar').run();
    return 'disconnected';
  }
  const link = feedAddress(String(parsed.data.get('link') ?? ''));
  if (!link || link.length > 1000) return 'link';
  const feed = await load(link, zone, now);
  if (!feed) return 'unreachable';
  await db
    .prepare(
      `INSERT OR REPLACE INTO apple_calendar
         (id, link, visits, skipped, unclear, read_at, tried_at)
       VALUES (1, ?1, ?2, ?3, ?4, ?5, ?5)`,
    )
    .bind(link, JSON.stringify(feed.events), feed.skipped, feed.unclear, now)
    .run();
  return 'connected';
}

/** Timed Apple visits between two days, read again when the copy is getting old. */
export async function appleVisits(
  db: Database,
  zone: string,
  from: string,
  to: string,
  now = Date.now(),
): Promise<FeedEvent[]> {
  const saved = await row(db);
  if (!saved) return [];
  let events = JSON.parse(saved.visits) as FeedEvent[];
  if (now - saved.read_at >= FRESH_MS && now - saved.tried_at >= RETRY_MS) {
    const feed = await load(saved.link, zone, now);
    // A failed read keeps the last good copy, and waits before trying again.
    if (feed) events = feed.events;
    await (
      feed
        ? db
            .prepare(
              `UPDATE apple_calendar SET visits = ?, skipped = ?, unclear = ?,
                 read_at = ?, tried_at = ? WHERE link = ?`,
            )
            .bind(
              JSON.stringify(events),
              feed.skipped,
              feed.unclear,
              now,
              now,
              saved.link,
            )
        : db
            .prepare('UPDATE apple_calendar SET tried_at = ? WHERE link = ?')
            .bind(now, saved.link)
    ).run();
  }
  return events.filter(({ on }) => on >= from && on <= to);
}

export async function appleState(db: Database): Promise<AppleState | null> {
  const saved = await row(db);
  return (
    saved && {
      visits: (JSON.parse(saved.visits) as FeedEvent[]).length,
      skipped: saved.skipped,
      unclear: saved.unclear,
      readAt: saved.read_at,
      failing: saved.tried_at > saved.read_at,
    }
  );
}
