import type { TokenPrices } from './usage-cost.ts';

/** Foundry image models priced at OpenAI's reference rates, with the day each was checked. */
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
/**
 * Claude Opus 5.5, which Rota asks, and Claude Opus 5 and Claude Opus 4.8,
 * which answer its server-side fallbacks at their own rates.
 */
const claudeRates: Readonly<Record<string, ClaudeRates>> = {
  'claude-opus-5-5': { input: 4, output: 20, cachedInput: 0.2, cacheWrite: 5 },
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
  readonly provider: 'anthropic' | 'foundry';
  readonly model: string;
}): PriceSnapshot | undefined => {
  const imageCheckedOn =
    provider === 'foundry' ? imageRatesCheckedOn[model] : undefined;
  if (imageCheckedOn !== undefined) {
    // Foundry has not published these rates yet. This is an explicitly labelled
    // OpenAI reference estimate, not an assertion about Azure billing. Flare and
    // Sunburst have the same rates.
    return {
      input: 5,
      output: 0,
      imageInput: 8,
      imageOutput: 30,
      cachedInput: 0,
      cacheWrite: 0,
      source: `https://developers.openai.com/api/docs/models/${model}`,
      checkedOn: imageCheckedOn,
      basis: 'OpenAI reference rates; Foundry invoice may differ',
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
    checkedOn: '2026-12-04',
    basis: 'Claude API standard pricing; five-minute cache writes',
  };
};
