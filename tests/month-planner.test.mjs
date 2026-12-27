import { test } from 'node:test';
import assert from 'node:assert/strict';
import { database, load, origin } from './account-harness.mjs';

const planner = load('src/account/month-planner.ts');
const calendar = load('src/account/calendar.ts');
const route = load('src/account/route.ts');
const HOME = 'Stone Toad, Menasha';
const FROM = '2027-01-04';
const NORTH = '54301';
const SOUTH = '54901';
const plain = (value) => JSON.parse(JSON.stringify(value));
const client = (id, extra = {}) => ({
  id,
  name: `Home ${id}`,
  flexibility: 'flexible',
  preferred_day: null,
  preferred_time: '',
  active: 1,
  ...extra,
});
const booking = (id, address, starts_on, start_time, extra = {}) => ({
  id,
  client: `Home ${id}`,
  address,
  phone: '',
  notes: '',
  starts_on,
  start_time,
  minutes: 120,
  repeats: 'weekly',
  repeats_until: null,
  client_id: id,
  ...extra,
});
const spread = (list, to = '2027-01-31') =>
  list.flatMap((item) =>
    calendar.visitDays(item, FROM, to).map((on) => ({ ...item, on })),
  );
const plan = (clients, bookings, blocks = []) =>
  plain(planner.planMonth(clients, spread(bookings), blocks, FROM, HOME));
/** Applies the moves the way the booking form does and measures the result. */
function driving(bookings, steps = []) {
  const moves = steps.flatMap((step) => step.moves);
  const list = bookings.map((item) => {
    const move = moves.find(({ id }) => id === item.id);
    return move
      ? { ...item, starts_on: move.toDate, start_time: move.toTime }
      : item;
  });
  const days = Map.groupBy(spread(list), ({ on }) => on);
  let total = 0;
  for (const visits of days.values()) {
    const day = route.planDay(visits.map(calendar.asStop), HOME);
    assert.ok(
      !day.legs.some(({ problem }) => ['overlap', 'tight'].includes(problem)),
      'the proposed days must really work',
    );
    total += day.driving;
  }
  return total;
}

test('planning starts on a Monday with at least three days’ notice', () => {
  assert.equal(planner.planStart('2027-01-01'), '2027-01-04');
  assert.equal(planner.planStart('2027-01-02'), '2027-01-11');
  assert.equal(planner.planStart('2027-01-04'), '2027-01-11');
});

test('far homes on separate days are grouped, and the savings are real', () => {
  const bookings = [
    booking(1, NORTH, '2027-01-04', '09:00'),
    booking(2, NORTH, '2027-01-06', '09:00'),
    booking(3, SOUTH, '2027-01-05', '09:00'),
    booking(4, SOUTH, '2027-01-07', '09:00'),
  ];
  const result = plan(
    [1, 2, 3, 4].map((id) => client(id)),
    bookings,
  );
  assert.equal(result.steps.length, 2);
  assert.equal(result.now.minutes, driving(bookings));
  assert.equal(result.proposed.minutes, driving(bookings, result.steps));
  assert.ok(result.proposed.minutes < result.now.minutes);
  assert.equal(
    result.steps.reduce((sum, step) => sum + step.savesMinutes, 0),
    result.now.minutes - result.proposed.minutes,
  );
  assert.ok(result.proposed.miles < result.now.miles);
  assert.ok(
    result.steps.every(({ moves }) =>
      moves.every(({ visits }) => visits === 4),
    ),
  );
});

