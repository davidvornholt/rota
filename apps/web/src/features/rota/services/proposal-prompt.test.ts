import { expect, it } from 'bun:test';
import type { Garment } from '#/shared/data/garment.ts';
import type { Slot } from '#/shared/data/garment-types.ts';
import type { WearEntry } from '#/shared/data/wear-log-repository.ts';
import type { WeatherDay } from '#/shared/data/weather-repository.ts';
import { localDate } from '#/shared/time/local-date.ts';
import { continuations, type RotationInput } from '../rotation.ts';
import { slotChoicesFor } from './proposal-assembly.ts';
import {
  buildProposalPrompt,
  proposalSystemPrompt,
} from './proposal-prompt.ts';

const garment = (id: string, slots: ReadonlyArray<Slot>): Garment => ({
  id,
  revision: 0,
  status: 'active',
  name: id,
  category: slots[0] === 'bottom' ? 'trousers' : 'shirt',
  subcategory: '',
  slots,
  warmth: 2,
  rainOk: true,
  formality: 2,
  wearBudget: 4,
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

const mild: WeatherDay = {
  date: localDate('2026-09-07'),
  issuedOn: localDate('2026-09-07'),
  locationLabel: 'Berlin',
  high: 14,
  low: 8,
  precipitationProbability: 5,
  precipitationMm: 0,
  windKmh: 8,
  weatherCode: 1,
};

const worn = (date: string, garmentId: string, slot: Slot): WearEntry => ({
  wornOn: localDate(date),
  garmentId,
  slot,
  source: 'proposed',
});

const promptLines = (rotation: RotationInput) => {
  const continuing = continuations(rotation);
  return buildProposalPrompt({
    today: rotation.today,
    weather: mild,
    yesterday: undefined,
    upcoming: [],
    forecastStale: false,
    occasion: null,
    styleNote: '',
    continuations: continuing,
    slotChoices: slotChoicesFor(rotation, continuing, []),
    recent: [],
    taste: new Map(),
    imageFor: () => undefined,
  }).parts.flatMap((part) => ('text' in part ? [part.text] : []));
};

it('says how many wears each garment has left, so a last wear does not read as the limit', () => {
  const grey = garment('grey', ['bottom']);
  const jeans = garment('jeans', ['bottom']);
  const cream = garment('cream', ['bottom']);
  const tee = garment('tee', ['top']);
  const rotation: RotationInput = {
    cleanTop: false,
    today: localDate('2026-09-07'),
    log: [
      worn('2026-08-20', 'jeans', 'bottom'),
      worn('2026-09-04', 'grey', 'bottom'),
      worn('2026-09-05', 'grey', 'bottom'),
      worn('2026-09-06', 'grey', 'bottom'),
    ],
    garments: [grey, jeans, cream, tee],
    settings: { laundryDays: 4, cooldownDays: 3, categoryBudgets: {} },
    excluded: new Set(),
  };
  const lines = promptLines(rotation);
  const line = (name: string) =>
    lines.find((text) => text.includes(`— ${name}: `));
  expect(line('grey')).toStartWith('C1 (bottom)');
  expect(line('grey')).toEndWith(
    '; worn 3 of 4 times since washing, 1 wear left.',
  );
  expect(line('jeans')).toContain(
    '; worn 1 of 4 times since washing, 3 wears left',
  );
  expect(line('cream')).toContain(
    '; worn 0 of 4 times since washing, 4 wears left',
  );
});

it('keeps each garment note with its continuing piece or alternative and omits blank notes', () => {
  const rotation: RotationInput = {
    cleanTop: false,
    today: mild.date,
    log: [worn('2026-09-06', 'chinos', 'bottom')],
    garments: [
      { ...garment('chinos', ['bottom']), notes: 'Wear with a belt.' },
      { ...garment('tee', ['top']), notes: ' Weekends only. ' },
      { ...garment('shirt', ['top']), notes: '  ' },
    ],
    settings: { laundryDays: 4, cooldownDays: 3, categoryBudgets: {} },
    excluded: new Set(),
  };
  const lines = promptLines(rotation);
  expect(
    lines.find((line) => line.startsWith('C1 (bottom) — chinos')),
  ).toContain('garment note "Wear with a belt."');
  expect(lines.find((line) => line.includes('— tee: '))).toContain(
    'garment note "Weekends only."',
  );
  expect(lines.filter((line) => line.includes('garment note'))).toHaveLength(2);
});

it("passes the wearer's style note to every proposal and leaves it out when empty", () => {
  const rotation: RotationInput = {
    cleanTop: false,
    today: localDate('2026-09-07'),
    log: [],
    garments: [garment('chinos', ['bottom']), garment('tee', ['top'])],
    settings: { laundryDays: 4, cooldownDays: 3, categoryBudgets: {} },
    excluded: new Set(),
  };
  const textFor = (styleNote: string) =>
    buildProposalPrompt({
      today: rotation.today,
      weather: mild,
      yesterday: undefined,
      upcoming: [],
      forecastStale: false,
      occasion: null,
      styleNote,
      continuations: [],
      slotChoices: slotChoicesFor(rotation, [], []),
      recent: [],
      taste: new Map(),
      imageFor: () => undefined,
    }).parts.flatMap((part) => ('text' in part ? [part.text] : []));
  expect(textFor('Smart casual most days.')).toContain(
    'The wearer\'s style note: "Smart casual most days.".',
  );
  expect(textFor('').some((text) => text.includes('style note'))).toBeFalse();
  // A note that says how dressy to be replaces the ordinary-day default.
  expect(proposalSystemPrompt).toContain(
    'When neither note says how dressy to be, dress casual to smart',
  );
});

it('gives each colour its tone and each garment how often the wearer chose it, so pairings follow their taste', () => {
  const jumper = {
    ...garment('jumper', ['top']),
    colors: [{ hex: '#3B2A22' }],
  };
  const shirt = {
    ...garment('shirt', ['top']),
    colors: [{ hex: '#708CA6' }, { hex: '#E5E6E6' }],
  };
  const polo = garment('polo', ['top']);
  const rotation: RotationInput = {
    cleanTop: false,
    today: localDate('2026-12-04'),
    log: [],
    garments: [garment('chinos', ['bottom']), jumper, shirt, polo],
    settings: { laundryDays: 4, cooldownDays: 3, categoryBudgets: {} },
    excluded: new Set(),
  };
  const lines = buildProposalPrompt({
    today: rotation.today,
    weather: mild,
    yesterday: undefined,
    upcoming: [],
    forecastStale: false,
    occasion: null,
    styleNote: '',
    continuations: [],
    slotChoices: slotChoicesFor(rotation, [], []),
    recent: [],
    taste: new Map([
      [
        'jumper',
        { wornDays: 2, windowDays: 90, suggestedDays: 4, takenDays: 1 },
      ],
      ['shirt', { wornDays: 1, windowDays: 5, suggestedDays: 0, takenDays: 0 }],
    ]),
    imageFor: () => undefined,
  }).parts.flatMap((part) => ('text' in part ? [part.text] : []));
  const line = (name: string) =>
    lines.find((text) => text.includes(`— ${name}: `));
  expect(line('jumper')).toContain('colours Dark brown #3B2A22 (dark)');
  expect(line('jumper')).toContain(
    'worn on 2 of the last 90 days; suggested by Rota on 4 days, worn on 1 of them',
  );
  expect(line('shirt')).toContain(
    'colours Steel blue #708CA6 (mid-tone), Off-white #E5E6E6 (light)',
  );
  expect(line('shirt')).toContain('worn on 1 of the 5 days since it was added');
  expect(line('polo')).toContain('new to the wardrobe');
  expect(proposalSystemPrompt).toContain(
    'follow how they combine and layer pieces',
  );
});
