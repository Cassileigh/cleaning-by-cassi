import { test } from 'node:test';
import assert from 'node:assert/strict';
import { database, load, origin } from './account-harness.mjs';

const now = Date.parse('2027-01-03T18:00:00Z');
const days = load('src/account/new-client-days.ts', { now });
const route = load('src/account/route.ts');
const schedule = load('src/account/schedule.ts', { now });
const calendar = load('src/account/calendar.ts', { now });
const plain = (value) => JSON.parse(JSON.stringify(value));
const FROM = '2027-01-04';
const HOME = '54952';
const person = {
  place: '54301',
  minutes: 120,
  repeats: 'weekly',
  day: null,
};
let ids = 0;
const booked = (on, start_time, address, minutes = 120) => ({
  id: ++ids,
  client: `Home ${ids}`,
  phone: '',
  address,
  notes: '',
  starts_on: on,
  start_time,
  minutes,
  repeats: 'none',
  repeats_until: null,
  on,
});
/** Eight weekly visits from one first day. */
const weekly = (first, ...rest) =>
  Array.from({ length: 8 }, (_, week) =>
    booked(calendar.addDays(first, week * 7), ...rest),
  );
const ask = (extra, visits = [], blocks = []) =>
  plain(
    days.newClientDays({ ...person, ...extra }, visits, blocks, FROM, HOME),
  );

test('a day already spent nearby comes first, with an honest cost', () => {
  const visits = [
    ...weekly('2027-01-05', '09:00', '54952'),
    ...weekly('2027-01-07', '09:00', '54301'),
  ];
  const choices = ask({}, visits);
  assert.equal(choices[0].starts, '2027-01-07');
  assert.equal(choices[0].shared, 8);
  assert.deepEqual(choices[0].clashes, []);
  const alone = route.driveMinutes(HOME, '54301') * 2;
  assert.ok(choices[0].added < alone / 2);
  // A free day costs the whole trip, and says nothing else is on.
  const free = choices.find(({ shared }) => shared === 0);
  assert.equal(free.added, alone);
});

test('a requested weekday is kept, and weekends are never offered', () => {
  const near = weekly('2027-01-07', '09:00', '54301');
  assert.deepEqual(
    ask({ day: 1 }, near).map(({ starts }) => starts),
    ['2027-01-04'],
  );
  for (const repeats of ['none', 'weekly', 'every-2-weeks', 'monthly'])
    for (const { starts } of ask({ repeats }, near))
      assert.ok(![0, 6].includes(calendar.weekday(starts)), repeats);
});

test('one clashing day is named, and more than a quarter rules a day out', () => {
  const full = (on) => booked(on, '08:00', '54301', 600);
  const one = ask({ day: 1 }, [full('2027-01-18')]);
  assert.deepEqual(one[0].clashes, ['2027-01-18']);
  assert.equal(one[0].visits, 8);
  const three = ['2027-01-11', '2027-01-18', '2027-01-25'].map(full);
  assert.deepEqual(ask({ day: 1 }, three), []);
});

test('time off is respected', () => {
  const blocks = [
    {
      id: 1,
      title: 'Away',
      starts_on: '2027-01-04',
      ends_on: '2027-03-05',
      start_time: '08:00',
      minutes: 300,
      kind: 'personal',
    },
  ];
  for (const { time } of ask({}, [], blocks)) assert.ok(time >= '13:00', time);
});

test('a neighbor without a known place is never presented as certain', () => {
  const [choice] = ask({ day: 1 }, weekly('2027-01-04', '09:00', 'Somewhere'));
  assert.equal(choice.known, false);
});

