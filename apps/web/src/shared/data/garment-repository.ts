import { Context, Effect, Layer, Schema } from 'effect';
import { SqlClient, type Statement } from 'effect/sql';
import { WardrobeOwner } from '#/shared/auth/identity.ts';

import { addDays, type LocalDate } from '#/shared/time/local-date.ts';
import { notFound, readError, writeError } from './errors/data-errors.ts';
import { staleEdit } from './errors/stale-edit.ts';
import { GarmentFromRow, type GarmentImage } from './garment.ts';
import type {
  GarmentColor,
  GarmentStatus,
  ImageChoice,
  Slot,
} from './garment-types.ts';

const decodeGarments = Schema.decodeUnknownEffect(Schema.Array(GarmentFromRow));

export type GarmentAttributes = {
  readonly name: string;
  readonly category: string;
  readonly subcategory: string;
  readonly slots: ReadonlyArray<Slot>;
  readonly warmth: number;
  readonly rainOk: boolean;
  readonly formality: number;
  readonly wearBudget: number | null;
  readonly colors: ReadonlyArray<GarmentColor>;
  readonly pattern: string;
  readonly material: string;
  readonly fit: string;
  readonly sleeve: string;
  readonly brand: string;
  readonly notes: string;
  readonly price: number | null;
  readonly purchasedOn: LocalDate | null;
};

export type StoredImage = GarmentImage & { readonly bytes: number };

/** The columns a reading or an edit sets; the caller adds the `where`. */
const attributeUpdate = (
  sql: SqlClient.SqlClient,
  attributes: GarmentAttributes,
) => sql`
  set name = ${attributes.name},
      category = ${attributes.category},
      subcategory = ${attributes.subcategory},
      slots = ${attributes.slots}::garment_slot[],
      warmth = ${attributes.warmth},
      rain_ok = ${attributes.rainOk},
      formality = ${attributes.formality},
      wear_budget = ${attributes.wearBudget},
      colors = ${JSON.stringify(attributes.colors)}::jsonb,
      pattern = ${attributes.pattern},
      material = ${attributes.material},
      fit = ${attributes.fit},
      sleeve = ${attributes.sleeve},
      brand = ${attributes.brand},
      notes = ${attributes.notes},
      price = ${attributes.price},
      purchased_on = ${attributes.purchasedOn},
      revision = revision + 1,
      updated_at = now()
`;

type ImageRow = {
  readonly garmentId: string;
  readonly kind: 'original' | 'studio';
  readonly image: StoredImage;
};

/** Stores or replaces one image of a garment the owner has. */
const insertImage = (
  sql: SqlClient.SqlClient,
  ownerId: string,
  { garmentId, kind, image }: ImageRow,
) => sql`
  insert into garment_image (garment_id, kind, storage_key, mime, width, height, bytes)
  select ${garmentId}, ${kind}, ${image.key}, ${image.mime}, ${image.width}, ${image.height}, ${image.bytes}
  where exists (select 1 from garment where id = ${garmentId} and owner_id = ${ownerId})
  on conflict (garment_id, kind) do update
    set storage_key = excluded.storage_key, mime = excluded.mime,
        width = excluded.width, height = excluded.height,
        bytes = excluded.bytes, created_at = now()
`;

const attachWith =
  (sql: SqlClient.SqlClient, ownerId: string) =>
  (
    garmentId: string,
    kind: ImageRow['kind'],
    image: StoredImage,
    show: boolean,
  ) =>
    sql
      .withTransaction(
        Effect.gen(function* () {
          // The garment comes first, as in a deletion, which locks it before
          // its images: the other order can deadlock with one.
          if (show) {
            yield* sql`
              update garment set image_choice = ${kind}, updated_at = now()
              where id = ${garmentId} and owner_id = ${ownerId}
            `;
          }
          yield* insertImage(sql, ownerId, { garmentId, kind, image });
        }),
      )
      .pipe(Effect.mapError(writeGarment));

/** What `create` answers: the garment, and whether it still waits for its reading. */
export type CreatedGarment = {
  readonly id: string;
  readonly status: GarmentStatus;
};

