import { expect, it } from 'bun:test';
import type { Garment } from '#/shared/data/garment.ts';
import type { Slot } from '#/shared/data/garment-types.ts';
import type { Proposal } from '#/shared/data/proposal-repository.ts';
import type {
  WearEntry,
  WearSource,
} from '#/shared/data/wear-log-repository.ts';
import { localDate } from '#/shared/time/local-date.ts';
import { choiceContext, recentSummary } from './proposal-assembly.ts';
import { buildProposalPrompt } from './proposal-prompt.ts';

const garment = (id: string): Garment => ({
  id,
  revision: 0,
  status: 'active',
  name: id,
  category: 'shirt',
  subcategory: '',
  slots: ['top'],
  warmth: 1,
  rainOk: true,
  formality: 2,
  wearBudget: null,
  colors: [],
  pattern: '',
  material: '',
  fit: '',
  sleeve: '',
  brand: '',
  notes: '',
  price: null,
  purchasedOn: null,
  imageChoice: 'studio',
  processingError: null,
  washedOn: null,
  washedAfterWear: false,
  laundryStartedOn: null,
  laundryReadyOn: null,
  studioError: null,
  retiredAt: null,
  createdAt: new Date('2026-01-01T00:00:00Z'),
  images: {},
});

const worn = (
  date: string,
  garmentId: string,
  slot: Slot,
  source: WearSource = 'override',
): WearEntry => ({
  wornOn: localDate(date),
  garmentId,
  slot,
  source,
});

const suggested = (
  date: string,
  createdAt: string,
  items: ReadonlyArray<
    readonly [garmentId: string, slot: Slot, keptByWearer?: true]
  >,
): Proposal => ({
  id: '00000000-0000-4000-8000-000000000001',
  forDate: localDate(date),
  status: 'superseded',
  payload: {
    items: items.map(([garmentId, slot, keptByWearer]) => ({
      garmentId,
      slot,
      continued: false,
      pinned: keptByWearer === true,
      dayOfBudget: 1,
      budget: 2,
      reason: '',
    })),
    headline: '',
    excludedGarmentIds: [],
    forecastStale: false,
    occasion: null,
  },
  reason: '',
  model: 'test',
  createdAt: new Date(createdAt),
  decidedAt: null,
});

const promptText = (
  today: ReturnType<typeof localDate>,
  recent: ReturnType<typeof recentSummary>,
) =>
  buildProposalPrompt({
    today,
    weather: {
      date: today,
      issuedOn: today,
      locationLabel: 'Berlin',
      high: 24,
      low: 14,
      precipitationProbability: 0,
      precipitationMm: 0,
      windKmh: 8,
      weatherCode: 1,
    },
    yesterday: undefined,
    upcoming: [],
    forecastStale: false,
    occasion: null,
    styleNote: '',
    continuations: [],
    slotChoices: [],
    recent,
    taste: new Map(),
    imageFor: () => undefined,
  })
    .parts.flatMap((part) => ('text' in part ? [part.text] : []))
    .join('\n');

it('describes each recent day with every piece’s role in worn order and what Rota had suggested instead', () => {
  const today = localDate('2026-09-07');
  const recent = recentSummary(
    [
      worn('2026-09-06', 'shirt', 'over'),
      worn('2026-09-06', 'tee', 'top'),
      worn('2026-09-06', 'shorts', 'bottom'),
      worn('2026-09-05', 'linen', 'top'),
      // A piece the wearer added to Rota's suggestion.
      worn('2026-09-05', 'scarf', 'scarf'),
      worn('2026-09-04', 'linen', 'top'),
      worn('2026-08-20', 'linen', 'top'),
    ],
    [
      suggested('2026-09-05', '2026-09-05T04:00:00Z', [['linen', 'top']]),
      // The wearer asked for another suggestion; the later one is what they saw last.
      suggested('2026-09-06', '2026-09-06T06:00:00Z', [
        ['shorts', 'bottom'],
        ['linen', 'top'],
      ]),
      suggested('2026-09-06', '2026-09-06T04:00:00Z', [
        ['shorts', 'bottom'],
        ['tee', 'top'],
      ]),
    ],
    ['shirt', 'tee', 'shorts', 'linen', 'scarf'].map(garment),
    today,
  );
  const text = promptText(today, recent);
  // 4 September had no proposal, so nothing is said about one.
  expect(text).toContain(
    'Recent outfits, oldest first: Fri 4 Sept: top linen | Sat 5 Sept: top linen, scarf scarf; wore every piece Rota suggested | Sun 6 Sept: bottom shorts, top tee, over layer shirt; Rota had suggested top linen.',
  );
});

