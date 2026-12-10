import {
  type StudioProgress,
  type StudioState,
  studioIsBusy,
} from '#/shared/ai/studio-progress.ts';
import { displayImage, type Garment } from '#/shared/data/garment.ts';
import {
  effectiveWearBudget,
  type GarmentColor,
  type GarmentStatus,
  type ImageChoice,
  type Slot,
} from '#/shared/data/garment-types.ts';
import type { WearEntry } from '#/shared/data/wear-log-repository.ts';
import {
  mediaSrcSet,
  type VariantWidth,
} from '#/shared/media/media-variants.ts';
import {
  addDays,
  daysBetween,
  type LocalDate,
} from '#/shared/time/local-date.ts';
import { careFromDates } from './garment-care.ts';

export type GarmentImageView = {
  /** The original; the `src` a browser without `srcset` would load. */
  readonly url: string;
  /** Smaller copies for thumbnails; the browser picks one by its displayed size. */
  readonly srcSet: string;
  readonly width: number;
  readonly height: number;
  /** Studio renders sit on the paper; originals fill their frame. */
  readonly fit: 'contain' | 'cover';
};

export const isRendering = (garment: {
  readonly studioState: StudioState;
}): boolean => studioIsBusy(garment.studioState);

export type GarmentView = {
  readonly washedOn: LocalDate | null;
  readonly washedAfterWear: boolean;
  readonly inLaundry: boolean;
  readonly readyOn: LocalDate | null;
  readonly assumedCleanOn: LocalDate | null;
  readonly wearsSinceWash: number;
  readonly firstWearSinceWash: LocalDate | null;
  readonly id: string;
  readonly status: GarmentStatus;
  readonly name: string;
  readonly category: string;
  readonly subcategory: string;
  readonly slots: ReadonlyArray<Slot>;
  readonly warmth: number;
  readonly rainOk: boolean;
  readonly formality: number;
  readonly wearBudget: number | null;
  readonly effectiveBudget: number;
  readonly colors: ReadonlyArray<GarmentColor>;
  readonly pattern: string;
  readonly material: string;
  readonly fit: string;
  readonly sleeve: string;
  readonly brand: string;
  readonly notes: string;
  readonly price: number | null;
  readonly purchasedOn: LocalDate | null;
  readonly imageChoice: ImageChoice;
  /** The version of the editable fields this view shows; a save sends it back. */
  readonly revision: number;
  readonly processingError: string | null;
  readonly studioError: string | null;
  readonly studioState: StudioState;
  readonly image: GarmentImageView | undefined;
  readonly original: GarmentImageView | undefined;
  readonly studio: GarmentImageView | undefined;
  readonly wears: number;
  /** Days worn in the seven days ending today, today included. */
  readonly wearsLastSevenDays: number;
  readonly lastWornOn: LocalDate | null;
  readonly daysSinceWorn: number | null;
  readonly costPerWear: number | null;
};

const centsPerUnit = 100;
const recentWearDays = 7;

/** Days worn in the seven days ending `today`, today included. */
export const wearsInLastSevenDays = (
  dates: ReadonlyArray<LocalDate>,
  today: LocalDate,
): number =>
  new Set(
    dates.filter(
      (day) => day > addDays(today, -recentWearDays) && day <= today,
    ),
  ).size;

export type WearFacts = {
  readonly dates: ReadonlyArray<LocalDate>;
  readonly wears: number;
  readonly lastWornOn: LocalDate | null;
};

/** Wear counts per garment from the whole log; days on or after `today` do not count as the past. */
export const wearFactsByGarment = (
  log: ReadonlyArray<WearEntry>,
  today: LocalDate,
): ReadonlyMap<string, WearFacts> => {
  const facts = new Map<string, WearFacts>();
  for (const entry of log.filter((candidate) => candidate.wornOn <= today)) {
    const current = facts.get(entry.garmentId) ?? {
      dates: [],
      wears: 0,
      lastWornOn: null,
    };
    facts.set(entry.garmentId, {
      dates: [...current.dates, entry.wornOn],
      wears: current.wears + 1,
      lastWornOn:
        current.lastWornOn === null || entry.wornOn > current.lastWornOn
          ? entry.wornOn
          : current.lastWornOn,
    });
  }
  return facts;
};

type MediaUrlFor = (key: string, width?: VariantWidth) => string;

const imageView = (
  image: Garment['images']['original'],
  fit: GarmentImageView['fit'],
  urlFor: MediaUrlFor,
): GarmentImageView | undefined =>
  image === undefined
    ? undefined
    : {
        url: urlFor(image.key),
        srcSet: mediaSrcSet((width) => urlFor(image.key, width), image.width),
        width: image.width,
        height: image.height,
        fit,
      };

export type GarmentViewInput = {
  readonly garment: Garment;
  readonly studioProgress: StudioProgress | undefined;
  readonly facts: WearFacts | undefined;
  readonly laundryDays: number;
  readonly categoryBudgets: Readonly<Record<string, number>>;
  readonly today: LocalDate;
  readonly urlFor: MediaUrlFor;
};

const settledStudioState = (garment: Garment): StudioState => {
  if (garment.studioError !== null) {
    return { status: 'failed' };
  }
  return { status: garment.images.studio === undefined ? 'idle' : 'succeeded' };
};

export const toGarmentView = ({
  garment,
  studioProgress,
  facts,
  categoryBudgets,
  laundryDays,
  today,
  urlFor,
}: GarmentViewInput): GarmentView => {
  const chosen = displayImage(garment);
  const wears = facts?.wears ?? 0;
  const lastWornOn = facts?.lastWornOn ?? null;
  return {
    id: garment.id,
    washedOn: garment.washedOn,
    washedAfterWear: garment.washedAfterWear,
    ...careFromDates(garment, facts?.dates ?? [], today, {
      categoryBudgets,
      laundryDays,
    }),
    status: garment.status,
    name: garment.name,
    category: garment.category,
    subcategory: garment.subcategory,
    slots: garment.slots,
    warmth: garment.warmth,
    rainOk: garment.rainOk,
    formality: garment.formality,
    wearBudget: garment.wearBudget,
    effectiveBudget: effectiveWearBudget(garment, categoryBudgets),
    colors: garment.colors,
    pattern: garment.pattern,
    material: garment.material,
    fit: garment.fit,
    sleeve: garment.sleeve,
    brand: garment.brand,
    notes: garment.notes,
    price: garment.price,
    purchasedOn: garment.purchasedOn,
    imageChoice: garment.imageChoice,
    revision: garment.revision,
    processingError: garment.processingError,
    studioError: garment.studioError,
    studioState: studioProgress ?? settledStudioState(garment),
    image:
      chosen === undefined
        ? undefined
        : imageView(
            chosen,
            chosen === garment.images.studio ? 'contain' : 'cover',
            urlFor,
          ),
    original: imageView(garment.images.original, 'cover', urlFor),
    studio: imageView(garment.images.studio, 'contain', urlFor),
    wears,
    wearsLastSevenDays: wearsInLastSevenDays(facts?.dates ?? [], today),
    lastWornOn,
    daysSinceWorn: lastWornOn === null ? null : daysBetween(lastWornOn, today),
    costPerWear:
      garment.price === null || wears === 0
        ? null
        : Math.round((garment.price / wears) * centsPerUnit) / centsPerUnit,
  };
};
