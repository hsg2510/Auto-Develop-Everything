import path from 'node:path';
import { agentReportSchema, type AgentVerdict } from '@ade/contracts';
import type { Enclosure } from './files.js';

export interface AgentOverview {
    readonly root: string;
    readonly draft: string;
    readonly brief: string;
    readonly versions: string;
    readonly runs: string;
    readonly backups: string;
    readonly lastRun: {
        readonly runId: string;
        readonly verdict: AgentVerdict;
        readonly finishedAt: string;
        readonly report: string;
    } | null;
}
async function lastRun(own: Enclosure): Promise<AgentOverview['lastRun']> {
    const reports = [];
    for (const name of await own.names('runs')) {
        if (path.posix.basename(name) !== 'report.json') continue;
        try {
            const report = agentReportSchema.parse(
                JSON.parse((await own.text('runs/' + name)) ?? '')
            );
            reports.push({ report, file: await own.path('runs', name) });
        } catch {
            // A run of another version, or one that was cut off.
        }
    }
    const [last] = reports.toSorted((a, b) => b.report.finishedAt - a.report.finishedAt);
    if (last === undefined) return null;
    const { runId, verdict, finishedAt } = last.report;
    return { runId, verdict, finishedAt: new Date(finishedAt).toISOString(), report: last.file };
}
export async function overviewOf(own: Enclosure): Promise<AgentOverview> {
    const at = (name: string) => own.path(name);
    return {
        root: own.root,
        draft: await at('draft'),
        brief: await own.path('brief', 'brief.md'),
        versions: await at('versions'),
        runs: await at('runs'),
        backups: await at('backups'),
        lastRun: await lastRun(own),
    };
}
