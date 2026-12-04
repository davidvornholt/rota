/**
 * The rotation engine: everything about what to wear that does not need a
 * model. It reads the wear log, identifies continuing garments, and offers
 * available alternatives. Weather and outfit suitability belong to Claude.
 */

import type { Garment } from '#/shared/data/garment.ts';
import { availableToWear, garmentCare } from '#/shared/data/garment-care.ts';
import {
  effectiveWearBudget,
  hasWearBudget,
  outermostSlot,
  type Slot,
  slotOrder,
  torsoSlots,
  upperBodySlots,
} from '#/shared/data/garment-types.ts';
import type { WearEntry } from '#/shared/data/wear-log-repository.ts';
import {
  addDays,
  daysBetween,
  type LocalDate,
} from '#/shared/time/local-date.ts';

export type Outfit = Partial<Readonly<Record<Slot, string>>>;

/** The garment per slot worn on one day, from the log. */
export const outfitOn = (
  log: ReadonlyArray<WearEntry>,
  date: LocalDate,
): Outfit => {
  const outfit: Partial<Record<Slot, string>> = {};
  for (const entry of log) {
    if (entry.wornOn === date) {
      outfit[entry.slot] = entry.garmentId;
    }
  }
  return outfit;
};

/** The outermost upper-body piece worn on a day, the one others saw. */
export const outermostOn = (
  log: ReadonlyArray<WearEntry>,
  date: LocalDate,
): string | undefined => {
  const outfit = outfitOn(log, date);
  const outer = outermostSlot(
    slotOrder.filter((slot) => outfit[slot] !== undefined),
  );
  return outer === undefined ? undefined : outfit[outer];
};

const distinctDaysBefore = (
  log: ReadonlyArray<WearEntry>,
  date: LocalDate,
): ReadonlyArray<LocalDate> =>
  [
    ...new Set(
      log.filter((entry) => entry.wornOn < date).map((entry) => entry.wornOn),
    ),
  ].sort((left, right) => (left < right ? 1 : -1));

/**
 * An unlogged day or two does not end a rotation: you wore the trousers, you
 * just did not say so. A longer silence does — after a week away nothing from
 * before it is "still on".
 */
export const maximumGapDays = 3;

/** The most recent logged day before `date`, if it is recent enough to still be in rotation. */
export const previousLoggedDay = (
  log: ReadonlyArray<WearEntry>,
  date: LocalDate,
): LocalDate | undefined => {
  const [latest] = distinctDaysBefore(log, date);
  return latest !== undefined && daysBetween(latest, date) <= maximumGapDays
    ? latest
    : undefined;
};

/** Days since the garment was last worn before `date`; null if never. */
export const daysSinceWorn = (
  log: ReadonlyArray<WearEntry>,
  garmentId: string,
  date: LocalDate,
): number | null => {
  let latest: LocalDate | undefined;
  for (const entry of log) {
    if (
      entry.garmentId === garmentId &&
      entry.wornOn < date &&
      (latest === undefined || entry.wornOn > latest)
    ) {
      latest = entry.wornOn;
    }
  }
  return latest === undefined ? null : daysBetween(latest, date);
};

export type RotationSettings = {
  readonly laundryDays: number;
  readonly cooldownDays: number;
  readonly categoryBudgets: Readonly<Record<string, number>>;
};

export type Continuation = {
  readonly slot: Slot;
  readonly garment: Garment;
  /** Which day of the budget today would be. */
  readonly dayOfBudget: number;
  readonly budget: number;
};

export type RotationInput = {
  readonly today: LocalDate;
  readonly cleanTop: boolean;
  readonly log: ReadonlyArray<WearEntry>;
  readonly garments: ReadonlyArray<Garment>;
  readonly settings: RotationSettings;
  /** Garments this proposal must not use (today's rejections). */
  readonly excluded: ReadonlySet<string>;
};

const activeById = (garments: ReadonlyArray<Garment>) =>
  new Map(
    garments
      .filter((garment) => garment.status === 'active')
      .map((garment) => [garment.id, garment] as const),
  );

