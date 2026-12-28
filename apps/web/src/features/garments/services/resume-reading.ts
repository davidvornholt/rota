import { Effect } from 'effect';
import type { GarmentRepository } from '#/shared/data/garment-repository.ts';
import { whenWaiting } from './when-waiting.ts';

export const readingStopped =
  'Reading the photo stopped without a result. Fill in the fields yourself, or discard the photo and add it again.';

type ResumeDependencies = {
  readonly garments: Pick<
    GarmentRepository['Service'],
    'byId' | 'markProcessingError'
  >;
  readonly running: (id: string) => boolean;
  readonly process: (id: string) => Effect.Effect<void>;
};

/**
 * Keeps a garment from waiting for its reading for good, after a restart ended
 * the reading or its failure could not be stored. A reading this process has
 * not tried yet starts again. One it has tried is not paid for a second time:
 * the garment goes to review with the failure instead.
 */
export const makeResumableReading = ({
  garments,
  running,
  process,
}: ResumeDependencies) => {
  const tried = new Set<string>();
  const read = (id: string) =>
    Effect.suspend(() => {
      tried.add(id);
      return process(id);
    });
  const resume = (id: string) =>
    Effect.suspend(() => {
      if (running(id)) {
        return Effect.void;
      }
      return tried.has(id)
        ? whenWaiting(garments, id, () =>
            garments.markProcessingError(id, readingStopped),
          )
        : read(id);
    });
  return { process: read, resume };
};
