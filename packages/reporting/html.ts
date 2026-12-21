import type { ReportView } from '@ade/contracts';
import type { TreeEntry } from './tree.js';
import { ReportUi } from './ui.js';
import { ReportExplorer } from './explorer.js';
import { ReportDetails } from './details.js';
import { style } from './style.js';

function payload(data: unknown): string {
    return JSON.stringify(data)
        .replaceAll('<', String.raw`\u003c`)
        .replaceAll('>', String.raw`\u003e`)
        .replaceAll('&', String.raw`\u0026`);
}
function escapeText(label: string): string {
    return label.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}
function dashboard(view: ReportView): string {
    const pages = new Set(view.states.flatMap((s) => s.instances)).size;
    const controls = view.attempts.filter(
        (a) => a.kind === 'explore' && a.status === 'Observed'
    ).length;
    const verified = view.features.filter((f) => f.levels.includes('Verified')).length;
    const duration = String(Math.round(view.durationMs / 100) / 10) + '초';
    const day = new Date(view.run.startedAt).toLocaleDateString('ko-KR');
    const templates = String(new Set(view.states.map((s) => s.template)).size);
    const fields = [
        ['발견한 기능', view.features.length, '검증 ' + String(verified) + '개'],
        ['페이지', pages, '템플릿 ' + templates + '개'],
        ['화면 상태', view.states.length, '전이 ' + String(view.transitions.length) + '건'],
        ['탐색 행동', controls, '전체 시도 ' + String(view.run.used) + '회'],
        [
            'AI 호출',
            view.run.aiCalls,
            view.scope.ai ? '최대 ' + String(view.run.limits.maxAi) + '회' : '전송 안 함',
        ],
        ['실행 시간', duration, day],
    ] as const;
    return fields
        .map(
            ([label, amount, sub]) =>
                `<div><strong>${label}</strong><b>${String(amount)}</b><small>${sub}</small></div>`
        )
        .join('');
}

function summary(view: ReportView): string {
    const { scope, run } = view;
    const stops = {
        Exhausted: '후보 소진',
        Waiting: '보류 항목 남음',
        Stalled: '신규 발견 정체',
        TimeLimit: '시간 한도',
        ActionLimit: '행동 한도',
        Cancelled: '취소',
        Failed: '실행 실패',
    };
    const stop = run.stopReason === null ? '진행 중' : stops[run.stopReason];
    const labels = [scope.environment, scope.role, view.profile, view.strategy];
    const title = (view.states[0]?.observation.title ?? '') || view.scope.origin;
    return `<div class="kicker">FEATURE MAP &nbsp; / &nbsp; REV. ${String(view.revision)}</div>
 <h1>${escapeText(title)}</h1>
 <div class="meta"><b class="${view.partial ? 'partial' : ''}">${view.partial ? '부분 결과' : '완료'} · ${stop}</b>
 <span>${escapeText(labels.join(' · '))}</span><code>${escapeText(view.url)}</code></div>
 <div class="metrics">${dashboard(view)}</div>
 <details class="run"><summary>실행 정보와 정책</summary>
 <dl><dt>서비스 ID</dt><dd>${scope.serviceId}</dd></dl>
 <dl><dt>실행 ID</dt><dd>${view.runId}</dd></dl>
 <dl><dt>종료 사유</dt><dd>${stop} · ${run.stopReason ?? 'Running'}</dd></dl>
 <dl><dt>허용 행동</dt><dd>${scope.allow.join(' · ')}</dd></dl>
 <dl><dt>진단</dt><dd>${escapeText(view.diagnostics.join(' · ') || '없음')}</dd></dl></details>`;
}
function client(): string {
    return `'use strict';
 const ui=new (${ReportUi.toString()})(JSON.parse(document.getElementById("report-data").textContent));
 const detail=new (${ReportDetails.toString()})(ui);
 new (${ReportExplorer.toString()})(ui,detail,JSON.parse(document.getElementById("tree-data").textContent));
 document.getElementById("print").addEventListener("click",()=>window.print());`;
}

export function renderHtml(view: ReportView, tree: readonly TreeEntry[]): string {
    return `<!doctype html><html lang="ko"><head><meta charset="utf-8">
 <meta name="viewport" content="width=device-width,initial-scale=1">
 <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self' file:; base-uri 'none'; form-action 'none'">
 <title>${escapeText(view.scope.origin)} · Feature Map</title><style>${style}</style></head>
 <body><header><div><div class="brand"><svg width="30" height="30" viewBox="0 0 30 30" aria-hidden="true">
 <rect width="30" height="30" rx="8" fill="#006454"/><path d="M9 9v12h12M9 15h12" stroke="#c2ffdf" stroke-width="1.5" fill="none"/>
 <g fill="#e3fff1"><circle r="2.5" cx="9" cy="9"/><circle r="2.5" cx="21" cy="15"/><circle r="2.5" cx="21" cy="21"/></g></svg>
 Auto Develop Everything <span>탐색 보고서</span></div><button id="print">인쇄</button></div></header>
 <main>${summary(view)}
 <section id="workspace"></section></main>
 <script type="application/json" id="report-data">${payload(view)}</script>
 <script type="application/json" id="tree-data">${payload(tree)}</script>
 <script>${client()}</script></body></html>`;
}
