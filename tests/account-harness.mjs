import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import vm from 'node:vm';
import ts from 'typescript';

const root = new URL('../', import.meta.url);
const packages = createRequire(import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');
export const origin = 'https://cleaningbycassi.com';

// The real migration in an in-memory SQLite, behind the D1 calls the code uses.
export function database() {
  const sqlite = new DatabaseSync(':memory:');
  for (const file of readdirSync(new URL('migrations/', root)).sort())
    sqlite.exec(read(`migrations/${file}`));
  const prepare = (sql) => {
    const statement = (values) => ({
      bind: (...next) => statement(next),
      first: async () => sqlite.prepare(sql).get(...values) ?? null,
      all: async () => ({ results: sqlite.prepare(sql).all(...values) }),
      run: async () => ({
        meta: { changes: Number(sqlite.prepare(sql).run(...values).changes) },
      }),
      runInBatch: () => sqlite.prepare(sql).run(...values),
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
      sqlite.exec('BEGIN');
      try {
        // SQLite statements execute synchronously, matching one atomic D1 batch.
        // Do not yield between BEGIN and COMMIT to a concurrent test request.
        for (const item of list) item.runInBatch();
        sqlite.exec('COMMIT');
      } catch (error) {
        sqlite.exec('ROLLBACK');
        throw error;
      }
    },
  };
}

// Runs the real TypeScript with only time, network and logging replaced.
export function load(entry, overrides = {}) {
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
    TextDecoder,
    atob,
    btoa,
    AbortSignal,
    crypto,
    Date: Clock,
    console: { error: (...args) => state.logs.push(args) },
    fetch: async (url, init) => {
      if (String(url).includes('siteverify'))
        return Response.json(state.challenge);
      if (state.feed && new URL(url).hostname === 'p52-caldav.icloud.com')
        return state.feed(url);
      if (state.push && String(url).startsWith('https://web.push.apple.com/'))
        return state.push(url, init);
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
        !path.startsWith('.')
          ? packages(path)
          : module(new URL(path.endsWith('.json') ? path : `${path}.ts`, url)),
    );
    return exports;
  };
  return { state, ...module(new URL(entry, root)) };
}
