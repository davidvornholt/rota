import { useNewDay } from '#/shared/time/use-new-day.ts';
import type { PlanningController } from './use-planning.ts';

/**
 * Follows the day on the planning page. Once the page's own day has passed,
 * the new day replaces the page and what is unsaved on it, so that waits until
 * nothing is. Tomorrow's page stays the same page when its day comes.
 */
export const usePassedDay = (
  { view, busy, planSave, note }: PlanningController,
  other: { readonly pending: boolean; readonly unsaved: boolean },
) => {
  const working = busy || planSave.saving || other.pending;
  const unsaved = planSave.failed || note.unsaved || other.unsaved;
  const newDay = useNewDay(
    view.actualToday,
    (today) => today <= view.day.today || !(working || unsaved),
  );
  const passed = newDay !== null && newDay > view.day.today;
  return { passed, holdsUnsaved: passed && unsaved && !working };
};
