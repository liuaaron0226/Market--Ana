(() => {
  'use strict';
  const {isCurrent}=window.researchPeriod;
  const dialog=document.createElement('dialog');
  dialog.id='quotes';dialog.setAttribute('aria-label','行情圖表');
  dialog.innerHTML=`<div class="quoteHeading"><strong></strong><select id="marketSymbol" aria-label="市場"></select>
    <button type="button" data-dismiss aria-label="關閉行情圖表">×</button></div>
    <div class="switch"><button data-span="ts">分時</button><button data-span="daily">日 K</button><button data-span="weekly">週 K</button><button data-span="monthly">月 K</button></div>
    <p role="status" id="quoteNotice"></p>
    <div class="ts-panel" hidden><div class="ts-head"><p class="ts-quote" data-ts-quote></p><p class="ts-ohlc" data-ts-ohlc></p></div><div class="ts-chart" data-ts-chart></div></div>
    <div id="indexCandles" hidden></div><button data-reload>重新整理</button>`;
  document.body.append(dialog);
  const $=s=>dialog.querySelector(s);
  const symbol=$('#marketSymbol'),notice=$('#quoteNotice'),rail=$('.switch'),time=$('.ts-panel'),panel=$('#indexCandles');
  let subject,span,chart,request,timer,version=0;
  const daily=new Map();
  function stop(){
    ++version;clearTimeout(timer);request?.abort();
  }
  function leave(){stop();daily.clear();subject=null;}
  $('[data-dismiss]').onclick=()=>dialog.close();
  dialog.onclose=leave;
  window.addEventListener('pagehide',()=>{dialog.close();leave();});
  window.addEventListener('hashchange',()=>dialog.close());
  document.addEventListener('visibilitychange',()=>{
    if(!dialog.open)return;
    if(document.hidden)stop();else load();
  });
  async function get(url,signal){
    const response=await fetch(url,{signal,cache:'no-store',credentials:'same-origin',redirect:'error'});
    if(!response.ok)throw new Error();
    return response.json();
  }
  function minutes(data,code,bars){
    const ts=window.TimeShare,kind=code?'stock':'index';
    const day=ts.slots(code?data.minutes:ts.indexMinutes(data.series));
    if(day.last<0||!isCurrent(day.date)||data.ok===false)return null;
    if(code&&data.code!==code)return null;
    const q=code?data.quote:data.data;
    if(q?.data_date&&q.data_date!==day.date)return null;
    if(!code&&data.data_time?.slice(0,10)!==day.date)return null;
    const at=bars?.findIndex(r=>r[0]===day.date);
    const ref=q?.previous_close??(at>0?bars[at-1][4]:null);
    if(!Number.isFinite(ref)||ref<=0)return null;
    const high=Math.max(...[q?.high,day.high?.value].filter(Number.isFinite));
    const low=Math.min(...[q?.low,day.low?.value].filter(Number.isFinite));
    const noVolume=!code&&!data.series.some(row=>row.timestamp?.startsWith(day.date)&&Number(row.volume_raw)>0);
    return {kind,day,ref,open:q?.open,high,low,total:q?.volume_shares,noVolume,...ts.range({kind,ref,high,low,etf:code?.startsWith('00')})};
  }
  async function load(poll=false){
    stop();
    if(!subject||!dialog.open||document.hidden)return;
    const id=version,key=symbol.value,stock=subject.code,foreign=!stock&&key!=='twii';
    const item=window.MarketIndex?.LIST.find(row=>row.key===key);
    const timed=span==='ts';
    rail.hidden=!!stock||!!item?.intradayOnly;
    for(const b of rail.children)b.setAttribute('aria-pressed',String(b.dataset.span===span));
    if(!poll){panel.hidden=time.hidden=true;notice.textContent='讀取中…';}
    request=new AbortController();const {signal}=request;
    try{
      if(timed){
        const path=stock?`/api/stocks/${encodeURIComponent(stock)}/timeshare`:foreign?`/api/indices/${key}/intraday`:'/api/live';
        const data=await get(path,signal);
        if(id!==version||!dialog.open)return;
        if(foreign&&data.key!==key)throw new Error();
        const model=foreign?window.TimeShare.sessionModel(data):minutes(data,stock,subject.bars);
        if(!model||!isCurrent(model.day.date))throw new Error();
        if(item?.fx)Object.assign(model,window.MarketIndex.fxModel(item));
        time.hidden=false;window.TimeShare.render(time,{...model,insetLabels:true});
        const delayed=data.stale||data.warning||['delayed','unknown'].includes(data.market_phase);
        const session=item?.zone==='us'?'美東 ':foreign?'當地 ':'';
        const asOf=foreign&&Number.isFinite(data.as_of)?new Date((data.as_of+8*3600)*1000).toISOString().slice(5,16).replace('T',' '):'';
        notice.textContent=`${session}${model.day.date} · ${foreign?'5 分鐘線 · 台北時間 '+asOf:'分時走勢'}${delayed?' · 暫未更新':''}`;
        if(foreign||data.market_open||data.live)timer=setTimeout(()=>load(true),foreign?60000:15000);
      }else{
        let data=daily.get(key);
        if(!data){
          data=foreign?await get(`/api/indices/${key}`,signal):{key,candles:subject.daily};
          if(id!==version||!dialog.open)return;
          if(data.key!==key||data.available===false||!Array.isArray(data.candles))throw new Error();
          daily.set(key,data);
        }
        const rows=data.candles,last=rows.at(-1);
        if(!isCurrent(last?.date)||!rows.every((r,i)=>[r.open,r.high,r.low,r.close].every(n=>Number.isFinite(n)&&n>0)&&(!i||rows[i-1].date<r.date)))throw new Error();
        const candles=window.MarketIndex.candles(rows,span);
        panel.hidden=false;
        chart ||= new window.KChart(panel,{height:()=>Math.min(340,Math.max(195,innerHeight*.39)),macd:false,inlineAxis:true,
          fitCandles:true,twoAxisPinch:true,maPeriods:window.researchChart?.ma||[5,20],legend:false});
        chart.setData(candles,{unit:{daily:'日',weekly:'週',monthly:'月'}[span],count:innerWidth<600?45:80});
        const session=item?.zone==='us'?'美東 ':foreign?'當地 ':'';
        const basis=last.provisional===true?'盤中暫估':'收盤';
        notice.textContent=`${session}${last.date} · ${basis} ${last.close.toLocaleString('en-US',{maximumFractionDigits:item?.digits||2})}${data.fetch?.ok===false?' · 暫未更新':''}`;
      }
    }catch{
      if(id!==version)return;
      time.hidden=panel.hidden=true;
      notice.textContent=`無法取得本月${timed?'分時':'K 線'}資料。`;
    }
  }
  rail.onclick=e=>{if(e.target.dataset.span){span=e.target.dataset.span;load();}};
  symbol.onchange=()=>{span='ts';load();};
  $('[data-reload]').onclick=()=>{daily.clear();load();};
  window.openQuotes=async options=>{
    if(dialog.open)return;
    stop();const id=version;
    subject=options;span='ts';
    $('strong').textContent=options.name||'';
    symbol.hidden=!!options.code;
    time.hidden=panel.hidden=rail.hidden=true;
    notice.textContent='讀取中…';dialog.showModal();
    try{
      await Promise.all([import('/time-share.js'),options.code?import('/intraday.js'):import('/market-index.js'),
        !options.code&&!window.KChart?import('/kchart.js'):null]);
      if(!dialog.open||version!==id)return;
      if(!options.code)symbol.replaceChildren(...window.MarketIndex.LIST.map(i=>new Option(i.name,i.key)));
      load();
    }catch{if(id===version)notice.textContent='無法載入圖表，請關閉後重試。';}
  };
})();