test('fixed, unlinked and Apple visits never move, and say why', () => {
  const bookings = [
    booking(1, NORTH, '2027-01-04', '09:00'),
    booking(2, NORTH, '2027-01-06', '09:00'),
    booking(3, NORTH, '2027-01-07', '09:00', { client_id: null }),
  ];
  const visits = [
    ...spread(bookings),
    {
      ...booking(-1, NORTH, '2027-01-08', '09:00', { client_id: null }),
      on: '2027-01-08',
      apple: true,
    },
  ];
  const fixed = [1, 2].map((id) => client(id, { flexibility: 'fixed' }));
  const result = plain(planner.planMonth(fixed, visits, [], FROM, HOME));
  assert.deepEqual(result.steps, []);
  assert.deepEqual(result.now, result.proposed);
  assert.deepEqual(
    result.kept.map(({ reason }) => reason.slice(0, 13)),
    ['Their day and', 'Their day and', 'Not linked to'],
  );
});

test('day and time preferences are respected', () => {
  const bookings = [
    booking(1, NORTH, '2027-01-04', '09:00', { client_id: null }),
    booking(2, NORTH, '2027-01-06', '13:00'),
  ];
  const day = plan([client(2, { flexibility: 'day' })], bookings);
  assert.deepEqual(day.steps, []);
  const time = plan([client(2, { flexibility: 'time' })], bookings);
  assert.equal(time.steps[0].moves[0].toDate, '2027-01-04');
  assert.equal(time.steps[0].moves[0].toTime, '13:00');
});

test('time off and weekends are never used', () => {
  const bookings = [
    booking(1, NORTH, '2027-01-04', '09:00', { client_id: null }),
    booking(2, NORTH, '2027-01-06', '09:00'),
    booking(3, NORTH, '2027-01-09', '09:00', { client_id: null }),
  ];
  const off = (day) => ({
    id: 1,
    title: 'Away',
    starts_on: day,
    ends_on: day,
    start_time: '00:00',
    minutes: 1440,
    kind: 'vacation',
  });
  assert.equal(
    plan([client(2)], bookings).steps[0].moves[0].toDate,
    '2027-01-04',
  );
  // One blocked Monday in the four weeks is enough to rule Mondays out.
  assert.deepEqual(plan([client(2)], bookings, [off('2027-01-18')]).steps, []);
});

test('a run with a cancelled visit is left alone, so it can’t come back', () => {
  const bookings = [
    booking(1, NORTH, '2027-01-04', '09:00', { client_id: null }),
    booking(2, NORTH, '2027-01-06', '09:00'),
  ];
  const visits = spread(bookings).filter(
    ({ id, on }) => id !== 2 || on !== '2027-01-20',
  );
  const result = plain(planner.planMonth([client(2)], visits, [], FROM, HOME));
  assert.deepEqual(result.steps, []);
  assert.match(result.kept.at(-1).reason, /already changed on its own/);
});

test('missing ZIP codes are left out instead of guessed', () => {
  const bookings = [
    booking(1, 'No ZIP here', '2027-01-04', '09:00'),
    booking(2, NORTH, '2027-01-06', '09:00'),
  ];
  const result = plan([client(1), client(2)], bookings);
  assert.deepEqual(result.steps, []);
  assert.equal(result.unknownDays, 4);
  assert.equal(result.now.minutes, driving([bookings[1]]));
});

test('clients trade places when every day is full', () => {
  // Two full days, each with one home on the wrong side of town.
  const bookings = [
    booking(1, NORTH, '2027-01-04', '08:00', { minutes: 240, client_id: null }),
    booking(2, SOUTH, '2027-01-04', '13:15', { minutes: 240 }),
    booking(3, SOUTH, '2027-01-05', '08:00', { minutes: 240, client_id: null }),
    booking(4, NORTH, '2027-01-05', '13:15', { minutes: 240 }),
    ...[6, 7, 8].map((day) =>
      booking(day, '54911', `2027-01-0${day}`, '08:00', {
        minutes: 600,
        client_id: null,
      }),
    ),
  ];
  const result = plan([client(2), client(4)], bookings);
  assert.equal(result.steps.length, 1);
  assert.deepEqual(
    result.steps[0].moves.map(({ id, toDate }) => [id, toDate]),
    [
      [2, '2027-01-05'],
      [4, '2027-01-04'],
    ],
  );
  assert.equal(result.steps[0].ready, true);
  assert.equal(result.proposed.minutes, driving(bookings, result.steps));
});

