import { useState } from 'react';
import { useNewDay } from '#/shared/time/use-new-day.ts';
import type { PlanningView } from '../schemas/planning-view.ts';
import { newDayPlanningFn } from '../services/planning-fns.ts';
import type { PlanningController } from './use-planning.ts';

/**
 * Opens the new day's plan on a planning page left open overnight. It replaces
 * the page, so unsaved work holds it until the wearer opens today themselves.
 */
export const usePassedDay = (
  { view, busy, planSave, note }: PlanningController,
  other: { readonly pending: boolean; readonly unsaved: boolean },
  onOpen: (today: PlanningView) => void,
) => {
  const [discarding, setDiscarding] = useState(false);
  const working = busy || planSave.saving || other.pending;
  const unsaved = planSave.failed || note.unsaved || other.unsaved;
  const { heldBack, isSameDay } = useNewDay({
    page: 'planning',
    today: view.actualToday,
    load: (signal) =>
      newDayPlanningFn({ data: { date: view.actualToday }, signal }),
    holds: () => working || (unsaved && !discarding),
    onNewDay: onOpen,
  });
  return {
    today: working || heldBack === null ? null : heldBack.actualToday,
    openToday: () => setDiscarding(true),
    isSameDay,
  };
};
