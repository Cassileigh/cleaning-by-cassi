const { test, expect } = require('@playwright/test');
const axe = require('axe-core');
const { createHash } = require('node:crypto');
const { readFileSync, readdirSync, realpathSync } = require('node:fs');
const { DatabaseSync } = require('node:sqlite');
const { join, resolve, relative, isAbsolute } = require('node:path');

const origin = 'http://127.0.0.1:4321';
const root = resolve(__dirname, '..');
const tokens = {
  owner: 'd'.repeat(64),
  customer: 'e'.repeat(64),
  disabled: 'f'.repeat(64),
};
const privatePages = [
  '/dashboard',
  '/clients',
  '/clients/edit',
  '/business',
  '/calendar/week',
  '/calendar/blocks',
  '/calendar/assistant',
  '/calendar/import',
  '/calendar/regulars',
  '/calendar/new-client',
  '/business/report',
  '/clients/quotes',
];
let clientId;
let cleaningId;

// This suite resets only the loopback preview's throwaway D1 state. Run it with
// other SQLite-writing browser suites using --workers=1, never a deployed DB.
function open() {
  if (origin !== 'http://127.0.0.1:4321')
    throw Error('Only the local preview may be seeded');
  const state = resolve(root, '.cloudflare/state');
  const folder = realpathSync(join(state, 'v3/d1/miniflare-D1DatabaseObject'));
  const inside = relative(state, folder);
  if (inside.startsWith('..') || isAbsolute(inside))
    throw Error('Database folder escaped local preview state');
  const files = readdirSync(folder).filter((name) =>
    /^[a-f0-9]{64}\.sqlite$/.test(name),
  );
  if (files.length !== 1)
    throw Error('Expected exactly one local preview account database');
  const file = realpathSync(join(folder, files[0]));
  if (
    relative(folder, file).startsWith('..') ||
    isAbsolute(relative(folder, file))
  )
    throw Error('Database escaped preview folder');
  const db = new DatabaseSync(file);
  db.exec('PRAGMA busy_timeout = 5000');
  return db;
}
function read(sql, ...values) {
  const db = open();
  try {
    return db.prepare(sql).all(...values);
  } finally {
    db.close();
  }
}
function seed() {
  const db = open();
  try {
    db.exec('PRAGMA foreign_keys = OFF');
    const tables = db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%'",
      )
      .all();
    for (const { name } of tables)
      db.exec(`DROP TABLE "${name.replaceAll('"', '""')}"`);
    for (const file of readdirSync(join(root, 'migrations'))
      .filter((name) => /^\d+_[a-z_]+\.sql$/.test(name))
      .sort())
      db.exec(readFileSync(join(root, 'migrations', file), 'utf8'));
    db.exec('PRAGMA foreign_keys = ON');
    const now = Date.now();
    for (const [index, role] of ['owner', 'customer', 'disabled'].entries()) {
      const id = index + 1;
      db.prepare(
        'INSERT INTO people (id,email,name,role,active,created_at) VALUES (?,?,?,?,?,?)',
      ).run(
        id,
        `${role}@example.invalid`,
        'Synthetic Owner',
        role === 'customer' ? 'customer' : 'owner',
        role === 'disabled' ? 0 : 1,
        now,
      );
      db.prepare(
        'INSERT INTO sessions (token_hash,public_id,person_id,device,created_at,last_seen_at,expires_at) VALUES (?,?,?,?,?,?,?)',
      ).run(
        createHash('sha256')
          .update(JSON.stringify(['token', tokens[role]]))
          .digest('hex'),
        String(id).repeat(24),
        id,
        'Synthetic preview browser',
        now,
        now,
        now + 3_600_000,
      );
    }
  } finally {
    db.close();
  }
}
async function owner(page) {
  // WebKit does not send Secure cookies over loopback HTTP. Only this disposable
  // preview receives a synthetic session header; production keeps Secure cookies.
  await page
    .context()
    .setExtraHTTPHeaders({ Cookie: `__Host-account=${tokens.owner}` });
  await page.route('**/*', (route) => {
    if (new URL(route.request().url()).origin !== origin) return route.abort();
    return route.continue();
  });
  await page.context().addCookies([
    {
      name: '__Host-account',
      value: tokens.owner,
      url: 'https://127.0.0.1:4321',
    },
  ]);
}
async function visit(page, path) {
  const response = await page.goto(origin + path);
  expect(response.status()).toBe(200);
  expect(new URL(page.url()).pathname).toBe(new URL(origin + path).pathname);
  expect(response.headers()['cache-control']).toContain('no-store');
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute(
    'href',
    '/team.webmanifest',
  );
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute(
    'content',
    /noindex/,
  );
  return response;
}

test.describe.configure({ mode: 'serial' });
test.beforeAll(async ({ request }) => {
  await request.get(`${origin}/account`, {
    headers: { Cookie: `__Host-account=${tokens.owner}` },
  });
  seed();
});

test('every private page rejects signed-out, customer and disabled GET and POST requests', async ({
  request,
}) => {
  for (const role of [null, 'customer', 'disabled']) {
    for (const path of privatePages) {
      for (const method of ['GET', 'POST']) {
        const response = await request.fetch(origin + path, {
          method,
          headers: {
            Origin: origin,
            ...(role ? { Cookie: `__Host-account=${tokens[role]}` } : {}),
          },
          ...(method === 'POST'
            ? { form: { action: 'save', label: 'Must not save' } }
            : {}),
          maxRedirects: 0,
        });
        expect(
          response.status(),
          `${role || 'signed out'} ${method} ${path}`,
        ).toBe(303);
        expect(response.headers().location).toBe('/account');
        expect(response.headers()['cache-control']).toContain('no-store');
      }
    }
  }
  expect(read('SELECT COUNT(*) AS count FROM clients')[0].count).toBe(0);
  expect(read('SELECT COUNT(*) AS count FROM business_records')[0].count).toBe(
    0,
  );
});

