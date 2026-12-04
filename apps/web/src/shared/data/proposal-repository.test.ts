import { expect, it } from 'bun:test';
import { Schema } from 'effect';
import { ProposalItemSchema } from './proposal-repository.ts';

const stored = {
  garmentId: '0398ab00-0000-4000-8000-000000000001',
  slot: 'top',
  continued: false,
  dayOfBudget: 1,
  budget: 2,
  reason: '',
};

it('reads a stored item without pinned as Rota’s choice, and keeps pinned when written', () => {
  const decode = Schema.decodeUnknownSync(ProposalItemSchema);
  // The version before pinned was recorded can still store a proposal while
  // the next one starts.
  expect(decode(stored).pinned).toBeFalse();
  expect(decode({ ...stored, pinned: true }).pinned).toBeTrue();
  expect(
    Schema.encodeSync(ProposalItemSchema)({ ...decode(stored), pinned: true }),
  ).toMatchObject({ pinned: true });
});
