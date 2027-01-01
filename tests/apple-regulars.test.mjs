import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { database, load, origin } from './account-harness.mjs';

const now = Date.parse('2027-01-01T18:00:00Z');
const TODAY = '2027-01-01';
const app = load('src/account/apple-regulars.ts', { now });
const { appleClientName } = load('src/account/apple.ts', { now });
const review = load('src/account/apple-clients.ts', { now });
const clients = load('src/account/clients.ts', { now });
const calendar = load('src/account/calendar.ts', { now });
const plain = (value) => JSON.parse(JSON.stringify(value));
const events = (title, starts_on, repeats, to, extra = {}) =>
  calendar
    .visitDays({ starts_on, repeats, repeats_until: null }, starts_on, to)
    .map((on) => ({
      on,
      time: '09:00',
      minutes: 180,
      title,
      place: '1 Test St, Neenah, WI',
      ...extra,
    }));
const END = calendar.addDays(TODAY, 400);
const connect = (db, visits) =>
  db.sqlite
    .prepare(
      "INSERT INTO apple_calendar (id,link,visits,read_at,tried_at) VALUES (1,'https://p01-caldav.icloud.com/published/2/test',?,?,?)",
    )
    .run(JSON.stringify(visits), now, now);
const send = (db, fields, sentFrom = origin) =>
  app.changeRegulars(
    db,
    1,
    new Request(`${origin}/calendar/regulars`, {
      method: 'POST',
      headers: { Origin: sentFrom },
      body: new URLSearchParams(fields),
    }),
    now,
  );
const keep = (regular, extra = {}) => ({
  do: 'keep',
  regular: regular.key,
  name: regular.name,
  address: regular.address,
  rate: '',
  flexibility: 'fixed',
  ...extra,
});
const shown = async (db, from = TODAY, to = '2027-12-31') =>
  plain(await calendar.listVisits(db, from, to)).map((visit) => ({
    on: visit.on,
    time: visit.start_time,
    client: visit.client,
    apple: !!visit.apple,
  }));
const days = (list) =>
  list.map(({ on, time, client }) => `${on} ${time} ${client}`);
const count = (db, table) =>
  db.sqlite.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;

test('only a leading calendar label is removed from the client name', () => {
  for (const [title, expected] of [
    ['Cleaning - Sample K.', 'Sample K.'],
    ['  CLEANING –  Ana-María   O’Neil ', 'Ana-María O’Neil'],
    ['Cleaning: Zoë J.', 'Zoë J.'],
    ['Appointment — Sample K.', 'Sample K.'],
    ['Cleaning - Appointment - Jo K.', 'Jo K.'],
    ['Clea\u200bning - Jo\u202e K.', 'Jo K.'],
    ['Jo Cleaning Services', 'Jo Cleaning Services'],
    ['Cleaning Crew', 'Cleaning Crew'],
    ['Lee-Anne K.', 'Lee-Anne K.'],
    ['Cleaning - ', ''],
    ['Cleaning', ''],
  ])
    assert.equal(appleClientName(title), expected, title);
});

test('one Apple visit prefills a profile without a booking, payment or duplicate', async () => {
  const db = database();
  const [visit] = events('Cleaning - Test Client', TODAY, 'none', END, {
    amountCents: 12250,
    minutes: 105,
  });
  connect(db, [visit]);
  const ref = await review.appleRef(visit);
  const item = await review.reviewForAdd(db, TODAY, ref);
  assert.equal(item.matches.length, 0);
  const fields = review.fieldsFromApple(item.event);
  assert.deepEqual(
    [
      fields.name,
      fields.address,
      fields.rate,
      fields.preferred_time,
      fields.preferred_day,
      fields.minutes,
    ],
    ['Test Client', visit.place, '122.50', '09:00', '5', '105'],
  );
  const submit = (extra = {}, from = origin) =>
    clients.changeClient(
      db,
      1,
      new Request(origin + '/clients/edit', {
        method: 'POST',
        headers: { Origin: from },
        body: new URLSearchParams({ ...fields, do: 'save', ...extra }),
      }),
      item.name,
    );
  assert.equal((await submit({}, 'https://else.invalid')).status, 403);
  assert.equal((await submit({ name: 'Other' })).status, 409);
  assert.equal((await submit({ name: visit.title })).status, 409);
  assert.equal((await submit({ id: '7' })).status, 409);
  assert.equal(count(db, 'clients'), 0);
  const results = await Promise.all([submit(), submit()]);
  assert.equal(results.filter((result) => result.outcome === 'done').length, 1);
  assert.deepEqual(
    ['clients', 'cleanings', 'business_records'].map((table) =>
      count(db, table),
    ),
    [1, 0, 0],
  );
  assert.equal(
    (await review.reviewForAdd(db, TODAY, ref)).matches[0].rate_cents,
    12250,
  );
  assert.equal(
    review.appleReminders(await review.reviewApple(db, TODAY)).length,
    0,
  );
  db.sqlite
    .prepare('UPDATE apple_calendar SET visits = ?')
    .run(
      JSON.stringify([
        { ...visit, amountCents: 13000, place: 'Changed location' },
      ]),
    );
  assert.equal(await review.reviewForAdd(db, TODAY, ref), null);
  const [updated] = await review.reviewApple(db, TODAY);
  assert.deepEqual(
    [
      updated.event.amountCents,
      updated.event.place,
      updated.matches[0].rate_cents,
    ],
    [13000, 'Changed location', 12250],
  );
});

