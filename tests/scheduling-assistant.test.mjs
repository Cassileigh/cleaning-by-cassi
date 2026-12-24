import { test } from 'node:test';
import assert from 'node:assert/strict';
import { database, load, origin } from './account-harness.mjs';
const now = Date.parse('2027-01-04T18:00:00Z');
const calendar = load('src/account/calendar.ts', { now });
const schedule = load('src/account/schedule.ts', { now });
const route = load('src/account/route.ts');
const assistant = load('src/account/scheduling-assistant.ts');
const clients = load('src/account/clients.ts', { now });
const plain = (value) => JSON.parse(JSON.stringify(value));
const post = (path, fields, sentFrom = origin) =>
  new Request(origin + path, {
    method: 'POST',
    headers: { Origin: sentFrom },
    body: new URLSearchParams(fields),
  });
const fields = {
  client: 'Synthetic Home',
  phone: '',
  address: '54952',
  notes: '',
  date: '2027-01-05',
  time: '09:00',
  minutes: '120',
  repeats: 'none',
  until: '',
};
const send = (db, extra) =>
  calendar.changeCalendar(
    db,
    1,
    post('/calendar/edit', { ...fields, ...extra }),
    now,
  );
test('nested overlap cannot hide behind an intervening shorter appointment', () => {
  const plan = route.planDay([
    { client: 'Long', address: '54952', start: 480, minutes: 300 },
    { client: 'Short', address: '54952', start: 540, minutes: 60 },
    { client: 'New', address: '54952', start: 660, minutes: 60, planned: true },
  ]);
  assert.ok(
    route
      .plannedProblems(plan)
      .some((item) => item.message === 'Long and New overlap.'),
  );
});
test('fixed Apple events are never reordered by a shorter-day suggestion', () => {
  const stops = [
    { client: 'North', address: '54301', start: 480, minutes: 60 },
    { client: 'Apple', address: '54901', start: 600, minutes: 60, apple: true },
    { client: 'North again', address: '54301', start: 780, minutes: 60 },
  ];
  assert.equal(route.shorterDay(route.planDay(stops)), null);
});
test('time off never creates cleaning records and holds conflicting recurring visits', async () => {
  const db = database();
  const block = {
    title: 'Personal appointment',
    from: '2027-01-12',
    until: '2027-01-12',
    time: '09:00',
    minutes: '120',
    kind: 'personal',
  };
  assert.equal(
    (
      await schedule.changeBlocks(
        db,
        1,
        post('/calendar/blocks', block, 'https://elsewhere.invalid'),
      )
    ).status,
    403,
  );
  assert.equal(
    (await schedule.changeBlocks(db, 3, post('/calendar/blocks', block)))
      .status,
    403,
  );
  assert.equal(
    (await schedule.changeBlocks(db, 1, post('/calendar/blocks', block)))
      .outcome,
    'done',
  );
  assert.equal(
    db.sqlite.prepare('SELECT COUNT(*) AS n FROM cleanings').get().n,
    0,
  );
  const result = await send(db, { do: 'save', repeats: 'weekly' });
  assert.equal(result.outcome, 'plan');
  assert.match(result.fit.problems.join(' '), /clashes on/);
  assert.equal(
    db.sqlite.prepare('SELECT COUNT(*) AS n FROM cleanings').get().n,
    0,
  );
});
test('time blocks also protect an uninterrupted drive between cleanings', () => {
  const plan = route.planDay([
    { client: 'Before', address: '54952', start: 480, minutes: 60 },
    {
      client: 'After',
      address: '54301',
      start: 600,
      minutes: 60,
      planned: true,
    },
  ]);
  const blocks = [
    {
      id: 1,
      title: 'Busy',
      starts_on: '2027-01-05',
      ends_on: '2027-01-05',
      start_time: '09:15',
      minutes: 30,
      kind: 'personal',
    },
  ];
  assert.ok(schedule.blockProblems(plan, blocks, '2027-01-05').length);
  assert.deepEqual(
    plain(schedule.blockProblems(plan, blocks, '2027-01-06')),
    [],
  );
});
test('a booked profile has a stable identity and keeps its agreed rate after profile edits', async () => {
  const db = database();
  const result = await clients.changeClient(
    db,
    1,
    post('/clients/edit', {
      do: 'save',
      name: 'Synthetic Home',
      rate: '125.29',
      address: '54952',
    }),
  );
  assert.equal(result.outcome, 'done');
  const id = result.id;
  assert.equal(
    (await send(db, { do: 'anyway', clientId: String(id) })).outcome,
    'done',
  );
  db.sqlite
    .prepare('UPDATE clients SET name = ?, rate_cents = ? WHERE id = ?')
    .run('Renamed', 20000, id);
  const visit = await calendar.findVisit(db, '1', fields.date);
  await send(db, {
    ...plain(calendar.visitFields(visit)),
    do: 'anyway',
    id: '1',
    on: fields.date,
    clientId: String(id),
    time: '10:00',
  });
  assert.deepEqual(
    {
      ...db.sqlite
        .prepare('SELECT client_id,client,rate_cents FROM cleanings')
        .get(),
    },
    { client_id: id, client: 'Synthetic Home', rate_cents: 12529 },
  );
});
test('photo drafts stay read-only until a reviewed save, and one row cannot book twice', async () => {
  const db = database();
  const token = 'a'.repeat(64);
  db.sqlite.prepare('INSERT INTO planner_imports VALUES (?,1,?,?,?,?)').run(
    token,
    '2027-01',
    JSON.stringify([
      {
        client: fields.client,
        date: fields.date,
        time: fields.time,
        minutes: 120,
      },
    ]),
    now,
    now + 86400000,
  );
  const extra = { draft: token, row: '0' };
  assert.equal((await send(db, { do: 'check', ...extra })).outcome, 'plan');
  assert.equal(
    db.sqlite.prepare('SELECT COUNT(*) AS n FROM planner_import_claims').get()
      .n,
    0,
  );
  assert.equal((await send(db, { do: 'save', ...extra })).outcome, 'done');
  assert.equal((await send(db, { do: 'save', ...extra })).status, 409);
  assert.equal(
    db.sqlite.prepare('SELECT COUNT(*) AS n FROM cleanings').get().n,
    1,
  );
});
test('failed calendar transactions roll back the one-time import claim', async () => {
  const db = database();
  const token = 'b'.repeat(64);
  db.sqlite.prepare('INSERT INTO planner_imports VALUES (?,1,?,?,?,?)').run(
    token,
    '2027-01',
    JSON.stringify([
      {
        client: fields.client,
        date: fields.date,
        time: fields.time,
        minutes: 120,
      },
    ]),
    now,
    now + 86400000,
  );
  db.sqlite.exec(
    "CREATE TRIGGER refuse_test_booking BEFORE INSERT ON cleanings BEGIN SELECT RAISE(ABORT,'Synthetic refusal'); END",
  );
  await assert.rejects(
    () => send(db, { do: 'anyway', draft: token, row: '0' }),
    /Synthetic refusal/,
  );
  assert.equal(
    db.sqlite.prepare('SELECT COUNT(*) AS n FROM planner_import_claims').get()
      .n,
    0,
  );
});
test('overnight cleaning is rejected even when bypassing advisory suggestions', async () => {
  const result = await send(database(), { do: 'anyway', time: '23:00' });
  assert.equal(result.outcome, 'check');
  assert.ok(result.problems.includes('minutes'));
});
test('monthly options honor fixed preferences, time off and recurrence without writes', () => {
  const client = {
    id: 7,
    name: 'Synthetic',
    address: '54952',
    minutes: 60,
    frequency: 'weekly',
    preferred_day: 2,
    preferred_time: '09:00',
    flexibility: 'fixed',
  };
  const blocks = [
    {
      id: 1,
      title: 'Off',
      starts_on: '2027-01-12',
      ends_on: '2027-01-12',
      start_time: '08:00',
      minutes: 600,
      kind: 'unavailable',
    },
  ];
  const blocked = assistant.suggestClientSchedule(
    client,
    [],
    blocks,
    '2027-01-01',
    '2027-01-31',
    '54952',
  );
  assert.equal(blocked.options.length, 0);
  const works = assistant.suggestClientSchedule(
    client,
    [],
    [],
    '2027-01-01',
    '2027-01-31',
    '54952',
  );
  assert.equal(works.options.length, 1);
  assert.equal(works.options[0].time, '09:00');
  assert.equal(works.options[0].visits, 4);
  assert.equal(calendar.weekday(works.options[0].date), 2);
});

