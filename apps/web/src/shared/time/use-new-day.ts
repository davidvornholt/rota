import { useQuery } from '@tanstack/react-query';
import { useEffect, useEffectEvent } from 'react';
import type { LocalDate } from './local-date.ts';

const dayCheckInterval = 60_000;

/**
 * Asks for the new day's data once the day is no longer `today`, which a page
 * left open overnight needs, and hands it to `onNewDay` when nothing holds the
 * page. `load` answers null while the day is the same.
 *
 * It doesn't reload the route, because a failed reload would replace the page
 * with an error on a phone that wakes without a connection, and a finished one
 * would drop what was typed in the meantime.
 */
export const useNewDay = <Data>({
  page,
  today,
  load,
  holds = () => false,
  onNewDay,
}: {
  /** Tells apart pages that load different data. */
  readonly page: string;
  readonly today: LocalDate;
  readonly load: (signal: AbortSignal) => Promise<Data | null>;
  /** Whether showing the new day's data now would lose something. */
  readonly holds?: (next: Data) => boolean;
  readonly onNewDay: (data: Data) => void;
}) => {
  // biome-ignore lint/plugin: a failed check is repeated, and until then the page stays as it is.
  const check = useQuery({
    queryKey: ['new-day', page, today],
    queryFn: ({ signal }) => load(signal),
    refetchInterval: dayCheckInterval,
    refetchOnWindowFocus: 'always',
    // An answer from an earlier visit could bring back data older than what
    // was saved since, so leaving the page drops it and cancels the request.
    gcTime: 0,
  });
  const next = check.data ?? null;
  const held = next !== null && holds(next);
  // A check under way, as after waking, may bring newer data.
  const ready = next !== null && !held && !check.isFetching;
  const show = useEffectEvent(onNewDay);
  useEffect(() => {
    if (ready && next !== null) {
      show(next);
    }
  }, [next, ready]);
  return {
    /** The new day's data while the page is held. */
    heldBack: held ? next : null,
    isSameDay: async () => {
      const { isSuccess, data } = await check.refetch();
      return isSuccess && data === null;
    },
  };
};