test('client creation and editing preserve a linked booking snapshot and archive safely', async ({
  page,
}) => {
  await owner(page);
  await visit(page, '/clients/edit');
  await page
    .getByLabel('Client name (required)', { exact: true })
    .fill('Synthetic <i>Home</i>');
  await page.getByLabel('Phone', { exact: true }).fill('9205550123');
  await page
    .getByLabel('Email', { exact: true })
    .fill('synthetic@example.invalid');
  await page
    .getByLabel('Address', { exact: true })
    .fill('1 Synthetic Street, 54952');
  await page
    .getByRole('combobox', { name: 'Frequency', exact: true })
    .selectOption('none');
  await page.getByLabel('Preferred start time').fill('09:00');
  await page.getByLabel('Usual cleaning time (minutes)').fill('120');
  await page.getByLabel('Agreed cleaning rate ($)').fill('125.29');
  await page.getByRole('button', { name: 'Save client', exact: true }).click();
  await expect(page.getByRole('status')).toHaveText('Client profile saved.');
  clientId = Number(new URL(page.url()).searchParams.get('id'));
  expect(clientId).toBeGreaterThan(0);
  const before = read('SELECT COUNT(*) AS count FROM cleanings')[0].count;
  await visit(page, `/calendar/edit?clientId=${clientId}&date=2027-03-02`);
  await expect(page.getByLabel('Client', { exact: true })).toHaveValue(
    'Synthetic <i>Home</i>',
  );
  await expect(page.getByLabel('Start time')).toHaveValue('09:00');
  await expect(page.getByLabel('How long')).toHaveValue('120');
  expect(read('SELECT COUNT(*) AS count FROM cleanings')[0].count).toBe(before);
  await page
    .locator('#cleaning > .actions')
    .getByRole('button', { name: 'See how it fits', exact: true })
    .click();
  await expect(page.locator('.fit')).toBeVisible();
  expect(read('SELECT COUNT(*) AS count FROM cleanings')[0].count).toBe(before);
  await page
    .locator('.fit')
    .getByRole('button', { name: 'Save', exact: true })
    .click();
  await expect(page.locator('.notice')).toHaveText('Saved.');
  const booking = read(
    'SELECT id,client_id,client,rate_cents FROM cleanings',
  )[0];
  cleaningId = booking.id;
  expect(booking).toMatchObject({
    client_id: clientId,
    client: 'Synthetic <i>Home</i>',
    rate_cents: 12529,
  });
  await visit(page, `/clients/edit?id=${clientId}`);
  await page
    .getByLabel('Client name (required)', { exact: true })
    .fill('Synthetic Home Updated');
  await page.getByLabel('Agreed cleaning rate ($)').fill('200.01');
  await page.getByRole('button', { name: 'Save client', exact: true }).click();
  await expect(page.getByRole('status')).toHaveText('Client profile saved.');
  expect(
    read(
      'SELECT client,rate_cents,client_id FROM cleanings WHERE id=?',
      cleaningId,
    )[0],
  ).toMatchObject({
    client: 'Synthetic <i>Home</i>',
    rate_cents: 12529,
    client_id: clientId,
  });
  await visit(page, `/calendar/edit?id=${cleaningId}&on=2027-03-02`);
  await page.getByLabel('Start time').fill('09:30');
  await page
    .locator('#cleaning > .actions')
    .getByRole('button', { name: 'See how it fits', exact: true })
    .click();
  await expect(page.locator('.fit')).toBeVisible();
  await page
    .locator('.fit')
    .getByRole('button', { name: 'Save', exact: true })
    .click();
  await expect(page.locator('.notice')).toHaveText('Saved.');
  expect(
    read(
      'SELECT rate_cents,client_id,start_time FROM cleanings WHERE id=?',
      cleaningId,
    )[0],
  ).toMatchObject({
    rate_cents: 12529,
    client_id: clientId,
    start_time: '09:30',
  });
  await visit(page, `/clients/edit?id=${clientId}`);
  await page
    .getByRole('button', { name: 'Archive client', exact: true })
    .click();
  await expect(
    page.getByText('Archived. Past cleaning records are kept.', {
      exact: false,
    }),
  ).toBeVisible();
  expect(
    read('SELECT active FROM clients WHERE id=?', clientId)[0].active,
  ).toBe(0);
  expect(
    read('SELECT COUNT(*) AS count FROM cleanings WHERE id=?', cleaningId)[0]
      .count,
  ).toBe(1);
  await visit(page, '/clients');
  await expect(
    page.getByRole('heading', { name: 'Synthetic Home Updated' }),
  ).toHaveCount(0);
  await visit(page, '/clients?archived=1');
  await expect(
    page.getByRole('link', { name: 'Synthetic Home Updated', exact: true }),
  ).toBeVisible();
});

