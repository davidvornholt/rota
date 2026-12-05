import { Context, Effect, Layer } from 'effect';
import { makeCollageRenderer } from './collage-service.ts';
import { openaiConnection } from './openai-connection.ts';

/** Outfit collages come from GPT-Image-2.5 Sunburst; 2.6 was no faster and no better in rota#175. */
const collageModel = 'gpt-image-2.5-sunburst';

export class CollageRenderer extends Context.Service<CollageRenderer>()(
  'shared/CollageRenderer',
  {
    make: openaiConnection(collageModel, 'Outfit collage').pipe(
      Effect.flatMap(makeCollageRenderer),
    ),
  },
) {
  static readonly layer = Layer.effect(CollageRenderer, CollageRenderer.make);
}
