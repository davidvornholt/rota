import { formatDayMonth, type LocalDate } from '#/shared/time/local-date.ts';
import { linkButtonClass } from '#/shared/ui/classes.ts';
import { Notice } from '#/shared/ui/notice.tsx';

export const PassedDayNotice = ({
  day,
  today,
  onOpenToday,
}: {
  readonly day: LocalDate;
  readonly today: LocalDate;
  readonly onOpenToday: () => void;
}) => (
  <Notice className="mb-6" live={true}>
    {day === today
      ? `It is ${formatDayMonth(today)} now. Save or copy what you still need before you open today.`
      : `${formatDayMonth(day)} is over, so changes to it can no longer be saved. Copy what you still need before you open today.`}
    <span className="mt-2 block">
      <button className={linkButtonClass} onClick={onOpenToday} type="button">
        Open today
      </button>
    </span>
  </Notice>
);
