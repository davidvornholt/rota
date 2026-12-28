import { describe, expect, it } from 'bun:test';
import { Effect } from 'effect';
import { readingStopped, readOnce } from './read-once.ts';

const id = 'garment-1';

/** One garment whose readings end without storing anything. */
const setUp = () => {
  const state = { running: false, readings: 0, errors: [] as Array<string> };
  const process = readOnce({
    garments: {
      markProcessingError: (_id, message) =>
        Effect.sync(() => {
          state.errors.push(message);
        }),
    },
    running: () => state.running,
    read: () =>
      Effect.sync(() => {
        state.readings += 1;
      }),
  });
  return { state, process };
};

describe('reading a garment that waits', () => {
  it('reads one this process has not tried, such as after a restart', async () => {
    const { state, process } = setUp();
    await Effect.runPromise(process(id));
    expect(state).toMatchObject({ readings: 1, errors: [] });
  });

  it('leaves a running reading alone', async () => {
    const { state, process } = setUp();
    await Effect.runPromise(process(id));
    state.running = true;
    await Effect.runPromise(process(id));
    expect(state).toMatchObject({ readings: 1, errors: [] });
  });

  it('shows the failure instead of paying for a second reading', async () => {
    const { state, process } = setUp();
    await Effect.runPromise(process(id));
    await Effect.runPromise(process(id));
    expect(state).toMatchObject({ readings: 1, errors: [readingStopped] });
  });
});