test('personal time holds a conflicting proposal without booking or generating money', async ({
  page,
}) => {
  await owner(page);
  await visit(page, '/calendar/blocks');
  await page
    .getByLabel('Title', { exact: true })
    .fill('Synthetic personal appointment');
  await page.getByLabel('First day').fill('2027-03-04');
  await page.getByLabel('Last day').fill('2027-03-04');
  await page.getByLabel('Start time').fill('10:00');
  await page.getByLabel('Minutes unavailable').fill('120');
  await page.getByRole('button', { name: 'Add time off' }).click();
  await expect(
    page.locator('li strong', { hasText: 'Synthetic personal appointment' }),
  ).toBeVisible();
  const count = read('SELECT COUNT(*) AS count FROM cleanings')[0].count;
  await visit(page, '/calendar/edit?date=2027-03-04');
  await page
    .getByLabel('Client', { exact: true })
    .fill('Synthetic blocked proposal');
  await page.getByLabel('Start time').fill('10:30');
  await page.getByLabel('How long').selectOption('60');
  await page
    .locator('#cleaning > .actions')
    .getByRole('button', { name: 'Save', exact: true })
    .click();
  await expect(
    page
      .locator('.warn')
      .filter({
        hasText: /Synthetic personal appointment|time off|unavailable/i,
      })
      .first(),
  ).toBeVisible();
  await expect(page.getByText('Not saved yet.', { exact: true })).toBeVisible();
  expect(read('SELECT COUNT(*) AS count FROM cleanings')[0].count).toBe(count);
  expect(read('SELECT COUNT(*) AS count FROM business_records')[0].count).toBe(
    0,
  );
});

test('business totals separate planned and actual while a calculator POST saves no record', async ({
  page,
}) => {
  await owner(page);
  const path = '/business?from=2027-03-01&to=2027-03-31';
  async function add(type, amount, miles, status, label) {
    await visit(page, path);
    const form = page.locator('form').filter({
      has: page.getByRole('button', { name: 'Save record', exact: true }),
    });
    await form
      .getByRole('combobox', { name: 'Type', exact: true })
      .selectOption(type);
    await form.getByLabel('Date', { exact: true }).fill('2027-03-02');
    await form.getByLabel('Description', { exact: true }).fill(label);
    await form.locator('[name="amount"]').fill(amount);
    await form.locator('[name="miles"]').fill(miles);
    await form
      .getByRole('combobox', { name: 'Status', exact: true })
      .selectOption(status);
    await form
      .getByRole('button', { name: 'Save record', exact: true })
      .click();
    await expect(
      page.locator('.records strong', { hasText: label }),
    ).toBeVisible();
  }
  await add('income', '200.29', '0', 'actual', 'Synthetic income');
  await add('expense', '10.07', '0', 'actual', 'Synthetic expense');
  await add('mileage', '0', '12.3', 'actual', 'Synthetic miles');
  await add('income', '500', '0', 'planned', 'Synthetic planned');
  const actual = page.locator('.totals article').filter({
    has: page.getByRole('heading', { name: 'Actual', exact: true }),
  });
  const planned = page.locator('.totals article').filter({
    has: page.getByRole('heading', { name: 'Planned', exact: true }),
  });
  await expect(actual).toContainText('$190.22');
  await expect(actual).toContainText('12.3');
  await expect(planned).toContainText('$500.00');
  const before = read('SELECT COUNT(*) AS count FROM business_records')[0]
    .count;
  const form = page.locator('form').filter({
    has: page.getByRole('button', { name: 'Calculate without saving' }),
  });
  for (const [key, value] of Object.entries({
    revenue: '200',
    distance: '100',
    cleaningHours: '3',
    driveMinutes: '60',
    mpg: '25',
    gas: '3.5',
  }))
    await form.locator(`[name="${key}"]`).fill(value);
  await form.getByRole('button', { name: 'Calculate without saving' }).click();
  await expect(
    page.getByRole('definition').filter({ hasText: '$46.50' }),
  ).toBeVisible();
  await expect(page.locator('.estimate')).toContainText('$14.00');
  await expect(page.locator('.estimate')).toContainText('$186.00');
  expect(new URL(page.url()).searchParams.has('revenue')).toBe(false);
  expect(read('SELECT COUNT(*) AS count FROM business_records')[0].count).toBe(
    before,
  );
});

test('a payment is recorded from a client’s balance and deleting it asks first', async ({
  page,
}) => {
  const db = open();
  let payer;
  try {
    const now = Date.now();
    payer = Number(
      db
        .prepare(
          "INSERT INTO clients (name,created_at,updated_at) VALUES ('Synthetic Payer',?,?)",
        )
        .run(now, now).lastInsertRowid,
    );
    const booking = db
      .prepare(
        "INSERT INTO cleanings (client,starts_on,start_time,minutes,repeats,client_id,rate_cents,created_at,updated_at) VALUES ('Synthetic Payer','2026-01-06','09:00',120,'none',?,15000,?,?)",
      )
      .run(payer, now, now).lastInsertRowid;
    db.prepare(
      "INSERT INTO visit_completion (cleaning_id,visit_on,completed_at,updated_by) VALUES (?,'2026-01-06',?,1)",
    ).run(booking, now);
  } finally {
    db.close();
  }
  await owner(page);
  await visit(page, `/clients/edit?id=${payer}`);
  const money = page.locator('.money');
  await expect(money).toContainText('Still owed');
  await expect(money).toContainText('$150.00');
  await page.getByRole('link', { name: 'Record a payment' }).click();
  await expect(
    page.getByRole('heading', {
      name: 'Record a payment from Synthetic Payer',
    }),
  ).toBeVisible();
  await expect(page.locator('[name="amount"]')).toHaveValue('150.00');
  await page.locator('[name="amount"]').fill('170');
  await page.getByRole('button', { name: 'Save record', exact: true }).click();
  await expect(page.getByText('Payment record saved.')).toBeVisible();
  await expect(money).toContainText('Paid ahead');
  await expect(money).toContainText('$20.00');
  await visit(page, '/business');
  const record = page
    .locator('.records li')
    .filter({ hasText: 'Synthetic Payer' });
  const sure = record.getByRole('button', { name: /^Yes, delete/ });
  await expect(sure).toBeHidden();
  await record.locator('summary').click();
  await sure.click();
  await expect(record).toHaveCount(0);
  const after = open();
  try {
    after.prepare('DELETE FROM cleanings WHERE client_id = ?').run(payer);
    after.prepare('DELETE FROM clients WHERE id = ?').run(payer);
  } finally {
    after.close();
  }
});

