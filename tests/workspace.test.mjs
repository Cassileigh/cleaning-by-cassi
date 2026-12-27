import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { load, origin } from './account-harness.mjs';

const now = Date.parse('2027-01-14T18:00:00Z');
const menu = load('src/workspace.ts', { now });
const at = (path) => new URL(path, origin);
const back = (path, from) => {
  const link = menu.backFrom(at(path), from ? origin + from : null);
  return link && [link.href, link.label];
};

test('back goes to the page she came from, with its own date', () => {
  assert.deepEqual(
    back(
      '/calendar/edit?id=1&on=2027-01-20',
      '/calendar/week?on=2027-01-20&notice=saved',
    ),
    ['/calendar/week?on=2027-01-20', 'Week of Monday, January 18'],
  );
  assert.deepEqual(
    back('/calendar/day?on=2027-02-03', '/calendar?month=2027-02'),
    ['/calendar?month=2027-02', 'February 2027'],
  );
  assert.deepEqual(back('/clients/edit?quote=3', '/clients/quotes'), [
    '/clients/quotes',
    'Quote requests',
  ]);
  assert.deepEqual(back('/calendar/edit?clientId=7', '/clients/edit?id=7'), [
    '/clients/edit?id=7',
    'Client profile',
  ]);
});

test('without a page to go back to, it goes one level up', () => {
  assert.deepEqual(back('/calendar/edit?id=1&on=2027-01-14'), [
    '/calendar/day?on=2027-01-14',
    'Today',
  ]);
  assert.deepEqual(back('/calendar/day?on=2027-02-03'), [
    '/calendar?month=2027-02',
    'February 2027',
  ]);
  assert.deepEqual(back('/clients/edit?id=7'), ['/clients', 'All clients']);
  assert.deepEqual(back('/business/report'), ['/business', 'Money & mileage']);
  // The menu itself is the way out of a section's first page.
  for (const path of [
    '/dashboard',
    '/calendar',
    '/calendar/week',
    '/clients',
    '/account',
  ])
    assert.equal(back(path), null);
});

test('two pages never send her back and forth, and no other site is offered', () => {
  const up = ['/calendar/day?on=2027-01-14', 'Today'];
  const here = '/calendar/edit?id=1&on=2027-01-14';
  assert.deepEqual(back(here, '/calendar/edit?id=1&on=2027-01-14'), up);
  assert.deepEqual(back('/clients/edit?id=7', '/calendar/edit?id=1'), [
    '/clients',
    'All clients',
  ]);
  for (const from of [
    'https://example.com/calendar',
    'not a page',
    'javascript:alert(1)',
  ])
    assert.equal(menu.backFrom(at(here), from).href, up[0]);
  for (const sent of [
    'https://example.com/',
    '//example.com/calendar',
    '/quote',
    '/calendar/edit',
  ])
    assert.equal(
      menu.backFrom(at(`${here}&back=${encodeURIComponent(sent)}`), null).href,
      up[0],
    );
});

test('the way back survives a form, and saving returns to the same view', () => {
  const here = at('/calendar/edit?id=1&on=2027-01-20');
  const week = menu.backFrom(here, `${origin}/calendar/week?on=2027-01-20`);
  const kept = at(menu.rememberBack(here, week));
  assert.equal(kept.searchParams.get('id'), '1');
  const again = menu.backFrom(kept, kept.href);
  assert.equal(again.href, week.href);
  assert.equal(
    menu.viewAfter(again, '2027-01-27', 'saved'),
    '/calendar/week?on=2027-01-27&notice=saved',
  );
  assert.equal(
    menu.viewAfter(null, '2027-01-27', 'saved'),
    '/calendar?month=2027-01&notice=saved',
  );
});

test('tabs keep the date, mark one page, and name every private page once', () => {
  const tabs = menu.tabsFor(at('/calendar/week?on=2027-02-03'));
  assert.deepEqual(
    [...tabs].slice(0, 3).map(({ href, current }) => [href, current]),
    [
      ['/calendar?month=2027-02', false],
      ['/calendar/week?on=2027-02-03', true],
      ['/calendar/day?on=2027-02-03', false],
    ],
  );
  const names = Object.values(menu.TOOLS).flatMap((tools) =>
    [...tools].map(({ name }) => name),
  );
  assert.equal(new Set(names).size, names.length);
});

test('every private page uses the one menu and none adds its own', () => {
  for (const folder of ['calendar', 'clients', 'business'])
    for (const file of readdirSync(
      new URL(`../src/pages/${folder}/`, import.meta.url),
    )) {
      const source = readFileSync(
        new URL(`../src/pages/${folder}/${file}`, import.meta.url),
        'utf8',
      );
      assert.match(source, /manifest="\/team\.webmanifest"/, file);
      assert.doesNotMatch(
        source,
        /<a\s+(?:class="[^"]*"\s+)?href="\/dashboard"/,
        file,
      );
    }
});