it('reads taste and Rota’s suggestions only from recorded days when today’s plan stands in for today', () => {
  // Planning Monday on Sunday evening, before Sunday's outfit is recorded:
  // Sunday's plan, which is Rota's proposal, counts as worn for variety only.
  const tomorrow = localDate('2026-09-07');
  const context = choiceContext({
    today: tomorrow,
    timeZone: 'Europe/Berlin',
    history: [worn('2026-09-05', 'tee', 'top')],
    log: [worn('2026-09-05', 'tee', 'top'), worn('2026-09-06', 'linen', 'top')],
    proposals: [
      suggested('2026-09-05', '2026-09-05T04:00:00Z', [['linen', 'top']]),
      suggested('2026-09-06', '2026-09-06T04:00:00Z', [['linen', 'top']]),
    ],
    garments: ['tee', 'linen'].map(garment),
  });
  expect(promptText(tomorrow, context.recent)).toContain(
    'Recent outfits, oldest first: Sat 5 Sept: top tee; Rota had suggested top linen | Sun 6 Sept: top linen.',
  );
  expect(context.taste.get('linen')).toEqual({
    wornDays: 0,
    windowDays: 90,
    suggestedDays: 1,
    takenDays: 0,
  });
});

it('recognizes a suggested shirt worn under a jumper', () => {
  const day = '2026-09-06';
  const recent = recentSummary(
    [
      worn(day, 'shirt', 'under'),
      worn(day, 'jumper', 'top'),
      worn(day, 'jeans', 'bottom'),
    ],
    [
      suggested(day, `${day}T04:00:00Z`, [
        ['shirt', 'top'],
        ['jeans', 'bottom'],
      ]),
    ],
    ['shirt', 'jumper', 'jeans'].map(garment),
    localDate('2026-09-07'),
  );
  expect(recent[0]?.passedOver).toEqual([]);
});

it('doesn’t list a garment the wearer kept, then changed, as passed over', () => {
  const day = '2026-09-06';
  const recent = recentSummary(
    [worn(day, 'tee', 'top'), worn(day, 'jeans', 'bottom')],
    [
      suggested(day, `${day}T04:00:00Z`, [
        ['shirt', 'top', true],
        ['jeans', 'bottom'],
      ]),
    ],
    ['shirt', 'tee', 'jeans'].map(garment),
    localDate('2026-09-07'),
  );
  expect(recent[0]?.passedOver).toEqual([]);
});

it('says only what the record shows about Rota’s suggestion', () => {
  const recent = recentSummary(
    [
      // Only the top was recorded: nothing is known about the jeans.
      worn('2026-09-03', 'tee', 'top'),
      worn('2026-09-04', 'shirt', 'top'),
      // Filled in through catch-up, when the wearer may not have seen Rota's suggestion.
      worn('2026-09-05', 'tee', 'top', 'backfill'),
      worn('2026-09-05', 'chinos', 'bottom', 'backfill'),
      // A dress takes the place of the top and the bottom.
      worn('2026-09-06', 'dress', 'dress'),
    ],
    [
      suggested('2026-09-03', '2026-09-03T04:00:00Z', [
        ['shirt', 'top'],
        ['jeans', 'bottom'],
      ]),
      suggested('2026-09-04', '2026-09-04T04:00:00Z', [
        ['shirt', 'top'],
        ['jeans', 'bottom'],
      ]),
      suggested('2026-09-05', '2026-09-05T04:00:00Z', [
        ['shirt', 'top'],
        ['jeans', 'bottom'],
      ]),
      suggested('2026-09-06', '2026-09-06T04:00:00Z', [
        ['shirt', 'top'],
        ['jeans', 'bottom'],
      ]),
    ],
    ['tee', 'shirt', 'jeans', 'chinos', 'dress'].map(garment),
    localDate('2026-09-07'),
  );
  expect(recent.map((day) => day.passedOver)).toEqual([
    [{ slot: 'top', name: 'shirt' }],
    null,
    null,
    [
      { slot: 'top', name: 'shirt' },
      { slot: 'bottom', name: 'jeans' },
    ],
  ]);
});
