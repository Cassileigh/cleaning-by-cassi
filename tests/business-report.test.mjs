import { test } from 'node:test';
import assert from 'node:assert/strict';
import { database, load } from './account-harness.mjs';

const now = Date.parse('2027-06-01T18:00:00Z');
const report = load('src/account/business-report.ts', { now });
const route = load('src/account/route.ts');
const calendar = load('src/account/calendar.ts', { now });
const plain = (value) => JSON.parse(JSON.stringify(value));

async function filled() {
  const db = database();
  db.sqlite.exec(`
    INSERT INTO clients (id,name,created_at,updated_at) VALUES (1,'Home A',0,0);
    INSERT INTO cleanings (id,client,address,starts_on,start_time,minutes,repeats,client_id,rate_cents,created_at,updated_at) VALUES
      (1,'Home A','54301','2027-01-05','09:00',120,'weekly',1,12000,0,0),
      (2,'Loose','54901','2027-01-05','13:00',60,'none',NULL,0,0,0),
      (3,'No Place','Somewhere','2027-02-02','09:00',90,'none',NULL,5000,0,0),
      (4,'Home A','54301','2026-12-29','09:00',120,'none',1,99900,0,0);
    INSERT INTO visit_completion (cleaning_id,visit_on,completed_at,updated_by) VALUES
      (1,'2027-01-05',0,1),(1,'2027-01-12',0,1),(1,'2027-01-13',0,1),(1,'2027-01-19',0,1),
      (2,'2027-01-05',0,1),(3,'2027-02-02',0,1),(4,'2026-12-29',0,1);
    INSERT INTO skipped_visits (cleaning_id,visit_on) VALUES (1,'2027-01-19');`);
  const add = db.sqlite.prepare(
    `INSERT INTO business_records (type,date,label,amount_cents,miles_tenths,minutes,status,client_id,submission_key,updated_by,created_at)
     VALUES (?,?,?,?,?,0,?,?,?,1,0)`,
  );
  [
    ['income', '2027-01-06', 'Paid', 12000, 0, 'actual', 1],
    ['income', '2027-03-01', 'Later', 500, 0, 'planned', 1],
    ['income', '2027-02-03', 'Gift', 2000, 0, 'actual', null],
    ['expense', '2027-01-07', '=SUM(A1)', 3050, 0, 'actual', null],
    ['mileage', '2027-01-07', 'Trip, "far"', 0, 125, 'actual', null],
    ['income', '2026-12-31', 'Last year', 700, 0, 'actual', 1],
  ].forEach((row, index) => add.run(...row, String(index).padStart(64, '0')));
  return { db, year: plain(await report.yearReport(db, '2027')) };
}

test('a year adds up from completed visits and actual records only', async () => {
  const { year } = await filled();
  const [january, february, march] = year.months;
  // The skipped visit and the mark on a day it no longer falls on aren't counted.
  assert.equal(january.visits, 3);
  assert.equal(january.unpriced, 1);
  assert.equal(january.earned, 24000);
  assert.equal(january.cleaningMinutes, 300);
  assert.equal(january.received, 12000);
  assert.equal(january.expenses, 3050);
  assert.equal(january.milesTenths, 125);
  assert.equal(february.received, 2000);
  assert.equal(march.received, 0);
  assert.equal(year.months.length, 12);
  assert.equal(year.total.earned, 29000);
  assert.equal(year.total.received, 14000);
  assert.deepEqual(
    year.clients.map(({ id, name, visits, earned, received }) => [
      id,
      name,
      visits,
      earned,
      received,
    ]),
    [
      [1, 'Home A', 2, 24000, 12000],
      [null, 'No Place', 1, 5000, 0],
      [null, 'Loose', 1, 0, 0],
    ],
  );
});

test('estimated driving follows each day home and back, apart from recorded miles', async () => {
  const { db, year } = await filled();
  const home = await calendar.homeZip(db);
  const loop = (measure, ...stops) =>
    [...stops, home].reduce(
      ([sum, from], to) => [sum + measure(from, to), to],
      [0, home],
    )[0];
  const [january, february] = year.months;
  const expected =
    loop(route.driveMiles, '54301', '54901') + loop(route.driveMiles, '54301');
  assert.ok(Math.abs(january.estimatedMiles - expected) < 1e-6);
  assert.equal(
    january.estimatedDriving,
    loop(route.driveMinutes, '54301', '54901') +
      loop(route.driveMinutes, '54301'),
  );
  // An unknown address is left out and counted, never guessed.
  assert.equal(february.estimatedMiles, 0);
  assert.equal(february.unknownDays, 1);
});

test('the download is oldest first, quoted, and can’t run formulas', async () => {
  const { year } = await filled();
  const lines = report.recordsCsv(year.records).split('\r\n');
  assert.equal(
    lines[0],
    '\ufeffDate,Type,Description,Client,Amount,Miles,Minutes',
  );
  assert.equal(lines[1], '2027-01-06,income,Paid,Home A,120.00,0.0,0');
  assert.equal(lines[2], "2027-01-07,expense,'=SUM(A1),,30.50,0.0,0");
  assert.equal(lines[3], '2027-01-07,mileage,"Trip, ""far""",,0.00,12.5,0');
  assert.equal(lines.length, 6);
});

test('only real years are read, and an empty one is all zeros', async () => {
  for (const bad of ['', '2019', '2100', '20x7', '2027-01'])
    assert.equal(report.validYear(bad), false, bad);
  const year = plain(await report.yearReport(database(), '2025'));
  assert.ok(Object.values(year.total).every((value) => value === 0));
  assert.deepEqual(year.clients, []);
});
