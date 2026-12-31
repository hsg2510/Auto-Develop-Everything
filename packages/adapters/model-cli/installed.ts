import { existsSync, realpathSync } from 'node:fs';
import path from 'node:path';

/** The installed command itself. A copy that a project brings along is never started. */
export function installed(command: string): string | undefined {
    const folder = (process.env['PATH'] ?? '')
        .split(path.delimiter)
        .find(
            (p) =>
                path.isAbsolute(p) &&
                !p.includes('/node_modules/') &&
                existsSync(path.join(p, command))
        );
    return folder === undefined ? undefined : realpathSync(path.join(folder, command));
}
/**
 * A file of the package that npm adds for one platform. Depending on the package manager it lies
 * inside of the package that needs it or beside it.
 */
export function platformFile(owner: string, name: string, file: string): string | undefined {
    const scope = path.dirname(owner);
    const found = [path.join(owner, 'node_modules', path.basename(scope)), scope]
        .map((folder) => path.join(folder, name, file))
        .find((candidate) => existsSync(candidate));
    return found === undefined ? undefined : realpathSync(found);
}