test('a synthetic photo draft is reviewed before booking and cannot be saved twice', async ({
  page,
  request,
}) => {
  const draft = 'b'.repeat(64);
  const db = open();
  try {
    const now = Date.now();
    db.prepare('INSERT INTO planner_imports VALUES (?,1,?,?,?,?)').run(
      draft,
      '2027-03',
      JSON.stringify([
        {
          client: 'Synthetic photo draft',
          date: '2027-03-08',
          time: '09:00',
          minutes: 60,
        },
      ]),
      now,
      now + 86400000,
    );
  } finally {
    db.close();
  }
  const count = read('SELECT COUNT(*) AS count FROM cleanings')[0].count;
  await owner(page);
  await visit(page, `/calendar/import?draft=${draft}`);
  await page.getByRole('link', { name: 'Review this cleaning' }).click();
  await expect(page.getByLabel('Client', { exact: true })).toHaveValue(
    'Synthetic photo draft',
  );
  await expect(page.getByLabel(/^Client profile/)).toHaveValue('');
  await page
    .locator('#cleaning > .actions')
    .getByRole('button', { name: 'See how it fits', exact: true })
    .click();
  expect(
    read('SELECT COUNT(*) AS count FROM planner_import_claims')[0].count,
  ).toBe(0);
  expect(read('SELECT COUNT(*) AS count FROM cleanings')[0].count).toBe(count);
  await page
    .locator('.fit')
    .getByRole('button', { name: 'Save', exact: true })
    .click();
  expect(read('SELECT COUNT(*) AS count FROM cleanings')[0].count).toBe(
    count + 1,
  );
  await visit(page, `/calendar/import?draft=${draft}`);
  await expect(
    page.getByText('Already saved from this draft', { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole('link', { name: 'Review this cleaning' }),
  ).toHaveCount(0);
  const duplicate = await request.post(`${origin}/calendar/edit`, {
    headers: { Origin: origin, Cookie: `__Host-account=${tokens.owner}` },
    form: {
      draft,
      row: '0',
      do: 'anyway',
      client: 'Synthetic photo draft',
      date: '2027-03-08',
      time: '09:00',
      minutes: '60',
      repeats: 'none',
      until: '',
      phone: '',
      address: '',
      notes: '',
    },
    maxRedirects: 0,
  });
  expect(duplicate.status()).toBe(409);
  expect(read('SELECT COUNT(*) AS count FROM cleanings')[0].count).toBe(
    count + 1,
  );
});

test('monthly suggestions open the review form without booking anything', async ({
  page,
  request,
}) => {
  const response = await request.post(`${origin}/clients/edit`, {
    headers: { Origin: origin, Cookie: `__Host-account=${tokens.owner}` },
    form: {
      do: 'save',
      name: 'Synthetic scheduling profile',
      address: '54952',
      frequency: 'weekly',
      minutes: '60',
      preferred_time: '09:00',
      flexibility: 'flexible',
      rate: '80',
    },
    maxRedirects: 0,
  });
  expect(response.status()).toBe(303);
  const id = new URL(response.headers().location, origin).searchParams.get(
    'id',
  );
  const before = read('SELECT COUNT(*) AS count FROM cleanings')[0].count;
  await owner(page);
  await visit(page, `/calendar/assistant?month=2027-03&clientId=${id}`);
  const review = page
    .getByRole('link', { name: 'Review this pattern' })
    .first();
  const href = new URL(await review.getAttribute('href'), origin);
  await review.click();
  await expect(page.getByLabel('Client', { exact: true })).toHaveValue(
    'Synthetic scheduling profile',
  );
  await expect(page.getByLabel('Date', { exact: true })).toHaveValue(
    href.searchParams.get('date'),
  );
  await expect(page.getByLabel('Start time', { exact: true })).toHaveValue(
    href.searchParams.get('time'),
  );
  await expect(
    page.getByRole('combobox', { name: 'Repeats', exact: true }),
  ).toHaveValue('weekly');
  expect(read('SELECT COUNT(*) AS count FROM cleanings')[0].count).toBe(before);
});

test('a regular from Apple is reviewed, added and kept on their day', async ({
  page,
}) => {
  const now = Date.now();
  const start = new Date(now + 5 * 86_400_000);
  const visits = Array.from({ length: 28 }, (_, index) => ({
    on: new Date(start.getTime() + index * 14 * 86_400_000)
      .toISOString()
      .slice(0, 10),
    time: '09:00',
    minutes: 180,
    title: 'Cleaning - Synthetic Regular',
    place: '1 Test St, Neenah, WI',
  }));
  const db = open();
  try {
    db.exec('DELETE FROM apple_calendar');
    db.prepare(
      "INSERT INTO apple_calendar (id,link,visits,read_at,tried_at) VALUES (1,'https://p01-caldav.icloud.com/published/2/test',?,?,?)",
    ).run(JSON.stringify(visits), now, now);
  } finally {
    db.close();
  }
  await owner(page);
  await visit(page, '/calendar/regulars');
  const card = page.getByRole('form', { name: 'Add Synthetic Regular' });
  await expect(card.getByLabel('Client name')).toHaveValue('Synthetic Regular');
  await expect(card.getByLabel(/^Can their day/)).toHaveValue('fixed');
  await card.getByLabel(/^Price per visit/).fill('lots');
  await card.getByRole('button', { name: /^Add this client/ }).click();
  await expect(page.getByRole('alert')).toContainText('dollar amount');
  await expect(card.getByLabel(/^Price per visit/)).toHaveValue('lots');
  await card.getByLabel(/^Price per visit/).fill('120');
  await card.getByRole('button', { name: /^Add this client/ }).click();
  await expect(page.getByRole('status').first()).toContainText('Added.');
  await visit(page, '/calendar/assistant');
  const person = page
    .getByRole('list', { name: 'Who stays on their day' })
    .getByRole('listitem')
    .filter({ hasText: 'Synthetic Regular' });
  await expect(person).toContainText('🔒 Always');
  await person.getByRole('button', { name: /^Allow other days/ }).click();
  await expect(person).toContainText('open to other days');
  await person.getByRole('button', { name: /^Always keep on/ }).click();
  await expect(person).toContainText('🔒 Always');
  const later = open();
  try {
    later.exec('DELETE FROM apple_regulars');
    later.exec('DELETE FROM apple_calendar');
  } finally {
    later.close();
  }
});

test('a big phone photo is made small before it leaves the device', async ({
  page,
}) => {
  await owner(page);
  await visit(page, '/calendar/import');
  // A noisy 4000 by 3000 picture, well over the upload limit on its own.
  const big = await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.width = 4000;
    canvas.height = 3000;
    const context = canvas.getContext('2d');
    for (let index = 0; index < 60_000; index++) {
      context.fillStyle = `hsl(${(index * 47) % 360} 60% 60%)`;
      context.fillRect((index * 137) % 4000, (index * 91) % 3000, 24, 24);
    }
    const blob = await new Promise((done) =>
      canvas.toBlob(done, 'image/jpeg', 0.95),
    );
    const bytes = new Uint8Array(await blob.arrayBuffer());
    let text = '';
    for (let start = 0; start < bytes.length; start += 8192)
      text += String.fromCharCode(...bytes.subarray(start, start + 8192));
    return btoa(text);
  });
  const buffer = Buffer.from(big, 'base64');
  expect(buffer.length).toBeGreaterThan(1024 * 1024);
  await page
    .getByLabel(/^Planner photo/)
    .setInputFiles({ name: 'IMG_0001.jpg', mimeType: 'image/jpeg', buffer });
  await expect(page.getByText('Your photo is ready.')).toBeVisible();
  const sent = await page.locator('#photo').evaluate((input) => ({
    name: input.files[0].name,
    type: input.files[0].type,
    size: input.files[0].size,
  }));
  expect(sent).toMatchObject({ name: 'photo.jpg', type: 'image/jpeg' });
  expect(sent.size).toBeLessThanOrEqual(512 * 1024);
  await page.getByLabel(/^Planner photo/).setInputFiles({
    name: 'broken.jpg',
    mimeType: 'image/jpeg',
    buffer: Buffer.from('not a picture'),
  });
  await expect(page.getByText(/couldn’t be opened/)).toBeVisible();
  await expect(page.locator('#photo')).toHaveValue('');
});

