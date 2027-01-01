import { test } from 'node:test';
import assert from 'node:assert/strict';
import { database, load, origin } from './account-harness.mjs';

const app = load('src/account/calendar.ts', {
  now: Date.parse('2027-01-04T18:00:00Z'),
});
const apple = load('src/account/apple.ts');
const plain = (value) => JSON.parse(JSON.stringify(value));
const days = (starts_on, repeats, from, to, repeats_until = null) =>
  plain(app.visitDays({ starts_on, repeats, repeats_until }, from, to));

function calendar() {
  const db = database();
  const send = async (fields, headers = {}) =>
    plain(
      await app.changeCalendar(
        db,
        1,
        new Request(`${origin}/calendar/edit`, {
          method: 'POST',
          body: new URLSearchParams(fields),
          headers: { Origin: origin, ...headers },
        }),
      ),
    );
  const base = {
    client: 'Test Home',
    phone: '',
    address: '',
    notes: '',
    date: '2027-01-05',
    time: '09:00',
    minutes: '180',
    repeats: 'none',
    until: '',
  };
  const add = (fields) => send({ do: 'anyway', ...base, ...fields });
  const list = async (from = '2027-01-01', to = '2027-02-28') =>
    plain(await app.listVisits(db, from, to)).map(
      ({ on, start_time, client }) => `${on} ${start_time} ${client}`,
    );
  const visit = async (on) => {
    const found = (await app.listVisits(db, on, on))[0];
    return {
      do: 'anyway',
      ...plain(app.visitFields(found)),
      id: String(found.id),
      on,
    };
  };
  return { db, base, send, add, list, visit };
}

test('repeats land on the right days, across month ends, leap days and clock changes', () => {
  assert.deepEqual(days('2027-01-05', 'none', '2027-01-01', '2027-01-31'), [
    '2027-01-05',
  ]);
  assert.deepEqual(days('2027-01-05', 'none', '2027-02-01', '2027-02-28'), []);
  assert.deepEqual(days('2027-03-02', 'weekly', '2027-03-01', '2027-03-31'), [
    '2027-03-02',
    '2027-03-09',
    '2027-03-16',
    '2027-03-23',
    '2027-03-30',
  ]);
  assert.deepEqual(
    days('2026-12-22', 'every-2-weeks', '2027-01-01', '2027-02-05'),
    ['2027-01-05', '2027-01-19', '2027-02-02'],
  );
  assert.deepEqual(
    days('2028-02-01', 'every-4-weeks', '2028-02-01', '2028-03-31'),
    ['2028-02-01', '2028-02-29', '2028-03-28'],
  );
  // Second Tuesday; then a fifth Friday, which means the last Friday.
  assert.deepEqual(days('2027-01-12', 'monthly', '2027-01-01', '2027-04-30'), [
    '2027-01-12',
    '2027-02-09',
    '2027-03-09',
    '2027-04-13',
  ]);
  assert.deepEqual(days('2027-01-29', 'monthly', '2027-01-01', '2027-04-30'), [
    '2027-01-29',
    '2027-02-26',
    '2027-03-26',
    '2027-04-30',
  ]);
  assert.deepEqual(
    days('2027-01-05', 'weekly', '2027-01-01', '2027-01-31', '2027-01-12'),
    ['2027-01-05', '2027-01-12'],
  );
});

test('a cleaning is saved as typed and listed in time order', async () => {
  const { db, add, list, visit } = calendar();
  assert.deepEqual(await add({ client: 'Later', time: '13:30' }), {
    outcome: 'done',
    notice: 'saved',
    day: '2027-01-05',
  });
  await add({
    client: "O'Test <b>",
    phone: '(555) 555-0100',
    address: '1 Test Street',
    notes: 'Line one\r\nLine two',
  });
  assert.deepEqual(await list(), [
    "2027-01-05 09:00 O'Test <b>",
    '2027-01-05 13:30 Later',
  ]);
  const saved = await visit('2027-01-05');
  assert.equal(saved.phone, '(555) 555-0100');
  assert.match(saved.notes, /Line one\s+Line two/);
  assert.equal(
    db.sqlite.prepare('SELECT updated_by FROM cleanings').get().updated_by,
    1,
  );
});

