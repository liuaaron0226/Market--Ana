(() => {
  'use strict';
  const reduced=()=>window.researchChart.reduce||matchMedia('(prefers-reduced-motion: reduce)').matches;
  window.fundPages=function(root,pages,initial,onChange){
    const rail=document.createElement('div');rail.className='fundTrack';
    for(const page of pages){page.classList.add('fundPage');rail.append(page);}
    root.append(rail);root.tabIndex=0;root.setAttribute('aria-keyshortcuts','ArrowLeft ArrowRight');
    const clamp=n=>Math.max(0,Math.min(pages.length-1,n));
    let current=clamp(initial),drag=null,ignore=false;
    function mark(index){
      root.dataset.page=index;
      pages.forEach((page,i)=>{page.inert=i!==index;});
      onChange(index);
    }
    function go(index,animate=true){
      current=clamp(index);
      rail.style.transition=animate&&!reduced()?'transform 325ms cubic-bezier(.2,.84,.23,1)':'none';
      rail.style.transform=`translate3d(${-100*current}%,0,0)`;
      mark(current);
    }
    root.onkeydown=e=>{
      if(e.key!=='ArrowLeft'&&e.key!=='ArrowRight')return;
      e.preventDefault();root.focus({preventScroll:true});go(current+(e.key==='ArrowLeft'?-1:1));
    };
    root.ondragstart=e=>e.preventDefault();
    root.onpointerdown=e=>{
      if(pages.length<2||!e.isPrimary||e.button!==0)return;
      ignore=false;
      const box=root.getBoundingClientRect();
      drag={id:e.pointerId,x:e.clientX,y:e.clientY,width:box.width,last:e.clientX,time:e.timeStamp,v:0,at:current};
    };
    root.onpointerleave=e=>{if(drag?.id===e.pointerId&&!drag.active)drag=null;};
    root.onpointermove=e=>{
      const d=drag;if(!d||e.pointerId!==d.id)return;
      const dx=e.clientX-d.x,dy=e.clientY-d.y;
      if(!d.active){
        if(Math.max(Math.abs(dx),Math.abs(dy))<7)return;
        if(Math.abs(dy)>=Math.abs(dx)){drag=null;return;}
        d.active=true;ignore=true;root.setPointerCapture(d.id);
        d.base=rail.getBoundingClientRect().left-root.getBoundingClientRect().left;
        rail.style.transition='none';
      }
      const dt=e.timeStamp-d.time;
      if(dt>0)d.v=.25*d.v+.75*(e.clientX-d.last)/dt;
      d.time=e.timeStamp;d.last=e.clientX;
      let left=d.base+dx;
      const limit=-(pages.length-1)*d.width;
      if(left>0)left=42*Math.tanh(left/115);
      if(left<limit)left=limit-42*Math.tanh((limit-left)/115);
      d.pos=-left/d.width;
      if(!reduced())rail.style.transform=`translate3d(${left}px,0,0)`;
      const aim=clamp(Math.round(d.pos));
      if(aim!==d.at){d.at=aim;mark(aim);if(reduced())rail.style.transform=`translateX(${-100*aim}%)`;}
    };
    root.onlostpointercapture=root.onpointercancel=root.onpointerup=e=>{
      const d=drag;if(!d||e.pointerId!==d.id)return;
      drag=null;if(!d.active)return;
      const v=e.timeStamp-d.time>85?0:d.v,dx=e.clientX-d.x;
      let next=Math.round(d.pos);
      if(Math.abs(v)>.46&&Math.abs(dx)>18&&Math.sign(dx)===Math.sign(v))next=current-Math.sign(v);
      go(e.type==='pointerup'?next:current);
    };
    root.addEventListener('click',e=>{
      if(ignore&&e.detail){e.preventDefault();e.stopImmediatePropagation();ignore=false;}
    },true);
    go(current,false);return go;
  };
})();
