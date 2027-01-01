/**
 * Production server: serves the static client assets from dist/client and
 * hands everything else to the TanStack Start SSR handler. The server entry
 * produced by `vite build` (dist/server/server.js) only exports a fetch
 * handler and does not serve static files itself.
 */

import { realpath } from 'node:fs/promises';
import process from 'node:process';
import { Effect } from 'effect';

import { applyPrivateResponseHeaders } from '../src/shared/auth/private-response.ts';
import { acceptedEncodings, encodings } from './precompressed-assets.ts';
import { parsePort } from './server-config.ts';
import { runServerFunction } from './server-request.ts';

type FetchHandler = (request: Request) => Promise<Response> | Response;

type SsrBundle = {
  readonly fetch: FetchHandler;
  readonly closeDatabase: () => Promise<void>;
};

type StartServerEntry = {
  readonly default: SsrBundle;
};

const immutableCache = 'public, max-age=31536000, immutable';
const okStatus = 200;
const unavailableStatus = 503;
const healthPath = '/api/healthz';
const pagePath = '/login';
const selfCheckTimeout = 10_000;
const serverFunctionBase = '/_serverFn/';
const serverFunctionHeader = 'x-tsr-serverFn';
const tickPath = '/api/internal/tick';
const tickTokenHeader = 'x-rota-tick-token';
const tickInterval = 60_000;
// Podman kills a container ten seconds after asking it to stop.
const drainTimeout = 5000;
// Once the RPC has answered, restore an idle limit for response streaming.
const serverFunctionIdleSeconds = 240;

export const serveRequest = (
  handler: FetchHandler,
  request: Request,
  server: Pick<Bun.Server<undefined>, 'timeout'>,
) => {
  if (new URL(request.url).pathname.startsWith(serverFunctionBase)) {
    // The application enforces a seven-minute request deadline; Bun caps idle timers at 255 seconds.
    server.timeout(request, 0);
    return Effect.runPromise(
      runServerFunction(handler, request).pipe(
        Effect.ensuring(
          Effect.sync(() => server.timeout(request, serverFunctionIdleSeconds)),
        ),
      ),
    );
  }
  return handler(request);
};

const openClientFile = (pathname: string, clientDirUrl: URL) => {
  try {
    // Decode first so encoded separators and dot segments are resolved by the
    // URL parser instead of reaching Bun.file, which rejects them with a
    // TypeError that would otherwise surface as a 500.
    return Bun.file(new URL(`.${decodeURIComponent(pathname)}`, clientDirUrl));
  } catch {
    // Invalid percent escapes never name a built asset.
    return null;
  }
};

const resolveRealPath = async (path: string): Promise<string | null> => {
  try {
    return await realpath(path);
  } catch {
    // Missing files, broken links, and symlink loops are all "not ours to
    // serve"; the request falls through to SSR.
    return null;
  }
};

