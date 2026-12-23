/** Styles of the screen map and of the pictures in it. */
export const mapStyle = `
.shot{position:relative;overflow:hidden;width:100%;aspect-ratio:16/9;background:#eef3f1;border-radius:7px;border:1px solid var(--line)}
.shot img{display:block;width:100%;height:100%;object-fit:cover;object-position:top}
.shot img.part{position:absolute;max-width:none;object-fit:fill}
.shot.none{display:grid;place-items:center;color:var(--muted);font-size:13px}
.ring{position:absolute;box-sizing:content-box;margin:-5px;padding:3px;border:2px solid #e0342b;border-radius:5px;box-shadow:0 0 0 3px #e0342b33}
.grid.map{grid-template-columns:250px minmax(0,1fr);overflow:visible;border:none;gap:0 26px}
.map aside{position:sticky;top:12px;align-self:start;max-height:calc(100vh - 24px);border:1px solid var(--line);border-radius:12px}
.map aside .entry{padding:6px 8px;font-size:14px}
.map aside .entry small{margin-top:0}
.map article{max-height:none;overflow:visible;padding:4px 0}
.legend{display:flex;flex-wrap:wrap;gap:4px 20px;align-items:baseline;margin:0 0 18px;color:var(--muted);font-size:14px}
.legend b{color:var(--ink);font-size:18px}
.legend p{flex-basis:100%;font-size:14px}
.flow{display:grid;grid-template-columns:230px minmax(0,1fr);gap:34px;border-top:1px solid var(--line);padding:24px 0 30px}
.flow .from{position:sticky;top:12px;align-self:start}
.flow .from>small{display:block;color:var(--muted);font-size:12px;margin:0 0 6px}
.flow .to{position:relative;min-width:0}
.flow .to:before{content:"→";position:absolute;left:-27px;top:62px;font-size:20px;line-height:1;color:var(--green)}
.flow h4{margin:0 0 10px;font-size:15px}
.steps-grid+h4,.to details+h4{margin-top:26px}
.steps-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(208px,1fr));gap:16px;align-items:start}
details>.steps-grid{margin-top:8px}
.step{border:1px solid var(--line);border-radius:12px;padding:10px;background:white;min-width:0}
.step.known{background:var(--cream);border-style:dashed}
.cause p{font-size:14px;color:var(--ink);line-height:1.4;margin:7px 2px 0;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.cause b{color:#b3261e;font-size:12px;margin-right:3px}
.cause small{display:block;margin:1px 2px 0;color:var(--muted);font-size:12px}
.down{display:block;text-align:center;color:var(--green);line-height:1;margin:7px 0;font-weight:700}
.also{font-size:13px;line-height:1.45;margin:6px 2px 0}
.screen{display:block;width:100%;text-align:left;padding:0;border:none;background:none}
.screen:hover{background:none}.screen:hover .shot{border-color:var(--green);box-shadow:0 0 0 2px #00645233}
.screen strong,.screen span,.screen small{display:block;margin:0 2px}
.screen strong{margin-top:7px;font-size:15px;line-height:1.35}
.screen span{font-size:13px;line-height:1.4;color:var(--muted);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.screen small{font-size:12px;color:var(--muted);margin-top:3px}
.way{display:flex;flex-wrap:wrap;gap:4px 8px;list-style:none;padding:0;margin:14px 0 0;font-size:14px}
.way .link{margin:0 8px 0 0;padding:0}.way span{color:var(--muted)}
.back{padding:5px 12px;font-size:14px;margin-bottom:12px}
.sheet{display:grid;grid-template-columns:minmax(0,1.15fr) minmax(0,1fr);gap:26px;margin:18px 0}
.capture{position:sticky;top:12px;align-self:start;max-height:calc(100vh - 24px);overflow:auto;overscroll-behavior:contain;border-radius:8px}
.pin{--tone:#8a5a12;position:absolute;padding:0;border:2px solid var(--tone);border-radius:5px;background:color-mix(in srgb,var(--tone) 9%,transparent);font-size:0}
.pin:before{content:attr(data-number);position:absolute;box-sizing:border-box;top:-14px;left:-14px;min-width:18px;height:18px;padding:0 4px;letter-spacing:0;border-radius:9px;background:var(--tone);color:white;font:700 10px/18px var(--mono);text-align:center}
.pin:hover,.pin.chosen{background:color-mix(in srgb,var(--tone) 26%,transparent);z-index:2}
.pin.chosen{box-shadow:0 0 0 4px color-mix(in srgb,var(--tone) 35%,transparent)}
.kind{--tone:#8a5a12;border-top:1px solid var(--line);padding:6px 0 10px}
.move{--tone:#006452}.change{--tone:#1f5fbf}.input{--tone:#7b3fb0}.out{--tone:#5b6967}
.kind>summary{color:var(--tone);font-size:15px}
.item{display:flex;gap:10px;align-items:flex-start;padding:8px 4px;border-radius:8px}
.item.chosen{background:var(--soft);outline:2px solid var(--tone)}
.item>div:not(.mini){flex:1;min-width:0}
.item p{font-size:13px;line-height:1.45;margin:0}
.item .name{color:var(--ink)}.item .name .link{padding:0;margin-right:7px}.item .name small{color:var(--muted);font-size:12px}
.mark{flex:none;min-width:24px;height:24px;padding:0 6px;border-radius:12px;border:none;background:var(--tone);color:white;font:700 12px/24px var(--mono)}
.mark:hover{background:var(--ink)}
.mini{flex:none;width:132px;padding:0;border:none;background:none}
.shot.mini{border:1px solid var(--line)}
@media(max-width:1080px){.sheet{grid-template-columns:minmax(0,1fr)}.capture{position:static;max-height:70vh}.flow{grid-template-columns:minmax(0,1fr);gap:14px}.flow .from{position:static;max-width:280px}.flow .to:before{display:none}}
@media(max-width:759px){.map aside{position:static;margin-bottom:16px}.steps-grid{grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px}.mini{width:96px}}
@media print{.sheet{display:block}.flow{break-inside:avoid}.capture{max-height:none}}`;
