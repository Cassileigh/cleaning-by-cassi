import { HOME_BASE } from '../consts';
import type { FeedEvent } from '../calendar-feed';
import towns from './town-places.json';
import places from './zip-places.json';

// Drive times come from ZIP code centers kept in this repository, so no client
// address is ever sent to a map service. They are estimates, and say so.
const MILES_PER_DEGREE = 69;
const ROADS_ARE_LONGER = 1.25;
export const UNKNOWN_DRIVE = 20;
const LONG_WAIT = 60;
const LONG_DRIVE = 45;
/** Driving saved that is worth suggesting a change for. */
export const WORTH_MOVING = 10;
export const DAY_START = 8 * 60;
export const DAY_END = 18 * 60;

export type Stop = {
  client: string;
  address: string;
  start: number;
  minutes: number;
  /** Set on the visit being planned. */
  planned?: boolean;
  href?: string;
  /** Read from the Apple calendar. */
  apple?: boolean;
  appleEvent?: FeedEvent;
};
export type Leg = {
  drive: number | null;
  gap: number;
  problem: 'overlap' | 'tight' | 'wait' | 'far' | null;
  message: string;
};
export type DayPlan = {
  stops: Stop[];
  /** legs[n] joins stops[n] and stops[n + 1]. */
  legs: Leg[];
  cleaning: number;
  /** Every drive of the day, with the trips from and back home once a home is set. */
  driving: number;
  unknown: boolean;
  /** Minutes from home to the first stop, and from the last one back. */
  out: number | null;
  back: number | null;
};
export type Slot = {
  start: number;
  /** Minutes from the nearest other home that day. */
  drive: number;
  /** Driving this visit adds to the whole day. */
  added: number;
  wait: number;
  near: string;
  known: boolean;
};

const table = places as unknown as Record<string, [number, number]>;
export function zipOf(address: string) {
  const zips = address.match(/\b\d{5}(?=(?:-\d{4})?\b)/g) ?? [];
  // A five-digit house number comes first, so the last known one is the ZIP.
  return zips.filter((zip) => Object.hasOwn(table, zip)).at(-1) ?? null;
}

const townTable = towns as unknown as Record<string, readonly [number, number]>;
/** The Wisconsin town an address names, for when it has no ZIP code. */
export function townOf(address: string) {
  const state = [...address.matchAll(/[\s,]+(?:WI|Wisconsin)\b/gi)].at(-1);
  if (!state) return null;
  const start = ` ${address
    .slice(0, state.index)
    .toLowerCase()
    .replace(/[^a-z]+/g, ' ')
    .trim()}`;
  let found: string | null = null;
  // The longest name wins, so "New London" isn't read as a place called London.
  for (const town of Object.keys(townTable))
    if (start.endsWith(` ${town}`) && town.length > (found?.length ?? 0))
      found = town;
  return found;
}

function position(place: string): readonly [number, number] | null {
  if (place === HOME_BASE.name) return HOME_BASE.position;
  const zip = zipOf(place);
  if (zip) return table[zip];
  const town = townOf(place);
  return town ? townTable[town] : null;
}

/** Estimated road miles between two ZIP code centers, never a measured route. */
export function driveMiles(from: string, to: string): number | null {
  const [a, b] = [position(from), position(to)];
  if (!a || !b) return null;
  const [[latA, lonA], [latB, lonB]] = [a, b];
  const squeeze = Math.cos((((latA + latB) / 2) * Math.PI) / 180);
  return (
    Math.hypot(latA - latB, (lonA - lonB) * squeeze) *
    MILES_PER_DEGREE *
    ROADS_ARE_LONGER
  );
}

export function driveMinutes(from: string, to: string): number | null {
  const miles = driveMiles(from, to);
  if (miles === null) return null;
  const driving =
    (Math.min(miles, 10) / 30 + Math.max(0, miles - 10) / 50) * 60;
  return Math.max(10, Math.ceil((driving + 4) / 5) * 5);
}

const trip = (from: string, to: string) =>
  driveMinutes(from, to) ?? UNKNOWN_DRIVE;

export const toMinutes = (time: string) =>
  Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
export const toTime = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
export function span(minutes: number) {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return (
    [
      hours && `${hours} hour${hours === 1 ? '' : 's'}`,
      rest && `${rest} minute${rest === 1 ? '' : 's'}`,
    ]
      .filter(Boolean)
      .join(' ') || 'no time'
  );
}

function leg(from: Stop, to: Stop): Leg {
  const drive = driveMinutes(from.address, to.address);
  const gap = to.start - (from.start + from.minutes);
  const pair = `${from.client} and ${to.client}`;
  if (gap < 0)
    return { drive, gap, problem: 'overlap', message: `${pair} overlap.` };
  if (drive !== null && gap < drive)
    return {
      drive,
      gap,
      problem: 'tight',
      message: `The drive from ${from.client} to ${to.client} takes about ${span(drive)}, but there’s ${gap ? `only ${span(gap)}` : 'no time'} between them.`,
    };
  if (drive !== null && drive >= LONG_DRIVE)
    return {
      drive,
      gap,
      problem: 'far',
      message: `${pair} are about ${span(drive)} apart.`,
    };
  if (gap - (drive ?? 0) >= LONG_WAIT)
    return {
      drive,
      gap,
      problem: 'wait',
      message: `${span(gap - (drive ?? 0))} with nothing to do between ${pair}.`,
    };
  return { drive, gap, problem: null, message: '' };
}

