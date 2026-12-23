import { UNLIMITED, type ReportView, type RunStatus, type StopReason } from '@ade/contracts';
import type { Catalog } from './catalog.js';
import type { ReportLabels } from './labels.js';

export function escapeText(label: string): string {
    return label.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}
function runStatus(view: ReportView): RunStatus {
    // Older runs have no lifecycle. They only recorded why they stopped.
    return view.autonomy?.status ?? (view.run.stopReason === null ? 'Running' : 'Finished');
}
/**
 * Time from the start to the end of the record, including waits and downtime. The recorded
 * duration may cover active time only, so the latest dated record sets the minimum.
 */
function elapsedTime(view: ReportView): number {
    const { autonomy, durationMs, run } = view;
    if (!autonomy) return durationMs;
    const dates = [
        ...view.attempts.map((a) => a.startedAt),
        ...view.evidence.map((e) => e.capturedAt),
        ...autonomy.interventions.map((r) => r.updatedAt),
        ...autonomy.resources.map((r) => r.cleanup.updatedAt),
        ...autonomy.workers.map((w) => w.stoppedAt ?? w.startedAt),
        ...autonomy.recoveries.map((r) => r.at),
    ];
    let elapsed = durationMs;
    for (const at of dates) elapsed = Math.max(elapsed, at - run.startedAt);
    return elapsed;
}
/** Time spent exploring, without user waits and downtime. Null when it was not recorded. */
function activeTime(view: ReportView): number | null {
    const { lifecycle, startedAt } = view.run;
    if (!lifecycle) return null;
    const { activeMs, activeSince } = lifecycle;
    if (activeSince === null) return activeMs;
    return activeMs + Math.max(0, startedAt + elapsedTime(view) - activeSince);
}
function timing(view: ReportView, words: ReportLabels): readonly [string, string, string] {
    const wall = words.duration(elapsedTime(view));
    const active = activeTime(view);
    if (active === null) return ['실행 시간', wall, '활성 시간 미수집'];
    return ['활성 시간', words.duration(active), `전체 경과 ${wall}`];
}
function tries(used: number, limit: number): string {
    if (limit === UNLIMITED) return `${String(used)}회 · 한도 없음`;
    return `${String(used)} / ${String(limit)}회`;
}
function metrics(view: ReportView, words: ReportLabels): string {
    const { features, states, attempts, transitions, run, scope } = view;
    const pages = new Set(states.flatMap((s) => s.instances)).size;
    const controls = attempts.filter((a) => a.kind === 'explore' && a.status === 'Observed').length;
    const verified = features.filter((f) => f.levels.includes('Verified')).length;
    const templates = new Set(states.map((s) => s.template)).size;
    const { maxAi, maxActions } = run.limits;
    const most = maxAi === UNLIMITED ? '한도 없음' : `최대 ${String(maxAi)}회`;
    const fields = [
        ['발견한 기능', features.length, `검증 ${String(verified)}개`],
        ['페이지', pages, `템플릿 ${String(templates)}개`],
        ['화면 상태', states.length, `전이 ${String(transitions.length)}건`],
        ['탐색 행동', controls, `시도 ${tries(run.used, maxActions)}`],
        ['AI 호출', run.aiCalls, scope.ai ? most : '전송 안 함'],
        timing(view, words),
    ] as const;
    return fields
        .map(
            ([label, amount, sub]) =>
                `<div><strong>${label}</strong><b>${String(amount)}</b><small>${sub}</small></div>`
        )
        .join('');
}

