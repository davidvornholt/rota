import { linkButtonClass, quietButtonClass } from '#/shared/ui/classes.ts';
import type { Person } from '../services/people-fns.ts';

export const PersonAccess = ({
  person,
  pending,
  onRecover,
  onToggle,
  onCancel,
}: {
  readonly person: Person;
  readonly pending: boolean;
  readonly onRecover: () => void;
  readonly onToggle: () => void;
  readonly onCancel: () => void;
}) =>
  person.admin ? null : (
    <details className="min-w-0">
      <summary className="text-ink decoration-rule-strong hover:decoration-ink min-h-11 cursor-pointer py-3 text-sm underline underline-offset-4">
        Manage access
      </summary>
      <div className="border-rule mt-3 flex flex-col items-start gap-3 border-l pl-4">
        {person.enabled ? (
          <button
            className={quietButtonClass}
            disabled={pending}
            onClick={onRecover}
            type="button"
          >
            {person.registered ? 'Issue recovery code' : 'Replace invitation'}
          </button>
        ) : null}
        <button
          className={person.enabled ? linkButtonClass : quietButtonClass}
          disabled={pending}
          onClick={onToggle}
          type="button"
        >
          {person.enabled ? 'Suspend access' : 'Restore access'}
        </button>
        {person.codeExpiresAt ? (
          <button
            className={linkButtonClass}
            disabled={pending}
            onClick={onCancel}
            type="button"
          >
            Cancel code
          </button>
        ) : null}
      </div>
    </details>
  );
