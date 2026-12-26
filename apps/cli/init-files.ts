import fs from 'node:fs';
import { randomUUID } from 'node:crypto';

export class InitError extends Error {}

export function existing(file: string): string | undefined {
    let current = '';
    for (const part of file.split('/')) {
        current = current === '' ? part : current + '/' + part;
        const stat = fs.lstatSync(current, { throwIfNoEntry: false });
        if (!stat) return undefined;
        const safe = current === file ? stat.isFile() && stat.nlink === 1 : stat.isDirectory();
        if (!safe) throw new InitError('설치 경로를 확인하세요: ' + current);
    }
    return fs.readFileSync(file, 'utf8');
}

export interface Change {
    file: string;
    action: 'created' | 'updated' | 'unchanged';
    text: string;
}

export function replaceManifest(text: string): void {
    const temp = '.ade-package-' + randomUUID() + '.tmp';
    const target = 'package.json';
    const mode = fs.statSync(target).mode;
    fs.writeFileSync(temp, text, { flag: 'wx', mode });
    try {
        fs.renameSync(temp, target);
    } finally {
        fs.rmSync(temp, { force: true });
    }
}
