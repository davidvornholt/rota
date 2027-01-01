import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { currentPersonFn } from '#/shared/auth/session-fn.ts';
import { createSubmissionIds } from '#/shared/forms/submission-ids.ts';
import {
  fieldClass,
  frameClass,
  quietButtonClass,
  signalButtonClass,
} from '#/shared/ui/classes.ts';
import { IconButton } from '#/shared/ui/icon-button.tsx';
import { Notice } from '#/shared/ui/notice.tsx';
import {
  accessFn,
  cancelCodeFn,
  inviteFn,
  peopleFn,
  type Person,
  recoverFn,
} from '../services/people-fns.ts';
import { AccessCode, type IssuedCode } from './access-code.tsx';
import { PersonAccess } from './person-access.tsx';
import { UsagePanel } from './usage-panel.tsx';

// An administrator reads these dates where they are, which can be another time
// zone than the one the outfits are planned in.
const deviceDate = (value: Date | string | number): string =>
  // eslint-disable-next-line standards/no-process-time-zone -- the device's time zone is meant here
  new Date(value).toLocaleDateString();

export const PeoplePage = () => {
  const formId = useId();
  const queryClient = useQueryClient();
  const people = useQuery({ queryKey: ['people'], queryFn: () => peopleFn() });
  // eslint-disable-next-line standards/no-unread-query-error -- without it, only the label of the own row is less precise, and the query retries by itself.
  const currentPerson = useQuery({
    queryKey: ['current-person'],
    queryFn: () => currentPersonFn(),
  });
  const [name, setName] = useState('');
  const [submissionIds] = useState(createSubmissionIds);
  const [issuedCode, setIssuedCode] = useState<IssuedCode | null>(null);
  const action = useMutation({
    mutationFn: async (operation: () => Promise<unknown>) => {
      await operation();
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['people'] }),
  });
  return (
    <div className={frameClass}>
      <p className="type-eyebrow">Administration</p>
      <h1 className="type-display mt-3 text-5xl">People</h1>
      <p className="text-ink-muted mt-4">
        Manage access, look through wardrobes, and follow API usage.
      </p>
      <form
        className="mt-8 flex max-w-lg flex-wrap items-end gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          action.mutate(async () => {
            const result = await inviteFn({
              data: { name, submissionId: submissionIds.idFor(name.trim()) },
            });
            submissionIds.settle();
            setIssuedCode({
              code: result.code,
              name: name.trim(),
              recovery: false,
            });
            setName('');
          });
        }}
      >
        <label className="flex-1" htmlFor={`${formId}-invite-name`}>
          Name
          <input
            className={fieldClass}
            id={`${formId}-invite-name`}
            maxLength={80}
            onChange={(event) => setName(event.target.value)}
            required={true}
            value={name}
          />
        </label>
        <button
          className={issuedCode ? quietButtonClass : signalButtonClass}
          disabled={action.isPending}
          type="submit"
        >
          Create invitation
        </button>
      </form>
      {issuedCode ? (
        <AccessCode
          value={issuedCode}
          key={issuedCode.code}
          onHide={() => setIssuedCode(null)}
        />
      ) : null}
      {action.isError ? (
        <Notice className="mt-4" live={true}>
          {action.error.message}
        </Notice>
      ) : null}
      {people.isError ? (
        <Notice className="mt-4">
          People could not be loaded. Refresh to try again.
        </Notice>
      ) : null}
      <ul className="divide-rule border-rule mt-8 divide-y border-y">
        {people.data?.map((person) => (
          <li
            className="flex flex-wrap items-center justify-between gap-4 py-5"
            key={person.id}
          >
            <div>
              <h2 className="text-xl">{person.name}</h2>
              <p className="text-ink-muted mt-1 text-sm">
                {personStatus(person)} · Last active:{' '}
                {person.lastActiveAt
                  ? deviceDate(person.lastActiveAt)
                  : 'Not yet'}
              </p>
              {person.codeExpiresAt ? (
                <p className="text-ink-muted text-sm">
                  Code expires {deviceDate(person.codeExpiresAt)}
                </p>
              ) : null}
            </div>
            <div className="flex flex-wrap items-start gap-2">
              {currentPerson.data?.id === person.id ? (
                <IconButton
                  icon="edit"
                  label="Open my wardrobe"
                  linkOptions={{ to: '/wardrobe' }}
                />
              ) : (
                <IconButton
                  icon="eye"
                  label={`View ${person.name}’s wardrobe`}
                  linkOptions={{
                    params: { memberId: person.id },
                    to: '/people/$memberId',
                  }}
                />
              )}
              <PersonAccess
                person={person}
                pending={action.isPending}
                onRecover={() =>
                  action.mutate(async () => {
                    const result = await recoverFn({
                      data: { memberId: person.id },
                    });
                    setIssuedCode({
                      code: result.code,
                      name: person.name,
                      recovery: person.registered,
                    });
                  })
                }
                onToggle={() =>
                  action.mutate(() =>
                    accessFn({
                      data: { id: person.id, enabled: !person.enabled },
                    }),
                  )
                }
                onCancel={() =>
                  action.mutate(async () => {
                    await cancelCodeFn({ data: { id: person.id } });
                    setIssuedCode(null);
                  })
                }
              />
            </div>
          </li>
        ))}
      </ul>
      <UsagePanel />
    </div>
  );
};

const personStatus = (person: Person) => {
  if (person.admin) {
    return 'Administrator';
  }
  if (!person.enabled) {
    return 'Suspended';
  }
  return person.registered ? 'Active' : 'Awaiting setup';
};
