import { createFileRoute, redirect } from '@tanstack/react-router';
import { z } from 'zod';
import type { PlanningView } from '#/features/rota/schemas/planning-view.ts';
import { openPlanningFn } from '#/features/rota/services/planning-fns.ts';
import { TodayPage } from '#/features/rota/ui/today-page.tsx';
import { addDays, isLocalDate } from '#/shared/time/local-date.ts';
import { useFollowed } from '#/shared/time/use-followed-day.ts';
import { pageTitle } from '#/shared/ui/page-title.ts';

const searchSchema = z.object({
  date: z.union([z.enum(['today', 'tomorrow']), z.iso.date()]).optional(),
  garment: z.string().optional(),
  outfit: z.string().optional(),
});
const TodayRoute = () => {
  const loaded = Route.useLoaderData();
  const search = Route.useSearch();
  const { data: initial, times, follow } = useFollowed<PlanningView>(loaded);
  // The address stays the same after the swap, but its garment and outfit were
  // meant for the page before.
  const seed = times === 0 ? search : {};
  return (
    <TodayPage
      key={`${initial.day.today}-${initial.actualToday}-${times}`}
      initial={initial}
      seed={seed.garment}
      savedOutfitId={seed.outfit}
      onNewDay={follow}
    />
  );
};
export const Route = createFileRoute('/_app/')({
  validateSearch: searchSchema,
  loaderDeps: ({ search }) => search,
  loader: async ({ deps }) => {
    const view = await openPlanningFn({ data: { day: deps.date ?? null } });
    const opened = view.day.today;
    if (deps.date !== undefined && deps.date !== opened) {
      // A passed day takes its garment or outfit with it, because opening
      // today with them would save them over today's plan.
      throw redirect({
        to: '/',
        search: isLocalDate(deps.date) ? {} : { ...deps, date: opened },
      });
    }
    if (
      deps.date === undefined &&
      (deps.garment !== undefined || deps.outfit !== undefined)
    ) {
      throw redirect({
        to: '/',
        search: {
          ...deps,
          date:
            view.day.worn === null
              ? view.actualToday
              : addDays(view.actualToday, 1),
        },
      });
    }
    return view;
  },
  component: TodayRoute,
  head: () => ({ meta: [{ title: pageTitle('Outfit') }] }),
});