test('changing or cancelling one visit leaves the rest alone', async () => {
  const { add, send, list, visit } = calendar();
  await add({ repeats: 'weekly', until: '2027-01-26' });
  const second = await visit('2027-01-12');
  await send({ ...second, scope: 'one', date: '2027-01-13', time: '10:00' });
  await send({ do: 'remove', id: second.id, on: '2027-01-19', scope: 'one' });
  assert.deepEqual(await list(), [
    '2027-01-05 09:00 Test Home',
    '2027-01-13 10:00 Test Home',
    '2027-01-26 09:00 Test Home',
  ]);
  // The moved visit is a single one now, and a cancelled one cannot be reopened.
  assert.equal((await visit('2027-01-13')).repeats, 'none');
  for (const on of ['2027-01-12', '2027-01-19', '2027-01-20'])
    assert.equal((await send({ ...second, on })).outcome, 'missing');
});

test('changing later visits keeps the past and earlier cancellations', async () => {
  const { add, send, list, visit } = calendar();
  await add({ repeats: 'weekly', until: '2027-02-09' });
  const third = await visit('2027-01-19');
  await send({ do: 'remove', id: third.id, on: '2027-02-02', scope: 'one' });
  await send({ ...third, scope: 'later', time: '14:00' });
  assert.deepEqual(await list(), [
    '2027-01-05 09:00 Test Home',
    '2027-01-12 09:00 Test Home',
    '2027-01-19 14:00 Test Home',
    '2027-01-26 14:00 Test Home',
    '2027-02-09 14:00 Test Home',
  ]);
  const later = await visit('2027-01-26');
  await send({ do: 'remove', id: later.id, on: '2027-01-26', scope: 'later' });
  assert.equal((await list()).length, 3);
});

test('from the first visit, later means the whole cleaning', async () => {
  const { db, add, send, list, visit } = calendar();
  await add({ repeats: 'weekly', until: '2027-01-12' });
  const first = await visit('2027-01-05');
  await send({ ...first, scope: 'later', client: 'Renamed' });
  assert.deepEqual(await list(), [
    '2027-01-05 09:00 Renamed',
    '2027-01-12 09:00 Renamed',
  ]);
  assert.equal(
    db.sqlite.prepare('SELECT COUNT(*) n FROM cleanings').get().n,
    1,
  );
  await send({ do: 'remove', id: first.id, on: first.on, scope: 'later' });
  assert.deepEqual(await list(), []);
});

test('mistakes are named, keep what was typed and change nothing', async () => {
  const { add, base, list } = calendar();
  for (const [field, value] of [
    ['client', ''],
    ['client', 'x'.repeat(101)],
    ['phone', 'call me'],
    ['date', '2027-02-30'],
    ['date', '1999-01-01'],
    ['time', '25:00'],
    ['minutes', '45'],
    ['repeats', 'daily'],
    ['notes', 'x'.repeat(1001)],
  ]) {
    const result = await add({ [field]: value });
    assert.equal(result.outcome, 'check', field);
    assert.deepEqual(result.problems, [field]);
    assert.deepEqual(result.fields, { ...base, [field]: value });
  }
  const early = await add({ repeats: 'weekly', until: '2027-01-04' });
  assert.deepEqual(early.problems, ['until']);
  assert.deepEqual(await list(), []);
});

test('forms from other sites, spam and unknown visits are refused', async () => {
  const { base, send, add, list } = calendar();
  assert.deepEqual(await send(base, { Origin: 'https://evil.example' }), {
    outcome: 'refused',
    status: 403,
  });
  assert.equal((await add({ faxNumber: 'x' })).outcome, 'refused');
  assert.equal((await add({ client: 'a\u0000b' })).outcome, 'refused');
  for (const id of ['999', '1 OR 1=1', '-1'])
    assert.equal((await add({ id, on: '2027-01-05' })).outcome, 'missing');
  assert.equal((await send({ do: 'remove' })).outcome, 'missing');
  assert.deepEqual(await list(), []);
});

