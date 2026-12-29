import { createFileRoute, notFound } from '@tanstack/react-router';

import { garmentFn } from '#/features/garments/services/garments-fns.ts';
import { GarmentDetailPage } from '#/features/garments/ui/garment-detail-page.tsx';
import { readSettingsFn } from '#/features/settings/services/settings-fns.ts';
import { todayFn } from '#/shared/time/today-fn.ts';
import { useFollowedDay } from '#/shared/time/use-followed-day.ts';
import { pageTitle } from '#/shared/ui/page-title.ts';

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

const loadGarment = async (id: string, signal?: AbortSignal) => {
  const [garment, settings, today] = await Promise.all([
    garmentFn({ data: { id }, signal }).catch(() => {
      throw notFound();
    }),
    readSettingsFn({ signal }),
    todayFn({ signal }),
  ]);
  return { garment, settings, today };
};

const GarmentRoute = () => {
  const { garmentId } = Route.useParams();
  const { garment, settings } = useFollowedDay(Route.useLoaderData(), {
    page: `garment-${garmentId}`,
    load: (signal) => loadGarment(garmentId, signal),
  });
  return (
    <GarmentDetailPage
      categoryBudgets={settings.categoryBudgets}
      initial={garment}
      key={garment.id}
    />
  );
};

export const Route = createFileRoute('/_app/wardrobe/$garmentId')({
  loader: async ({ params }) => {
    if (!uuidPattern.test(params.garmentId)) {
      throw notFound();
    }
    return await loadGarment(params.garmentId);
  },
  component: GarmentRoute,
  head: ({ loaderData }) => ({
    meta: [{ title: pageTitle(loaderData?.garment.name ?? 'Garment') }],
  }),
});