test('clean names group reminders, match previous imports and keep the original event identity', async () => {
  const db = database();
  const visits = ['Cleaning - Sample K.', 'Sample K.', 'Cleaning -'].map(
    (title, index) =>
      events(title, TODAY, 'none', END, { time: `1${index}:00` })[0],
  );
  connect(db, visits);
  const items = await review.reviewApple(db, TODAY);
  assert.equal(items[0].name, 'Sample K.');
  assert.equal(items[0].event.title, visits[0].title);
  assert.equal(review.appleReminders(items)[0].missing.length, 2);
  assert.equal(
    await review.reviewForAdd(db, TODAY, await review.appleRef(visits[2])),
    null,
  );
  assert.notEqual(
    await review.appleRef(visits[0]),
    await review.appleRef({ ...visits[0], title: 'Sample K.' }),
  );
  db.sqlite.exec(
    "INSERT INTO clients(name,created_at,updated_at) VALUES ('Cleaning - Sample K.',0,0)",
  );
  const matched = await review.reviewApple(db, TODAY);
  assert.equal(matched[1].matches[0].name, visits[0].title);
  assert.equal((await shown(db))[0].client, 'Sample K.');
});

test('a regular links by original title and reuses the clean profile without hiding another event', async () => {
  const db = database();
  const visits = events(
    'Cleaning - Sample K.',
    '2027-01-04',
    'weekly',
    '2027-01-18',
  );
  connect(db, [...visits, { ...visits[0], title: 'Appointment - Sample K.' }]);
  db.sqlite.exec(
    "INSERT INTO clients(name,created_at,updated_at) VALUES ('Sample K.',0,0)",
  );
  const {
    regulars: [regular],
  } = await app.loadRegulars(db, TODAY);
  assert.equal(regular.name, 'Sample K.');
  assert.equal((await send(db, keep(regular))).notice, 'kept');
  assert.equal(count(db, 'clients'), 1);
  assert.equal((await app.listKept(db))[0].title, 'cleaning - sample k.');
  assert.equal((await shown(db)).filter((visit) => visit.apple).length, 1);
});

test('a regular cannot silently duplicate an archived or ambiguous client after cleanup', async () => {
  const db = database();
  connect(
    db,
    events('Cleaning - Sample K.', '2027-01-04', 'weekly', '2027-01-18'),
  );
  const {
    regulars: [regular],
  } = await app.loadRegulars(db, TODAY);
  db.sqlite.exec(
    "INSERT INTO clients(name,active,created_at,updated_at) VALUES ('Sample K.',0,0,0)",
  );
  assert.equal((await send(db, keep(regular))).outcome, 'check');
  db.sqlite.exec(
    "UPDATE clients SET active = 1; INSERT INTO clients(name,created_at,updated_at) VALUES ('Cleaning - Sample K.',0,0)",
  );
  assert.equal((await send(db, keep(regular))).outcome, 'check');
  assert.equal(count(db, 'clients'), 2);
  assert.equal(count(db, 'cleanings'), 0);
});

