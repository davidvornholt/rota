import { describe, expect, it } from 'bun:test';
import { concernFor } from './draft-status.ts';

const piece = (id: string) => ({
  id,
  name: id,
  category: 'shirt',
  wearsSinceWash: 1,
  effectiveBudget: 3,
});
const rules = { cleanTop: false, yesterdaysOuter: 'jumper' };

describe('the worn-yesterday concern', () => {
  it('points out yesterday’s outer layer in any upper-body slot', () => {
    expect(concernFor('over', piece('jumper'), rules)).toEqual([
      'jumper was worn yesterday.',
    ]);
    expect(concernFor('top', piece('jumper'), rules)).toEqual([
      'jumper was worn yesterday.',
    ]);
  });
  it('accepts a piece that was worn under yesterday’s outer layer', () => {
    expect(concernFor('top', piece('shirt'), rules)).toEqual([]);
  });
});
