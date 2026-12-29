import { createFileRoute, redirect } from '@tanstack/react-router';
import { z } from 'zod';
import { openPlanningFn } from '#/features/rota/services/planning-fns.ts';
import { TodayPage } from '#/features/rota/ui/today-page.tsx';
import { addDays, isLocalDate } from '#/shared/time/local-date.ts';
import { pageTitle } from '#/shared/ui/page-title.ts';

const searchSchema = z.object({
  date: z.union([z.enum(['today', 'tomorrow']), z.iso.date()]).optional(),
  garment: z.string().optional(),
  outfit: z.string().optional(),
});
const TodayRoute = () => {
  const initial = Route.useLoaderData();
  const search = Route.useSearch();
  return (
    <TodayPage
      key={initial.day.today}
      initial={initial}
      seed={search.garment}
      savedOutfitId={search.outfit}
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
