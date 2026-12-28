import { describe, expect, it } from 'bun:test';

import { unsavedPicks } from './day-choice.ts';

describe('unsavedPicks', () => {
  it('keeps what differs from the log and drops what the log shows', () => {
    expect(
      unsavedPicks(
        { top: 'tee', bottom: '', shoes: '', over: 'coat' },
        { top: 'tee', bottom: 'jeans' },
      ),
    ).toEqual({ bottom: '', over: 'coat' });
  });
});
