import { dev } from '$app/env';
import { getRequestEvent } from '$app/server';
import { BETTER_AUTH_SECRET, ORIGIN } from '$app/env/private';
import { waitUntil } from 'cloudflare:workers';
import { drizzleAdapter } from '@better-auth/drizzle-adapter/relations-v2';
import { APIError } from 'better-auth/api';
import { getSessionCookie } from 'better-auth/cookies';
import { betterAuth } from 'better-auth/minimal';
import { emailOTP } from 'better-auth/plugins/email-otp';
import { sveltekitCookies } from 'better-auth/svelte-kit';
import { eq } from 'drizzle-orm';
import { clientKey } from '#lib/server/client-address.js';
import { db, type Db } from '#lib/server/db/index.js';
import { account, session, user, verification } from '#lib/server/db/schema.js';
import { sendEmail } from '#lib/server/email/send.js';
import { errorCode } from '#lib/server/error-code.js';
import { signInCodeEmail } from '#lib/server/email/sign-in-code.js';
import { consumeRateLimit, contactKey } from '#lib/server/rate-limit.js';

/** Who is signed in, as `locals.user` and the root layout carry it. */
export interface SessionUser {
  id: string;
  email: string;
  name: string;
  /** Owners have no role: what they reach is their `restaurant_member` rows. */
  role: 'admin' | null;
}

export const CODE_EXPIRY_SECONDS = 600;

/**
 * The only Better Auth endpoints served over HTTP, under /api/auth: the browser signs out
 * through the client. Codes are requested and checked only through `requestSignInCode` and
 * `verifySignInCode`, behind our rate limits; every other endpoint (password, email change,
 * verification links, account deletion) answers 404, including ones a later version adds.
 */
const HTTP_PATHS = new Set(['/api/auth/get-session', '/api/auth/sign-out']);

/**
 * Why a deployment must not serve sessions as configured, or null. Without a secret Better Auth
 * signs with a public default unless NODE_ENV says production, which nothing sets on Workers.
 */
export function authConfigProblem(secret: string, origin: string): string | null {
  if (secret.length < 32) {
    return 'BETTER_AUTH_SECRET is unset or shorter than 32 characters. Set it to a random secret (openssl rand -hex 32).';
  }
  if (!origin)
    return 'ORIGIN is unset. Set it to the public origin, e.g. https://regulars.example.com.';
  return null;
}

// `npm run auth:schema` mirrors the table-shaping options here (the role field, the plugin).
function createAuth(database: Db) {
  const problem = dev ? null : authConfigProblem(BETTER_AUTH_SECRET, ORIGIN);
  if (problem) throw new Error(`auth: refusing to start sessions. ${problem}`);
  return betterAuth({
    // In dev, whichever local host the server answers on; the fallback serves server calls.
    baseURL: ORIGIN || {
      allowedHosts: ['localhost:*', '*.localhost:*', '127.0.0.1:*'],
      protocol: 'http',
      fallback: 'http://localhost:5173',
    },
    secret: BETTER_AUTH_SECRET || undefined,
    database: drizzleAdapter(database, {
      provider: 'pg',
      schema: { user, session, account, verification },
    }),
    user: { additionalFields: { role: { type: 'string', required: false, input: false } } },
    advanced: {
      useSecureCookies: !dev,
      // The code email goes out after the answer, so a known address answers as fast as
      // an unknown one. The send touches no database, so the closed connection is fine.
      backgroundTasks: { handler: waitUntil },
    },
    plugins: [
      emailOTP({
        // Only provisioned accounts sign in; an unknown address is sent nothing.
        disableSignUp: true,
        storeOTP: 'hashed',
        expiresIn: CODE_EXPIRY_SECONDS,
        async sendVerificationOTP({ email, otp }) {
          const outcome = await sendEmail(signInCodeEmail(email, otp, CODE_EXPIRY_SECONDS / 60));
          if (outcome.status === 'failed' || outcome.status === 'throttled') {
            console.error(`auth: a sign-in code email was not sent (${outcome.status})`);
          }
        },
      }),
      sveltekitCookies(getRequestEvent), // must be the last plugin
    ],
  });
}

