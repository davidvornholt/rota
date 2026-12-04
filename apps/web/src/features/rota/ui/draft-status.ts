import {
  hasWearBudget,
  isCompleteOutfit,
  torsoSlots,
  upperBodySlots,
} from '#/shared/data/garment-types.ts';
import type { GarmentView } from '#/shared/data/garment-view.ts';
import type { OutfitEntry } from '#/shared/data/wear-log-repository.ts';
import type { PlanningView } from '../schemas/planning-view.ts';
import type { PlanningController } from './use-planning.ts';

export const completeOutfit = (entries: ReadonlyArray<OutfitEntry>): boolean =>
  isCompleteOutfit(entries.map((entry) => entry.slot));
/** What to point out about one piece of a draft outfit. */
export const concernFor = (
  slot: OutfitEntry['slot'],
  garment: Pick<
    GarmentView,
    'id' | 'name' | 'category' | 'wearsSinceWash' | 'effectiveBudget'
  >,
  {
    cleanTop,
    yesterdaysOuter,
  }: Pick<PlanningView, 'cleanTop' | 'yesterdaysOuter'>,
): ReadonlyArray<string> => {
  if (
    hasWearBudget(garment) &&
    garment.wearsSinceWash >= garment.effectiveBudget
  ) {
    return [`${garment.name} is ready to wash.`];
  }
  if (torsoSlots.has(slot) && cleanTop && garment.wearsSinceWash > 0) {
    return [`${garment.name} has been worn since washing.`];
  }
  // Matches Rota's own rule: yesterday's outer layer, the one others saw, is
  // not worn again above the waist today, but a shirt worn under it may be.
  if (upperBodySlots.has(slot) && garment.id === yesterdaysOuter) {
    return [`${garment.name} was worn yesterday.`];
  }
  return [];
};
const availabilityMessage = (
  selected: ReadonlyArray<GarmentView>,
  expected: number,
  actual: ReadonlyArray<GarmentView>,
): string | null => {
  if (selected.length !== expected) {
    return 'A saved piece is no longer available. Choose a replacement.';
  }
  if (
    selected.some(
      (garment) =>
        garment.inLaundry &&
        !actual.find((item) => item.id === garment.id)?.inLaundry,
    )
  ) {
    return 'A piece will need washing after today’s planned wear. Choose another for tomorrow.';
  }
  return selected.some((garment) => garment.inLaundry)
    ? 'A piece is in the laundry. Choose another, or mark it back clean in Laundry.'
    : null;
};

export const draftStatus = ({
  view,
  entries,
  pinned,
  busy,
  suggesting,
}: PlanningController) => {
  const tomorrow = view.day.today > view.actualToday;
  const selected = entries.flatMap((entry) => {
    const garment = view.wardrobe.find((item) => item.id === entry.garmentId);
    return garment === undefined ? [] : [{ ...entry, garment }];
  });
  const unavailableMessage = availabilityMessage(
    selected.map(({ garment }) => garment),
    entries.length,
    view.laundry,
  );
  const unavailable = unavailableMessage !== null;
  const concerns = unavailable
    ? []
    : selected.flatMap(({ slot, garment }) => concernFor(slot, garment, view));
  let suggestLabel = 'Suggest another';
  if (pinned.length > 0) {
    suggestLabel = 'Suggest around kept pieces';
  }
  if (entries.length === 0) {
    suggestLabel = 'Suggest an outfit';
  }
  if (busy) {
    suggestLabel = suggesting ? 'Choosing an outfit …' : 'Saving …';
  }
  return {
    tomorrow,
    complete: completeOutfit(entries),
    unavailable,
    unavailableMessage,
    concerns,
    suggestLabel,
  };
};
