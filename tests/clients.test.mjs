import { test } from 'node:test';
import assert from 'node:assert/strict';
import { database, load, origin } from './account-harness.mjs';

const app = load('src/account/clients.ts');
const plain = (value) => JSON.parse(JSON.stringify(value));
function profiles() {
  const db = database();
  const base = {
    ...plain(app.defaultClientFields()),
    name: 'Sample Home',
    do: 'save',
  };
  const request = (fields, headers = {}) =>
    new Request(`${origin}/clients/edit`, {
      method: 'POST',
      headers: { Origin: origin, ...headers },
      body: new URLSearchParams(fields),
    });
  const send = async (fields = {}) =>
    plain(await app.changeClient(db, 1, request({ ...base, ...fields })));
  const count = () =>
    db.sqlite.prepare('SELECT COUNT(*) AS n FROM clients').get().n;
  return { db, base, request, send, count };
}

test('profiles preserve contact details, integer cents and scheduling preferences', async () => {
  const { db, send } = profiles();
  const result = await send({
    phone: '555-010-1234',
    email: 'sample@example.com',
    address: '1 Example St, WI 54952',
    notes: 'First line\nSecond line',
    pets: 'One cat',
    frequency: 'every-2-weeks',
    preferred_day: '0',
    preferred_time: '09:30',
    minutes: '150',
    rate: '123.45',
    flexibility: 'time',
    zone: 'B',
  });
  assert.equal(result.outcome, 'done');
  const client = await app.findClient(db, result.id);
  assert.equal(client.rate_cents, 12345);
  assert.equal(client.preferred_day, 0);
  assert.equal(client.preferred_time, '09:30');
  assert.equal(client.minutes, 150);
  assert.equal(client.frequency, 'every-2-weeks');
  assert.equal(client.notes, 'First line\nSecond line');
  assert.equal(client.flexibility, 'time');
  assert.equal(client.zone, 'B');
  assert.equal(client.updated_by, 1);
  assert.equal(client.active, 1);
  assert.equal(app.clientFields(client).rate, '123.45');
  assert.equal(app.clientFields(client).preferred_day, '0');
});

test('clients have stable identities even with identical names; updates do not rewrite visits', async () => {
  const { db, send, count } = profiles();
  const first = await send({ address: '1 Example St, WI 54952' });
  const second = await send({ address: '2 Example St, WI 54956' });
  assert.notEqual(first.id, second.id);
  db.sqlite
    .prepare(
      "INSERT INTO cleanings (client, address, starts_on, start_time, minutes, created_at, updated_at) VALUES ('Sample Home', 'Original snapshot', '2027-01-05', '09:00', 180, 0, 0)",
    )
    .run();
  const before = await app.findClient(db, first.id);
  const update = await send({
    ...plain(app.clientFields(before)),
    name: 'Renamed Home',
    address: '3 Example St, WI 54952',
    rate: '0.29',
  });
  assert.deepEqual(update, { outcome: 'done', id: first.id });
  assert.equal(count(), 2);
  assert.equal((await app.findClient(db, first.id)).rate_cents, 29);
  assert.equal(
    (await app.findClient(db, second.id)).address,
    '2 Example St, WI 54956',
  );
  assert.deepEqual(
    { ...db.sqlite.prepare('SELECT client, address FROM cleanings').get() },
    { client: 'Sample Home', address: 'Original snapshot' },
  );
});

test('archive and reactivate preserve profile details and never delete clients', async () => {
  const { db, request, send, count } = profiles();
  const { id } = await send({ rate: '75', pets: 'Synthetic pet note' });
  assert.deepEqual(
    plain(await app.changeClient(db, 2, request({ id, do: 'archive' }))),
    { outcome: 'done', id },
  );
  assert.equal((await app.listClients(db)).length, 0);
  assert.equal((await app.listClients(db, true)).length, 1);
  const archived = await app.findClient(db, id);
  assert.equal(archived.active, 0);
  assert.equal(archived.updated_by, 2);
  await send({
    ...plain(app.clientFields(archived)),
    name: 'Updated archived client',
    active: '1',
  });
  assert.equal((await app.findClient(db, id)).active, 0);
  await app.changeClient(db, 1, request({ id, do: 'reactivate' }));
  assert.equal((await app.listClients(db)).length, 1);
  assert.equal((await app.findClient(db, id)).pets, 'Synthetic pet note');
  assert.equal(count(), 1);
});

