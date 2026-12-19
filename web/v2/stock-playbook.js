(() => {
  'use strict';

  const fmt = (n, d = 2) =>
    Number.isFinite(n)
      ? n.toLocaleString('en-US', { minimumFractionDigits: d, maximumFractionDigits: d })
      : '—';
  const fmtPrice = n => (Number.isFinite(n) ? fmt(n, Number.isInteger(n) ? 0 : 2) : '—');
  const fmtPct = n => (Number.isFinite(n) ? `${n > 0 ? '+' : ''}${fmt(n, 1)}%` : '—');

  function el(tag, text, cls) {
    const node = document.createElement(tag);
    if (text != null) node.textContent = text;
    if (cls) node.className = cls;
    return node;
  }

  function isTaipeiTradingHours(now = new Date()) {
    const tpe = new Date(now.getTime() + 8 * 3600000);
    const day = tpe.getUTCDay();
    if (day === 0 || day === 6) return false;
    const mins = tpe.getUTCHours() * 60 + tpe.getUTCMinutes();
    return mins >= 9 * 60 && mins <= 13 * 60 + 35;
  }

  let holdingsPromise = null;
  function loadHoldingsMap() {
    if (!holdingsPromise) {
      holdingsPromise = fetch('/api/holdings', {
        credentials: 'same-origin',
        cache: 'no-store',
        redirect: 'error',
        headers: { Accept: 'application/json' },
      })
        .then(r => (r.ok ? r.json() : { items: [] }))
        .then(data => {
          const map = new Map();
          for (const item of data?.items || []) {
            if (item?.code) map.set(String(item.code), item);
          }
          return map;
        })
        .catch(() => new Map());
    }
    return holdingsPromise;
  }

  async function fetchLiveQuote(code) {
    try {
      const r = await fetch(`/api/stocks/${encodeURIComponent(code)}/live`, {
        credentials: 'same-origin',
        cache: 'no-store',
        redirect: 'error',
        headers: { Accept: 'application/json' },
      });
      if (!r.ok) return null;
      const data = await r.json();
      const date = data?.quote?.data_date ?? data?.data_date;
      if (data?.ok === false || data?.stale || data?.market_open === false ||
          (data?.code && String(data.code) !== code) || (date && date !== window.researchPeriod.taipeiDay())) return null;
      const px = data?.quote?.price ?? data?.price ?? data?.close ?? data?.lastPrice ?? data?.quote?.close;
      if (!Number.isFinite(px) || px <= 0) return null;
      return {
        price: Number(px),
        chgPct: Number.isFinite(data?.changePercent) ? Number(data.changePercent) : null,
        volRatio: Number.isFinite(data?.estimatedVolumeRatio) ? Number(data.estimatedVolumeRatio) : null,
      };
    } catch {
      return null;
    }
  }

  function evaluateIntradayStatus(plan, livePrice, volRatio) {
    if (!plan?.levels || !Number.isFinite(livePrice)) return null;
    const lv = plan.levels;
    const volText = Number.isFinite(volRatio) ? `（預估量比 ${fmt(volRatio, 1)}x）` : '';
    if (lv.emergency_stop && livePrice <= lv.emergency_stop) {
      return {
        tone: 'danger',
        text: `盤中斷路警戒：現價 ${fmtPrice(livePrice)} 已跌破極端防線 ${fmtPrice(lv.emergency_stop)}，應立即執行風險控管。`,
      };
    }
    if (livePrice <= lv.stop_loss) {
      return {
        tone: 'danger',
        text: `停損警戒：現價 ${fmtPrice(livePrice)} 已觸及主停損價 ${fmtPrice(lv.stop_loss)}（${plan.regime?.stop_mode_label || '依紀律執行'}）。`,
      };
    }
    if (lv.target1 && livePrice >= lv.target1) {
      return {
        tone: 'warn',
        text: `達標提示：現價 ${fmtPrice(livePrice)} 已達第一目標區 ${fmtPrice(lv.target1)}${volText}，持股可依計畫分批獲利或上移停利至 ${fmtPrice(lv.trailing_stop)}。`,
      };
    }
    if (lv.breakout_trigger && livePrice >= lv.breakout_trigger) {
      return {
        tone: 'buy',
        text: `突破觸發：現價 ${fmtPrice(livePrice)} 站上突破價 ${fmtPrice(lv.breakout_trigger)}${volText}，留意 09:30 後站穩確認。`,
      };
    }
    if (livePrice >= lv.entry_low && livePrice <= lv.entry_high) {
      return {
        tone: 'buy',
        text: `進入進場區：現價 ${fmtPrice(livePrice)} 落於計畫承接區 ${fmtPrice(lv.entry_low)}–${fmtPrice(lv.entry_high)}${volText}。`,
      };
    }
    return {
      tone: 'neutral',
      text: `盤中觀察：現價 ${fmtPrice(livePrice)}${volText} 位於支撐 ${fmtPrice(lv.stop_loss)} 與觸發價 ${fmtPrice(lv.breakout_trigger)} 之間，依情境劇本等待表態。`,
    };
  }

  const price = n => Number.isFinite(n) && n > 0;
  const range = lv => [lv.entry_low,lv.entry_high].every(price) && lv.entry_low<=lv.entry_high;
  const entryText = lv => lv.entry_low===lv.entry_high ? fmtPrice(lv.entry_low) : `${fmtPrice(lv.entry_low)}–${fmtPrice(lv.entry_high)}`;
  const blocked = branch => branch.position_pct===0 || ['AVOID_WEAK','AVOID_OVERHEATED'].includes(branch.action_code);

  function button(text,click) {
    const b=el('button',text);b.type='button';b.onclick=click;return b;
  }
  function line(name,value) {
    const row=el('div',null,'pbPair');row.append(el('span',name),el('b',value));return row;
  }
  function scenarioView(items,plan) {
    const root=el('div',null,'pbCases'),rail=el('div',null,'pbChoice switch'),body=el('div',null,'pbScenario');
    root.append(rail,body);body.setAttribute('aria-live','polite');
    let current=0;
    function select(i){
      current=i;
      for(const [index,b] of [...rail.children].entries())b.setAttribute('aria-pressed',String(index===i));
      const item=items[i],title=item.title.match(/^(.+?)（(.+)）$/);
      body.replaceChildren(el('strong',title?title[2]:item.title));
      if(blocked(plan.flat))body.append(el('small','空手不進場 · 以下僅供情境對照'));
      for(const part of item.action.split(/(?<=[；！])/).filter(Boolean)){
        const p=el('p');
        for(const word of part.split(/(\d+(?:[.:/]\d+)?(?:–\d+(?:\.\d+)?)?%?)/g)){
          if(/^\d/.test(word))p.append(el('b',word));else p.append(word);
        }
        body.append(p);
      }
    }
    items.forEach((s,i)=>{
      const b=button(s.title.split('（')[0],()=>select(i));
      b.setAttribute('aria-label',s.title);b.dataset.scenario=s.key;rail.append(b);
    });
    const turn=delta=>select((current+delta+items.length)%items.length);
    rail.onkeydown=e=>{
      if(!['ArrowLeft','ArrowRight'].includes(e.key))return;
      e.preventDefault();e.stopPropagation();turn(e.key==='ArrowLeft'?-1:1);rail.children[current].focus();
    };
    window.researchSwipe?.(body,turn);
    select(0);return root;
  }
  function detailsFor(plan) {
    const lv=plan.levels,reg=plan.regime||{};
    const menu=el('div',null,'pbMenu'),panels=[];
    function section(name,summary,content){
      if(!content.childElementCount)return;
      content.classList.add('pbPanel');content.hidden=true;panels.push(content);
      const b=button('',()=>{
        const open=content.hidden;
        for(const panel of panels)panel.hidden=panel!==content||!open;
        for(const key of menu.children)key.setAttribute('aria-expanded',String(key===b&&open));
        if(open)content.scrollIntoView({block:'nearest'});
      });
      b.append(el('span',name),el('b',summary));b.setAttribute('aria-expanded','false');menu.append(b);
    }
    if(plan.scenarios?.length)section('開盤情境',`${plan.scenarios.length} 種`,scenarioView(plan.scenarios,plan));
    const check=el('div',null,'pbCheck');
    for(const p of plan.pillars||[]){
      const item=el('div',null,'pbPillar');item.append(line(p.label,`${p.score} / ${p.max}`));
      if(Number.isFinite(p.score)&&p.max>0){
        const track=el('div',null,'pbMeter'),fill=el('i');
        fill.style.width=Math.min(100,Math.max(0,p.score*100/p.max))+'%';track.append(fill);item.append(track);
      }
      item.append(el('p',p.fact));check.append(item);
    }
    section('量化檢核',Number.isFinite(plan.score)?`${plan.score} / 100`:'',check);
    const rules=el('div',null,'pbRules'),limits=el('div',null,'pbLimits');
    if(price(lv.stop_loss))limits.append(line('主停損',fmtPrice(lv.stop_loss)));
    if(price(lv.trailing_stop))limits.append(line('移動停利',fmtPrice(lv.trailing_stop)));
    if(price(lv.target1))limits.append(line('目標一',fmtPrice(lv.target1)));
    if(limits.childElementCount)rules.append(limits);
    if(price(lv.stop_loss)&&Number.isFinite(lv.stop_risk_pct))rules.append(line('停損風險',`${fmt(lv.stop_risk_pct,1)}%`));
    if(price(lv.emergency_stop))rules.append(line('盤中極端防線',fmtPrice(lv.emergency_stop)));
    if(price(lv.target2))rules.append(line('第二目標',fmtPrice(lv.target2)));
    if(reg.label)rules.append(line(reg.label,`大盤水位 ${reg.exposure_min_pct??'—'}–${reg.exposure_max_pct??'—'}%`));
    if(Number.isFinite(reg.risk_per_trade_pct))rules.append(line('單筆風險上限',`${reg.risk_per_trade_pct}%`));
    if(price(lv.atr14))rules.append(line('ATR 14',fmtPrice(lv.atr14)+(Number.isFinite(lv.atr_pct)?` · ${fmt(lv.atr_pct,1)}%`:'')));
    if(reg.stop_mode_label)rules.append(el('p',reg.stop_mode_label));
    if(price(lv.reentry_trigger)&&reg.reentry_enabled!==false)rules.append(el('p',`假跌破後，3 日內帶量站回 ${fmtPrice(lv.reentry_trigger)} 可重新接回。`));
    if(lv.target_note)rules.append(el('p',lv.target_note));
    section('風報比',Number.isFinite(lv.rr_ratio)?`${fmt(lv.rr_ratio)} : 1`:'執行規則',rules);
    return panels.length?[menu,...panels]:[];
  }

  function levelsFor(plan,mode,cost) {
    const lv=plan.levels,levels=[];
    function add(key,label,value,info,display=fmtPrice(value)) {
      if(price(value))levels.push({key,label,value,info,display});
    }
    if(mode==='holding'){
      add('cost','成本',cost,'帳戶紀錄的每股平均成本。');
      add('trail','移停',plan.holding.trailing_stop??lv.trailing_stop,plan.holding.headline);
    }else if(!blocked(plan.flat)){
      if(range(lv))add('entry','進場區',(lv.entry_low+lv.entry_high)/2,plan.flat.headline,entryText(lv));
      add('trigger','突破',lv.breakout_trigger,plan.flat.headline);
    }else{
      add('support','支撐',lv.support1,plan.flat.headline);
      add('resist','壓力',lv.resistance1,plan.flat.headline);
      add('close','收盤',plan.close,`${plan.as_of} 收盤價，非即時報價。`);
      return levels;
    }
    add('stop','停損',lv.stop_loss,plan.regime?.stop_mode_label||plan[mode].headline);
    add('target','目標一',lv.target1,lv.target_note||plan[mode].headline);
    return levels;
  }

  function mountPlot(host,plan,rows,code,quoteLevels) {
    const bar=el('div',null,'pbBar'),rail=el('div',null,'pbPeriods switch'),quote=el('output',null,'pbRead');
    const stage=el('div',null,'pbChart'),graph=el('div',null,'pbGraph'),marks=el('div',null,'pbMarks');
    const zone=el('div',null,'pbZone'),volumes=el('div',null,'pbVolumes');
    const minute=el('div',null,'pbMinute ts-panel'),explain=el('div',null,'pbExplain');
    minute.hidden=explain.hidden=zone.hidden=true;
    explain.setAttribute('role','status');
    const amount=el('output',null,'pbAmount');
    graph.append(zone,volumes,amount);stage.append(marks,graph);bar.append(rail);host.append(stage,minute,quote,bar,explain);
    let levels=[],unit='日',plot,viewKey='',request;
    const cycles=new Map();
    const lv=plan.levels;
    function hideExplanation(){
      explain.hidden=true;explain.replaceChildren();
      for(const b of marks.children)b.setAttribute('aria-expanded','false');
    }
    function showLevel(b,level){
      const wasOpen=b.getAttribute('aria-expanded')==='true';hideExplanation();
      if(!wasOpen){
        b.setAttribute('aria-expanded','true');explain.hidden=false;
        explain.append(el('b',`${level.label} ${level.display}`),el('p',level.info));
      }
      plot.overlays=overlays();plot.draw();
    }
    function updateAxis(){
      if(!plot?.geo||!stage.isConnected||stage.hidden)return;
      const {t,ph,lo,hi,start,l,step}=plot.geo;
      const bar=plot.candles[plot.hover>=0?plot.hover:plot.view.end-1];
      if(bar){
        const text=`${bar.t.slice(5).replace('-','/')}　開\u00a0${fmtPrice(bar.open)}　高\u00a0${fmtPrice(bar.high)}　低\u00a0${fmtPrice(bar.low)}　收\u00a0${fmtPrice(bar.close)}`;
        if(quote.textContent!==text)quote.textContent=text;
      }
      const y=v=>t+ph*(hi-v)/(hi-lo);
      const colors=window.researchInk.colors;
      const volume=bar?.volume;
      const value=Number.isFinite(volume)?`${fmt(volume/1000,volume<10000?1:0)}`:'—';
      if(amount.dataset.value!==value){
        amount.dataset.value=value;
        amount.replaceChildren(el('span','量（張）'),el('b',value));
      }
      const key=[unit,start,step,ph,lo,hi,plot.view.end].join(':');
      if(viewKey===key)return;
      viewKey=key;
      for(const level of levels)level.button.firstElementChild.dataset.out=level.value>hi?'↑':level.value<lo?'↓':'';
      const entry=levels.find(v=>v.key==='entry');
      zone.hidden=!entry||lv.entry_high<lo||lv.entry_low>hi;
      if(!zone.hidden){
        zone.style.width=plot.geo.pw+'px';
        zone.style.top=y(Math.min(hi,lv.entry_high))+'px';
        zone.style.height=Math.max(3,y(Math.max(lo,lv.entry_low))-y(Math.min(hi,lv.entry_high)))+'px';
      }
      const visible=plot.candles.slice(start,plot.view.end),max=Math.max(0,...visible.map(r=>r.volume||0));
      volumes.hidden=amount.hidden=!max;
      if(max){
        amount.style.left=(l+plot.geo.pw)+'px';
        volumes.style.left=l+'px';
        volumes.style.setProperty('--rise',colors.up);
        volumes.style.setProperty('--fall',colors.down);
        volumes.style.setProperty('--flat',colors.flat);
        volumes.style.width=plot.geo.pw+'px';
        volumes.style.setProperty('--bar',`${window.researchInk.volumeWidth(step)}px`);
        while(volumes.childElementCount>visible.length)volumes.lastChild.remove();
        visible.forEach((r,i)=>{
          const mark=volumes.children[i]||volumes.appendChild(el('i'));
          mark.style.height=(r.volume||0)*100/max+'%';
          mark.dataset.dir=r.close>r.open?'pos':r.close<r.open?'neg':'';
        });
      }
    }
    function overlays(){
      const style=getComputedStyle(stage);
      const selected=v=>v.button.getAttribute('aria-expanded')==='true';
      return levels.filter(v=>v.key!=='close'&&(selected(v)||!['support','resist'].includes(v.key))).map(v=>({
        value:v.value,label:v.label,strong:selected(v),tag:false,
        color:style.getPropertyValue(v.key==='entry'||v.key==='cost'?'--pb-zone':'--pb-level').trim()
      }));
    }
    function paint(){
      viewKey='';
      if(!cycles.has(unit))cycles.set(unit,window.researchPeriod.aggregate(rows,unit));
      const bars=cycles.get(unit);
      plot.setData(bars,{unit,count:graph.clientWidth<430?24:42,overlays:overlays()});
      plot.canvas.setAttribute('aria-label',`${code} ${unit} K，至 ${bars.at(-1).t}。${levels.map(v=>v.label+v.display).join('，')}。可平移和縮放。`);
    }
    async function intraday(){
      const token=request=new AbortController();minute.textContent='讀取分時…';quote.textContent='';
      try{
        await Promise.all([import('/time-share.js'),import('/intraday.js')]);
        if(token.signal.aborted)return;
        const response=await fetch(`/api/stocks/${encodeURIComponent(code)}/timeshare`,{signal:token.signal,credentials:'same-origin',cache:'no-store',redirect:'error'});
        if(!response.ok)throw new Error();
        const data=await response.json(),ts=window.TimeShare,day=ts.slots(data.minutes),q=data.quote;
        if(token.signal.aborted||!host.isConnected)return;
        if(data.code!==code||data.ok===false||day.last<0||!window.researchPeriod.isCurrent(day.date)||(q?.data_date&&q.data_date!==day.date))throw new Error();
        const ref=q?.previous_close??rows.filter(r=>r.t<day.date).at(-1)?.close;
        if(!price(ref))throw new Error();
        const high=Math.max(...[day.high?.value,q?.high].filter(price)),low=Math.min(...[day.low?.value,q?.low].filter(price));
        if(!price(high)||!price(low))throw new Error();
        minute.innerHTML='<div class="ts-head"><p class="ts-quote" data-ts-quote></p><p class="ts-ohlc" data-ts-ohlc></p></div><div class="ts-chart" data-ts-chart></div>';
        const kind='stock';ts.render(minute,{deskInk:window.researchInk,kind,day,ref,high,low,open:q?.open,total:q?.volume_shares,insetLabels:true,...ts.range({kind,ref,high,low,etf:code.startsWith('00')})});
        quote.textContent=day.date+' 分時快照'+(data.stale||data.warning?' · 暫未更新':'');
      }catch{if(!token.signal.aborted)minute.textContent='分時資料尚未就緒，可切回日 K。';}
    }
    for(const cycle of ['ts','日','週','月']){
      const b=button(cycle==='ts'?'分時':cycle+' K',()=>{
        if(unit===cycle)return;
        request?.abort();unit=cycle;hideExplanation();
        for(const key of rail.children)key.setAttribute('aria-pressed',String(key===b));
        if(unit==='ts')minute.style.minHeight=stage.offsetHeight+'px';
        stage.hidden=unit==='ts';minute.hidden=!stage.hidden;
        if(stage.hidden)intraday();else paint();
      });
      b.dataset.pbCycle=cycle;b.setAttribute('aria-pressed',String(cycle===unit));rail.append(b);
    }
    if(window.deskChoice(rail,'pb-cycle','圖表週期'))bar.append(quote);
    plot=new window.KChart(graph,{deskInk:window.researchInk,volumeStrip:true,hideBands:true,inlineAxis:true,fitCandles:true,periodStudies:true,legend:false,macd:false,twoAxisPinch:true,
      height:()=>Math.max(206,Math.min(300,Math.round(innerHeight*.301))),onDraw:updateAxis,
      densityBand:(data,start,end)=>window.researchPeriod.density(data.slice(start,end)),maPeriods:window.researchChart?.ma||[5,20]});
    return (mode,cost)=>{
      hideExplanation();levels=(quoteLevels||levelsFor(plan,mode,cost)).sort((a,b)=>a.value-b.value);
      marks.classList.toggle('compact',levels.length>3||levels.some(v=>v.display.length>7));
      marks.replaceChildren(...levels.map(v=>{
        const b=button('',()=>showLevel(b,v));b.className='pbMark';b.dataset.level=v.key;
        b.setAttribute('aria-expanded','false');b.append(el('span',v.label),el('b',v.display));v.button=b;return b;
      }));
      if(!plot.candles.length)paint();
      else{
        viewKey='';plot.overlays=overlays();
        plot.canvas.setAttribute('aria-label',`${code} ${plot.unit} K，至 ${plan.as_of}。${levels.map(v=>v.label+v.display).join('，')}`);
        if(!stage.hidden)plot.draw();
      }
    };
  }

  function validRows(rows,plan){
    return rows.length>=2&&rows.at(-1).t===plan.as_of&&rows.at(-1).close===plan.close&&rows.every((r,i)=>
      /^\d{4}-\d{2}-\d{2}$/.test(r.t)&&(!i||r.t>rows[i-1].t)&&[r.open,r.high,r.low,r.close].every(price)&&r.high>=Math.max(r.open,r.close)&&r.low<=Math.min(r.open,r.close));
  }
  function guardSwitch(card){
    // 滑選列在按下時已切換內容；放手的相容 click 可能落在剛移上來的收合列。
    let switched=false;
    card.addEventListener('pointerdown',e=>{switched=!!e.target.closest('.pbPeriods,.pbMode,.pbChoice');},true);
    card.addEventListener('click',e=>{
      if(switched&&e.isTrusted&&e.detail>0&&!e.target.closest('.pbPeriods,.pbMode,.pbChoice')){
        switched=false;e.preventDefault();e.stopImmediatePropagation();
      }
    },true);
  }

  // 行情快照只有已公布的結構價位，不能從行情推導策略、部位或交易指令。
  function renderQuote(container,code,rows,record){
    if(!window.KChart||!window.researchPeriod?.isCurrent(record?.day))return false;
    const quote={as_of:record.day,close:record.price,levels:{}};
    if(!validRows(rows,quote))return false;
    const levels=[];
    for(const [key,label,value] of [['support','支撐',record.support[0]?.[0]],['close','收盤',record.price],['resist','壓力',record.resistance[0]?.[0]]]){
      if(price(value))levels.push({key,label,value,display:fmtPrice(value),info:`${record.day} ${key==='close'?'收盤價，非即時報價。':'收盤後的結構'+label+'，非買賣指令。'}`});
    }
    const card=el('section',null,'playbookCard quoteOnly'),chart=el('div',null,'pbPlot');
    card.append(chart);container.replaceChildren(card);guardSwitch(card);
    mountPlot(chart,quote,rows,code,levels)();
    return true;
  }

  function renderPlaybook(container,analysis,opts={}) {
    if(!container)return null;
    const plan=analysis?.action_plan,code=String(analysis?.code||opts.code||'');
    container.replaceChildren();
    if(plan?.version!=='action-plan/v2'||!plan.flat||!plan.holding||!plan.levels||analysis.qa?.blocking||
      (opts.code&&String(opts.code)!==code)||!plan.as_of||plan.as_of!==analysis.as_of||
      (Number.isFinite(analysis.quote?.close)&&analysis.quote.close!==plan.close))return null;
    const card=el('section',null,'playbookCard');card.dataset.playbook=code;
    const head=el('div',null,'pbHead'),modeBar=el('div',null,'pbMode switch');
    const reg=plan.regime||{},trading=opts.forceIntraday??isTaipeiTradingHours();
    const stamp=el('small',`${plan.as_of} 收盤`,'pbStamp');
    const context=el('div',null,'pbSession');context.append(el('strong',reg.label||'操作劇本'),stamp);
    head.append(context,modeBar);
    const live=el('div',null,'pbLive');live.hidden=true;live.setAttribute('role','status');
    const intro=el('div',null,'pbHeading'),note=el('p',null,'pbLead'),owned=el('p',null,'pbOwned');owned.hidden=true;
    intro.setAttribute('aria-live','polite');
    const chart=el('div',null,'pbPlot'),details=el('div',null,'pbDetails');
    details.append(...detailsFor(plan));card.append(head,intro,note,owned,live,chart,details);
    container.append(card);
    const rows=(opts.bars||analysis.bars||[]).map(r=>({...r,t:r.date,label:r.date}));
    const valid=validRows(rows,plan);
    const update=valid&&window.KChart&&window.researchPeriod?mountPlot(chart,plan,rows,code):null;
    guardSwitch(card);
    let mode=opts.defaultMode==='holding'?'holding':'flat',manual=false,holding=null,snapshot=null;
    function drawLive(){
      if(!snapshot)return;
      const status=evaluateIntradayStatus(plan,snapshot.price,snapshot.volRatio);
      if(!status)return;
      const defensive=blocked(plan.flat)&&status.tone==='buy'&&mode==='flat';
      live.dataset.tone=defensive?'neutral':status.tone;
      live.textContent=defensive?`盤中 ${fmtPrice(snapshot.price)} · 空手不進場`:status.text;
      live.hidden=false;
    }
    function draw(){
      drawLive();
      const held=mode==='holding',branch=plan[mode],cost=holding?.average_cost??holding?.cost;
      card.dataset.modeView=mode;
      for(const b of modeBar.children)b.setAttribute('aria-pressed',String(b.dataset.mode===mode));
      const size=held?`移動防守 ${fmtPrice(branch.trailing_stop??plan.levels.trailing_stop)}`:
        blocked(branch)?'不進場 · 0%':`倉位上限 ${branch.position_pct??'—'}%`;
      intro.replaceChildren(el('strong',branch.action_label),el('span',size));
      note.textContent=(branch.headline||'').replace(/（評分 [^）]*）/g,'').replace('（收盤確認（防盤中洗盤））','（收盤確認）');
      owned.hidden=!held||!price(cost);
      if(!owned.hidden)owned.textContent=`持有 ${fmt(holding.shares,0)} 股 · 均價 ${fmtPrice(cost)} · 參考損益 ${fmtPct((plan.close/cost-1)*100)}`;
      if(update)update(mode,cost);
      else{
        chart.replaceChildren(...levelsFor(plan,mode,cost).map(v=>line(v.label,v.display)));
        chart.append(el('small','K 線資料未齊，僅列已核對價位。'));
      }
    }
    for(const [id,label] of [['flat','空手'],['holding','持股']]){
      const b=button(label,()=>{manual=true;if(mode!==id){mode=id;draw();}});b.dataset.mode=id;modeBar.append(b);
    }
    draw();
    if(code&&opts.syncHoldings!==false)loadHoldingsMap().then(map=>{
      const item=map.get(code);if(!item)return;
      holding=item;if(!manual&&!opts.defaultMode)mode='holding';draw();
    });
    if(code&&trading&&opts.syncLive!==false)fetchLiveQuote(code).then(quote=>{
      snapshot=quote;drawLive();
    });
    return card;
  }

  function markEntry(figure,trend,lv){
    const svg=figure?.querySelector('.priceCanvas svg'),curve=svg?.querySelector('polyline');
    if(!curve||!range(lv)||trend?.length!==curve.points.numberOfItems)return;
    const values=trend.map(r=>r[1]),min=Math.min(...values),max=Math.max(...values);
    if(max===min)return;
    const low=curve.points.getItem(values.indexOf(min)),high=curve.points.getItem(values.indexOf(max));
    const y=v=>low.y+(high.y-low.y)*(v-min)/(max-min);
    const top=Math.max(18,y(lv.entry_high)),bottom=Math.min(172,y(lv.entry_low));
    if(top>bottom)return;
    const band=document.createElementNS(svg.namespaceURI,'rect');
    for(const [k,v] of Object.entries({x:6,width:218,y:top,height:Math.max(3,bottom-top),rx:2,'data-entry-band':''}))band.setAttribute(k,v);
    svg.insertBefore(band,curve);
  }
  function renderCompactDirective(ap,opts={}){
    if(!ap)return null;
    const box=el('div',null,'pickDirective');
    box.append(el('strong',ap.action_label||'觀察'));
    if(blocked(ap)){box.append(el('span','空手不進場'));return box;}
    if(opts.figure)markEntry(opts.figure,opts.trend,ap);
    const items=[];
    if(ap.action_code==='BREAKOUT_BUY'&&price(ap.breakout_trigger))items.push(`突破 ${fmtPrice(ap.breakout_trigger)}`);
    else if(range(ap))items.push(`${ap.action_code==='WAIT_TRIGGER'?'觀察':'進場'} ${entryText(ap)}`);
    if(price(ap.stop_loss))items.push(`停損 ${fmtPrice(ap.stop_loss)}`);
    if(price(ap.target1))items.push(`目標 ${fmtPrice(ap.target1)}`);
    const prices=el('div',null,'pbPickPrices');
    for(const value of items)prices.append(el('span',value));
    box.append(prices);
    return box;
  }

  window.stockPlaybook = {
    renderPlaybook,
    renderQuote,
    renderCompactDirective,
    evaluateIntradayStatus,
    isTaipeiTradingHours,
  };
})();
