import { Effect } from 'effect';
import type { PlanningChange } from '#/features/rota/schemas/planning-input.ts';
import type { PlanningView } from '#/features/rota/schemas/planning-view.ts';
import type { SuggestionJob } from '#/features/rota/schemas/suggestion-job.ts';
import type { OutfitEntry } from '#/shared/data/wear-log-repository.ts';
import type { serverFunctionFetch } from '#/shared/runtime/server-function-fetch.ts';
import type { LocalDate } from '#/shared/time/local-date.ts';
import { addDays, localDate } from '#/shared/time/local-date.ts';
import { changeSavedOutfits } from './saved-outfits.ts';
import { demoProposal, shirt, unavailablePlan } from './today-proposal.ts';

const laundryDays = 4;
const bottom = {
  ...shirt,
  id: 'demo-chinos',
  name: 'Navy chinos',
  category: 'trousers',
  slots: ['bottom'] as const,
  effectiveBudget: 4,
  colors: [{ hex: '#24364b' }],
};
export const wardrobe = [
  bottom,
  {
    ...shirt,
    daysSinceWorn: 2,
    image: {
      url: '/a11y/fixtures/shirt.svg',
      srcSet: '/a11y/fixtures/shirt.svg 300w',
      width: 300,
      height: 400,
      fit: 'contain' as const,
    },
  },
  {
    ...shirt,
    id: 'demo-white',
    name: 'White cotton shirt',
    colors: [{ hex: '#eeeeee' }],
    daysSinceWorn: null,
  },
  {
    ...shirt,
    id: 'demo-shoes',
    name: 'White trainers',
    category: 'shoes',
    slots: ['shoes'] as const,
  },
  {
    ...shirt,
    id: 'demo-bag',
    name: 'Tan leather bag',
    category: 'handbag',
    slots: ['bag'] as const,
  },
  {
    ...shirt,
    id: 'demo-dress',
    name: 'Green linen dress',
    category: 'dress',
    slots: ['dress'] as const,
    material: 'Linen',
    colors: [{ hex: '#4f6b4a' }],
    daysSinceWorn: null,
  },
];
const outfitEntries = [
  { slot: 'bottom' as const, garmentId: bottom.id },
  { slot: 'top' as const, garmentId: shirt.id },
];
const views = new Map<string, PlanningView>();
// Saved outfits belong to no day, as on the server: every day sees the same list.
const outfitsKey = 'planning-outfits';
const savedOutfits = (): PlanningView['outfits'] => {
  const stored = sessionStorage.getItem(outfitsKey);
  return stored === null
    ? [
        {
          id: 'demo-saved',
          name: 'Blue and navy',
          entries: outfitEntries,
          collections: [],
          favourite: false,
        },
      ]
    : (JSON.parse(stored) as PlanningView['outfits']);
};
/** `?returned` brings the shirt back from the wash; `?worn` has the chinos and the shirt part-way to their next wash. */
const laundryFixture = (): PlanningView['laundry'] => {
  const search = new URLSearchParams(globalThis.location.search);
  if (search.has('returned')) {
    return wardrobe.map((garment) =>
      garment.id === shirt.id
        ? { ...garment, assumedCleanOn: demoProposal.today }
        : garment,
    );
  }
  if (search.has('worn')) {
    const worn = new Map([
      [bottom.id, { wearsSinceWash: 2, lastWornOn: demoProposal.today }],
      [
        shirt.id,
        { wearsSinceWash: 1, lastWornOn: addDays(demoProposal.today, -2) },
      ],
    ]);
    return wardrobe.map((garment) => ({ ...garment, ...worn.get(garment.id) }));
  }
  return wardrobe;
};

