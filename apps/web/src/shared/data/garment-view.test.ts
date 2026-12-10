import { describe, expect, it } from 'bun:test';
import { localDate } from '#/shared/time/local-date.ts';
import { wearsInLastSevenDays } from './garment-view.ts';

describe('wearsInLastSevenDays', () => {
  it('counts each day worn from six days ago through today', () => {
    const worn = [
      '2026-11-19',
      '2026-11-20',
      '2026-11-24',
      '2026-11-24',
      '2026-11-26',
      '2026-11-27',
    ].map(localDate);
    expect(wearsInLastSevenDays(worn, localDate('2026-11-26'))).toBe(3);
  });
});
