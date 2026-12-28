import { sql } from 'drizzle-orm';
import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  // biome-ignore lint/suspicious/noDeprecatedImports: Only the positional overload is deprecated; both uses below pass the supported columns object.
  primaryKey,
  real,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

/**
 * The places a garment can sit on the body. `under` is a layer beneath the top
 * (an undershirt); `over` is a layer above it (a jumper, a cardigan, an
 * overshirt). A `dress` takes the place of a top and a bottom. `shoes`, `bag`,
 * `hat` and `scarf` are accessories. A garment may be eligible for more than
 * one slot: a shirt is a `top` on its own and an `over` above a tee. The app
 * owns the worn order, so new values are appended here.
 */
export const garmentSlot = pgEnum('garment_slot', [
  'bottom',
  'under',
  'top',
  'over',
  'shoes',
  'bag',
  'dress',
  'hat',
  'scarf',
]);

/**
 * `processing` while the ingest pipeline is still reading the photo and
 * rendering the studio image; `review` once it is ready for the one-tap
 * accept; `active` once accepted; `retired` when it has left the wardrobe but
 * its history stays.
 */
export const garmentStatus = pgEnum('garment_status', [
  'processing',
  'review',
  'active',
  'retired',
]);

export const garmentImageKind = pgEnum('garment_image_kind', [
  'original',
  'studio',
]);

/** Which image the wardrobe shows for a garment. */
export const garmentImageChoice = pgEnum('garment_image_choice', [
  'studio',
  'original',
]);

/**
 * How a wear-log row came to be. `proposed` is the one-tap confirmation of the
 * day's proposal; `override` a swap made before confirming; `backfill` an
 * unlogged day filled in later; `edited` a correction to a past day.
 */
export const wearSource = pgEnum('wear_source', [
  'proposed',
  'override',
  'backfill',
  'edited',
]);

export const proposalStatus = pgEnum('proposal_status', [
  'pending',
  'confirmed',
  'rejected',
  'superseded',
]);

/**
 * One garment. The decision-relevant attributes (slots, warmth, rain, formality,
 * colours, wear budget) are what the rotation engine filters and ranks on; the
 * rest is what the wardrobe shows. `extraction` keeps the model's raw answer so
 * a later re-read can be compared with what was accepted.
 *
 * `wear_budget` is the per-garment override of the category default in
 * settings; null means "use the category default".
 *
 * `revision` counts the writes to the attributes the garment form edits. The
 * form sends the revision it loaded, and the write refuses a form that is out
 * of date, so a save never undoes an edit it did not see.
 */
const pricePrecision = 10;
const priceScale = 2;
/** Where an unread garment sits on the three-step warmth and formality scales. */
const scaleMiddle = 2;
/** A garment rests a week before the engine offers it again, unless settings say otherwise. */
const defaultCooldownDays = 7;
/** The morning hour the day is decided at, unless settings say otherwise. */
const defaultProposalHour = 5;

