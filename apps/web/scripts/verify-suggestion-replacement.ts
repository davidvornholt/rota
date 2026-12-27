// biome-ignore-all lint/suspicious/noMisplacedAssertion: This helper belongs to the executable planning database smoke check, which uses node:assert.
import assert from 'node:assert/strict';
import { Effect } from 'effect';
import { suggestPlanning } from '#/features/rota/services/planning-service.ts';
import { OutfitRepository } from '#/shared/data/outfit-repository.ts';
import { ProposalRepository } from '#/shared/data/proposal-repository.ts';
import type { OutfitEntry } from '#/shared/data/wear-log-repository.ts';
import type { WardrobeClock } from '#/shared/time/wardrobe-clock.ts';

/** A new suggestion replaces the day's plan and retires its previous proposal. */
export const verifySuggestionReplacement = (
  clock: WardrobeClock,
  pinned: ReadonlyArray<OutfitEntry>,
) =>
  Effect.gen(function* () {
    const outfits = yield* OutfitRepository;
    const proposals = yield* ProposalRepository;
    const previousProposal = yield* proposals.latestForDate(clock.today);
    assert(previousProposal !== undefined);
    yield* suggestPlanning(clock, pinned);
    assert.equal(
      (yield* proposals.byId(previousProposal.id)).status,
      'rejected',
      'A successful replacement retires its previous proposal.',
    );
    const next = yield* proposals.latestForDate(clock.today);
    assert.notEqual(next?.id, previousProposal.id);
    assert.deepEqual(
      (yield* outfits.plan(clock.today)).entries,
      next?.payload.items.map(({ garmentId, slot }) => ({ garmentId, slot })),
      'Successful generation commits proposal and dated plan together.',
    );
  });