test('existing-pattern comparisons preserve booked address and duration after profile edits', () => {
  const client = {
    id: 7,
    name: 'Updated profile',
    address: 'Unknown new address',
    minutes: 720,
    frequency: 'weekly',
    preferred_day: null,
    preferred_time: '09:00',
    flexibility: 'flexible',
  };
  const visit = (id, client_id, on) => ({
    id,
    client_id,
    client: id === 1 ? 'Saved booking' : 'Neighbor',
    phone: '',
    address: '54301',
    notes: '',
    starts_on: id === 1 ? '2027-01-04' : '2027-01-05',
    start_time: '09:00',
    minutes: 60,
    repeats: 'weekly',
    repeats_until: null,
    on,
  });
  const visits = [
    ...['04', '11', '18', '25'].map((day) => visit(1, 7, `2027-01-${day}`)),
    ...['05', '12', '19', '26'].map((day) => visit(2, 8, `2027-01-${day}`)),
  ].sort((a, b) => a.on.localeCompare(b.on));
  const before = plain(
    assistant.suggestClientSchedule(
      client,
      visits,
      [],
      '2027-01-04',
      '2027-01-31',
      '54952',
    ),
  );
  assert.ok(before.options.length > 0);
  assert.ok(
    before.options.every(
      (option) =>
        option.known && option.savedDriving > 0 && option.visits === 4,
    ),
  );
  const after = plain(
    assistant.suggestClientSchedule(
      { ...client, address: 'Another unbooked address', minutes: 30 },
      visits,
      [],
      '2027-01-04',
      '2027-01-31',
      '54952',
    ),
  );
  assert.deepEqual(after, before);
});
