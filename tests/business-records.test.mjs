import test from 'node:test';
import assert from 'node:assert/strict';
import { database, load, origin } from './account-harness.mjs';

const app = load('src/account/business-records.ts');
const plain = (value) => JSON.parse(JSON.stringify(value));
const base = {
  action: 'save',
  type: 'income',
  date: '2026-12-24',
  label: 'Synthetic cleaning',
  amount: '100.29',
  miles: '0',
  minutes: '60',
  status: 'actual',
  submission_key: 'a'.repeat(64),
};
const request = (fields, options = {}) =>
  new Request(`${origin}/business`, {
    method: 'POST',
    body: new URLSearchParams(fields),
    headers: { Origin: origin },
    ...options,
  });
const send = async (db, changes = {}, person = 1, options = {}) =>
  plain(
    await app.changeBusinessRecords(
      db,
      person,
      request({ ...base, ...changes }, options),
    ),
  );
const list = async (db) =>
  plain(await app.listBusinessRecords(db, '2026-12-01', '2026-12-31'));

test('records use exact integer cents and tenths with separate planned and actual totals', async () => {
  const db = database();
  assert.deepEqual(await send(db), { outcome: 'done' });
  await send(db, { amount: '0.10', submission_key: 'b'.repeat(64) });
  await send(db, {
    type: 'expense',
    amount: '10.07',
    submission_key: 'c'.repeat(64),
  });
  await send(db, {
    type: 'mileage',
    amount: '0',
    miles: '12.3',
    submission_key: 'd'.repeat(64),
  });
  await send(db, {
    amount: '200.01',
    status: 'planned',
    submission_key: 'e'.repeat(64),
  });
  const records = await list(db);
  assert.equal(records.find((r) => r.amount_cents === 10029).updated_by, 1);
  const totals = plain(app.businessTotals(records));
  assert.deepEqual(totals.actual, {
    income: 10039,
    expense: 1007,
    net: 9032,
    miles_tenths: 123,
    minutes: 240,
  });
  assert.deepEqual(totals.planned, {
    income: 20001,
    expense: 0,
    net: 20001,
    miles_tenths: 0,
    minutes: 60,
  });
  assert.equal(app.state.mail.length, 0);
  db.sqlite.close();
});

test('retrying the same submission is idempotent, while reusing its key with different content conflicts', async () => {
  const db = database();
  assert.deepEqual(await send(db), { outcome: 'done' });
  assert.deepEqual(await send(db), { outcome: 'done' });
  assert.equal((await list(db)).length, 1);
  assert.deepEqual(await send(db, { amount: '999' }), {
    outcome: 'blocked',
    status: 409,
  });
  assert.equal((await list(db))[0].amount_cents, 10029);
  db.sqlite.close();
});

test('invalid, negative, nonfinite, imprecise and out-of-range record fields never persist', async () => {
  const db = database();
  for (const changes of [
    { amount: '-1' },
    { amount: 'NaN' },
    { amount: 'Infinity' },
    { amount: '1e3' },
    { amount: '0.001' },
    { amount: '1000000.01' },
    { miles: '1' },
    { type: 'mileage', amount: '0', miles: '1.01' },
    { type: 'mileage', amount: '0', miles: '100000.1' },
    { minutes: '-1' },
    { minutes: '1441' },
    { minutes: '1.5' },
    { label: 'x'.repeat(251) },
    { label: '' },
    { date: '2026-02-29' },
    { date: '2100-01-01' },
    { status: 'paid' },
    { type: 'refund' },
    { submission_key: 'untrusted' },
  ]) {
    const result = await send(db, changes);
    assert.equal(result.outcome, 'check', JSON.stringify(changes));
    assert.equal((await list(db)).length, 0);
  }
  db.sqlite.close();
});

test('inclusive numeric limits and literal zero are accepted without rounding', async () => {
  const db = database();
  assert.deepEqual(await send(db, { amount: '1000000.00', minutes: '1440' }), {
    outcome: 'done',
  });
  assert.deepEqual(
    await send(db, {
      type: 'mileage',
      amount: '0',
      miles: '100000',
      submission_key: 'b'.repeat(64),
    }),
    { outcome: 'done' },
  );
  assert.equal((await list(db))[0].miles_tenths, 1000000);
  assert.equal((await list(db))[1].amount_cents, 100000000);
  db.sqlite.close();
});

