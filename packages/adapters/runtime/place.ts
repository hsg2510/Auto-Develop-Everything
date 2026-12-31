import fs from 'node:fs';
import path from 'node:path';
import { projectKey } from './launcher.js';

/** The closest folder upwards that names its version of ADE. */
export function adoptedProject(start: string): string | undefined {
    let at = path.resolve(start);
    while (!fs.existsSync(path.join(at, '.ade/config.json'))) {
        const parent = path.dirname(at);
        if (parent === at) return undefined;
        at = parent;
    }
    return fs.realpathSync(at);
}
/** Keeps what runs leave behind out of a project that shares its `.ade` folder through Git. */
export function dataFolder(home: string, start: string): string | undefined {
    const project = adoptedProject(start);
    return project === undefined
        ? undefined
        : path.join(home, 'projects', projectKey(project), 'data');
}
