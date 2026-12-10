import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';

import {
  categoryDefaults,
  hasWearBudget,
  type ImageChoice,
  isCategory,
  slotLabel,
} from '#/shared/data/garment-types.ts';
import type { GarmentView } from '#/shared/data/garment-view.ts';
import { formatDayMonth } from '#/shared/time/local-date.ts';
import {
  frameClass,
  inkButtonClass,
  linkButtonClass,
  quietButtonClass,
} from '#/shared/ui/classes.ts';
import { ConfirmButton } from '#/shared/ui/confirm-button.tsx';
import { EnlargeableFigure } from '#/shared/ui/enlargeable-figure.tsx';
import { FailureNotice } from '#/shared/ui/failure-notice.tsx';
import { GarmentCareControl } from './garment-care-control.tsx';
import { GarmentForm } from './garment-form.tsx';
import { ReplacePhotoControl } from './replace-photo-control.tsx';
import { StudioRenderControl } from './studio-render-control.tsx';
import { useGarmentDetail } from './use-garment-detail.ts';

const Fact = ({
  label,
  value,
}: {
  readonly label: string;
  readonly value: ReactNode;
}) => (
  <div className="border-rule border-t py-3">
    <dt className="type-eyebrow">{label}</dt>
    <dd className="type-display mt-1 text-2xl text-ink">{value}</dd>
  </div>
);

const failureMessage = (error: unknown) =>
  error instanceof Error && error.message !== ''
    ? error.message
    : 'That did not go through. Try again.';

type PictureProps = {
  readonly garment: GarmentView;
  readonly onChoose: (choice: ImageChoice) => void;
  readonly choosing: boolean;
  readonly replaceControl: ReactNode;
  readonly renderControl: ReactNode;
  readonly onCare: (action: 'laundry' | 'washed') => void;
  readonly carePending: boolean;
};

/** The picture and the facts beside it; sticky on wide screens while the form scrolls. */
const Picture = ({
  garment,
  onChoose,
  choosing,
  replaceControl,
  renderControl,
  onCare,
  carePending,
}: PictureProps) => (
  <div className="lg:sticky lg:top-8">
    <EnlargeableFigure
      caption={garment.imageChoice === 'studio' ? 'Studio render' : 'Photo'}
      colors={garment.colors}
      image={garment.image}
      loading="eager"
      name={garment.name}
      sizes="(min-width: 1024px) 27rem, 100vw"
    />
    <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1">
      {garment.studio !== undefined && garment.original !== undefined ? (
        <button
          aria-busy={choosing}
          className={linkButtonClass}
          disabled={choosing}
          onClick={() =>
            onChoose(garment.imageChoice === 'studio' ? 'original' : 'studio')
          }
          type="button"
        >
          {garment.imageChoice === 'studio'
            ? 'Show the photo instead'
            : 'Show the studio picture'}
        </button>
      ) : null}
    </div>
    <div className="mt-3">{replaceControl}</div>
    {renderControl}
    {garment.status === 'active' ? (
      <div className="mt-4 flex items-center gap-3">
        <Link
          className={quietButtonClass}
          to="/"
          search={{ garment: garment.id }}
        >
          Build an outfit
        </Link>
        <GarmentCareControl
          garment={garment}
          onCare={onCare}
          pending={carePending}
          disabled={choosing}
        />
      </div>
    ) : null}
    <dl className="mt-6 grid grid-cols-2 gap-x-6 border-rule border-b">
      <Fact
        label="Worn"
        value={garment.wears === 0 ? 'Never' : `${garment.wears}×`}
      />
      <Fact label="Last 7 days" value={`${garment.wearsLastSevenDays}×`} />
      <Fact
        label="Last worn"
        value={
          garment.lastWornOn === null ? '—' : formatDayMonth(garment.lastWornOn)
        }
      />
      {hasWearBudget(garment) ? (
        <Fact
          label="Wears since washing"
          value={
            <span className="flex min-h-11 flex-wrap items-center gap-x-3">
              <span role="status">
                {garment.wearsSinceWash} / {garment.effectiveBudget}
              </span>
              {garment.status === 'active' &&
              !garment.inLaundry &&
              garment.wearsSinceWash > 0 ? (
                <button
                  aria-busy={carePending}
                  className={`${linkButtonClass} font-sans tracking-normal disabled:cursor-not-allowed disabled:opacity-50`}
                  disabled={choosing || carePending}
                  onClick={() => onCare('washed')}
                  type="button"
                >
                  Mark clean
                </button>
              ) : null}
            </span>
          }
        />
      ) : null}
      <Fact
        label="Cost per wear"
        value={
          garment.costPerWear === null
            ? '—'
            : `€${garment.costPerWear.toFixed(2)}`
        }
      />
    </dl>
  </div>
);