test('invalid profile values return named corrections and cause no writes', async () => {
  const { send, count } = profiles();
  for (const [field, value] of [
    ['name', ''],
    ['name', 'x'.repeat(101)],
    ['phone', 'abc'],
    ['email', 'not-an-email'],
    ['address', 'x'.repeat(251)],
    ['notes', 'x'.repeat(1001)],
    ['pets', 'x'.repeat(501)],
    ['frequency', 'every-3-weeks'],
    ['preferred_day', '7'],
    ['preferred_day', '-1'],
    ['preferred_time', '24:00'],
    ['minutes', '29'],
    ['minutes', '721'],
    ['minutes', '30.5'],
    ['rate', '-1'],
    ['rate', '0.001'],
    ['rate', '1e3'],
    ['rate', '1000000.01'],
    ['rate', 'NaN'],
    ['flexibility', 'any'],
    ['zone', 'F'],
    ['active', '2'],
  ]) {
    const result = await send({ [field]: value });
    assert.equal(result.outcome, 'check', `${field}: ${value}`);
    assert.ok(result.problems.includes(field));
    assert.equal(result.fields[field], value);
  }
  assert.equal(count(), 0);
});

test('rates convert exactly at money boundaries and blank preferences stay unset', async () => {
  const { db, send } = profiles();
  for (const [rate, expected] of [
    ['', 0],
    ['0', 0],
    ['0.01', 1],
    ['1.2', 120],
    ['1000000', 100000000],
  ]) {
    const { id } = await send({ rate });
    const client = await app.findClient(db, id);
    assert.equal(client.rate_cents, expected);
    assert.equal(client.preferred_day, null);
    assert.equal(client.preferred_time, '');
  }
});

test('a rejected update preserves all saved client details', async () => {
  const { db, send } = profiles();
  const { id } = await send({ rate: '125', notes: 'Keep this note' });
  const before = plain(await app.findClient(db, id));
  const result = await send({
    ...plain(app.clientFields(before)),
    rate: '-1',
    notes: 'Do not save this note',
  });
  assert.equal(result.outcome, 'check');
  assert.ok(result.problems.includes('rate'));
  assert.deepEqual(plain(await app.findClient(db, id)), before);
});

test('request boundaries reject CSRF, duplicates, uploads, controls and malformed forms without changes', async () => {
  const { db, base, request, count } = profiles();
  const refused = async (req, status) =>
    assert.deepEqual(plain(await app.changeClient(db, 1, req)), {
      outcome: 'refused',
      status,
    });
  await refused(request(base, { Origin: 'https://other.example' }), 403);
  const absentOrigin = request(base);
  absentOrigin.headers.delete('origin');
  await refused(absentOrigin, 403);
  await refused(new Request(`${origin}/clients/edit`), 405);
  await refused(request({ ...base, faxNumber: ' ' }), 403);
  const duplicate = new URLSearchParams(base);
  duplicate.append('name', 'Other Home');
  await refused(request(duplicate), 400);
  const file = new FormData();
  for (const [key, value] of Object.entries(base)) file.set(key, value);
  file.set('pets', new Blob(['not a text field']), 'pets.txt');
  await refused(
    new Request(`${origin}/clients/edit`, {
      method: 'POST',
      headers: { Origin: origin },
      body: file,
    }),
    400,
  );
  for (const fields of [
    { name: 'Line\nBreak' },
    { notes: 'Bad\u0000note' },
    { pets: 'Bad\u007fpet' },
  ])
    await refused(request({ ...base, ...fields }), 400);
  await refused(
    new Request(`${origin}/clients/edit`, {
      method: 'POST',
      headers: { Origin: origin, 'Content-Type': 'application/json' },
      body: '{}',
    }),
    415,
  );
  await refused(
    new Request(`${origin}/clients/edit`, {
      method: 'POST',
      headers: { Origin: origin, 'Content-Type': 'multipart/form-data' },
      body: 'invalid multipart',
    }),
    400,
  );
  await refused(request({ ...base, notes: 'x'.repeat(31000) }), 413);
  await refused(request({ ...base, do: 'delete' }), 400);
  await refused(request({ ...base, id: '999999' }), 404);
  await refused(request({ do: 'archive' }), 404);
  assert.equal(count(), 0);
});

test('database constraints reject negative, fractional and out-of-range money and preferences', () => {
  const { db } = profiles();
  for (const [column, value] of [
    ['rate_cents', -1],
    ['rate_cents', 0.5],
    ['rate_cents', 100000001],
    ['preferred_day', 7],
    ['preferred_day', 0.5],
    ['minutes', 29],
    ['minutes', 30.5],
    ['active', 2],
    ['zone', 'F'],
  ]) {
    assert.throws(
      () =>
        db.sqlite
          .prepare(
            `INSERT INTO clients (name, created_at, updated_at, ${column}) VALUES ('Synthetic Home', 0, 0, ?)`,
          )
          .run(value),
      /CHECK constraint/,
    );
  }
});
