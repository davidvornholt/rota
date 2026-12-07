// biome-ignore-all lint/style/useNamingConvention: OpenAI's API names its fields in snake_case.
import sharp from 'sharp';

/**
 * Answers the app's OpenAI image requests, studio pictures and outfit
 * collages, in place of OpenAI's API, which the server reaches through
 * OPENAI_BASE_URL. A request draws a plain picture of the size it asks for.
 *
 * A test makes its own requests wait, fail or meet a busy service. A request
 * belongs to the test whose token, such as `journey-1a2b3c4d`, its prompt
 * carries in a garment's image instructions, or whose wardrobe one of its
 * photos comes from. Requests of no test are answered at once.
 */

export type ImageAnswer = 'picture' | 'hold' | 'fail' | 'busy';

type Journey = {
  readonly planned: Array<ImageAnswer>;
  readonly prompts: Array<string>;
  readonly held: Array<() => void>;
};

const journeys = new Map<string, Journey>();

const journey = (token: string): Journey => {
  const known = journeys.get(token);
  if (known !== undefined) {
    return known;
  }
  const created: Journey = { planned: [], prompts: [], held: [] };
  journeys.set(token, created);
  return created;
};

const journeyToken = /journey-[0-9a-f]{8}/u;

/** The journey each seeded photo belongs to, by the SHA-256 of its bytes. */
const photos = new Map<string, string>();

export const registerPhoto = (digest: string, token: string) => {
  photos.set(digest, token);
};

const photoJourney = async (form: FormData): Promise<string | undefined> => {
  for (const [, value] of form) {
    if (typeof value !== 'string') {
      const digest = new Bun.CryptoHasher('sha256')
        .update(await value.arrayBuffer())
        .digest('hex');
      const token = photos.get(digest);
      if (token !== undefined) {
        return token;
      }
    }
  }
};

/**
 * Plans how the journey's next requests are answered, in order; once the plan
 * runs out, they get a picture. Requests already held go on with the plan.
 */
export const planImageAnswers = (
  token: string,
  answers: ReadonlyArray<ImageAnswer>,
) => {
  const state = journey(token);
  state.planned.splice(0, state.planned.length, ...answers);
  for (const release of state.held.splice(0)) {
    release();
  }
};

/** The prompts of every image request the journey has sent so far. */
export const imagePrompts = (token: string) => journey(token).prompts;

/**
 * Draws a shirt of the requested size. The app stores pictures by their
 * content, so each of a journey's pictures gets its own shade to tell a new
 * picture from the one it replaces.
 */
const picture = async (size: string, shade: number) => {
  const [width = 1024, height = 1024] = size.split('x').map(Number);
  const fill = `#${(baseShade + shade).toString(hexadecimal).padStart(6, '0')}`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 300 400" preserveAspectRatio="xMidYMid meet"><path d="M100 60 40 110 65 160 95 145 95 330 205 330 205 145 235 160 260 110 200 60 175 90 125 90Z" fill="${fill}"/></svg>`;
  const bytes = await sharp(Buffer.from(svg)).png().toBuffer();
  return bytes.toString('base64');
};

const baseShade = 0x53_6e_8a;
const hexadecimal = 16;

const usage = {
  input_tokens: 1000,
  output_tokens: 1000,
  total_tokens: 2000,
  input_tokens_details: { text_tokens: 100, image_tokens: 900 },
};

const failure = (status: number, message: string, headers = {}) =>
  Response.json(
    { error: { message, type: 'invalid_request_error', code: null } },
    { status, headers },
  );

export const answerImageRequest = async (
  request: Request,
): Promise<Response> => {
  const form = await request.formData();
  const prompt = String(form.get('prompt') ?? '');
  const size = String(form.get('size') ?? '1024x1024');
  const token = journeyToken.exec(prompt)?.[0] ?? (await photoJourney(form));
  let shade = 0;
  if (token !== undefined) {
    const state = journey(token);
    state.prompts.push(prompt);
    shade = state.prompts.length;
    let answer = state.planned.shift() ?? 'picture';
    if (answer === 'hold') {
      await new Promise<void>((resolve) => {
        state.held.push(resolve);
      });
      answer = state.planned.shift() ?? 'picture';
    }
    if (answer === 'fail') {
      return failure(400, 'A made-up refusal for the browser journeys.');
    }
    if (answer === 'busy') {
      return failure(429, 'A made-up rate limit for the browser journeys.', {
        'retry-after-ms': '5000',
      });
    }
  }
  return Response.json({
    created: Math.floor(Date.now() / 1000),
    data: [{ b64_json: await picture(size, shade) }],
    usage,
  });
};
