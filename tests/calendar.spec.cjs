const { test, expect } = require('@playwright/test');
const axe = require('axe-core');
const { createHash } = require('node:crypto');
const { readFileSync, readdirSync } = require('node:fs');
const { DatabaseSync } = require('node:sqlite');
const { join } = require('node:path');
const origin = 'http://127.0.0.1:4321';
const root = join(__dirname, '..');
const token = 'c'.repeat(64);

// Fills only the local preview's own throwaway database, never a real one.
function open() {
  const folder = join(
    root,
    '.cloudflare/state/v3/d1/miniflare-D1DatabaseObject',
  );
  const file = readdirSync(folder).find((name) =>
    /^[0-9a-f]{64}\.sqlite$/.test(name),
  );
  const db = new DatabaseSync(join(folder, file));
  db.exec('PRAGMA busy_timeout = 5000');
  return db;
}
function seed() {
  const db = open();
  for (const table of [
    'planner_import_claims',
    'planner_imports',
    'planner_import_usage',
    'visit_completion',
    'time_blocks',
    'business_records',
    'push_devices',
    'passkey_challenges',
    'passkeys',
    'planner',
    'apple_calendar',
    'apple_regulars',
    'skipped_visits',
    'cleanings',
    'quote_requests',
    'clients',
    'sessions',
    'sign_in_codes',
    'people',
  ])
    db.exec(`DROP TABLE IF EXISTS ${table}`);
  for (const name of readdirSync(join(root, 'migrations')).sort())
    db.exec(readFileSync(join(root, 'migrations', name), 'utf8'));
  const now = Date.now();
  db.prepare('INSERT INTO people VALUES (1, ?, ?, ?, 1, ?)').run(
    'person@example.com',
    'Test',
    'owner',
    now,
  );
  db.prepare('INSERT INTO sessions VALUES (?, ?, 1, ?, ?, ?, ?)').run(
    createHash('sha256')
      .update(JSON.stringify(['token', token]))
      .digest('hex'),
    'd'.repeat(24),
    'Test browser',
    now,
    now,
    now + 3_600_000,
  );
  db.close();
}
function connectApple() {
  const db = open();
  const now = Date.now() + 3_600_000;
  db.prepare(
    "INSERT INTO apple_calendar VALUES (1, 'secret-token', ?, 1, 1, ?, ?)",
  ).run(
    JSON.stringify([
      {
        on: '2027-03-04',
        time: '14:00',
        minutes: 60,
        title: 'Phone Home',
        place: '4 Test St, 54911',
      },
    ]),
    now,
    now,
  );
  db.close();
}
const violations = (page) =>
  page.evaluate(async () =>
    (await axe.run()).violations.map(({ id, nodes }) => [
      id,
      nodes.map(({ target }) => target.join(' ')),
    ]),
  );
const fits = (page) =>
  page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);

test.describe.configure({ mode: 'serial' });
test.beforeAll(async ({ request }) => {
  // The preview creates its database file on first use.
  await request.get(`${origin}/account`, {
    headers: { Cookie: `__Host-account=${token}` },
  });
  seed();
});

test('the calendar is closed to anyone who is not signed in', async ({
  request,
}) => {
  for (const path of [
    '/calendar',
    '/calendar/day',
    '/calendar/apple',
    '/calendar/edit',
    '/calendar/edit?id=1',
  ]) {
    const response = await request.get(origin + path, { maxRedirects: 0 });
    expect(response.status()).toBe(303);
    expect(response.headers().location).toBe('/account');
  }
  const posted = await request.post(`${origin}/calendar/edit`, {
    form: { client: 'Nobody' },
    headers: { Origin: origin },
    maxRedirects: 0,
  });
  expect(posted.status()).toBe(303);
  expect(posted.headers().location).toBe('/account');
});

