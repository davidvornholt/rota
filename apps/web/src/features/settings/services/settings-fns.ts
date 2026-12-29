import { createServerFn } from '@tanstack/react-start';
import { Effect } from 'effect';

import { sessionRequired } from '#/shared/auth/auth-middleware.ts';
import type { Settings } from '#/shared/data/settings.ts';
import { SettingsRepository } from '#/shared/data/settings-repository.ts';
import type { LocalDate } from '#/shared/time/local-date.ts';
import { readWardrobeClock } from '#/shared/time/wardrobe-clock.ts';
import type { Location } from '#/shared/weather/location.ts';
import { WeatherApi } from '#/shared/weather/open-meteo.ts';
import {
  decodeLocationQuery,
  decodeRotationSettingsInput,
  decodeSaveLocationInput,
} from '../schemas/settings-input.ts';
import { settingsRuntime as runtime } from './settings-runtime.ts';

export const readSettingsFn = createServerFn({ method: 'GET' })
  .middleware([sessionRequired])
  .handler(
    (): Promise<Settings> =>
      runtime.run(
        Effect.flatMap(SettingsRepository, (settings) => settings.read()),
      ),
  );

/** The day it is where the wardrobe stands. */
export const wardrobeDayFn = createServerFn({ method: 'GET' })
  .middleware([sessionRequired])
  .handler(
    (): Promise<LocalDate> =>
      runtime.run(
        Effect.map(readWardrobeClock(), (clock) => clock.actualToday),
      ),
  );

export const searchLocationsFn = createServerFn({ method: 'GET' })
  .middleware([sessionRequired])
  .validator((input: unknown) => decodeLocationQuery(input))
  .handler(
    ({ data }): Promise<ReadonlyArray<Location>> =>
      runtime.run(
        Effect.flatMap(WeatherApi, (weather) =>
          weather.searchLocations(data.query),
        ),
      ),
  );

export const saveLocationFn = createServerFn({ method: 'POST' })
  .middleware([sessionRequired])
  .validator((input: unknown) => decodeSaveLocationInput(input))
  .handler(
    ({ data }): Promise<Settings> =>
      runtime.run(
        Effect.gen(function* () {
          const settings = yield* SettingsRepository;
          yield* settings.saveLocation(data.location);
          return yield* settings.read();
        }),
      ),
  );

export const saveRotationSettingsFn = createServerFn({ method: 'POST' })
  .middleware([sessionRequired])
  .validator((input: unknown) => decodeRotationSettingsInput(input))
  .handler(
    ({ data }): Promise<Settings> =>
      runtime.run(
        Effect.gen(function* () {
          const settings = yield* SettingsRepository;
          yield* settings.saveRotation(data, data.revision);
          return yield* settings.read();
        }),
      ),
  );
