import { useQuery } from '@tanstack/react-query';
import { useRouter } from '@tanstack/react-router';
import { useEffect, useRef } from 'react';
import { wardrobeDayFn } from '../services/settings-fns.ts';

const checkInterval = 60_000;

/**
 * Reloads the open page's data when a new day has begun where the wardrobe
 * stands, because pages name days relative to the day they were loaded on. It
 * asks the server for the day first, so a phone that wakes without a connection
 * keeps its page instead of showing a failed reload.
 */
export const useNewDayRefresh = () => {
  const router = useRouter();
  // biome-ignore lint/plugin: a failed check is repeated, and until then the page stays as it is.
  const day = useQuery({
    queryKey: ['wardrobe-day'],
    queryFn: () => wardrobeDayFn(),
    refetchInterval: checkInterval,
    refetchOnWindowFocus: 'always',
  });
  const loadedDayRef = useRef(day.data);
  useEffect(() => {
    if (day.data === undefined || day.data === loadedDayRef.current) {
      return;
    }
    const first = loadedDayRef.current === undefined;
    loadedDayRef.current = day.data;
    if (!first) {
      router.invalidate().catch(() => undefined);
    }
  }, [day.data, router]);
};
