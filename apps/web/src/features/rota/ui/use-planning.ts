import { useRouter } from '@tanstack/react-router';
import { useEffect, useRef, useState } from 'react';
import type { OutfitEntry } from '#/shared/data/wear-log-repository.ts';
import type { PlanningView } from '../schemas/planning-view.ts';
import { dayEntries } from './day-entries.ts';
import { usePlanSave } from './use-plan-save.ts';
import { usePlanningDraft } from './use-planning-draft.ts';
import { usePlanningMutation } from './use-planning-mutation.ts';

export const usePlanning = (
  initial: PlanningView,
  seed: {
    readonly garment: string | undefined;
    readonly outfit: string | undefined;
  },
) => {
  const router = useRouter();
  const [view, setView] = useState(initial);
  const {
    garment,
    savedOutfit,
    slot,
    entries,
    setEntries,
    basedOn,
    setBasedOn,
    markChanged,
  } = usePlanningDraft(initial, seed);
  const [pinned, setPinned] = useState<ReadonlyArray<string>>(
    seed.garment === undefined ? [] : [seed.garment],
  );
  const [message, setMessage] = useState('');
  const [typedNote, setTypedNote] = useState<string | null>(null);
  const savedNote = view.day.occasion ?? '';
  useEffect(() => {
    setView(initial);
  }, [initial]);
  const mutation = usePlanningMutation({
    view,
    seed,
    setView,
    setEntries,
    setBasedOn,
    setPinned,
    setMessage,
  });
  const planSave = usePlanSave((draft) =>
    mutation.mutateAsync({ action: 'plan', ...draft }),
  );
  const select = (next: ReadonlyArray<OutfitEntry>, source: string | null) => {
    setEntries(next);
    setBasedOn(source);
    setPinned((ids) =>
      ids.filter((id) => next.some((entry) => entry.garmentId === id)),
    );
    setMessage('');
    planSave.save({ entries: next, basedOn: source });
  };
  const consumedSeedRef = useRef('');
  // eslint-disable-next-line react-hooks/exhaustive-deps -- The ref lets each seed act only once.
  useEffect(() => {
    if (mutation.recovering) {
      return;
    }
    const key = `${seed.garment ?? ''}:${seed.outfit ?? ''}`;
    if (consumedSeedRef.current === key) {
      return;
    }
    consumedSeedRef.current = key;
    if (initial.day.worn !== null) {
      return;
    }
    if (garment !== undefined && slot !== undefined) {
      select([{ slot, garmentId: garment.id }], null);
      setPinned([garment.id]);
    } else if (savedOutfit !== undefined) {
      select(savedOutfit.entries, savedOutfit.name);
      setPinned([]);
    }
  });
  return {
    refresh: () => {
      router.invalidate().catch(() => undefined);
    },
    view,
    // A day recorded as worn shows what was worn, also when a change's
    // response reports it before the page has reloaded.
    entries: view.day.worn === null ? entries : dayEntries(view),
    setEntries: (next: ReadonlyArray<OutfitEntry>) => select(next, basedOn),
    pinned,
    basedOn,
    note: {
      text: typedNote ?? savedNote,
      write: setTypedNote,
      // The server trims the note it saves.
      unsaved:
        view.day.worn === null &&
        typedNote !== null &&
        typedNote.trim() !== savedNote,
    },
    message: mutation.recovering
      ? 'Checking for an ongoing suggestion …'
      : message,
    suggesting:
      mutation.isPending &&
      (mutation.variables?.action === 'suggest' ||
        mutation.variables?.action === 'resume-suggestion'),
    busy:
      mutation.recovering ||
      (mutation.isPending && mutation.variables?.action !== 'plan'),
    planSave,
    failure: mutation.variables?.action === 'plan' ? null : mutation.error,
    change: mutation.mutateAsync,
    care: (id: string, care: 'laundry' | 'washed' | 'postpone') =>
      mutation.mutateAsync({
        action: 'care',
        ids: [id],
        care,
        draft:
          care === 'laundry' && view.day.worn === null
            ? { entries, basedOn }
            : null,
      }),
    pin: (id: string) => {
      markChanged();
      setPinned((ids) =>
        ids.includes(id) ? ids.filter((item) => item !== id) : [...ids, id],
      );
    },
  };
};
export type PlanningController = ReturnType<typeof usePlanning>;
