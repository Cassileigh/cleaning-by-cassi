import {
  addDays,
  localDay,
  longDay,
  longMonth,
  validDay,
  weekday,
} from './account/calendar';

/** The owners' menu. Every private page shows these, in this order, by these names. */
export const SECTIONS = [
  ['/dashboard', 'Dashboard'],
  ['/calendar', 'Calendar'],
  ['/clients', 'Clients'],
  ['/business', 'Money'],
  ['/account', 'Account'],
] as const;

export type Tool = {
  href: string;
  name: string;
  emoji: string;
  about: string;
};
/** Each section's pages: its tabs, and its group of tiles on the dashboard. */
export const TOOLS: Record<string, Tool[]> = {
  '/calendar': [
    {
      href: '/calendar',
      name: 'Month',
      emoji: '📅',
      about: 'Every cleaning, month by month.',
    },
    {
      href: '/calendar/week',
      name: 'Week',
      emoji: '🗓️',
      about: 'Seven days at a time. Drag a visit to move it.',
    },
    {
      href: '/calendar/day',
      name: 'Day',
      emoji: '🚗',
      about: 'Visits in order, with drive estimates.',
    },
    {
      href: '/calendar/assistant',
      name: 'Schedule assistant',
      emoji: '🧭',
      about: 'Find less driving across the whole month.',
    },
    {
      href: '/calendar/new-client',
      name: 'Best days',
      emoji: '✨',
      about: 'See where someone new would fit.',
    },
    {
      href: '/calendar/blocks',
      name: 'Personal time',
      emoji: '🌴',
      about: 'Appointments, holidays and unavailable days.',
    },
    {
      href: '/calendar/apple',
      name: 'Apple calendar',
      emoji: '🍎',
      about: 'Read your iPhone calendar alongside your cleanings.',
    },
  ],
  '/clients': [
    {
      href: '/clients',
      name: 'All clients',
      emoji: '👥',
      about: 'Contact details, rates and preferences.',
    },
    {
      href: '/clients/quotes',
      name: 'Quote requests',
      emoji: '💌',
      about: 'New requests from the website, with days that fit.',
    },
  ],
  '/business': [
    {
      href: '/business',
      name: 'Money & mileage',
      emoji: '🧾',
      about: 'What you earned, spent and drove.',
    },
    {
      href: '/business/report',
      name: 'Year report',
      emoji: '📈',
      about: 'Visits, money and miles by month and client.',
    },
  ],
};

export const sectionOf = (path: string) => `/${path.split('/')[1] ?? ''}`;
const dayIn = (url: URL) =>
  ['on', 'proposedDate', 'date', 'starts']
    .map((name) => url.searchParams.get(name) ?? '')
    .find(validDay) ??
  (validDay(`${url.searchParams.get('month')}-01`)
    ? `${url.searchParams.get('month')}-01`
    : null);

/** This section's tabs. Month, Week and Day keep showing the same date. */
export const tabsFor = (url: URL) => {
  const day = dayIn(url);
  return (TOOLS[sectionOf(url.pathname)] ?? []).map(({ href, name }) => ({
    name,
    current: href === url.pathname,
    href: !day
      ? href
      : href === '/calendar'
        ? `${href}?month=${day.slice(0, 7)}`
        : href === '/calendar/week' || href === '/calendar/day'
          ? `${href}?on=${day}`
          : href,
  }));
};

// How deep each page is. "Back" only ever goes to a shallower page, so two pages
// can never send someone back and forth between each other.
const DEPTH: Record<string, number> = {
  '/dashboard': 0,
  '/calendar': 1,
  '/calendar/week': 1,
  '/clients': 1,
  '/business': 1,
  '/account': 1,
  '/calendar/day': 2,
  '/calendar/assistant': 2,
  '/calendar/apple': 2,
  '/calendar/import': 2,
  '/clients/quotes': 2,
  '/business/report': 2,
  '/calendar/blocks': 3,
  '/calendar/new-client': 3,
  '/calendar/regulars': 3,
  '/clients/edit': 4,
  '/calendar/edit': 5,
};
/** What a return address may carry; notices and form answers are left behind. */
const KEEP = ['month', 'on', 'id', 'archived', 'year', 'from', 'to'];
export type Back = { href: string; label: string };

