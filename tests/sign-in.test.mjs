import { test } from 'node:test';
import assert from 'node:assert/strict';
import { database, load, origin } from './account-harness.mjs';
import { softPasskey } from './soft-passkey.mjs';
import { softPushBrowser, softPushKeys } from './soft-push.mjs';

const MINUTE = 60_000;

function site(overrides) {
  const app = load('src/account/actions.ts', overrides);
  const db = database();
  const env = {
    ACCOUNTS: db,
    QUOTE_RATE_LIMITER: { limit: async () => ({ success: true }) },
    TURNSTILE_SECRET: 'test',
    TURNSTILE_HOSTNAMES: 'cleaningbycassi.com',
    RESEND_API_KEY: 'test',
  };
  // A browser keeps its own cookies, as a visitor's would.
  const browser = (agent = 'Mozilla/5.0 (iPhone) Safari/604.1') => {
    const jar = new Map();
    const post = async (action, fields = {}, headers = {}) => {
      const waiting = [];
      const response = await app.handleAccountAction(
        action,
        new Request(`${origin}/account/${action}`, {
          method: 'POST',
          body: new URLSearchParams({
            'cf-turnstile-response': 'token',
            ...fields,
          }),
          headers: {
            Origin: origin,
            'User-Agent': agent,
            Cookie: [...jar].map((pair) => pair.join('=')).join('; '),
            ...headers,
          },
        }),
        env,
        (work) => waiting.push(work),
      );
      await Promise.all(waiting);
      for (const line of response.headers.getSetCookie()) {
        assert.match(
          line,
          /^__Host-[a-z-]+=[0-9a-f]*; Path=\/; Max-Age=\d+; Secure; HttpOnly; SameSite=Lax$/,
        );
        const [, name, value] = /^([^=]+)=([^;]*)/.exec(line);
        if (value) jar.set(name, value);
        else jar.delete(name);
      }
      assert.equal(response.headers.get('cache-control'), 'no-store');
      if (response.headers.get('content-type')?.includes('json'))
        return response.json();
      return response.headers.get('location') ?? response.status;
    };
    return { jar, post };
  };
  const code = () => /\d{8}/.exec(app.state.mail.at(-1).text)[0];
  const count = (table) =>
    db.sqlite.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;
  const signIn = async (agent) => {
    const person = browser(agent);
    await person.post('start', { email: 'one@example.com' });
    assert.equal(await person.post('code', { code: code() }), '/account');
    return person;
  };
  return { ...app, db, env, browser, code, count, signIn };
}

test('an emailed code signs a known person in, once, and only digests are stored', async () => {
  const { state, db, browser, code, count } = site();
  const phone = browser();
  assert.equal(
    await phone.post('start', { email: ' One@Example.com ' }),
    '/account',
  );
  assert.deepEqual(state.mail[0].to, ['one@example.com']);
  assert.equal(
    state.mail[0].from,
    'Cleaning by Cassi <quotes@cleaningbycassi.com>',
  );
  const sent = code();
  const pending = phone.jar.get('__Host-sign-in');
  assert.equal(
    await phone.post('code', { code: `${sent.slice(0, 4)} ${sent.slice(4)}` }),
    '/account',
  );
  assert.ok(phone.jar.get('__Host-account'));
  assert.equal(phone.jar.has('__Host-sign-in'), false);
  const stored = JSON.stringify([
    db.sqlite.prepare('SELECT * FROM sign_in_codes').all(),
    db.sqlite.prepare('SELECT * FROM sessions').all(),
  ]);
  for (const secret of [sent, pending, phone.jar.get('__Host-account')])
    assert.equal(stored.includes(secret), false);
  phone.jar.set('__Host-sign-in', pending);
  assert.equal(
    await phone.post('code', { code: sent }),
    '/account?notice=code',
  );
  assert.equal(count('sessions'), 1);
});

test('an unknown or switched-off address gets the same answer and no email', async () => {
  const { state, browser, count } = site();
  for (const email of ['nobody@example.com', 'left@example.com']) {
    const visitor = browser();
    assert.equal(await visitor.post('start', { email }), '/account');
    assert.ok(visitor.jar.get('__Host-sign-in'));
    assert.equal(
      await visitor.post('code', { code: '12345678' }),
      '/account?notice=code',
    );
  }
  assert.equal(state.mail.length, 0);
  assert.equal(count('sessions'), 0);
});

