
export function getReelSheetRect(rect, viewportWidth, viewportHeight, visibleBottom=viewportHeight, visibleTop=0){
 const vw=Math.max(0,Number(viewportWidth)||0),vh=Math.max(0,Number(viewportHeight)||0),edge=Math.max(0,Math.min(vh,Number(visibleBottom)||vh));
 if(!rect||!Number.isFinite(rect.width)||rect.width<=0||!vw||!vh)return null;
 const left=Math.max(0,Math.min(vw,Number(rect.left)||0)),right=Math.max(left,Math.min(vw,(Number(rect.left)||0)+rect.width));
 if(right-left<=0)return null;
 const bottomEdge=Math.max(0,Math.min(edge,Number(rect.bottom)||vh)),topEdge=Math.max(0,Number(visibleTop)||0,Number(rect.top)||0);
 return {left,width:right-left,bottom:vh-bottomEdge,available:Math.max(0,bottomEdge-topEdge)};
}
