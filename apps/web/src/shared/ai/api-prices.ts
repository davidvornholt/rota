import type { TokenPrices } from './usage-cost.ts';

/** OpenAI image models with the day their rates were checked. */
const imageRatesCheckedOn: Readonly<Record<string, string>> = {
  'gpt-image-2.5-flare': '2026-09-19',
  'gpt-image-2.5-sunburst': '2026-10-11',
};

type ClaudeRates = Pick<
  TokenPrices,
  'input' | 'output' | 'cachedInput' | 'cacheWrite'
>;
const opusFiveRates: ClaudeRates = {
  input: 5,
  output: 25,
  cachedInput: 0.5,
  cacheWrite: 6.25,
};
const opusFiveFiveRates: ClaudeRates = {
  input: 4,
  output: 20,
  cachedInput: 0.2,
  cacheWrite: 5,
};
/**
 * Claude Opus 5.6, which Rota asks, and the models that may answer its
 * server-side fallbacks at their own rates.
 */
const claudeRates: Readonly<Record<string, ClaudeRates>> = {
  'claude-opus-5-6': opusFiveFiveRates,
  'claude-opus-5-5': opusFiveFiveRates,
  'claude-opus-5': opusFiveRates,
  'claude-opus-4-8': opusFiveRates,
};

export type PriceSnapshot = TokenPrices & {
  readonly source: string;
  readonly checkedOn: string;
  readonly basis: string;
};

/** USD per million tokens for standard on-demand requests, excluding contracts and tax. */
export const apiPrice = ({
  provider,
  model,
}: {
  readonly provider: 'anthropic' | 'openai';
  readonly model: string;
}): PriceSnapshot | undefined => {
  const imageCheckedOn =
    provider === 'openai' ? imageRatesCheckedOn[model] : undefined;
  if (imageCheckedOn !== undefined) {
    // Flare and Sunburst have the same rates.
    return {
      input: 5,
      output: 0,
      imageInput: 8,
      imageOutput: 30,
      cachedInput: 0,
      cacheWrite: 0,
      source: `https://developers.openai.com/api/docs/models/${model}`,
      checkedOn: imageCheckedOn,
      basis: 'OpenAI API standard pricing',
    };
  }
  const rates = provider === 'anthropic' ? claudeRates[model] : undefined;
  if (rates === undefined) {
    return undefined;
  }
  return {
    ...rates,
    imageInput: rates.input,
    imageOutput: 0,
    source: 'https://platform.claude.com/docs/en/about-claude/pricing',
    checkedOn: '2026-12-25',
    basis: 'Claude API standard pricing; five-minute cache writes',
  };
};