test('times read naturally and today follows Central time', () => {
  assert.equal(app.clock('00:30'), '12:30 AM');
  assert.equal(app.clock('09:00', 210), '12:30 PM');
  assert.equal(app.localDay(Date.parse('2027-01-06T05:30:00Z')), '2027-01-05');
  assert.equal(app.localDay(Date.parse('2027-07-06T05:30:00Z')), '2027-07-06');
});

const HOME = {
  menasha: '1 Test St, Menasha 54952',
  appleton: '2 Test St, 54911',
};

test('a day that works is saved at once; one that does not is held with better times', async () => {
  const { add, list } = calendar();
  await add({ client: 'A', address: HOME.menasha, minutes: '120' });
  const wait = await add({
    do: 'save',
    client: 'B',
    address: HOME.appleton,
    time: '16:00',
    minutes: '120',
  });
  assert.equal(wait.outcome, 'plan');
  assert.equal(wait.held, true);
  assert.match(wait.fit.problems[0], /nothing to do between A and B/);
  assert.equal((await list()).length, 1);
  const best = wait.fit.sameDay[0];
  assert.deepEqual(
    [best.date, best.near, best.known],
    ['2027-01-05', 'A', true],
  );
  // Tapping the suggestion shows the new plan; saving it then needs no override.
  const fields = { ...wait.fields, use: `${best.date} ${best.time}` };
  const tapped = await add({ ...fields, do: '' });
  assert.equal(tapped.held, false);
  assert.deepEqual(tapped.fit.problems, []);
  assert.equal((await add({ ...tapped.fields, do: 'save' })).outcome, 'done');
  assert.equal((await list()).length, 2);
});

test('checking never saves, and overlaps can still be saved on purpose', async () => {
  const { add, list } = calendar();
  await add({ client: 'A' });
  for (const action of ['check', 'save', 'use', ''])
    assert.match(
      (await add({ do: action, client: 'B', time: '10:00' })).fit.problems[0],
      /overlap/,
    );
  assert.equal((await list()).length, 1);
  await add({ do: 'anyway', client: 'B', time: '10:00' });
  assert.equal((await list()).length, 2);
  for (const use of ['2027-02-30 09:00', '2027-01-05 99:99'])
    assert.equal((await add({ use })).outcome, 'check');
});

test('repeats are checked ahead, and a visit never clashes with itself', async () => {
  const { add, send, visit } = calendar();
  await add({ client: 'A', date: '2027-01-19' });
  const held = await add({ do: 'save', client: 'B', repeats: 'weekly' });
  assert.match(held.fit.problems[0], /also clashes on Tuesday, January 19/);
  await add({ client: 'C', repeats: 'weekly', date: '2027-01-07' });
  const mine = await visit('2027-01-14');
  for (const scope of ['one', 'later'])
    assert.equal(
      (await send({ ...mine, do: 'check', scope, time: '09:30' })).fit.problems
        .length,
      0,
    );
});

test('nearby days are offered and a known client keeps their address', async () => {
  const { add } = calendar();
  await add({ client: 'A', address: HOME.menasha, date: '2027-01-07' });
  await add({ client: 'Far', address: 'x 54301', date: '2027-01-08' });
  const { fit } = await add({
    do: 'check',
    client: 'B',
    address: HOME.appleton,
  });
  assert.deepEqual(
    fit.otherDays.map(({ date, near }) => [date, near]),
    [['2027-01-07', 'A']],
  );
  const again = await add({ do: 'check', client: 'a', date: '2027-01-20' });
  assert.equal(again.fields.address, HOME.menasha);
});

test('a time that works is still held when another saves real driving', async () => {
  const { add, list, visit, send } = calendar();
  await add({ client: 'A', address: 'x 54911', minutes: '60' });
  // An empty day means a trip for one client.
  const lone = {
    do: 'save',
    client: 'B',
    address: 'x 54911',
    date: '2027-01-06',
  };
  const trip = await add(lone);
  assert.deepEqual([trip.outcome, trip.held], ['plan', true]);
  assert.match(trip.fit.tip, /a trip just for B/);
  assert.equal(trip.fit.otherDays[0].date, '2027-01-05');
  await add({ ...lone, do: 'anyway' });
  assert.equal((await list()).length, 2);
  // Changing only a note afterwards does not ask again.
  const mine = await visit('2027-01-06');
  assert.equal(
    (await send({ ...mine, do: 'save', notes: 'Side door' })).outcome,
    'done',
  );
});

