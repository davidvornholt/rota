import type { GarmentView } from '#/shared/data/garment-view.ts';
import {
  addDays,
  formatRecentDay,
  type LocalDate,
} from '#/shared/time/local-date.ts';

const recentReturnDays = 7;

const wearsLeft = (garment: GarmentView) =>
  garment.effectiveBudget - garment.wearsSinceWash;

/**
 * Worn but not yet washed, the longest rested first, because the list is read
 * to choose a piece to wear again. Pieces last worn on the same day put the
 * one closest to its wash first.
 */
export const wornSinceWashing = (
  garments: ReadonlyArray<GarmentView>,
): ReadonlyArray<GarmentView> =>
  garments
    .filter((garment) => !garment.inLaundry && garment.wearsSinceWash > 0)
    .sort(
      (left, right) =>
        (left.lastWornOn ?? '').localeCompare(right.lastWornOn ?? '') ||
        wearsLeft(left) - wearsLeft(right),
    );

/**
 * Such as `3 of 4 wears since 15 Nov · last worn Friday`: the wears since the
 * last wash and when they began, so three wears in three days reads apart from
 * three over three weeks. The start is left out when it is the last-worn day.
 */
export const wearsStatus = (garment: GarmentView, today: LocalDate): string => {
  const first = garment.firstWearSinceWash;
  const wears = `${garment.wearsSinceWash} of ${garment.effectiveBudget} wears${
    first === null || first === garment.lastWornOn
      ? ''
      : ` since ${formatRecentDay(first, today)}`
  }`;
  return garment.lastWornOn === null
    ? wears
    : `${wears} · last worn ${formatRecentDay(garment.lastWornOn, today)}`;
};

/**
 * Pieces Rota counted as back from the wash in the last week, unworn since,
 * so a piece that is still in the basket can be held back.
 */
export const backFromLaundry = (
  garments: ReadonlyArray<GarmentView>,
  today: LocalDate,
): ReadonlyArray<GarmentView & { readonly assumedCleanOn: LocalDate }> =>
  garments.filter(
    (
      garment,
    ): garment is GarmentView & { readonly assumedCleanOn: LocalDate } =>
      !garment.inLaundry &&
      garment.wearsSinceWash === 0 &&
      garment.assumedCleanOn !== null &&
      garment.assumedCleanOn >= addDays(today, -recentReturnDays),
  );
