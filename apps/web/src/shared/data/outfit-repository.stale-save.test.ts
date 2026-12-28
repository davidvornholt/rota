import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { env } from 'bun';
import { Effect } from 'effect';
import {
  garmentTestDatabase,
  garmentTestSetupMs,
} from './garment-test-database.ts';
import type { SavedOutfit } from './outfit.ts';
import { OutfitRepository } from './outfit-repository.ts';

const adminDatabaseUrl = env.DATABASE_URL?.trim() ?? '';

// Two tabs open the same outfit and each form sends its name, pieces and
// collections, so the form that was loaded first must not undo what the other
// tab saved.
describe.skipIf(adminDatabaseUrl === '')(
  'saving an outfit from a form that may be out of date',
  () => {
    const database = garmentTestDatabase(adminDatabaseUrl, 'rota_stale_outfit');
    beforeAll(database.start, garmentTestSetupMs);
    afterAll(database.stop, garmentTestSetupMs);

    const run = <A, E>(
      use: (outfits: OutfitRepository['Service']) => Effect.Effect<A, E>,
    ) => database.runEffect(Effect.flatMap(OutfitRepository, use));

    const stored = (id: string) =>
      run((outfits) =>
        Effect.map(outfits.list(), (all) => all.find((one) => one.id === id)),
      );

    const newOutfit = (): SavedOutfit => ({
      id: crypto.randomUUID(),
      name: 'Office',
      entries: [],
      collections: ['Work'],
      favourite: false,
      revision: 0,
    });

    /** Saves a new outfit and answers with it as a form loads it. */
    const saveNew = async () => {
      const added = newOutfit();
      await run((outfits) => outfits.save(added));
      return { ...added, revision: 1 };
    };

    it('keeps the name another tab saved by refusing the older form', async () => {
      const loaded = await saveNew();
      await run((outfits) => outfits.save({ ...loaded, name: 'Renamed' }));

      const refused = await run((outfits) => Effect.flip(outfits.save(loaded)));

      expect(refused._tag).toBe('StaleEditError');
      expect(await stored(loaded.id)).toEqual({
        ...loaded,
        name: 'Renamed',
        revision: 2,
      });
    });

    it('refuses a form opened before its collections were renamed, but not before a favourite mark', async () => {
      const loaded = await saveNew();
      await run((outfits) => outfits.setFavourite(loaded.id, true));
      await run((outfits) => outfits.save(loaded));
      await run((outfits) => outfits.setCollections(loaded.id, ['Office']));

      const refused = await run((outfits) =>
        Effect.flip(outfits.save({ ...loaded, revision: 2 })),
      );

      expect(refused._tag).toBe('StaleEditError');
      expect(await stored(loaded.id)).toMatchObject({
        collections: ['Office'],
        favourite: true,
      });
    });

    it('does not bring back an outfit that was deleted', async () => {
      const loaded = await saveNew();
      await run((outfits) => outfits.remove(loaded.id));

      const refused = await run((outfits) => Effect.flip(outfits.save(loaded)));

      expect(refused._tag).toBe('NotFoundError');
      expect(await stored(loaded.id)).toBeUndefined();
    });

    it('takes a new outfit sent again after a lost answer, unless it was edited since', async () => {
      const added = newOutfit();
      await run((outfits) => outfits.save(added));
      await run((outfits) => outfits.save({ ...added, name: 'Corrected' }));
      expect(await stored(added.id)).toMatchObject({
        name: 'Corrected',
        revision: 2,
      });

      const refused = await run((outfits) => Effect.flip(outfits.save(added)));

      expect(refused._tag).toBe('StaleEditError');
    });
  },
);