export const garment = pgTable(
  'garment',
  {
    ownerId: text('owner_id').notNull(),
    id: uuid('id').primaryKey().defaultRandom(),
    status: garmentStatus('status').notNull().default('processing'),
    name: text('name').notNull().default(''),
    category: text('category').notNull().default(''),
    subcategory: text('subcategory').notNull().default(''),
    slots: garmentSlot('slots').array().notNull().default([]),
    warmth: integer('warmth').notNull().default(scaleMiddle),
    rainOk: boolean('rain_ok').notNull().default(true),
    formality: integer('formality').notNull().default(scaleMiddle),
    wearBudget: integer('wear_budget'),
    washedOn: date('washed_on'),
    washedAfterWear: boolean('washed_after_wear').notNull().default(false),
    laundryStartedOn: date('laundry_started_on'),
    laundryReadyOn: date('laundry_ready_on'),
    colors: jsonb('colors').notNull().default([]),
    pattern: text('pattern').notNull().default(''),
    material: text('material').notNull().default(''),
    fit: text('fit').notNull().default(''),
    sleeve: text('sleeve').notNull().default(''),
    brand: text('brand').notNull().default(''),
    notes: text('notes').notNull().default(''),
    price: numeric('price', { precision: pricePrecision, scale: priceScale }),
    purchasedOn: date('purchased_on'),
    imageChoice: garmentImageChoice('image_choice').notNull().default('studio'),
    extraction: jsonb('extraction'),
    uploadId: uuid('upload_id'),
    revision: integer('revision').notNull().default(0),
    processingError: text('processing_error'),
    studioError: text('studio_error'),
    retiredAt: timestamp('retired_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check('garment_warmth_range', sql`${table.warmth} between 1 and 3`),
    check('garment_formality_range', sql`${table.formality} between 1 and 3`),
    check(
      'garment_wear_budget_positive',
      sql`${table.wearBudget} is null or ${table.wearBudget} between 1 and 30`,
    ),
    index('garment_status_idx').on(table.status),
    uniqueIndex('garment_owner_upload_unique').on(
      table.ownerId,
      table.uploadId,
    ),
  ],
);

/**
 * The stored files behind a garment: the phone photo as uploaded and the
 * studio render. `storage_key` is the content hash the media store keyed the
 * bytes under, so a key names exactly one immutable image forever.
 */
export const garmentImage = pgTable(
  'garment_image',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    garmentId: uuid('garment_id')
      .notNull()
      .references(() => garment.id, { onDelete: 'cascade' }),
    kind: garmentImageKind('kind').notNull(),
    storageKey: text('storage_key').notNull(),
    mime: text('mime').notNull(),
    width: integer('width').notNull(),
    height: integer('height').notNull(),
    bytes: integer('bytes').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex('garment_image_garment_kind_unique').on(
      table.garmentId,
      table.kind,
    ),
  ],
);

/**
 * The only truth about what was worn. One row per garment per day; a day has
 * at most one garment per slot. Consecutive-wear counts, cooldowns, and every
 * statistic derive from this table and nothing stores them separately.
 */
export const wearLog = pgTable(
  'wear_log',
  {
    ownerId: text('owner_id').notNull(),
    id: uuid('id').primaryKey().defaultRandom(),
    wornOn: date('worn_on').notNull(),
    garmentId: uuid('garment_id')
      .notNull()
      .references(() => garment.id, { onDelete: 'restrict' }),
    slot: garmentSlot('slot').notNull(),
    source: wearSource('source').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex('wear_log_day_slot_unique').on(
      table.ownerId,
      table.wornOn,
      table.slot,
    ),
    index('wear_log_garment_idx').on(table.garmentId, table.wornOn),
  ],
);

/**
 * What the model proposed for a day and what became of it. `payload` is the
 * full outfit with the per-item reasoning; `status` moves from `pending` to
 * `confirmed`, or to `rejected` when another suggestion was asked for, or to
 * `superseded` when a newer proposal for the same day replaced it.
 */
export const proposal = pgTable(
  'proposal',
  {
    ownerId: text('owner_id').notNull(),
    id: uuid('id').primaryKey().defaultRandom(),
    forDate: date('for_date').notNull(),
    status: proposalStatus('status').notNull().default('pending'),
    payload: jsonb('payload').notNull(),
    reason: text('reason').notNull().default(''),
    model: text('model').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
  },
  (table) => [
    index('proposal_for_date_idx').on(table.forDate, table.createdAt),
  ],
);

/**
 * The scheduler's failed attempts at a wardrobe's proposal for `for_date`. It
 * is stored because a restart would otherwise let the scheduler ask a failing
 * model again at once.
 */
export const proposalBackoff = pgTable('proposal_backoff', {
  ownerId: text('owner_id').primaryKey(),
  forDate: date('for_date').notNull(),
  failures: integer('failures').notNull(),
  lastFailedAt: timestamp('last_failed_at', { withTimezone: true }).notNull(),
});

/** The free-text occasion note for a day, when there is one. */
export const dayNote = pgTable(
  'day_note',
  {
    ownerId: text('owner_id').notNull(),
    forDate: date('for_date').notNull(),
    occasion: text('occasion').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.ownerId, table.forDate] })],
);

/**
 * The forecast a day was decided on. One row per calendar day, replaced when a
 * fresher forecast arrives. `issued_on` is the day the forecast was fetched, so
 * a proposal made on yesterday's forecast can say so.
 */
