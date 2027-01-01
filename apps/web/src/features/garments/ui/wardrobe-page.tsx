import { Link, useRouter } from '@tanstack/react-router';
import { useId, useMemo, useRef, useState } from 'react';
import {
  type Slot,
  slotLabel,
  slotOrder,
} from '#/shared/data/garment-types.ts';
import { type GarmentView, isRendering } from '#/shared/data/garment-view.ts';
import { frameClass, tabActiveClass, tabClass } from '#/shared/ui/classes.ts';
import { GarmentFigure } from '#/shared/ui/garment-figure.tsx';
import { Swatches } from '#/shared/ui/swatches.tsx';
import type { WardrobeView } from '../services/garments-fns.ts';
import { DropOverlay } from './drop-overlay.tsx';
import { IntakeNoticeRow } from './intake-notice.tsx';
import { UploadControl } from './upload-control.tsx';
import { useGarmentPolling } from './use-garment-polling.ts';
import { usePhotoIntake } from './use-photo-intake.ts';
import { usePhotoUploads } from './use-photo-uploads.ts';
import { WaitingQueue } from './waiting-queue.tsx';

type Filter = 'all' | Slot;

/** All, then the positions the wardrobe fills, so pieces nobody owns do not crowd the row. */
const filtersFor = (
  garments: ReadonlyArray<GarmentView>,
  current: Filter,
): ReadonlyArray<{ readonly key: Filter; readonly label: string }> => [
  { key: 'all', label: 'All' },
  ...slotOrder
    .filter(
      (slot) =>
        slot === current ||
        garments.some((garment) => garment.slots.includes(slot)),
    )
    .map((slot) => ({ key: slot, label: slotLabel[slot] })),
];

const wearWords = (garment: GarmentView): string => {
  if (garment.wears === 0) {
    return 'Not worn yet';
  }
  const wears = `${garment.wears}×`;
  if (garment.daysSinceWorn === null) {
    return wears;
  }
  return `${wears} · ${garment.daysSinceWorn === 0 ? 'today' : `${garment.daysSinceWorn} d ago`}`;
};

const GarmentCell = ({ garment }: { readonly garment: GarmentView }) => (
  <li>
    <Link
      className="group hover:border-ink focus-visible:border-ink block border border-transparent p-1 transition-colors motion-safe:transition-transform motion-safe:duration-200 motion-safe:hover:-translate-y-0.5"
      params={{ garmentId: garment.id }}
      to="/wardrobe/$garmentId"
    >
      <GarmentFigure
        alt=""
        colors={garment.colors}
        image={garment.image}
        name={garment.name}
        sizes="(min-width: 1024px) 13rem, (min-width: 768px) 25vw, (min-width: 640px) 33vw, 50vw"
      />
      <span className="text-ink mt-2 block text-sm leading-snug">
        {garment.name}
      </span>
      <span className="mt-1 flex items-center justify-between gap-2">
        <span className="type-data text-ink-faint text-xs">
          {wearWords(garment)}
        </span>
        <Swatches colors={garment.colors} />
      </span>
    </Link>
  </li>
);

/**
 * The wardrobe: a contact sheet of every garment, with the ingest queue above
 * it while anything is still being read. A photo picked, pasted or dropped
 * shows a card in the queue at once, before it is sent; while a garment is
 * processing the page asks the loader for news every few seconds, so the card
 * fills in without a reload.
 */
export const WardrobePage = ({
  view,
  categoryBudgets,
}: {
  readonly view: WardrobeView;
  readonly categoryBudgets: Readonly<Record<string, number>>;
}) => {
  const router = useRouter();
  const headingId = useId();
  const [filter, setFilter] = useState<Filter>('all');
  const [showRetired, setShowRetired] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const refresh = () => {
    router.invalidate().catch(() => undefined);
  };
  const known = useMemo(
    () =>
      new Set(
        [...view.queue, ...view.active, ...view.retired].map(
          (garment) => garment.id,
        ),
      ),
    [view],
  );
  const uploads = usePhotoUploads({ known, onSent: refresh });
  const intake = usePhotoIntake({ onPictures: uploads.add });
  const waiting = view.queue.length + uploads.pending.length;

  const processing = [...view.queue, ...view.active, ...view.retired].some(
    (garment) => garment.status === 'processing' || isRendering(garment),
  );
  // A sent photo is a garment the loader has not shown yet; ask until it does.
  const unseen = uploads.pending.some((photo) => photo.state.phase === 'sent');
  useGarmentPolling(processing || unseen);
  const shown = (showRetired ? view.retired : view.active).filter(
    (garment) => filter === 'all' || garment.slots.includes(filter),
  );

  return (
    <div className={frameClass}>
      <div className="border-rule flex flex-wrap items-end justify-between gap-x-8 gap-y-4 border-b pb-4">
        <div>
          <h1
            className="type-display text-ink text-4xl sm:text-5xl"
            id={headingId}
            ref={headingRef}
            tabIndex={-1}
          >
            Wardrobe
          </h1>
          <p className="type-data text-ink-muted mt-1 text-sm">
            {view.active.length} garment{view.active.length === 1 ? '' : 's'}
            {view.retired.length > 0 ? ` · ${view.retired.length} retired` : ''}
            {waiting > 0 ? ` · ${waiting} waiting` : ''}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <UploadControl onIntake={intake.take} />
        </div>
      </div>
      {intake.notice === null ? null : (
        <IntakeNoticeRow
          key={intake.notice.id}
          notice={intake.notice}
          onDismiss={() => {
            headingRef.current?.focus();
            intake.dismiss();
          }}
        />
      )}

      {waiting > 0 ? (
        <WaitingQueue
          categoryBudgets={categoryBudgets}
          onChanged={refresh}
          onEmptied={() => headingRef.current?.focus()}
          queue={view.queue}
          uploads={uploads}
        />
      ) : null}

      <section aria-labelledby={headingId} className="mt-8">
        <div className="border-rule flex flex-wrap items-center justify-between gap-4 border-b">
          <div className="flex flex-wrap gap-5" role="tablist">
            {filtersFor([...view.active, ...view.retired], filter).map(
              (entry) => (
                <button
                  aria-selected={filter === entry.key}
                  className={[
                    tabClass,
                    filter === entry.key ? tabActiveClass : '',
                  ].join(' ')}
                  key={entry.key}
                  onClick={() => setFilter(entry.key)}
                  role="tab"
                  type="button"
                >
                  {entry.label}
                </button>
              ),
            )}
          </div>
          {view.retired.length > 0 ? (
            <label className="text-ink-muted inline-flex min-h-11 items-center gap-2 text-sm">
              <input
                checked={showRetired}
                className="border-rule-strong checked:bg-ink size-4 appearance-none border"
                onChange={(event) => setShowRetired(event.target.checked)}
                type="checkbox"
              />
              Retired
            </label>
          ) : null}
        </div>
        {shown.length === 0 ? (
          <p className="text-ink-muted mt-10 max-w-prose">
            {view.active.length === 0 && !showRetired
              ? 'Nothing here yet. Photograph a garment — on a bed or a floor in ordinary light is fine — or paste or drop a picture of one. It will be read, named, and rendered for the wardrobe.'
              : 'Nothing matches this filter.'}
          </p>
        ) : (
          <ul className="mt-4 grid grid-cols-2 gap-x-3 gap-y-6 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
            {shown.map((garment) => (
              <GarmentCell garment={garment} key={garment.id} />
            ))}
          </ul>
        )}
      </section>
      {intake.dragging ? <DropOverlay /> : null}
    </div>
  );
};