const title = (url: URL) => {
  const day = dayIn(url) ?? localDay();
  switch (url.pathname) {
    case '/dashboard':
      return 'Dashboard';
    case '/calendar':
      return longMonth(day.slice(0, 7));
    case '/calendar/week':
      return `Week of ${longDay(addDays(day, -((weekday(day) + 6) % 7)))}`;
    case '/calendar/day':
      return day === localDay() ? 'Today' : longDay(day);
    case '/calendar/import':
      return 'Planner photo';
    case '/calendar/regulars':
      return 'Regular clients';
    case '/clients/edit':
      return url.searchParams.has('id') ? 'Client profile' : 'New client';
    default:
      return (
        TOOLS[sectionOf(url.pathname)]?.find(
          ({ href }) => href === url.pathname,
        )?.name ?? 'Account'
      );
  }
};
const asBack = (address: string, here: URL): Back | null => {
  if (!URL.canParse(address, here)) return null;
  const url = new URL(address, here);
  if (
    url.origin !== here.origin ||
    !Object.hasOwn(DEPTH, url.pathname) ||
    DEPTH[url.pathname] >= (DEPTH[here.pathname] ?? 0)
  )
    return null;
  const kept = new URLSearchParams(
    KEEP.flatMap((name) => {
      const value = url.searchParams.get(name);
      return value && /^[\d-]{1,15}$/.test(value) ? [[name, value]] : [];
    }),
  ).toString();
  return {
    href: url.pathname + (kept && `?${kept}`),
    label: title(url),
  };
};
/** Where a page belongs when nothing says where the owner came from. */
const parent = (url: URL) => {
  const params = url.searchParams;
  const day = dayIn(url);
  switch (url.pathname) {
    case '/calendar/edit':
      return params.has('clientId')
        ? `/clients/edit?id=${params.get('clientId')}`
        : day
          ? `/calendar/day?on=${day}`
          : '/calendar';
    case '/calendar/day':
      return day ? `/calendar?month=${day.slice(0, 7)}` : '/calendar';
    case '/calendar/regulars':
      return '/calendar/apple';
    case '/clients/edit':
      return params.has('quote')
        ? '/clients/quotes'
        : params.has('starts')
          ? '/calendar/new-client'
          : '/clients';
    default:
      return DEPTH[url.pathname] > 1 ? sectionOf(url.pathname) : '/dashboard';
  }
};
/** The page to go back to: the one kept in the address, the last one, or the parent. */
export const backFrom = (url: URL, referer: string | null): Back | null =>
  DEPTH[url.pathname] > 1
    ? (url.searchParams.get('back') &&
        asBack(url.searchParams.get('back')!, url)) ||
      (referer && asBack(referer, url)) ||
      asBack(parent(url), url)
    : null;

/** This page's own address, remembering where to return after a form is sent. */
export const rememberBack = (url: URL, back: Back | null) => {
  const next = new URL(url);
  if (back) next.searchParams.set('back', back.href);
  return next.pathname + next.search;
};
/** After saving a visit: the view the owner was using, showing that visit's day. */
export const viewAfter = (back: Back | null, day: string, notice: string) => {
  const view = back?.href.split('?')[0];
  return view === '/calendar/week' || view === '/calendar/day'
    ? `${view}?on=${day}&notice=${notice}`
    : `/calendar?month=${day.slice(0, 7)}&notice=${notice}`;
};
const NOTICES: Record<string, string> = {
  saved: 'Saved.',
  removed: 'Taken off the calendar.',
  updated: 'Visit status updated.',
  missing: 'That visit isn’t on the calendar any more.',
};
export const calendarNotice = (url: URL) => {
  const key = url.searchParams.get('notice') ?? '';
  return Object.hasOwn(NOTICES, key) ? NOTICES[key] : '';
};