test('upcoming review groups missing visits and distinguishes archived or ambiguous profiles', async () => {
  const db = database();
  const series = events('First Home', '2027-01-04', 'weekly', '2027-01-18');
  series[0].amountCents = 12500;
  connect(db, [
    ...series,
    ...events('Second Home', '2027-01-12', 'none', END, { amountCents: 0 }),
  ]);
  db.sqlite.exec(
    "INSERT INTO clients(name,active,created_at,updated_at) VALUES (' first   HOME ',1,0,0),('First Home',1,0,0),('Second Home',0,0,0)",
  );
  const list = await review.reviewApple(db, TODAY);
  const prompts = review.appleReminders(list);
  assert.deepEqual(
    plain(prompts.map((item) => [item.matches.length, item.missing.length])),
    [
      [2, 2],
      [1, 0],
    ],
  );
  assert.equal(prompts[1].matches[0].active, 0);
  db.sqlite
    .prepare('UPDATE clients SET address = ? WHERE id = 1')
    .run(series[0].place);
  assert.equal((await review.reviewApple(db, TODAY))[0].matches[0].id, 1);
  const [regular] = app.findRegulars(series, TODAY);
  assert.deepEqual([regular.rate, regular.missingAmounts], ['125.00', 2]);
  series[1].amountCents = 14500;
  const [different] = app.findRegulars(series, TODAY);
  assert.deepEqual([different.rate, different.variedAmounts], ['', true]);
});

test('repeating events are recognized, and one-time events are not', () => {
  const list = [
    ...events('Home A', '2027-01-04', 'every-2-weeks', END),
    ...events('Home B', '2027-01-07', 'monthly', END),
    ...events('Home C', '2027-01-05', 'weekly', '2027-03-02'),
    { on: '2027-01-06', time: '10:00', minutes: 60, title: 'Once', place: '' },
    { on: '2027-01-08', time: '10:00', minutes: 60, title: 'Odd', place: '' },
    { on: '2027-01-11', time: '10:00', minutes: 60, title: 'Odd', place: '' },
    { on: '2027-01-27', time: '10:00', minutes: 60, title: 'Odd', place: '' },
  ];
  assert.deepEqual(
    plain(app.findRegulars(list, TODAY)).map((one) => [
      one.title,
      one.repeats,
      one.starts_on,
      one.repeats_until,
      one.missing.length,
    ]),
    [
      ['Home A', 'every-2-weeks', '2027-01-04', null, 0],
      ['Home C', 'weekly', '2027-01-05', '2027-03-02', 0],
      ['Home B', 'monthly', '2027-01-07', null, 0],
    ],
  );
  assert.equal(app.findRegulars(list, TODAY, new Set(['home a'])).length, 2);
});

test('adding a regular leaves exactly the same visits on the calendar', async () => {
  const db = database();
  const list = events('Home A', '2027-01-04', 'every-2-weeks', END)
    // One visit was cancelled and another was moved in Apple.
    .filter(({ on }) => on !== '2027-03-01')
    .map((event) =>
      event.on === '2027-05-10' ? { ...event, on: '2027-05-11' } : event,
    );
  connect(db, list);
  const before = await shown(db);
  const { regulars } = await app.loadRegulars(db, TODAY);
  assert.equal(regulars.length, 1);
  assert.deepEqual(plain(regulars[0].missing), ['2027-03-01', '2027-05-10']);
  assert.equal(
    (await send(db, keep(regulars[0]), 'https://else.invalid')).status,
    403,
  );
  assert.equal(count(db, 'clients'), 0);
  assert.equal(
    (await send(db, keep(regulars[0], { rate: '120' }))).notice,
    'kept',
  );
  const after = await shown(db);
  assert.deepEqual(days(after), days(before));
  // Only the moved visit is still read from Apple.
  assert.deepEqual(
    after.filter(({ apple }) => apple).map(({ on }) => on),
    ['2027-05-11'],
  );
  assert.deepEqual(
    {
      ...db.sqlite
        .prepare(
          'SELECT name,address,frequency,preferred_day,preferred_time,minutes,rate_cents,flexibility FROM clients',
        )
        .get(),
    },
    {
      name: 'Home A',
      address: '1 Test St, Neenah, WI',
      frequency: 'every-2-weeks',
      preferred_day: 1,
      preferred_time: '09:00',
      minutes: 180,
      rate_cents: 12000,
      flexibility: 'fixed',
    },
  );
  // A second tap, or an old page, adds nothing.
  assert.equal((await send(db, keep(regulars[0]))).outcome, 'changed');
  assert.deepEqual([count(db, 'clients'), count(db, 'cleanings')], [1, 1]);
});