for (const [name, times] of [
  ['full', ['08:00', '11:00', '14:00']],
  ['half full', ['08:30', '12:30']],
])
  test(`a ${name} calendar of 30 clients improves, stays valid and stays quick`, () => {
    const zips = ['54952', '54956', '54911', '54915', '54130', '54901'];
    const bookings = Array.from({ length: 30 }, (_, index) =>
      booking(
        index + 1,
        zips[(index * 5 + Math.floor(index / 5)) % 6],
        calendar.addDays(FROM, (index % 5) + 7 * (Math.floor(index / 5) % 2)),
        times[Math.floor(index / 10) % times.length],
        {
          repeats: index % 4 ? 'every-2-weeks' : 'every-4-weeks',
          minutes: 90,
        },
      ),
    ).filter((_, index) => index < 10 * times.length);
    const began = performance.now();
    const result = plan(
      bookings.map(({ id }) => client(id)),
      bookings,
    );
    const took = performance.now() - began;
    assert.ok(result.steps.length > 0);
    assert.ok(result.steps.flatMap(({ moves }) => moves).length <= 13);
    assert.equal(result.now.minutes, driving(bookings));
    assert.equal(result.proposed.minutes, driving(bookings, result.steps));
    assert.equal(
      result.steps.reduce((sum, step) => sum + step.savesMinutes, 0),
      result.now.minutes - result.proposed.minutes,
    );
    assert.ok(took < 1500, `took ${Math.round(took)} ms`);
    console.log(
      `# ${name}: ${result.now.minutes} -> ${result.proposed.minutes} min, ${result.steps.length} steps (${result.steps.filter(({ moves }) => moves.length > 1).length} trades), ${Math.round(took)} ms`,
    );
  });

const now = Date.parse('2027-01-01T18:00:00Z');
const live = load('src/account/month-planner.ts', { now });
const store = (db, bookings) => {
  for (const { id } of bookings)
    db.sqlite
      .prepare(
        "INSERT INTO clients (id,name,flexibility,created_at,updated_at) VALUES (?,?,'flexible',0,0)",
      )
      .run(id, `Home ${id}`);
  for (const item of bookings)
    db.sqlite
      .prepare(
        'INSERT INTO cleanings (id,client,address,starts_on,start_time,minutes,repeats,client_id,rate_cents,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,9500,0,0)',
      )
      .run(
        item.id,
        item.client,
        item.address,
        item.starts_on,
        item.start_time,
        item.minutes,
        item.repeats,
        item.client_id,
      );
};
const approve = (db, step, sentFrom = origin) =>
  live.changePlan(
    db,
    1,
    new Request(`${origin}/calendar/assistant`, {
      method: 'POST',
      headers: { Origin: sentFrom },
      body: new URLSearchParams({ step }),
    }),
    now,
  );
const rows = (db) =>
  db.sqlite
    .prepare(
      'SELECT id,client,starts_on,start_time,repeats_until,rate_cents FROM cleanings ORDER BY id',
    )
    .all()
    .map((row) => ({ ...row }));

test('only an approved step is saved, and past visits keep their day', async () => {
  const db = database();
  store(db, [
    booking(1, NORTH, '2026-12-07', '09:00'),
    booking(2, NORTH, '2026-12-09', '09:00'),
  ]);
  const { plan: before } = await live.loadMonthPlan(db, '2027-01-01');
  const [step] = before.steps;
  const saved = rows(db);
  assert.equal(
    (await approve(db, step.key, 'https://else.invalid')).status,
    403,
  );
  assert.equal((await approve(db, 'made-up')).outcome, 'changed');
  assert.deepEqual(rows(db), saved);
  assert.equal((await approve(db, step.key)).outcome, 'done');
  const [move] = step.moves;
  const after = rows(db);
  assert.equal(after.length, 3);
  assert.equal(
    after.find(({ id }) => id === move.id).repeats_until,
    calendar.addDays(move.on, -1),
  );
  assert.deepEqual(after[2], {
    id: 3,
    client: move.client,
    starts_on: move.toDate,
    start_time: move.toTime,
    repeats_until: null,
    rate_cents: 9500,
  });
  // Tapping twice, or an old page, can't move it again.
  assert.equal((await approve(db, step.key)).outcome, 'changed');
  assert.deepEqual(rows(db), after);
  const { plan: next } = await live.loadMonthPlan(db, '2027-01-01');
  assert.equal(next.now.minutes, before.proposed.minutes);
});

