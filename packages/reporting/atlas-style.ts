/** Styles of the map: cards from left to right, joined by lines, and the panel beside it. */
export const atlasStyle = `
@media(min-width:1525px){body:has(.chart) :is(header>div,main){width:calc(100% - 84px)}}
.chart-bar{display:flex;align-items:center;justify-content:space-between;gap:8px 20px;margin:0 0 10px}
.chart-bar .guide{font-size:14px;margin:0}
.zoom{flex:none;display:flex;align-items:center;gap:4px;font-size:14px}
.zoom button{padding:4px 11px;line-height:1.5}.zoom output{min-width:48px;text-align:center;font-variant-numeric:tabular-nums}
.chart{--edge:#a9c9be;--on:#006452;display:grid;grid-template-columns:minmax(0,1fr);height:max(480px,calc(100vh - 262px));border:1px solid var(--line);border-radius:14px;overflow:hidden}
.chart:has(>.side){grid-template-columns:minmax(0,1fr) minmax(320px,400px)}
.canvas{overflow:auto;overscroll-behavior:contain;cursor:grab;user-select:none;-webkit-user-select:none;background-color:#f7faf8;background-image:radial-gradient(#c3d9d0 .8px,transparent 1px);background-size:20px 20px}
.canvas.held,.canvas.held *{cursor:grabbing}
.canvas:focus-visible{outline-offset:-3px}
.tree{--y:34px;list-style:none;margin:0;padding:0}
.canvas>.tree{width:max-content;padding:22px 26px 12px 22px}
.tree>li{position:relative;display:flex;align-items:flex-start;padding:0 0 14px}
.hop{display:flex;align-items:flex-start}
.tree .tree>li:before{content:"";position:absolute;left:0;top:0;width:18px;height:var(--y);box-sizing:border-box;border:solid var(--edge);border-width:0 0 2px 2px;border-bottom-left-radius:12px}
.tree .tree>li:first-child:before{border-left:none;border-radius:0}
.tree .tree>li:not(:last-child):after{content:"";position:absolute;left:0;top:0;bottom:0;border-left:2px solid var(--edge)}
.tree .tree>li:first-child:after{top:calc(var(--y) - 2px)}
.edge{position:relative;flex:none;width:184px;min-height:var(--y);padding:0 26px 0 22px}
.edge:before{content:"";position:absolute;left:18px;right:7px;top:calc(var(--y) - 2px);border-top:2px solid var(--edge)}
.edge:after{content:"";position:absolute;right:1px;top:calc(var(--y) - 7px);border:6px solid transparent;border-left:9px solid var(--edge);border-right:none}
.edge .pressed{position:relative;padding-top:calc(var(--y) + 1px)}
.edge .pressed:has(.shot){padding-top:calc(var(--y) - 22px)}
.edge .cause p{font-size:13px;line-height:1.35;margin-top:5px}
.edge .cause small{display:-webkit-box;-webkit-line-clamp:1;-webkit-box-orient:vertical;overflow:hidden}
.edge .ring{margin:-3px;padding:1px;box-shadow:0 0 0 2px #e0342b33}
.node{flex:none;width:316px;padding:8px;border:1px solid #c8d8d1;border-radius:12px;background:white;box-shadow:0 1px 3px #132f2e14}
.node.dialog{border-style:dashed;border-color:#86a99c}
.node.chosen{border-color:var(--on);border-style:solid;box-shadow:0 0 0 3px #00645233}
.node:focus{outline:3px solid #dc863e;outline-offset:2px;border-radius:12px}
.node .screen{display:grid;grid-template-columns:138px minmax(0,1fr);grid-template-rows:auto auto 1fr;column-gap:10px;border-radius:6px}
.node .screen .shot{grid-row:1/4}.node .screen strong{margin-top:1px}
.node .screen>*{grid-column:2}.node .screen>.shot{grid-column:1}
.node .screen strong{display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}
.task{display:flex;flex-wrap:wrap;align-items:center;gap:0 8px;width:100%;text-align:left;border:none;border-top:1px solid var(--line);border-radius:0;background:none;padding:5px 2px}
.screen+.task{margin-top:8px}
.task strong{flex:1;min-width:0;font-size:14px;font-weight:600;line-height:1.45;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.task small{flex-basis:100%;color:var(--muted);font-size:12px}
.task .chip{font-size:11px;padding:1px 7px}
.task:hover strong{color:var(--green)}
.rest{display:block;width:100%;border:none;border-top:1px solid var(--line);border-radius:0;background:none;padding:5px 2px 1px;text-align:left;font-size:13px;color:var(--green);font-weight:600}
.under{position:relative;padding-left:48px}
.under:not([open]){min-height:calc(var(--y) + 12px)}
.under:before{content:"";position:absolute;left:0;width:48px;top:calc(var(--y) - 2px);border-top:2px solid var(--edge)}
.under:not([open]):before{width:14px}
.under>summary{position:absolute;left:12px;top:calc(var(--y) - 13px);min-width:24px;height:24px;padding:0 6px;list-style:none;text-align:center;border:2px solid var(--edge);border-radius:12px;background:white;font:700 12px/20px var(--mono)}
.under>summary::-webkit-details-marker{display:none}
.under>summary:before{content:"+"}.under[open]>summary:before{content:"−"}
.under[open]>summary span{display:none}.under>summary:hover{background:var(--mint)}
.tree>li.more{--y:18px}
.more>details>summary{margin-left:18px;padding:5px 14px;border:1px solid #c8d8d1;border-radius:18px;background:white;font-size:13px;width:max-content}
.more>details>.tree{--y:34px;padding-top:12px}
.more>details>.tree>li:first-child:before{border-left:2px solid var(--edge);border-bottom-left-radius:12px}
.more>details>.tree>li:first-child:after{top:0}
.more:has(>details[open]):after{content:"";position:absolute;left:0;top:0;height:50px;border-left:2px solid var(--edge)}
.lanes{display:flex;align-items:flex-start;gap:26px;margin-top:-14px}
.tree .tree>li.lane{display:block;flex:none;padding:14px 0 0}
.tree .tree>li.lane:before{right:-26px;width:auto;height:0;border-width:2px 0 0;border-radius:0}
.tree .tree>li.lane:last-child:before,.tree .tree>li.lane:not(:first-child):after{display:none}
.tree .tree>li.lane:first-child:after{top:0;bottom:auto;height:calc(var(--y) + 14px)}
.tree .lane:not(:first-child)>.tree>li:first-child:before{top:-14px;height:calc(var(--y) + 14px);border-left:2px solid var(--edge);border-bottom-left-radius:12px}
.tree .lane:not(:first-child)>.tree>li:first-child:after{top:-14px}
.tree .tree>li.lane:has(~.on):before,.tree .tree>li.on:not(.lane):before,.on>.hop>.edge:before,.under:has(>.tree>.on):before{border-color:var(--on)}
.on>.hop>.edge:after{border-left-color:var(--on)}
.tree .tree>li:has(~.on):after,.more.on:has(>details[open]):after{border-color:var(--on)}
.under:has(>.tree>.on)>summary{border-color:var(--on)}
.canvas>.tree>.more:has(>details[open]):after,.canvas>.tree>.more>details>.tree>li:before,.canvas>.tree>.more>details>.tree>li:after{display:none}
.canvas>.tree>.more>details>summary{margin-left:0}
.side{position:relative;overflow:auto;overscroll-behavior:contain;border-left:1px solid var(--line);background:white;padding:16px 18px 24px}
.side:focus{outline:none}
.side h3{border:none;margin:0 40px 0 0;padding:0;font-size:19px;line-height:1.35;letter-spacing:-.03em}
.side .where{font-size:13px;margin:2px 0 10px}
.side h4{margin:20px 0 2px;font-size:14px;color:var(--ink);font-weight:650}.side h4 small{font-weight:500;color:var(--muted)}
.side p{font-size:14px}.side .reading{line-height:1.7;margin:0}
.side .close{position:sticky;float:right;top:0;z-index:3;width:32px;height:32px;padding:0;margin:-2px -4px 0 0;font-size:20px;line-height:1}
.side .more-about{margin-top:10px;font-size:14px;font-weight:600;color:var(--green);padding:6px 14px}
.side .pressed{max-width:260px;margin-top:6px}
.side .next .link{display:block;margin:0}
.side .job .shot{width:112px}
@media(max-width:759px){
#tabs nav{grid-template-columns:repeat(4,minmax(0,1fr))}
.chart-bar{flex-wrap:wrap}
.chart,.chart:has(>.side){grid-template-columns:minmax(0,1fr);height:max(420px,calc(100vh - 230px))}
.chart:has(>.side){position:fixed;inset:0;z-index:5;height:auto;grid-template-rows:2fr 3fr;border:none;border-radius:0}
.side{border:none;border-top:1px solid var(--line);box-shadow:0 -6px 24px #132f2e26}
}
@media print{
.chart,.chart:has(>.side){display:block;height:auto;border:none;position:static}.zoom,.side,.under>summary{display:none}
.canvas{overflow:visible;background:none}.canvas>.tree{zoom:1!important;width:auto;padding:0}
.canvas .tree>li,.lanes{display:block;margin:0}.canvas .tree>li{padding:0 0 10px}.canvas .tree>li.lane{padding:0}
.canvas .under{padding:10px 0 0 20px;min-height:0}.canvas .under:before,.canvas li:before,.canvas li:after{display:none!important}
.hop{break-inside:avoid}
}
`;
