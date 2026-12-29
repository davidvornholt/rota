import { useNewDay } from '#/shared/time/use-new-day.ts';
import type { PlanningView } from '../schemas/planning-view.ts';
import { newDayPlanningFn } from '../services/planning-fns.ts';
import type { PlanningController } from './use-planning.ts';

/**
 * Opens the new day's plan on a planning page left open overnight. Unsaved
 * work holds a page whose day has passed until the wearer opens today
 * themselves. Tomorrow's page keeps it, because it becomes today's.
 */
export const usePassedDay = (
  { view, busy, planSave, note }: PlanningController,
  other: { readonly pending: boolean; readonly unsaved: boolean },
  onOpen: (today: PlanningView) => void,
) => {
  const working = busy || planSave.saving || other.pending;
  const unsaved = planSave.failed || note.unsaved || other.unsaved;
  const { heldBack, isSameDay } = useNewDay({
    page: 'planning',
    today: view.actualToday,
    load: (signal) =>
      newDayPlanningFn({ data: { date: view.actualToday }, signal }),
    holds: (next) => working || (unsaved && next.day.today !== view.day.today),
    onNewDay: onOpen,
  });
  return { heldBack: working ? null : heldBack, isSameDay };
};
