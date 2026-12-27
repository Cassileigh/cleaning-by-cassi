import { parseFormRequest } from '../form-request-engine';
import { escapeHtml, isValidEmail, verifyChallenge } from '../form-engine';
import { acceptMail } from '../form-delivery';
import { sendMail } from '../mail';
import type { ApplicationBindings } from '../bindings';
import {
  addPasskey,
  PASSKEY_MINUTES,
  passkeyOptions,
  redeemPasskey,
  removePasskey,
} from './passkeys';
import { removePushDevice, savePushDevice, testPushDevice } from './push';
import {
  CODE_MINUTES,
  describeDevice,
  endOtherSessions,
  endSession,
  findSession,
  isToken,
  issueCode,
  randomToken,
  redeemCode,
  SESSION_DAYS,
  startSession,
  type Database,
} from './store';

export type AccountBindings = ApplicationBindings & {
  ACCOUNTS?: Database;
  /** "<public>.<private>": this site's own push sender keys. */
  WEB_PUSH_KEYS?: string;
};
export const SESSION_COOKIE = '__Host-account';
export const CODE_COOKIE = '__Host-sign-in';
export const PASSKEY_COOKIE = '__Host-passkey';
export const TURNSTILE_ACTION = 'account';

/** Astro redirects are separate responses, so private cache headers must follow them. */
export function privateRedirect(location: string, status: 303 = 303) {
  return new Response(null, {
    status,
    headers: {
      Location: location,
      'Cache-Control': 'no-store',
      'X-Robots-Tag': 'noindex, nofollow',
    },
  });
}

export function readCookie(request: Request, name: string) {
  return request.headers
    .get('cookie')
    ?.split(';')
    .map((part) => part.trim().split('='))
    .find(([key]) => key === name)?.[1];
}
const cookie = (name: string, value: string, seconds: number) =>
  `${name}=${value}; Path=/; Max-Age=${seconds}; Secure; HttpOnly; SameSite=Lax`;

/** The signed-in owner, or null for everyone else and whenever it cannot be known. */
export async function currentOwner(request: Request, env: AccountBindings) {
  try {
    const person =
      env.ACCOUNTS &&
      (await findSession(env.ACCOUNTS, readCookie(request, SESSION_COOKIE)));
    return person?.role === 'owner' ? person : null;
  } catch {
    console.error('Sign-in could not be checked.');
    return null;
  }
}

function back(notice?: string, cookies: string[] = []) {
  const headers = new Headers({
    Location: '/account' + (notice ? `?notice=${notice}` : ''),
    'Cache-Control': 'no-store',
  });
  for (const value of cookies) headers.append('Set-Cookie', value);
  return new Response(null, { status: 303, headers });
}

async function sendCode(
  apiKey: string,
  issued: NonNullable<Awaited<ReturnType<typeof issueCode>>>,
) {
  const { code, person } = issued;
  const lines = [
    `Hi ${person.name},`,
    `Your sign-in code is ${code}. It works for ${CODE_MINUTES} minutes, in the browser where you asked for it.`,
    'If you didn’t ask for this, you can ignore it. Never share the code with anyone.',
  ];
  const accepted = await acceptMail(() =>
    sendMail(apiKey, `sign-in/${crypto.randomUUID()}`, {
      to: [person.email],
      subject: 'Your Cleaning by Cassi sign-in code',
      text: lines.join('\n\n'),
      html: `<div style="font-family:Arial,sans-serif;line-height:1.6;color:#222;max-width:650px;"><h1 style="color:#6a00f4;">Your sign-in code</h1><p>${escapeHtml(lines[0])}</p><p style="font-size:32px;font-weight:bold;letter-spacing:4px;">${code}</p><p>It works for ${CODE_MINUTES} minutes, in the browser where you asked for it.</p><p>${escapeHtml(lines[2])}</p></div>`,
    }),
  );
  if (accepted.outcome !== 'accepted')
    console.error('Sign-in code email was not accepted.', {
      outcome: accepted.outcome,
    });
}

/**
 * Every account form posts here and is answered with a redirect to /account.
 * The answer to an email address never shows whether it has an account.
 */