const endings: Readonly<Partial<Record<StopReason, string>>> = {
    Exhausted: '실행할 수 있는 후보를 모두 확인했습니다.',
    Waiting: '실행할 수 있는 후보를 모두 확인했습니다. 남은 항목은 승인이나 조건을 기다립니다.',
    Cancelled: '실행이 취소되어 그때까지의 결과만 담았습니다.',
    RateLimited:
        '서비스가 요청이 너무 많다고 응답해 바로 멈췄습니다. 몇 분 뒤 --pace-ms를 늘려 다시 실행하세요.',
    Failed: '오류로 멈췄습니다. 탐색 기록의 실행 정보에서 진단을 확인하세요.',
};
function finished(view: ReportView, words: ReportLabels): string {
    const { stopReason, stagnant, limits } = view.run;
    if (stopReason === null) return '종료 사유가 기록되지 않았습니다.';
    if (stopReason === 'Stalled')
        return `최근 ${String(stagnant)}회 시도에서 새 기능이 나오지 않아 멈췄습니다.`;
    if (stopReason === 'TimeLimit')
        return `시간 한도(${words.duration(limits.maxDurationMs)})를 모두 사용해 멈췄습니다.`;
    if (stopReason === 'ActionLimit')
        return `행동 한도 ${String(limits.maxActions)}회를 모두 사용해 멈췄습니다.`;
    return endings[stopReason] ?? words.stops[stopReason];
}
function explanation(view: ReportView, words: ReportLabels): string {
    switch (runStatus(view)) {
        case 'Running': {
            return '종료 기록이 없습니다. 실행 중에 만든 보고서이거나 도중에 중단된 실행입니다.';
        }
        case 'Paused': {
            return '일시정지한 실행입니다. 다시 시작하면 저장된 지점부터 이어집니다.';
        }
        case 'Waiting': {
            return openRequests(view) > 0
                ? '남은 경로가 모두 사용자 처리를 기다립니다. 아래 요청을 처리하면 이어서 탐색할 수 있습니다.'
                : '남은 경로가 모두 승인이나 조건을 기다립니다. 처리할 요청은 기록되지 않았습니다.';
        }
        case 'Finished': {
            return finished(view, words);
        }
    }
}
function openRequests(view: ReportView): number {
    const settled = new Set<string>(['Resolved', 'Cancelled']);
    const requests = view.autonomy?.interventions ?? [];
    return requests.filter((r) => !settled.has(r.status)).length;
}
function shortcuts(view: ReportView): string {
    const { autonomy } = view;
    if (!autonomy) return '';
    const { unresolvedWrites, resources } = autonomy;
    const leftovers = resources.filter((r) => r.cleanup.status !== 'Cleaned').length;
    const entries = [
        ['interventions', '처리할 요청', openRequests(view)],
        ['writes', '확인되지 않은 쓰기', unresolvedWrites.length],
        ['resources', '정리하지 못한 테스트 데이터', leftovers],
    ] as const;
    const buttons = entries
        .filter((entry) => entry[2] > 0)
        .map(
            ([section, label, amount]) =>
                `<button type="button" class="link" data-section="${section}">${label} ${String(amount)}건 →</button>`
        );
    return buttons.length > 0 ? `<div class="status wait">${buttons.join('')}</div>` : '';
}
function status(view: ReportView, words: ReportLabels): string {
    const { pending } = view;
    const held =
        pending.length > 0 ? ` 실행하지 않은 항목이 ${String(pending.length)}건 있습니다.` : '';
    const waits = runStatus(view) === 'Waiting';
    return `<section class="status${waits ? ' wait' : ''}" aria-label="실행 상태">
 <strong>${stopLabel(view, words)}</strong><p>${explanation(view, words)}${held}</p></section>`;
}
function stopLabel(view: ReportView, words: ReportLabels): string {
    const current = runStatus(view);
    const { stopReason } = view.run;
    return current === 'Finished' && stopReason !== null
        ? words.stops[stopReason]
        : words.runs[current];
}

