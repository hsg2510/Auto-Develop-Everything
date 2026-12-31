import path from 'node:path';
import type { AdePin, ProjectConfig } from '@ade/contracts';
import type { AdeArchive } from '@ade/ports';

/** Another computer finds a file of the project only by its place in there. */
function nameIn(project: string, file: string): string {
    const inner = path.relative(project, file);
    const outside = path.isAbsolute(inner) || inner.split(path.sep)[0] === '..';
    return outside ? path.basename(file) : inner.split(path.sep).join('/');
}
function sameArchive(pin: AdePin, { version, sha256 }: AdeArchive): boolean {
    return pin.version === version && pin.sha256.toLowerCase() === sha256;
}
/** Whether the project gets the version from where this archive has come from. */
function sameSource(pin: AdePin, { source }: AdeArchive): boolean {
    if (source === undefined) return (pin.registry ?? undefined) === undefined;
    return pin.registry === source.registry && pin['integrity'] === source.integrity;
}
/** Everything but the registry. Without one, `integrity` is a field that the project has added. */
function ownFields(pin: AdePin): Readonly<Record<string, unknown>> {
    if ((pin.registry ?? undefined) === undefined) return pin;
    const { registry: _registry, integrity: _integrity, ...others } = pin;
    return others;
}
function fileOf(pin: AdePin | undefined, archive: AdeArchive, project: string): string {
    if (archive.source === undefined) return nameIn(project, archive.file);
    // The copy that was downloaded has a name of its own. Nobody would look for that one.
    const published = `auto-develop-everything-${archive.version}.tgz`;
    return pin && sameArchive(pin, archive) ? (pin.file ?? published) : published;
}
/** Text of `config.json` with this archive in it. */
export function configText(
    before: string | undefined,
    archive: AdeArchive,
    project: string
): string {
    const known = (before === undefined ? {} : JSON.parse(before)) as Partial<ProjectConfig>;
    const pin = known.ade;
    // A file that is right already keeps its formatting, and the name that somebody gave it.
    if (before !== undefined && pin && sameArchive(pin, archive) && sameSource(pin, archive))
        return before;
    const { version, sha256, source } = archive;
    const pinned = { version, file: fileOf(pin, archive, project), sha256, ...source };
    const indent = /^[\t ]+/mu.exec(before ?? '')?.[0] ?? '    ';
    const ade = { ...(pin && ownFields(pin)), ...pinned };
    return JSON.stringify({ ...known, ade }, null, indent) + '\n';
}
/** The project names an address that was meant for another archive, or had no use so far. */
export function hasOldAddress(pin: AdePin | undefined, archive: AdeArchive): boolean {
    if (pin === undefined || (pin.url ?? '') === '' || archive.source !== undefined) return false;
    return pin.sha256.toLowerCase() !== archive.sha256 || !sameSource(pin, archive);
}