type Auth = ReturnType<typeof createAuth>;

// One instance per database: per request in production, one for the dev or test PGlite.
const instances = new WeakMap<Db, Auth>();

export function auth(): Auth {
  const database = db();
  let instance = instances.get(database);
  if (!instance) {
    instance = createAuth(database);
    instances.set(database, instance);
  }
  return instance;
}

/** Serves /api/auth/*: the paths in `HTTP_PATHS`, and 404 for the rest. */
export async function authHandler(request: Request): Promise<Response> {
  if (!HTTP_PATHS.has(new URL(request.url).pathname)) {
    return new Response('Not Found', { status: 404 });
  }
  return auth().handler(request);
}

/** The signed-in user, or null. Touches the database only when a session cookie is present. */
export async function sessionUser(headers: Headers): Promise<SessionUser | null> {
  if (!getSessionCookie(headers)) return null;
  const found = await auth().api.getSession({ headers });
  return found ? toSessionUser(found.user) : null;
}

/**
 * Emails a sign-in code if `email` belongs to an account. An unknown address, a sent code and
 * a failed send all answer 'sent', in the same time, or the form would reveal which addresses
 * are accounts.
 */
export async function requestSignInCode(email: string, ip: string): Promise<'sent' | 'limited'> {
  const address = email.trim().toLowerCase();
  const client = clientKey(ip);
  const inbox = await contactKey(address);
  // Narrowest first: a client over its own cap must not spend the ones others share. An
  // address is counted per client, under a looser ceiling, so one client cannot lock it.
  const allowed =
    (await consumeRateLimit(`signin:ip:${client}`, 10, 3600)) &&
    (await consumeRateLimit(`signin:email:${inbox}:ip:${client}`, 5, 3600)) &&
    (await consumeRateLimit(`signin:email:${inbox}`, 20, 3600)) &&
    // Only a code that will be sent spends the shared day; an unknown address checks it with
    // the same one statement and no charge, so strangers cannot lock every account out.
    (await consumeRateLimit('signin:global', 500, 86_400, await isAccount(address)));
  if (!allowed) return 'limited';
  try {
    await auth().api.sendVerificationOTP({ body: { email: address, type: 'sign-in' } });
  } catch (e) {
    console.error(`auth: requesting a sign-in code failed: ${errorCode(e)}`);
  }
  return 'sent';
}

async function isAccount(address: string): Promise<boolean> {
  const [found] = await db()
    .select({ id: user.id })
    .from(user)
    .where(eq(user.email, address))
    .limit(1);
  return Boolean(found);
}

/**
 * Signs in with an emailed code, setting the session cookie on the current request. Null for a
 * wrong, expired or used-up code: one answer for all, so the form reveals nothing. 'limited'
 * once this client has entered too many wrong ones, whether or not the address has an account.
 */
export async function verifySignInCode(
  email: string,
  code: string,
  ip: string,
): Promise<SessionUser | 'limited' | null> {
  const address = email.trim().toLowerCase();
  const client = clientKey(ip);
  // Three wrong guesses use a code up, so each client gets few. Never counted on the address
  // alone: that would let a stranger lock it.
  const caps = [
    { key: `signin:wrong:ip:${client}`, limit: 20 },
    { key: `signin:wrong:email:${await contactKey(address)}:ip:${client}`, limit: 5 },
  ];
  for (const { key, limit } of caps) {
    if (!(await consumeRateLimit(key, limit, 3600, false))) return 'limited';
  }
  try {
    const { user } = await auth().api.signInEmailOTP({
      body: { email: address, otp: code.trim() },
    });
    return toSessionUser(user);
  } catch (e) {
    if (!(e instanceof APIError)) throw e;
    // Expired and used-up codes count too: only an account has those, so sparing them would tell.
    for (const { key, limit } of caps) await consumeRateLimit(key, limit, 3600);
    return null;
  }
}

function toSessionUser(found: { id: string; email: string; name: string; role?: unknown }) {
  return {
    id: found.id,
    email: found.email,
    name: found.name,
    role: found.role === 'admin' ? 'admin' : null,
  } satisfies SessionUser;
}
