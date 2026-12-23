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