test('a code works only in the browser that asked, for ten minutes and five tries', async () => {
  const { state, browser, code } = site();
  const mine = browser();
  await mine.post('start', { email: 'one@example.com' });
  const right = code();
  const other = browser();
  assert.equal(
    await other.post('code', { code: right }),
    '/account?notice=expired',
  );
  await other.post('start', { email: 'nobody@example.com' });
  assert.equal(
    await other.post('code', { code: right }),
    '/account?notice=code',
  );

  const wrong = right === '00000000' ? '00000001' : '00000000';
  await Promise.all(
    Array.from({ length: 5 }, () => mine.post('code', { code: wrong })),
  );
  assert.equal(
    await mine.post('code', { code: right }),
    '/account?notice=code',
  );

  await mine.post('start', { email: 'one@example.com' });
  state.now += 10 * MINUTE;
  assert.equal(
    await mine.post('code', { code: code() }),
    '/account?notice=code',
  );
});

test('one person is sent at most ten codes an hour', async () => {
  const { state, browser } = site();
  for (let index = 0; index < 12; index += 1)
    assert.equal(
      await browser().post('start', { email: 'one@example.com' }),
      '/account',
    );
  assert.equal(state.mail.length, 10);
  await browser().post('start', { email: 'two@example.com' });
  assert.equal(state.mail.length, 11);
  state.now += 61 * MINUTE;
  await browser().post('start', { email: 'one@example.com' });
  assert.equal(state.mail.length, 12);
});

test('nothing is sent without the origin, security check, limiter and settings', async () => {
  const email = { email: 'one@example.com' };
  const app = site();
  for (const Origin of ['https://evil.example', 'null'])
    assert.equal(await app.browser().post('start', email, { Origin }), 403);
  const noOrigin = await app.handleAccountAction(
    'start',
    new Request(`${origin}/account/start`, {
      method: 'POST',
      body: new URLSearchParams(email),
    }),
    app.env,
    () => {},
  );
  assert.equal(noOrigin.status, 403);
  assert.equal(
    await app.browser().post('start', { ...email, faxNumber: 'x' }),
    '/account?notice=invalid',
  );
  assert.equal(
    await app.browser().post('start', { email: 'not an address' }),
    '/account?notice=email',
  );
  assert.equal(
    await app
      .browser()
      .post('start', { ...email, 'cf-turnstile-response': '' }),
    '/account?notice=check',
  );
  app.state.challenge = {
    success: true,
    hostname: 'cleaningbycassi.com',
    action: 'quote',
  };
  assert.equal(
    await app.browser().post('start', email),
    '/account?notice=check',
  );
  app.env.QUOTE_RATE_LIMITER = { limit: async () => ({ success: false }) };
  for (const action of ['start', 'code'])
    assert.equal(
      await app.browser().post(action, email),
      '/account?notice=busy',
    );
  for (const missing of [
    'QUOTE_RATE_LIMITER',
    'ACCOUNTS',
    'TURNSTILE_SECRET',
    'TURNSTILE_HOSTNAMES',
    'RESEND_API_KEY',
  ]) {
    const partial = site();
    delete partial.env[missing];
    assert.equal(
      await partial.browser().post('start', email),
      '/account?notice=unavailable',
      missing,
    );
    assert.equal(partial.state.mail.length, 0);
  }
  assert.equal(app.state.mail.length, 0);
});

test('failures stay private: no address, code or provider detail in answers or logs', async () => {
  const rejected = site({ mailStatus: 500 });
  await rejected.browser().post('start', { email: 'one@example.com' });
  assert.equal(rejected.state.logs.length, 1);
  assert.doesNotMatch(JSON.stringify(rejected.state.logs), /@|\d{8}/);
  const broken = site();
  broken.env.ACCOUNTS = {
    batch: async () => {
      throw new Error('private detail one@example.com');
    },
    prepare: broken.db.prepare,
  };
  assert.equal(
    await broken.browser().post('start', { email: 'one@example.com' }),
    '/account?notice=unavailable',
  );
  assert.doesNotMatch(JSON.stringify(broken.state.logs), /private|@/);
  assert.equal(await broken.browser().post('unknown'), 404);
});

