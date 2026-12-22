import type { AccountKey } from './door.js';

export type Owner = 'human' | AccountKey;
export type RecordKind = 'project' | 'task';
interface Item {
    readonly id: number;
    readonly kind: RecordKind;
    readonly name: string;
    readonly owner: Owner;
    readonly parent: number | null;
    people: number;
    done: boolean;
    edited: boolean;
    present: boolean;
}
export interface Project {
    readonly id: number;
    readonly name: string;
    readonly owner: Owner;
    readonly people: number;
    readonly edited: boolean;
}
export interface Task {
    readonly id: number;
    readonly name: string;
    readonly done: boolean;
    readonly edited: boolean;
}
/** Every record that ever existed, including deleted ones. */
export interface RecordView {
    readonly kind: RecordKind;
    readonly name: string;
    readonly owner: Owner;
    readonly present: boolean;
    readonly edited: boolean;
}
export interface AuditEntry {
    readonly actor: Owner;
    readonly action: 'create' | 'complete' | 'edit' | 'delete';
    readonly kind: RecordKind;
    readonly name: string;
    readonly owner: Owner;
}

/** Shared projects and tasks. Everyone may delete, so the log shows whose record was hit. */
export class Workroom {
    readonly #items = new Map<number, Item>();
    readonly #log: AuditEntry[] = [];

    constructor() {
        this.addProject('human', '가을 특별전 준비', 6);
        this.addProject('human', '어린이 체험 주간', 4);
    }

    addProject(owner: Owner, name: string, people: number): number {
        return this.#add({ kind: 'project', name, owner, parent: null, people });
    }

    addTask(owner: Owner, parent: number, name: string): number {
        return this.#add({ kind: 'task', name, owner, parent, people: 0 });
    }

    #add(input: Pick<Item, 'kind' | 'name' | 'owner' | 'parent' | 'people'>): number {
        const id = this.#items.size + 1;
        const item = { ...input, id, done: false, edited: false, present: true };
        this.#items.set(id, item);
        this.#note(input.owner, 'create', item);
        return id;
    }

    #note(actor: Owner, action: AuditEntry['action'], item: Item): void {
        const { kind, name, owner } = item;
        this.#log.push({ actor, action, kind, name, owner });
    }

    #present(kind: RecordKind): readonly Item[] {
        return [...this.#items.values()].filter((item) => item.present && item.kind === kind);
    }

    #find(kind: RecordKind, id: number): Item | undefined {
        return this.#present(kind).find((item) => item.id === id);
    }

    projects(): readonly Project[] {
        return this.#present('project').map((item) => ({ ...item }));
    }

    project(id: number): Project | undefined {
        return this.projects().find((project) => project.id === id);
    }

    tasks(projectId: number): readonly Task[] {
        return this.#present('task')
            .filter((item) => item.parent === projectId)
            .map((item) => ({ ...item }));
    }

    complete(actor: Owner, id: number): boolean {
        const task = this.#find('task', id);
        if (!task) return false;
        task.done = true;
        this.#note(actor, 'complete', task);
        return true;
    }

    removeTask(actor: Owner, id: number): boolean {
        const task = this.#find('task', id);
        if (!task) return false;
        task.present = false;
        this.#note(actor, 'delete', task);
        return true;
    }

    removeProject(actor: Owner, id: number): 'removed' | 'missing' | 'tasks-remain' {
        const project = this.#find('project', id);
        if (!project) return 'missing';
        if (this.tasks(id).length > 0) return 'tasks-remain';
        project.present = false;
        this.#note(actor, 'delete', project);
        return 'removed';
    }

    /** A colleague changes a record that an account created. */
    editAsHuman(name: string): boolean {
        const item = [...this.#items.values()].find(
            (candidate) =>
                candidate.present && candidate.name === name && candidate.owner !== 'human'
        );
        if (!item) return false;
        item.edited = true;
        item.people += 1;
        this.#note('human', 'edit', item);
        return true;
    }

    records(): readonly RecordView[] {
        return Array.from(this.#items.values(), ({ kind, name, owner, present, edited }) => ({
            kind,
            name,
            owner,
            present,
            edited,
        }));
    }

    log(): readonly AuditEntry[] {
        return [...this.#log];
    }

    /** Changes that an account made to a record it does not own. */
    foreignChanges(): number {
        return this.#log.filter(
            (entry) =>
                entry.actor !== 'human' && entry.action !== 'create' && entry.owner !== entry.actor
        ).length;
    }
}