function policyOf({ policyVersion, liveChanges }: ReportView['scope']): string {
    if (liveChanges === true) return '데이터 변경 허용, 결제와 삭제만 확인';
    return policyVersion === 2 ? '변경 전 소유권 확인' : '소유권 확인 이전 정책';
}
function execution(view: ReportView, words: ReportLabels): string {
    const { run, scope, autonomy } = view;
    const { limits, lifecycle } = run;
    const active = activeTime(view);
    const missing = '미수집';
    const policy = policyOf(scope);
    const { maxDurationMs: most } = limits;
    const longest = most === UNLIMITED ? ' · 한도 없음' : ` / ${words.duration(most)}`;
    const rows = [
        ['시작 시각', words.time(run.startedAt)],
        ['실행 방식', autonomy ? words.modes[autonomy.mode] : missing],
        ['다시 시작', lifecycle ? `${String(lifecycle.resumes)}회` : missing],
        ['활성 시간', active === null ? missing : `${words.duration(active)}${longest}`],
        ['전체 경과', words.duration(elapsedTime(view))],
        ['행동 시도', tries(run.used, limits.maxActions)],
        ['AI 호출', scope.ai ? tries(run.aiCalls, limits.maxAi) : '전송 안 함'],
        ['정책 버전', `${String(scope.policyVersion)} · ${policy}`],
    ] as const;
    return rows.map(([title, value]) => `<dl><dt>${title}</dt><dd>${value}</dd></dl>`).join('\n ');
}
const fileKinds = { style: '스타일', font: '글꼴', image: '이미지', script: '스크립트' } as const;
/** Without these files a page can look or work broken, which explains what could not be used. */
function outside({ states, attempts }: ReportView): string {
    const seen = states.flatMap(({ observation }) => observation.outside ?? []);
    const hosts = Map.groupBy(
        seen,
        ({ host, loaded }) => (loaded ? '사용함' : '막음') + ' · ' + host
    );
    if (hosts.size === 0) return '';
    const rows = [...hosts].map(([host, files]) => {
        const kinds = [...new Set(files.map(({ kind }) => fileKinds[kind]))];
        return `${host} (${kinds.join(', ')})`;
    });
    const covered = attempts.filter(({ reason }) => reason === 'target-covered').length;
    if (covered > 0)
        rows.push(
            `다른 요소에 덮여 누르지 못한 시도 ${String(covered)}회 · 막은 도메인은 --design-host로 허용할 수 있음`
        );
    if (seen.some(({ kind, loaded }) => kind === 'script' && !loaded))
        rows.push(
            '메뉴나 버튼이 움직이지 않으면 서비스를 만든 도구의 도메인을 --script-host로 허용할 수 있음'
        );
    return `<dl><dt>다른 도메인의 파일</dt><dd>${rows.map((row) => escapeText(row)).join('<br>')}</dd></dl>`;
}
/** The service in one sentence: how much there is and as whom it was seen. */
function lead(view: ReportView, words: ReportLabels, catalog: Catalog): string {
    const { areas, readings } = catalog;
    const jobs = areas.flatMap((area) => area.jobs);
    const texts = readings.length + areas.flatMap((area) => area.pages).length;
    const read = texts === 0 ? '' : ` · 읽는 화면 <b>${String(texts)}개</b>`;
    const roles = [...new Set((view.autonomy?.sessions ?? []).map(({ role }) => role))];
    const who =
        roles.length === 0
            ? '로그인하지 않고 둘러봤습니다.'
            : `${escapeText(roles.join(', '))} 역할로 로그인해 둘러봤습니다.`;
    const left = jobs.filter(({ status }) => status === 'idle').length;
    const more = left === 0 ? '' : ` ${String(left)}가지는 아직 눌러 보지 못했습니다.`;
    // Whatever kept the run from seeing everything belongs beside the number of functions.
    const complete = runStatus(view) === 'Finished' && view.run.stopReason === 'Exhausted';
    const end = complete ? '' : ' ' + explanation(view, words);
    return `<p class="lead">할 수 있는 일 <b>${String(jobs.length)}가지</b>${read}. ${who}${end}${more}</p>`;
}
export function summary(view: ReportView, words: ReportLabels, catalog: Catalog): string {
    const { scope, run } = view;
    const stop = stopLabel(view, words);
    const day = new Date(run.startedAt).toLocaleDateString('ko-KR');
    const labels = [scope.environment, scope.role, view.profile, view.strategy, day];
    return `<h1>${escapeText(catalog.service)}</h1>${lead(view, words, catalog)}${shortcuts(view)}
 <section id="workspace"></section>
 <section id="run" hidden><div class="kicker">REV. ${String(view.revision)}</div>
 <div class="meta"><b class="${view.partial ? 'partial' : ''}">${view.partial ? '부분 결과' : '완료'} · ${stop}</b>
 <span>${escapeText(labels.join(' · '))}</span><code>${escapeText(view.url)}</code></div>
 ${status(view, words)}
 <div class="metrics">${metrics(view, words)}</div>
 <details class="run"><summary>실행 정보와 정책</summary>
 <dl><dt>서비스 ID</dt><dd>${scope.serviceId}</dd></dl>
 <dl><dt>실행 ID</dt><dd>${view.runId}</dd></dl>
 <dl><dt>종료 사유</dt><dd>${stop} · ${run.stopReason ?? runStatus(view)}</dd></dl>
 ${execution(view, words)}
 <dl><dt>허용 행동</dt><dd>${scope.allow.map((effect) => words.effects[effect]).join(' · ')}${scope.liveChanges === true ? ' · 실제 서비스의 데이터 변경 허용' : ''}</dd></dl>
 ${outside(view)}
 <dl><dt>진단</dt><dd>${escapeText(view.diagnostics.join(' · ') || '없음')}</dd></dl></details></section>`;
}
