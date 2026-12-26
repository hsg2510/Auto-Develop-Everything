/** Styles of the tree of screens and functions. */
export const atlasStyle = `
.guide{font-size:14px;margin:0 0 16px}
.tree{--line-tree:#9dc4b6;list-style:none;margin:0;padding:0}
.tree>li+li{margin-top:12px}.tree .tree>li+li{margin-top:0}
.tree .tree{margin-left:18px}
.tree .tree>li{position:relative;padding:12px 0 6px 28px}
.tree .tree>li:before{content:"";position:absolute;left:0;top:0;bottom:0;border-left:2px solid var(--line-tree)}
.tree .tree>li:last-child:before{bottom:auto;height:62px}
.tree .tree>li:after{content:"";position:absolute;left:0;top:62px;width:20px;border-top:2px solid var(--line-tree)}
.tree .tree>li.more:before{height:28px}.tree .tree>li.more:after{top:28px}
.tree .tree>li.more>details>.tree{margin-left:0}
.node{display:flex;align-items:flex-start;gap:12px;padding:12px;border:1px solid var(--line);border-radius:14px;background:white;scroll-margin-top:12px}
.tree>li>.node:focus{outline:3px solid #dc863e;outline-offset:2px}
.node>.pressed{flex:none;width:168px}
.node>.arrow{flex:none;margin-top:38px;color:var(--green);font-size:20px;line-height:1}
.node>.screen{flex:none;width:248px}
.node>.leaves{flex:1;min-width:0;align-self:stretch;border-left:2px solid var(--line-tree);margin-left:6px;padding-left:16px}
.leaves h4{margin:0 0 2px;font-size:13px;color:var(--muted);font-weight:650}.leaves h4 small{font-weight:500}
.leaves .leaf-grid+h4{margin-top:14px}.leaves .pages{margin:2px 0 0}
.leaf-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(330px,100%),1fr));gap:0 20px;align-items:start}
.leaf-grid .job{max-width:560px}.leaf-grid details{grid-column:1/-1}
.leaves .reading{font-size:14px;margin:0;line-height:1.7}
.under>summary{margin:8px 0 0 10px;font-size:14px}
@media(max-width:1080px){.node{flex-wrap:wrap}.node>.leaves{flex-basis:100%;border-left:none;border-top:2px solid var(--line-tree);margin:4px 0 0;padding:10px 0 0}}
@media(max-width:759px){
#tabs nav{grid-template-columns:repeat(4,minmax(0,1fr))}
.tree .tree{margin-left:4px}.tree .tree>li{padding-left:12px}.tree .tree>li:after{width:8px}
.tree .tree .tree .tree{margin-left:0}.tree .tree .tree .tree>li{padding-left:6px}.tree .tree .tree .tree>li:after{width:6px}
.node{padding:9px;gap:7px}.node>.pressed{width:auto;flex:1 1 0;min-width:0}.node>.screen{width:auto;flex:1.4 1 0;min-width:0}.node>.arrow{margin-top:26px;font-size:15px}
}
@media print{.node{break-inside:avoid}}
`;
