import { Effect } from 'effect';
import type { GarmentRepository } from '#/shared/data/garment-repository.ts';

export const readingStopped =
  'Reading the photo stopped without a result. Fill in the fields yourself, or discard the photo and add it again.';

type Dependencies = {
  readonly garments: Pick<GarmentRepository['Service'], 'markProcessingError'>;
  readonly running: (id: string) => boolean;
  readonly read: (id: string) => Effect.Effect<void>;
};

/**
 * Reads a garment that waits for its reading, at most once per process, so a
 * result that can't be stored is never paid for again and again. A garment
 * that still waits after its reading ended goes to review with that failure.
 */
export const readOnce = ({ garments, running, read }: Dependencies) => {
  const tried = new Set<string>();
  return (id: string): Effect.Effect<void> =>
    Effect.suspend(() => {
      if (running(id)) {
        return Effect.void;
      }
      if (tried.has(id)) {
        return garments
          .markProcessingError(id, readingStopped)
          .pipe(
            Effect.catch((error) =>
              Effect.logWarning(
                `Garment ${id} still shows as being read.`,
                error,
              ),
            ),
          );
      }
      tried.add(id);
      return read(id);
    });
};
