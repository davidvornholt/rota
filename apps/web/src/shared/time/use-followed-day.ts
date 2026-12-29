import { useState } from 'react';
import type { LocalDate } from './local-date.ts';
import { todayFn } from './today-fn.ts';
import { useNewDay } from './use-new-day.ts';

/** What the route loaded, until `follow` replaces it or the route loads again. */
export const useFollowed = <Data>(loaded: Data) => {
  const [followed, setFollowed] = useState({ loaded, data: loaded, times: 0 });
  return {
    data: followed.loaded === loaded ? followed.data : loaded,
    /** How often the page has been replaced, for a key that starts it afresh. */
    times: followed.times,
    follow: (data: Data) =>
      setFollowed(({ times }) => ({ loaded, data, times: times + 1 })),
  };
};

/** A page's data, replaced by the new day's on a page left open overnight. */
export const useFollowedDay = <Data extends { readonly today: LocalDate }>(
  loaded: Data,
  options: {
    readonly page: string;
    readonly load: (signal: AbortSignal) => Promise<Data>;
    readonly holds?: () => boolean;
  },
): Data => {
  const { data, follow } = useFollowed(loaded);
  useNewDay({
    ...options,
    today: data.today,
    load: async (signal) =>
      (await todayFn({ signal })) === data.today ? null : options.load(signal),
    onNewDay: follow,
  });
  return data;
};
