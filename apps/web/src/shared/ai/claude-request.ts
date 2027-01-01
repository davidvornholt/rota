import {
  Anthropic,
  APIConnectionError,
  APIError,
  AuthenticationError,
  type ClientOptions,
  InternalServerError,
  PermissionDeniedError,
  RateLimitError,
} from '@anthropic-ai/sdk';
import { Duration, Effect, Exit, Schedule, Schema } from 'effect';
import { prepareClaudeParts } from './claude-images.ts';
import { ClaudeError } from './errors/ai-errors.ts';

/** Every Claude request in Rota asks Claude Opus 5.6. */
export const claudeModel = 'claude-opus-5-6';

export type ImagePart = {
  readonly mimeType: string;
  readonly data: Uint8Array;
};

/** A prompt is text and images interleaved, in the order the model should read them. */
export type PromptPart =
  { readonly text: string } | { readonly image: ImagePart };

export type GenerateJsonInput<A, I> = {
  readonly purpose: 'outfit' | 'garment';
  readonly system: string;
  readonly parts: ReadonlyArray<PromptPart>;
  readonly schema: Schema.Codec<A, I>;
  /**
   * The JSON Schema the Claude API constrains the answer to. It must keep to
   * the structured-output subset, or the API rejects the request with a 400.
   */
  readonly jsonSchema: Record<string, unknown>;
};

export type MessageRequest =
  Anthropic.Beta.Messages.MessageCreateParamsNonStreaming;
export type MessageAnswer = Anthropic.Beta.BetaMessage;
export type CreateMessage = (
  request: MessageRequest,
  signal: AbortSignal,
) => Promise<MessageAnswer>;

const outfitRequestSeconds = 300;
const garmentRequestSeconds = 150;
const sdkTimeoutMarginSeconds = 30;
const millisecondsPerSecond = 1000;
/** The deadlines above abort the call first; the SDK's own timeout only backs them up. */
const sdkTimeoutMilliseconds =
  (outfitRequestSeconds + sdkTimeoutMarginSeconds) * millisecondsPerSecond;
const outputTokens = 16_384;

/**
 * Effect owns the deadlines and the bounded retries, so each billed attempt has
 * its own ledger row and the SDK adds none of its own.
 */
export const claudeClient = (
  apiKey: string,
  fetch?: ClientOptions['fetch'],
): Anthropic =>
  new Anthropic({
    apiKey,
    fetch,
    maxRetries: 0,
    timeout: sdkTimeoutMilliseconds,
    // At debug the SDK logs whole request and response bodies: the prompt, the
    // photos and the answer. Pinned here, ANTHROPIC_LOG can't raise the level.
    logLevel: 'warn',
  });

const requestFailure = (cause: unknown): ClaudeError =>
  cause instanceof AuthenticationError || cause instanceof PermissionDeniedError
    ? new ClaudeError({
        reason: 'configuration',
        message:
          "Claude rejected Rota's API key. Ask whoever runs Rota to check it.",
        cause,
      })
    : new ClaudeError({
        reason: 'request',
        message: 'The Claude request failed. Try again.',
        cause,
      });

/** Rate limits, overload, other 5xx answers and lost connections may pass on another attempt. */
const isTransient = ({ reason, cause }: ClaudeError): boolean =>
  reason === 'request' &&
  (cause instanceof RateLimitError ||
    cause instanceof InternalServerError ||
    cause instanceof APIConnectionError);

/**
 * What the log and the garment card may show of an SDK failure: the status,
 * the error type and the request id, never the API's message or body.
 * Other causes, such as the usage ledger's own errors, stay as they are.
 */
const safeCause = (cause: unknown): unknown => {
  if (cause instanceof APIConnectionError) {
    return 'The connection to the Claude API failed.';
  }
  if (!(cause instanceof APIError)) {
    return cause;
  }
  const request = cause.requestID ? ` (request ${cause.requestID})` : '';
  return `${cause.status ?? 'no status'} ${cause.type ?? 'unknown_error'}${request}`;
};

/** Why an answer stopped short, without anything the model wrote. */
const stopCause = ({ stop_reason, stop_details }: MessageAnswer): string => {
  if (stop_reason !== 'refusal') {
    return String(stop_reason);
  }
  const category =
    stop_details?.type === 'refusal' ? stop_details.category : null;
  return `refusal (${category ?? 'uncategorized'})`;
};

/**
 * The text of the model that served the answer. After a server-side fallback,
 * a fallback block ends the declined model's output, so only text after the
 * last one counts.
 */
