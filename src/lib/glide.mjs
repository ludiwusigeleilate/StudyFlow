// Animate the highlight only. Text and click targets stay in their layout positions.
function selected(group){
  return group.querySelector(':scope > button:is(.active,.selected)');
}
const previous=new WeakMap();
export const glide={
  beforeUpdate(group){
    previous.set(group,selected(group));
  },
  updated(group){
    const from=previous.get(group),to=selected(group);
    if(!from||!to||from===to||!from.isConnected||!to.offsetWidth||
      !to.animate||matchMedia('(prefers-reduced-motion: reduce)').matches)return;
    const dx=from.offsetLeft-to.offsetLeft,dy=from.offsetTop-to.offsetTop;
    const scale=from.offsetWidth/to.offsetWidth;
    to.animate([
      {transform:`translate(${dx}px,${dy}px) scaleX(${scale})`},
      {transform:`translate(${-Math.sign(dx)*2}px,${-Math.sign(dy)}px) scaleX(1.025)`,offset:.72},
      {transform:'none'}
    ],{pseudoElement:'::before',duration:285,easing:'cubic-bezier(.22,.8,.32,1)'});
  }
};