test('the whole-month plan moves a client only after it is approved', async ({
  page,
}) => {
  const day = (count) =>
    new Date(Date.now() + count * 86_400_000).toISOString().slice(0, 10);
  // Two weekly homes in the same far town, booked on different weekdays.
  const monday = Array.from({ length: 7 }, (_, index) => day(index - 21)).find(
    (value) => new Date(`${value}T12:00:00Z`).getUTCDay() === 1,
  );
  const wednesday = new Date(Date.parse(monday) + 2 * 86_400_000)
    .toISOString()
    .slice(0, 10);
  const db = open();
  try {
    db.exec('DELETE FROM cleanings');
    db.exec('DELETE FROM time_blocks');
    for (const [id, name, starts] of [
      [9001, 'Plan Home One', monday],
      [9002, 'Plan Home Two', wednesday],
    ]) {
      db.prepare(
        "INSERT INTO clients (id,name,flexibility,created_at,updated_at) VALUES (?,?,'flexible',0,0)",
      ).run(id, name);
      db.prepare(
        "INSERT INTO cleanings (id,client,address,starts_on,start_time,minutes,repeats,client_id,created_at,updated_at) VALUES (?,?,'54301',?,'09:00',120,'weekly',?,0,0)",
      ).run(id, name, starts, id);
    }
  } finally {
    db.close();
  }
  await owner(page);
  await visit(page, '/calendar/assistant?mpg=25&gas=3.20');
  await expect(page.getByText(/about \$\d+\.\d\d of gas/)).toBeVisible();
  const approve = page.getByRole('button', { name: /^Approve: Plan Home/ });
  await expect(approve).toHaveCount(1);
  expect(read('SELECT id FROM cleanings')).toHaveLength(2);
  await approve.click();
  await expect(page.getByRole('status').first()).toContainText('Saved.');
  // Earlier visits keep their day; the new pattern is a separate record.
  expect(read('SELECT id FROM cleanings')).toHaveLength(3);
  expect(
    read('SELECT id FROM cleanings WHERE repeats_until IS NOT NULL'),
  ).toHaveLength(1);
  await expect(page.getByRole('button', { name: /^Approve/ })).toHaveCount(0);
});

