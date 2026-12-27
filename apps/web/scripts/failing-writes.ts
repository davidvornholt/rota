import { Effect } from 'effect';
import { SqlClient } from 'effect/sql';

const maximumWrites = 50;

type Snapshot = ReadonlyMap<string, string>;

type Attempt = {
  readonly nth: number;
  /** Whether the action got as far as the write that was to fail. */
  readonly reached: boolean;
  /** Whether that write was for a table other than the bookkeeping. */
  readonly lost: boolean;
  readonly error: string | null;
  readonly changed: ReadonlyArray<string>;
};

const verdict = ({ nth, reached, lost, error, changed }: Attempt) => {
  if (error === null) {
    if (lost) {
      return `reports no error when write ${nth} fails.`;
    }
    return reached ? 'next' : 'done';
  }
  if (!reached) {
    return `fails without a failed write: ${error}`;
  }
  return changed.length === 0
    ? 'next'
    : `reports an error when write ${nth} fails, but its changes to ${changed.join(', ')} stay. Put its writes in one sql.withTransaction.`;
};

/**
 * Lets the caller make the nth write statement fail, whichever table it is for
 * and whichever part of the code sends it. `bookkeeping` names the tables that
 * record failures, which are emptied before each try and never compared.
 */
export const failingWrites = (bookkeeping: ReadonlyArray<string>) =>
  Effect.gen(function* () {
    const sql = yield* SqlClient.SqlClient;
    const tables = (yield* sql<{ readonly name: string }>`
      select tablename as name from pg_tables
      where schemaname = 'public' order by tablename
    `).map((row) => row.name);
    // Sequences keep their value when a transaction rolls back. The failure is
    // armed while "failing_write" counts as called.
    yield* sql`create sequence write_count`;
    yield* sql`create sequence failing_write`;
    yield* sql`create sequence lost_write`;
    yield* sql`create function fail_nth_write() returns trigger language plpgsql as $$
      begin
        if nextval('write_count') = (select last_value from failing_write where is_called) then
          if tg_argv[0] = 'false' then
            perform nextval('lost_write');
          end if;
          raise exception 'Injected failure of a write to %', tg_table_name;
        end if;
        return null;
      end;
    $$`;
    for (const table of tables) {
      const isBookkeeping = sql.literal(
        `'${String(bookkeeping.includes(table))}'`,
      );
      yield* sql`create trigger fail_nth_write
        before insert or update or delete on ${sql(table)}
        for each statement execute function fail_nth_write(${isBookkeeping})`;
    }

    const snapshot = Effect.gen(function* () {
      const contents = new Map<string, string>();
      for (const table of tables) {
        if (!bookkeeping.includes(table)) {
          const [row] = yield* sql<{ readonly rows: string | null }>`
            select jsonb_agg(to_jsonb(t) order by to_jsonb(t)::text)::text as rows
            from ${sql(table)} t
          `;
          contents.set(table, row?.rows ?? '');
        }
      }
      return contents as Snapshot;
    });

    const attempt = <A, E, R>(nth: number, action: Effect.Effect<A, E, R>) =>
      Effect.gen(function* () {
        for (const table of bookkeeping) {
          yield* sql`delete from ${sql(table)}`;
        }
        yield* sql`select setval('failing_write', ${nth}), setval('write_count', 1, false), setval('lost_write', 1, false)`;
        const result = yield* Effect.result(action);
        const [count] = yield* sql<{
          readonly reached: boolean;
          readonly lost: boolean;
        }>`
          select write_count.is_called and write_count.last_value >= ${nth} as reached,
                 lost_write.is_called as lost
          from write_count, lost_write
        `;
        yield* sql`select setval('failing_write', 1, false)`;
        return {
          result,
          reached: count?.reached === true,
          lost: count?.lost === true,
        };
      });

    /**
     * Runs an action with its first write failing, then its second, until it
     * gets through, and returns what is wrong with it, if anything. Each time
     * it reports an error, the database must be as it was: otherwise the wearer
     * reads "could not be saved" over a change that was half saved. Only
     * a failed bookkeeping write may go unreported.
     */
    return <A, E, R>(name: string, action: Effect.Effect<A, E, R>) =>
      Effect.gen(function* () {
        let found = 'next';
        for (let nth = 1; found === 'next' && nth <= maximumWrites; nth += 1) {
          const before = yield* snapshot;
          const { result, reached, lost } = yield* attempt(nth, action);
          const after = yield* snapshot;
          found = verdict({
            nth,
            reached,
            lost,
            error: result._tag === 'Failure' ? String(result.failure) : null,
            changed: tables.filter(
              (table) => before.get(table) !== after.get(table),
            ),
          });
        }
        return found === 'done' ? [] : [`${name}: ${found}`];
      });
  });
