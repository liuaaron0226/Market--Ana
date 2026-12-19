(() => {
  'use strict';
  document.documentElement.dataset.layout='soft';
  const paletteKey='market-v2-palette';
  const palettes={
    sage:{label:'鼠尾草',base:'#e1e8e2',surface:'#e5ece6',well:'#dce4de',ink:'#18241f',dim:'#475a51',accent:'#a43a15',light:'#ffaf7e',tip:'#ff794e',shade:'65 88 75'},
    coast:{label:'海霧藍',base:'#dfe8f1',surface:'#e7eff7',well:'#d6e2ee',ink:'#182639',dim:'#40576e',accent:'#19578c',light:'#9cd7ff',tip:'#60aaf6',shade:'47 75 109'},
    linen:{label:'燕麥金',base:'#eee6d9',surface:'#f5ede1',well:'#e7dece',ink:'#31251b',dim:'#65523f',accent:'#814813',light:'#ffd48d',tip:'#ecab4c',shade:'105 79 48'},
    iris:{label:'鳶尾紫',base:'#e7e4ef',surface:'#efecf6',well:'#dfdceb',ink:'#272139',dim:'#594f70',accent:'#644199',light:'#dac0ff',tip:'#b097f5',shade:'83 65 115'}
  };
  const picker=document.getElementById('palettes');
  function applyPalette(id){
    const root=document.documentElement;
    if(!Object.hasOwn(palettes,id))id='sage';
    root.dataset.palette=id;
    for(const [key,value] of Object.entries(palettes[id]))if(key!=='label')root.style.setProperty('--tone-'+key,value);
    picker?.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b.value===id)));
  }
  function savedPalette(){
    try{return localStorage.getItem(paletteKey)||'sage';}catch{return 'sage';}
  }
  if(picker)for(const [id,tone] of Object.entries(palettes)){
    const button=document.createElement('button');
    button.type='button';button.value=id;button.textContent=tone.label;
    button.style.setProperty('--sample',tone.tip);button.style.setProperty('--sample-base',tone.base);
    button.onclick=()=>{
      if(!quiet.matches&&!chart.reduce&&button.getAttribute('aria-pressed')!=='true'){
        const panel=picker.closest('.sheet'),box=panel.getBoundingClientRect(),key=button.getBoundingClientRect();
        const origin=`${key.left+key.width/2-box.left}px ${key.top+key.height/2-box.top}px`;
        const wash=document.createElement('span');wash.className='paletteWash';wash.style.background=tone.surface;
        panel.append(wash);
        const wave=wash.animate([{clipPath:`circle(0px at ${origin})`,opacity:.75},
          {clipPath:`circle(${Math.hypot(box.width,box.height)}px at ${origin})`,opacity:0}],
          {duration:380,easing:'cubic-bezier(.18,.78,.28,1)'});
        wave.onfinish=wave.oncancel=()=>wash.remove();
      }
      applyPalette(id);
      const status=document.getElementById('paletteStatus');
      try{localStorage.setItem(paletteKey,id);status.textContent='';}
      catch{status.textContent='瀏覽器無法保存，配色僅套用於本頁。';}
    };
    picker.append(button);
  }
  applyPalette(savedPalette());
  window.addEventListener('pageshow',e=>{
    if(!e.persisted)return;
    const id=savedPalette();
    if(!Object.hasOwn(palettes,id)||id===document.documentElement.dataset.palette)return;
    if(picker)applyPalette(id);else location.reload();
  });
  const chartKey='market-v2-chart';
  const averages=[5,10,20,60,120,240];
  const studies={volume:'成交量',foreign:'外資',trust:'投信',macd:'MACD',kd:'KD',rsi:'RSI'};
  function chartPreferences(){
    let data;
    try{data=JSON.parse(localStorage.getItem(chartKey));}catch{}
    function selected(values,allowed,defaults,max=allowed.length){
      if(!Array.isArray(values)||values.length>max||values.some(v=>!allowed.includes(v)))return defaults;
      return [...new Set(values)];
    }
    return {ma:selected(data?.ma,averages,[5,20,60]),panes:selected(data?.panes,Object.keys(studies),['volume'],3),reduce:data?.reduce===true};
  }
  const dayInk={up:'#b23d36',down:'#116657',flat:'#8397ac',muted:'#47647c',badge:'#244967',badgeText:'#fff',grid:'#728da9',
    ma:{5:'#2c6098',10:'#805398',20:'#96642b',60:'#707c91',120:'#167570',240:'#96536b'}};
  const nightInk={paper:'#15151b',up:'#ff8680',down:'#58d6af',flat:'#8591a5',muted:'#b6c5d6',badge:'#b9d6ef',badgeText:'#152638',grid:'#70869a',
    ma:{5:'#8bbef0',10:'#c2a4eb',20:'#e3b275',60:'#a0afc2',120:'#76caca',240:'#efa1b4'}};
  window.researchInk={
    get colors(){return document.documentElement.dataset.theme==='dark'?nightInk:dayInk;},
    volumeWidth:step=>Math.min(3.25,Math.max(1,step*.42)),
    candle(step,open,close,locked,height){
      const width=Math.max(1,Math.min(14,step*.54));
      const hollow=!locked&&close>open&&height>3&&width>=2.5;
      return {width,hollow,stroke:hollow?Math.min(1.36,width*.3):0};
    }
  };
  const chart=chartPreferences();
  const sound=document.getElementById('sound'),soundKey='market-v2-sound';
  let audio,soundOn=false,lastTap=-Infinity;
  try{soundOn=localStorage.getItem(soundKey)==='on';}catch{}
  async function tick(accent){
    if(!soundOn||document.hidden||performance.now()-lastTap<80)return;
    lastTap=performance.now();
    try{
      audio ||= new AudioContext();
      if(audio.state!=='running')await audio.resume();
      if(!soundOn||document.hidden)return;
      const at=audio.currentTime,tone=audio.createOscillator(),gain=audio.createGain();
      tone.frequency.setValueAtTime(accent?740:490,at);
      tone.frequency.exponentialRampToValueAtTime(accent?490:315,at+.052);
      gain.gain.setValueAtTime(.0001,at);
      gain.gain.exponentialRampToValueAtTime(.036,at+.004);
      gain.gain.exponentialRampToValueAtTime(.0001,at+.06);
      tone.connect(gain).connect(audio.destination);tone.start(at);tone.stop(at+.065);
    }catch{if(sound)document.getElementById('soundStatus').textContent='此裝置暫時無法播放音效。';}
  }
  if(typeof window.AudioContext!=='function'){
    soundOn=false;
    if(sound){sound.disabled=true;document.getElementById('soundStatus').textContent='此瀏覽器不支援操作音效。';}
  }else if(sound){
    sound.checked=soundOn;
    sound.onchange=()=>{
      soundOn=sound.checked;const note=document.getElementById('soundStatus');note.textContent='';
      try{localStorage.setItem(soundKey,soundOn?'on':'off');}catch{note.textContent='音效設定僅套用於本頁。';}
      if(soundOn)tick(true);else audio?.suspend().catch(()=>{});
    };
  }
  document.addEventListener('click',e=>{
    if(e.isTrusted&&e.composedPath()[0]?.closest?.('button:enabled,summary'))tick(false);
  },true);
  window.addEventListener('pagehide',()=>{audio?.close().catch(()=>{});audio=null;});
  const motion=document.getElementById('motion');
  const applyMotion=()=>document.documentElement.dataset.motion=chart.reduce?'reduce':'system';
  applyMotion();
  window.researchChart=chart;
  if(motion){
    const ma=document.getElementById('movingAverages'),panes=document.getElementById('indicators');
    function options(box,entries,values){
      for(const [value,text] of entries){
        const label=document.createElement('label'),input=document.createElement('input');
        input.type='checkbox';input.value=value;input.checked=values.includes(value);
        label.append(input,text);box.append(label);
      }
    }
    options(ma,averages.map(n=>[n,'MA'+n]),chart.ma);
    options(panes,Object.entries(studies),chart.panes);
    function limit(){for(const input of panes.querySelectorAll('input'))input.disabled=!input.checked&&chart.panes.length>=3;}
    motion.checked=chart.reduce;limit();
    const values=box=>[...box.querySelectorAll(':checked')].map(input=>input.value);
    function save(){
      chart.ma=values(ma).map(Number);chart.panes=values(panes);chart.reduce=motion.checked;
      limit();applyMotion();
      const message=document.getElementById('chartStatus');
      try{localStorage.setItem(chartKey,JSON.stringify(chart));message.textContent='已保存於此瀏覽器';}
      catch{message.textContent='瀏覽器無法保存偏好';}
    }
    for(const field of [motion,ma,panes])field.onchange=save;
  }
  const taipeiDay=()=>new Date(Date.now()+8*3600000).toISOString().slice(0,10);
  // As in price_structure.py, assign each bar to its closing-price bin, not a tick-by-tick estimate.
  function density(rows,field='volume') {
    if(rows.length<10 || !rows.every(r=>Number.isFinite(r.close)&&r.close>0&&Number.isFinite(r[field])&&r[field]>=0))return null;
    const prices=rows.map(r=>r.close),lo=Math.min(...prices),step=(Math.max(...prices)-lo)/20;
    if(!step)return null;
    const weight=Array(20).fill(0);
    for(const r of rows)weight[Math.min(19,Math.floor((r.close-lo)/step))]+=r[field];
    const peak=Math.max(...weight),j=weight.indexOf(peak);
    return peak>0?{low:lo+step*j,high:lo+step*(j+1)}:null;
  }
  function aggregate(rows,cycle) {
    const groups=[];
    for(const row of rows){
      let key=row.t;
      if(cycle==='月')key=row.t.slice(0,7);
      if(cycle==='週'){
        const d=new Date(row.t+'T00:00:00Z');
        d.setUTCDate(d.getUTCDate()-(d.getUTCDay()+6)%7);key=d.toISOString().slice(0,10);
      }
      const prev=groups.at(-1);
      if(!prev||prev.key!==key){groups.push({...row,key});continue;}
      prev.high=Math.max(prev.high,row.high);prev.low=Math.min(prev.low,row.low);
      prev.close=row.close;prev.label=prev.t=row.t;
      for(const field of ['volume','foreign','trust']){
        prev[field]=Number.isFinite(prev[field])&&Number.isFinite(row[field])?prev[field]+row[field]:null;
      }
    }
    return groups;
  }
  const isCurrent=day=>{
    const today=taipeiDay();
    return typeof day==='string' && /^\d{4}-\d{2}-\d{2}$/.test(day) && day.slice(0,7)===today.slice(0,7) && day<=today && Number(day.slice(8))>0;
  };
  const openedMonth=taipeiDay().slice(0,7);
  function checkRollover(){
    if(!document.hidden && openedMonth!==taipeiDay().slice(0,7))location.reload();
  }
  document.addEventListener('visibilitychange',checkRollover);
  window.addEventListener('pageshow',checkRollover);
  window.researchPeriod={taipeiDay,isCurrent,density,aggregate};
  const rails='.switch,.chipBars,.reportBars,.mTabs,.strategyNav,#tabs,#units,#seg,.barChoices,.historyPeriods,.revenueBars,.chartToolbar .cycle,nav[data-desk-nav]';
  const quiet=matchMedia('(prefers-reduced-motion: reduce)');
  let sweep,blockClick=false;
  function pick(e) {
    const s=sweep;
    if (!s || e.pointerId!==s.id) return;
    if(s.rail?.id==='tabs') {
      const dx=(e.clientX-s.first)/s.width;
      s.rail.style.setProperty('--finger',Math.max(0,Math.min(s.bounds.length-1,dx)));
    }
    const index=s.bounds.findIndex(edge=>e.clientX<edge);
    const i=index===-1?s.bounds.length-1:index;
    if (s.index===i) return;
    s.index=i;
    if (!s.rail?.isConnected) s.rail=[...document.querySelectorAll(rails)].find(el=>el.firstElementChild?.hasAttribute(s.key) && el.getClientRects().length);
    const item=s.rail?.querySelectorAll(':scope > button,:scope > a')[i];
    if (!item || item.disabled) return;
    s.rail.classList.add('tracking');
    for (const b of s.rail.children) b.classList.toggle('aimed',b===item);
    if (s.rail.id==='seg' && item.id==='mode')return;
    if (s.rail.hasAttribute('data-desk-nav')) s.rail.onpreview?.(item);
    else if (item.getAttribute('aria-pressed')!=='true') item.click();
  }
  document.addEventListener('pointerdown',e=>{
    blockClick=false;
    const rail=e.composedPath()[0].closest?.(rails);
    if (rail?.id==='seg' && e.composedPath()[0].closest('#mode'))return;
    if (!rail || rail.closest('.deskOptions') || !e.isPrimary || e.button!==0 || !rail.children.length) return;
    const buttons=[...rail.children].filter(b=>!b.matches('.thumb'));
    if (!buttons.every(b=>b.matches('button,a'))) return;
    const bounds=buttons.map(b=>b.getBoundingClientRect().right);
    if (bounds.some((v,i)=>i && v<=bounds[i-1])) return;
    const key=buttons[0].getAttributeNames().find(name=>name.startsWith('data-'));
    const width=bounds[1]-bounds[0];
    sweep={rail,bounds,id:e.pointerId,key,index:-1,width,first:bounds[0]-width/2};
    const target=rail.closest('dialog')||document.documentElement;
    if(target.setPointerCapture && target.hasPointerCapture(e.pointerId)===false) target.setPointerCapture(e.pointerId);
    pick(e);
  },true);
  document.addEventListener('pointermove',pick,true);
  function finish(e) {
    if (!sweep || e.pointerId!==sweep.id) return;
    const s=sweep;sweep=null;blockClick=true;
    if(e.isTrusted&&e.type==='pointerup')tick(true);
    if (!s.rail) return;
    s.rail.classList.remove('tracking');
    for (const b of s.rail.children) b.classList.remove('aimed');
    if (s.rail.hasAttribute('data-desk-nav')) s.rail.oncommit?.(e.type==='pointerup'?s.rail.children[s.index]:null);
  }
  document.addEventListener('pointerup',finish,true);
  document.addEventListener('pointercancel',finish,true);
  document.addEventListener('click',e=>{
    // A rail can reflow on pointerdown. The release click may land on the row beneath it.
    if (blockClick && e.detail>0 && e.isTrusted) {
      blockClick=false;e.preventDefault();e.stopImmediatePropagation();
    }
  },true);
  document.addEventListener('dragstart',e=>{if(e.target.closest(rails))e.preventDefault();});
  window.researchSwipe=function(root,turn) {
    let start,dragging=false,shown=0;
    root.tabIndex=0;root.setAttribute('aria-keyshortcuts','ArrowLeft ArrowRight');
    root.onkeydown=e=>{
      if (!['ArrowLeft','ArrowRight'].includes(e.key)) return;
      e.preventDefault();root.focus({preventScroll:true});turn(e.key==='ArrowLeft'?-1:1);
    };
    root.ondragstart=e=>e.preventDefault();
    root.onpointerdown=e=>{
      dragging=false;shown=0;start=e.isPrimary&&e.button===0?{id:e.pointerId,x:e.clientX,y:e.clientY}:null;
    };
    root.onpointermove=e=>{
      if (!start || start.id!==e.pointerId) return;
      const dx=e.clientX-start.x,dy=e.clientY-start.y;
      if (!dragging && Math.abs(dy)>9 && Math.abs(dy)>Math.abs(dx)) {start=null;return;}
      if (dragging || Math.abs(dx)>9) {
        dragging=true;root.setPointerCapture(e.pointerId);root.classList.add('dragging');
        if (shown && (Math.abs(dx)<24 || Math.sign(dx)===shown)) {turn(-shown);shown=0;}
        if (!shown && Math.abs(dx)>65 && turn(-Math.sign(dx))!==false) shown=-Math.sign(dx);
        if (!quiet.matches&&!chart.reduce) root.style.transform=shown?'':`translate3d(${Math.tanh(dx/95)*44}px,0,0)`;
      }
    };
    root.onpointerup=root.onpointercancel=e=>{
      if (!start || start.id!==e.pointerId) return;
      const dx=e.clientX-start.x,dy=e.clientY-start.y;
      start=null;root.classList.remove('dragging');root.style.transform='';
      if(e.type==='pointercancel' && shown)turn(-shown);
      if (!shown && e.type==='pointerup' && Math.abs(dx)>Math.max(32,Math.abs(dy)*1.4)) {
        dragging=true;turn(-Math.sign(dx));
      }
    };
    root.onclick=e=>{if(dragging && e.detail)e.preventDefault();};
  };
  let openChoice;
  function closeChoice(){
    if(openChoice?.isConnected)openChoice.hidePopover();
    openChoice=null;
  }
  // WebKit 在選單還沒接到焦點時，Escape 也會關閉外層對話框。
  document.addEventListener('keydown',e=>{
    if(e.key!=='Escape'||!document.documentElement.showPopover)return;
    const menu=document.querySelector('.deskOptions:popover-open');
    if(!menu)return;
    e.preventDefault();e.stopPropagation();menu.hidePopover();
    document.querySelectorAll('.deskChoice').forEach(button=>{
      if(button.popoverTargetElement===menu)button.focus({preventScroll:true});
    });
  },true);
  window.addEventListener('resize',closeChoice);
  window.addEventListener('hashchange',closeChoice);
  window.addEventListener('pagehide',closeChoice);
  window.deskChoice=function(rail,key,label,{host,multiple=false}={}){
    if(!rail.showPopover)return null;
    const trigger=document.createElement('button'),menu=document.createElement('div');
    trigger.type='button';trigger.dataset.choice=key;trigger.className='deskChoice';
    menu.className='deskOptions';menu.popover='auto';menu.setAttribute('role','group');menu.setAttribute('aria-label',label);
    rail.before(menu);menu.append(rail);rail.classList.remove('switch');
    if(host)host.append(trigger);else menu.before(trigger);
    trigger.popoverTargetElement=menu;
    const buttons=()=>[...rail.children].filter(b=>b.matches('button:not([hidden])'));
    const current=()=>buttons().find(b=>b.getAttribute('aria-pressed')==='true');
    function sync(){
      const selected=current();
      const value=multiple?label:selected?.getAttribute('aria-label')||selected?.textContent||label;
      if(trigger.textContent!==value){
        trigger.textContent=value;trigger.setAttribute('aria-label',multiple?label:`${label}：${value}`);
      }
    }
    sync();
    new MutationObserver(sync).observe(rail,{subtree:true,attributes:true,attributeFilter:['aria-pressed']});
    trigger.hidden=rail.hidden;
    new MutationObserver(()=>{trigger.hidden=rail.hidden;}).observe(rail,{attributeFilter:['hidden']});
    menu.addEventListener('toggle',event=>{
      const open=event.newState==='open';trigger.setAttribute('aria-expanded',String(open));
      if(!open){if(openChoice===menu)openChoice=null;return;}
      openChoice=menu;
      const rect=trigger.getBoundingClientRect(),w=menu.offsetWidth,h=menu.offsetHeight;
      menu.style.left=Math.max(10,Math.min(innerWidth-w-10,rect.left+(rect.width-w)/2))+'px';
      const y=rect.bottom+h+18<=innerHeight?rect.bottom+7:rect.top-h-7;
      menu.style.top=Math.max(10,Math.min(innerHeight-h-10,y))+'px';
      (current()||buttons()[0])?.focus({preventScroll:true});
    });
    menu.addEventListener('click',e=>{
      if(!e.target.closest('button:enabled'))return;
      menu.hidePopover();sync();trigger.focus({preventScroll:true});
    });
    menu.onkeydown=e=>{
      if(!['ArrowDown','ArrowUp','Home','End'].includes(e.key))return;
      const list=buttons().filter(b=>!b.disabled),at=list.indexOf(e.target);
      const index=e.key==='Home'?0:e.key==='End'?list.length-1:at+(e.key==='ArrowDown'?1:-1);
      e.preventDefault();list[(index+list.length)%list.length]?.focus();
    };
    if(!multiple)window.researchSwipe(trigger,step=>{
      const choices=buttons().filter(b=>!b.disabled&&b.hasAttribute('aria-pressed'));
      const next=choices[choices.indexOf(current())+step];
      if(!next)return false;
      next.click();sync();return true;
    });
    return trigger;
  };
  const key = 'market-start-version';
  function remember(mode) {
    const preferred = mode === 'v2' || mode === 'last';
    const secure = location.protocol === 'https:' ? '; Secure' : '';
    document.cookie = `market-entry=${preferred ? 'v2' : ''}; Max-Age=${preferred ? 31536000 : 0}; Path=/; SameSite=Lax${secure}`;
    if (document.cookie.split(';').some(s => s.trim() === 'market-entry=v2') !== preferred) throw new Error('版本偏好未保存');
  }
  window.researchVersion = {
    enter() {
      localStorage.setItem('market-last-version', 'v2');
      const mode = localStorage.getItem(key);
      remember(mode);
      return ['last','v1','v2'].includes(mode) ? mode : 'v1';
    },
    select(mode) {
      localStorage.setItem(key, mode);
      remember(mode);
    },
  };
})();
