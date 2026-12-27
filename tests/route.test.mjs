import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load } from './account-harness.mjs';

const route = load('src/account/route.ts');
const stop = (client, start, minutes = 120, address = '54952') => ({
  client,
  address,
  start,
  minutes,
});
const HOUR = 60;

test('ZIP codes are read from ordinary addresses', () => {
  assert.equal(route.zipOf('1 Test St, Menasha, WI 54952'), '54952');
  assert.equal(route.zipOf('54911 Test Rd, Neenah 54956-1234'), '54956');
  assert.equal(route.zipOf('1 Test St'), null);
  assert.equal(route.zipOf('1 Test St 90210'), null);
  assert.equal(route.zipOf('154952'), null);
});

test('a town stands in when there is no ZIP code', () => {
  assert.equal(
    route.townOf('1 Test St, Menasha, WI, United States'),
    'menasha',
  );
  assert.equal(
    route.townOf('12 Appleton Rd Fond du Lac Wisconsin'),
    'fond du lac',
  );
  assert.equal(route.townOf('1 Test St, New London, WI'), 'new london');
  assert.equal(route.townOf('1 Appleton Rd'), null);
  assert.equal(route.townOf('1 Test St, Nowhere, WI'), null);
  const drive = route.driveMinutes('1 Test St, Neenah, WI', '54301');
  assert.ok(Math.abs(drive - route.driveMinutes('54956', '54301')) <= 10);
  // A known ZIP code is closer than the middle of a town, so it wins.
  assert.equal(
    route.driveMinutes('1 Test St, Neenah, WI 54301', '54301'),
    route.driveMinutes('54301', '54301'),
  );
});

test('drive estimates are symmetric, rounded and believable', () => {
  assert.equal(route.driveMinutes('54952', '54952'), 10);
  assert.equal(route.driveMinutes('54952', 'nowhere'), null);
  for (const [a, b, least, most] of [
    ['54952', '54911', 10, 25],
    ['54911', '54901', 25, 45],
    ['54911', '54301', 30, 55],
  ]) {
    const drive = route.driveMinutes(a, b);
    assert.equal(drive, route.driveMinutes(b, a));
    assert.equal(drive % 5, 0);
    assert.ok(drive >= least && drive <= most, `${a} ${b} ${drive}`);
  }
});

test('a day names overlaps, impossible drives, long waits and long drives', () => {
  const problem = (...stops) => route.planDay(stops).legs[0].problem;
  assert.equal(problem(stop('A', 540), stop('B', 600)), 'overlap');
  assert.equal(problem(stop('A', 540), stop('B', 665)), 'tight');
  assert.equal(problem(stop('A', 540), stop('B', 675)), null);
  assert.equal(problem(stop('A', 540), stop('B', 16 * HOUR)), 'wait');
  assert.equal(
    problem(stop('A', 480), stop('B', 720, 120, '53202 x 54235')),
    'far',
  );
  assert.equal(problem(stop('A', 540), stop('B', 670, 60, '')), null);
  const day = route.planDay([stop('B', 675), stop('A', 540)]);
  assert.deepEqual(
    [day.stops[0].client, day.cleaning, day.driving, day.unknown],
    ['A', 240, 10, false],
  );
});

test('suggested times always fit the day they are for', () => {
  const others = [stop('A', 9 * HOUR), stop('B', 15 * HOUR, 120, '54911')];
  const visit = { address: '54956', minutes: 180 };
  const slots = route.openSlots(others, visit);
  assert.ok(slots.length);
  for (const { start } of slots) {
    assert.equal(start % 15, 0);
    assert.ok(start >= 480 && start + 180 <= 1080);
    const plan = route.planDay([
      ...others,
      { ...stop('New', start, 180, '54956'), planned: true },
    ]);
    assert.deepEqual([...route.plannedProblems(plan)], []);
  }
  assert.equal(route.openSlots([], visit).length, 0);
  assert.equal(route.openSlots([stop('All day', 480, 600)], visit).length, 0);
});

test('trips from home and back count once a home is set', () => {
  const day = [stop('A', 540, 120, '54911')];
  assert.equal(route.planDay(day).driving, 0);
  const plan = route.planDay(day, '54956');
  assert.ok(plan.out > 0);
  assert.equal(plan.driving, plan.out + plan.back);
  assert.equal(route.planDay([], '54956').driving, 0);
  assert.equal(route.planDay([stop('A', 540, 60, '')], '54956').unknown, true);
});

test('what a time adds is exactly what the whole day grows by', () => {
  const others = [
    stop('A', 9 * HOUR, 60, '54911'),
    stop('B', 13 * HOUR, 60, '54956'),
  ];
  for (const home of ['', '54901']) {
    const slots = route.openSlots(
      others,
      { address: '54952', minutes: 60 },
      home,
    );
    assert.ok(slots.length);
    for (const { start, added } of slots)
      assert.equal(
        added,
        route.planDay([...others, stop('New', start, 60)], home).driving -
          route.planDay(others, home).driving,
      );
  }
});

test('a zigzag day gets a shorter order that really fits', () => {
  const day = [
    stop('North', 8 * HOUR, 60, '54301'),
    stop('South', 10 * HOUR, 60, '54901'),
    stop('North 2', 13 * HOUR, 60, '54301'),
  ];
  const plan = route.planDay(day);
  const shorter = route.shorterDay(plan);
  const next = route.planDay(shorter.stops);
  assert.equal(plan.driving - next.driving, shorter.saves);
  assert.ok(shorter.saves >= 10);
  assert.ok(
    next.legs.every(({ problem }) => !['overlap', 'tight'].includes(problem)),
  );
  assert.equal(route.shorterDay(next), null);
  assert.equal(
    route.shorterDay(route.planDay([...day, stop('?', 900, 60, '')])),
    null,
  );
});

test('days can start at the landmark on the public service map', () => {
  const base = 'Stone Toad, Menasha';
  // It sits west of its ZIP code's center: nearer Grand Chute, farther from Sherwood.
  const [west, east] = ['54914', '54169'];
  assert.ok(route.driveMinutes(base, west) < route.driveMinutes('54952', west));
  assert.ok(route.driveMinutes(base, east) > route.driveMinutes('54952', east));
  assert.equal(route.driveMinutes(base, base), 10);
  assert.ok(route.planDay([stop('A', 540, 60, '54911')], base).out > 0);
});
