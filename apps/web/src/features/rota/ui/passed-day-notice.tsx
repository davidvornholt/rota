import { formatDayMonth, type LocalDate } from '#/shared/time/local-date.ts';
import { linkButtonClass } from '#/shared/ui/classes.ts';
import { Notice } from '#/shared/ui/notice.tsx';
import type { PassedDay } from './use-passed-day.ts';

export const PassedDayNotice = ({
  day,
  passedDay: { today, held, opening, failed, openToday },
}: {
  readonly day: LocalDate;
  readonly passedDay: PassedDay;
}) =>
  held && today !== null ? (
    <Notice className="mb-6" live={true}>
      {day === today
        ? `It is ${formatDayMonth(today)} now. Save or copy what you still need before you open today.`
        : `${formatDayMonth(day)} is over, so changes to it can no longer be saved. Copy what you still need before you open today.`}
      {failed ? ' Could not load today. Try again.' : null}
      <span className="mt-2 block">
        <button
          className={linkButtonClass}
          disabled={opening}
          onClick={openToday}
          type="button"
        >
          {opening ? 'Opening today …' : 'Open today'}
        </button>
      </span>
    </Notice>
  ) : null;
