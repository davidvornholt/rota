import { expect, it } from 'bun:test';
import { apiPrice } from './api-prices.ts';

const claude = { provider: 'anthropic', model: 'claude-opus-5-6' } as const;
it('prices Claude Opus 5.6 and its fallback models at their own rates', () => {
  for (const model of ['claude-opus-5-6', 'claude-opus-5-5']) {
    expect(apiPrice({ ...claude, model })).toMatchObject({
      input: 4,
      output: 20,
      imageInput: 4,
      cachedInput: 0.2,
      cacheWrite: 5,
    });
  }
  for (const model of ['claude-opus-5', 'claude-opus-4-8']) {
    expect(apiPrice({ ...claude, model })).toMatchObject({
      input: 5,
      output: 25,
      imageInput: 5,
      cachedInput: 0.5,
      cacheWrite: 6.25,
    });
  }
});
it('keeps unknown models and other providers unpriced', () => {
  expect(apiPrice({ ...claude, model: 'unknown' })).toBeUndefined();
  expect(apiPrice({ ...claude, provider: 'openai' })).toBeUndefined();
});
it('prices OpenAI image models at their published rates', () => {
  for (const model of ['gpt-image-2.5-flare', 'gpt-image-2.5-sunburst']) {
    const price = apiPrice({ provider: 'openai', model });
    expect(price).toMatchObject({ input: 5, imageInput: 8, imageOutput: 30 });
    expect(price?.basis).toBe('OpenAI API standard pricing');
    expect(price?.source).toBe(
      `https://developers.openai.com/api/docs/models/${model}`,
    );
  }
  expect(
    apiPrice({ provider: 'anthropic', model: 'gpt-image-2.5-sunburst' }),
  ).toBeUndefined();
});
