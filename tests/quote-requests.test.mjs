import { test } from 'node:test';
import assert from 'node:assert/strict';
import { database, load, origin } from './account-harness.mjs';

const DAY = 86_400_000;
const now = Date.parse('2027-01-03T18:00:00Z');
const quotes = load('src/account/quote-requests.ts', { now });
const plain = (value) => JSON.parse(JSON.stringify(value));
const key = (letter) => letter.repeat(64);
const asked = {
  name: 'Synthetic Person',
  email: 'Person@example.com',
  phone: '(920) 555-0100',
  address: '1 Example Street, Neenah',
  frequency: 'every-2-weeks',
  answers: [
    ['Cleaning Type', 'Deep'],
    ['Square Footage', ''],
    ['Additional Information', 'Two cats'],
  ],
};
const save = (db, letter = 'a', extra = {}) =>
  quotes.saveQuoteRequest(db, key(letter), { ...asked, ...extra });
const post = (fields, from = origin) =>
  new Request(`${origin}/clients/quotes`, {
    method: 'POST',
    headers: {
      origin: from,
      'content-type': 'application/x-www-form-urlencoded',
    },
    body: new URLSearchParams({ do: 'delete', confirm: 'yes', ...fields }),
  });

test('a repeated send is kept once, without its empty answers', async () => {
  const db = database();
  await save(db);
  await save(db);
  const list = plain(await quotes.listQuoteRequests(db));
  assert.equal(list.length, 1);
  assert.deepEqual(list[0].answers, [
    ['Cleaning Type', 'Deep'],
    ['Additional Information', 'Two cats'],
  ]);
  assert.equal(list[0].client_id, null);
  assert.equal(await quotes.countWaitingQuotes(db), 1);
});

test('every copy disappears at 60 days, even one that became a client', async () => {
  const db = database();
  await save(db, 'a');
  await save(db, 'b');
  db.sqlite.exec(
    "INSERT INTO clients (id, name, created_at, updated_at) VALUES (1, 'Synthetic', 0, 0)",
  );
  await quotes.linkQuoteRequest(db, 2, 1);
  const last = now + 60 * DAY - 1;
  assert.equal((await quotes.listQuoteRequests(db, last)).length, 2);
  await quotes.clearOldQuoteRequests(db, last);
  assert.equal((await quotes.listQuoteRequests(db, last)).length, 2);
  // Hidden at once, before the daily clean-up has run.
  assert.equal((await quotes.listQuoteRequests(db, last + 1)).length, 0);
  assert.equal(await quotes.findQuoteRequest(db, '1', last + 1), null);
  assert.equal(await quotes.countWaitingQuotes(db, last + 1), 0);
  await quotes.clearOldQuoteRequests(db, last + 1);
  const rows = db.sqlite.prepare('SELECT count(*) AS n FROM quote_requests');
  assert.equal(rows.get().n, 0);
  const kept = db.sqlite.prepare('SELECT count(*) AS n FROM clients').get();
  assert.equal(kept.n, 1);
});

test('the daily schedule clears old copies', async () => {
  const db = database();
  await save(db);
  const upkeep = load('src/daily-upkeep.ts', { now: now + 61 * DAY });
  await upkeep.dailyUpkeep({ ACCOUNTS: db });
  const rows = db.sqlite.prepare('SELECT count(*) AS n FROM quote_requests');
  assert.equal(rows.get().n, 0);
});

test('a request fills in a profile the owner still has to save', async () => {
  const db = database();
  await save(db);
  const request = await quotes.findQuoteRequest(db, '1');
  const profile = plain(quotes.profileFrom(request));
  assert.deepEqual(
    [profile.name, profile.phone, profile.address, profile.frequency],
    [asked.name, asked.phone, asked.address, 'every-2-weeks'],
  );
  assert.match(profile.notes, /Cleaning Type: Deep\nAdditional Info/);
  assert.equal(profile.rate, '');
  const long = quotes.profileFrom({
    ...request,
    answers: [['Additional Information', 'x'.repeat(2500)]],
  });
  assert.equal(long.notes.length, 1000);
  assert.equal(quotes.askedRepeat({ frequency: 'not-sure-yet' }), null);
  assert.equal(quotes.askedRepeat({ frequency: '' }), null);
  const saved = db.sqlite.prepare('SELECT count(*) AS n FROM clients').get();
  assert.equal(saved.n, 0);
  for (const id of ['0', '-1', '1 OR 1=1', '', null, '9'])
    assert.equal(await quotes.findQuoteRequest(db, id), null);
});

test('someone already a client is recognised by email or phone', () => {
  const clients = [
    { id: 1, email: 'person@EXAMPLE.com', phone: '' },
    { id: 2, email: '', phone: '+1 920-555-0100' },
    { id: 3, email: '', phone: '' },
    { id: 4, email: 'other@example.com', phone: '555-0100' },
  ];
  const found = (extra) =>
    quotes.sameContact({ ...asked, ...extra }, clients).map(({ id }) => id);
  assert.deepEqual([...found({})], [1, 2]);
  assert.deepEqual([...found({ email: 'x@example.com', phone: '' })], []);
});

test('best days come from the town or ZIP code and save nothing', async () => {
  const db = database();
  await save(db, 'a');
  await save(db, 'b', { address: '12 Example Road 54301' });
  await save(db, 'c', { address: 'Somewhere Else' });
  const list = await quotes.listQuoteRequests(db);
  const days = await quotes.suggestDays(db, list, '2027-01-03');
  assert.deepEqual([...days].map(([id, { place }]) => [id, place]).sort(), [
    [1, 'Neenah, WI'],
    [2, '54301'],
  ]);
  for (const { choices } of days.values()) assert.equal(choices.length, 3);
  const rows = db.sqlite.prepare('SELECT count(*) AS n FROM cleanings').get();
  assert.equal(rows.n, 0);
});

test('only a confirmed, same-site request from an owner deletes a copy', async () => {
  const db = database();
  await save(db);
  const count = () =>
    db.sqlite.prepare('SELECT count(*) AS n FROM quote_requests').get().n;
  const remove = (fields, from, person = 1) =>
    quotes.deleteQuoteRequest(db, person, post(fields, from));
  assert.equal(await remove({ id: '1' }, 'https://example.com'), 403);
  assert.equal(await remove({ id: '1', confirm: 'no' }), 400);
  assert.equal(await remove({ id: '1', do: 'other' }), 400);
  assert.equal(await remove({ id: 'x' }), 400);
  await remove({ id: '1' }, origin, 3);
  assert.equal(count(), 1);
  assert.equal(await remove({ id: '1' }), 303);
  assert.equal(count(), 0);
});

test('deleting a profile or linking twice never loses the first link by mistake', async () => {
  const db = database();
  db.sqlite.exec('PRAGMA foreign_keys = ON');
  await save(db);
  db.sqlite.exec(
    "INSERT INTO clients (id, name, created_at, updated_at) VALUES (1, 'First', 0, 0), (2, 'Second', 0, 0)",
  );
  await quotes.linkQuoteRequest(db, 1, 1);
  await quotes.linkQuoteRequest(db, 1, 2);
  assert.equal((await quotes.findQuoteRequest(db, '1')).client, 'First');
  db.sqlite.exec('DELETE FROM clients WHERE id = 1');
  assert.equal((await quotes.findQuoteRequest(db, '1')).client_id, null);
});