test('devices can be signed out one at a time or together, never for someone else', async () => {
  const { db, browser, code, count, signIn } = site();
  const phone = await signIn();
  const laptop = await signIn('Mozilla/5.0 (Macintosh) Chrome/140 Safari/537');
  await signIn('Mozilla/5.0 (Windows NT 10.0) Chrome/140 Edg/140');
  const two = browser();
  await two.post('start', { email: 'two@example.com' });
  await two.post('code', { code: code() });
  const labels = db.sqlite
    .prepare('SELECT device, public_id FROM sessions ORDER BY rowid')
    .all();
  assert.deepEqual(
    labels.map(({ device }) => device),
    ['iPhone · Safari', 'Mac · Chrome', 'Windows · Edge', 'iPhone · Safari'],
  );
  await two.post('devices', { device: labels[0].public_id });
  assert.equal(count('sessions'), 4);
  assert.equal(
    await phone.post('devices', { device: labels[1].public_id }),
    '/account?notice=device-out',
  );
  assert.equal(count('sessions'), 3);
  assert.equal(
    await laptop.post('devices', { device: 'all' }),
    '/account?notice=expired',
  );
  await phone.post('devices', { device: 'all' });
  assert.equal(count('sessions'), 2);
  assert.equal(await phone.post('sign-out'), '/account?notice=signed-out');
  assert.equal(phone.jar.size, 0);
  assert.equal(count('sessions'), 1);
});

test('only an active owner counts as an owner', async () => {
  const { db, env, currentOwner, signIn } = site();
  const phone = await signIn();
  const ask = (token) =>
    currentOwner(
      new Request(origin, { headers: { Cookie: `__Host-account=${token}` } }),
      env,
    );
  const token = phone.jar.get('__Host-account');
  assert.equal((await ask(token)).name, 'One');
  assert.equal(await ask('a'.repeat(64)), null);
  assert.equal(await ask('nonsense'), null);
  db.sqlite.exec("UPDATE people SET role = 'customer'");
  assert.equal(await ask(token), null);
  db.sqlite.exec("UPDATE people SET role = 'owner', active = 0");
  assert.equal(await ask(token), null);
  env.ACCOUNTS = undefined;
  assert.equal(await ask(token), null);
});

test('a sign-in ends after thirty days or as soon as the person is switched off', async () => {
  const { state, db, signIn } = site();
  const phone = await signIn();
  db.sqlite.exec('UPDATE people SET active = 0');
  assert.equal(
    await phone.post('devices', { device: 'all' }),
    '/account?notice=expired',
  );
  db.sqlite.exec('UPDATE people SET active = 1');
  assert.equal(
    await phone.post('devices', { device: 'all' }),
    '/account?notice=device-out',
  );
  state.now += 30 * 24 * 60 * MINUTE;
  assert.equal(
    await phone.post('devices', { device: 'all' }),
    '/account?notice=expired',
  );
});

test('Face ID signs a person back in on a new visit, and codes still work', async () => {
  const { db, browser, signIn, count } = site();
  const phone = softPasskey(origin);
  const person = await signIn();
  const making = await person.post('passkey-options', { purpose: 'add' });
  assert.equal(making.rp.id, 'cleaningbycassi.com');
  assert.equal(making.user.name, 'one@example.com');
  assert.equal(
    await person.post('passkey-add', { response: phone.add(making) }),
    '/account?notice=passkey-added',
  );
  assert.equal(count('passkey_challenges'), 0);
  assert.equal(
    db.sqlite.prepare('SELECT device FROM passkeys').get().device,
    'iPhone · Safari',
  );

  const later = browser();
  const options = await later.post('passkey-options', { purpose: 'sign-in' });
  const response = phone.signIn(options);
  assert.equal(await later.post('passkey', { response }), '/account');
  assert.ok(later.jar.has('__Host-account'));
  assert.ok(!later.jar.has('__Host-passkey'));
  assert.equal(count('sessions'), 2);
  // The same answer never works again.
  assert.equal(
    await later.post('passkey', { response }),
    '/account?notice=passkey',
  );
  assert.equal(count('sessions'), 2);
  await signIn();
});

