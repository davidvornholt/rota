import type { GarmentView } from '#/shared/data/garment-view.ts';
import type { LocalDate } from '#/shared/time/local-date.ts';
import { IconButton } from '#/shared/ui/icon-button.tsx';
import { LaundryItem } from './laundry-item.tsx';
import { wearsStatus } from './laundry-lists.ts';

export const WornSinceWashing = ({
  garments,
  today,
  disabled,
  onBasket,
  onWashed,
}: {
  readonly garments: ReadonlyArray<GarmentView>;
  readonly today: LocalDate;
  readonly disabled: boolean;
  readonly onBasket: (id: string) => void;
  readonly onWashed: (id: string) => void;
}) =>
  garments.length === 0 ? null : (
    <section className="mt-6" aria-label="Worn since washing">
      <h2 className="type-eyebrow">Worn since washing</h2>
      <ul className="mt-2 divide-y divide-rule">
        {garments.map((garment) => (
          <LaundryItem
            key={garment.id}
            garment={garment}
            status={wearsStatus(garment, today)}
          >
            <div className="flex items-center">
              <IconButton
                icon="laundry"
                label={`Put in basket: ${garment.name}`}
                disabled={disabled}
                onClick={() => onBasket(garment.id)}
              />
              <IconButton
                icon="check"
                label={`Washed: ${garment.name}`}
                disabled={disabled}
                onClick={() => onWashed(garment.id)}
              />
            </div>
          </LaundryItem>
        ))}
      </ul>
    </section>
  );