test('active owners alone may create or delete and both mutations require exact Origin', async () => {
  const db = database();
  for (const person of [3, 999])
    assert.deepEqual(await send(db, {}, person), {
      outcome: 'blocked',
      status: 403,
    });
  db.sqlite.prepare("UPDATE people SET role = 'customer' WHERE id = 2").run();
  assert.deepEqual(await send(db, {}, 2), { outcome: 'blocked', status: 403 });
  for (const Origin of ['', 'https://other.invalid', 'null'])
    assert.deepEqual(await send(db, {}, 1, { headers: { Origin } }), {
      outcome: 'blocked',
      status: 403,
    });
  assert.deepEqual(await send(db, {}, 1, { headers: {} }), {
    outcome: 'blocked',
    status: 403,
  });
  await send(db);
  const id = (await list(db))[0].id;
  assert.deepEqual(await send(db, { action: 'delete', id: String(id) }, 2), {
    outcome: 'blocked',
    status: 403,
  });
  assert.deepEqual(
    await send(db, { action: 'delete', id: String(id) }, 1, {
      headers: { Origin: 'https://other.invalid' },
    }),
    { outcome: 'blocked', status: 403 },
  );
  assert.equal((await list(db)).length, 1);
  assert.deepEqual(await send(db, { action: 'delete', id: String(id) }), {
    outcome: 'blocked',
    status: 400,
  });
  assert.equal((await list(db)).length, 1);
  assert.deepEqual(
    await send(db, { action: 'delete', id: String(id), confirm: 'yes' }),
    { outcome: 'done' },
  );
  assert.equal((await list(db)).length, 0);
  db.sqlite.close();
});

test('duplicate fields, file uploads, wrong media and bounded-body failures cannot write', async () => {
  const db = database();
  const duplicate = new URLSearchParams(base);
  duplicate.append('amount', '200');
  const file = new FormData();
  for (const [key, value] of Object.entries(base)) file.set(key, value);
  file.set('label', new Blob(['private']), 'record.txt');
  for (const [body, expected, extra] of [
    [duplicate, 400],
    [file, 400],
    [new URLSearchParams({ ...base, label: 'x'.repeat(9000) }), 413],
    ['{}', 415, { 'Content-Type': 'application/json' }],
  ]) {
    const result = await app.changeBusinessRecords(
      db,
      1,
      new Request(`${origin}/business`, {
        method: 'POST',
        headers: { Origin: origin, ...extra },
        body,
      }),
    );
    assert.equal(result.status, expected);
  }
  assert.equal((await list(db)).length, 0);
  db.sqlite.close();
});

test('period queries stay bounded to valid dates and do not fabricate calendar records', async () => {
  const db = database();
  assert.deepEqual(await list(db), []);
  await send(db);
  assert.equal(
    (await app.listBusinessRecords(db, '2026-12-24', '2026-12-24')).length,
    1,
  );
  assert.equal(
    (await app.listBusinessRecords(db, '2026-12-25', '2026-12-31')).length,
    0,
  );
  await assert.rejects(() =>
    app.listBusinessRecords(db, 'invalid', '2026-12-31'),
  );
  await assert.rejects(() =>
    app.listBusinessRecords(db, '2026-12-31', '2026-12-01'),
  );
  db.sqlite.close();
});

