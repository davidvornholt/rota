// biome-ignore-all lint/style/useNamingConvention: Bun.serve names routes by HTTP method, and the server's settings are environment variables.
// biome-ignore-all lint/nursery/noComponentHookFactories: Bun.serve's upper-case route methods are request handlers, not React components.
import { rm } from 'node:fs/promises';
import { serveOnFreshDatabase } from '@davidvornholt/browser-testing/fresh-database';
import { createPool } from '@rota/db/connections';
import { migrateDatabase } from '@rota/db/migrate';
import { Effect } from 'effect';
import { appOrigin, appPort, controlOrigin, controlPort } from './addresses.ts';
import {
  answerClaude,
  type ClaudeMode,
  claudeCalls,
  setClaudeMode,
} from './fake-claude.ts';
import {
  answerImageRequest,
  type ImageAnswer,
  imagePrompts,
  planImageAnswers,
} from './fake-openai.ts';
import { promoteToAdmin, type Scenario, seedWardrobe } from './seed.ts';

// The production build on a fresh database, beside the suite's control
// server, which seeds a wardrobe for each test and answers in Claude's and
// OpenAI's place.
// Every value below is public and works only on this machine.

const mediaDirectory = '.media-browser';

const startControlServer = (databaseUrl: string) => {
  const sql = new Bun.SQL(databaseUrl, { max: 4 });
  Bun.serve({
    hostname: '127.0.0.1',
    port: controlPort,
    // A Claude request the fake never answers must stay open.
    idleTimeout: 0,
    routes: {
      '/wardrobes': {
        POST: async (request) => {
          const { scenario, ...options } = (await request.json()) as {
            readonly scenario: Scenario;
            readonly name?: string;
            readonly journey?: string;
          };
          return Response.json(
            await seedWardrobe(sql, mediaDirectory, scenario, options),
          );
        },
      },
      '/admins/:memberId': {
        POST: async (request) => {
          await promoteToAdmin(sql, request.params.memberId);
          return Response.json({});
        },
      },
      '/images/:token': {
        GET: (request) =>
          Response.json({ prompts: imagePrompts(request.params.token) }),
        POST: async (request) => {
          const { answers } = (await request.json()) as {
            readonly answers: ReadonlyArray<ImageAnswer>;
          };
          planImageAnswers(request.params.token, answers);
          return Response.json({});
        },
      },
      '/claude/:memberId': {
        GET: (request) =>
          Response.json({ calls: claudeCalls(request.params.memberId) }),
        POST: async (request) => {
          const { mode } = (await request.json()) as {
            readonly mode: ClaudeMode;
          };
          setClaudeMode(request.params.memberId, mode);
          return Response.json({});
        },
      },
    },
    fetch: (request) => {
      const { pathname } = new URL(request.url);
      if (pathname.endsWith('/v1/messages')) {
        return answerClaude(request);
      }
      if (pathname.endsWith('/v1/images/edits')) {
        return answerImageRequest(request);
      }
      return new Response('Not found.', { status: 404 });
    },
  });
};

await rm(mediaDirectory, { recursive: true, force: true });
await serveOnFreshDatabase({
  databasePrefix: 'rota_browser',
  prepare: async (databaseUrl) => {
    const pool = createPool(databaseUrl);
    await Effect.runPromise(
      migrateDatabase(pool).pipe(
        Effect.ensuring(Effect.promise(() => pool.end())),
      ),
    );
    startControlServer(databaseUrl);
  },
  command: ['bun', 'run', 'start'],
  environment: {
    PORT: String(appPort),
    BETTER_AUTH_URL: appOrigin,
    BETTER_AUTH_SECRET: 'browser-journeys-not-a-secret-0123456789',
    GITHUB_CLIENT_ID: 'browser-journeys-client-id',
    GITHUB_CLIENT_SECRET: 'browser-journeys-client-secret',
    GITHUB_ALLOWED_ACCOUNT_ID: '157214705',
    ANTHROPIC_API_KEY: 'browser-journeys-key',
    ANTHROPIC_BASE_URL: controlOrigin,
    OPENAI_API_KEY: 'browser-journeys-key',
    OPENAI_BASE_URL: `${controlOrigin}/v1`,
    MEDIA_STORE: 'local',
    MEDIA_LOCAL_DIR: mediaDirectory,
  },
});
