// biome-ignore-all lint/suspicious/noMisplacedAssertion: This standalone integration executable uses assertions without a test runner.
import assert from 'node:assert/strict';
import { createPool } from '@rota/db/connections';
import { migrateDatabase } from '@rota/db/migrate';
import { symmetricDecrypt } from 'better-auth/crypto';
import { Effect } from 'effect';

// This fixture never touches a normal development or production database.
const databaseUrl = new URL(Bun.env.DATABASE_URL ?? '');
if (
  databaseUrl.pathname !== '/rota_oauth' ||
  !['localhost', '127.0.0.1'].includes(databaseUrl.hostname)
) {
  throw new Error('Use an empty local rota_oauth database for test:oauth.');
}
const origin = Bun.env.BETTER_AUTH_URL ?? '';
const allowedId = Bun.env.GITHUB_ALLOWED_ACCOUNT_ID ?? '';
const ok = 200;
const redirect = 302;
const pool = createPool(databaseUrl.toString());
const originalFetch = globalThis.fetch;
const existingUser = crypto.randomUUID();
const existingEmail = `${existingUser}@example.test`;
const token = 'fixture-github-access-token';
let profileId = allowedId;
let providerRequests = 0;
let appPool: typeof pool | undefined;
try {
  if (
    (
      await pool.query(
        "select count(*)::int as count from information_schema.tables where table_schema='public'",
      )
    ).rows[0].count !== 0
  ) {
    throw new Error('The isolated rota_oauth database must be empty.');
  }
  await Effect.runPromise(migrateDatabase(pool));
  await pool.query('insert into "user" (id,name,email) values ($1,$2,$3)', [
    existingUser,
    'Owner fixture',
    existingEmail,
  ]);
  await pool.query(
    'insert into account (id,account_id,provider_id,user_id,access_token) values ($1,$2,$3,$4,$5)',
    [existingUser, allowedId, 'github', existingUser, 'stored-token'],
  );

  // Only transport is mocked: Better Auth handles state, callbacks, the allowlist,
  // encryption, database writes and sessions using the production configuration.
  const providerResponse = (input: Parameters<typeof fetch>[0]): Response => {
    const url = String(input instanceof Request ? input.url : input);
    const email =
      profileId === allowedId ? existingEmail : 'denied@example.test';
    providerRequests += 1;
    if (url === 'https://github.com/login/oauth/access_token') {
      return Response.json({
        // biome-ignore lint/style/useNamingConvention: GitHub OAuth wire field.
        access_token: token,
        // biome-ignore lint/style/useNamingConvention: GitHub OAuth wire field.
        token_type: 'bearer',
        scope: 'read:user,user:email',
      });
    }
    if (url === 'https://api.github.com/user') {
      return Response.json({
        id: Number(profileId),
        login: 'fixture-owner',
        name: 'Owner fixture',
        email,
        // biome-ignore lint/style/useNamingConvention: GitHub OAuth wire field.
        avatar_url: null,
      });
    }
    if (url === 'https://api.github.com/user/emails') {
      return Response.json([{ email, primary: true, verified: true }]);
    }
    throw new Error('Unexpected network request in isolated OAuth fixture.');
  };
  globalThis.fetch = Object.assign(
    (input: Parameters<typeof fetch>[0]) =>
      Promise.resolve(providerResponse(input)),
    { preconnect: originalFetch.preconnect },
  );
  const { auth, handleAuth } = await import('../src/shared/auth/auth.ts');
  appPool = (await import('../src/shared/db/database.ts')).pool;
  const cookie = (response: Response) =>
    response.headers
      .getSetCookie()
      .map((value) => value.split(';')[0])
      .join('; ');
  const start = async () => {
    const response = await handleAuth(
      new Request(`${origin}/api/auth/sign-in/social`, {
        method: 'POST',
        headers: { origin, 'content-type': 'application/json' },
        body: JSON.stringify({
          provider: 'github',
          callbackURL: '/',
          errorCallbackURL: '/login',
        }),
      }),
    );
    assert.equal(response.status, ok);
    const destination = new URL((await response.json()).url);
    assert.equal(destination.origin, 'https://github.com');
    return {
      state: destination.searchParams.get('state'),
      cookie: cookie(response),
    };
  };
  const callback = async (state: Awaited<ReturnType<typeof start>>) =>
    handleAuth(
      new Request(
        `${origin}/api/auth/callback/github?code=fixture-code&state=${encodeURIComponent(String(state.state))}`,
        { headers: { cookie: state.cookie } },
      ),
    );
  const login = async () => {
    const response = await callback(await start());
    assert.equal(response.status, redirect);
    assert.equal(
      new URL(String(response.headers.get('location')), origin).href,
      `${origin}/`,
    );
    const session = await handleAuth(
      new Request(`${origin}/api/auth/get-session`, {
        headers: { cookie: cookie(response) },
      }),
    );
    assert.equal(session.status, ok);
    return (await session.json()).user.id as string;
  };
  const assertEncryptedToken = async (userId: string) => {
    const { rows } = await pool.query(
      'select access_token from account where user_id=$1',
      [userId],
    );
    const stored = rows[0]?.access_token;
    assert.ok(typeof stored === 'string' && stored.length > 0);
    assert.notEqual(stored, token);
    assert.equal(
      await symmetricDecrypt({
        key: (await auth.$context).secretConfig,
        data: stored,
      }),
      token,
    );
  };
  assert.equal(await login(), existingUser);
  await assertEncryptedToken(existingUser);
  assert.equal(
    (await pool.query('select count(*)::int as count from account')).rows[0]
      .count,
    1,
  );
  profileId = '999999999';
  const denied = await callback(await start());
  assert.equal(
    new URL(String(denied.headers.get('location')), origin).searchParams.get(
      'error',
    ),
    'account_not_allowed',
  );
  assert.equal(
    (await pool.query('select count(*)::int as count from account')).rows[0]
      .count,
    1,
  );
  assert.equal(
    (await pool.query('select count(*)::int as count from "user"')).rows[0]
      .count,
    1,
  );
  await pool.query('delete from "user" where id=$1', [existingUser]);
  profileId = allowedId;
  const newUser = await login();
  await assertEncryptedToken(newUser);
  const requestsBeforeInvalidState = providerRequests;
  const invalid = await callback({ state: 'invalid-state', cookie: '' });
  assert.equal(invalid.status, redirect);
  assert.equal(providerRequests, requestsBeforeInvalidState);
  assert.equal(
    (await pool.query('select count(*)::int as count from account')).rows[0]
      .count,
    1,
  );
  await pool.query('delete from "user" where id=$1', [newUser]);
  await Bun.write(
    Bun.stdout,
    'PASS: real OAuth callbacks reuse/create accounts, encrypt tokens, enforce allowlist/state, and create usable sessions.\n',
  );
} finally {
  globalThis.fetch = originalFetch;
  await appPool?.end();
  await pool.end();
}
