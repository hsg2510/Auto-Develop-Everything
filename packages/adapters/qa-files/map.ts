import path from 'node:path';
import { makeFolder, readOwn, replaceFile } from './store.js';

const marker = '<!doctype html>\n<!-- ade:code-map:v1 -->\n';
export async function saveMap(root: string, html: string): Promise<void> {
    const folder = await makeFolder(root, ['docs']);
    const file = path.join(folder, 'code-map.html');
    const prior = await readOwn(file, 'docs/code-map.html');
    if (prior !== undefined && !prior.startsWith(marker)) throw new Error('Map conflict');
    const next = marker + html;
    if (prior !== next) await replaceFile(file, next);
}
