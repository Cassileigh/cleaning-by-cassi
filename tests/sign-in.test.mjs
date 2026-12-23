import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import vm from 'node:vm';
import ts from 'typescript';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');
const origin = 'https://cleaningbycassi.com';
const MINUTE = 60_000;

// The real migration in an in-memory SQLite, behind the D1 calls the code uses.
function database() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(read('migrations/0001_accounts.sql'));
  const prepare = (sql) => {
    const statement = (values) => ({
      bind: (...next) => statement(next),
      first: async () => sqlite.prepare(sql).get(...values) ?? null,
      all: async () => ({ results: sqlite.prepare(sql).all(...values) }),
      run: async () => ({
        meta: { changes: Number(sqlite.prepare(sql).run(...values).changes) },
      }),
    });
    return statement([]);
  };
  const add = sqlite.prepare(
    'INSERT INTO people (email, name, role, active, created_at) VALUES (?, ?, ?, ?, 0)',
  );
  add.run('one@example.com', 'One', 'owner', 1);
  add.run('two@example.com', 'Two', 'owner', 1);
  add.run('left@example.com', 'Left', 'customer', 0);
  return {
    sqlite,
    prepare,
    batch: async (list) => {
      for (const item of list) await item.run();
    },
  };
}

// Runs the real TypeScript with only time, network and logging replaced.
function load(overrides = {}) {
  const state = {
    now: 1_800_000_000_000,
    mail: [],
    logs: [],
    challenge: {
      success: true,
      hostname: 'cleaningbycassi.com',
      action: 'account',
    },
    mailStatus: 200,
    ...overrides,
  };
  class Clock extends Date {
    static now() {
      return state.now;
    }
  }
  const context = vm.createContext({
    Request,
    Response,
    Headers,
    FormData,
    URL,
    URLSearchParams,
    TextEncoder,
    AbortSignal,
    crypto,
    Date: Clock,
    console: { error: (...args) => state.logs.push(args) },
    fetch: async (url, init) => {
      if (String(url).includes('siteverify'))
        return Response.json(state.challenge);
      assert.equal(url, 'https://api.resend.com/emails');
      state.mail.push(JSON.parse(init.body));
      return Response.json({ id: 'accepted' }, { status: state.mailStatus });
    },
  });
  const cache = new Map();
  const module = (url) => {
    if (url.pathname.endsWith('.json'))
      return {
        __esModule: true,
        default: JSON.parse(readFileSync(url, 'utf8')),
      };
    if (cache.has(url.href)) return cache.get(url.href);
    const exports = {};
    cache.set(url.href, exports);
    const code = ts.transpileModule(readFileSync(url, 'utf8'), {
      compilerOptions: {
        module: ts.ModuleKind.CommonJS,
        target: ts.ScriptTarget.ES2022,
        esModuleInterop: true,
      },
    }).outputText;
    vm.runInContext(`(function (exports, require) {${code}\n})`, context)(
      exports,
      (path) =>
        module(new URL(path.endsWith('.json') ? path : `${path}.ts`, url)),
    );
    return exports;
  };
  return { state, ...module(new URL('src/account/actions.ts', root)) };
}

function site(overrides) {
  const app = load(overrides);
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
