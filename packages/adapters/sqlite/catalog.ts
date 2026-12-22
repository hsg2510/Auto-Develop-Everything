import type { DatabaseSync } from 'node:sqlite';
import { interventionSchema, runCardSchema, type InterventionRecord } from '@ade/contracts';
import type { RunListing, RunRef } from '@ade/ports';
import { describe, overview } from './ownership.js';
import { readJson, readNumber, readText, type Row } from './rows.js';

const factsSchema = runCardSchema
    .unwrap()
    .omit({ status: true, active: true, activeMs: true, openRequests: true });
type Facts = ReturnType<typeof factsSchema.parse>;

// Everything a list needs. Reading a whole snapshot takes far longer than extracting these.
const facts = `SELECT json_object(
        'serviceId',service_id,'runId',id,'revision',revision,
        'url',snapshot->>'$.url','origin',snapshot->>'$.scope.origin',
        'environment',snapshot->>'$.scope.environment','role',snapshot->>'$.scope.role',
        'stopReason',snapshot->>'$.run.stopReason','startedAt',snapshot->'$.run.startedAt',
        'used',snapshot->'$.run.used','aiCalls',snapshot->'$.run.aiCalls',
        'limits',json(snapshot->'$.run.limits'),
        'features',json_array_length(snapshot,'$.features'),
        'states',json_array_length(snapshot,'$.states'),
        'baselineRunId',snapshot->>'$.autonomy.baseline.runId') AS facts,
    coalesce(snapshot->'$.run.lifecycle.activeMs',snapshot->'$.durationMs') AS active_ms
    FROM run WHERE service_id=? AND id=?`;
const openRequests = `SELECT count(*) AS n FROM intervention
    WHERE service_id=? AND run_id=? AND status NOT IN ('Resolved','Cancelled')`;

/** Answers about many runs. What it extracted stays valid until the revision of a run changes. */
export class Catalog {
    readonly #known = new Map<string, Facts & { readonly activeMs: number }>();
    constructor(private readonly db: DatabaseSync) {}
    list(): readonly RunListing[] {
        return this.db
            .prepare(overview)
            .all()
            .map((row) => this.#describe(row))
            .toSorted((a, b) => b.startedAt - a.startedAt);
    }
    listing(runId: string): RunListing {
        const [row, other] = this.db.prepare(`${overview} WHERE r.id=? LIMIT 2`).all(runId);
        if (!row) throw new Error('Run not found');
        if (other) throw new Error('Ambiguous run');
        return this.#describe(row);
    }
    requests({ serviceId, runId }: RunRef): readonly InterventionRecord[] {
        return this.db
            .prepare(
                'SELECT payload FROM intervention WHERE service_id=? AND run_id=? ORDER BY rowid'
            )
            .all(serviceId, runId)
            .map((row) => interventionSchema.parse(readJson(row, 'payload')));
    }
    featureIds({ serviceId, runId }: RunRef): readonly string[] {
        return this.db
            .prepare('SELECT id FROM feature WHERE service_id=? AND run_id=?')
            .all(serviceId, runId)
            .map((row) => readText(row, 'id'));
    }
    #describe(row: Row): RunListing {
        const run = describe(row);
        const { serviceId, runId } = run;
        const asked = this.db.prepare(openRequests).get(serviceId, runId);
        return {
            ...this.#facts(run),
            ...run,
            openRequests: asked ? readNumber(asked, 'n') : 0,
        };
    }
    #facts({ serviceId, runId, revision }: RunRef & { readonly revision: number }) {
        const known = this.#known.get(runId);
        if (known?.revision === revision && known.serviceId === serviceId) return known;
        const row = this.db.prepare(facts).get(serviceId, runId);
        if (!row) throw new Error('Run not found');
        const found = {
            ...factsSchema.parse(readJson(row, 'facts')),
            activeMs: Number(row['active_ms']),
        };
        this.#known.set(runId, found);
        return found;
    }
}