test('offers agree with the booking rules on many mixed calendars', () => {
  let seed = 7;
  const pick = (list) =>
    list[(seed = (seed * 1103515245 + 12345) % 2147483648) % list.length];
  const zips = ['54301', '54901', '54911', '54956', '54952', 'Unknown'];
  let [checked, totals] = [0, 0];
  for (let round = 0; round < 60; round++) {
    const visits = [];
    for (let index = 0; index < 56; index++) {
      const day = calendar.addDays(FROM, index);
      for (const time of ['08:00', '11:00', '14:30'])
        if (pick([0, 1, 2]) === 0)
          visits.push(
            booked(
              day,
              time,
              // Every other calendar has only known places, to compare totals.
              pick(round % 2 ? zips : zips.slice(0, 5)),
              pick([60, 90, 120]),
            ),
          );
    }
    const blocks = [
      {
        id: 1,
        title: 'Off',
        starts_on: '2027-01-12',
        ends_on: '2027-01-14',
        start_time: pick(['08:00', '12:00']),
        minutes: 120,
        kind: 'personal',
      },
    ];
    const wanted = {
      ...person,
      place: pick(zips.slice(0, 5)),
      repeats: pick(['weekly', 'every-2-weeks', 'monthly', 'none']),
      minutes: pick([60, 120]),
    };
    for (const choice of ask(wanted, visits, blocks)) {
      let added = 0;
      let fits = 0;
      const clashes = [];
      for (const day of calendar.visitDays(
        { starts_on: choice.starts, repeats: wanted.repeats },
        choice.starts,
        calendar.addDays(FROM, 55),
      )) {
        const stops = visits
          .filter(({ on }) => on === day)
          .map((visit) => calendar.asStop(visit));
        const plan = route.planDay(
          [
            ...stops,
            {
              client: 'New',
              address: wanted.place,
              start: route.toMinutes(choice.time),
              minutes: wanted.minutes,
              planned: true,
            },
          ],
          HOME,
        );
        const clash =
          route
            .plannedProblems(plan)
            .some(({ problem }) => ['overlap', 'tight'].includes(problem)) ||
          schedule.blockProblems(plan, blocks, day).length;
        if (clash) clashes.push(day);
        else {
          fits++;
          added += plan.driving - route.planDay(stops, HOME).driving;
        }
      }
      assert.deepEqual(clashes, choice.clashes);
      if (!(round % 2)) {
        assert.equal(choice.known, true);
        assert.equal(Math.round(added / fits), choice.added);
        totals++;
      }
      checked++;
    }
  }
  assert.ok(checked > 60 && totals > 30, `${checked} ${totals}`);
});

test('places are a known ZIP code or a Wisconsin town, nothing else', () => {
  assert.equal(days.knownPlace('54952'), '54952');
  assert.equal(days.knownPlace('fond du lac'), 'Fond Du Lac, WI');
  assert.equal(days.knownPlace('Neenah, WI'), 'Neenah, WI');
  for (const bad of ['', '90210', '12 Main St Neenah', 'Nowhere', '<b>', 'WI'])
    assert.equal(days.knownPlace(bad), null, bad);
});

test('asking needs the same site, real choices, and stores nothing', async () => {
  const db = database();
  const send = (fields, from = origin) =>
    days.askNewClientDays(
      db,
      new Request(`${origin}/calendar/new-client`, {
        method: 'POST',
        headers: { Origin: from },
        body: new URLSearchParams({
          place: '54952',
          minutes: '120',
          repeats: 'weekly',
          day: '',
          ...fields,
        }),
      }),
      '2027-01-03',
    );
  const changes = db.sqlite.prepare('SELECT total_changes() AS n').get().n;
  assert.equal((await send({}, 'https://elsewhere.invalid')).status, 403);
  assert.equal((await send({ repeats: 'hourly' })).status, 400);
  assert.equal((await send({ day: '6' })).status, 400);
  assert.equal((await send({ place: 'x'.repeat(61) })).outcome, 'check');
  const answer = await send({});
  assert.equal(answer.outcome, 'days');
  assert.equal(answer.choices.length, 4);
  assert.equal(
    db.sqlite.prepare('SELECT total_changes() AS n').get().n,
    changes,
  );
});

test('a full year of bookings is ranked quickly', () => {
  const visits = Array.from({ length: 56 }, (_, index) =>
    ['08:00', '11:00', '14:00', '16:30'].map((time, place) =>
      booked(
        calendar.addDays(FROM, index),
        time,
        `${place} Test St, ${['Neenah, WI', '54301', 'Appleton, WI', '54901'][place]}`,
        60,
      ),
    ),
  ).flat();
  ask({ repeats: 'every-4-weeks', minutes: 60 }, visits);
  const start = performance.now();
  ask({ repeats: 'every-4-weeks', minutes: 60 }, visits);
  const took = performance.now() - start;
  assert.ok(took < 250, `${took} ms`);
  console.log(`# ranked in ${took.toFixed(1)} ms`);
});
