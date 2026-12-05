import { expect, it } from 'bun:test';
import { Effect } from 'effect';
import { requestEdit } from './studio-request.ts';

it('asks OpenAI for a high-quality edit without the input fidelity parameter Flare rejects', async () => {
  const result = await Effect.runPromise(
    requestEdit(
      {
        apiKey: 'fixture',
        model: 'gpt-image-2.5-flare',
        request: (url, options) => {
          expect(url).toBe('https://api.openai.com/v1/images/edits');
          expect(new Headers(options.headers).get('authorization')).toBe(
            'Bearer fixture',
          );
          const form = options.body as FormData;
          expect(form.get('model')).toBe('gpt-image-2.5-flare');
          expect(form.get('quality')).toBe('high');
          return Promise.resolve(
            form.has('input_fidelity')
              ? new Response('invalid_input_fidelity_model', { status: 400 })
              : Response.json({
                  data: [
                    { ...Object.fromEntries([['b64_json', 'cGljdHVyZQ==']]) },
                  ],
                }),
          );
        },
      },
      {
        photo: new Uint8Array([1]),
        mime: 'image/png',
        description: 'A shirt',
        instructions: 'Keep the white buttons.',
      },
      { transparent: true, prompt: 'A shirt' },
    ),
  );
  expect(result.mime).toBe('image/png');
});