test('add, move, cancel and remove a repeating cleaning', async ({ page }) => {
  await page
    .context()
    .addCookies([
      { name: '__Host-account', value: token, url: 'https://127.0.0.1:4321' },
    ]);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto(`${origin}/calendar?month=2027-03`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'March 2027',
  );
  await page
    .getByRole('link', {
      name: 'Tuesday, March 2',
      exact: true,
    })
    .click();
  await page.getByRole('link', { name: 'Add a cleaning' }).click();
  await page.getByLabel('Client', { exact: true }).fill('Test <i>Home</i>');
  await page.getByLabel('Start time').fill('08:30');
  await page.getByLabel('Repeats').selectOption('weekly');
  await page.getByLabel('Repeat until (optional)').fill('2027-03-30');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('.notice')).toHaveText('Saved.');
  // Saving returns to the day the form was opened from; its Month tab keeps the date.
  await expect(page).toHaveURL(/\/calendar\/day\?on=2027-03-02&notice=saved$/);
  await page.getByRole('link', { name: 'Month', exact: true }).click();
  const visits = page.locator('td .visit');
  await expect(visits).toHaveCount(5);
  await expect(visits.first()).toHaveText('8:30 AM Test <i>Home</i>');

  await visits.nth(1).click();
  await expect(page.getByLabel('Only this visit')).toBeChecked();
  await page.getByLabel('Date', { exact: true }).fill('2027-03-10');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('td .visit[href$="2027-03-10"]')).toHaveCount(1);
  await expect(visits).toHaveCount(5);

  await visits.nth(2).click();
  await page.getByText('Cancel or remove').click();
  await page.getByRole('button', { name: 'Cancel only this visit' }).click();
  await expect(page.locator('.notice')).toHaveText('Taken off the calendar.');
  await expect(visits).toHaveCount(4);
});

test('a badly timed cleaning is held, then a suggestion fixes it', async ({
  page,
}) => {
  await page
    .context()
    .addCookies([
      { name: '__Host-account', value: token, url: 'https://127.0.0.1:4321' },
    ]);
  const fill = async (client, address, time) => {
    await page.goto(`${origin}/calendar/edit?date=2027-03-04`);
    await page.getByLabel('Client', { exact: true }).fill(client);
    await page.getByLabel('Address (optional)').fill(address);
    await page.getByLabel('Start time').fill(time);
    await page.getByLabel('How long').selectOption('120');
    await page.locator('#cleaning > .actions').getByText('Save').click();
  };
  await fill('First Home', '1 Test St, 54952', '09:00');
  await expect(page.locator('.notice')).toHaveText('Saved.');
  await fill('Second Home', '2 Test St, 54911', '16:00');
  await expect(page.locator('.warn')).toContainText('nothing to do between');
  await expect(page.getByText('Not saved yet.')).toBeVisible();
  await page.locator('.offers button').first().click();
  await expect(page.locator('#fit-title')).toContainText('That fits nicely');
  await expect(page.locator('.warn')).toHaveCount(0);
  await page.locator('.fit').getByRole('button', { name: 'Save' }).click();
  await expect(page).toHaveURL(/\/calendar\/day\?on=2027-03-04&notice=saved$/);
  await page.getByRole('link', { name: 'Month', exact: true }).click();
  await expect(page.locator('td .visit[href$="2027-03-04"]')).toHaveCount(2);
});

test('home and a shorter order show on the day page', async ({ page }) => {
  await page
    .context()
    .addCookies([
      { name: '__Host-account', value: token, url: 'https://127.0.0.1:4321' },
    ]);
  for (const [client, zip, time] of [
    ['North', '54301', '08:00'],
    ['South', '54901', '10:00'],
    ['North Two', '54301', '13:00'],
  ]) {
    await page.goto(`${origin}/calendar/edit?date=2027-03-11`);
    await page.getByLabel('Client', { exact: true }).fill(client);
    await page.getByLabel('Address (optional)').fill(`1 Test St, ${zip}`);
    await page.getByLabel('Start time').fill(time);
    await page.getByLabel('How long').selectOption('60');
    await page.locator('#cleaning > .actions').getByText('Save').click();
    const anyway = page.getByRole('button', { name: 'Save it anyway' });
    await expect(page.locator('.notice').or(anyway)).toBeVisible();
    if (await anyway.isVisible()) await anyway.click();
    await expect(page.locator('.notice')).toHaveText('Saved.');
  }
  await page.goto(`${origin}/calendar/day?on=2027-03-11`);
  await expect(page.locator('.shorter')).toContainText('of driving');
  await expect(page.getByText('Leave home by')).toBeVisible();
  await page.getByText('Starting from Stone Toad, Menasha').click();
  await page.getByLabel('Start from another ZIP code').fill('90210');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('#home-hint')).toContainText('within about 75');
  await page.getByLabel('Start from another ZIP code').fill('54956');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Starting from 54956')).toBeVisible();
  await expect(page.getByText('Back home about')).toBeVisible();
});

