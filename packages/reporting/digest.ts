import type {
    FactOf,
    FileChange,
    Place,
    ReportView,
    SourceCandidate,
    SourceConflict,
    SourceFact,
    SourceLink,
    SourcePremise,
    SourceView,
} from '@ade/contracts';
import type { ReportLabels } from './labels.js';
import type { SectionText } from './sections.js';

export interface DigestItem {
    readonly id: string;
    readonly title: string;
    readonly badges: readonly (readonly [text: string, tone: '' | 'good' | 'wait'])[];
    readonly lines: readonly (readonly [name: string, values: readonly string[]])[];
    // Features that the item is about.
    readonly featureIds: readonly string[];
}
export interface DigestSection extends SectionText {
    readonly items: readonly DigestItem[];
}
interface Outline extends SectionText {
    readonly items: () => readonly DigestItem[];
}
type Line = DigestItem['lines'][number];

/**
 * What the code of a project says about a run, in words. The report and the management page show
 * the same text. The emitted page runs this class as well, so it refers to nothing outside.
 */
export class SourceDigest {
    readonly #outline: readonly Outline[] = [
        {
            key: 'links',
            title: '기능과 코드',
            about: '브라우저에서 본 기능이 코드의 어디에 있는지 화면, 이름, 요청으로 이었습니다.',
            empty: '코드와 이어진 기능이 없습니다.',
            items: () => this.#links(),
        },
        {
            key: 'conflicts',
            title: '코드와 다른 관찰',
            about: '코드와 브라우저 결과가 다릅니다. 어느 쪽도 지우지 않았습니다. 배포된 코드가 읽은 코드와 다르면 정상일 수 있습니다.',
            empty: '코드와 다르게 관찰된 내용이 없습니다.',
            items: () => this.source.conflicts.map((conflict) => this.#conflict(conflict)),
        },
        {
            key: 'premises',
            title: '코드가 요구하는 조건',
            about: '코드가 여러 설정을 함께 요구하는 컨트롤입니다. 브라우저에서 실험한 결과와 비교했습니다.',
            empty: '여러 설정을 요구하는 컨트롤을 코드에서 찾지 못했습니다.',
            items: () => this.source.premises.map((premise) => this.#premise(premise)),
        },
        {
            key: 'candidates',
            title: '코드에만 있는 후보',
            about: '코드에는 있지만 브라우저에서 보지 못했습니다. 실제로 동작하는지 확인하지 않았으므로 기능으로 세지 않습니다.',
            empty: '브라우저에서 보지 못한 화면이나 컨트롤이 없습니다.',
            items: () => this.source.candidates.map((candidate) => this.#candidate(candidate)),
        },
        {
            key: 'unmatched',
            title: '코드에서 찾지 못한 기능',
            about: '브라우저에서 봤지만 분석한 코드에서는 찾지 못했습니다. 이름을 실행 중에 만들거나 다른 곳에서 가져올 수 있습니다.',
            empty: '분석한 화면의 기능을 모두 코드에서 찾았습니다.',
            items: () =>
                this.source.unmatched.map((id) => this.#item(id, this.#name(id), [], [], [id])),
        },
        {
            key: 'routes',
            title: '화면 주소',
            about: '분석한 코드에 적힌 내용입니다. 실제 서비스에서 확인한 결과가 아닙니다.',
            empty: '화면 주소를 찾지 못했습니다.',
            items: () => this.#of('route').map((fact) => this.#route(fact)),
        },
        {
            key: 'endpoints',
            title: '서버 요청',
            about: '분석한 코드에 적힌 내용입니다. 실제 서비스에서 확인한 결과가 아닙니다.',
            empty: '서버가 받는 요청을 찾지 못했습니다.',
            items: () => this.#of('endpoint').map((fact) => this.#endpoint(fact)),
        },
        {
            key: 'entities',
            title: '데이터 구조',
            about: '분석한 코드에 적힌 내용입니다. 실제 서비스에서 확인한 결과가 아닙니다.',
            empty: '데이터 구조를 찾지 못했습니다.',
            items: () => this.#of('entity').map((fact) => this.#entity(fact)),
        },
        {
            key: 'tests',
            title: '테스트 코드',
            about: '프로젝트에 있는 테스트입니다. 이 도구가 실행한 것이 아닙니다.',
            empty: '테스트 코드를 찾지 못했습니다.',
            items: () => this.#of('test').map((fact) => this.#test(fact)),
        },
    ];
    readonly #facts: ReadonlyMap<string, SourceFact>;
    readonly #changes: ReadonlyMap<string, FileChange>;
    readonly #names: ReadonlyMap<string, string>;
    constructor(
        private readonly source: SourceView,
        view: Pick<ReportView, 'features'>,
        private readonly words: ReportLabels
    ) {
        const { facts, changes } = source.catalog;
        this.#facts = new Map(facts.map((fact) => [fact.id, fact]));
        this.#changes = new Map(changes.map((change) => [change.file, change]));
        this.#names = new Map(view.features.map(({ id, name }) => [id, name]));
    }
    /** Which state of the project was read, and how it relates to the explored service. */
    project(): readonly Line[] {
        const { project, revision, dirty, build, files, warnings, analyzedAt } =
            this.source.catalog;
        const commit =
            revision === null
                ? 'Git 저장소가 아님'
                : revision.slice(0, 10) + (dirty ? ' · 커밋하지 않은 변경 있음' : '');
        const deployed = build.revision === null ? '' : ' (' + build.revision.slice(0, 10) + ')';
        const unread = [
            ...(files.skipped > 0 ? ['건너뜀 ' + String(files.skipped) + '개'] : []),
            ...(files.unsupported > 0 ? ['지원하지 않음 ' + String(files.unsupported) + '개'] : []),
        ];
        const read = ['읽은 파일 ' + String(files.read) + '개', ...unread].join(' · ');
        return this.#lines([
            ['프로젝트', project === null ? [] : [project]],
            ['읽은 코드', [commit, read, this.words.time(analyzedAt)]],
            ['탐색한 서비스', [this.words.builds[build.relation] + deployed]],
            ['주의', warnings.map((code) => this.words.warning(code))],
        ]);
    }
    sections(): readonly DigestSection[] {
        return this.#outline.map(({ items, ...text }) => ({ ...text, items: items() }));
    }
    /** Where a feature is written. Undefined when nothing in the code belongs to it. */
    feature(featureId: string): DigestItem | undefined {
        const own = this.source.links.filter((link) => link.featureId === featureId);
        return own.length === 0 ? undefined : this.#link(featureId, own);
    }

    #name(id: string): string {
        return this.#names.get(id) ?? id;
    }
    #of<K extends SourceFact['kind']>(kind: K): readonly FactOf<K>[] {
        return this.source.catalog.facts.filter((fact): fact is FactOf<K> => fact.kind === kind);
    }
    #lines(lines: readonly Line[]): readonly Line[] {
        return lines.filter(([, values]) => values.length > 0);
    }
    #item(
        id: string,
        title: string,
        badges: DigestItem['badges'],
        lines: readonly Line[],
        featureIds: readonly string[] = []
    ): DigestItem {
        return { id, title, badges, lines: this.#lines(lines), featureIds };
    }
    #place({ file, line, symbol }: Place): string {
        return file + ':' + String(line) + (symbol === null ? '' : ' · ' + symbol);
    }
    #title(fact: SourceFact): string {
        switch (fact.kind) {
            case 'route': {
                return fact.path;
            }
            case 'control': {
                return fact.name ?? '이름을 실행 중에 만드는 컨트롤';
            }
            case 'endpoint': {
                return fact.method + ' ' + fact.path;
            }
            case 'entity': {
                return fact.name;
            }
            case 'test': {
                return fact.title + (fact.status === 'skipped' ? ' (건너뛰는 테스트)' : '');
            }
        }
    }
    #found(ids: readonly string[]): readonly SourceFact[] {
        return ids.flatMap((id) => this.#facts.get(id) ?? []);
    }

    #links(): readonly DigestItem[] {
        const owners = new Map<string, SourceLink[]>();
        for (const link of this.source.links)
            owners.set(link.featureId, [...(owners.get(link.featureId) ?? []), link]);
        return Array.from(owners, ([id, links]) => this.#link(id, links));
    }
    #link(featureId: string, links: readonly SourceLink[]): DigestItem {
        const linked = this.#found(links.map(({ factId }) => factId));
        const of = (kind: SourceFact['kind']) => linked.filter((fact) => fact.kind === kind);
        const controls = links.filter(({ factId }) => this.#facts.get(factId)?.kind === 'control');
        const unsure = controls.some(({ status }) => status === 'Ambiguous');
        const direct = controls.length > 0 ? controls : links;
        const bases = new Set(direct.flatMap(({ basis }) => basis));
        const places = of('control').map(({ place }) => place);
        const described = (kind: SourceFact['kind']) =>
            of(kind).map((fact) => this.#title(fact) + ' — ' + this.#place(fact.place));
        return this.#item(
            featureId,
            this.#name(featureId),
            [unsure ? ['비슷한 코드 여러 곳', 'wait'] : ['코드 위치 확인', 'good']],
            [
                ['위치', places.map((place) => this.#place(place))],
                ['서버 요청', described('endpoint')],
                ['데이터', described('entity')],
                ['테스트', described('test')],
                ['마지막 변경', this.#changed(places)],
                ['맞은 근거', [Array.from(bases, (basis) => this.words.bases[basis]).join(', ')]],
            ],
            [featureId]
        );
    }
    #changed(places: readonly Place[]): readonly string[] {
        return [...new Set(places.map(({ file }) => file))].flatMap((file) => {
            const change = this.#changes.get(file);
            if (!change) return [];
            const { commit, at, sinceBuild } = change;
            if (commit === null) return sinceBuild === true ? [file + ' · 커밋하지 않은 변경'] : [];
            const time = at === null ? '' : ' · ' + this.words.time(at);
            const since = sinceBuild === true ? ' · 배포 뒤에 바뀜' : '';
            return [file + ' · ' + commit.slice(0, 10) + time + since];
        });
    }
    #conflict(conflict: SourceConflict): DigestItem {
        const { id, featureId, factId, kind, source, observed, changed } = conflict;
        const why = changed === true ? [['배포 뒤에 바뀐 코드', ''] as const] : [];
        const [fact] = this.#found([factId]);
        return this.#item(
            id,
            this.#name(featureId),
            [[this.words.conflicts[kind], 'wait'], ...why],
            [
                ['코드', [source]],
                ['브라우저', [observed]],
                ['위치', fact ? [this.#place(fact.place)] : []],
            ],
            [featureId]
        );
    }
    #premise({ id, factId, featureId, name, needs, status }: SourcePremise): DigestItem {
        const [fact] = this.#found([factId]);
        const tone = status === 'Supported' ? 'good' : 'wait';
        return this.#item(
            id,
            name,
            [[this.words.premises[status], tone]],
            [
                ['필요한 설정', needs.map((need) => this.words.need(need))],
                ['위치', fact ? [this.#place(fact.place)] : []],
            ],
            featureId === null ? [] : [featureId]
        );
    }
    #candidate({ factId, reason, needs }: SourceCandidate): DigestItem {
        const [fact] = this.#found([factId]);
        const kind = fact ? this.words.facts[fact.kind] : '';
        return this.#item(
            factId,
            fact ? this.#title(fact) : factId,
            [
                [kind, ''],
                [this.words.candidates[reason], reason === 'needs' ? 'wait' : ''],
            ],
            [
                ['부족한 조건', needs.map((need) => this.words.need(need))],
                ['화면', fact?.kind === 'control' ? fact.pages : []],
                ['위치', fact ? [this.#place(fact.place)] : []],
            ]
        );
    }
    #route(fact: FactOf<'route'>): DigestItem {
        const link = fact.linked ? '연결된 화면' : '링크를 찾지 못함';
        return this.#item(
            fact.id,
            fact.path,
            [[link, '']],
            [
                ['접근 조건', fact.needs.map((need) => this.words.need(need))],
                ['위치', [this.#place(fact.place)]],
            ]
        );
    }
    #endpoint(fact: FactOf<'endpoint'>): DigestItem {
        return this.#item(
            fact.id,
            this.#title(fact),
            [],
            [
                ['접근 조건', fact.needs.map((need) => this.words.need(need))],
                ['입력 규칙', fact.rules.map(({ field, rule }) => field + ' · ' + rule)],
                [
                    '데이터',
                    fact.effects.map(
                        ({ entity, effect }) => entity + ' ' + this.words.effects[effect]
                    ),
                ],
                ['위치', [this.#place(fact.place)]],
            ]
        );
    }
    #entity(fact: FactOf<'entity'>): DigestItem {
        const fields = fact.fields.map(({ name, type, required, unique, refers }) =>
            [
                name,
                type,
                ...(required ? ['필수'] : []),
                ...(unique ? ['중복 불가'] : []),
                ...(refers === null ? [] : [refers + ' 참조']),
            ].join(' · ')
        );
        return this.#item(
            fact.id,
            fact.name,
            [],
            [
                ['항목', fields],
                ['위치', [this.#place(fact.place)]],
            ]
        );
    }
    #test(fact: FactOf<'test'>): DigestItem {
        const skipped = fact.status === 'skipped';
        return this.#item(fact.id, fact.title, skipped ? [['건너뛰는 테스트', 'wait']] : [], [
            ['화면', fact.pages],
            ['사용하는 컨트롤', fact.names],
            ['위치', [this.#place(fact.place)]],
        ]);
    }
}
