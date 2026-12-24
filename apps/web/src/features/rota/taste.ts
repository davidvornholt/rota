/**
 * The wearer's taste as the wear log and past proposals show it: how often
 * each garment was worn lately, and how often the wearer wore something else
 * when Rota suggested it. The proposal shows both to Claude, so it leans
 * towards what the wearer picks without ruling any garment out.
 */

import type { Garment } from '#/shared/data/garment.ts';
import { type Slot, separateSlots } from '#/shared/data/garment-types.ts';
import type { Proposal } from '#/shared/data/proposal-repository.ts';
import type { WearEntry } from '#/shared/data/wear-log-repository.ts';
import {
  addDays,
  daysBetween,
  type LocalDate,
  todayIn,
} from '#/shared/time/local-date.ts';

/** How far back taste is read: a season, long enough to show habits rather than a week's weather. */
export const tasteWindowDays = 90;

export type Taste = {
  /** Days the garment was worn within the window. */
  readonly wornDays: number;
  /** Days the window covers for this garment: the whole window, or the days since it was added. */
  readonly windowDays: number;
  /**
   * Days with a recorded outfit on which Rota chose the garment itself, not
   * as yesterday's garment continuing or as a garment the wearer kept, and
   * the record shows whether the wearer took it: see `suggestionDecided`.
   */
  readonly suggestedDays: number;
  /** Of those days, the ones on which the wearer wore it. */
  readonly takenDays: number;
};

export type TasteInput = {
  readonly today: LocalDate;
  readonly timeZone: string;
  readonly log: ReadonlyArray<WearEntry>;
  readonly proposals: ReadonlyArray<Proposal>;
  readonly garments: ReadonlyArray<Garment>;
};

const idsByDate = <T>(
  rows: ReadonlyArray<T>,
  dateOf: (row: T) => LocalDate,
  idsOf: (row: T) => ReadonlyArray<string>,
): ReadonlyMap<LocalDate, ReadonlySet<string>> => {
  const byDate = new Map<LocalDate, Set<string>>();
  for (const row of rows) {
    const ids = byDate.get(dateOf(row)) ?? new Set<string>();
    for (const id of idsOf(row)) {
      ids.add(id);
    }
    byDate.set(dateOf(row), ids);
  }
  return byDate;
};

// The places every outfit fills that a slot takes. A dress takes both.
const requiredPlaces = (slot: Slot): ReadonlyArray<Slot> => {
  if (slot === 'dress') {
    return separateSlots;
  }
  return separateSlots.includes(slot) ? [slot] : [];
};

/**
 * Whether a day's record shows if the wearer took a piece Rota suggested. A
 * day filled in through catch-up shows nothing, because Rota suggests every
 * morning whether or not the wearer looks. Otherwise a record that holds the
 * piece shows it was taken. Every outfit has a top and a bottom, or a dress in
 * their place, so a record with nothing in the place a missing piece takes
 * shows only that the wearer didn't record that place. A slot no outfit needs,
 * such as a hat, is decided by any record.
 */
export const suggestionDecided = (
  record: ReadonlyArray<WearEntry>,
): ((piece: {
  readonly garmentId: string;
  readonly slot: Slot;
}) => boolean) => {
  if (
    record.length === 0 ||
    record.some((entry) => entry.source === 'backfill')
  ) {
    return () => false;
  }
  const worn = new Set(record.map((entry) => entry.garmentId));
  const filled = new Set(record.flatMap((entry) => requiredPlaces(entry.slot)));
  return ({ garmentId, slot }) => {
    const places = requiredPlaces(slot);
    return (
      worn.has(garmentId) ||
      places.length === 0 ||
      places.some((place) => filled.has(place))
    );
  };
};

/** Each garment's taste over the window that ends yesterday. */
export const tasteFrom = (input: TasteInput): ReadonlyMap<string, Taste> => {
  const from = addDays(input.today, -tasteWindowDays);
  const inWindow = (date: LocalDate) => date >= from && date < input.today;
  const recorded = input.log.filter((entry) => inWindow(entry.wornOn));
  const worn = idsByDate(
    recorded,
    (entry) => entry.wornOn,
    (entry) => [entry.garmentId],
  );
  const suggested = idsByDate(
    input.proposals.filter((proposal) => inWindow(proposal.forDate)),
    (proposal) => proposal.forDate,
    (proposal) => {
      const decided = suggestionDecided(
        recorded.filter((entry) => entry.wornOn === proposal.forDate),
      );
      return proposal.payload.items
        .filter((item) => !(item.continued || item.pinned) && decided(item))
        .map((item) => item.garmentId);
    },
  );
  const daysWith = (
    byDate: ReadonlyMap<LocalDate, ReadonlySet<string>>,
    garmentId: string,
  ) => [...byDate].filter(([, ids]) => ids.has(garmentId)).map(([day]) => day);

  return new Map(
    input.garments.map((garment) => {
      const wornOn = daysWith(worn, garment.id);
      const added = todayIn(input.timeZone, garment.createdAt);
      // Wear can be recorded for days before the garment was added, even
      // before the window, so its window starts at whichever came first.
      const recordedOn = input.log
        .filter(
          (entry) =>
            entry.garmentId === garment.id && entry.wornOn < input.today,
        )
        .map((entry) => entry.wornOn);
      const since =
        [added, ...recordedOn].sort((left, right) =>
          left < right ? -1 : 1,
        )[0] ?? added;
      const suggestedOn = daysWith(suggested, garment.id);
      return [
        garment.id,
        {
          wornDays: wornOn.length,
          windowDays: Math.max(
            0,
            Math.min(tasteWindowDays, daysBetween(since, input.today)),
          ),
          suggestedDays: suggestedOn.length,
          takenDays: suggestedOn.filter((day) => worn.get(day)?.has(garment.id))
            .length,
        },
      ];
    }),
  );
};