test('an Apple calendar shows up beside her own visits', async ({ page }) => {
  await page
    .context()
    .addCookies([
      { name: '__Host-account', value: token, url: 'https://127.0.0.1:4321' },
    ]);
  await page.goto(`${origin}/calendar/apple`);
  await page.getByLabel('Calendar link').fill('https://example.com/a.ics');
  await page.getByRole('button', { name: 'Connect', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('isn’t an iCloud');
  // No test ever asks Apple for anything, so the copy is put in place directly.
  connectApple();
  await page.goto(`${origin}/calendar/apple`);
  await expect(page.getByText('Connected')).toBeVisible();
  expect(await page.content()).not.toContain('secret-token');
  await page.goto(`${origin}/calendar/day?on=2027-03-04`);
  await expect(page.locator('.stop')).toHaveCount(3);
  await expect(page.locator('.stop').last()).toContainText('Apple');
  await expect(page.locator('.stop').last()).toContainText(
    'Update the payment amount in Apple Calendar',
  );
});

test('an owner can review one Apple event and save a client without recording income', async ({
  page,
}) => {
  const today = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'America/Chicago',
  }).format(new Date());
  const db = open();
  const previous = db.prepare('SELECT visits FROM apple_calendar').get().visits;
  const visit = {
    on: today,
    time: '11:30',
    minutes: 105,
    title: 'Cleaning - Apple Test Person',
    place: '8 Demo St, 54911',
    amountCents: 12050,
  };
  db.prepare('UPDATE apple_calendar SET visits=?').run(JSON.stringify([visit]));
  db.close();
  try {
    await page
      .context()
      .addCookies([
        { name: '__Host-account', value: token, url: 'https://127.0.0.1:4321' },
      ]);
    await page.addInitScript({ content: axe.source });
    await page.setViewportSize({ width: 320, height: 780 });
    await page.goto(`${origin}/dashboard`);
    await expect(page.getByText(/One client is missing/)).toBeVisible();
    await page.getByRole('link', { name: 'Review Apple visits →' }).click();
    await expect(page.locator('#apple-review')).toContainText('$120.50');
    await expect(page.locator('#apple-review')).toContainText(visit.place);
    await expect(page.locator('#apple-review')).not.toContainText('Cleaning -');
    expect(await fits(page)).toBe(true);
    expect(await violations(page)).toEqual([]);
    await page.goto(`${origin}/calendar/day?on=${today}`);
    const add = page.getByRole('link', { name: /Add as client/ });
    await expect(add).toBeVisible();
    expect(await fits(page)).toBe(true);
    expect(await violations(page)).toEqual([]);
    await add.focus();
    await page.keyboard.press('Enter');
    await expect(page.locator('#name')).toHaveValue('Apple Test Person');
    await expect(
      page.locator('section[aria-labelledby="from-apple"]'),
    ).toContainText(visit.title);
    expect(page.url()).not.toMatch(/Person|Demo|12050|secret-token/);
    await expect(page.locator('#address')).toHaveValue(visit.place);
    await expect(page.locator('#preferred_time')).toHaveValue(visit.time);
    await expect(page.locator('#minutes')).toHaveValue('105');
    await expect(page.locator('#rate')).toHaveValue('120.50');
    await page.getByRole('button', { name: 'Save client' }).click();
    await expect(page.getByText('Client profile saved.')).toBeVisible();
    await expect(page.locator('#history-apple')).toBeVisible();
    await page.goto(`${origin}/dashboard`);
    await expect(page.getByText(/One client is missing/)).toHaveCount(0);
    await expect(
      page.getByRole('link', { name: /View client.*Apple Test Person/ }),
    ).toBeVisible();
    await expect(page.getByRole('link', { name: /Add as client/ })).toHaveCount(
      0,
    );
  } finally {
    const cleanup = open();
    cleanup.prepare('UPDATE apple_calendar SET visits=?').run(previous);
    cleanup
      .prepare('DELETE FROM clients WHERE name=?')
      .run('Apple Test Person');
    cleanup.close();
  }
});