export const planningFixture = (date: string): PlanningView => {
  // The stored copy wins, so a test can change it as another device would.
  const stored = sessionStorage.getItem(`planning-view-${date}`);
  const existing =
    stored === null ? views.get(date) : (JSON.parse(stored) as PlanningView);
  if (existing !== undefined) {
    return { ...existing, outfits: savedOutfits() };
  }
  const view: PlanningView = {
    day: { ...demoProposal, today: localDate(date) },
    actualToday: demoProposal.today,
    wardrobe: new URLSearchParams(globalThis.location.search).has('projected')
      ? wardrobe.map((garment) =>
          garment.id === shirt.id
            ? {
                ...garment,
                inLaundry: true,
                wearsSinceWash: 2,
                readyOn: addDays(demoProposal.today, laundryDays),
              }
            : garment,
        )
      : wardrobe,
    laundry: laundryFixture(),
    laundryDays,
    cleanTop: false,
    yesterdaysOuter: null,
    plan: unavailablePlan(),
    outfits: savedOutfits(),
    warnings: [],
  };
  views.set(date, view);
  return view;
};
const updateCare = (
  view: PlanningView,
  change: Extract<PlanningChange, { action: 'care' }>,
): PlanningView => {
  const clean = change.care === 'washed';
  const readyOn = clean
    ? null
    : addDays(
        view.actualToday,
        change.care === 'postpone' ? 1 : view.laundryDays,
      );
  const updatePiece = (garment: PlanningView['wardrobe'][number]) =>
    change.ids.includes(garment.id)
      ? {
          ...garment,
          inLaundry: !clean,
          readyOn,
          assumedCleanOn: null,
          wearsSinceWash: clean ? 0 : garment.wearsSinceWash,
        }
      : garment;
  return {
    ...view,
    plan:
      change.care === 'laundry' &&
      change.draft !== null &&
      view.day.worn === null
        ? {
            ...view.plan,
            entries: change.draft.entries.filter(
              (entry) => !change.ids.includes(entry.garmentId),
            ),
            basedOn: change.draft.basedOn,
          }
        : view.plan,
    wardrobe: view.wardrobe.map(updatePiece),
    laundry: view.laundry.map(updatePiece),
  };
};
const persist = (date: string, view: PlanningView) => {
  views.set(date, view);
  sessionStorage.setItem(`planning-view-${date}`, JSON.stringify(view));
  sessionStorage.setItem(outfitsKey, JSON.stringify(view.outfits));
};
export const changePlanningFn = ({
  data,
  fetch: request,
}: {
  readonly data: { readonly date: string; readonly change: PlanningChange };
  readonly fetch: typeof serverFunctionFetch;
}) =>
  Effect.runPromise(
    Effect.gen(function* () {
      if (
        new URLSearchParams(globalThis.location.search).has('failure') &&
        ['suggest', 'plan', 'care', 'clean-top', 'note'].includes(
          data.change.action,
        )
      ) {
        yield* Effect.promise(() =>
          request('/fixture-planning-action', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(data),
          }),
        );
      }
      const view = planningFixture(data.date);
      const { change } = data;
      let next = view;
      switch (change.action) {
        case 'suggest': {
          const entries = [
            ...change.entries,
            ...[
              ...outfitEntries,
              { slot: 'shoes' as const, garmentId: 'demo-shoes' },
              { slot: 'bag' as const, garmentId: 'demo-bag' },
            ].filter(
              (entry) => !change.entries.some((pin) => pin.slot === entry.slot),
            ),
          ];
          next = {
            ...view,
            plan: { ...view.plan, entries, basedOn: change.basedOn },
            day: {
              ...view.day,
              proposal: {
                id: 'demo-outfit',
                status: 'pending',
                headline: 'Your chosen pieces, completed.',
                forecastStale: false,
                occasion: view.day.occasion,
                items: entries.map((entry) => ({
                  slot: entry.slot,
                  garment:
                    wardrobe.find(
                      (garment) => garment.id === entry.garmentId,
                    ) ?? shirt,
                  continued: false,
                  dayOfBudget: 1,
                  budget: 2,
                  reason: '',
                })),
              },
            },
          };
          break;
        }
        case 'plan':
          next = {
            ...view,
            plan: {
              ...view.plan,
              entries: change.entries,
              basedOn: change.basedOn,
            },
          };
          break;
        case 'wear':
          next = {
            ...view,
            day: {
              ...view.day,
              worn: change.entries.map((entry) => ({
                slot: entry.slot,
                garment:
                  wardrobe.find((garment) => garment.id === entry.garmentId) ??
                  shirt,
                dayOfBudget: 1,
                budget: 2,
              })),
            },
          };
          break;
        case 'note':
          next = { ...view, day: { ...view.day, occasion: change.text } };
          break;
        case 'clean-top':
          next = { ...view, cleanTop: change.value };
          break;
        case 'care':
          next = updateCare(view, change);
          break;
        case 'save-outfit':
        case 'delete-outfit':
        case 'favourite-outfit':
        case 'rename-collection':
        case 'delete-collection':
          next = { ...view, outfits: changeSavedOutfits(view.outfits, change) };
          break;
        default:
          break;
      }
      persist(data.date, next);
      return structuredClone(next);
    }),
  );
