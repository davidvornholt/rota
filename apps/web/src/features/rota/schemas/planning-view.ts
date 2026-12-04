import type { GarmentView } from '#/shared/data/garment-view.ts';
import type { DayPlan, SavedOutfit } from '#/shared/data/outfit.ts';
import type { LocalDate } from '#/shared/time/local-date.ts';
import type { TodayView } from './today-view.ts';
export type PlanningView = {
  readonly day: TodayView;
  readonly actualToday: LocalDate;
  readonly plan: DayPlan;
  readonly cleanTop: boolean;
  /** Yesterday's outermost upper-body piece, which Rota keeps out of today's upper body. */
  readonly yesterdaysOuter: string | null;
  readonly laundryDays: number;
  readonly laundry: ReadonlyArray<GarmentView>;
  readonly wardrobe: ReadonlyArray<GarmentView>;
  readonly outfits: ReadonlyArray<SavedOutfit>;
  readonly warnings: ReadonlyArray<string>;
};
