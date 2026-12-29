import { createFileRoute } from '@tanstack/react-router';

import { wardrobeFn } from '#/features/garments/services/garments-fns.ts';
import { WardrobePage } from '#/features/garments/ui/wardrobe-page.tsx';
import { readSettingsFn } from '#/features/settings/services/settings-fns.ts';
import { useFollowedDay } from '#/shared/time/use-followed-day.ts';
import { pageTitle } from '#/shared/ui/page-title.ts';

const loadWardrobe = async (signal?: AbortSignal) => {
  const [wardrobe, settings] = await Promise.all([
    wardrobeFn({ signal }),
    readSettingsFn({ signal }),
  ]);
  return { today: wardrobe.today, wardrobe, settings };
};

const WardrobeRoute = () => {
  const { wardrobe, settings } = useFollowedDay(Route.useLoaderData(), {
    page: 'wardrobe',
    load: loadWardrobe,
  });
  return (
    <WardrobePage categoryBudgets={settings.categoryBudgets} view={wardrobe} />
  );
};

export const Route = createFileRoute('/_app/wardrobe/')({
  loader: () => loadWardrobe(),
  component: WardrobeRoute,
  head: () => ({ meta: [{ title: pageTitle('Wardrobe') }] }),
});
