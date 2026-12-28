// biome-ignore-all lint/suspicious/noMisplacedAssertion: This helper belongs to the executable planning database smoke check, which uses node:assert.
import assert from 'node:assert/strict';
import { failingWrites } from '@davidvornholt/failing-writes';
import { Effect } from 'effect';
import { acceptEdited } from '#/features/garments/services/accept-edited.ts';
import { replaceOriginalPhoto } from '#/features/garments/services/photo-upload.ts';
import { renderStudio } from '#/features/garments/services/studio-render-job.ts';
import type { PlanningChange } from '#/features/rota/schemas/planning-input.ts';
import {
  changePlanning,
  suggestPlanning,
} from '#/features/rota/services/planning-service.ts';
import { ProposalService } from '#/features/rota/services/proposal-service.ts';
import { GarmentRepository } from '#/shared/data/garment-repository.ts';
import type { OutfitEntry } from '#/shared/data/wear-log-repository.ts';
import { MediaStore } from '#/shared/media/media-store.ts';
import { addDays } from '#/shared/time/local-date.ts';
import type { WardrobeClock } from '#/shared/time/wardrobe-clock.ts';

type Changes = {
  readonly [Action in Exclude<PlanningChange['action'], 'suggest'>]: Extract<
    PlanningChange,
    { action: Action }
  >;
};

// Far enough ahead that no earlier check planned, proposed or wore anything.
const firstFreeDay = 90;
const days = [
  'planned',
  'worn',
  'wornDirectly',
  'suggested',
  'scheduled',
  'firstBlank',
  'secondBlank',
] as const;

const outfitId = '88888888-8888-4888-8888-888888888801';
const otherOutfitId = '88888888-8888-4888-8888-888888888802';
const photo = {
  key: 'atomic-check.png',
  mime: 'image/png',
  width: 1,
  height: 1,
  bytes: 67,
};
const upload = {
  bytes: Uint8Array.fromBase64(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
  ),
  mime: 'image/png' as const,
  transparent: false,
};
const attributes = {
  name: 'Atomic shirt',
  category: 'shirt',
  subcategory: '',
  slots: ['top' as const],
  warmth: 2,
  rainOk: false,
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
};

/** One of every change the web app and the command can send, in this order. */
const planningChanges = (entries: ReadonlyArray<OutfitEntry>): Changes => {
  const draft = { entries, basedOn: null };
  const ids = entries.slice(0, 1).map((entry) => entry.garmentId);
  return {
    plan: { action: 'plan', ...draft },
    note: { action: 'note', text: 'Atomic' },
    'clean-top': { action: 'clean-top', value: true },
    'save-outfit': {
      action: 'save-outfit',
      id: outfitId,
      name: 'Atomic outfit',
      entries,
      collections: ['Atomic'],
      favourite: false,
      revision: 0,
    },
    'favourite-outfit': {
      action: 'favourite-outfit',
      id: outfitId,
      favourite: true,
    },
    'rename-collection': {
      action: 'rename-collection',
      from: 'Atomic',
      to: 'Whole',
    },
    'delete-collection': { action: 'delete-collection', name: 'Whole' },
    'delete-outfit': { action: 'delete-outfit', id: outfitId },
    wear: { action: 'wear', ...draft },
    care: { action: 'care', care: 'laundry', ids, draft },
  };
};

const garmentActions = Effect.gen(function* () {
  const garments = yield* GarmentRepository;
  const media = yield* MediaStore;
  const created = yield* garments.create(photo, crypto.randomUUID());
  yield* garments.applyExtraction(created.id, attributes, {});
  const garment = yield* garments.byId(created.id);
  const render = { render: () => Effect.succeed(upload) };
  return {
    create: garments.create(photo, crypto.randomUUID()),
    acceptEdited: acceptEdited(
      garment.id,
      attributes,
      garment.revision,
      'original',
    ),
    renderStudio: renderStudio(
      { garments, media, studio: render },
      {
        garment,
        description: '',
        instructions: '',
        photoEffect: Effect.succeed(upload),
        report: () => Effect.void,
      },
    ),
    replaceOriginalPhoto: replaceOriginalPhoto(
      { garments, media },
      false,
      garment.id,
      upload,
    ),
  };
});

/**
 * An action that reports an error has changed nothing. Planning changes and
 * proposal operations are keyed by the types that define them, so a new one
 * doesn't compile until it is tested here.
 */
export const verifyAtomicWrites = (
  baseClock: WardrobeClock,
  entries: ReadonlyArray<OutfitEntry>,
) =>
  Effect.gen(function* () {
    const proposals = yield* ProposalService;
    const on = (day: (typeof days)[number]): WardrobeClock => {
      const today = addDays(baseClock.today, firstFreeDay + days.indexOf(day));
      return { ...baseClock, today, actualToday: today };
    };
    // Pending proposals, which wearing, logging or replacing an outfit settles.
    for (const day of ['worn', 'suggested', 'firstBlank'] as const) {
      yield* proposals.ensure(on(day));
    }
    const changes = planningChanges(entries);
    // A second outfit, so that a change to a collection writes twice.
    yield* changePlanning(on('planned'), {
      ...changes['save-outfit'],
      id: otherOutfitId,
    });
    const operations = {
      savePlan: proposals.savePlan(on('planned'), {
        entries,
        basedOn: null,
        forecast: null,
      }),
      complete: suggestPlanning(on('suggested'), []),
      ensure: proposals.ensure(on('scheduled')),
      wear: proposals.wear(on('wornDirectly'), entries),
      logOutfit: proposals.logOutfit(on('suggested').today, entries, 'edited'),
      logDays: proposals.logDays([
        { date: on('firstBlank').today, entries },
        { date: on('secondBlank').today, entries },
      ]),
    } satisfies Record<keyof ProposalService['Service'], unknown>;
    const actions: Record<
      string,
      Effect.Effect<
        unknown,
        unknown,
        Effect.Services<ReturnType<typeof changePlanning>>
      >
    > = { ...operations, ...(yield* garmentActions) };
    for (const change of Object.values(changes)) {
      const clock = on(change.action === 'wear' ? 'worn' : 'planned');
      actions[`The "${change.action}" change`] = changePlanning(clock, change);
    }

    const problemsOf = yield* failingWrites(['proposal_backoff']);
    const problems = yield* Effect.forEach(
      Object.entries(actions),
      ([name, action]) => problemsOf(name, action),
    );
    assert.deepEqual(problems.flat(), [], problems.flat().join('\n'));
  });