/**
 * A new garment enters as `processing`, with only its photo known. The row and
 * its photo commit together, so a failed photo write never leaves a blank card
 * in the wardrobe. The upload id is the browser's name for this photo: a second
 * call with the same id answers with the garment the first call opened.
 */
const insertGarment = (
  sql: SqlClient.SqlClient,
  ownerId: string,
  original: StoredImage,
  uploadId: string,
) =>
  sql.withTransaction(
    Effect.gen(function* () {
      const created = yield* sql`
        insert into garment (owner_id, upload_id) values (${ownerId}, ${uploadId})
        on conflict (owner_id, upload_id) do nothing returning id, status
      `;
      const [row] =
        created.length > 0
          ? created
          : yield* sql`
        select id, status from garment where owner_id = ${ownerId} and upload_id = ${uploadId}
      `;
      if (typeof row?.id !== 'string') {
        return yield* Effect.fail(new Error('No id returned.'));
      }
      if (created.length > 0) {
        yield* insertImage(sql, ownerId, {
          garmentId: row.id,
          kind: 'original',
          image: original,
        });
      }
      return { id: row.id, status: row.status } as CreatedGarment;
    }),
  );

/**
 * A write guarded by the revision a form loaded, so that a form that is out of
 * date never undoes another save. If it changed no row, the garment has a
 * newer revision or is gone, which `missing` reports first.
 */
const savedOrStale = <E, R>(
  rows: ReadonlyArray<unknown>,
  missing: Effect.Effect<unknown, E, R>,
) =>
  rows.length > 0
    ? Effect.void
    : Effect.andThen(missing, Effect.fail(staleEdit()));

/**
 * The two stored images folded into one JSON object keyed by kind, so the row
 * already has the `images` shape the schema decodes. A missing image is simply
 * an absent key.
 */
const imagesJson = (sql: SqlClient.SqlClient) => sql`
  (select coalesce(json_object_agg(
     i.kind,
     json_build_object('key', i.storage_key, 'mime', i.mime,
                       'width', i.width, 'height', i.height)), '{}'::json)
   from garment_image i
   where i.garment_id = g.id)
`;

const readGarments = readError('The wardrobe');
const writeGarment = writeError('The garment');

/**
 * Takes a garment out of review in one write guarded by the revision the
 * caller read, so a second accept, or one racing an edit, is refused instead
 * of undoing it, and every open form of the garment goes stale.
 */
const acceptWith =
  <E, R>(
    sql: SqlClient.SqlClient,
    ownerId: string,
    byId: (id: string) => Effect.Effect<unknown, E, R>,
  ) =>
  (id: string, choice: ImageChoice, revision: number) =>
    sql<{ readonly id: string }>`
      update garment
      set status = 'active', image_choice = ${choice},
          revision = revision + 1, updated_at = now()
      where id = ${id} and owner_id = ${ownerId}
        and status = 'review' and revision = ${revision}
      returning id
    `.pipe(
      Effect.mapError(writeGarment),
      Effect.flatMap((rows) => savedOrStale(rows, byId(id))),
    );