export const createFetchHandler = async (
  clientDir: string,
  ssrFetch: FetchHandler,
): Promise<FetchHandler> => {
  const clientDirUrl = Bun.pathToFileURL(
    clientDir.endsWith('/') ? clientDir : `${clientDir}/`,
  );
  // Resolved once at startup so a deployment that reaches dist/client through
  // a symlinked release directory still compares like for like below.
  const clientRoot = `${await realpath(Bun.fileURLToPath(clientDirUrl))}/`;

  // A hashed asset is sent as the smallest copy the build wrote that the
  // browser accepts.
  const serveAsset = async (
    file: Bun.BunFile,
    path: string,
    acceptEncoding: string | null,
  ): Promise<Response> => {
    const headers = {
      'cache-control': immutableCache,
      'content-type': file.type,
      vary: 'accept-encoding',
    };
    const accepted = acceptedEncodings(acceptEncoding);
    const candidates = await Promise.all(
      encodings
        .filter(({ name }) => accepted.has(name))
        .map(async ({ name, suffix }) => {
          const encoded = Bun.file(`${path}${suffix}`);
          return (await encoded.exists()) ? { name, encoded } : null;
        }),
    );
    const chosen = candidates.find((candidate) => candidate !== null);
    return chosen === undefined
      ? new Response(file, { headers })
      : new Response(chosen.encoded, {
          headers: { ...headers, 'content-encoding': chosen.name },
        });
  };

  const serveStatic = async (
    pathname: string,
    acceptEncoding: string | null,
  ): Promise<Response | null> => {
    const candidate = openClientFile(pathname, clientDirUrl)?.name;
    const resolved =
      candidate === undefined ? null : await resolveRealPath(candidate);
    // Containment: both a decoded path and a symlink stored inside the client
    // directory can point above it, and only what really resolves inside it is
    // ours to serve.
    if (resolved?.startsWith(clientRoot) !== true) {
      return null;
    }
    const file = Bun.file(resolved);
    if (!(await file.exists())) {
      return null;
    }
    return pathname.startsWith('/assets/')
      ? serveAsset(file, resolved, acceptEncoding)
      : new Response(file);
  };

  const addPrivateHeadersToServerFunctionFailure = (
    request: Request,
    response: Response,
  ): Response => {
    const { pathname } = new URL(request.url);
    if (
      response.ok ||
      !pathname.startsWith(serverFunctionBase) ||
      request.headers.get(serverFunctionHeader) !== 'true'
    ) {
      return response;
    }

    const headers = new Headers(response.headers);
    // TanStack serializes thrown server-function Errors into a new Response
    // after event headers have been published, so restore the private policy
    // at the final application boundary without changing that response.
    applyPrivateResponseHeaders(headers);
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  };

  return async (request) => {
    const { pathname } = new URL(request.url);
    const staticResponse = await serveStatic(
      pathname,
      request.headers.get('accept-encoding'),
    );
    if (staticResponse !== null) {
      return staticResponse;
    }
    return addPrivateHeadersToServerFunctionFailure(
      request,
      await ssrFetch(request),
    );
  };
};

const describeError = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

const abortBoot = async (reason: string): Promise<never> => {
  await Bun.write(Bun.stderr, `Rota cannot start: ${reason}\n`);
  return process.exit(1);
};

const parseBootPort = async (value: string | undefined): Promise<number> => {
  try {
    return parsePort(value);
  } catch (error) {
    return await abortBoot(describeError(error));
  }
};

const loadSsrBundle = async (entryUrl: URL): Promise<SsrBundle> => {
  try {
    const { default: bundle } = (await import(
      entryUrl.href
    )) as StartServerEntry;
    return bundle;
  } catch (error) {
    return abortBoot(
      `loading the SSR bundle ${entryUrl.pathname} failed: ${describeError(error)}. Either it has not been built (\`bun run build\`) or an environment value it validates as it loads is missing or malformed (see apps/web/README.md).`,
    );
  }
};

type Check = {
  readonly path: string;
  readonly acceptedStatuses: ReadonlyArray<number>;
};

const healthCheck: Check = {
  path: healthPath,
  acceptedStatuses: [okStatus, unavailableStatus],
};
const pageCheck: Check = { path: pagePath, acceptedStatuses: [okStatus] };

const timedOut = Symbol('boot self-check timeout');

/**
 * One in-process request through the composed handler, before the port is
 * bound. A handler that never settles loses the race with the timeout, so a
 * stuck boot reports itself instead of hanging in a state no supervisor can
 * tell apart from slow startup.
 */
const requestFailure = async (
  handler: FetchHandler,
  port: number,
  { path, acceptedStatuses }: Check,
  timeoutMs: number,
): Promise<string | null> => {
  try {
    const answer = await Promise.race([
      handler(new Request(`http://127.0.0.1:${port}${path}`)),
      // Annotated: a unique symbol widens out of a callback, losing the check.
      Bun.sleep(timeoutMs).then((): typeof timedOut => timedOut),
    ]);
    if (answer === timedOut) {
      return `${path} timed out after ${timeoutMs}ms`;
    }
    return acceptedStatuses.includes(answer.status)
      ? null
      : `${path} answered ${answer.status} instead of ${acceptedStatuses.join(' or ')}`;
  } catch (error) {
    return `${path} threw: ${describeError(error)}`;
  }
};

