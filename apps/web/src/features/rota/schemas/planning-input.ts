import { Schema } from 'effect';
import { OutfitEntriesSchema } from '#/shared/data/outfit.ts';
import { UuidSchema } from '#/shared/data/uuid-schema.ts';
import { LocalDateSchema } from '#/shared/time/local-date-schema.ts';
import {
  collectionNameLength,
  collectionsPerOutfit,
} from '../outfit-collections.ts';

const maximumLaundryBatch = 500;
const nameLength = 80;
const noteLength = 280;
const CollectionNameSchema = Schema.String.check(
  Schema.isMaxLength(collectionNameLength),
);
/** The version of the outfit the form loaded; 0 for a new outfit. */
const RevisionSchema = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));
export const PlanningDateSchema = Schema.Struct({
  date: Schema.NullOr(LocalDateSchema),
});
/** The day a planning address asks for; null for one without a day. */
const PlanningDaySchema = Schema.Struct({
  day: Schema.NullOr(
    Schema.Union([Schema.Literals(['today', 'tomorrow']), LocalDateSchema]),
  ),
});
export type PlanningDay = Schema.Schema.Type<typeof PlanningDaySchema>['day'];
const entryAction = <Action extends 'suggest' | 'plan' | 'wear'>(
  action: Action,
) =>
  Schema.Struct({
    action: Schema.Literal(action),
    entries: OutfitEntriesSchema,
    basedOn: Schema.NullOr(Schema.String.check(Schema.isMaxLength(nameLength))),
  });
export const PlanningActionSchema = Schema.Struct({
  date: LocalDateSchema,
  change: Schema.Union([
    entryAction('suggest'),
    entryAction('plan'),
    entryAction('wear'),
    Schema.Struct({
      action: Schema.Literal('note'),
      text: Schema.String.check(Schema.isMaxLength(noteLength)),
    }),
    Schema.Struct({
      action: Schema.Literal('clean-top'),
      value: Schema.Boolean,
    }),
    Schema.Struct({
      action: Schema.Literal('care'),
      ids: Schema.Array(UuidSchema).check(
        Schema.isMinLength(1),
        Schema.isMaxLength(maximumLaundryBatch),
      ),
      care: Schema.Literals(['laundry', 'washed', 'postpone']),
      draft: Schema.NullOr(
        Schema.Struct({
          entries: OutfitEntriesSchema,
          basedOn: Schema.NullOr(
            Schema.String.check(Schema.isMaxLength(nameLength)),
          ),
        }),
      ),
    }),
    Schema.Struct({
      action: Schema.Literal('save-outfit'),
      id: UuidSchema,
      name: Schema.String.check(
        Schema.isMinLength(1),
        Schema.isMaxLength(nameLength),
      ),
      entries: OutfitEntriesSchema,
      collections: Schema.Array(CollectionNameSchema).check(
        Schema.isMaxLength(collectionsPerOutfit),
      ),
      // Applies to a new outfit only; an edit keeps the current mark.
      favourite: Schema.Boolean,
      revision: RevisionSchema,
    }),
    Schema.Struct({ action: Schema.Literal('delete-outfit'), id: UuidSchema }),
    Schema.Struct({
      action: Schema.Literal('favourite-outfit'),
      id: UuidSchema,
      favourite: Schema.Boolean,
    }),
    Schema.Struct({
      action: Schema.Literal('rename-collection'),
      from: CollectionNameSchema,
      to: CollectionNameSchema,
    }),
    Schema.Struct({
      action: Schema.Literal('delete-collection'),
      name: CollectionNameSchema,
    }),
  ]),
});
export type PlanningChange = Schema.Schema.Type<
  typeof PlanningActionSchema
>['change'];
export const decodePlanningDate = Schema.decodeUnknownSync(PlanningDateSchema);
export const decodePlanningDay = Schema.decodeUnknownSync(PlanningDaySchema);
export const decodePlanningAction =
  Schema.decodeUnknownSync(PlanningActionSchema);