type LifecycleProps = {
  readonly garment: GarmentView;
  readonly onRetire: () => void;
  readonly onRestore: () => void;
  readonly onDelete: () => void;
  readonly pending: boolean;
};

/** Retire, bring back, delete: the actions that change what the garment is. */
const Lifecycle = ({
  garment,
  onRetire,
  onRestore,
  onDelete,
  pending,
}: LifecycleProps) => (
  <div className="mt-10 flex flex-wrap items-center gap-3 border-rule border-t pt-6">
    {garment.status === 'retired' ? (
      <button
        aria-busy={pending}
        className={quietButtonClass}
        disabled={pending}
        onClick={onRestore}
        type="button"
      >
        Bring back into rotation
      </button>
    ) : (
      <button
        aria-busy={pending}
        className={quietButtonClass}
        disabled={pending}
        onClick={onRetire}
        type="button"
      >
        Retire from rotation
      </button>
    )}
    <ConfirmButton
      confirmLabel="Delete for good"
      disabled={garment.wears > 0}
      label="Delete"
      onConfirm={onDelete}
      pending={pending}
      title={
        garment.wears > 0
          ? 'A garment with wear history is retired, not deleted.'
          : undefined
      }
      tone="link"
    />
  </div>
);

/** One garment: its picture, its facts, and every field open to correction. */
export const GarmentDetailPage = ({
  initial,
  categoryBudgets,
}: {
  readonly initial: GarmentView;
  readonly categoryBudgets: Readonly<Record<string, number>>;
}) => {
  const {
    garment,
    edit,
    setEdit,
    saved,
    setSaved,
    save,
    choose,
    care,
    replace,
    retire,
    restore,
    remove,
    instructions,
    setInstructions,
    retryStudio,
    failure,
    lifecyclePending,
  } = useGarmentDetail(initial);
  const categoryBudget =
    categoryBudgets[edit.category] ??
    (isCategory(edit.category) ? categoryDefaults[edit.category].budget : 2);
  return (
    <div className={frameClass}>
      <p className="type-eyebrow">
        <Link className="hover:text-ink" to="/wardrobe">
          Wardrobe
        </Link>
        <span> / </span>
        {garment.slots.map((slot) => slotLabel[slot]).join(', ')}
        {garment.status === 'retired' ? ' · retired' : ''}
      </p>
      <div className="mt-2 grid gap-8 lg:grid-cols-12 lg:gap-12">
        <div className="lg:col-span-5">
          <Picture
            choosing={lifecyclePending}
            onCare={(action) => care.mutate(action)}
            carePending={care.isPending}
            garment={garment}
            onChoose={(choice) => choose.mutate(choice)}
            replaceControl={
              <ReplacePhotoControl
                complete={replace.isSuccess}
                disabled={lifecyclePending}
                error={replace.error}
                hasStudio={garment.studio !== undefined}
                onPick={(file) => replace.mutate(file)}
                pending={replace.isPending}
              />
            }
            renderControl={
              <StudioRenderControl
                context="wardrobe"
                garment={garment}
                instructions={instructions}
                onInstructionsChange={setInstructions}
                onRender={() => {
                  setSaved(false);
                  retryStudio.mutate();
                }}
                pending={retryStudio.isPending}
                disabled={
                  lifecyclePending ||
                  edit.colors.length === 0 ||
                  edit.slots.length === 0
                }
                error={retryStudio.error}
                complete={retryStudio.isSuccess}
              />
            }
          />
        </div>
        <div className="lg:col-span-7">
          <form
            className="grid gap-6"
            onSubmit={(event) => {
              event.preventDefault();
              setSaved(false);
              save.mutate();
            }}
          >
            <fieldset className="grid gap-6" disabled={retryStudio.isPending}>
              <GarmentForm
                categoryBudget={categoryBudget}
                onChange={(next) => {
                  setSaved(false);
                  setEdit(next);
                }}
                value={edit}
              />
            </fieldset>
            {failure === undefined ? null : (
              <FailureNotice message={failureMessage(failure)} />
            )}
            <div className="flex flex-wrap items-center gap-3">
              <button
                aria-busy={save.isPending}
                className={inkButtonClass}
                disabled={
                  lifecyclePending ||
                  edit.slots.length === 0 ||
                  edit.colors.length === 0
                }
                type="submit"
              >
                {save.isPending ? 'Saving …' : 'Save changes'}
              </button>
              {saved ? (
                <span className="text-ink-muted text-sm" role="status">
                  Saved
                </span>
              ) : null}
            </div>
          </form>
          <Lifecycle
            garment={garment}
            onDelete={() => remove.mutate()}
            onRestore={() => restore.mutate()}
            onRetire={() => retire.mutate()}
            pending={lifecyclePending}
          />
        </div>
      </div>
    </div>
  );
};