/**
 * What the process proves before it listens: the health route answers, and a
 * real page renders. The health route runs first as the cheaper check. It
 * answers 503 while the database is unreachable, and that counts as an answer:
 * a process that exited because the database was down would restart in a loop
 * until the database came back, while the host's health probes already report
 * the outage. The sign-in page then covers what the route never reaches —
 * router, React render, document shell — and needs no database either: its
 * session lookup fails closed and renders signed out. Anything else means the
 * process cannot serve requests, and one that stays up in that state answers
 * health checks with a lie.
 */
export const bootSelfCheckFailure = async (
  handler: FetchHandler,
  port: number,
  timeoutMs: number,
): Promise<string | null> =>
  (await requestFailure(handler, port, healthCheck, timeoutMs)) ??
  (await requestFailure(handler, port, pageCheck, timeoutMs));

/**
 * The scheduler: once a minute the process asks itself, in-process and without
 * touching the network, whether the day needs a proposal. The token is minted
 * here and handed to the bundle through the environment before it loads, so
 * only this process can open that route.
 */
export const startScheduler = (
  handler: FetchHandler,
  port: number,
  token: string,
  intervalMs: number,
): ReturnType<typeof setInterval> =>
  setInterval(() => {
    Promise.resolve(
      handler(
        new Request(`http://127.0.0.1:${port}${tickPath}`, {
          method: 'POST',
          headers: { [tickTokenHeader]: token },
        }),
      ),
    )
      .then(async (response) => {
        if (!response.ok) {
          await Bun.write(
            Bun.stderr,
            `The scheduled tick answered ${response.status}.\n`,
          );
        }
      })
      .catch(async (error: unknown) => {
        await Bun.write(
          Bun.stderr,
          `The scheduled tick failed: ${describeError(error)}\n`,
        );
      });
  }, intervalMs);

/**
 * Shutdown: stop accepting connections, give the requests in flight a few
 * seconds to answer, then close the database pools. A request still running
 * after that is cut off, as it would be when the process is killed.
 */
export const shutdown = async (
  server: Pick<Bun.Server<undefined>, 'stop'>,
  closeDatabase: () => Promise<void>,
  drainMs: number,
): Promise<void> => {
  const drained = await Promise.race([
    server.stop().then(() => true),
    Bun.sleep(drainMs).then(() => false),
  ]);
  if (!drained) {
    await server.stop(true);
  }
  await closeDatabase();
};

// Only the script entry point boots a server; tests import the exports above.
if (import.meta.main) {
  // Cheapest precondition first: an unusable PORT must not cost an SSR bundle
  // load before it is reported.
  const port = await parseBootPort(Bun.env.PORT);
  const tickToken = crypto.randomUUID();
  process.env.ROTA_TICK_TOKEN = tickToken;
  const clientDir = Bun.fileURLToPath(
    new URL('../dist/client/', import.meta.url),
  );
  const ssr = await loadSsrBundle(
    new URL('../dist/server/server.js', import.meta.url),
  );
  const handler = await createFetchHandler(clientDir, ssr.fetch).catch(
    (error: unknown) =>
      abortBoot(
        `the client asset directory ${clientDir} is unreadable. Run \`bun run build\` first. ${describeError(error)}`,
      ),
  );

  const failure = await bootSelfCheckFailure(handler, port, selfCheckTimeout);
  if (failure !== null) {
    await abortBoot(
      `the boot self-check request to ${failure}. Check the environment values documented in apps/web/README.md.`,
    );
  }

  const server = Bun.serve({
    port,
    hostname: '0.0.0.0',
    // Bun's development mode answers an unhandled error with a debug page
    // carrying this script's source and absolute paths.
    development: false,
    fetch: (request, instance) => serveRequest(handler, request, instance),
  });

  const scheduler = startScheduler(handler, port, tickToken, tickInterval);

  const stop = async () => {
    clearInterval(scheduler);
    try {
      await shutdown(server, ssr.closeDatabase, drainTimeout);
    } catch (error) {
      await Bun.write(
        Bun.stderr,
        `Rota did not shut down cleanly: ${describeError(error)}\n`,
      );
      process.exit(1);
    }
    process.exit(0);
  };
  process.once('SIGTERM', () => void stop());
  process.once('SIGINT', () => void stop());

  await Bun.write(Bun.stdout, `Rota is running at ${server.url}\n`);
}