for (const colorScheme of ['light', 'dark'])
  for (const width of [320, 1280])
    test(`calendar pages are clear at ${width}px in ${colorScheme}`, async ({
      page,
    }) => {
      await page.addInitScript({ content: axe.source });
      await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
      await page.setViewportSize({ width, height: 800 });
      await page.setExtraHTTPHeaders({ Cookie: `__Host-account=${token}` });
      const response = await page.goto(`${origin}/calendar?month=2027-03`);
      expect(response.headers()['cache-control']).toBe('no-store');
      await expect(
        page.locator(width < 760 ? '.agenda li' : 'td .visit').first(),
      ).toBeVisible();
      expect(await violations(page)).toEqual([]);
      expect(await fits(page)).toBe(true);
      await page.goto(`${origin}/calendar/edit?date=2027-03-02`);
      expect(await violations(page)).toEqual([]);
      expect(await fits(page)).toBe(true);
      await page.goto(`${origin}/calendar/day?on=2027-03-11`);
      await expect(page.locator('.stop')).toHaveCount(3);
      expect(await violations(page)).toEqual([]);
      expect(await fits(page)).toBe(true);
      await page.goto(`${origin}/calendar/apple`);
      await expect(page.getByText('Connected')).toBeVisible();
      expect(await violations(page)).toEqual([]);
      expect(await fits(page)).toBe(true);
      // Held on purpose, so the planning panel itself is checked too.
      await page.goto(`${origin}/calendar/edit?date=2027-03-04`);
      await page.getByLabel('Client', { exact: true }).fill('Third Home');
      await page.getByLabel('Address (optional)').fill('3 Test St, 54956');
      await page.getByLabel('Start time').fill('09:30');
      await page
        .locator('#cleaning > .actions')
        .getByRole('button', { name: 'See how it fits' })
        .click();
      await expect(page.locator('.warn').first()).toContainText('overlap');
      expect(await violations(page)).toEqual([]);
      expect(await fits(page)).toBe(true);
    });

test('Face ID is set up, signs in on a new visit and can be removed', async ({
  page,
  context,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'Only Chromium has a test passkey');
  // Passkeys need a name rather than an IP address, even locally.
  const local = 'http://localhost:4321';
  await context.setExtraHTTPHeaders({});
  const device = await context.newCDPSession(page);
  await device.send('WebAuthn.enable');
  const { authenticatorId } = await device.send(
    'WebAuthn.addVirtualAuthenticator',
    {
      options: {
        protocol: 'ctap2',
        transport: 'internal',
        hasResidentKey: true,
        hasUserVerification: true,
        isUserVerified: true,
        automaticPresenceSimulation: true,
      },
    },
  );
  await context.addCookies([
    { name: '__Host-account', value: token, url: 'https://localhost:4321' },
  ]);
  await page.goto(`${local}/account`);
  await page.getByRole('button', { name: 'Set up Face ID' }).click();
  await expect(page.locator('.notice')).toContainText('You’re set');
  await expect(
    page.getByRole('button', { name: 'Remove Face ID' }),
  ).toBeVisible();
  // The same device is not added twice.
  await page.getByRole('button', { name: 'Add another device' }).click();
  await expect(page.locator('.passkey [role="status"]')).toContainText(
    'already set up',
  );

  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page.locator('.notice')).toContainText('signed out');
  const use = page.getByRole('button', { name: 'Use Face ID or fingerprint' });
  await device.send('WebAuthn.setUserVerified', {
    authenticatorId,
    isUserVerified: false,
  });
  await use.click();
  await expect(page.locator('.passkey [role="status"]')).toContainText(
    'cancelled',
  );
  await device.send('WebAuthn.setUserVerified', {
    authenticatorId,
    isUserVerified: true,
  });
  await use.click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Hi, Test');
  await page.goto(`${local}/calendar`);
  await expect(page).toHaveURL(`${local}/calendar`);

  await page.goto(`${local}/account`);
  await page.getByRole('button', { name: 'Remove Face ID' }).click();
  await expect(page.locator('.notice')).toContainText('Removed');
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await use.click();
  await expect(page.locator('.notice')).toContainText('emailed code instead');
});

test('an owner’s pages install the calendar app, and alerts wait for their keys', async ({
  page,
}) => {
  seed();
  await page.setExtraHTTPHeaders({ Cookie: `__Host-account=${token}` });
  await page.goto(`${origin}/account`);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Hi, Test');
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute(
    'href',
    '/team.webmanifest',
  );
  await expect(page.locator('[data-push]')).toHaveCount(0);
});

// One serial file owns the local D1 resets in accessibility CI.
test.describe('Private business workspace', () => {
  require('./business-dashboard.spec.cjs');
});
