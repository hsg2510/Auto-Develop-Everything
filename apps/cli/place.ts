import path from 'node:path';
import type { Command } from 'commander';
import { projectData } from '@ade/bootstrap';

/**
 * Folder for what a run leaves behind. A project that shares its `.ade` folder through Git keeps
 * it elsewhere, unless somebody has chosen a place.
 */
export function dataDirOf(cli: Command, project = '.'): string {
    const { dataDir } = cli.opts<{ dataDir: string }>();
    if (cli.getOptionValueSource('dataDir') !== 'default') return dataDir;
    return projectData(project) ?? dataDir;
}
/** Where reports of an agent are wanted in addition to its own folder. */
export function mirrorOf(cli: Command, project: string): string | undefined {
    const { dataDir } = cli.opts<{ dataDir: string }>();
    if (cli.getOptionValueSource('dataDir') !== 'cli') return undefined;
    // The launcher always names the usual place, where a second copy has no use.
    const usual = projectData(project);
    return usual !== undefined && path.resolve(dataDir) === usual ? undefined : dataDir;
}