test('a pattern that clashes after the four weeks can’t be approved here', async () => {
  const db = database();
  store(db, [
    booking(1, NORTH, '2026-12-07', '09:00'),
    booking(2, NORTH, '2026-12-09', '09:00'),
  ]);
  for (const day of ['2027-02-22', '2027-02-24'])
    db.sqlite
      .prepare(
        "INSERT INTO time_blocks (title,starts_on,ends_on,start_time,minutes,kind,created_at) VALUES ('Away',?,?,'00:00',1440,'vacation',0)",
      )
      .run(day, day);
  const { plan: result } = await live.loadMonthPlan(db, '2027-01-01');
  assert.equal(result.steps[0].clashes.length, 1);
  const saved = rows(db);
  assert.equal((await approve(db, result.steps[0].key)).outcome, 'changed');
  assert.deepEqual(rows(db), saved);
});

test('a cancelled visit months away also keeps a run where it is', async () => {
  const db = database();
  store(db, [
    booking(1, NORTH, '2026-12-07', '09:00', { client_id: null }),
    booking(2, NORTH, '2026-12-09', '09:00'),
  ]);
  db.sqlite
    .prepare('INSERT INTO skipped_visits (cleaning_id,visit_on) VALUES (2,?)')
    .run('2027-06-09');
  const { plan: result } = await live.loadMonthPlan(db, '2027-01-01');
  assert.deepEqual(plain(result.steps), []);
});

test('an owner can promise a client their weekday, and take it back later', async () => {
  const db = database();
  store(db, [
    booking(1, NORTH, '2026-12-07', '09:00', { client_id: null }),
    booking(2, NORTH, '2026-12-09', '09:00'),
  ]);
  const choose = (day, clientId = '2', sentFrom = origin) =>
    live.changePlan(
      db,
      1,
      new Request(`${origin}/calendar/assistant`, {
        method: 'POST',
        headers: { Origin: sentFrom },
        body: new URLSearchParams({ day, clientId }),
      }),
      now,
    );
  const look = async () => {
    const { plan: result } = await live.loadMonthPlan(db, '2027-01-01');
    const { flexibility, preferred_day } = db.sqlite
      .prepare('SELECT flexibility, preferred_day FROM clients WHERE id = 2')
      .get();
    return {
      moves: result.steps.length,
      stays: result.people[0].dayStays,
      flexibility,
      preferred_day,
    };
  };
  assert.equal((await look()).moves, 1);
  assert.equal(
    (await choose('stays', '2', 'https://else.invalid')).status,
    403,
  );
  assert.equal((await choose('stays', '99')).outcome, 'changed');
  assert.equal((await choose('stays')).notice, 'stays');
  assert.deepEqual(await look(), {
    moves: 0,
    stays: true,
    flexibility: 'day',
    preferred_day: 3,
  });
  assert.equal((await choose('opened')).notice, 'opened');
  assert.deepEqual(await look(), {
    moves: 1,
    stays: false,
    flexibility: 'flexible',
    preferred_day: 3,
  });
  // A promised time is a separate promise, and survives both choices.
  db.sqlite.exec("UPDATE clients SET flexibility = 'time' WHERE id = 2");
  await choose('stays');
  assert.equal((await look()).flexibility, 'fixed');
  await choose('opened');
  assert.equal((await look()).flexibility, 'time');
});
