import type {
    AgentPlace,
    AppCommand,
    OriginState,
    ProjectConfig,
    ProjectRun,
    SetupRequest,
} from '@ade/contracts';
import type { AgentReceipt, ValidationReceipt } from './qa-agent.js';

/** Modules of an agent and its manifest, by their name. */
export type ModuleFiles = ReadonlyMap<string, string>;

/** An archive that was read once. Later changes of the file do not matter. */
export interface AdeArchive {
    readonly file: string;
    readonly version: string;
    readonly sha256: string;
    /** Set when the project gets this archive from the registry of the company. */
    readonly source?: { readonly registry: string; readonly integrity: string };
    /** Program and pinned dependencies that belong into a project with this version. */
    readonly launcher: string;
    readonly lock: string;
}
export interface RuntimeState {
    readonly folder: string;
    readonly state: 'missing' | 'ready' | 'damaged' | 'conflict';
}
export interface AdeArchivePort {
    /** Rejects with `ADE archive invalid`. Keeps a copy where every project finds it. */
    inspect(file: string): Promise<AdeArchive>;
    /** Gets a published version from the registry of the company, and checks what has arrived. */
    fetch(version: string): Promise<AdeArchive>;
    /** Finds the archive of a pin as the launcher does. Rejects when there is none to trust. */
    locate(project: string, config: ProjectConfig): Promise<AdeArchive>;
    /** Installs beside other versions, or leaves everything as it was. Returns the folder. */
    install(archive: AdeArchive): Promise<string>;
    /** Looks only. The lock decides whether the installed dependencies are the pinned ones. */
    state(config: ProjectConfig, lock?: string): Promise<RuntimeState>;
    /** Whether a launcher is as some version of ADE has written it. */
    generated(launcher: string): boolean;
}

export interface HiddenFile {
    readonly file: string;
    /** Rule that keeps it out of Git, such as `.gitignore:3:.ade/`. */
    readonly rule: string;
}
/** Files in the `.ade` folder of a project. */
export interface ProjectSettingsPort {
    config(project: string): Promise<ProjectConfig | undefined>;
    /** Text of a file, or undefined. Rejects when a link leads somewhere else. */
    text(project: string, name: string): Promise<string | undefined>;
    /** Existing file visible to Git before the first project rules are installed. */
    isShared(project: string, name: string): Promise<boolean>;
    write(project: string, files: ModuleFiles): Promise<void>;
    /** Adds what the ignore file of the folder needs, and tells what other rules still hide. */
    show(project: string, names: readonly string[]): Promise<readonly HiddenFile[]>;
}
/** `.ade/qa` in a project, the source of its checks. */
export interface OriginalsPort {
    /** Undefined when the project has none. Holds only what Git shares. */
    read(project: string): Promise<ModuleFiles | undefined>;
    /** Modules beside the originals that Git leaves out. They are never used as checks. */
    hidden(project: string): Promise<readonly HiddenFile[]>;
    /** Checks of an agent folder, registered or only written. */
    readAgent(folder: string): Promise<ModuleFiles>;
    write(project: string, files: ModuleFiles): Promise<void>;
}
export interface OriginRecordPort {
    origin(place: AgentPlace): Promise<OriginState>;
    remember(place: AgentPlace, state: OriginState): Promise<void>;
    /** The same content has the same name, however it was formatted. */
    identify(files: ModuleFiles): string;
    /** Undefined when there is no draft. `unreadable`: it holds files that no check may have. */
    draft(place: AgentPlace): Promise<ModuleFiles | 'unreadable' | undefined>;
    /** Files of the version in use, or undefined. */
    registered(place: AgentPlace): Promise<ModuleFiles | undefined>;
    /** Moves the draft as it is to the backups. Returns the folder that now holds it. */
    setAside(place: AgentPlace): Promise<string>;
    replaceDraft(place: AgentPlace, files: ModuleFiles): Promise<void>;
    /** Returns the folder that now holds a copy. */
    backUp(place: AgentPlace, label: string, files: ModuleFiles): Promise<string>;
}

export interface RunningApp {
    readonly url: string;
    /** Ends the command with everything that it has started. */
    stop(): Promise<void>;
}
export interface ProjectAppPort {
    start(project: string, app: AppCommand, signal?: AbortSignal): Promise<RunningApp>;
}

export interface SetupResult {
    readonly version: string;
    readonly sha256: string;
    /** Null when the archive has to be handed over as a file. */
    readonly registry: string | null;
    readonly runtime: string | null;
    readonly created: readonly string[];
    readonly updated: readonly string[];
    readonly unchanged: readonly string[];
    /** Files that a clone would not get. Those of the project itself are left as they are. */
    readonly ignored: readonly HiddenFile[];
    /** The project names an address that was meant for the version before. */
    readonly urlToCheck: boolean;
}
export type DraftMove = 'none' | 'same' | 'restore' | 'keep';
/** Of the registered checks, seen from the originals. */
export type Standing = 'none' | 'same' | 'outdated' | 'unsaved';
export interface OriginalsState {
    readonly originals: string | null;
    readonly checks: readonly string[];
    readonly draft: DraftMove;
    readonly registered: Standing;
}
export interface RestoreResult extends OriginalsState {
    readonly backup: string | null;
}
export interface SaveResult {
    readonly saved: string;
    readonly changed: boolean;
    readonly backup: string | null;
    readonly ignored: readonly HiddenFile[];
}
export interface ProjectQaReceipt {
    readonly restored: OriginalsState;
    /** Null when the originals were registered already. */
    readonly enrolled: ValidationReceipt | null;
    /** Null when the originals could not be registered. */
    readonly run: AgentReceipt | null;
}
/** Brings ADE into a project, and moves checks between Git and the place where they are used. */
export interface ProjectAdoption {
    init(request: SetupRequest): Promise<SetupResult>;
    update(request: SetupRequest): Promise<SetupResult>;
    state(place: AgentPlace): Promise<OriginalsState>;
    restore(place: AgentPlace, discardDraft?: boolean): Promise<RestoreResult>;
    save(place: AgentPlace, replace?: boolean): Promise<SaveResult>;
    qa(request: ProjectRun, signal?: AbortSignal): Promise<ProjectQaReceipt>;
}
