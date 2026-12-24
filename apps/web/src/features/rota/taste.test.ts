import { expect, it } from 'bun:test';
import type { Garment } from '#/shared/data/garment.ts';
import type { Slot } from '#/shared/data/garment-types.ts';
import type { Proposal } from '#/shared/data/proposal-repository.ts';
import type {
  WearEntry,
  WearSource,
} from '#/shared/data/wear-log-repository.ts';
import { localDate } from '#/shared/time/local-date.ts';
import { tasteFrom } from './taste.ts';

const garment = (id: string, createdAt: string): Garment => ({
  id,
  revision: 0,
  status: 'active',
  name: id,
  category: 'shirt',
  subcategory: '',
  slots: ['top'],
  warmth: 2,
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
  createdAt: new Date(createdAt),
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

const proposal = (
  date: string,
  items: ReadonlyArray<
    readonly [string, Slot, chosenBy: 'rota' | 'yesterday' | 'wearer']
  >,
): Proposal => ({
  id: '00000000-0000-4000-8000-000000000001',
  forDate: localDate(date),
  status: 'superseded',
  payload: {
    items: items.map(([garmentId, slot, chosenBy]) => ({
      garmentId,
      slot,
      continued: chosenBy === 'yesterday',
      pinned: chosenBy === 'wearer',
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
  createdAt: new Date(`${date}T04:00:00Z`),
  decidedAt: null,
});

const today = localDate('2026-12-04');
const longAgo = '2026-01-01T12:00:00Z';

it('counts the days a garment was worn and, of the days Rota chose it, the days the wearer wore it', () => {
  const taste = tasteFrom({
    today,
    timeZone: 'Europe/Berlin',
    log: [
      worn('2026-12-01', 'favourite', 'top'),
      worn('2026-12-01', 'chinos', 'bottom'),
      worn('2026-12-02', 'favourite', 'top'),
      worn('2026-12-02', 'chinos', 'bottom'),
      worn('2026-12-03', 'shirt', 'top'),
      worn('2026-12-03', 'chinos', 'bottom'),
      // Before the 90-day window.
      worn('2026-09-01', 'favourite', 'top'),
      // Today's plan is not a choice the wearer has made yet.
      worn('2026-12-04', 'favourite', 'top'),
    ],
    proposals: [
      proposal('2026-12-01', [
        ['jumper', 'top', 'rota'],
        ['chinos', 'bottom', 'rota'],
      ]),
      // Asked for another suggestion the same day: still one day suggested.
      proposal('2026-12-01', [['jumper', 'top', 'rota']]),
      proposal('2026-12-02', [
        ['shirt', 'top', 'rota'],
        ['chinos', 'bottom', 'yesterday'],
      ]),
      proposal('2026-12-03', [
        ['shirt', 'top', 'rota'],
        ['chinos', 'bottom', 'yesterday'],
      ]),
      // No outfit was recorded that day, so it says nothing about taste.
      proposal('2026-11-30', [['jumper', 'top', 'rota']]),
    ],
    garments: [
      garment('favourite', longAgo),
      garment('jumper', longAgo),
      garment('shirt', longAgo),
      garment('chinos', longAgo),
    ],
  });
  expect(taste.get('favourite')).toEqual({
    wornDays: 2,
    windowDays: 90,
    suggestedDays: 0,
    takenDays: 0,
  });
  expect(taste.get('jumper')).toEqual({
    wornDays: 0,
    windowDays: 90,
    suggestedDays: 1,
    takenDays: 0,
  });
  expect(taste.get('shirt')).toEqual({
    wornDays: 1,
    windowDays: 90,
    suggestedDays: 2,
    takenDays: 1,
  });
  // Continuing from yesterday is the engine's carry-over, not Rota's choice.
  expect(taste.get('chinos')).toEqual({
    wornDays: 3,
    windowDays: 90,
    suggestedDays: 1,
    takenDays: 1,
  });
});

it('reads a newer garment over the days since it was added, in the wardrobe’s time zone', () => {
  const taste = tasteFrom({
    today,
    timeZone: 'Europe/Berlin',
    log: [],
    proposals: [],
    // 23:30 UTC on 28 November is already 29 November in Berlin.
    garments: [
      garment('new', '2026-11-28T23:30:00Z'),
      garment('added today', '2026-12-04T07:00:00Z'),
    ],
  });
  expect(taste.get('new')?.windowDays).toBe(5);
  expect(taste.get('added today')?.windowDays).toBe(0);
});

it('starts a garment’s window at its first recorded wear when that came before it was added', () => {
  const taste = tasteFrom({
    today,
    timeZone: 'Europe/Berlin',
    log: [
      worn('2026-12-01', 'backfilled', 'top'),
      worn('2026-12-03', 'backfilled', 'top'),
    ],
    proposals: [],
    garments: [garment('backfilled', '2026-12-03T12:00:00Z')],
  });
  expect(taste.get('backfilled')).toEqual({
    wornDays: 2,
    windowDays: 3,
    suggestedDays: 0,
    takenDays: 0,
  });
});

it('reads a whole window for a garment added lately whose recorded wear goes back further', () => {
  const taste = tasteFrom({
    today,
    timeZone: 'Europe/Berlin',
    log: [
      worn('2026-08-01', 'backfilled', 'top'),
      worn('2026-12-01', 'backfilled', 'top'),
    ],
    proposals: [],
    garments: [garment('backfilled', '2026-12-03T12:00:00Z')],
  });
  expect(taste.get('backfilled')).toEqual({
    wornDays: 1,
    windowDays: 90,
    suggestedDays: 0,
    takenDays: 0,
  });
});

it('doesn’t count a garment the wearer kept before asking as Rota’s choice', () => {
  const taste = tasteFrom({
    today,
    timeZone: 'Europe/Berlin',
    log: [
      worn('2026-12-02', 'kept shirt', 'top'),
      worn('2026-12-02', 'shorts', 'bottom'),
    ],
    proposals: [
      proposal('2026-12-02', [
        ['kept shirt', 'top', 'wearer'],
        ['shorts', 'bottom', 'rota'],
      ]),
    ],
    garments: [garment('kept shirt', longAgo), garment('shorts', longAgo)],
  });
  expect(taste.get('kept shirt')?.suggestedDays).toBe(0);
  expect(taste.get('shorts')).toMatchObject({ suggestedDays: 1, takenDays: 1 });
});

it('counts a suggestion against a garment only when the record shows what the wearer wore in its place', () => {
  const taste = tasteFrom({
    today,
    timeZone: 'Europe/Berlin',
    log: [
      // Only the top was recorded: nothing is known about the trousers.
      worn('2026-12-01', 'shirt', 'top'),
      // A dress takes the place of the top and the trousers.
      worn('2026-12-02', 'dress', 'dress'),
      // Hats are optional, so leaving one out is a choice.
      worn('2026-12-03', 'shirt', 'top'),
      worn('2026-12-03', 'jeans', 'bottom'),
    ],
    proposals: [
      proposal('2026-12-01', [
        ['shirt', 'top', 'rota'],
        ['trousers', 'bottom', 'rota'],
      ]),
      proposal('2026-12-02', [
        ['shirt', 'top', 'rota'],
        ['trousers', 'bottom', 'rota'],
      ]),
      proposal('2026-12-03', [
        ['other dress', 'dress', 'rota'],
        ['cap', 'hat', 'rota'],
      ]),
    ],
    garments: ['shirt', 'trousers', 'dress', 'jeans', 'other dress', 'cap'].map(
      (id) => garment(id, longAgo),
    ),
  });
  expect(taste.get('trousers')).toMatchObject({
    suggestedDays: 1,
    takenDays: 0,
  });
  expect(taste.get('shirt')).toMatchObject({ suggestedDays: 2, takenDays: 1 });
  expect(taste.get('other dress')).toMatchObject({
    suggestedDays: 1,
    takenDays: 0,
  });
  expect(taste.get('cap')).toMatchObject({ suggestedDays: 1, takenDays: 0 });
});

it('reads no suggestion from a day filled in through catch-up', () => {
  const taste = tasteFrom({
    today,
    timeZone: 'Europe/Berlin',
    log: [
      worn('2026-12-01', 'tee', 'top', 'backfill'),
      worn('2026-12-01', 'jeans', 'bottom', 'backfill'),
    ],
    proposals: [
      proposal('2026-12-01', [
        ['shirt', 'top', 'rota'],
        ['jeans', 'bottom', 'rota'],
      ]),
    ],
    garments: ['tee', 'shirt', 'jeans'].map((id) => garment(id, longAgo)),
  });
  expect(taste.get('shirt')).toMatchObject({ suggestedDays: 0, takenDays: 0 });
  expect(taste.get('jeans')).toMatchObject({
    wornDays: 1,
    suggestedDays: 0,
    takenDays: 0,
  });
});
