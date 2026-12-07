import { describe, expect, it } from 'bun:test';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { brotliDecompressSync } from 'node:zlib';
import { Effect } from 'effect';

import { privateResponseHeaders } from '../src/shared/auth/private-response.ts';
import { encodings } from './precompressed-assets.ts';
import {
  bootSelfCheckFailure,
  createFetchHandler,
  serveRequest,
  shutdown,
} from './serve.ts';

const serverFunctionPath = '/_serverFn/test';
const unauthorized = 401;
const conflict = 409;
const frameworkHeader = 'x-framework-header';
const emptyStatus = 204;
const serverErrorStatus = 500;
const unavailable = 503;
const bootPort = 3000;
// Long enough that a settled handler always wins the race, short enough that
// the never-settling case costs the suite nothing.
const bootTimeoutMs = 50;

const frameworkFailure = (status: number): Response =>
  new Response('serialized failure', {
    status,
    headers: {
      'content-type': 'application/json',
      'x-tss-serialized': 'true',
      [frameworkHeader]: 'preserved',
    },
  });

describe('createFetchHandler', () => {
  it('lets server functions finish after the ordinary socket idle timeout', async () => {
    const ordinaryIdleSeconds = 1;
    const modelDelay = '1500 millis';
    const result = Effect.acquireUseRelease(
      Effect.sync(() =>
        Bun.serve({
          hostname: '127.0.0.1',
          port: 0,
          idleTimeout: ordinaryIdleSeconds,
          fetch: (request, instance) =>
            serveRequest(
              () =>
                Effect.runPromise(
                  Effect.sleep(modelDelay).pipe(
                    Effect.as(new Response('outfit ready')),
                  ),
                ),
              request,
              instance,
            ),
        }),
      ),
      (server) =>
        Effect.tryPromise(() =>
          fetch(new URL(serverFunctionPath, server.url)),
        ).pipe(
          Effect.flatMap((response) => Effect.promise(() => response.text())),
        ),
      (server) => Effect.sync(() => server.stop(true)),
    );
    expect(await Effect.runPromise(result)).toBe('outfit ready');
  });

  it.each([
    ['unauthorized', unauthorized],
    ['safe conflict', conflict],
  ])(
    'preserves the private policy on a %s server-function failure',
    async (_name, status) => {
      const handler = await createFetchHandler(
        new URL('.', import.meta.url).pathname,
        () => frameworkFailure(status),
      );

      const response = await handler(
        new Request(`https://rota.test${serverFunctionPath}`, {
          headers: {
            accept:
              'text/x-component-stream, application/x-ndjson, application/json',
            'sec-fetch-site': 'same-origin',
            'x-tsr-serverFn': 'true',
          },
        }),
      );

      expect(response.status).toBe(status);
      expect(response.headers.get('content-type')).toBe('application/json');
      expect(response.headers.get('x-tss-serialized')).toBe('true');
      expect(response.headers.get(frameworkHeader)).toBe('preserved');
      expect(await response.text()).toBe('serialized failure');
      for (const [name, value] of Object.entries(privateResponseHeaders)) {
        expect(response.headers.get(name)).toBe(value);
      }
    },
  );
});

describe('precompressed assets', () => {
  const script = 'console.log("rota");'.repeat(100);
  const assetPath = '/assets/app.js';

  const withClientDir = async (
    work: (
      handler: (request: Request) => Promise<Response> | Response,
    ) => Promise<void>,
  ) => {
    const clientDir = await mkdtemp(join(tmpdir(), 'rota-client-'));
    try {
      await mkdir(join(clientDir, 'assets'));
      const path = join(clientDir, assetPath);
      await writeFile(path, script);
      const data = Buffer.from(script);
      await Promise.all(
        encodings.map(async ({ suffix, compress }) =>
          writeFile(`${path}${suffix}`, await compress(data)),
        ),
      );
      await work(
        await createFetchHandler(clientDir, () => new Response('page')),
      );
    } finally {
      await rm(clientDir, { recursive: true, force: true });
    }
  };

  const fetchAsset = (
    handler: (request: Request) => Promise<Response> | Response,
    acceptEncoding?: string,
  ) =>
    handler(
      new Request(`https://rota.test${assetPath}`, {
        headers:
          acceptEncoding === undefined
            ? {}
            : { 'accept-encoding': acceptEncoding },
      }),
    );

  it('sends the brotli copy to a browser that accepts it', async () => {
    await withClientDir(async (handler) => {
      const response = await fetchAsset(handler, 'gzip, deflate, br, zstd');

      expect(response.headers.get('content-encoding')).toBe('br');
      expect(response.headers.get('content-type')).toStartWith(
        'text/javascript',
      );
      expect(response.headers.get('vary')).toBe('accept-encoding');
      expect(
        brotliDecompressSync(
          Buffer.from(await response.arrayBuffer()),
        ).toString(),
      ).toBe(script);
    });
  });

  it('falls back to gzip, then to the file itself', async () => {
    await withClientDir(async (handler) => {
      const gzipped = await fetchAsset(handler, 'gzip, br;q=0');
      expect(gzipped.headers.get('content-encoding')).toBe('gzip');

      const plain = await fetchAsset(handler);
      expect(plain.headers.get('content-encoding')).toBeNull();
      expect(await plain.text()).toBe(script);
    });
  });
});

