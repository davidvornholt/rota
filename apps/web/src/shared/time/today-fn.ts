import { createServerFn } from '@tanstack/react-start';
import { Effect, Layer } from 'effect';
import { sessionRequired } from '#/shared/auth/auth-middleware.ts';
import { featureRuntime } from '#/shared/runtime/infrastructure.ts';
import type { LocalDate } from './local-date.ts';
import { readWardrobeClock } from './wardrobe-clock.ts';

const runtime = featureRuntime('today', () => Layer.empty);

/** The day it is now where the wardrobe stands. */
export const todayFn = createServerFn({ method: 'GET' })
  .middleware([sessionRequired])
  .handler(
    (): Promise<LocalDate> =>
      runtime.run(
        Effect.map(readWardrobeClock(), (clock) => clock.actualToday),
      ),
  );