test('someone new gets their best days, then a profile and a reviewed booking', async ({
  page,
}) => {
  const db = open();
  try {
    db.exec('DELETE FROM cleanings');
    db.exec('DELETE FROM time_blocks');
  } finally {
    db.close();
  }
  const count = (table) => read(`SELECT COUNT(*) AS n FROM ${table}`)[0].n;
  const before = count('clients');
  await owner(page);
  await visit(page, '/calendar/new-client');
  await page.getByLabel('ZIP code or town').fill('Nowhere At All');
  await page.getByRole('button', { name: 'Find the best days' }).click();
  await expect(page.getByRole('alert')).toContainText('isn’t known');
  await expect(page.getByLabel('ZIP code or town')).toHaveValue(
    'Nowhere At All',
  );
  await page.getByLabel('ZIP code or town').fill('Neenah');
  await page.getByLabel('How long').selectOption('120');
  await page.getByLabel('Day they asked for').selectOption('3');
  await page.getByRole('button', { name: 'Find the best days' }).click();
  await expect(
    page.getByRole('heading', { name: /^Every other Wednesday at/ }).first(),
  ).toBeVisible();
  expect(count('clients')).toBe(before);
  expect(count('cleanings')).toBe(0);
  await page
    .getByRole('link', { name: /^Use this day/ })
    .first()
    .click();
  const starts = new URL(page.url()).searchParams.get('starts');
  await expect(page.getByLabel('Address', { exact: true })).toHaveValue(
    'Neenah, WI',
  );
  await page
    .getByLabel('Client name (required)', { exact: true })
    .fill('Synthetic Newcomer');
  await page.getByRole('button', { name: 'Save client', exact: true }).click();
  await expect(page).toHaveURL(/\/calendar\/edit\?clientId=\d+&date=/);
  await expect(page.getByLabel('Date', { exact: true })).toHaveValue(starts);
  await expect(page.getByLabel('Repeats')).toHaveValue('every-2-weeks');
  expect(count('clients')).toBe(before + 1);
  expect(count('cleanings')).toBe(0);
  await page.locator('#cleaning > .actions').getByText('Save').click();
  const anyway = page.getByRole('button', { name: 'Save it anyway' });
  await expect(page.locator('.notice').or(anyway)).toBeVisible();
  if (await anyway.isVisible()) await anyway.click();
  await expect(page.locator('.notice')).toHaveText('Saved.');
  expect(read('SELECT starts_on, client FROM cleanings')[0]).toMatchObject({
    starts_on: starts,
    client: 'Synthetic Newcomer',
  });
});