export async function handleAccountAction(
  action: string | undefined,
  request: Request,
  env: AccountBindings,
  later: (work: Promise<unknown>) => void,
): Promise<Response> {
  const origin = new URL(request.url).origin;
  if (request.headers.get('origin') !== origin)
    return new Response('Invalid request origin.', {
      status: 403,
      headers: { 'Cache-Control': 'no-store' },
    });
  const parsed = await parseFormRequest(request, {
    maxBytes: 8_000,
    trapField: 'faxNumber',
    repeatableFields: new Set(),
    multilineFields: new Set(),
  });
  if (!parsed.ok) return back('invalid');
  const value = (name: string) => String(parsed.data.get(name) ?? '').trim();
  const db = env.ACCOUNTS;
  if (!db) return back('unavailable');
  const ip = request.headers.get('CF-Connecting-IP') ?? 'unknown';
  const session = readCookie(request, SESSION_COOKIE);
  const browser = readCookie(request, CODE_COOKIE);
  const device = describeDevice(request.headers.get('user-agent'));
  const signIn = async (personId: number) => {
    await endSession(db, session);
    const token = await startSession(db, personId, device);
    return back(undefined, [
      cookie(SESSION_COOKIE, token, SESSION_DAYS * 86_400),
      cookie(CODE_COOKIE, '', 0),
      cookie(PASSKEY_COOKIE, '', 0),
    ]);
  };

  try {
    if (
      ['start', 'code', 'passkey-options', 'push-test'].includes(action ?? '')
    ) {
      const allowed = await env.QUOTE_RATE_LIMITER?.limit({
        key: `account:${ip}`,
      });
      if (!allowed) return back('unavailable');
      if (allowed.success !== true) return back('busy');
    }
    switch (action) {
      case 'start': {
        const email = value('email').toLowerCase();
        if (!isValidEmail(email)) return back('email');
        const secret = env.TURNSTILE_SECRET?.trim();
        const apiKey = env.RESEND_API_KEY?.trim();
        const hostnames = new Set(
          (env.TURNSTILE_HOSTNAMES ?? '')
            .split(',')
            .map((name) => name.trim().toLowerCase())
            .filter(Boolean),
        );
        if (!secret || !apiKey || !hostnames.size) return back('unavailable');
        if (
          (await verifyChallenge(
            secret,
            value('cf-turnstile-response'),
            hostnames,
            TURNSTILE_ACTION,
            ip,
          )) !== 'passed'
        )
          return back('check');
        const token = randomToken();
        const issued = await issueCode(db, email, token);
        // Sent after the answer, so timing does not reveal an account either.
        if (issued) later(sendCode(apiKey, issued));
        return back(undefined, [cookie(CODE_COOKIE, token, CODE_MINUTES * 60)]);
      }
      case 'code': {
        const code = value('code').replace(/[\s-]/g, '');
        if (!isToken(browser)) return back('expired');
        const personId = /^\d{8}$/.test(code)
          ? await redeemCode(db, browser, code)
          : null;
        if (!personId) return back('code');
        return await signIn(personId);
      }
      case 'passkey-options': {
        const adding = value('purpose') === 'add';
        const person = adding ? await findSession(db, session) : null;
        if (adding && !person) return back('expired');
        const token = randomToken();
        const options = await passkeyOptions(db, request.url, token, person);
        if (!options) return back('invalid');
        return Response.json(options, {
          headers: {
            'Cache-Control': 'no-store',
            'Set-Cookie': cookie(PASSKEY_COOKIE, token, PASSKEY_MINUTES * 60),
          },
        });
      }
      case 'passkey': {
        const personId = await redeemPasskey(
          db,
          request.url,
          readCookie(request, PASSKEY_COOKIE),
          value('response'),
        );
        return personId ? await signIn(personId) : back('passkey');
      }
      case 'passkey-add': {
        const person = await findSession(db, session);
        if (!person) return back('expired');
        const added = await addPasskey(
          db,
          request.url,
          readCookie(request, PASSKEY_COOKIE),
          person,
          value('response'),
          device,
        );
        return back(added ? 'passkey-added' : 'passkey-not-added', [
          cookie(PASSKEY_COOKIE, '', 0),
        ]);
      }
      case 'passkey-remove': {
        const person = await findSession(db, session);
        if (!person) return back('expired');
        if (!/^\d{1,9}$/.test(value('passkey'))) return back('invalid');
        await removePasskey(db, person.id, Number(value('passkey')));
        return back('passkey-removed');
      }
      case 'push-save':
      case 'push-remove':
      case 'push-test':
      case 'push-forget': {
        const person = await findSession(db, session);
        if (person?.role !== 'owner' || !session) return back('expired');
        if (action === 'push-forget') {
          if (!/^\d{1,9}$/.test(value('id'))) return back('invalid');
          await removePushDevice(db, person.id, { id: Number(value('id')) });
          return back('push-off');
        }
        const endpoint = value('endpoint');
        let answer: Record<string, unknown> = { ok: true };
        if (action === 'push-save') {
          const json = value('subscription');
          if (!(await savePushDevice(db, person, session, json, device)))
            return back('invalid');
        } else if (action === 'push-remove')
          await removePushDevice(db, person.id, { endpoint });
        else answer = { sent: await testPushDevice(env, person.id, endpoint) };
        return Response.json(answer, {
          headers: { 'Cache-Control': 'no-store' },
        });
      }
      case 'restart':
        return back(undefined, [cookie(CODE_COOKIE, '', 0)]);
      case 'sign-out':
        await endSession(db, session);
        return back('signed-out', [cookie(SESSION_COOKIE, '', 0)]);
      case 'devices': {
        const person = await findSession(db, session);
        if (!person || !session) return back('expired');
        const other = value('device');
        if (other !== 'all' && !/^[0-9a-f]{24}$/.test(other))
          return back('invalid');
        await endOtherSessions(
          db,
          person.id,
          session,
          other === 'all' ? null : other,
        );
        return back('device-out');
      }
      default:
        return new Response('Not found.', {
          status: 404,
          headers: { 'Cache-Control': 'no-store' },
        });
    }
  } catch {
    console.error('Account request failed.', { action });
    return back('unavailable');
  }
}
