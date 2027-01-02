import ts from 'typescript';

export interface Task {
    id: string;
    policy: string;
    file: string;
    owner: string;
    methods: readonly string[];
    guard: string;
    helper: string;
    suite: string;
    target: readonly string[];
    control: readonly string[];
    collateral: readonly string[];
    message: string;
}

const tasks: readonly Task[] = [
    {
        id: 'finished-transition',
        policy: '종료된 탐색의 재개와 재종료를 같은 오류로 거부한다.',
        file: 'packages/domain/exploration/run.ts',
        owner: 'ExplorationRun',
        methods: ['resume', 'finish'],
        guard: "if (this.status === 'Finished') throw new Error('Invalid run transition');",
        helper: '#requireUnfinished',
        suite: 'packages/domain/exploration/lifecycle.test.ts',
        target: [
            "lifecycle transitions 'Finished' · 'resume'",
            "lifecycle transitions 'Finished' · 'finish'",
        ],
        control: [
            "lifecycle transitions 'Finished' · 'pause'",
            "lifecycle transitions 'Finished' · 'wait'",
        ],
        collateral: [
            'restoring a memento reads the final state of a Phase 1 run without inventing a lifecycle',
        ],
        message: 'Invalid run transition',
    },
];

export function selectTask(id: string): Task {
    const task = tasks.find((t) => t.id === id);
    if (!task) throw new Error('등록된 과제를 선택하세요. ' + tasks.map((t) => t.id).join(', '));
    return task;
}

export const faultMessage = 'ADE benchmark mutation';

export interface Version {
    source: string;
    lines: number[];
    mutant: string;
}

function inspect(task: Task, source: string) {
    const file = ts.createSourceFile(task.file, source, ts.ScriptTarget.Latest, true);
    const classes = file.statements
        .filter((node) => ts.isClassDeclaration(node))
        .filter((c) => c.name?.text === task.owner);
    const owner = classes[0];
    if (!owner || classes.length !== 1) throw new Error('대상 클래스가 변경됐습니다.');
    const methods = owner.members.filter((node) => ts.isMethodDeclaration(node));
    const named = (name: string) => methods.filter((m) => m.name.getText(file) === name);
    return { file, owner, named };
}

function first(methods: ts.MethodDeclaration[]): ts.Statement {
    const statement = methods[0]?.body?.statements[0];
    if (methods.length !== 1 || !statement) throw new Error('대상 메서드를 확인하세요.');
    return statement;
}

function edit(source: string, nodes: ts.Statement[], text: string): string {
    let result = source;
    for (const node of nodes.toSorted((a, b) => b.pos - a.pos))
        result = result.slice(0, node.getStart()) + text + result.slice(node.end);
    return result;
}

function measure(task: Task, source: string): Version {
    const { file, named } = inspect(task, source);
    const calls = task.methods.map((name) => first(named(name)));
    const shared = named(task.helper);
    const guards = shared.length === 0 ? calls : [first(shared)];
    if (shared.length > 0 && calls.some((node) => node.getText() !== 'this.' + task.helper + '();'))
        throw new Error('공통 규칙을 참조하지 않는 소비자가 있습니다.');
    if (guards.some((node) => !ts.isIfStatement(node) || node.getText() !== task.guard))
        throw new Error('사전 등록한 정책과 코드가 다릅니다.');
    const lines = guards.map(
        (node) => file.getLineAndCharacterOfPosition(node.getStart()).line + 1
    );
    const mutant = edit(source, guards, task.guard.replace(task.message, faultMessage));
    if (mutant === source) throw new Error('오류 주입 위치가 없습니다.');
    return { source, lines, mutant };
}

export function plan(task: Task, source: string): { before: Version; after: Version } | null {
    const before = measure(task, source);
    const { owner, named } = inspect(task, source);
    if (named(task.helper).length > 0) return null;
    if (source.includes(task.helper)) throw new Error('새 메서드 이름을 사용할 수 없습니다.');
    const nodes = task.methods.map((name) => first(named(name)));
    const updated = edit(source, nodes, 'this.' + task.helper + '();');
    const closing = inspect(task, updated).owner.end - 1;
    const nl = owner.getText().includes('\r\n') ? '\r\n' : '\n';
    const helper = [
        '',
        '    ' + task.helper + '(): void {',
        '        ' + task.guard,
        '    }',
        '',
    ].join(nl);
    const after = measure(task, updated.slice(0, closing) + helper + updated.slice(closing));
    return { before, after };
}
