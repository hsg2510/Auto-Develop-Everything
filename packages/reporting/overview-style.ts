/** Styles of the first page and of the page of one function. */
export const overviewStyle = `
.areas{columns:3 340px;column-gap:28px}
.area{break-inside:avoid;padding:0 0 22px}
.area h3{display:flex;justify-content:space-between;align-items:baseline;border:none;border-bottom:2px solid var(--ink);margin:0;padding:0 0 6px;font-size:17px;letter-spacing:-.03em}
.area h3 small{font-size:13px;font-weight:500;color:var(--muted)}
.job{display:flex;align-items:center;gap:12px;width:100%;text-align:left;border:none;border-bottom:1px solid var(--line);border-radius:0;background:none;padding:8px 2px}
.job:hover{background:var(--soft)}.job:hover strong{color:var(--green)}
.job .shot{flex:none;width:124px;border-radius:6px}
.job>span{flex:1;min-width:0}
.job strong{display:block;font-size:15px;line-height:1.35}
.job small{color:var(--muted);font-size:13px;line-height:1.4;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.chip{flex:none;display:inline-block;font-style:normal;font-size:12px;font-weight:600;line-height:1.5;padding:2px 8px;border:1px solid;border-radius:12px;letter-spacing:-.02em;white-space:nowrap}
.chip.seen{color:#00573f;background:#e2f6ec;border-color:#8fcdb2}
.chip.held{color:#94390c;background:#fff3e8;border-color:#e3ab82}
.chip.out{color:#34476e;background:#eef2fa;border-color:#afbdd8}
.chip.same{color:#5a625f;background:#f2f4f3;border-color:#c4ccc8}
.chip.idle{color:#5a625f;background:white;border-color:#9aa5a0;border-style:dashed}
div.status{padding:3px 14px;margin:8px 0 0}
.chips{display:flex;flex-wrap:wrap;gap:6px}
.bar .chips{margin:0}
.chips button.chip{cursor:pointer;padding:3px 11px;font-size:13px}
.chips button.chip b{margin-left:5px;font-variant-numeric:tabular-nums}
.chips button[aria-pressed=true]{outline:2px solid var(--ink);outline-offset:1px}
.pages{font-size:14px;line-height:1.9;margin:7px 2px 0}
.pages .link{font-size:14px;padding:0;margin:0 14px 0 0}
.pages span{display:inline-block;margin:0 14px 0 0;color:var(--ink)}
.pages span small{color:var(--muted);font-size:12px}
.turn{display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap}
.turn .back{margin:0 0 14px}
h2 .chip{vertical-align:middle;margin-left:12px;letter-spacing:0;font-size:13px}
.how{list-style:none;counter-reset:how;display:grid;grid-template-columns:repeat(auto-fit,minmax(min(240px,100%),1fr));gap:20px;padding:0;margin:20px 0 24px}
.how li{counter-increment:how;min-width:0;max-width:460px}
.how strong{display:flex;gap:9px;align-items:flex-start;font-size:15px;line-height:1.45;min-height:44px;margin:0 0 8px}
.how strong:before{content:counter(how);flex:none;width:24px;height:24px;border-radius:12px;background:var(--ink);color:white;text-align:center;font:700 13px/24px var(--mono);letter-spacing:0}
.stop{display:grid;place-content:center;gap:6px;text-align:center;aspect-ratio:1/.62;padding:18px;border:2px dashed #d9b494;border-radius:8px;background:#fffaf5;color:#7c3a14}
.stop.out,.stop.same,.stop.idle,.stop.seen{border-color:#b9c6c0;background:var(--cream);color:var(--ink)}
.stop span{font-size:14px;line-height:1.5}
.about{border-top:1px solid var(--line);padding:10px 0;margin:0 0 6px}
.parts{max-width:760px}
.each{display:flex;flex-wrap:wrap;gap:0 9px;padding:4px 0;border-bottom:1px solid var(--line);line-height:1.5}
.each b{font-weight:600}.each small{color:var(--muted);line-height:inherit}.each span{margin-left:auto;color:var(--muted);font-size:13px}
article>details p{font-size:14px;margin:3px 0}
.map aside h4{margin:12px 8px 3px;font-size:12px;color:var(--muted);font-weight:650}
.map aside h4:first-child{margin-top:4px}
@media(max-width:759px){
.areas{columns:1}.area{padding-bottom:18px}
.job .shot{width:92px}.job strong{font-size:15px}
.jobs aside{display:none}
.how{grid-template-columns:minmax(0,1fr);gap:22px}.how strong{min-height:0}
}
@media print{.areas{columns:2}.how li{break-inside:avoid}.turn{display:none}}
`;
