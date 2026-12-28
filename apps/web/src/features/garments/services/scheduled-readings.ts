import { Effect } from 'effect';
import { asIdentity, type Identity } from '#/shared/auth/identity.ts';
import { pool } from '#/shared/db/database.ts';
import { garmentsRuntime } from './garments-runtime.ts';
import { IngestService } from './ingest.ts';

/**
 * The scheduler's look at every wardrobe's garments that wait for a reading.
 * Answers how many wait, including those being read right now.
 */
export const resumeReadings = async (): Promise<number> => {
  const { rows } = await pool.query<Identity & { readonly garmentId: string }>(
    `select garment.id as "garmentId", member.id, member.user_id as "userId", member.name, member.admin
    from garment join member on member.id = garment.owner_id
    where garment.status = 'processing' and member.enabled
    order by garment.created_at`,
  );
  await Promise.all(
    rows.map(({ garmentId, ...member }) =>
      asIdentity(
        member,
        () =>
          garmentsRuntime.run(
            Effect.flatMap(IngestService, (ingest) =>
              ingest.process(garmentId),
            ),
          ),
        // The runtime has logged the failure, and the next tick tries again.
      ).catch(() => undefined),
    ),
  );
  return rows.length;
};
