import { describe, expect, it } from 'bun:test';

import { type LocalDate, localDate } from '#/shared/time/local-date.ts';
import { choicesFor, dayBefore, daysToSave } from './catch-up-choices.ts';

const [first, second, third] = ['2026-09-12', '2026-09-13', '2026-09-14'].map(
  localDate,
) as [LocalDate, LocalDate, LocalDate];
const dates = [first, second, third];
const lastLogged = { bottom: 'chinos', top: 'shirt' };

describe('catching up on blank days', () => {
  it('copies the last logged outfit onto the first day and the previous day onto the rest', () => {
    const choices = choicesFor(dates, { [first]: { bottom: 'jeans' } });
    expect(dayBefore(choices, 0, lastLogged)).toEqual(lastLogged);
    expect(dayBefore(choices, 1, lastLogged)).toEqual({ bottom: 'jeans' });
    expect(dayBefore(choices, 2, lastLogged)).toEqual({});
  });

  it('has nothing to copy for the first day when nothing was ever logged', () => {
    expect(dayBefore(choicesFor(dates, {}), 0, undefined)).toBeUndefined();
  });

  it('writes only the days with a garment picked, in slot order, and skips cleared slots', () => {
    const choices = choicesFor(dates, {
      [third]: { top: 'tee', bottom: 'jeans' },
      [first]: { bottom: '', over: 'coat' },
    });
    expect(daysToSave(dates, choices)).toEqual([
      { date: first, entries: [{ garmentId: 'coat', slot: 'over' }] },
      {
        date: third,
        entries: [
          { garmentId: 'jeans', slot: 'bottom' },
          { garmentId: 'tee', slot: 'top' },
        ],
      },
    ]);
    expect(daysToSave(dates, choicesFor(dates, {}))).toEqual([]);
  });

  it('keeps a pick with its day when an earlier day is logged meanwhile', () => {
    const picks = { [second]: { top: 'tee' } };
    expect(choicesFor([second, third], picks)).toEqual([{ top: 'tee' }, {}]);
  });
});
