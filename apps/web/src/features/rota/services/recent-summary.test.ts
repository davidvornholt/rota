import { expect, it } from 'bun:test';
import type { Garment } from '#/shared/data/garment.ts';
import type { Slot } from '#/shared/data/garment-types.ts';
import type { Proposal } from '#/shared/data/proposal-repository.ts';
import type { WearEntry } from '#/shared/data/wear-log-repository.ts';
import { localDate } from '#/shared/time/local-date.ts';
import { recentSummary } from './proposal-assembly.ts';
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

const worn = (date: string, garmentId: string, slot: Slot): WearEntry => ({
  wornOn: localDate(date),
  garmentId,
  slot,
  source: 'override',
});

const suggested = (
  date: string,
  createdAt: string,
  items: ReadonlyArray<readonly [string, Slot]>,
): Proposal => ({
  id: '00000000-0000-4000-8000-000000000001',
  forDate: localDate(date),
  status: 'superseded',
  payload: {
    items: items.map(([garmentId, slot]) => ({
      garmentId,
      slot,
      continued: false,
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

it('describes each recent day with every piece’s role in worn order and what Rota had suggested instead', () => {
  const today = localDate('2026-09-07');
  const recent = recentSummary(
    [
      worn('2026-09-06', 'shirt', 'over'),
      worn('2026-09-06', 'tee', 'top'),
      worn('2026-09-06', 'shorts', 'bottom'),
      worn('2026-09-05', 'linen', 'top'),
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
    ['shirt', 'tee', 'shorts', 'linen'].map(garment),
    today,
  );
  const text = buildProposalPrompt({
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
  // 4 September had no proposal, so nothing is said about one.
  expect(text).toContain(
    'Recent outfits, oldest first: Fri 4 Sept: top linen | Sat 5 Sept: top linen; as Rota suggested | Sun 6 Sept: bottom shorts, top tee, over layer shirt; Rota had suggested top linen.',
  );
});