test('home is kept as a known ZIP code only, and counts toward suggestions', async () => {
  const { db, add } = calendar();
  const save = (home, sentFrom = origin) =>
    app.saveHomeZip(
      db,
      new Request(`${origin}/calendar/day`, {
        method: 'POST',
        body: new URLSearchParams({ home }),
        headers: { Origin: sentFrom },
      }),
    );
  assert.equal(await save('54956', 'https://example.com'), 403);
  for (const bad of ['1 Test St 54956', '90210', '5495'])
    assert.equal(await save(bad), 'unknown');
  assert.equal(await app.homeZip(db), 'Stone Toad, Menasha');
  assert.equal(await save('54956'), 'saved');
  assert.equal(await app.homeZip(db), '54956');
  await add({ client: 'A', address: 'x 54301' });
  const { fit } = await add({
    do: 'save',
    client: 'B',
    address: 'x 54301',
    date: '2027-01-06',
  });
  assert.match(fit.tip, /saves about .* of driving/);
  assert.equal(await save(''), 'saved');
  assert.equal(await app.homeZip(db), 'Stone Toad, Menasha');
});

test('Apple amounts require clear dollar values and reject ambiguous or invalid notes', () => {
  for (const [text, expected] of [
    ['Paid $120', 12000],
    ['Payment: $120.50', 12050],
    ['$1,250.03', 125003],
    ['Payment: 120', undefined],
    ['120', undefined],
    ['Price: $1000001', undefined],
    ['Rate $85.00\nPaid $85', 8500],
    ['$0', 0],
    ['3/15 at 12:30, 555-0100', undefined],
    ['Call 12345', undefined],
    ['-$50', undefined],
    ['$25.999', undefined],
    ['$1,00', undefined],
    ['$100 - $120', undefined],
    ['$80 plus $15', undefined],
    ['Price: 1000001', undefined],
    ['$20/hr', undefined],
  ])
    assert.equal(apple.appleAmount(text), expected, text);
});

test('Apple visits join the day, survive a bad read, and are never shown twice', async () => {
  const { db, add, list, send } = calendar();
  const link = 'webcal://p52-caldav.icloud.com/published/2/secret';
  const event = (uid, title, start) =>
    `BEGIN:VEVENT\r\nUID:${uid}\r\nSUMMARY:${title}\r\nLOCATION:x 54911\r\nDTSTART;TZID=America/Chicago:${start}\r\nDURATION:PT2H\r\nEND:VEVENT\r\n`;
  const feed = (...events) =>
    `BEGIN:VCALENDAR\r\n${events.join('')}END:VCALENDAR`;
  let asked = 0;
  let body = feed(
    event(1, 'Phone Home', '20270105T130000').replace(
      'END:VEVENT',
      'DESCRIPTION:personal words\\nPaid $132.50\r\nEND:VEVENT',
    ),
    event(2, 'test home', '20270105T090000'),
  );
  app.state.feed = () => {
    asked += 1;
    return new Response(body ?? '', { status: body ? 200 : 500 });
  };
  const start = app.state.now;
  const change = (fields, sentFrom = origin) =>
    apple.changeApple(
      db,
      new Request(`${origin}/calendar/apple`, {
        method: 'POST',
        body: new URLSearchParams(fields),
        headers: { Origin: sentFrom },
      }),
      'America/Chicago',
      app.state.now,
    );
  apple.state.feed = app.state.feed;
  await add({});
  assert.equal(await change({ link }, 'https://example.com'), 403);
  assert.equal(await change({ link: 'https://example.com/a' }), 'link');
  assert.equal(asked, 0);
  assert.equal(await change({ link }), 'connected');
  const copy = db.sqlite
    .prepare('SELECT visits FROM apple_calendar')
    .get().visits;
  assert.doesNotMatch(copy, /personal words|Paid/);
  assert.equal(
    JSON.parse(copy).find((event) => event.title === 'Phone Home').amountCents,
    13250,
  );
  const day = await app.listVisits(db, '2027-01-05', '2027-01-05');
  assert.equal(
    app.asStop(day.find((visit) => visit.apple)).appleEvent.amountCents,
    13250,
  );
  assert.deepEqual(await list(), [
    '2027-01-05 09:00 Test Home',
    '2027-01-05 13:00 Phone Home',
  ]);
  assert.equal(asked, 1);
  // Its visits count when a new one is planned, and can't be opened as records.
  const { fit } = plain(
    await send({
      ...plain(app.emptyFields('2027-01-05')),
      do: 'save',
      client: 'New',
      time: '14:00',
    }),
  );
  assert.match(fit.problems.join(' '), /Phone Home and New overlap/);
  assert.equal(await app.findVisit(db, '0', '2027-01-05'), null);

  body = null;
  app.state.now = start + 16 * 60_000;
  assert.equal((await list()).length, 2);
  assert.equal((await apple.appleState(db)).failing, true);
  await list();
  assert.equal(asked, 2);
  body = feed(event(1, 'Phone Home', '20270106T130000'));
  app.state.now = start + 22 * 60_000;
  assert.equal((await list())[1], '2027-01-06 13:00 Phone Home');
  assert.equal((await apple.appleState(db)).failing, false);
  assert.doesNotMatch(
    JSON.stringify([app.state.logs, apple.state.logs]),
    /secret/,
  );

  assert.equal(await change({ do: 'disconnect' }), 'disconnected');
  assert.equal((await list()).length, 1);
  app.state.now = start;
});

