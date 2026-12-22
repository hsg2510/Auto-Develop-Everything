import type { ReportView, RunStatus } from '@ade/contracts';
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
function metrics(view: ReportView, words: ReportLabels): string {
    const { features, states, attempts, transitions, run, scope } = view;
    const pages = new Set(states.flatMap((s) => s.instances)).size;
    const controls = attempts.filter((a) => a.kind === 'explore' && a.status === 'Observed').length;
    const verified = features.filter((f) => f.levels.includes('Verified')).length;
    const templates = new Set(states.map((s) => s.template)).size;
    const { maxAi, maxActions } = run.limits;
    const fields = [
        ['발견한 기능', features.length, `검증 ${String(verified)}개`],
        ['페이지', pages, `템플릿 ${String(templates)}개`],
        ['화면 상태', states.length, `전이 ${String(transitions.length)}건`],
        ['탐색 행동', controls, `시도 ${String(run.used)} / ${String(maxActions)}회`],
        ['AI 호출', run.aiCalls, scope.ai ? `최대 ${String(maxAi)}회` : '전송 안 함'],
        timing(view, words),
    ] as const;
    return fields
        .map(
            ([label, amount, sub]) =>
                `<div><strong>${label}</strong><b>${String(amount)}</b><small>${sub}</small></div>`
        )
        .join('');
}

function finished(view: ReportView, words: ReportLabels): string {
    const { stopReason, stagnant, limits } = view.run;
    switch (stopReason) {
        case 'Exhausted': {
            return '실행할 수 있는 후보를 모두 확인했습니다.';
        }
        case 'Waiting': {
            return '실행할 수 있는 후보를 모두 확인했습니다. 남은 항목은 승인이나 조건을 기다립니다.';
        }
        case 'Stalled': {
            return `최근 ${String(stagnant)}회 시도에서 새 기능이 나오지 않아 멈췄습니다.`;
        }
        case 'TimeLimit': {
            return `시간 한도(${words.duration(limits.maxDurationMs)})를 모두 사용해 멈췄습니다.`;
        }
        case 'ActionLimit': {
            return `행동 한도 ${String(limits.maxActions)}회를 모두 사용해 멈췄습니다.`;
        }
        case 'Cancelled': {
            return '실행이 취소되어 그때까지의 결과만 담았습니다.';
        }
        case 'Failed': {
            return '오류로 멈췄습니다. 아래 실행 정보의 진단을 확인하세요.';
        }
        case null: {
            return '종료 사유가 기록되지 않았습니다.';
        }
    }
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
    return buttons.length > 0 ? `<div>${buttons.join('')}</div>` : '';
}
function status(view: ReportView, words: ReportLabels): string {
    const { pending } = view;
    const held =
        pending.length > 0 ? ` 실행하지 않은 항목이 ${String(pending.length)}건 있습니다.` : '';
    const waits = runStatus(view) === 'Waiting';
    return `<section class="status${waits ? ' wait' : ''}" aria-label="실행 상태">
 <strong>${stopLabel(view, words)}</strong><p>${explanation(view, words)}${held}</p>${shortcuts(view)}</section>`;
}
function stopLabel(view: ReportView, words: ReportLabels): string {
    const current = runStatus(view);
    const { stopReason } = view.run;
    return current === 'Finished' && stopReason !== null
        ? words.stops[stopReason]
        : words.runs[current];
}

function execution(view: ReportView, words: ReportLabels): string {
    const { run, scope, autonomy } = view;
    const { limits, lifecycle } = run;
    const active = activeTime(view);
    const missing = '미수집';
    const policy = scope.policyVersion === 2 ? '변경 전 소유권 확인' : '소유권 확인 이전 정책';
    const rows = [
        ['시작 시각', words.time(run.startedAt)],
        ['실행 방식', autonomy ? words.modes[autonomy.mode] : missing],
        ['다시 시작', lifecycle ? `${String(lifecycle.resumes)}회` : missing],
        [
            '활성 시간',
            active === null
                ? missing
                : `${words.duration(active)} / ${words.duration(limits.maxDurationMs)}`,
        ],
        ['전체 경과', words.duration(elapsedTime(view))],
        ['행동 시도', `${String(run.used)} / ${String(limits.maxActions)}회`],
        ['AI 호출', scope.ai ? `${String(run.aiCalls)} / ${String(limits.maxAi)}회` : '전송 안 함'],
        ['정책 버전', `${String(scope.policyVersion)} · ${policy}`],
    ] as const;
    return rows.map(([title, value]) => `<dl><dt>${title}</dt><dd>${value}</dd></dl>`).join('\n ');
}
export function summary(view: ReportView, words: ReportLabels): string {
    const { scope, run } = view;
    const stop = stopLabel(view, words);
    const day = new Date(run.startedAt).toLocaleDateString('ko-KR');
    const labels = [scope.environment, scope.role, view.profile, view.strategy, day];
    const title = (view.states[0]?.observation.title ?? '') || view.scope.origin;
    return `<div class="kicker">FEATURE MAP &nbsp; / &nbsp; REV. ${String(view.revision)}</div>
 <h1>${escapeText(title)}</h1>
 <div class="meta"><b class="${view.partial ? 'partial' : ''}">${view.partial ? '부분 결과' : '완료'} · ${stop}</b>
 <span>${escapeText(labels.join(' · '))}</span><code>${escapeText(view.url)}</code></div>
 ${status(view, words)}
 <div class="metrics">${metrics(view, words)}</div>
 <details class="run"><summary>실행 정보와 정책</summary>
 <dl><dt>서비스 ID</dt><dd>${scope.serviceId}</dd></dl>
 <dl><dt>실행 ID</dt><dd>${view.runId}</dd></dl>
 <dl><dt>종료 사유</dt><dd>${stop} · ${run.stopReason ?? runStatus(view)}</dd></dl>
 ${execution(view, words)}
 <dl><dt>허용 행동</dt><dd>${scope.allow.map((effect) => words.effects[effect]).join(' · ')}</dd></dl>
 <dl><dt>진단</dt><dd>${escapeText(view.diagnostics.join(' · ') || '없음')}</dd></dl></details>`;
}
