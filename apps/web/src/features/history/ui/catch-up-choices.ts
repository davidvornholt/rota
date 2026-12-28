/** The catch-up page's picks, and the blank days, oldest first, with what to write from them. */

import type { LocalDate } from '#/shared/time/local-date.ts';
import { type Choice, type DayEntries, entriesOf } from './day-choice.ts';

/** One choice per blank day, oldest first. */
export type Choices = ReadonlyArray<Choice>;

/** What the wearer picked, by day, so it stays with its day when the blank days change. */
export type Picks = Readonly<Record<LocalDate, Choice>>;

export const choicesFor = (
  dates: ReadonlyArray<LocalDate>,
  picks: Picks,
): Choices => dates.map((date) => picks[date] ?? {});

/** What the day at `index` copies with "same as the day before": the previous day's picks, or the last logged outfit for the first day. */
export const dayBefore = (
  choices: Choices,
  index: number,
  lastLogged: Choice | undefined,
): Choice | undefined => (index === 0 ? lastLogged : choices[index - 1]);

export type DayToSave = {
  readonly date: LocalDate;
  readonly entries: DayEntries;
};

/** The days worth writing: those with at least one garment picked. A blank day stays blank. */
export const daysToSave = (
  dates: ReadonlyArray<LocalDate>,
  choices: Choices,
): ReadonlyArray<DayToSave> =>
  dates.flatMap((date, index) => {
    const entries = entriesOf(choices[index] ?? {});
    return entries.length === 0 ? [] : [{ date, entries }];
  });