test('checking one visit first never ends the repeating pattern', async () => {
  const { add, send, list, visit } = calendar();
  await add({ repeats: 'weekly', until: '2027-01-26' });
  const second = await visit('2027-01-12');
  const looked = await send({
    ...second,
    do: 'check',
    scope: 'one',
    date: '2027-01-13',
  });
  assert.equal(looked.outcome, 'plan');
  assert.deepEqual(
    [looked.fields.repeats, looked.fields.until],
    ['weekly', '2027-01-26'],
  );
  // The page sends those fields back when the owner then picks "later".
  await send({
    ...looked.fields,
    do: 'anyway',
    id: second.id,
    on: second.on,
    scope: 'later',
  });
  assert.deepEqual(await list(), [
    '2027-01-05 09:00 Test Home',
    '2027-01-13 09:00 Test Home',
    '2027-01-20 09:00 Test Home',
  ]);
});

test('moving a promised client asks first, and an owner can still do it', async () => {
  const { db, add, send, list, visit } = calendar();
  db.sqlite.exec(
    "INSERT INTO clients (id,name,flexibility,created_at,updated_at) VALUES (1,'Test Home','fixed',0,0)",
  );
  await add({ clientId: '1' });
  const mine = await visit('2027-01-05');
  const move = { ...mine, clientId: '1', do: 'save' };
  const held = await send({ ...move, date: '2027-01-06', time: '10:00' });
  assert.equal(held.outcome, 'plan');
  assert.deepEqual(held.fit.problems, [
    'Test Home is set to always stay on Tuesdays.',
  ]);
  assert.deepEqual(await list(), ['2027-01-05 09:00 Test Home']);
  // Only what was promised is questioned.
  for (const [flexibility, count] of [
    ['day', 1],
    ['time', 0],
    ['flexible', 0],
  ]) {
    db.sqlite.prepare('UPDATE clients SET flexibility = ?').run(flexibility);
    const { fit } = await send({
      ...move,
      do: 'check',
      date: '2027-01-06',
      time: '10:00',
    });
    assert.equal(fit.problems.length, count, flexibility);
  }
  // The same weekday a week later asks nothing.
  db.sqlite.prepare("UPDATE clients SET flexibility = 'fixed'").run();
  assert.equal((await send({ ...move, date: '2027-01-12' })).outcome, 'done');
  assert.deepEqual(await list(), ['2027-01-12 09:00 Test Home']);
});
