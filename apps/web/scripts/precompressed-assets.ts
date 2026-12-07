/**
 * Brotli and gzip copies of the hashed client assets, written next to each
 * file at build time and chosen per request by serve.ts. Neither the server nor
 * the proxy in front of it compresses, so without them a first visit downloads
 * every script and stylesheet at full size.
 */

import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { brotliCompress, constants, gzip } from 'node:zlib';
import type { Plugin } from 'vite';

type Encoding = {
  readonly name: 'br' | 'gzip';
  readonly suffix: string;
  readonly compress: (data: Buffer) => Promise<Buffer>;
};

const brotli = promisify(brotliCompress);
const gzipAsync = promisify(gzip);

// In order of preference: brotli is smaller, and every current browser
// accepts it over HTTPS.
export const encodings: ReadonlyArray<Encoding> = [
  {
    name: 'br',
    suffix: '.br',
    compress: (data) =>
      brotli(data, {
        params: {
          [constants.BROTLI_PARAM_QUALITY]: constants.BROTLI_MAX_QUALITY,
        },
      }),
  },
  {
    name: 'gzip',
    suffix: '.gz',
    compress: (data) =>
      gzipAsync(data, { level: constants.Z_BEST_COMPRESSION }),
  },
];

const compressible = /\.(?:css|js|json|svg)$/u;
// Below this, the encoding headers cost about as much as they save.
const minimumBytes = 1024;
const zeroQuality = /^q=0(?:\.0*)?$/u;

/** The encodings an Accept-Encoding header allows, ignoring any with q=0. */
export const acceptedEncodings = (header: string | null): Set<string> =>
  new Set(
    (header ?? '').split(',').flatMap((part) => {
      const [name = '', ...parameters] = part.toLowerCase().split(';');
      const refused = parameters.some((parameter) =>
        zeroQuality.test(parameter.trim()),
      );
      return refused ? [] : [name.trim()];
    }),
  );

export const precompressAssets = (): Plugin => ({
  name: 'rota:precompress-assets',
  apply: 'build',
  applyToEnvironment: (environment) => environment.name === 'client',
  async writeBundle(options, bundle) {
    const outDir = options.dir;
    if (outDir === undefined) {
      return;
    }
    const files = Object.keys(bundle).filter((fileName) =>
      compressible.test(fileName),
    );
    await Promise.all(
      files.map(async (fileName) => {
        const path = join(outDir, fileName);
        const data = await readFile(path);
        if (data.byteLength < minimumBytes) {
          return;
        }
        await Promise.all(
          encodings.map(async ({ suffix, compress }) =>
            writeFile(`${path}${suffix}`, await compress(data)),
          ),
        );
      }),
    );
  },
});