export const tomorrow = addDays(demoProposal.today, 1);

type SuggestionInput = {
  readonly date: LocalDate;
  readonly requestId: string;
  readonly entries: ReadonlyArray<OutfitEntry>;
};
type FixtureRequest<T> = {
  readonly data: T;
  readonly fetch: typeof serverFunctionFetch;
};
const jobKey = (date: string) => `fixture-suggestion-${date}`;
const storedJob = (
  date: string,
): { job: SuggestionJob; entries: ReadonlyArray<OutfitEntry> } | null => {
  const stored = sessionStorage.getItem(jobKey(date));
  return stored === null ? null : JSON.parse(stored);
};
export const startSuggestionFn = async ({
  data,
  fetch: request,
}: FixtureRequest<SuggestionInput>): Promise<SuggestionJob> => {
  const previous = storedJob(data.date);
  const job: SuggestionJob =
    previous?.job.status === 'running' || previous?.job.id === data.requestId
      ? previous.job
      : {
          id: data.requestId,
          date: data.date,
          status: 'running',
          startedAt: Date.now(),
          message: null,
        };
  sessionStorage.setItem(
    jobKey(data.date),
    JSON.stringify({ job, entries: data.entries }),
  );
  if (new URLSearchParams(location.search).has('job-network')) {
    await request('/fixture-suggestion-start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
  }
  return job;
};
export const suggestionStatusFn = async ({
  data,
  fetch: request,
}: FixtureRequest<{
  readonly date: LocalDate;
  readonly requestId: string | null;
}>): Promise<SuggestionJob | null> => {
  const stored = storedJob(data.date);
  if (
    stored === null ||
    (data.requestId === null && stored.job.status !== 'running')
  ) {
    return null;
  }
  if (stored.job.status !== 'running') {
    return stored.job;
  }
  let status: 'running' | 'succeeded' | 'failed' = 'succeeded';
  if (new URLSearchParams(location.search).has('job-network')) {
    const response = await request('/fixture-suggestion-status');
    ({ status } = (await response.json()) as {
      status: 'running' | 'succeeded' | 'failed';
    });
  }
  if (status === 'succeeded') {
    await changePlanningFn({
      data: {
        date: data.date,
        change: { action: 'suggest', entries: stored.entries, basedOn: null },
      },
      fetch: request,
    });
  }
  const job = {
    ...stored.job,
    status,
    message:
      status === 'failed'
        ? 'Choosing an outfit timed out. Your current outfit is unchanged. Try again.'
        : null,
  };
  sessionStorage.setItem(jobKey(data.date), JSON.stringify({ ...stored, job }));
  return job;
};
export const planningFn = ({
  data,
}: FixtureRequest<{ readonly date: LocalDate | null }>) =>
  Promise.resolve(
    structuredClone(planningFixture(data.date ?? demoProposal.today)),
  );