test('a challenge belongs to one browser, purpose and five minutes', async () => {
  const { state, browser, signIn, count } = site();
  const phone = softPasskey(origin);
  const person = await signIn();
  // Signed out, nobody can start adding one.
  assert.equal(
    await browser().post('passkey-options', { purpose: 'add' }),
    '/account?notice=expired',
  );
  assert.equal(
    await browser().post('passkey-add', { response: '{}' }),
    '/account?notice=expired',
  );
  // A sign-in challenge cannot add a passkey.
  const wrong = await person.post('passkey-options', { purpose: 'sign-in' });
  assert.equal(
    await person.post('passkey-add', {
      response: phone.add({ ...wrong, user: {} }),
    }),
    '/account?notice=passkey-not-added',
  );
  assert.equal(count('passkeys'), 0);
  const making = await person.post('passkey-options', { purpose: 'add' });
  await person.post('passkey-add', { response: phone.add(making) });
  assert.equal(count('passkeys'), 1);

  const mine = browser();
  const options = await mine.post('passkey-options', { purpose: 'sign-in' });
  const refused = '/account?notice=passkey';
  const response = phone.signIn(options);
  assert.equal(await browser().post('passkey', { response }), refused);
  state.now += 5 * MINUTE + 1;
  assert.equal(await mine.post('passkey', { response }), refused);
});

test('removing a passkey, or switching its person off, ends it at once', async () => {
  const { db, browser, signIn, count } = site();
  const phone = softPasskey(origin);
  const person = await signIn();
  const making = await person.post('passkey-options', { purpose: 'add' });
  await person.post('passkey-add', { response: phone.add(making) });
  const attempt = async () => {
    const visitor = browser();
    const options = await visitor.post('passkey-options', {});
    return visitor.post('passkey', { response: phone.signIn(options) });
  };
  assert.equal(await attempt(), '/account');
  db.sqlite.exec('UPDATE people SET active = 0 WHERE id = 1');
  assert.equal(await attempt(), '/account?notice=passkey');
  db.sqlite.exec('UPDATE people SET active = 1 WHERE id = 1');

  // Another person cannot remove it.
  db.sqlite.exec('UPDATE passkeys SET person_id = 2');
  await person.post('passkey-remove', { passkey: '1' });
  assert.equal(count('passkeys'), 1);
  db.sqlite.exec('UPDATE passkeys SET person_id = 1');
  assert.equal(
    await person.post('passkey-remove', { passkey: '1' }),
    '/account?notice=passkey-removed',
  );
  assert.equal(count('passkeys'), 0);
  assert.equal(await attempt(), '/account?notice=passkey');
});

test('asking for a challenge is rate limited, and ten passkeys is the most', async () => {
  const { db, env, browser, signIn } = site();
  const person = await signIn();
  for (let n = 0; n < 10; n++)
    db.sqlite.exec(
      `INSERT INTO passkeys (credential_id, person_id, public_key, counter, transports, device, created_at)
       VALUES ('k${n}', 1, '', 0, '', 'A browser', 0)`,
    );
  assert.equal(
    await person.post('passkey-options', { purpose: 'add' }),
    '/account?notice=invalid',
  );
  env.QUOTE_RATE_LIMITER.limit = async () => ({ success: false });
  assert.equal(
    await browser().post('passkey-options', {}),
    '/account?notice=busy',
  );
});

// Signed-in owners whose browsers record what arrives.
function alerts(answer = () => 201) {
  const arrived = [];
  const app = site({
    push: async (url, init) => {
      arrived.push({ url, init });
      return new Response(null, { status: answer(url) });
    },
  });
  app.env.WEB_PUSH_KEYS = softPushKeys();
  return { ...app, arrived };
}

