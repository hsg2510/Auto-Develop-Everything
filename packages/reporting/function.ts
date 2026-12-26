import type { ReportAtlas } from './atlas.js';
import type { Job, JobControl } from './catalog.js';
import type { ReportOverview } from './overview.js';
import type { ReportPictures } from './pictures.js';
import type { ReportStory } from './story.js';
import type { ReportUi } from './ui.js';

/** One function: how to get there, what to do and what happens then. Runs under file://. */
export class ReportFunction {
    readonly #reasons = new Map([
        ['payment-confirmation', '돈이 오갈 수 있어 누르지 않았습니다.'],
        ['login-required', '로그인이 필요해 들어가지 않았습니다.'],
        ['isolation-required', '서비스의 데이터가 바뀔 수 있어 누르지 않았습니다.'],
        ['external-or-sensitive', '밖에 영향을 주거나 개인정보가 나갈 수 있어 누르지 않았습니다.'],
        ['password-needed', '비밀번호를 정해야 하는 양식이라 보내지 않았습니다.'],
        ['ownership-unconfirmed', '다른 이용자의 데이터일 수 있어 건드리지 않았습니다.'],
        ['queued', '정한 횟수를 다 써서 아직 눌러 보지 않았습니다.'],
        ['budget', '정한 횟수를 다 써서 아직 눌러 보지 않았습니다.'],
        ['depth-limit', '정한 깊이보다 안쪽이라 아직 눌러 보지 않았습니다.'],
        ['disabled', '먼저 채울 것이 있어 누를 수 없는 상태였습니다.'],
    ]);
    constructor(
        private readonly u: ReportUi,
        private readonly pictures: ReportPictures,
        private readonly story: ReportStory,
        private readonly overview: ReportOverview,
        private readonly atlas: ReportAtlas
    ) {}
    render(target: HTMLElement, job: Job): void {
        const { u, overview } = this;
        const all = overview.jobs;
        const next = all[all.indexOf(job) + 1];
        const bar = u.element('div', '', 'turn');
        const to = (label: string, id: string, tab = 'jobs') => {
            const open = () => {
                u.navigate(tab, id);
            };
            return u.button(label, open, 'back');
        };
        bar.append(to('← 전체 기능', ''));
        bar.append(to('지도에서 보기', this.atlas.home(job) ?? '', 'map'));
        if (next) bar.append(to('다음: ' + next.name + ' →', next.id));
        const title = u.element('h2', job.name);
        title.append(overview.chip(job));
        target.append(bar, u.element('div', overview.area(job), 'kicker'), title);
        target.append(u.element('p', this.#sentence(job)), this.#steps(job));
        this.#facts(target, job);
    }
    #sentence(job: Job): string {
        const { kind, controls, choices, note } = job;
        const where = job.where + '에서 ';
        const count = String(new Set(controls.map(({ name }) => name)).size);
        switch (kind) {
            case 'list': {
                return String(choices.length) + '개 가운데 하나를 고르면 그 화면이 열립니다.';
            }
            case 'pick': {
                return where + '보고 싶은 것을 고르거나 설정을 바꿉니다.';
            }
            case 'look': {
                return where + count + '가지 내용을 더 볼 수 있습니다.';
            }
            case 'form': {
                const fields = String(controls.filter(({ part }) => part === 'field').length);
                const press = controls.find(({ part }) => part === 'press');
                const send = press ? ' ‘' + press.name + '’ 버튼을 누르는' : '';
                return where + fields + '칸을 채우고' + send + ' 양식입니다.';
            }
            case 'act': {
                return where + '바로 할 수 있는 일입니다.';
            }
            case 'out': {
                return where + '다른 서비스(' + (note ?? '') + ')로 나가는 링크입니다.';
            }
        }
    }
    #steps(job: Job): HTMLElement {
        const list = this.u.element('ol', '', 'how');
        const way = this.#way(job);
        if (way) list.append(this.#press(way));
        const [choice] = job.choices;
        const opened = way?.item.to ?? choice;
        const chosen = choice !== undefined && opened !== undefined;
        list.append(...(chosen ? [this.#opened(opened)] : this.#use(job)));
        return list;
    }
    #step(title: string, picture: HTMLElement | undefined): HTMLElement {
        const step = this.u.element('li');
        step.append(this.u.element('strong', title));
        if (picture) step.append(picture);
        return step;
    }
    /** The way that is easiest to follow: shown in a picture, with words, from the first page. */
    #way(job: Job): JobControl | undefined {
        const { pictures, overview, story } = this;
        const all = overview.ways(job);
        const sources = Map.groupBy(all, ({ screenId }) => screenId);
        const start = story.screens[0]?.id;
        // The next step is shown on this page, so the first one should open the same page.
        const goal = overview.main(job)?.screenId;
        const value = ({ item, name, screenId }: JobControl) =>
            Number(pictures.spot(item.stateId, item.actionId) !== undefined) * 800 +
            Number(name !== '') * 400 +
            Number(goal !== undefined && item.to === goal) * 300 +
            // A list is best shown on the page that offers most of it.
            (job.kind === 'list' ? Math.min(200, sources.get(screenId)?.length ?? 0) : 0) +
            Number(screenId === start) * 2 +
            Number(!item.common);
        return all.toSorted((a, b) => value(b) - value(a))[0];
    }
    #press(control: JobControl): HTMLElement {
        const { u, pictures, overview } = this;
        const { item, screenId } = control;
        const name = control.name === '' ? u.named(item.actionId) : control.name;
        const title = overview.place(screenId) + '에서 ‘' + name + '’ ' + u.gesture(item.actionId);
        const { stateId, actionId } = item;
        const region = pictures.around(stateId, actionId, 0.62, 520);
        const spot = pictures.spot(stateId, actionId);
        const picture = region && pictures.detail(stateId, region, title);
        if (picture && spot) picture.append(pictures.ring(spot, region));
        return this.#step(title, picture);
    }
    #use(job: Job): readonly HTMLElement[] {
        const main = this.overview.main(job);
        if (!main) return [];
        const press = job.controls.find(({ part }) => part === 'press');
        if (job.kind === 'form') return [this.#fill(job), this.#result(job, press ?? main)];
        const behind = main.item.to !== null && press?.screenId === main.item.to;
        const steps = behind ? [this.#press(main), this.#press(press)] : [this.#press(main)];
        return [...steps, this.#result(job, behind ? press : main)];
    }
    #opened(id: string): HTMLElement {
        const name = this.overview.place(id);
        return this.#step('‘' + name + '’ 화면이 열림', this.pictures.thumb(id, name + ' 화면'));
    }
    /** The form alone, with a number on everything that has to be filled in or pressed. */
    #fill(job: Job): HTMLElement {
        const { u, pictures } = this;
        const fields = job.controls.filter(({ part }) => part === 'field');
        const [first] = fields;
        const name = first?.name ?? '';
        const count = fields.length;
        const title = count > 1 ? name + ' 등 ' + String(count) + '칸 입력' : name + ' 입력';
        const stateId = first?.item.stateId ?? '';
        const parts = this.#numbered(job).filter(({ item }) => item.stateId === stateId);
        const ids = parts.map(({ item }) => item.actionId);
        const region = pictures.over(stateId, ids, 0.62, 520);
        const picture = region && pictures.detail(stateId, region, title);
        for (const [index, { item }] of parts.entries()) {
            const spot = pictures.spot(stateId, item.actionId);
            if (!picture || !spot) continue;
            const pin = u.element('i', '', 'pin input');
            pin.dataset['number'] = String(index + 1);
            pictures.place(pin, spot, region);
            picture.append(pin);
        }
        return this.#step(title, picture);
    }
    #numbered({ controls }: Job): readonly JobControl[] {
        const fields = controls.filter(({ part }) => part === 'field');
        return [...fields, ...controls.filter(({ part }) => part === 'press')];
    }
    #result(job: Job, control: JobControl): HTMLElement {
        const { story, pictures, overview } = this;
        const { item } = control;
        const { outcome, to, result } = item;
        if (job.kind !== 'out' && job.status !== 'held' && result !== null) {
            if (outcome === 'move' && to !== null) return this.#opened(to);
            if (outcome === 'change') {
                const label = '‘' + control.name + '’ 사용 뒤 화면';
                const picture =
                    pictures.after(item, result, label) ?? pictures.thumb(result, label);
                return this.#step(story.effect(item) || '이 화면의 내용이 바뀜', picture);
            }
        }
        const stop = this.u.element('div', '', 'stop ' + job.status);
        stop.append(
            this.u.element('b', overview.labels[job.status]),
            this.u.element('span', this.#why(job))
        );
        return this.#step(job.status === 'same' ? '결과' : '여기서 멈춤', stop);
    }
    #why(job: Job): string {
        const { kind, status, note } = job;
        if (status === 'out') return '다른 서비스(' + (note ?? '') + ')라 열지 않았습니다.';
        if (status === 'same') return '눌렀지만 화면에서 눈에 띄게 바뀐 것이 없었습니다.';
        if (kind === 'form' && status === 'held') return '실제로 접수될 수 있어 보내지 않았습니다.';
        if (status === 'seen') return this.#proved(job);
        if (note === null) return '아직 눌러 보지 않았습니다.';
        return this.#reasons.get(note) ?? this.u.words.reason(note);
    }
    /** Says how many of several controls did something, so that one does not stand for all. */
    #proved({ choices, controls }: Job): string {
        if (choices.length > 0) return String(choices.length) + '개 화면을 열어 봤습니다.';
        const names = Map.groupBy(controls, ({ name, item }) => name + this.u.place(item.actionId));
        const worked = [...names.values()].filter((same) =>
            same.some(({ item }) => item.outcome === 'change' || item.outcome === 'move')
        ).length;
        if (worked === names.size) return '눌러서 바뀌는 것을 확인했습니다.';
        const counts = String(names.size) + '개 중 ' + String(worked) + '개';
        return counts + '에서 눌렀을 때 바뀌는 것을 확인했습니다.';
    }
    #facts(target: HTMLElement, job: Job): void {
        const { u, overview } = this;
        const { controls, choices, kind } = job;
        const box = u.element('div', '', 'about');
        const screens = [...new Set(controls.map(({ screenId }) => screenId))];
        const refer = (id: string) => u.refer('flow', id, overview.place(id));
        u.field(
            box,
            '어디서',
            screens.map((id) => refer(id))
        );
        u.field(
            box,
            '고를 수 있는 것',
            choices.map((id) => refer(id))
        );
        const parts = this.#numbered(job);
        if (kind === 'form') {
            const lines = parts.map(({ name }, index) => String(index + 1) + '. ' + name);
            const fields = parts.filter(({ part }) => part === 'field').length;
            u.field(box, '적는 것', lines.slice(0, fields));
            u.field(box, '누르는 것', lines.slice(fields));
        } else if (controls.length > 1) this.#each(box, job);
        u.field(box, '확인한 정도', [overview.labels[job.status] + ' · ' + this.#why(job)]);
        target.append(box);
        this.#ways(target, job);
        this.#records(target, job);
    }
    /** What each of several controls showed. Those that only undo another are left out. */
    #each(box: HTMLElement, { controls }: Job): void {
        const { u, story, overview } = this;
        const seen = new Set<string>();
        const rows = controls.flatMap(({ item, name }) => {
            const place = u.place(item.actionId);
            const key = name + place;
            if (name === '' || seen.has(key)) return [];
            seen.add(key);
            const row = u.element('div', '', 'each');
            row.append(u.element('b', name), u.element('small', place));
            const { outcome, to } = item;
            const result =
                outcome === 'move' && to !== null
                    ? '→ ' + overview.place(to)
                    : outcome === 'change'
                      ? story.effect(item) || '내용이 바뀜'
                      : { same: '변화 없음', out: '바깥 서비스', held: '누르지 않음' }[
                            outcome === 'idle' || outcome === 'move' ? 'held' : outcome
                        ];
            row.append(u.element('span', result));
            return [row];
        });
        const list = u.element('div', '', 'parts');
        u.folded(list, rows, 12, '개 더 보기');
        u.field(box, '누를 수 있는 것', [list]);
    }
    #ways(target: HTMLElement, job: Job): void {
        const { u, overview } = this;
        const ways = overview.ways(job).filter(({ name }) => name !== '');
        if (ways.length === 0) return;
        const more = u.element('details');
        more.append(u.element('summary', '들어가는 길 ' + String(ways.length) + '개'));
        for (const { screenId, name, item } of ways) {
            const place = item.common ? '모든 화면의 메뉴' : overview.place(screenId);
            const line = u.element('p', place + ' › ');
            line.append(u.element('b', name));
            more.append(line);
        }
        target.append(more);
    }
    #records(target: HTMLElement, { controls }: Job): void {
        const { u } = this;
        const ids = new Set(controls.flatMap(({ item }) => item.featureId ?? []));
        if (ids.size === 0) return;
        const more = u.element('details');
        more.append(u.element('summary', '탐색 기록과 근거 ' + String(ids.size) + '건'));
        for (const id of ids) more.append(u.link('tree', id));
        target.append(more);
    }
}
