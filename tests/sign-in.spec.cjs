const { test, expect } = require('@playwright/test');
const axe = require('axe-core');
const origin = 'http://127.0.0.1:4321';

// The security check and every form post are answered here; no email is possible.
async function prepare(page) {
  await page.addInitScript({ content: axe.source });
  await page.route('https://challenges.cloudflare.com/**', (route) =>
    route.fulfill({
      contentType: 'application/javascript',
      body: `window.turnstile = {
        render(element, options) {
          window.challenge = options;
          return 'test-widget';
        },
        reset() {},
        remove() {},
      };
      window.cleaningByCassiTurnstileLoad();`,
    }),
  );
}
const violations = (page) =>
  page.evaluate(async () =>
    (await axe.run()).violations.map(({ id, nodes }) => [
      id,
      nodes.map(({ target }) => target.join(' ')),
    ]),
  );

test('sign-in waits for the security check and posts only to this site', async ({
  page,
}) => {
  await prepare(page);
  const response = await page.goto(`${origin}/account`);
  expect(response.headers()['cache-control']).toBe('no-store');
  const send = page.getByRole('button', { name: 'Email me a code' });
  await expect(send).toBeDisabled();
  expect(await page.evaluate(() => window.challenge.action)).toBe('account');
  await page.evaluate(() => window.challenge.callback('token'));
  await expect(send).toBeEnabled();
  await page.evaluate(() => window.challenge['expired-callback']());
  await expect(send).toBeDisabled();
  await expect(page.locator('#sign-in-status')).toContainText('expired');
  await page.evaluate(() => window.challenge.callback('token'));

  let posted;
  await page.route('**/account/start', (route) => {
    posted = route.request();
    return route.fulfill({ status: 200, body: 'received' });
  });
  await page.getByLabel('Email', { exact: true }).fill('person@example.com');
  await send.click();
  await page.waitForURL('**/account/start');
  expect(posted.method()).toBe('POST');
  const fields = new URLSearchParams(posted.postData());
  expect(fields.get('email')).toBe('person@example.com');
  expect(fields.get('faxNumber')).toBe('');
});

for (const colorScheme of ['light', 'dark'])
  test(`the code step is clear and accessible in ${colorScheme}`, async ({
    page,
  }) => {
    await prepare(page);
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 320, height: 568 });
    await page.setExtraHTTPHeaders({
      Cookie: `__Host-sign-in=${'a'.repeat(64)}`,
    });
    await page.goto(`${origin}/account?notice=code`);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(
      'Check your email',
    );
    await expect(page.locator('.notice')).toContainText(
      'That code didn’t work',
    );
    await expect(page.getByLabel('Sign-in code')).toHaveAttribute(
      'autocomplete',
      'one-time-code',
    );
    expect(await violations(page)).toEqual([]);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
  });

test('unknown notices are never repeated on the page', async ({ page }) => {
  await prepare(page);
  await page.goto(`${origin}/account?notice=constructor`);
  await expect(page.locator('.notice')).toHaveCount(0);
  await page.goto(`${origin}/account?notice=%3Cb%3Ehello%3C/b%3E`);
  await expect(page.locator('.notice')).toHaveCount(0);
  expect(await page.content()).not.toContain('<b>hello');
});

test('a form post from another site is refused and a plain visit returns to the page', async ({
  request,
}) => {
  const refused = await request.post(`${origin}/account/start`, {
    form: { email: 'person@example.com' },
    headers: { Origin: 'https://example.com' },
  });
  expect(refused.status()).toBe(403);
  const visit = await request.get(`${origin}/account/start`, {
    maxRedirects: 0,
  });
  expect(visit.status()).toBe(303);
  expect(visit.headers().location).toBe('/account');
});

test('a browser without passkeys only sees the emailed code', async ({
  page,
}) => {
  await prepare(page);
  await page.addInitScript(() => {
    delete window.PublicKeyCredential;
  });
  await page.goto(`${origin}/account`);
  await expect(page.locator('form[data-passkey]')).toBeHidden();
  await expect(page.getByLabel('Email', { exact: true })).toBeVisible();
});
