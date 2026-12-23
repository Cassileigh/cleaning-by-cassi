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
function seed() {
  const folder = join(
    root,
    '.cloudflare/state/v3/d1/miniflare-D1DatabaseObject',
  );
  const file = readdirSync(folder).find((name) =>
    /^[0-9a-f]{64}\.sqlite$/.test(name),
  );
  const db = new DatabaseSync(join(folder, file));
  db.exec('PRAGMA busy_timeout = 5000');
  for (const table of [
    'skipped_visits',
    'cleanings',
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
  for (const path of ['/calendar', '/calendar/edit', '/calendar/edit?id=1']) {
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
      name: 'Add a cleaning on Tuesday, March 2',
      exact: true,
    })
    .click();
  await page.getByLabel('Client', { exact: true }).fill('Test <i>Home</i>');
  await page.getByLabel('Start time').fill('08:30');
  await page.getByLabel('Repeats').selectOption('weekly');
  await page.getByLabel('Repeat until (optional)').fill('2027-03-30');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.locator('.notice')).toHaveText('Saved.');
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
    });