export function planDay(list: Stop[], home = ''): DayPlan {
  const stops = [...list].sort(
    (a, b) => a.start - b.start || a.minutes - b.minutes,
  );
  const legs = stops.slice(1).map((stop, index) => leg(stops[index], stop));
  const trips = home && stops.length ? [stops[0], stops.at(-1)!] : [];
  const [out = null, back = null] = trips.map(({ address }) =>
    driveMinutes(home, address),
  );
  const drives = [
    ...legs.map(({ drive }) => drive),
    ...(trips.length ? [out, back] : []),
  ];
  return {
    stops,
    legs,
    cleaning: stops.reduce((total, stop) => total + stop.minutes, 0),
    driving: drives.reduce<number>((total, drive) => total + (drive ?? 0), 0),
    unknown: drives.includes(null),
    out,
    back,
  };
}

/** Only what the planned visit causes, not what was already on that day. */
export const plannedProblems = ({ stops, legs }: DayPlan) => {
  const problems = legs.filter(
    ({ problem }, index) =>
      problem && (stops[index].planned || stops[index + 1].planned),
  );
  // Adjacent legs cannot expose a long visit containing two shorter visits.
  for (let left = 0; left < stops.length; left++) {
    for (let right = left + 2; right < stops.length; right++) {
      const a = stops[left];
      const b = stops[right];
      if ((a.planned || b.planned) && a.start + a.minutes > b.start)
        problems.push(leg(a, b));
    }
  }
  return problems;
};

/** The least-driving order for a day, when it saves enough to be worth asking clients. */
export function shorterDay(plan: DayPlan, home = '') {
  const { stops } = plan;
  if (
    plan.unknown ||
    stops.some((stop) => stop.apple) ||
    stops.length < 3 - (home ? 1 : 0) ||
    stops.length > 7
  )
    return null;
  const cost = (order: Stop[]) =>
    planDay(
      order.map((stop, index) => ({ ...stop, start: index, minutes: 0 })),
      home,
    ).driving;
  let best = stops;
  let least = plan.driving;
  const visit = (chosen: Stop[], left: Stop[]) => {
    if (!left.length && cost(chosen) < least) {
      best = chosen;
      least = cost(chosen);
    }
    for (const next of left)
      visit(
        [...chosen, next],
        left.filter((stop) => stop !== next),
      );
  };
  visit([], stops);
  if (plan.driving - least < WORTH_MOVING) return null;
  let free = stops[0].start;
  const moved = best.map((stop, index) => {
    const drive = index
      ? driveMinutes(best[index - 1].address, stop.address)!
      : 0;
    const start = Math.ceil((free + drive) / 15) * 15;
    free = start + stop.minutes;
    return { ...stop, start };
  });
  const ends = Math.max(...stops.map((stop) => stop.start + stop.minutes));
  return free <= Math.max(DAY_END, ends)
    ? { stops: moved, saves: plan.driving - least }
    : null;
}

/** Start times that fit around a day's other visits, least driving and waiting first. */
export function openSlots(
  others: Stop[],
  visit: { address: string; minutes: number },
  home = '',
): Slot[] {
  const day = [...others].sort((a, b) => a.start - b.start);
  if (!day.length) return [];
  const slots: Slot[] = [];
  for (let index = 0; index <= day.length; index += 1) {
    const before = day[index - 1];
    const after = day[index];
    const known = [before, after].map((stop) =>
      stop ? driveMinutes(stop.address, visit.address) : 0,
    );
    const [fromBefore, toAfter] = known.map((drive) => drive ?? UNKNOWN_DRIVE);
    const free = Math.max(
      0,
      ...day.slice(0, index).map((stop) => stop.start + stop.minutes),
    );
    const start = before
      ? Math.ceil((free + fromBefore) / 15) * 15
      : Math.floor((after.start - toAfter - visit.minutes) / 15) * 15;
    const end = start + visit.minutes;
    if (start < DAY_START || end > DAY_END) continue;
    if (after && end + toAfter > after.start) continue;
    const wait = after && before ? after.start - end - toAfter : 0;
    if (wait >= LONG_WAIT || Math.max(fromBefore, toAfter) >= LONG_DRIVE)
      continue;
    const near = !before || (after && toAfter < fromBefore) ? after : before;
    slots.push({
      start,
      drive: near === after ? toAfter : fromBefore,
      // With no home set, the trips at either end of the day count as nothing.
      added:
        (before || !home ? fromBefore : trip(home, visit.address)) +
        (after || !home ? toAfter : trip(visit.address, home)) -
        ((before && after) || home
          ? trip(before?.address ?? home, after?.address ?? home)
          : 0),
      wait,
      near: near.client,
      known: known.every((drive) => drive !== null),
    });
  }
  return slots.sort((a, b) => a.added + a.wait / 4 - (b.added + b.wait / 4));
}