test('moving a regular here never leaves its Apple copy behind', async () => {
  const db = database();
  connect(db, events('Home A', '2027-01-04', 'every-2-weeks', END));
  const { regulars } = await app.loadRegulars(db, TODAY);
  await send(db, keep(regulars[0], { name: 'Renamed Home' }));
  assert.equal(
    (await review.reviewApple(db, TODAY))[0].matches[0].name,
    'Renamed Home',
  );
  db.sqlite.exec("UPDATE cleanings SET starts_on = '2027-01-05'");
  const visits = await shown(db, TODAY, '2027-02-28');
  assert.ok(visits.length > 3);
  assert.ok(
    visits.every(({ client, apple }) => client === 'Renamed Home' && !apple),
  );
  // Something new in Apple with the same title is never hidden.
  db.sqlite.exec('DELETE FROM apple_calendar');
  connect(db, [
    ...events('Home A', '2027-01-04', 'every-2-weeks', END),
    ...events('Home A', '2027-01-13', 'none', END, { time: '14:00' }),
  ]);
  assert.deepEqual(
    (await shown(db, TODAY, '2027-02-28'))
      .filter(({ apple }) => apple)
      .map(({ on, time }) => [on, time]),
    [['2027-01-13', '14:00']],
  );
});

test('a regular can go back to Apple, and past visits stay', async () => {
  const db = database();
  connect(db, events('Home A', '2027-01-04', 'every-2-weeks', END));
  const before = await shown(db);
  const { regulars } = await app.loadRegulars(db, TODAY);
  await send(db, keep(regulars[0]));
  assert.equal(
    (await send(db, { do: 'return', title: 'home a' })).outcome,
    'changed',
  );
  assert.equal(count(db, 'cleanings'), 1);
  db.sqlite.exec(
    "INSERT INTO cleanings (client,starts_on,start_time,minutes,repeats,client_id,created_at,updated_at) VALUES ('Home A','2026-11-02','09:00',180,'weekly',1,0,0)",
  );
  assert.equal(
    (await send(db, { do: 'return', title: 'home a', sure: 'yes' })).notice,
    'returned',
  );
  assert.deepEqual(await shown(db), before);
  assert.deepEqual(
    db.sqlite
      .prepare('SELECT starts_on,repeats_until FROM cleanings')
      .all()
      .map((row) => ({ ...row })),
    [{ starts_on: '2026-11-02', repeats_until: '2026-12-31' }],
  );
});

test('an existing profile is reused, and bad details are explained', async () => {
  const db = database();
  connect(db, events('Home A', '2027-01-04', 'every-2-weeks', END));
  db.sqlite.exec(
    "INSERT INTO clients (name,phone,rate_cents,created_at,updated_at) VALUES ('home a','555-0100',9500,0,0)",
  );
  const { regulars } = await app.loadRegulars(db, TODAY);
  for (const [extra, message] of [
    [{ name: '' }, /name/],
    [{ rate: 'lots' }, /dollar amount/],
    [{ address: 'x'.repeat(251) }, /shorter/],
  ]) {
    const result = await send(db, keep(regulars[0], extra));
    assert.equal(result.outcome, 'check');
    assert.match(result.message, message);
  }
  assert.equal(
    (await send(db, keep(regulars[0], { flexibility: 'sometimes' }))).status,
    400,
  );
  assert.equal(count(db, 'cleanings'), 0);
  await send(db, keep(regulars[0], { flexibility: 'day' }));
  assert.equal(count(db, 'clients'), 1);
  assert.deepEqual(
    {
      ...db.sqlite
        .prepare(
          'SELECT c.phone,c.client_id,c.rate_cents,p.flexibility,p.preferred_day FROM cleanings c JOIN clients p ON p.id = c.client_id',
        )
        .get(),
    },
    {
      phone: '555-0100',
      client_id: 1,
      rate_cents: 9500,
      flexibility: 'day',
      preferred_day: 1,
    },
  );
});

test('the profile form says what each choice really does', () => {
  const page = readFileSync(
    new URL('../src/pages/clients/edit.astro', import.meta.url),
    'utf8',
  ).replace(/\s+/g, ' ');
  assert.match(page, /'day'\}\s?> Always the same day; the time can change/);
  assert.match(page, /'time'\}\s?> Always the same time; the day can change/);
});
