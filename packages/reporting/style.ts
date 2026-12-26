import { atlasStyle } from './atlas-style.js';
import { mapStyle } from './map-style.js';
import { overviewStyle } from './overview-style.js';

export const style = `
:root{--ink:#132f2e;--green:#006452;--mint:#d9f4e9;--soft:#eff8f4;--line:#d9e4df;--muted:#526865;--cream:#f6f9f7;--mono:ui-monospace,SFMono-Regular,Consolas,monospace}
*{box-sizing:border-box}
body{margin:0;font:15px/1.6 -apple-system,BlinkMacSystemFont,"Apple SD Gothic Neo","Malgun Gothic",sans-serif;color:var(--ink);letter-spacing:-.015em;word-break:keep-all;overflow-wrap:anywhere}
button,input,select{font:inherit;letter-spacing:inherit;color:inherit;background:white;border:1px solid var(--line);border-radius:8px;padding:8px 14px;min-width:0;max-width:100%}
summary,button,select{cursor:pointer}
button:hover{background:var(--soft);border-color:#9dcab9}
:focus-visible{outline:3px solid #dc863e;outline-offset:1px}
header{border-bottom:1px solid var(--line);font-size:14px}
header>div,main{width:min(1440px,100% - 84px);margin:auto}
header>div,.brand,.meta,.bar,nav,.badges,.route{display:flex;align-items:center;gap:12px}
header>div{min-height:56px;justify-content:space-between}
#tabs{margin:0 auto 0 18px;align-self:stretch;display:flex;min-width:0}
.brand{font-weight:680;letter-spacing:-.025em;font-size:16px}
.brand span{color:var(--muted);font-weight:450;border-left:1px solid var(--line);padding-left:12px;font-size:14px}
header button{padding:5px 14px;font-weight:610;color:var(--green)}
main{padding:18px 0 56px}
.kicker,.axis{font:650 12px/1.5 var(--mono);color:var(--green);letter-spacing:.07em}
.kicker:before{content:"";display:inline-block;width:22px;border-top:2px solid #179774;margin:0 10px 4px 0}
h1,h2,h3,p,ol{margin:0}
h1{font-size:clamp(24px,2.3vw,32px);line-height:1.25;letter-spacing:-.045em;margin:4px 0 6px}
.meta{flex-wrap:wrap;gap:6px 14px;color:var(--muted);font-size:14px}
.meta b{color:var(--green)}
.meta b.partial,.warning{color:#984015}
.meta code{margin-left:auto}
code{font:500 12px/1.4 var(--mono);color:var(--muted)}
.metrics{display:grid;grid-template-columns:repeat(6,minmax(0,1fr));gap:20px 0;margin:12px 0 6px;padding:12px 0;background-color:#0b3732;background-image:radial-gradient(#b5edcf26 .8px,transparent 1px);background-size:15px 15px;border-radius:15px;color:white}
.metrics div{padding:0 clamp(14px,2.2vw,32px);border-left:1px solid #42635e}
.metrics div:first-child{border:none}
.metrics strong{font-size:14px;color:#d1ede3}
.metrics b{display:block;font-size:clamp(20px,1.8vw,25px);line-height:1.25;letter-spacing:-.045em;font-variant-numeric:tabular-nums;margin:2px 0}
.metrics div:first-child b{color:#95efc4}
.metrics small{color:#b8d5ce;font-size:13px}
.status{border:1px solid #c9ddd5;background:var(--soft);border-radius:12px;padding:8px 16px;margin:12px 0 0;font-size:14px}
.status strong{color:var(--green);font-size:15px}
.status p{color:var(--ink);margin:1px 0 0}
.status.wait,.notice{background:#fff9f1;border-color:#ecd2b3}
.status.wait strong,.notice>strong{color:#8d4416}
.facts{background:var(--soft);border-radius:10px;padding:8px 16px;margin:14px 0}
.notice{border:1px solid #ecd2b3;border-radius:10px;padding:10px 16px;margin:14px 0;font-size:14px}
details{font-size:14px}
summary{color:var(--green);padding:6px 0;font-weight:600}
.run{margin:0 0 6px}
.run summary{color:var(--muted)}
.run[open]{background:var(--cream);padding:8px 18px 16px;border:1px solid var(--line);border-radius:12px}
nav{gap:6px 22px;overflow:auto}
nav button{border:none;border-bottom:3px solid transparent;padding:10px 2px;border-radius:0;flex:none;font-weight:600;color:var(--muted)}
nav button[aria-pressed=true],nav button[aria-expanded=true]{border-color:#0a856d;color:var(--green)}
#tabs nav{align-self:stretch}#tabs nav button{height:100%;font-size:15px}
.records{border-bottom:1px solid var(--line);margin:0 0 4px}
.lead{font-size:15px;color:var(--ink);margin:0 0 2px}.lead b{font-weight:680}
[hidden]{display:none!important}
.bar{margin:12px 0 16px;font-size:14px}
.bar input{width:min(330px,44%)}
.bar>span{margin-left:auto;color:var(--muted);flex:none}
.bar .chips+input{margin-left:auto}.bar .chips~span{margin-left:0}
.grid{display:grid;grid-template-columns:minmax(300px,32%) minmax(0,1fr);border:1px solid var(--line);border-radius:14px;overflow:hidden}
aside,article{max-height:clamp(540px,78vh,920px);overflow:auto;overscroll-behavior:contain;scrollbar-color:#b5cec5 transparent}
aside{background:var(--cream);border-right:1px solid var(--line);padding:10px}
aside summary{padding:8px 10px}
.entry{display:flex;align-items:baseline;gap:10px;text-align:left;width:100%;border-color:transparent;background:none;padding:11px 10px;font-weight:590;font-size:15px}
.entry code{flex:none}
.entry small,.nodes small,.gallery small,.row small{display:block;font-size:12px;font-weight:430;color:var(--muted);margin-top:3px}
.entry em{font-style:normal;font-size:12px;color:var(--green);margin-left:auto;flex:none}
.entry em.warning{color:#984015;font-weight:650}
.entry[aria-current=true]{background:#dcf2e8;color:#034f42}
.entry[aria-current=true] code{color:inherit}
.children{margin-left:14px;border-left:1px solid #bed6cc;padding-left:4px}
.grid>aside[hidden]+article{grid-column:1/-1}
article{padding:clamp(22px,3vw,38px);scroll-margin-top:10px}
h2{font-size:clamp(24px,2.5vw,32px);line-height:1.32;letter-spacing:-.04em;margin:8px 0}
h3{font-size:18px;border-top:1px solid var(--line);margin:23px 0 9px;padding-top:18px}
p{color:var(--muted);margin:4px 0}
.empty{text-align:center;padding:60px 0}
.badges{margin:12px 0 20px;flex-wrap:wrap;gap:7px}
.badges span{font-size:12px;font-weight:650;padding:3px 9px;border-radius:5px;background:#eaf0ef;color:var(--muted)}
.badges .Observed,.badges .Reproduced,.badges .Verified{background:var(--mint);color:var(--green)}
.badges .Inferred,.badges .wait{background:#fff1df;color:#8d4416}
.badges .good{background:var(--mint);color:var(--green)}
dl{display:grid;grid-template-columns:100px minmax(0,1fr);gap:12px;margin:7px 0;font-size:14px}
dt{color:var(--muted)}dd{margin:0}
.link,.proof{display:inline-block;vertical-align:middle;color:var(--green);font-size:14px;font-weight:570;text-decoration-line:underline;text-decoration-color:#abcfc5;text-underline-offset:4px;border:none;background:none;padding:4px 0;margin:0 13px 0 0;text-align:left}
.proof{font-size:13px}
.proof img{display:block;width:100%;height:auto;margin:8px 0;border:1px solid var(--line);border-radius:9px}
.route{flex-wrap:wrap;gap:5px;padding:0;margin:10px 0}
.route li{list-style:none;background:var(--soft);padding:5px 10px;border-radius:6px;color:var(--green);font-size:14px}
.route li+li:before{content:"→";margin-right:7px}
.row{padding:13px 0;border-top:1px solid var(--line)}
.row:first-child,h3+.row{border-top:none}
.row p{font-size:14px}
.grid p+.row{margin-top:14px}
.row .badges{margin:6px 0 2px}
.record{border-top:1px solid var(--line);margin-top:20px;padding-top:18px}
.record h3{border:none;margin:0;padding:0}
.record code{display:inline-block;max-width:100%}
.record .badges{margin:7px 0 12px}
.record .guide{color:var(--ink);white-space:pre-line;border-left:3px solid #e0a56c;padding:2px 0 2px 12px;margin:0 0 12px}
.record dd .guide{border:none;padding:0;margin:0}
dd .row:first-child{padding-top:0}
.stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;margin:12px 0;font-size:22px;font-weight:650;line-height:1.3;font-variant-numeric:tabular-nums}
.stats small{display:block;font-size:12px;font-weight:430;color:var(--muted)}
.history,.steps{padding:0 0 0 20px;margin:8px 0}
.history li,.steps li{padding:0 0 10px 2px}
.history small,.steps small{display:block;font-size:12px;color:var(--muted)}
.history p,.steps p{font-size:14px;margin:1px 0}
[data-id]:focus{outline:2px solid #dc863e;outline-offset:6px;border-radius:4px}
article:focus{outline:none}
.gallery,.nodes{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(220px,100%),1fr));gap:12px}
.gallery>div{border:1px solid var(--line);padding:11px;border-radius:8px}
.graph{background-color:#f4f9f6;background-image:radial-gradient(#afd1c4 0.7px,transparent .9px);background-size:16px 16px;border:1px solid var(--line);border-radius:12px;padding:17px;margin:16px 0;text-align:center}
.nodes button{font-size:14px;font-weight:650}
.axis{padding:10px 0;color:var(--muted)}
.axis:before,.axis:after{content:"";display:block;width:1px;height:12px;background:#8bb8a7;margin:auto}
.focus{display:inline-block;color:white;background:var(--green);border-radius:10px;padding:14px 22px}
.plan{position:relative;width:min(260px,100%);aspect-ratio:16/10;margin:12px 0;border:1px solid var(--line);border-radius:8px;overflow:hidden;background:var(--cream)}
.plan i{position:absolute;min-width:4px;min-height:4px;border-radius:3px;background:#7d9a92;outline:1px solid #132f2e40}
.swatches{display:grid;grid-template-columns:repeat(auto-fill,minmax(112px,1fr));gap:10px}
.swatches i{display:block;height:30px;border-radius:6px;border:1px solid #132f2e26}
.swatches code,.swatches small{display:block}
.swatches small,.row>small{font-size:12px;color:var(--muted)}
@media(max-width:960px){.metrics{grid-template-columns:repeat(3,1fr)}.metrics div:nth-child(4){border:none}header>div,main{width:calc(100% - 48px)}}
@media(max-width:759px){
header>div,main{width:calc(100% - 30px)}
.brand{font-size:14px;gap:7px}.brand span{display:none}
main{padding-top:16px}.meta{font-size:13px}.meta code{margin-left:0}
.metrics{padding:16px 0}.metrics div{padding:0 10px}.metrics b{font-size:23px}.metrics small{font-size:11px}
.grid{display:block}aside,article{overscroll-behavior:auto}
aside{max-height:260px;border-right:none;border-bottom:1px solid var(--line)}
article{max-height:none;padding:16px}
header>div{flex-wrap:wrap;gap:0 12px;padding-top:10px}#tabs{order:3;flex-basis:100%;margin:0}
nav{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:0 6px}.records{grid-template-columns:repeat(4,minmax(0,1fr))}nav button{font-size:14px;padding:9px 0}#tabs nav{flex:1}.bar{gap:6px;flex-wrap:wrap}.bar input{flex:1;min-width:115px}
.bar input,.bar select{font-size:16px;padding:8px}
dl{grid-template-columns:68px minmax(0,1fr)}
}
${mapStyle}${overviewStyle}${atlasStyle}
@media print{header button,.bar,nav,aside{display:none}.grid{display:block}.metrics{print-color-adjust:exact}article{max-height:none}}
`;
