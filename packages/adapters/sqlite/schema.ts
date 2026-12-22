// Released scripts are frozen: a published database already contains their result.
const v1 = `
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
`;

// SQLite cannot alter a CHECK, so the attempt table is rebuilt. Existing rows keep a null
// lease_epoch because Phase 1 and 2 runs never had one. Checkpoints have no JSON check on
// purpose: a damaged row must stay readable as text so that recovery can reject it.
const v2 = `
CREATE TABLE attempt_next (
    service_id TEXT, run_id TEXT, id TEXT, action_id TEXT NOT NULL, from_state TEXT, feature_id TEXT,
    status TEXT NOT NULL
        CHECK(status IN ('Reserved','Dispatching','Observed','Unknown','Failed','Rejected')),
    payload TEXT NOT NULL, worker_id TEXT NOT NULL DEFAULT 'main', lease_epoch INTEGER,
    PRIMARY KEY (service_id,run_id,id),
    FOREIGN KEY (service_id,run_id) REFERENCES run,
    FOREIGN KEY (service_id,run_id,from_state) REFERENCES ui_state,
    FOREIGN KEY (service_id,run_id,feature_id) REFERENCES feature
) STRICT;
INSERT INTO attempt_next(rowid,service_id,run_id,id,action_id,from_state,feature_id,status,payload)
    SELECT rowid,service_id,run_id,id,action_id,from_state,feature_id,status,payload FROM attempt;
DROP TABLE attempt;
ALTER TABLE attempt_next RENAME TO attempt;
CREATE UNIQUE INDEX in_flight ON attempt(service_id,run_id,worker_id)
    WHERE status IN ('Reserved','Dispatching');
CREATE INDEX run_id ON run(id);
CREATE TABLE run_control (
    service_id TEXT, run_id TEXT,
    status TEXT NOT NULL CHECK(status IN ('Running','Paused','Waiting','Finished')),
    attempts INTEGER NOT NULL CHECK(attempts>=0), ai_calls INTEGER NOT NULL CHECK(ai_calls>=0),
    active_ms INTEGER NOT NULL CHECK(active_ms>=0),
    PRIMARY KEY (service_id,run_id),
    FOREIGN KEY (service_id,run_id) REFERENCES run
) STRICT;
CREATE TABLE run_owner (
    service_id TEXT, run_id TEXT, owner_id TEXT NOT NULL, epoch INTEGER NOT NULL CHECK(epoch>=0),
    lease_until INTEGER NOT NULL, relinquished INTEGER NOT NULL CHECK(relinquished IN (0,1)),
    PRIMARY KEY (service_id,run_id),
    FOREIGN KEY (service_id,run_id) REFERENCES run
) STRICT;
CREATE TABLE work_lease (
    service_id TEXT, run_id TEXT, task_key TEXT, worker_id TEXT NOT NULL, epoch INTEGER NOT NULL,
    granted_at INTEGER NOT NULL, lease_until INTEGER NOT NULL,
    PRIMARY KEY (service_id,run_id,task_key),
    FOREIGN KEY (service_id,run_id) REFERENCES run
) STRICT;
CREATE TABLE ledger (
    service_id TEXT, run_id TEXT, seq INTEGER, payload TEXT NOT NULL CHECK(json_valid(payload)),
    PRIMARY KEY (service_id,run_id,seq),
    FOREIGN KEY (service_id,run_id) REFERENCES run
) STRICT;
CREATE TABLE checkpoint (
    service_id TEXT, run_id TEXT, seq INTEGER, payload TEXT NOT NULL,
    sha256 TEXT NOT NULL CHECK(length(sha256)=64),
    PRIMARY KEY (service_id,run_id,seq),
    FOREIGN KEY (service_id,run_id) REFERENCES run
) STRICT;
CREATE TABLE run_command (
    id INTEGER PRIMARY KEY, service_id TEXT NOT NULL, run_id TEXT NOT NULL,
    payload TEXT NOT NULL CHECK(json_valid(payload)), submitted_at INTEGER NOT NULL,
    handled_at INTEGER,
    FOREIGN KEY (service_id,run_id) REFERENCES run
) STRICT;
CREATE INDEX inbox ON run_command(service_id,run_id) WHERE handled_at IS NULL;
CREATE TABLE intervention (
    request_id TEXT PRIMARY KEY, service_id TEXT NOT NULL, run_id TEXT NOT NULL, kind TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN
        ('Waiting','Submitted','Rechecking','Resolved','Deferred','Cancelled')),
    payload TEXT NOT NULL CHECK(json_valid(payload)),
    FOREIGN KEY (service_id,run_id) REFERENCES run
) STRICT;
CREATE INDEX requests ON intervention(service_id,run_id);
CREATE TABLE owned_resource (
    service_id TEXT, run_id TEXT, id TEXT, marker TEXT NOT NULL, attempt_id TEXT NOT NULL,
    cleanup TEXT NOT NULL CHECK(cleanup IN
        ('Pending','InProgress','Cleaned','Failed','Unconfirmed','Blocked','Skipped')),
    payload TEXT NOT NULL CHECK(json_valid(payload)),
    PRIMARY KEY (service_id,run_id,id), UNIQUE (service_id,run_id,marker),
    FOREIGN KEY (service_id,run_id) REFERENCES run,
    FOREIGN KEY (service_id,run_id,attempt_id) REFERENCES attempt
) STRICT;
CREATE TABLE session_ref (
    service_id TEXT, run_id TEXT, id TEXT, role TEXT NOT NULL, account TEXT NOT NULL,
    status TEXT NOT NULL CHECK(status IN ('Valid','Expired','Rejected')), expires_at INTEGER,
    PRIMARY KEY (service_id,run_id,id),
    FOREIGN KEY (service_id,run_id) REFERENCES run
) STRICT;
`;

/** Script N upgrades version N to N+1. */
export const versions: readonly string[] = [v1, v2];
