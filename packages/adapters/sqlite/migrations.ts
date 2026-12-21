import type { DatabaseSync } from 'node:sqlite';

const initialSchema = `
CREATE TABLE service (
    id TEXT PRIMARY KEY, origin TEXT NOT NULL
) STRICT;
CREATE TABLE run (
    service_id TEXT REFERENCES service(id), id TEXT, revision INTEGER NOT NULL,
    scope TEXT NOT NULL, stopped INTEGER NOT NULL, snapshot TEXT NOT NULL CHECK(json_valid(snapshot)),
    PRIMARY KEY (service_id,id)
) STRICT;
CREATE TABLE outbox (
    service_id TEXT, run_id TEXT, seq INTEGER, id TEXT NOT NULL, payload TEXT NOT NULL,
    PRIMARY KEY (service_id,run_id,seq), UNIQUE (service_id,run_id,id),
    FOREIGN KEY (service_id,run_id) REFERENCES run
) STRICT;
CREATE TABLE ui_state (
    service_id TEXT, run_id TEXT, id TEXT, template TEXT NOT NULL, payload TEXT NOT NULL,
    PRIMARY KEY (service_id,run_id,id),
    FOREIGN KEY (service_id,run_id) REFERENCES run
) STRICT;
CREATE TABLE feature (
    service_id TEXT, run_id TEXT, id TEXT, payload TEXT NOT NULL,
    PRIMARY KEY (service_id,run_id,id),
    FOREIGN KEY (service_id,run_id) REFERENCES run
) STRICT;
CREATE TABLE feature_revision (
    service_id TEXT, run_id TEXT, id TEXT, revision INTEGER, payload TEXT NOT NULL,
    PRIMARY KEY (service_id,run_id,id,revision),
    FOREIGN KEY (service_id,run_id,id) REFERENCES feature
) STRICT;
CREATE TABLE feature_relation (
    service_id TEXT, run_id TEXT, source TEXT, target TEXT, kind TEXT, basis TEXT,
    PRIMARY KEY (service_id,run_id,source,target,kind,basis),
    FOREIGN KEY (service_id,run_id,source) REFERENCES feature,
    FOREIGN KEY (service_id,run_id,target) REFERENCES feature
) STRICT;
CREATE TABLE evidence (
    service_id TEXT, run_id TEXT, id TEXT, path TEXT NOT NULL, sha256 TEXT NOT NULL, payload TEXT NOT NULL,
    PRIMARY KEY (service_id,run_id,id),
    FOREIGN KEY (service_id,run_id) REFERENCES run
) STRICT;
CREATE TABLE attempt (
    service_id TEXT, run_id TEXT, id TEXT, action_id TEXT NOT NULL, from_state TEXT, feature_id TEXT,
    status TEXT NOT NULL CHECK(status IN ('Dispatching','Observed','Unknown','Failed','Rejected')),
    payload TEXT NOT NULL, PRIMARY KEY (service_id,run_id,id),
    FOREIGN KEY (service_id,run_id) REFERENCES run,
    FOREIGN KEY (service_id,run_id,from_state) REFERENCES ui_state,
    FOREIGN KEY (service_id,run_id,feature_id) REFERENCES feature
) STRICT;
CREATE UNIQUE INDEX in_flight ON attempt(service_id,run_id) WHERE status='Dispatching';
CREATE TABLE transition (
    service_id TEXT, run_id TEXT, id TEXT, attempt_id TEXT NOT NULL, from_state TEXT NOT NULL,
    to_state TEXT NOT NULL, payload TEXT NOT NULL,
    PRIMARY KEY (service_id,run_id,id), UNIQUE (service_id,run_id,attempt_id),
    FOREIGN KEY (service_id,run_id,attempt_id) REFERENCES attempt,
    FOREIGN KEY (service_id,run_id,from_state) REFERENCES ui_state,
    FOREIGN KEY (service_id,run_id,to_state) REFERENCES ui_state
) STRICT;
CREATE INDEX paths_from ON transition(service_id,run_id,from_state);
CREATE TABLE claim (
    service_id TEXT, run_id TEXT, feature_id TEXT, id TEXT, attempt_id TEXT, payload TEXT NOT NULL,
    PRIMARY KEY (service_id,run_id,feature_id,id),
    FOREIGN KEY (service_id,run_id,feature_id) REFERENCES feature,
    FOREIGN KEY (service_id,run_id,attempt_id) REFERENCES attempt
) STRICT;
CREATE TABLE claim_evidence (
    service_id TEXT, run_id TEXT, feature_id TEXT, claim_id TEXT, evidence_id TEXT,
    PRIMARY KEY (service_id,run_id,feature_id,claim_id,evidence_id),
    FOREIGN KEY (service_id,run_id,feature_id,claim_id) REFERENCES claim,
    FOREIGN KEY (service_id,run_id,evidence_id) REFERENCES evidence
) STRICT;
CREATE TABLE scenario (
    service_id TEXT, run_id TEXT, id TEXT, state_id TEXT NOT NULL, payload TEXT NOT NULL,
    PRIMARY KEY (service_id,run_id,id),
    FOREIGN KEY (service_id,run_id,state_id) REFERENCES ui_state
) STRICT;
CREATE TABLE task (
    service_id TEXT, run_id TEXT, state_id TEXT, action_id TEXT, reason TEXT NOT NULL,
    PRIMARY KEY (service_id,run_id,state_id,action_id),
    FOREIGN KEY (service_id,run_id,state_id) REFERENCES ui_state
) STRICT;
PRAGMA user_version=1;
`;

export function transaction(database: DatabaseSync, work: () => void): void {
    database.exec('BEGIN IMMEDIATE');
    try {
        work();
        database.exec('COMMIT');
    } catch (error) {
        database.exec('ROLLBACK');
        throw error;
    }
}

export function migrate(database: DatabaseSync): void {
    database.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=3000; PRAGMA journal_mode=WAL;');
    transaction(database, () => {
        const version = database.prepare('PRAGMA user_version').get()?.['user_version'];
        if (version === 0) database.exec(initialSchema);
        else if (version !== 1) throw new Error('Unsupported database version');
    });
}
