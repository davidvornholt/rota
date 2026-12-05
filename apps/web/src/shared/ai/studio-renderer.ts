import { Context, Effect, Layer } from 'effect';
import { openaiConnection } from './openai-connection.ts';
import { makeStudioRenderer } from './studio-service.ts';

/** Studio pictures come from GPT-Image-2.5 Flare, which kept garment details better than 2.6 in rota#175. */
const studioModel = 'gpt-image-2.5-flare';

export class StudioRenderer extends Context.Service<StudioRenderer>()(
  'shared/StudioRenderer',
  {
    make: openaiConnection(studioModel, 'Studio render').pipe(
      Effect.flatMap(makeStudioRenderer),
    ),
  },
) {
  static readonly layer = Layer.effect(StudioRenderer, StudioRenderer.make);
}