export class GarmentRepository extends Context.Service<GarmentRepository>()(
  'shared/GarmentRepository',
  {
    make: Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const owner = yield* WardrobeOwner;

      const selectGarments = (where: Statement.Fragment) => sql`
        select g.id, g.status, g.name, g.category, g.subcategory,
               array_to_json(g.slots) as slots,
               g.warmth, g.rain_ok, g.formality, g.wear_budget, g.washed_on, g.washed_after_wear, g.laundry_started_on, g.laundry_ready_on, g.colors,
               g.pattern, g.material, g.fit, g.sleeve, g.brand,
               g.notes, g.price, g.purchased_on, g.image_choice, g.revision,
               g.processing_error, g.studio_error, g.retired_at, g.created_at,
               ${imagesJson(sql)} as images
        from garment g
        where g.owner_id = ${owner.id} ${where}
        order by g.created_at desc
      `;

      const query = (where: Statement.Fragment) =>
        selectGarments(where).pipe(
          Effect.flatMap(decodeGarments),
          Effect.mapError(readGarments),
        );

      const list = () => query(sql``);

      const byId = (id: string) =>
        query(sql`and g.id = ${id}`).pipe(
          Effect.flatMap((rows) => {
            const [garment] = rows;
            return garment === undefined
              ? Effect.fail(notFound('The garment'))
              : Effect.succeed(garment);
          }),
        );

      const create = (original: StoredImage, uploadId: string) =>
        insertGarment(sql, owner.id, original, uploadId).pipe(
          Effect.mapError(writeGarment),
        );

      /**
       * The model's reading lands, the raw answer is kept, and review opens.
       * Answers false, changing nothing, if the garment no longer waits for a
       * reading: during a release, the old and the new server can both read it.
       */
      const applyExtraction = (
        id: string,
        attributes: GarmentAttributes,
        extraction: unknown,
      ) =>
        sql<{ readonly id: string }>`
          update garment
          ${attributeUpdate(sql, attributes)},
              extraction = ${JSON.stringify(extraction)}::jsonb,
              processing_error = null,
              status = 'review'
          where id = ${id} and owner_id = ${owner.id} and status = 'processing'
          returning id
        `.pipe(
          Effect.map((rows) => rows.length > 0),
          Effect.mapError(writeGarment),
        );

      const update = (
        id: string,
        attributes: GarmentAttributes,
        revision: number,
      ) =>
        sql<{ readonly id: string }>`
          update garment ${attributeUpdate(sql, attributes)}
          where id = ${id} and owner_id = ${owner.id} and revision = ${revision} returning id
        `.pipe(
          Effect.mapError(writeGarment),
          Effect.flatMap((rows) => savedOrStale(rows, byId(id))),
        );

      /** Opens review with the failure, if the garment still waits for its reading. */
      const markProcessingError = (id: string, message: string) =>
        sql`
          update garment
          set processing_error = ${message}, status = 'review', updated_at = now()
          where id = ${id} and owner_id = ${owner.id} and status = 'processing'
        `.pipe(Effect.asVoid, Effect.mapError(writeGarment));

      const setStudioError = (id: string, message: string | null) =>
        sql`
          update garment set studio_error = ${message}, updated_at = now()
          where id = ${id} and owner_id = ${owner.id}
        `.pipe(Effect.asVoid, Effect.mapError(writeGarment));

      const setStatus = (id: string, status: GarmentStatus) =>
        sql`
          update garment
          set status = ${status},
              retired_at = case when ${status} = 'retired' then now() else null end,
              updated_at = now()
          where id = ${id} and owner_id = ${owner.id}
        `.pipe(Effect.asVoid, Effect.mapError(writeGarment));

      const setImageChoice = (id: string, choice: ImageChoice) =>
        sql`
          update garment set image_choice = ${choice}, updated_at = now()
          where id = ${id} and owner_id = ${owner.id}
        `.pipe(Effect.asVoid, Effect.mapError(writeGarment));

      const remove = (id: string) =>
        sql`delete from garment where id = ${id} and owner_id = ${owner.id}`.pipe(
          Effect.asVoid,
          Effect.mapError(writeGarment),
        );

      const setCare = (
        ids: ReadonlyArray<string>,
        action: 'laundry' | 'washed' | 'postpone',
        date: LocalDate,
        laundryDays: number,
      ) =>
        sql`update garment set laundry_started_on = ${action === 'washed' ? null : date}::date,
          laundry_ready_on = ${action === 'washed' ? null : addDays(date, action === 'postpone' ? 1 : laundryDays)}::date,
          washed_on = case when ${action === 'washed'} then ${date}::date else washed_on end,
          washed_after_wear = case when ${action === 'washed'} then exists (select 1 from wear_log where garment_id = garment.id and worn_on = ${date}) else washed_after_wear end, updated_at = now()
          where owner_id = ${owner.id} and id in ${sql.in(ids)} and status = 'active'`.pipe(
          Effect.asVoid,
          Effect.mapError(writeGarment),
        );

      return {
        setCare,
        list,
        byId,
        create,
        attachImage: attachWith(sql, owner.id),
        applyExtraction,
        update,
        markProcessingError,
        setStudioError,
        setStatus,
        accept: acceptWith(sql, owner.id, byId),
        setImageChoice,
        remove,
      };
    }),
  },
) {
  static readonly layer = Layer.effect(
    GarmentRepository,
    GarmentRepository.make,
  );
}
