// biome-ignore-all lint/style/useNamingConvention: Anthropic's API names its fields in snake_case.
/**
 * Answers the app's Claude requests in place of Anthropic's API, which the
 * server reaches through ANTHROPIC_BASE_URL. An outfit request gets the first
 * offered piece for every slot, so a suggestion is complete and predictable.
 * A photo about to become a studio picture is upright already. Reading a new
 * garment photo never gets an answer, so the photo stays in its "looking at
 * the photo" state.
 *
 * A test can make one wardrobe's outfit requests wait or fail. The prompt
 * names the wardrobe through the style note the seed gives it.
 */

export type ClaudeMode = 'answer' | 'hold' | 'fail';

type Wardrobe = {
  mode: ClaudeMode;
  calls: number;
  readonly held: Array<() => void>;
};

const wardrobes = new Map<string, Wardrobe>();

const wardrobe = (memberId: string): Wardrobe => {
  const known = wardrobes.get(memberId);
  if (known !== undefined) {
    return known;
  }
  const created: Wardrobe = { mode: 'answer', calls: 0, held: [] };
  wardrobes.set(memberId, created);
  return created;
};

/** The style note that names a wardrobe in every outfit prompt. */
export const styleNoteFor = (memberId: string) =>
  `Browser journeys wardrobe ${memberId}.`;

const namedWardrobe = /Browser journeys wardrobe (?<memberId>[0-9a-f-]{36})\./u;

/** Sets how the wardrobe's outfit requests are answered, and lets held ones go. */
export const setClaudeMode = (memberId: string, mode: ClaudeMode) => {
  const state = wardrobe(memberId);
  state.mode = mode;
  if (mode !== 'hold') {
    for (const release of state.held.splice(0)) {
      release();
    }
  }
};

/** How many outfit requests the wardrobe has sent. */
export const claudeCalls = (memberId: string) => wardrobe(memberId).calls;

type SlotSchema = {
  readonly type?: string;
  readonly enum?: ReadonlyArray<string | null>;
};

type MessageRequest = {
  readonly model: string;
  readonly output_config?: {
    readonly format?: {
      readonly schema?: {
        readonly properties?: {
          readonly outfit?: {
            readonly properties?: Readonly<Record<string, SlotSchema>>;
          };
          readonly [property: string]: unknown;
        };
      };
    };
  };
};

const firstOffered = (slot: SlotSchema | undefined) =>
  slot?.enum?.find((choice) => choice !== null) ?? null;

const outfitAnswer = (slots: Readonly<Record<string, SlotSchema>>) => {
  const outfit = Object.fromEntries(
    Object.entries(slots).map(([slot, schema]) => [slot, firstOffered(schema)]),
  );
  // A top and a bottom win over a dress, as one outfit can't hold both.
  if (outfit.top !== null && outfit.bottom !== null) {
    outfit.dress = null;
  } else if (outfit.dress !== null) {
    outfit.top = null;
    outfit.bottom = null;
  }
  return {
    outfit,
    headline: 'A made-up outfit for the browser journeys.',
    reasons: Object.values(outfit)
      .filter((alias) => alias !== null)
      .map((alias) => ({ alias, reason: 'It was offered first.' })),
  };
};

const failure = () =>
  Response.json(
    {
      type: 'error',
      error: {
        type: 'invalid_request_error',
        message: 'A made-up failure for the browser journeys.',
      },
    },
    { status: 400 },
  );

const message = (model: string, answer: unknown) =>
  Response.json({
    id: `msg_${crypto.randomUUID()}`,
    type: 'message',
    role: 'assistant',
    model,
    content: [{ type: 'text', text: JSON.stringify(answer) }],
    stop_reason: 'end_turn',
    stop_sequence: null,
    usage: { input_tokens: 1000, output_tokens: 100 },
  });

export const answerClaude = async (request: Request): Promise<Response> => {
  const text = await request.text();
  const body = JSON.parse(text) as MessageRequest;
  const properties = body.output_config?.format?.schema?.properties ?? {};
  if (Object.keys(properties).join() === 'rotationClockwise') {
    return message(body.model, { rotationClockwise: 0 });
  }
  const slots = properties.outfit?.properties;
  if (slots === undefined) {
    return new Promise<Response>(() => undefined);
  }
  const memberId = namedWardrobe.exec(text)?.groups?.memberId;
  if (memberId !== undefined) {
    const state = wardrobe(memberId);
    state.calls += 1;
    if (state.mode === 'hold') {
      await new Promise<void>((resolve) => {
        state.held.push(resolve);
      });
    }
    if (state.mode === 'fail') {
      return failure();
    }
  }
  return message(body.model, outfitAnswer(slots));
};
