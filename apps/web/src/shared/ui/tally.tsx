/**
 * The tally: one stroke per day a garment has been worn in its rotation, the
 * remaining days as ghost strokes. It is how Rota says "day 3 of 4" without a
 * number.
 */
export const Tally = ({
  day,
  of,
}: {
  readonly day: number;
  readonly of: number;
}) => (
  <span
    aria-label={`Day ${day} of ${of}`}
    className="inline-flex items-end gap-[3px]"
    role="img"
  >
    {Array.from({ length: of }, (_, index) => index + 1).map((stroke) => (
      <span
        aria-hidden="true"
        className={[
          'inline-block h-5 w-[3px]',
          stroke <= day ? 'bg-ink' : 'bg-rule',
        ].join(' ')}
        key={stroke}
      />
    ))}
  </span>
);