export const weatherDay = pgTable(
  'weather_day',
  {
    ownerId: text('owner_id').notNull(),
    forDate: date('for_date').notNull(),
    issuedOn: date('issued_on').notNull(),
    fetchedAt: timestamp('fetched_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
    locationLabel: text('location_label').notNull(),
    high: real('high').notNull(),
    low: real('low').notNull(),
    precipitationProbability: integer('precipitation_probability').notNull(),
    precipitationMm: real('precipitation_mm').notNull(),
    windKmh: real('wind_kmh').notNull(),
    weatherCode: integer('weather_code').notNull(),
  },
  (table) => [primaryKey({ columns: [table.ownerId, table.forDate] })],
);

/**
 * Settings for one wardrobe. `location` is null until the first-run setup picks
 * one; nothing weather-related runs before then. `revision` counts the saves of
 * the rotation form, which sends the revision it loaded; a save from an older
 * form is refused (no row yet counts as revision 0).
 */
const defaultLaundryDays = 4;

export const settings = pgTable(
  'settings',
  {
    id: text('id').primaryKey().default('singleton'),
    ownerId: text('owner_id').notNull(),
    location: jsonb('location'),
    cleanTopAnchor: date('clean_top_anchor'),
    laundryDays: integer('laundry_days').notNull().default(defaultLaundryDays),
    cooldownDays: integer('cooldown_days')
      .notNull()
      .default(defaultCooldownDays),
    categoryBudgets: jsonb('category_budgets').notNull().default({}),
    proposalHour: integer('proposal_hour')
      .notNull()
      .default(defaultProposalHour),
    /** The wearer's standing style preferences, which every proposal follows. */
    styleNote: text('style_note').notNull().default(''),
    revision: integer('revision').notNull().default(0),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex('settings_owner_unique').on(table.ownerId),
    check(
      'settings_cooldown_range',
      sql`${table.cooldownDays} between 0 and 60`,
    ),
    check(
      'settings_proposal_hour_range',
      sql`${table.proposalHour} between 0 and 23`,
    ),
    check(
      'settings_style_note_length',
      sql`char_length(${table.styleNote}) <= 500`,
    ),
  ],
);

/**
 * A reusable combination; edits to a day's outfit never mutate this record.
 * `collections` are the wearer's own groups, such as an occasion or a season;
 * an outfit can be in several, and a collection exists while an outfit is in it.
 * `favourite` is the wearer's own mark, separate from collections. `revision`
 * counts the writes to the name, pieces and collections, so that an outfit form
 * that is out of date is refused, as with a garment. It starts at 1, because a
 * form for an outfit that isn't saved yet sends 0.
 */
export const savedOutfit = pgTable('saved_outfit', {
  ownerId: text('owner_id').notNull(),
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  entries: jsonb('entries').notNull(),
  collections: text('collections').array().notNull().default([]),
  favourite: boolean('favourite').notNull().default(false),
  revision: integer('revision').notNull().default(1),
  updatedAt: timestamp('updated_at', { withTimezone: true })
    .notNull()
    .defaultNow(),
});

/**
 * A flat-lay picture the image model made from an outfit's garment pictures.
 * `pieces` names the combination it shows: each slot with the stored picture
 * of its garment. The same outfit saved, planned or worn shares one picture,
 * and a garment that gets a new picture gets a new collage. An error row
 * claims the attempt before generation starts; success replaces it with the
 * picture. An unfinished or failed attempt requires an explicit retry.
 */
export const outfitCollage = pgTable(
  'outfit_collage',
  {
    ownerId: text('owner_id').notNull(),
    pieces: text('pieces').notNull(),
    storageKey: text('storage_key'),
    width: integer('width'),
    height: integer('height'),
    error: text('error'),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.ownerId, table.pieces] }),
    check(
      'outfit_collage_outcome',
      sql`(${table.storageKey} is not null and ${table.width} is not null and ${table.height} is not null and ${table.error} is null) or (${table.storageKey} is null and ${table.width} is null and ${table.height} is null and ${table.error} is not null)`,
    ),
  ],
);

/** A decision for a date is separate from actual wear and from generated suggestions. */
export const dayPlan = pgTable(
  'day_plan',
  {
    ownerId: text('owner_id').notNull(),
    forDate: date('for_date').notNull(),
    entries: jsonb('entries'),
    cleanTop: boolean('clean_top'),
    basedOn: text('based_on'),
    forecast: jsonb('forecast'),
    updatedAt: timestamp('updated_at', { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.ownerId, table.forDate] })],
);
