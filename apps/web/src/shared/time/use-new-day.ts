import { useQuery } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { useEffect } from 'react';
import type { LocalDate } from './local-date.ts';
import { todayFn } from './today-fn.ts';

const dayCheckInterval = 60_000;

/**
 * Follows the day on a page left open overnight: once `shown` is no longer
 * today, reloads the page's data, unless `mayReload` says the reload would
 * lose something. Returns the new day until the page shows it.
 *
 * It asks for the day first because a reload that fails, as on a phone that
 * wakes without a connection, replaces the page with an error.
 */
export const useNewDay = (
  shown: LocalDate,
  mayReload: (newDay: LocalDate) => boolean = () => true,
): LocalDate | null => {
  const router = useRouter();
  // biome-ignore lint/plugin: a failed check is repeated, and until then the page stays as it is.
  const check = useQuery({
    queryKey: ['today', shown],
    queryFn: ({ signal }) => todayFn({ signal }),
    refetchInterval: dayCheckInterval,
    refetchOnWindowFocus: 'always',
    gcTime: 0,
  });
  const newDay =
    check.data === undefined || check.data === shown ? null : check.data;
  // Changes with every check, so a reload that got lost is tried again.
  const reloadFor =
    newDay !== null && mayReload(newDay) ? check.dataUpdatedAt : null;
  useEffect(() => {
    if (reloadFor !== null) {
      router.invalidate().catch(() => undefined);
    }
  }, [reloadFor, router]);
  return newDay;
};