test('a quote alert reaches every owner device and never holds a detail', async () => {
  const app = alerts();
  const push = load('src/account/push.ts', app.state);
  const phone = await app.signIn();
  const device = softPushBrowser();
  const saved = { subscription: device.json };
  assert.deepEqual(await phone.post('push-save', saved), { ok: true });
  assert.deepEqual(await phone.post('push-save', saved), { ok: true });
  assert.equal(app.count('push_devices'), 1);
  assert.deepEqual(
    await phone.post('push-test', { endpoint: device.endpoint }),
    { sent: 1 },
  );
  assert.equal(await push.announceQuote(app.env), 1);
  const alert = device.read(app.arrived.at(-1).init.body);
  assert.match(alert.tag, /^quote-/);
  assert.deepEqual(
    { ...alert, tag: '' },
    {
      title: 'New quote request',
      body: 'Someone just asked for a quote. The details are in your email.',
      url: '/clients/quotes',
      tag: '',
    },
  );
  // Nothing is sent without the keys, or to someone switched off or not an owner.
  assert.equal(await push.announceQuote({ ...app.env, WEB_PUSH_KEYS: '' }), 0);
  assert.equal(await push.announceQuote({}), 0);
  app.db.sqlite.exec("UPDATE people SET role = 'customer' WHERE id = 1");
  assert.equal(await push.announceQuote(app.env), 0);
  app.db.sqlite.exec(
    "UPDATE people SET role = 'owner', active = 0 WHERE id = 1",
  );
  assert.equal(await push.announceQuote(app.env), 0);
});

test('signing a device out stops its alerts, but a sign-in running out does not', async () => {
  const app = alerts();
  const push = load('src/account/push.ts', app.state);
  const phone = await app.signIn();
  const laptop = await app.signIn('Mozilla/5.0 (Macintosh) Chrome/140');
  const tablet = await app.signIn('Mozilla/5.0 (iPad) Safari/604.1');
  for (const browser of [phone, laptop, tablet])
    await browser.post('push-save', { subscription: softPushBrowser().json });
  assert.equal(app.count('push_devices'), 3);
  await tablet.post('sign-out');
  assert.equal(app.count('push_devices'), 2);
  await phone.post('devices', { device: 'all' });
  assert.equal(app.count('push_devices'), 1);
  app.state.now += 31 * 24 * 60 * MINUTE;
  await app.signIn('Mozilla/5.0 (Windows NT 10.0) Edg/140');
  assert.equal(app.count('sessions'), 1);
  assert.equal(await push.announceQuote(app.env), 1);
});

test('a device belongs to its person, and dropped ones are forgotten', async () => {
  let status = 201;
  const app = alerts(() => status);
  const phone = await app.signIn();
  const device = softPushBrowser();
  await phone.post('push-save', { subscription: device.json });
  const two = app.browser();
  await two.post('start', { email: 'two@example.com' });
  await two.post('code', { code: app.code() });
  const { endpoint } = device;
  assert.deepEqual(await two.post('push-test', { endpoint }), { sent: 0 });
  await two.post('push-remove', { endpoint });
  assert.equal(
    await two.post('push-forget', { id: '1' }),
    '/account?notice=push-off',
  );
  assert.equal(app.count('push_devices'), 1);
  status = 500;
  assert.deepEqual(await phone.post('push-test', { endpoint }), { sent: 0 });
  assert.equal(app.count('push_devices'), 1);
  status = 410;
  assert.deepEqual(await phone.post('push-test', { endpoint }), { sent: 0 });
  assert.equal(app.count('push_devices'), 0);
  for (let made = 0; made < 12; made++)
    await phone.post('push-save', { subscription: softPushBrowser().json });
  assert.equal(app.count('push_devices'), 10);
});

test('alerts need a signed-in owner, this site and a real push service', async () => {
  const app = alerts();
  const subscription = softPushBrowser().json;
  const stranger = app.browser();
  const phone = await app.signIn();
  for (const action of ['push-save', 'push-remove', 'push-test', 'push-forget'])
    assert.equal(
      await stranger.post(action, { subscription, id: '1' }),
      '/account?notice=expired',
    );
  assert.equal(
    await phone.post(
      'push-save',
      { subscription },
      { Origin: 'https://a.test' },
    ),
    403,
  );
  assert.equal(
    await phone.post('push-save', {
      subscription: softPushBrowser('https://a.test/x').json,
    }),
    '/account?notice=invalid',
  );
  app.db.sqlite.exec("UPDATE people SET role = 'customer' WHERE id = 1");
  assert.equal(
    await phone.post('push-save', { subscription }),
    '/account?notice=expired',
  );
  assert.equal(app.count('push_devices'), 0);
  app.env.QUOTE_RATE_LIMITER = { limit: async () => ({ success: false }) };
  assert.equal(await phone.post('push-test'), '/account?notice=busy');
});
