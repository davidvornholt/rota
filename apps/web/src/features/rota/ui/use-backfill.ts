import { useState } from 'react';
import type { UnloggedGap } from '../schemas/today-view.ts';
import { backfillFn } from '../services/today-fns.ts';

/** Fills in a day without a log from the prompt on Today, until it is dismissed. */
export const useBackfill = () => {
  const [dismissed, setDismissed] = useState(false);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const copy = (gap: UnloggedGap, onLogged: () => Promise<void>) => {
    setPending(true);
    setError('');
    backfillFn({ data: { date: gap.from, copyFrom: gap.lastLogged } })
      .then(() => {
        setDismissed(true);
        return onLogged();
      })
      .catch((failure: unknown) =>
        setError(
          failure instanceof Error
            ? failure.message
            : 'Could not log the day. Try again.',
        ),
      )
      .finally(() => setPending(false));
  };
  return {
    dismissed,
    dismiss: () => setDismissed(true),
    error,
    pending,
    copy,
  };
};