test('a client’s balance is their completed visits minus payments received', async () => {
  const db = database();
  db.sqlite.exec(`
    INSERT INTO clients (id,name,created_at,updated_at) VALUES (1,'Home A',0,0),(2,'Home B',0,0);
    INSERT INTO cleanings (id,client,starts_on,start_time,minutes,repeats,client_id,rate_cents,created_at,updated_at)
      VALUES (1,'Home A','2026-12-07','09:00',180,'weekly',1,12000,0,0),
             (2,'Home A','2026-12-09','09:00',180,'none',1,0,0,0),
             (3,'Home B','2026-12-08','09:00',180,'none',2,9000,0,0);
    INSERT INTO visit_completion (cleaning_id,visit_on,completed_at,updated_by) VALUES
      (1,'2026-12-07',0,1),(1,'2026-12-14',0,1),(1,'2026-12-21',0,1),(1,'2026-12-16',0,1),
      (2,'2026-12-09',0,1),(3,'2026-12-08',0,1);
    INSERT INTO skipped_visits (cleaning_id,visit_on) VALUES (1,'2026-12-21');`);
  const look = async (id) => {
    const { payments, ...totals } = plain(await app.clientMoney(db, id));
    return { ...totals, payments: payments.length };
  };
  // A canceled visit and a mark on a day the booking doesn't fall on aren't charged.
  assert.deepEqual(await look(1), {
    completed: 3,
    unpriced: 1,
    charged: 24000,
    paid: 0,
    balance: 24000,
    payments: 0,
  });
  await send(db, { client_id: '1', amount: '200.50' });
  // Only money actually received counts as a payment.
  await send(db, {
    client_id: '1',
    status: 'planned',
    submission_key: 'b'.repeat(64),
  });
  await send(db, {
    client_id: '1',
    type: 'expense',
    submission_key: 'c'.repeat(64),
  });
  await send(db, { client_id: '2', submission_key: 'd'.repeat(64) });
  await send(db, { submission_key: 'e'.repeat(64) });
  assert.equal((await look(1)).balance, 3950);
  assert.equal((await look(2)).balance, 9000 - 10029);
  const records = await list(db);
  assert.equal(records.filter(({ client }) => client === 'Home A').length, 3);
  assert.equal(records.filter(({ client }) => client === null).length, 1);
  for (const client_id of ['99', '0', '-1', 'x']) {
    const result = await send(db, {
      client_id,
      submission_key: 'f'.repeat(64),
    });
    assert.deepEqual(result.problems, ['client_id']);
  }
  // The same submission can't be reused for somebody else.
  assert.equal(
    (await send(db, { client_id: '2', amount: '200.50' })).status,
    409,
  );
  db.sqlite.close();
});

const figures = {
  action: 'calculate',
  revenue: '200',
  distance: '100',
  cleaningHours: '3',
  driveMinutes: '60',
  mpg: '25',
  gas: '3.50',
};
test('calculator estimates fuel and time with no persistence and keeps decimal money inputs precise', async () => {
  const result = plain(await app.calculateBusiness(request(figures)));
  assert.deepEqual(result.problems, []);
  assert.deepEqual(result.calculation, {
    fuel: 14,
    revenueAfterFuel: 186,
    totalHours: 4,
    effectiveHourly: 46.5,
  });
  assert.equal(app.decimalUnits('0.29', 2, 100), 29);
  assert.equal(app.decimalUnits('0.1', 2, 100), 10);
  const noDrive = plain(
    await app.calculateBusiness(
      request({ ...figures, distance: '0', driveMinutes: '0' }),
    ),
  );
  assert.equal(noDrive.calculation.fuel, 0);
});

test('calculator rejects zero MPG, negative/nonfinite values, excessive bounds and CSRF', async () => {
  for (const changes of [
    { mpg: '0' },
    { mpg: '-1' },
    { mpg: 'Infinity' },
    { gas: 'NaN' },
    { cleaningHours: '0' },
    { driveMinutes: '-1' },
    { distance: '100000.01' },
    { revenue: '-1' },
    { cleaningHours: '25' },
  ]) {
    const result = await app.calculateBusiness(
      request({ ...figures, ...changes }),
    );
    assert.ok(result.problems.length, JSON.stringify(changes));
    assert.equal(result.calculation, undefined);
  }
  assert.equal(
    (
      await app.calculateBusiness(
        request(figures, { headers: { Origin: 'https://other.invalid' } }),
      )
    ).status,
    403,
  );
  assert.equal(
    (await app.calculateBusiness(new Request(`${origin}/business`))).status,
    405,
  );
});