describe('bootSelfCheckFailure', () => {
  const answerHealthWith = (healthStatus: number) => (request: Request) =>
    new URL(request.url).pathname === '/api/healthz'
      ? new Response(null, { status: healthStatus })
      : new Response('login page');

  it('passes when the health route and the page answer 200', async () => {
    const failure = await bootSelfCheckFailure(
      answerHealthWith(200),
      bootPort,
      bootTimeoutMs,
    );

    expect(failure).toBeNull();
  });

  it('lets the process start while the database is down', async () => {
    const failure = await bootSelfCheckFailure(
      answerHealthWith(unavailable),
      bootPort,
      bootTimeoutMs,
    );

    expect(failure).toBeNull();
  });

  it.each([emptyStatus, serverErrorStatus])(
    'reports a health route that answers %d',
    async (status) => {
      const failure = await bootSelfCheckFailure(
        answerHealthWith(status),
        bootPort,
        bootTimeoutMs,
      );

      expect(failure).toBe(
        `/api/healthz answered ${status} instead of 200 or 503`,
      );
    },
  );

  it('reports a page that fails to render', async () => {
    const failure = await bootSelfCheckFailure(
      (request) =>
        new URL(request.url).pathname === '/api/healthz'
          ? new Response(null, { status: unavailable })
          : new Response('render failed', { status: serverErrorStatus }),
      bootPort,
      bootTimeoutMs,
    );

    expect(failure).toBe('/login answered 500 instead of 200');
  });

  it('reports a timeout instead of hanging when the handler never settles', async () => {
    const failure = await bootSelfCheckFailure(
      () => new Promise<Response>(() => undefined),
      bootPort,
      bootTimeoutMs,
    );

    expect(failure).toBe(`/api/healthz timed out after ${bootTimeoutMs}ms`);
  });
});

describe('shutdown', () => {
  const serveUntil = (answer: Promise<void>) =>
    Bun.serve({
      hostname: '127.0.0.1',
      port: 0,
      fetch: async () => {
        await answer;
        return new Response('answered');
      },
    });

  it('closes the database only after the request in flight has answered', async () => {
    const events: Array<string> = [];
    const { promise: answer, resolve } = Promise.withResolvers<void>();
    const server = serveUntil(answer);
    const inFlight = fetch(server.url).then((response) => response.text());
    await Bun.sleep(50);

    const stopped = shutdown(
      server,
      () => {
        events.push('database closed');
        return Promise.resolve();
      },
      5000,
    );
    await Bun.sleep(50);
    events.push('answered');
    resolve();

    expect(await inFlight).toBe('answered');
    await stopped;
    expect(events).toEqual(['answered', 'database closed']);
  });

  it('cuts off a request that outlasts the drain and still closes the database', async () => {
    let closed = false;
    const server = serveUntil(new Promise<void>(() => undefined));
    const inFlight = fetch(server.url).then(
      () => 'answered',
      () => 'cut off',
    );
    await Bun.sleep(50);

    await shutdown(
      server,
      () => {
        closed = true;
        return Promise.resolve();
      },
      100,
    );

    expect(await inFlight).toBe('cut off');
    expect(closed).toBe(true);
  });
});
