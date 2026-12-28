import { describe, expect, it } from 'bun:test';
import { Effect } from 'effect';
import type { Garment } from '#/shared/data/garment.ts';
import { makeResumableReading, readingStopped } from './resume-reading.ts';

const id = 'garment-1';

/** One garment whose readings end without storing anything. */
const setUp = () => {
  const state = {
    status: 'processing' as Garment['status'],
    running: false,
    readings: 0,
    errors: [] as Array<string>,
  };
  const reading = makeResumableReading({
    garments: {
      byId: () => Effect.sync(() => ({ id, status: state.status }) as Garment),
      markProcessingError: (_id, message) =>
        Effect.sync(() => {
          state.errors.push(message);
          state.status = 'review';
        }),
    },
    running: () => state.running,
    process: () =>
      Effect.sync(() => {
        state.readings += 1;
      }),
  });
  return { state, reading };
};

describe('resuming a reading', () => {
  it('reads a garment again that waits since before a restart', async () => {
    const { state, reading } = setUp();
    await Effect.runPromise(reading.resume(id));
    expect(state).toMatchObject({ readings: 1, errors: [] });
  });

  it('leaves a running reading alone', async () => {
    const { state, reading } = setUp();
    await Effect.runPromise(reading.process(id));
    state.running = true;
    await Effect.runPromise(reading.resume(id));
    expect(state).toMatchObject({ readings: 1, errors: [] });
  });

  it('shows the failure instead of paying for a second reading', async () => {
    const { state, reading } = setUp();
    await Effect.runPromise(reading.process(id));
    await Effect.runPromise(reading.resume(id));
    await Effect.runPromise(reading.resume(id));
    expect(state).toMatchObject({ readings: 1, errors: [readingStopped] });
  });

  it('leaves a garment alone that was read since it was listed', async () => {
    const { state, reading } = setUp();
    await Effect.runPromise(reading.process(id));
    state.status = 'active';
    await Effect.runPromise(reading.resume(id));
    expect(state.errors).toEqual([]);
  });
});
