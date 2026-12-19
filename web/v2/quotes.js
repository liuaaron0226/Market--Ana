(() => {
  'use strict';
  const {isCurrent}=window.researchPeriod;
  const picker=document.getElementById('marketPicker');
  const dialog=picker?document.getElementById('quotes'):document.createElement('dialog');
  const active=()=>picker?!dialog.hidden:dialog.open;
  dialog.id='quotes';dialog.setAttribute('aria-label','行情圖表');
  dialog.innerHTML=`<div class="quoteHeading"><strong></strong>
    <button type="button" data-dismiss aria-label="關閉行情圖表">×</button></div>
    <div class="switch" aria-label="圖表週期"><button data-span="trend">趨勢</button><button data-span="ts">分時</button><button data-span="daily">日 K</button><button data-span="weekly">週 K</button><button data-span="monthly">月 K</button></div>
    <p role="status" id="quoteNotice"></p>
    <div class="ts-panel" hidden><div class="ts-head"><p class="ts-quote" data-ts-quote></p><p class="ts-ohlc" data-ts-ohlc></p></div><div class="ts-chart" data-ts-chart></div></div>
    <div id="indexCandles" hidden><div class="indexMain"></div><div class="indexStudies" hidden></div></div>`;
  if(!picker)document.body.append(dialog);
  const $=s=>dialog.querySelector(s);
  const notice=$('#quoteNotice'),rail=$('.switch'),time=$('.ts-panel'),panel=$('#indexCandles');
  let subject,span,chart,request,timer,version=0,market='twii';
  let modes,spanChoice,studyChoice;
  const daily=new Map();
  function stop(){
    ++version;clearTimeout(timer);request?.abort();
  }
  function leave(){stop();daily.clear();subject=null;}
  if(!picker){
    $('[data-dismiss]').onclick=()=>dialog.close();
    dialog.onclose=leave;
    window.addEventListener('hashchange',()=>dialog.close());
  }
  window.addEventListener('pagehide',()=>{if(!picker)dialog.close();leave();});
  document.addEventListener('visibilitychange',()=>{
    if(!active())return;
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
  function marketStudies(candles,rows,flows){
    const byDay=new Map();
    for(const row of flows||[])byDay.set(row.date,byDay.has(row.date)?null:row);
    const kinds=['foreign','trust','dealer'];
    let start=0;
    for(const candle of candles){
      // 以主圖的最後交易日分組；有缺日的欄位不能顯示成整週、整月合計。
      const group=[];
      while(start<rows.length&&rows[start].date<=candle.t)group.push(rows[start++]);
      if(span==='monthly')candle.label=candle.t.slice(0,7).replace('-',' / ');
      if(span==='weekly')candle.label=group[0].date.slice(5).replace('-','/')+'–'+candle.t.slice(5).replace('-','/');
      if(!group.every(r=>Number.isSafeInteger(r.volume)&&r.volume>=0))candle.volume=null;
      const totals=[];
      for(const key of kinds){
        const values=group.map(r=>byDay.get(r.date)?.[key]?.net);
        if(!values.every(Number.isFinite))continue;
        const sum=values.reduce((a,b)=>a+b,0);
        candle[key]=sum/1e8;totals.push(sum);
      }
      if(totals.length===3)candle.institutions=totals.reduce((a,b)=>a+b,0)/1e8;
    }
  }
  async function load(poll=false){
    stop();
    if(!subject||!active()||document.hidden)return;
    const id=version,key=market,stock=subject.code,foreign=!stock&&key!=='twii';
    const timed=span==='ts';
    const trend=span==='trend';
    if(picker){
      document.getElementById('panel').hidden=!trend;
      picker.closest('.marketHero').classList.toggle('showSession',!trend);
      $('[data-span=trend]').hidden=foreign;
    }
    rail.hidden=!!stock||key==='nq_fut';
    if(spanChoice)spanChoice.hidden=rail.hidden;
    if(studyChoice)studyChoice.hidden=foreign||timed||trend;
    for(const b of rail.children)b.setAttribute('aria-pressed',String(b.dataset.span===span));
    if(!poll){panel.hidden=time.hidden=true;notice.textContent=trend?'':'讀取中…';}
    if(trend)return;
    request=new AbortController();const {signal}=request;
    try{
      await Promise.all([timed?import('/time-share.js'):null,stock?import('/intraday.js'):import('/market-index.js'),
        !timed&&!window.KChart?import('/kchart.js'):null,!timed&&!window.ChartStudies?import('/chart-studies.js'):null]);
      if(id!==version||!active())return;
      const item=window.MarketIndex?.LIST.find(row=>row.key===key);
      if(timed){
        const path=stock?`/api/stocks/${encodeURIComponent(stock)}/timeshare`:foreign?`/api/indices/${key}/intraday`:'/api/live';
        const data=await get(path,signal);
        if(id!==version||!active())return;
        if(foreign&&data.key!==key)throw new Error();
        const model=foreign?window.TimeShare.sessionModel(data):minutes(data,stock,subject.bars);
        if(!model||!isCurrent(model.day.date))throw new Error();
        if(item?.fx)Object.assign(model,window.MarketIndex.fxModel(item));
        time.hidden=false;window.TimeShare.render(time,{...model,insetLabels:true,deskInk:window.researchInk});
        const delayed=data.stale||data.warning||['delayed','unknown'].includes(data.market_phase);
        const session=item?.zone==='us'?'美東 ':foreign?'當地 ':'';
        const asOf=foreign&&Number.isFinite(data.as_of)?new Date((data.as_of+8*3600)*1000).toISOString().slice(5,16).replace('T',' '):'';
        notice.textContent=`${session}${model.day.date} · ${foreign?'5 分鐘線 · 台北時間 '+asOf:'分時走勢'}${delayed?' · 暫未更新':''}`;
        if(foreign||data.market_open||data.live)timer=setTimeout(()=>load(true),foreign?60000:15000);
      }else{
        let data=daily.get(key);
        if(!data){
          data=foreign?await get(`/api/indices/${key}`,signal):{key,candles:subject.daily};
          if(id!==version||!active())return;
          if(data.key!==key||data.available===false||!Array.isArray(data.candles))throw new Error();
          daily.set(key,data);
        }
        const rows=data.candles,last=rows.at(-1);
        if(!isCurrent(last?.date)||!rows.every((r,i)=>[r.open,r.high,r.low,r.close].every(n=>Number.isFinite(n)&&n>0)&&(!i||rows[i-1].date<r.date)))throw new Error();
        const candles=window.MarketIndex.candles(rows,span);
        if(!foreign)marketStudies(candles,rows,subject.institutional);
        const studyHost=$('.indexStudies');
        panel.hidden=false;studyHost.hidden=foreign;
        if(!chart){
          const height=()=>innerWidth<600&&!studyHost.hidden?Math.min(310,Math.max(195,innerHeight-548)):Math.min(340,Math.max(195,innerHeight*.39));
          chart=new window.KChart($('.indexMain'),{deskInk:window.researchInk,height,macd:false,inlineAxis:true,
            studyHost,volumeKind:'volume',institutionalKind:'amount',studyAxisGutter:true,periodStudies:true,studyHeight:()=>92,
            studies:['volume','institutions','foreign','trust','dealer'],fitCandles:true,twoAxisPinch:true,maPeriods:window.researchChart?.ma||[5,20],legend:false});
          chart.studies.switcher.hidden=false;
          studyChoice=window.deskChoice(chart.studies.switcher,'study','副圖',{host:modes});
          if(studyChoice)studyChoice.hidden=foreign;
          chart.studies.root.setAttribute('aria-label','加權指數副圖');
        }
        if(!foreign&&!subject.initialized){
          subject.initialized=true;
          chart.studies.active=Number.isFinite(candles.at(-1).volume)?'volume':'institutions';
        }
        const count=!foreign&&span==='monthly'?(innerWidth<600?12:24):innerWidth<600?45:80;
        chart.setData(candles,{unit:{daily:'日',weekly:'週',monthly:'月'}[span],count});
        const session=item?.zone==='us'?'美東 ':foreign?'當地 ':'';
        const basis=last.provisional===true?'盤中暫估':'收盤';
        notice.textContent=`${session}${last.date} · ${basis} ${last.close.toLocaleString('en-US',{maximumFractionDigits:item?.digits||2})}${data.fetch?.ok===false?' · 暫未更新':''}`;
      }
    }catch{
      if(id!==version)return;
      time.hidden=panel.hidden=true;
      daily.delete(key);timer=setTimeout(()=>load(),30000);
      notice.textContent=`無法取得本月${timed?'分時':'K 線'}資料。`;
    }
  }
  rail.onclick=e=>{if(e.target.dataset.span){span=e.target.dataset.span;load();}};
  if(picker){
    const title=picker.querySelector('h2'),choices=document.getElementById('marketSymbol');
    $('.quoteHeading').remove();
    picker.after(notice);
    dialog.append(rail);
    const lens=document.querySelector('[data-lens]').parentElement;
    modes=document.createElement('div');modes.className='marketModes';lens.before(modes);
    window.deskChoice(lens,'lens','大盤解讀',{host:modes});
    spanChoice=window.deskChoice(rail,'span','圖表週期',{host:modes});
    const reset=()=>{
      modes.querySelectorAll('[data-choice=screen],[data-choice=flow-side],[data-choice=region]').forEach(b=>b.remove());
      if(spanChoice)spanChoice.hidden=true;
      if(studyChoice)studyChoice.hidden=true;
      leave();dialog.hidden=true;picker.open=false;market='twii';span='trend';notice.textContent='';
      title.textContent='加權指數';picker.closest('.marketHero').classList.remove('showSession');
      document.getElementById('panel').hidden=false;
    };
    window.marketChart={reset,update(analysis){
      if(!subject)return;
      subject.daily=analysis.daily;subject.institutional=analysis.institutional;
      daily.clear();load();
    },show({daily,institutional}){
      reset();dialog.hidden=false;subject={daily,institutional};load();
    }};
    document.addEventListener('click',e=>{if(!picker.contains(e.target))picker.open=false;});
    picker.onkeydown=e=>{if(e.key==='Escape'){picker.open=false;picker.querySelector('summary').focus();}};
    picker.ontoggle=async()=>{
      if(!picker.open)return;
      choices.textContent='載入市場…';
      try{
        await import('/market-index.js');
        choices.replaceChildren();
        for(const item of window.MarketIndex.LIST){
          const b=document.createElement('button');b.type='button';b.dataset.market=item.key;
          b.textContent=item.key==='twii'?'加權指數':item.name;
          b.setAttribute('aria-pressed',String(market===item.key));
          b.onclick=()=>{
            picker.open=false;picker.querySelector('summary').focus();
            if(!active())document.querySelector('[data-lens=price]').click();
            market=item.key;title.textContent=b.textContent;
            span=item.intradayOnly?'ts':market==='twii'?'trend':span==='trend'?'ts':span;
            load();
          };
          choices.append(b);
        }
      }catch{choices.textContent='無法載入，請重新開啟。';}
    };
  }else{
    window.openQuotes=options=>{
      if(dialog.open)return;
      subject=options;span='ts';$('strong').textContent=options.name||'';
      time.hidden=panel.hidden=rail.hidden=true;dialog.showModal();load();
    };
  }
})();
