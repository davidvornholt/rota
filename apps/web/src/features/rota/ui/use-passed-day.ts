import { useState } from 'react';
import { useNewDay } from '#/shared/time/use-new-day.ts';
import type { PlanningView } from '../schemas/planning-view.ts';
import { newDayPlanningFn } from '../services/planning-fns.ts';
import { planningPage } from './planning-page-key.ts';
import type { PlanningController } from './use-planning.ts';

/**
 * Opens the new day's plan on a planning page left open overnight. It replaces
 * the page, so unsaved work holds it until the wearer opens today themselves.
 */
export const usePassedDay = (
  { view, entries, busy, planSave, note }: PlanningController,
  other: { readonly pending: boolean; readonly unsaved: boolean },
  onOpen: (today: PlanningView) => void,
) => {
  const [discarded, setDiscarded] = useState<string | null>(null);
  const working = busy || planSave.saving || other.pending;
  const unsaved = planSave.failed || note.unsaved || other.unsaved;
  // Only what was there when the wearer asked for today is given up, not what
  // they add while it loads.
  const work = JSON.stringify([note.text, entries, other.unsaved]);
  const discarding = discarded === work;
  const { next, checking, failed, checkAgain, isSameDay } = useNewDay({
    page: planningPage,
    today: view.actualToday,
    load: (signal) =>
      newDayPlanningFn({ data: { date: view.actualToday }, signal }),
    holds: () => working || (unsaved && !discarding),
    onNewDay: onOpen,
  });
  return {
    today: next?.actualToday ?? null,
    held: next !== null && unsaved && !working,
    opening: discarding && checking,
    failed: discarding && !checking && failed,
    openToday: () => {
      setDiscarded(work);
      checkAgain();
    },
    isSameDay,
  };
};
export type PassedDay = ReturnType<typeof usePassedDay>;
