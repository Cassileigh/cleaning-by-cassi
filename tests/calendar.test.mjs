import { test } from 'node:test';
import assert from 'node:assert/strict';
import { database, load, origin } from './account-harness.mjs';

const app = load('src/account/calendar.ts');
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
  const add = (fields) => send({ ...base, ...fields });
  const list = async (from = '2027-01-01', to = '2027-02-28') =>
    (await app.listVisits(db, from, to)).map(
      ({ on, start_time, client }) => `${on} ${start_time} ${client}`,
    );
  const visit = async (on) => {
    const found = (await app.listVisits(db, on, on))[0];
    return { ...plain(app.visitFields(found)), id: String(found.id), on };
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
