import { Effect } from 'effect';
import { env } from '#/shared/env.ts';
import { type StudioConnection, sendImageRequest } from './studio-request.ts';
import { makeUsageLedger } from './usage-ledger.ts';

/**
 * A connection to one OpenAI image model. Every request lands in the usage
 * ledger under `operation`, with the usage the answer reports.
 */
export const openaiConnection = (model: string, operation: string) =>
  Effect.gen(function* () {
    const ledger = yield* makeUsageLedger;
    const connection: StudioConnection = {
      apiKey: env.OPENAI_API_KEY,
      model,
      request: (url, init) =>
        ledger
          .measure(
            { provider: 'openai', model, operation },
            async () => {
              const response = await sendImageRequest(url, init);
              if (!response.ok) {
                return { response, usage: null };
              }
              const body = (await response.clone().json()) as {
                usage?: unknown;
              };
              return { response, usage: body.usage };
            },
            (result) => ({
              usage: result.usage ?? null,
              success: result.response.ok,
            }),
          )
          .then((result) => result.response),
    };
    return connection;
  });
