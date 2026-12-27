// biome-ignore-all lint/suspicious/noMisplacedAssertion: This helper belongs to the executable planning database smoke check, which uses node:assert.
import assert from 'node:assert/strict';
import { Effect } from 'effect';
import { SqlClient } from 'effect/sql';
import { GarmentRepository } from '#/shared/data/garment-repository.ts';

const firstUpload = '6f1d0f56-2d3c-4b9e-8a64-0c2f6a1b7e01';
const secondUpload = '6f1d0f56-2d3c-4b9e-8a64-0c2f6a1b7e02';
const photo = {
  key: 'creation-check.png',
  mime: 'image/png',
  width: 1,
  height: 1,
  bytes: 67,
};

/** Garment creation is idempotent per upload id. */
export const verifyGarmentCreation = Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  const garments = yield* GarmentRepository;
  const before = (yield* garments.list()).length;
  const first = yield* garments.create(photo, firstUpload);
  const retry = yield* garments.create(photo, firstUpload);
  assert.equal(first.status, 'processing');
  assert.deepEqual(
    retry,
    first,
    'Sending a photo again with its upload id answers with the garment the first try opened.',
  );
  const second = yield* garments.create(photo, secondUpload);
  assert.notEqual(
    second.id,
    first.id,
    'A second photo with its own upload id opens its own garment, even when it looks identical.',
  );
  assert.equal(
    (yield* garments.list()).length,
    before + 2,
    'Two upload ids open exactly two garments.',
  );
  const images = yield* sql`
    select count(*)::int as count from garment_image where garment_id = ${first.id}
  `;
  assert.equal(images[0]?.count, 1, 'A retry adds no second image row.');
});
