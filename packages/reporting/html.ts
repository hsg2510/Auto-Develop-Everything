import type { ReportView } from '@ade/contracts';
import type { Branch } from './branches.js';
import type { Catalog } from './catalog.js';
import type { FlowScreen } from './flow.js';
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
import { ReportPictures } from './pictures.js';
import { ReportScreen } from './screen.js';
import { ReportStory } from './story.js';
import { ReportOverview } from './overview.js';
import { ReportFunction } from './function.js';
import { ReportAtlas } from './atlas.js';
import { ReportCanvas } from './canvas.js';
import { ReportSide } from './side.js';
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
 const read=(id)=>JSON.parse(document.getElementById(id).textContent);
 const pictures=new (${ReportPictures.toString()})(ui,read("capture-data"));
 const story=new (${ReportStory.toString()})(ui,pictures,read("flow-data"));
 const overview=new (${ReportOverview.toString()})(ui,pictures,story,read("catalog-data"));
 const screen=new (${ReportScreen.toString()})(ui,pictures,story,overview);
 const branches=read("branch-data");
 const side=new (${ReportSide.toString()})(ui,pictures,story,overview,branches);
 const canvas=new (${ReportCanvas.toString()})(ui);
 const atlas=new (${ReportAtlas.toString()})(ui,story,overview,{side,canvas},branches);
 const page=new (${ReportFunction.toString()})(ui,pictures,story,overview,atlas);
 new (${ReportExplorer.toString()})(ui,detail,books,read("tree-data"),{story,screen,overview,page,atlas});
 document.getElementById("print").addEventListener("click",()=>window.print());`;
}

export interface Projections {
    readonly tree: readonly TreeEntry[];
    readonly flow: readonly FlowScreen[];
    readonly catalog: Catalog;
    readonly branches: readonly Branch[];
    // Base64 by the ID of the evidence.
    readonly captures: Readonly<Record<string, string>>;
}
export function renderHtml(view: ReportView, projections: Projections): string {
    const { tree, flow, catalog, branches, captures } = projections;
    return `<!doctype html><html lang="ko"><head><meta charset="utf-8">
 <meta name="viewport" content="width=device-width,initial-scale=1">
 <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self' file: blob:; base-uri 'none'; form-action 'none'">
 <title>${escapeText(view.scope.origin)} · Feature Map</title><style>${style}</style></head>
 <body><header><div><div class="brand"><svg width="30" height="30" viewBox="0 0 30 30" aria-hidden="true">
 <rect width="30" height="30" rx="8" fill="#006454"/><path d="M9 9v12h12M9 15h12" stroke="#c2ffdf" stroke-width="1.5" fill="none"/>
 <g fill="#e3fff1"><circle r="2.5" cx="9" cy="9"/><circle r="2.5" cx="21" cy="15"/><circle r="2.5" cx="21" cy="21"/></g></svg>
 Auto Develop Everything <span>기능 지도</span></div><div id="tabs"></div><button id="print">인쇄</button></div></header>
 <main>${summary(view, new ReportLabels(), catalog)}</main>
 <script type="application/json" id="report-data">${payload(view)}</script>
 <script type="application/json" id="tree-data">${payload(tree)}</script>
 <script type="application/json" id="flow-data">${payload(flow)}</script>
 <script type="application/json" id="catalog-data">${payload(catalog)}</script>
 <script type="application/json" id="branch-data">${payload(branches)}</script>
 <script type="application/json" id="capture-data">${payload(captures)}</script>
 <script>${client()}</script></body></html>`;
}