/** Yesterday's garments below the waist that still have budget left and are not excluded. */
export const continuations = (
  input: RotationInput,
): ReadonlyArray<Continuation> => {
  const previous = previousLoggedDay(input.log, input.today);
  if (previous === undefined) {
    return [];
  }
  const active = activeById(input.garments);
  const outfit = outfitOn(input.log, previous);
  return slotOrder.flatMap((slot) => {
    const id = outfit[slot];
    const garment = id === undefined ? undefined : active.get(id);
    if (
      upperBodySlots.has(slot) ||
      garment === undefined ||
      !hasWearBudget(garment) ||
      input.excluded.has(garment.id) ||
      !availableToWear(garment, input.log, input.today, input.settings)
    ) {
      return [];
    }
    const budget = effectiveWearBudget(garment, input.settings.categoryBudgets);
    const worn = garmentCare(
      garment,
      input.log,
      input.today,
      input.settings,
    ).wearsSinceWash;
    if (worn >= budget) {
      return [];
    }
    return [
      {
        slot,
        garment,
        dayOfBudget: worn + 1,
        budget,
      },
    ];
  });
};

export type Candidate = {
  readonly garment: Garment;
  readonly wearsSinceWash: number;
  /** Wears allowed between washes. */
  readonly budget: number;
  readonly daysSinceWorn: number | null;
  /** Worn more recently than the cooldown allows; offered only when nothing else is. */
  readonly inCooldown: boolean;
};

const compareCandidates = (left: Candidate, right: Candidate): number => {
  if (left.inCooldown !== right.inCooldown) {
    return left.inCooldown ? 1 : -1;
  }
  const leftRest = left.daysSinceWorn ?? Number.POSITIVE_INFINITY;
  const rightRest = right.daysSinceWorn ?? Number.POSITIVE_INFINITY;
  return rightRest - leftRest;
};

/** Available garments for a slot, rested and partly worn first; cooldown is a fallback when none are rested. */
export const candidatesFor = (
  input: RotationInput,
  slot: Slot,
  alreadyChosen: ReadonlySet<string>,
): ReadonlyArray<Candidate> => {
  const all = input.garments.flatMap((garment): ReadonlyArray<Candidate> => {
    if (
      !availableToWear(garment, input.log, input.today, input.settings) ||
      (torsoSlots.has(slot) &&
        input.cleanTop &&
        garmentCare(garment, input.log, input.today, input.settings)
          .wearsSinceWash > 0) ||
      !garment.slots.includes(slot) ||
      input.excluded.has(garment.id) ||
      alreadyChosen.has(garment.id)
    ) {
      return [];
    }
    const rest = daysSinceWorn(input.log, garment.id, input.today);
    return [
      {
        garment,
        wearsSinceWash: garmentCare(
          garment,
          input.log,
          input.today,
          input.settings,
        ).wearsSinceWash,
        budget: effectiveWearBudget(garment, input.settings.categoryBudgets),
        daysSinceWorn: rest,
        inCooldown:
          hasWearBudget(garment) &&
          rest !== null &&
          rest < input.settings.cooldownDays,
      },
    ];
  });
  // Others see the outermost upper-body piece, so yesterday's is not offered
  // in any upper-body slot today. A piece worn under it may come back, such as
  // yesterday's shirt under another jumper. Manual picks may override this.
  const yesterdaysOuter = outermostOn(input.log, addDays(input.today, -1));
  const varied = upperBodySlots.has(slot)
    ? all.filter((candidate) => candidate.garment.id !== yesterdaysOuter)
    : all;
  const rested = varied.filter((candidate) => !candidate.inCooldown);
  // Keep partly worn bottoms, and partly worn tops and dresses between
  // clean-top days, on offer during the style cooldown so they are worn up to
  // their allowance before washing. Rest does not mean washing, so they are
  // not marked as a cooldown fallback.
  const reusable =
    slot === 'bottom' || (torsoSlots.has(slot) && !input.cleanTop)
      ? varied
          .filter((candidate) => candidate.wearsSinceWash > 0)
          .map((candidate) => ({ ...candidate, inCooldown: false }))
      : [];
  const pool = new Map(
    [...(rested.length > 0 ? rested : varied), ...reusable].map((candidate) => [
      candidate.garment.id,
      candidate,
    ]),
  );
  return [...pool.values()].sort(compareCandidates);
};
