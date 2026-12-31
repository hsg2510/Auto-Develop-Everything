import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { platformFile } from './installed.js';

let folder = '';
beforeEach(async () => {
    folder = await realpath(await mkdtemp(path.join(tmpdir(), 'ade-installed-test-')));
});
afterEach(() => rm(folder, { recursive: true, force: true }));

it.each([
    ['inside of', 'node_modules/@vendor/cli/node_modules/@vendor/cli-linux-x64'],
    ['beside', 'node_modules/@vendor/cli-linux-x64'],
])('AI-PROVIDER-19 finds the package for the platform %s its owner', async (_where, place) => {
    const owner = path.join(folder, 'node_modules/@vendor/cli');
    await mkdir(owner, { recursive: true });
    expect(platformFile(owner, 'cli-linux-x64', 'cli')).toBeUndefined();
    await mkdir(path.join(folder, place), { recursive: true });
    await writeFile(path.join(folder, place, 'cli'), '');
    expect(platformFile(owner, 'cli-linux-x64', 'cli')).toBe(path.join(folder, place, 'cli'));
});
