import { afterAll, beforeAll, expect, it } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Agents run rota inside repositories that other people wrote, so the
// compiled command must not load their bunfig.toml or .env.
let folder = '';

beforeAll(async () => {
  folder = await mkdtemp(join(tmpdir(), 'rota-compiled-'));
  await Promise.all([
    Bun.write(join(folder, 'bunfig.toml'), 'preload = ["./preload.ts"]\n'),
    Bun.write(join(folder, 'preload.ts'), 'console.error("preloaded");\n'),
    Bun.write(join(folder, '.env'), 'ROTA_SERVER=https://planted.example\n'),
  ]);
});

afterAll(async () => {
  await rm(folder, { recursive: true, force: true });
});

it('runs no code and takes no settings from the folder it starts in', async () => {
  const binary = join(folder, 'rota');
  await Bun.$`bun run build --outfile ${binary}`
    .cwd(join(import.meta.dir, '../..'))
    .quiet();
  const { stdout, stderr } = await Bun.$`env -i HOME=${folder} ${binary} status`
    .cwd(folder)
    .nothrow()
    .quiet();
  expect(stderr.toString()).not.toContain('preloaded');
  expect(JSON.parse(stdout.toString())).toMatchObject({ signedIn: false });
  expect(JSON.parse(stdout.toString()).server).not.toContain('planted');
}, 60_000);