const servedText = (content: MessageAnswer['content']): string => {
  const served = content.reduce(
    (start, block, index) => (block.type === 'fallback' ? index + 1 : start),
    0,
  );
  return content
    .slice(served)
    .flatMap((block) => (block.type === 'text' ? [block.text] : []))
    .join('');
};

const messageRequest = (
  model: string,
  system: string,
  jsonSchema: Record<string, unknown>,
  parts: ReadonlyArray<PromptPart>,
): MessageRequest => ({
  model,
  max_tokens: outputTokens,
  // A request Claude Opus 5.6 declines is answered inside the same call by the
  // model Anthropic recommends for the refusal's category, at that model's rates.
  betas: ['server-side-fallback-2026-07-01'],
  fallbacks: 'default',
  thinking: { type: 'adaptive' },
  output_config: {
    // Claude Opus 5.6 defaults to medium. On past mornings, Claude Opus 5.5 chose
    // outfits closer to what the wearer then wore at high, about as fast.
    effort: 'high',
    format: { type: 'json_schema', schema: jsonSchema },
  },
  system,
  messages: [
    {
      role: 'user',
      content: parts.map((part) =>
        'text' in part
          ? { type: 'text', text: part.text }
          : {
              type: 'image',
              source: {
                type: 'base64',
                // prepareClaudeParts validates the MIME type before building the wire request.
                media_type: part.image.mimeType as 'image/png',
                data: Buffer.from(part.image.data).toString('base64'),
              },
            },
      ),
    },
  ],
});

/**
 * The value an answer holds, or why the request failed: Claude stopped before
 * finishing, or what it wrote doesn't match the schema. The API already
 * constrains a finished answer to the JSON Schema; decoding it with the Effect
 * schema checks that again and yields Rota's own types.
 */
const readAnswer = <A, I>(
  response: MessageAnswer,
  schema: Schema.Codec<A, I>,
): Effect.Effect<A, ClaudeError> => {
  if (response.stop_reason !== 'end_turn') {
    return Effect.fail(
      new ClaudeError({
        reason: 'answer',
        message: 'Claude did not finish a usable answer. Try again.',
        cause: stopCause(response),
      }),
    );
  }
  return Schema.decodeUnknownEffect(Schema.fromJsonString(schema))(
    servedText(response.content),
  ).pipe(
    Effect.mapError(
      () =>
        new ClaudeError({
          reason: 'answer',
          message: 'Claude answered outside the requested schema. Try again.',
          // The issue quotes the values Claude wrote and its paths can
          // name them too, so neither the log nor the card gets any of it.
          cause: undefined,
        }),
    ),
  );
};

/** Whether `generateJson` will return this answer's value rather than fail, which the usage ledger records as success. */
export const isUsableAnswer = <A, I>(
  response: MessageAnswer,
  schema: Schema.Codec<A, I>,
): boolean => Exit.isSuccess(Effect.runSyncExit(readAnswer(response, schema)));

export const makeGenerateJson =
  (createMessage: CreateMessage, model: string) =>
  <A, I>({
    purpose,
    system,
    parts,
    schema,
    jsonSchema,
  }: GenerateJsonInput<A, I>): Effect.Effect<A, ClaudeError> =>
    Effect.gen(function* () {
      const preparedParts = yield* prepareClaudeParts(parts);
      const request = messageRequest(model, system, jsonSchema, preparedParts);
      return yield* Effect.tryPromise({
        try: (signal) => createMessage(request, signal),
        catch: requestFailure,
      }).pipe(
        Effect.timeoutOrElse({
          duration: Duration.seconds(
            purpose === 'outfit' ? outfitRequestSeconds : garmentRequestSeconds,
          ),
          orElse: () =>
            Effect.fail(
              new ClaudeError({
                reason: 'timeout',
                message: 'The Claude request timed out. Try again.',
                cause: undefined,
              }),
            ),
        }),
        Effect.retry({
          schedule: Schedule.max([
            Schedule.exponential(Duration.seconds(2)),
            Schedule.recurs(2),
          ]),
          while: isTransient,
        }),
        // The retry above still needs the SDK error to decide by its class;
        // from here on the cause holds only what may be logged and shown.
        Effect.mapError(
          ({ reason, message, cause }) =>
            new ClaudeError({ reason, message, cause: safeCause(cause) }),
        ),
        Effect.flatMap((response) => readAnswer(response, schema)),
      );
    });
