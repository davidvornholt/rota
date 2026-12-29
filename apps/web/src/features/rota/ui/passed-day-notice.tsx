import { Link } from '@tanstack/react-router';
import { formatDayMonth, type LocalDate } from '#/shared/time/local-date.ts';
import { linkButtonClass } from '#/shared/ui/classes.ts';
import { Notice } from '#/shared/ui/notice.tsx';

export const PassedDayNotice = ({ day }: { readonly day: LocalDate }) => (
  <Notice className="mb-6" live={true}>
    {formatDayMonth(day)} is over, so changes to it can no longer be saved. Copy
    what you still need before you open today.
    <span className="mt-2 block">
      <Link className={linkButtonClass} ignoreBlocker={true} to="/">
        Open today
      </Link>
    </span>
  </Notice>
);
