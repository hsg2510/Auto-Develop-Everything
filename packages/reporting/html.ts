import type { ReportView } from '@ade/contracts';
import type { TreeEntry } from './tree.js';
import { ReportLabels } from './labels.js';
import { ReportUi } from './ui.js';
import { ReportExplorer } from './explorer.js';
import { ReportDetails } from './details.js';
import { ReportExecution } from './execution.js';
import { ReportAutonomy } from './autonomy.js';
import { ReportInsight } from './insight.js';
import { ReportSource } from './source.js';
import { SourceDigest } from './digest.js';
import { escapeText, summary } from './summary.js';
import { style } from './style.js';

function payload(data: unknown): string {
    return JSON.stringify(data)
        .replaceAll('<', String.raw`\u003c`)
        .replaceAll('>', String.raw`\u003e`)
        .replaceAll('&', String.raw`\u0026`);
}
function client(): string {
    return `'use strict';
 const words=new (${ReportLabels.toString()})();
 const ui=new (${ReportUi.toString()})(JSON.parse(document.getElementById("report-data").textContent),words);
 const digest=ui.data.source?new (${SourceDigest.toString()})(ui.data.source,ui.data,words):undefined;
 const detail=new (${ReportDetails.toString()})(ui,digest);
 const execution=new (${ReportExecution.toString()})(ui,detail);
 const autonomy=new (${ReportAutonomy.toString()})(ui,execution);
 const insight=new (${ReportInsight.toString()})(ui);
 const books=new Map([["autonomy",autonomy],["insight",insight]]);
 if(digest)books.set("source",new (${ReportSource.toString()})(ui,digest));
 new (${ReportExplorer.toString()})(ui,detail,books,JSON.parse(document.getElementById("tree-data").textContent));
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
 <main>${summary(view, new ReportLabels())}
 <section id="workspace"></section></main>
 <script type="application/json" id="report-data">${payload(view)}</script>
 <script type="application/json" id="tree-data">${payload(tree)}</script>
 <script>${client()}</script></body></html>`;
}
