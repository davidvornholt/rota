import { afterAll, beforeAll, describe, expect, it } from 'bun:test';
import { env } from 'bun';
import {
  garmentTestDatabase,
  garmentTestSetupMs,
} from './garment-test-database.ts';

const adminDatabaseUrl = env.DATABASE_URL?.trim() ?? '';

const photo = {
  key: 'synthetic.png',
  mime: 'image/png',
  width: 1,
  height: 1,
  bytes: 1,
};

// During a release the old and the new server can both read a photo, so the
// slower reading must not undo what the owner did with the faster one.
describe.skipIf(adminDatabaseUrl === '')('a reading that ends late', () => {
  const database = garmentTestDatabase(adminDatabaseUrl, 'rota_late_reading');
  beforeAll(database.start, garmentTestSetupMs);
  afterAll(database.stop, garmentTestSetupMs);
  const { run } = database;

  it('leaves a garment alone that was read and accepted meanwhile', async () => {
    const { id } = await run((garments) =>
      garments.create(photo, crypto.randomUUID()),
    );
    const blank = await run((garments) => garments.byId(id));
    const read = { ...blank, name: 'First reading' };
    expect(
      await run((garments) => garments.applyExtraction(id, read, {})),
    ).toBe(true);
    const { revision } = await run((garments) => garments.byId(id));
    await run((garments) => garments.accept(id, 'original', revision));
    const accepted = await run((garments) => garments.byId(id));

    expect(
      await run((garments) =>
        garments.applyExtraction(id, { ...blank, name: 'Second' }, {}),
      ),
    ).toBe(false);
    await run((garments) => garments.markProcessingError(id, 'Too late'));

    expect(accepted).toMatchObject({ name: 'First reading', status: 'active' });
    expect(await run((garments) => garments.byId(id))).toEqual(accepted);
  });
});