test('one menu everywhere, and back and Save return to the same week', async ({
  page,
}) => {
  const db = open();
  try {
    db.exec('DELETE FROM cleanings');
    db.exec('DELETE FROM time_blocks');
    db.prepare(
      `INSERT INTO cleanings (id, client, starts_on, start_time, minutes, repeats, created_at, updated_at)
       VALUES (9201, 'Synthetic Stop', '2027-05-12', '10:00', 120, 'none', 0, 0)`,
    ).run();
  } finally {
    db.close();
  }
  await owner(page);
  const top = page.locator('header .internal-links a');
  const all = ['Dashboard', 'Calendar', 'Clients', 'Money', 'Account'];
  for (const [path, current] of [
    ['/dashboard', 'Dashboard'],
    ['/calendar/apple', 'Calendar'],
    ['/calendar/edit', 'Calendar'],
    ['/clients/quotes', 'Clients'],
    ['/business/report', 'Money'],
    ['/account', 'Account'],
  ]) {
    await visit(page, path);
    await expect(top).toHaveText(all);
    await expect(
      page.locator('header .internal-links [aria-current="page"]'),
    ).toHaveText(current);
  }
  const back = page.getByRole('link', { name: /^Back to/ });
  await visit(page, '/calendar/week?on=2027-05-12');
  await expect(back).toHaveCount(0);
  await page.getByRole('link', { name: /^Synthetic Stop/ }).click();
  await expect(back).toHaveText(/Week of Monday, May 10$/);
  await page.getByLabel('Start time').fill('11:00');
  await page.locator('#cleaning > .actions').getByText('Save').click();
  await expect(page).toHaveURL(/\/calendar\/week\?on=2027-05-12&notice=saved$/);
  await expect(page.locator('.notice')).toHaveText('Saved.');
  expect(read('SELECT start_time FROM cleanings')[0].start_time).toBe('11:00');
  await page.getByRole('link', { name: /^Synthetic Stop/ }).click();
  await back.click();
  await expect(page).toHaveURL(/\/calendar\/week\?on=2027-05-12$/);
  await page.getByRole('link', { name: 'Month', exact: true }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('May 2027');
});

test('a quote request becomes a client only when the owner saves it', async ({
  page,
}) => {
  const db = open();
  try {
    db.exec('DELETE FROM quote_requests');
    db.exec('DELETE FROM cleanings');
    db.exec('DELETE FROM time_blocks');
    const add = db.prepare(
      `INSERT INTO quote_requests (id, delivery_key, name, email, phone, address, frequency, answers, received_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const answers = JSON.stringify([
      ['Cleaning Type', 'Standard'],
      ['Additional Information', 'Synthetic <b>request</b>'],
    ]);
    const day = 86_400_000;
    for (const [id, name, age] of [
      [1, 'Synthetic Asker', 1],
      [2, 'Synthetic Leaver', 2],
      [3, 'Synthetic Expired', 61],
    ])
      add.run(
        id,
        String(id).repeat(64),
        name,
        `asker${id}@example.invalid`,
        '',
        '1 Example Street, Neenah',
        'weekly',
        answers,
        Date.now() - age * day,
      );
  } finally {
    db.close();
  }
  const count = (table) => read(`SELECT COUNT(*) AS n FROM ${table}`)[0].n;
  const before = count('clients');
  await owner(page);
  await visit(page, '/dashboard');
  await page.getByRole('link', { name: /Quote requests.*2 waiting/ }).click();
  await expect(page).toHaveURL(/\/clients\/quotes$/);
  await expect(page.getByText('Synthetic Expired')).toHaveCount(0);
  const asker = page.getByRole('listitem').filter({
    has: page.getByRole('heading', { name: 'Synthetic Asker' }),
  });
  await asker.getByText('What they asked for').click();
  await expect(asker.getByText('Synthetic <b>request</b>')).toBeVisible();
  await expect(asker.getByText('Worked out for Neenah, WI')).toBeVisible();

  const leaver = page.getByRole('listitem').filter({
    has: page.getByRole('heading', { name: 'Synthetic Leaver' }),
  });
  await leaver.getByText(/^Delete/).click();
  await leaver.getByRole('button', { name: 'Yes, delete this copy' }).click();
  await expect(page.getByRole('status')).toHaveText('Request deleted.');
  expect(count('quote_requests')).toBe(2);

  await asker
    .getByRole('link', { name: /for Synthetic Asker$/ })
    .first()
    .click();
  const starts = new URL(page.url()).searchParams.get('starts');
  await expect(
    page.getByLabel('Client name (required)', { exact: true }),
  ).toHaveValue('Synthetic Asker');
  await expect(page.getByLabel('Address', { exact: true })).toHaveValue(
    '1 Example Street, Neenah',
  );
  await expect(page.getByLabel('Cleaning notes')).toHaveValue(
    /Cleaning Type: Standard/,
  );
  expect(count('clients')).toBe(before);
  await page.getByRole('button', { name: 'Save client', exact: true }).click();
  await expect(page).toHaveURL(/\/calendar\/edit\?clientId=\d+&date=/);
  await expect(page.getByLabel('Date', { exact: true })).toHaveValue(starts);
  expect(count('clients')).toBe(before + 1);
  expect(count('cleanings')).toBe(0);
  await visit(page, '/clients/quotes');
  await expect(
    page.getByRole('heading', { name: 'Already clients' }),
  ).toBeVisible();
  await expect(
    page.getByRole('link', { name: 'Synthetic Asker', exact: true }),
  ).toBeVisible();
});

test('the year report totals real entries and downloads them privately', async ({
  page,
  request,
}) => {
  const db = open();
  try {
    db.exec('DELETE FROM cleanings');
    db.exec('DELETE FROM business_records');
    db.exec(
      "INSERT INTO cleanings (id,client,address,starts_on,start_time,minutes,repeats,rate_cents,created_at,updated_at) VALUES (9201,'Report Home','54901','2026-03-03','09:00',120,'none',15000,0,0)",
    );
    db.exec(
      "INSERT INTO visit_completion (cleaning_id,visit_on,completed_at) VALUES (9201,'2026-03-03',0)",
    );
    db.prepare(
      "INSERT INTO business_records (type,date,label,amount_cents,miles_tenths,minutes,status,submission_key,updated_by,created_at) SELECT 'income','2026-03-04','Synthetic payment',15000,0,0,'actual',?,id,0 FROM people WHERE role='owner' LIMIT 1",
    ).run('e'.repeat(64));
  } finally {
    db.close();
  }
  await owner(page);
  await visit(page, '/business/report?year=2026');
  const march = page
    .locator('section', { has: page.getByRole('heading', { name: 'March' }) })
    .last();
  await expect(march).toContainText('$150.00');
  await expect(march).toContainText('2 hours');
  await expect(march).toContainText(/Miles, estimated\s*about \d+/);
  await expect(page.getByRole('heading', { level: 3 })).toHaveCount(1);
  const [file] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('link', { name: /^Download 2026 records/ }).click(),
  ]);
  expect(file.suggestedFilename()).toBe('cleaning-records-2026.csv');
  const text = require('node:fs').readFileSync(await file.path(), 'utf8');
  expect(text).toContain('2026-03-04,income,Synthetic payment,,150.00,0.0,0');
  // An expired sign-in must lead to the sign-in page, not save it as a file.
  await page.context().clearCookies();
  await page.context().setExtraHTTPHeaders({});
  await page.getByRole('link', { name: /^Download 2026 records/ }).click();
  await expect(page).toHaveURL(`${origin}/account`);
  const closed = await request.get(
    `${origin}/business/report?year=2026&download=records`,
    { maxRedirects: 0 },
  );
  expect(closed.status()).toBe(303);
  expect(await closed.text()).not.toContain('Synthetic');
});

test('a visit is moved by dragging or by Move, and only after review', async ({
  page,
}) => {
  // Next week, Monday to Sunday, so no day has passed.
  const now = Date.now();
  const monday = now + (7 - ((new Date(now).getUTCDay() + 6) % 7)) * 86_400_000;
  const day = (count) =>
    new Date(monday + count * 86_400_000).toISOString().slice(0, 10);
  const db = open();
  try {
    db.exec('DELETE FROM cleanings');
    db.exec('DELETE FROM time_blocks');
    const add = db.prepare(
      "INSERT INTO cleanings (id,client,starts_on,start_time,minutes,repeats,created_at,updated_at) VALUES (?,?,?,'09:00',120,'none',0,0)",
    );
    add.run(9101, 'Move Home One', day(0));
    add.run(9102, 'Move Home Two', day(2));
  } finally {
    db.close();
  }
  const where = () =>
    read('SELECT id, starts_on FROM cleanings ORDER BY id').map(
      ({ id, starts_on }) => `${id} ${starts_on}`,
    );
  const start = [`9101 ${day(0)}`, `9102 ${day(2)}`];
  await page.setViewportSize({ width: 1280, height: 900 });
  await owner(page);

  // Dropping on the same day does nothing; on a busy day it shows the clash.
  await visit(page, `/calendar/week?on=${day(0)}`);
  const one = page.locator('[data-drag-to*="id=9101"]');
  await one.dragTo(page.locator(`[data-drop="${day(0)}"] h2`));
  await expect(page).toHaveURL(/\/calendar\/week/);
  await one.dragTo(page.locator(`[data-drop="${day(2)}"] h2`));
  await expect(page).toHaveURL(
    new RegExp(`/calendar/edit\\?id=9101.*proposedDate=${day(2)}`),
  );
  await expect(page.locator('.warn').first()).toContainText('overlap');
  await expect(page.getByText('Not saved yet.')).toBeVisible();
  expect(where()).toEqual(start);

  // The month works the same way, and Save is what moves it.
  await visit(page, `/calendar?month=${day(0).slice(0, 7)}`);
  await one.dragTo(page.locator(`[data-drop="${day(1)}"]`));
  await expect(page).toHaveURL(new RegExp(`proposedDate=${day(1)}`));
  expect(where()).toEqual(start);
  await page.locator('.fit .actions button').click();
  await expect(page.locator('.notice')).toHaveText('Saved.');
  expect(where()).toEqual([`9101 ${day(1)}`, start[1]]);

  // The same move with the keyboard alone, carried into another week.
  await visit(page, `/calendar/week?on=${day(0)}`);
  await page.getByRole('link', { name: /^Move Move Home Two/ }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toContainText('Moving Move Home Two');
  await expect(page.locator(`[data-drop="${day(1)}"]`)).toContainText(
    'clashes',
  );
  await expect(page.locator(`[data-drop="${day(3)}"]`)).toContainText(
    'looks open',
  );
  await page.getByRole('link', { name: 'Next week →' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toContainText('Moving Move Home Two');
  await page
    .locator(`[data-drop="${day(9)}"]`)
    .getByRole('link', { name: /^Move here/ })
    .focus();
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('Date', { exact: true })).toHaveValue(day(9));
  expect(where()[1]).toBe(start[1]);
  await page.locator('.fit .actions button').click();
  await expect(page.locator('.notice')).toHaveText('Saved.');
  expect(where()[1]).toBe(`9102 ${day(9)}`);
});

// Fifteen accessibility scans in one test left a slow Mac no time to finish.
const workspacePages = {
  daily: (last) => [
    '/dashboard',
    `/calendar/week?on=${last.starts_on}&move=${last.id}&from=${last.starts_on}`,
    '/clients?archived=1',
    `/clients/edit?id=${clientId}`,
    '/business?from=2027-03-01&to=2027-03-31',
  ],
  planning: () => [
    `/business?client=${clientId}`,
    '/calendar/week',
    '/calendar/blocks',
    `/calendar/assistant?month=2027-03&clientId=${clientId}`,
    '/calendar/assistant',
  ],
  records: () => [
    '/calendar/import',
    '/calendar/new-client',
    '/business/report?year=2026',
    '/clients/quotes',
    '/clients/edit?quote=1',
  ],
};
for (const width of [320, 1440])
  for (const colorScheme of ['light', 'dark'])
    for (const [group, pages] of Object.entries(workspacePages))
      test(`private workspace ${group} pages fit ${width}px in ${colorScheme} with accessible real controls`, async ({
        page,
      }) => {
        await owner(page);
        await page.setViewportSize({ width, height: 900 });
        await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
        await page.addInitScript({ content: axe.source });
        const [last] = read('SELECT id, starts_on FROM cleanings LIMIT 1');
        for (const path of pages(last)) {
          await visit(page, path);
          await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
          expect(
            await page.evaluate(
              () => document.documentElement.scrollWidth <= innerWidth,
            ),
            path,
          ).toBe(true);
          const violations = await page.evaluate(async () =>
            (await axe.run()).violations.map(({ id, nodes }) => ({
              id,
              nodes: nodes.map((node) => node.target),
            })),
          );
          expect(violations, path).toEqual([]);
          if (path === '/dashboard')
            await page.screenshot({
              path: test.info().outputPath('dashboard.png'),
              fullPage: true,
            });
          if (path === '/calendar/import') {
            await expect(page.getByLabel(/^Planner photo/)).toBeVisible();
          }
        }
      });
