(() => {
  'use strict';
  const $ = id => document.getElementById(id);
  const status = message => { $('status').textContent = message; };
  const read = async path => {
    const response = await fetch(path, { credentials: 'same-origin', cache: 'no-store', redirect: 'error', headers: { Accept: 'application/json' } });
    if (!response.ok) throw Object.assign(new Error('資料未就緒'), {status:response.status});
    return response.json();
  };
  const sections={atlas:'AI 產業鏈',ideas:'探索機會',market:'市場環境',portfolio:'我的持股',settings:'設定'};
  let enabled=false,notifyEnabled=false,levelEnabled=false;
  function savePreference() {
    try {
      window.researchVersion.select($('start').value);
      $('preference').textContent = '已在此瀏覽器設定。';
    } catch (_) {
      $('preference').textContent = '此瀏覽器無法保存偏好，仍可手動切換。';
    }
  }
  async function init() {
    try {
      const { features } = await read('/api/features');
      if (features?.research_desk_v2 !== true) throw new Error();
      if (location.hash && !Object.hasOwn(sections,location.hash.slice(1))) {
        location.replace('/?classic=1' + location.hash);
        return;
      }
      enabled = true;
      notifyEnabled=features.watchlist_watch_v1===true;
      levelEnabled=features.level_advice===true;
      try {
        $('start').value = window.researchVersion.enter();
      } catch (_) { $('preference').textContent = '無法記住版本，仍可手動切換。'; }
      $('start').onchange = savePreference;
      status('');
      await render();
    } catch (_) {
      status('目前無法開啟研究台，請由經典版重新確認登入。');
    }
  }
  const num = (n,d=2) => Number.isFinite(n) ? n.toLocaleString('en-US',{minimumFractionDigits:d,maximumFractionDigits:d}) : '—';
  const sign = n => n>0 ? '+' : n<0 ? '-' : '';
  const pct = n => Number.isFinite(n) ? `${n>0?'+':''}${num(n)}%` : '—';
  const mean = a => a.reduce((sum,n)=>sum+n,0)/a.length;
  const date = d => typeof d==='string' && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : '';
  function el(tag,text,cls) {
    const node=document.createElement(tag);
    if (text!=null) node.textContent=text;
    if (cls) node.className=cls;
    return node;
  }
  function priceFigure(history, stock=null, market=null) {
    const series=history.slice(-20),last=series.at(-1),end=series.length-1;
    const chart=el('figure',null,'priceFigure');
    if(!last) return chart;
    const lines=[5,20].map(n=>{
      const supplied=stock?.[`ma${n}line`];
      if(supplied?.length===series.length && supplied.every(Number.isFinite)) return supplied;
      return series.map((_,i)=>{
        const stop=history.length-end+i;
        return stop<n?null:mean(history.slice(stop-n,stop).map(d=>d.value));
      });
    });
    if (stock && Number.isFinite(stock.ma5)) lines[0][end]=stock.ma5;
    const values=series.map(r=>r.value),prev=values.slice(-6,-1);
    const levels=stock?[['壓力',stock.resistance],['支撐',stock.support]]:
      prev.length===5?[['前高',Math.max(...prev)],['前低',Math.min(...prev)]]:[];
    const zones=stock?.heavy_zones||market?.zones||[];
    const valid=zones.filter(z=>Number.isFinite(z.low)&&Number.isFinite(z.high)&&z.high>=z.low);
    const label=stock?'爆量區':'大量成交額區';
    const dense=stock?window.researchPeriod.density(series.map((r,i)=>({close:r.value,volume:stock.volumes?.[i]}))):market?.density;
    const map=el('div',null,'priceCanvas');
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    svg.setAttribute('viewBox','0 0 350 215');svg.setAttribute('role','img');
    svg.setAttribute('aria-label',`${series[0].date} 至 ${last.date} 收盤及均線`);
    function mark(tag,attrs,text) {
      const n=document.createElementNS(svg.namespaceURI,tag);
      for(const [k,v] of Object.entries(attrs)) n.setAttribute(k,v);
      if(text!=null)n.textContent=text;
      svg.append(n);return n;
    }
    const rows=[['收盤',last.value],['五日線',lines[0][end]],['月線',lines[1][end]],...levels].map(([name,v],i)=>({name,v,i})).filter(r=>Number.isFinite(r.v));
    const domain=[...values,...lines.flat().filter(Number.isFinite),...rows.map(r=>r.v)];
    const bottom=Math.min(...domain),top=Math.max(...domain),range=top-bottom;
    const x=i=>6+218*i/Math.max(1,end),y=v=>range?18+154*(top-v)/range:95;
    for(const n of [18,95,172]) mark('path',{d:`M6 ${n}H224`,stroke:'var(--rule)','stroke-dasharray':'3 4'});
    if(dense && dense.low<=top && dense.high>=bottom){
      const a=y(Math.min(dense.high,top)),b=y(Math.max(dense.low,bottom));
      mark('rect',{x:6,y:a,width:218,height:Math.max(3,b-a),rx:3,fill:'#cf9226',opacity:.27,'data-density':''});
      mark('path',{d:`M6 ${a}H224 M6 ${b}H224`,stroke:'#a46a10',opacity:.64,'stroke-dasharray':'2 4'});
    }
    const visible=valid.filter(z=>z.low<=top&&z.high>=bottom);
    for(const z of visible) {
      const upper=y(Math.min(top,z.high)),lower=y(Math.max(bottom,z.low));
      mark('rect',{x:6,y:upper,width:218,height:Math.max(3,lower-upper),rx:3,fill:'#d78b21',opacity:.22});
    }
    const hues=['var(--ink)','#2562a1','#725796','var(--up)','var(--down)'];
    for(const {i,v} of rows.filter(r=>r.i>2)) mark('path',{d:`M6 ${y(v)}H225`,stroke:hues[i],'stroke-width':1.2,'stroke-dasharray':'4 4'});
    [values,...lines].forEach((points,i)=>{
      const coords=points.flatMap((v,j)=>Number.isFinite(v)?[`${x(j)},${y(v)}`]:[]);
      if(coords.length<2)return;
      const line=mark('polyline',{points:coords.join(' '),fill:'none',stroke:hues[i],'stroke-width':i?1.8:2.55,'stroke-linejoin':'round','stroke-linecap':'round'});
      if(i)line.dataset.average=i===1?'5':'20';
    });
    rows.sort((a,b)=>b.v-a.v);
    let edge=-20;
    for(const r of rows){r.y=Math.max(y(r.v),edge+30);edge=r.y;}
    edge=211;
    for(const r of [...rows].reverse()){r.y=Math.min(edge-30,r.y);edge=r.y;}
    for(const {name,v,i,y:rowY} of rows){
      mark('circle',{cx:224,cy:y(v),r:i?2.5:3.5,fill:hues[i]});
      mark('path',{d:`M224 ${y(v)}H229L239 ${rowY}H243`,fill:'none',stroke:hues[i],opacity:.65});
      mark('text',{x:246,y:rowY+4,fill:hues[i],'font-size':12,'font-weight':600},name);
      mark('text',{x:348,y:rowY+4,'text-anchor':'end',fill:'var(--ink)','font-size':12.5,'font-weight':650},num(v,v>=10000?0:2));
    }
    for(const j of new Set([0,Math.floor(end/2),end]))mark('text',{x:x(j),y:204,'text-anchor':j===0?'start':j===end?'end':'middle',fill:'var(--dim)','font-size':12},series[j].date.slice(5).replace('-','/'));
    const cursor=mark('path',{stroke:'var(--copper)','stroke-dasharray':'3 2',fill:'none'});
    const dot=mark('circle',{r:0,fill:'var(--amber)',stroke:'var(--ink)'});
    const hint=el('output');hint.hidden=true;
    function point(e){
      const rect=svg.getBoundingClientRect();
      const j=Math.min(end,Math.max(0,Math.round(((e.clientX-rect.left)*350/rect.width-6)*end/218)));
      const r=series[j];
      cursor.setAttribute('d',`M${x(j)} 10V182`);
      dot.setAttribute('cx',x(j));dot.setAttribute('cy',y(r.value));dot.setAttribute('r',4);
      hint.hidden=false;hint.textContent=`${r.date.slice(5)}　收盤 ${num(r.value)}`;
      hint.style.bottom=y(r.value)>95?'auto':'16%';hint.style.top=y(r.value)>95?'4%':'auto';
    }
    function reset(){hint.hidden=true;cursor.removeAttribute('d');dot.setAttribute('r',0);}
    map.onpointerdown=e=>{if(!stock)map.setPointerCapture(e.pointerId);point(e);};
    map.onpointermove=e=>{if(!stock && (e.buttons||e.pointerType==='mouse'))point(e);};
    map.onpointercancel=map.onpointerleave=reset;
    map.onpointerup=()=>{if(stock)reset();};
    map.append(svg,hint);chart.append(map);
    const tags=el('figcaption');
    if(stock)tags.append(el('b',`量比 ${num(stock.volume)} 倍`));
    else if(lines[1][end])tags.append(el('b',`距月線 ${pct(100*(last.value/lines[1][end]-1))}`));
    if(valid.length){
      const nearest=(visible.length?visible:valid).slice().sort((a,b)=>Math.abs(a.distance_pct)-Math.abs(b.distance_pct))[0];
      const format=n=>num(n,Number.isInteger(n)?0:2);
      const rangeText=z=>`${format(z.low)}–${format(z.high)}`;
      const text=`${label} ${rangeText(nearest)}`;
      if(valid.length===1)tags.append(el('span',text,'zone'));
      else {
        const other=el('details');other.append(el('summary',text+' ＋','zone'));
        for(const z of valid)other.append(el('div',`${rangeText(z)}　${z.days?.at(-1)||''}`));
        tags.append(other);
      }
    }
    if(dense){
      const tag=el('b',`成交密集區 ${num(dense.low,2)}–${num(dense.high,2)}`,'zone density');
      tag.title=`近 ${series.length} 日按收盤分區累計${stock?'成交量':'成交金額'}，非逐筆成交價`;
      tags.append(tag);
    }
    chart.append(tags);return chart;
  }
  function amountZones(daily,cutoff) {
    const rows=daily.filter(r=>date(r.date)&&r.date<=cutoff).slice(-300);
    const bands=[];
    for(let i=60;i<rows.length;i++){
      const r=rows[i],base=rows.slice(i-60,i).map(d=>d.amount);
      if(!base.every(n=>Number.isFinite(n)&&n>0) || !Number.isFinite(r.amount) || r.amount<3*mean(base))continue;
      bands.push({high:r.high,low:r.low,days:[r.date],distance_pct:100*(r.close/rows.at(-1).close-1)});
    }
    return bands;
  }
  function seriesOf(rows,field,cutoff,scale=1) {
    const byDay=new Map();
    for (const row of rows||[]) {
      const d=date(row?.date);
      if (d && d<=cutoff && Number.isFinite(row[field])) byDay.set(d,row[field]/scale);
    }
    return [...byDay].sort(([a],[b])=>a.localeCompare(b)).map(([date,value])=>({date,value}));
  }
  const chipLists={
    foreign:['外資','foreign_buy','foreign_sell'], trust:['投信','trust_buy','trust_sell'],
    margin:['融資','margin_up','margin_down'], short:['融券','short_up','short_down'],
    volume:['成交金額','turnover_top'], futures:['外資現貨賣超（期貨對照）','foreign_sell']
  };
  const systemMotion=matchMedia('(prefers-reduced-motion: reduce)');
  const reduceMotion={get matches(){return systemMotion.matches||window.researchChart.reduce;}};
  const sheet=$('chipDetail');
  const grip=sheet.querySelector('.line');
  let sheetAnimation,drag;
  function moveSheet(from,to,duration,easing,done) {
    sheetAnimation?.cancel();
    sheet.style.transform='';
    if (reduceMotion.matches) { done?.();return; }
    sheetAnimation=sheet.animate([{transform:from},{transform:to}],{duration,easing});
    sheetAnimation.onfinish=()=>{sheetAnimation=null;done?.();};
  }
  function presentSheet() {
    sheet.classList.remove('leaving');sheet.classList.add('entering');
    sheet.showModal();sheet.scrollTop=0;
    moveSheet('translateY(var(--rise)) scale(var(--scale))','none',470,'cubic-bezier(.18,.88,.22,1)');
  }
  function dismissSheet(event) {
    event?.preventDefault();
    if (!sheet.open || sheet.classList.contains('leaving')) return;
    drag=null;
    const from=getComputedStyle(sheet).transform;
    sheet.classList.add('leaving');
    moveSheet(from,'translateY(var(--exit)) scale(var(--shrink))',235,'cubic-bezier(.4,0,.75,.28)',()=>{
      sheet.close();sheet.classList.remove('entering','leaving');
    });
  }
  sheet.addEventListener('cancel',dismissSheet);
  sheet.querySelector('form').addEventListener('submit',dismissSheet);
  sheet.addEventListener('click',event=>{
    if (event.target!==sheet) return;
    const box=sheet.getBoundingClientRect();
    if (event.clientX<box.left || event.clientX>box.right || event.clientY<box.top || event.clientY>box.bottom) dismissSheet();
  });
  grip.onpointerdown=e=>{
    if (!e.isPrimary || e.button!==0 || e.target.closest('button') || sheet.classList.contains('leaving') || !matchMedia('(max-width:600px)').matches) return;
    drag={id:e.pointerId,y:e.clientY,started:e.timeStamp};
    grip.setPointerCapture(e.pointerId);
  };
  grip.onpointermove=e=>{
    if (e.pointerId!==drag?.id || reduceMotion.matches) return;
    sheetAnimation?.cancel();
    sheet.style.transform=`translateY(${Math.max(0,e.clientY-drag.y)}px)`;
  };
  grip.onpointerup=grip.onpointercancel=e=>{
    if (e.pointerId!==drag?.id) return;
    const dy=e.clientY-drag.y,elapsed=e.timeStamp-drag.started;
    drag=null;
    if (e.type==='pointerup' && (dy>sheet.offsetHeight*.22 || (dy>48 && dy>elapsed*.6))) dismissSheet();
    else moveSheet(getComputedStyle(sheet).transform,'none',320,'cubic-bezier(.18,.9,.25,1)');
  };
  function chipPanel(data,key,label,series,unit,digits) {
    const body=$('chipBody'),recent=series.slice(-20);
    const [name,...fields]=chipLists[key],credit=key==='margin'||key==='short';
    const dual=fields.length===2, sides=credit?['增加','減少']:['買超','賣超'];
    const last=recent.at(-1), net=key==='foreign'||key==='trust';
    const today=data.current, source={volume:'amount',short:'margin',futures:'foreign'}[key]||key;
    const now=today?.dates?today.dates[source]:today?.as_of;
    const summary=el('div',null,'chipSummary'),bars=el('div',null,'chipBars'),ticks=el('div',null,'line');
    const plain=el('div'),head=el('div',null,'line'),title=el('h3'),list=el('div');
    let selected=last,side=0,revision=0;
    $('chipTitle').textContent=label;
    head.append(title);
    if (dual) {
      const buttons=el('div',null,'switch');
      sides.forEach((text,i)=>{
        const b=el('button',text);b.dataset.side=i;
        b.onclick=()=>{side=i;loadList();};buttons.append(b);
      });
      head.append(buttons);
    }
    list.className='rankList';body.replaceChildren(summary,bars,ticks,head,list,plain);
    const money=n=>Number.isFinite(n)?`${n>0?'+':''}${num(n,1)} 億`:'—';
    const lots=n=>Number.isFinite(n)?`${num(n,0)} 張`:'—';
    const deck=el('div',null,'rankDeck'),position=el('div',null,'rankPosition');
    const grid=el('table'),labels=grid.createTHead().insertRow(),tbody=grid.createTBody();
    const hint=el('p',null,'rankStatus');
    hint.setAttribute('role','status');hint.hidden=true;
    deck.append(grid);list.append(deck,position,hint);
    let page=0,entries=[],mode=false,pageCount=0;
    function renderPage(step=0) {
      const target=page+step;
      if(target<0 || target>=pageCount || list.getAttribute('aria-busy')==='true')return false;
      page=target;
      const all=entries,offset=5*page,rows=all.slice(offset,offset+5);
      const current=mode,trades=key==='futures'?'foreign':key;
      const valueOf=r=>current?r.value:credit?r[key+'_change']:net||key==='futures'?r[trades+'_billion']:r.amount_billion;
      const ceiling=Math.max(1,...all.map(r=>Math.abs(valueOf(r)||0)));
      const streak=credit?['連增','連減'][side]:key==='volume'?'連續前20':key==='futures'||side?'連賣':'連買';
      const columns=['排名','股票',credit?'增減':key==='volume'?'成交':'金額（估）'];
      if(current==='archive')columns[2]=key==='volume'?'成交':'張數';
      else if (current) columns.push(streak);
      else if (key!=='futures') columns.push(credit?'餘額':net?'張數':'漲跌');
      labels.replaceChildren(...columns.map(text=>el('th',text)));
      while(tbody.rows.length>rows.length)tbody.deleteRow(-1);
      rows.forEach((r,j)=>{
        const tr=tbody.rows[j]||tbody.insertRow();
        while(tr.cells.length>columns.length)tr.deleteCell(-1);
        while(tr.cells.length<columns.length)tr.insertCell();
        const [rank,company,amount,extra]=tr.cells;
        rank.textContent=offset+j+1;
        const link=company.firstChild||el('a');
        link.replaceChildren(el('span',r.name),el('small',r.code));
        if(/^[0-9A-Z]{4,12}$/.test(r.code))link.href=stockUrl(r.code,'market');else link.removeAttribute('href');
        if(!company.firstChild)company.append(link);
        const v=valueOf(r);
        amount.dataset.sign=key==='volume'?'':sign(v);
        amount.textContent=current==='archive'?`${num(v,1)} ${r.unit}`:credit?lots(v):key==='volume'?`${num(v,0)} 億`:money(v);
        amount.style.setProperty('--share',Math.abs(v||0)/ceiling);
        if(extra){
          extra.dataset.sign=!current&&key==='volume'?sign(r.change_pct):'';
          extra.textContent=current?(Number.isFinite(r.streak)?`${r.streak} 天${r.capped?'＋':''}`:'—'):credit?lots(r[key+'_balance']):net?lots(r[key+'_lots']):pct(r.change_pct);
        }
      });
      title.textContent=`${name}${dual?sides[side]:''}前 ${all.length}`;
      position.hidden=pageCount<2;
      position.replaceChildren(...Array.from({length:pageCount},(_,i)=>{
        const b=el('button');b.setAttribute('aria-label',`第 ${i+1} 頁`);b.setAttribute('aria-pressed',String(i===page));
        b.onclick=()=>renderPage(i-page);return b;
      }));
      deck.setAttribute('aria-label',`${offset+1} 至 ${offset+rows.length} 名，共 ${all.length} 檔`);
      if(step&&!reduceMotion.matches) grid.animate([{opacity:.54,transform:`translateX(${Math.sign(step)*25}px)`},{opacity:1,transform:'none'}],{duration:260,easing:'ease-out'});
    }
    window.researchSwipe(deck,step=>renderPage(step));
    function table(rows,current,message) {
      list.removeAttribute('aria-busy');
      entries=Array.isArray(rows)?rows:[];mode=current;page=0;pageCount=Math.ceil(entries.length/5);
      deck.hidden=position.hidden=!entries.length;
      hint.hidden=!!entries.length;
      if(!entries.length){
        title.textContent=name+(dual?sides[side]:'');
        hint.textContent=message||(Array.isArray(rows)?'當日無排行':'當日明細未齊');return;
      }
      renderPage();
    }
    function loadList() {
      const token=++revision,day=selected.date,field=fields[side];
      pressed('side',String(side));
      if(data.archive && day===now){
        const group=data.leaders.find(r=>r.id===key);
        table(group?.leaders?.filter(r=>!dual||r.side===(side?'decrease':'increase')),'archive');return;
      }
      if (day===now && Array.isArray(today[field])) {table(today[field],true);return;}
      if (!data.detailIndex?.days?.includes(day) || !data.version) {table(null,false);return;}
      const url='/api/market/detail?'+new URLSearchParams({kind:key,date:day,v:data.version});
      const cached=data.details[url];
      if(cached?.tables){table(cached.tables[field],false);return;}
      list.setAttribute('aria-busy','true');
      const request=cached||read(url).then(result=>{
        if(result.version!==data.version || result.date!==day || result.kind!==key || !result.tables)throw new Error();
        return data.details[url]=result;
      });
      data.details[url]=request;
      request.then(result=>{
        if(revision===token && list.isConnected)table(result.tables[field],false);
      }).catch(e=>{
        if(data.details[url]===request)delete data.details[url];
        if(revision===token)table(null,false,e.status===409?'行情已更新，請重新開啟明細。':'當日明細未齊');
      });
    }
    function choose(row) {
      selected=row;pressed('day',row.date);
      const number=el('strong',`${net?(row.value<0?'賣超 ':'買超 '):''}${num(net?Math.abs(row.value):row.value,digits)} ${unit}`);
      if(net || key==='futures') number.dataset.sign=sign(row.value);
      summary.replaceChildren(number,el('small',row.date));
      plain.replaceChildren();
      const dates=data.plain?.data_dates,stamp=dates?.[key==='futures'?key:source]||dates?.price_and_foreign;
      const point=data.plain?.points?.find(p=>p.key===(key==='futures'?'foreign':key));
      if (row===last && stamp===row.date && point) {
        const note=el('details');note.append(el('summary',point.title));
        for (const text of [...(point.lines||[]),point.effect,point.prepare].filter(t=>typeof t==='string'&&t)) note.append(el('p',text));
        plain.append(note);
      }
      loadList();
    }
    const values=recent.map(r=>key==='futures'?-r.value:r.value),low=Math.min(...values),high=Math.max(...values);
    const lo=net?Math.min(0,low):low-(high-low)*.12,hi=net?Math.max(0,high):high;
    const y=v=>100*(v-lo)/(hi-lo||1),zero=net?y(0):0;
    bars.setAttribute('aria-label','近 20 個交易日，選日期查看個股排行');
    for (const [i,r] of recent.entries()) {
      const b=el('button'),mark=el('span'),value=values[i];b.dataset.day=r.date;
      b.title=`${r.date}　${num(r.value,digits)} ${unit}`;b.setAttribute('aria-label',b.title);
      mark.style.setProperty('--order',i);
      mark.style.bottom=Math.min(zero,y(value))+'%';mark.style.height=Math.max(2,Math.abs(y(value)-zero))+'%';
      if(net) mark.dataset.sign=sign(value);
      b.append(mark);b.onclick=()=>choose(r);bars.append(b);
    }
    for (const i of new Set([0,Math.floor(recent.length/2),recent.length-1])) ticks.append(el('small',recent[i].date.slice(5).replace('-','/')));
    choose(last);presentSheet();
  }
  function signalRows(model) {
    const {chips={},analysis}=model;
    const rows=[['成交金額','億元',analysis.daily,'amount',1e8],['外資現貨','億元',chips.foreign,'net_billion'],['投信現貨','億元',chips.foreign,'trust_billion'],['外資期貨淨額','口',chips.futures,'net_contracts'],['融資餘額','億元',chips.margin,'margin_balance_billion'],['融券餘額','張',chips.margin,'short_units']];
    $('signals').replaceChildren();
    const keys={amount:'volume',net_billion:'foreign',trust_billion:'trust',net_contracts:'futures',margin_balance_billion:'margin',short_units:'short'};
    for (const [label,unit,source,field,scale] of rows) {
      const series=seriesOf(source,field,model.cutoff,scale),end=series.at(-1),digits=unit==='億元'?2:0;
      const button=el('button',null,'row');button.dataset.chip=keys[field];
      button.setAttribute('aria-haspopup','dialog');button.disabled=!end;
      const head=el('span',label,'signalName'),last=el('b',num(end?.value,digits));
      const change=end&&series.length>1?end.value-series.at(-2).value:null;
      const directional=['net_billion','trust_billion','net_contracts'].includes(field);
      const track=el('span',null,'signalBars');track.setAttribute('aria-hidden','true');
      const isVolume=field==='amount';
      const window=series.slice(isVolume?-20:-12),values=window.map(r=>r.value);
      const lo=directional?0:Math.min(...values),max=Math.max(1,...values.map(v=>Math.abs(v-lo)));
      for(const [j,n] of values.entries()) {
        const tick=el('i');tick.style.setProperty('--bar',Math.abs(n-lo)/max);
        tick.style.setProperty('--delay',j*16+'ms');
        if(directional)tick.dataset.sign=sign(n);
        track.append(tick);
      }
      const direction=sign(directional?end?.value:change);
      last.dataset.sign=directional?direction:'';
      const foot=el('span',null,'signalFoot');foot.append(el('small',unit));
      if(Number.isFinite(change)){
        const delta=el('small',(change>0?'↗ ':change<0?'↘ ':'')+num(Math.abs(change),digits));
        delta.dataset.sign=sign(change);delta.title='較前一交易日';foot.append(delta);
      }
      if(isVolume && end){
        const top=el('span',null,'volumeQuote'),dates=el('span',null,'volumeDates');
        last.textContent+=` ${unit}`;top.append(last,el('small',end.date));
        for(const j of new Set([0,Math.floor(window.length/2),window.length-1]))dates.append(el('small',window[j].date.slice(5).replace('-','/')));
        button.append(head,top,track,dates);
      }else{
        button.append(head,last,track,foot);
        if(!end || end.date!==model.cutoff)button.append(el('small',end?.date||'未公布'));
      }
      button.onclick=()=>chipPanel(model,keys[field],label,series,unit,digits);
      $('signals').append(button);
    }
  }
  const {taipeiDay,isCurrent}=window.researchPeriod;
  const monthNow=()=>taipeiDay().slice(0,7);
  const snapshots=new Map();
  function resetOverview(){snapshots.clear();}
  function snapshot(path){
    const prior=snapshots.get(path);
    if(prior&&performance.now()<prior.until)return prior.request;
    const request=read(path);
    snapshots.set(path,{request,until:performance.now()+30000});
    request.catch(()=>{if(snapshots.get(path)?.request===request)snapshots.delete(path);});
    return request;
  }
  async function marketSource() {
    const published=await snapshot('/api/market/overview');
    if(!isCurrent(published.analysis?.meta?.cutoff_date))throw new Error('outside-month');
    return published;
  }
  function flowPages(cards,pager){
    if(cards.childElementCount>5){
      let start=0;
      const items=[...cards.children];
      function page(step){
        if(start+step*5<0 || start+step*5>=items.length)return false;
        start+=step*5;items.forEach((link,i)=>link.hidden=i<start||i>=start+5);
        for(const [i,b] of [...pager.children].entries()) b.setAttribute('aria-pressed',String(i===start/5));
      }
      for(let i=0;i<Math.ceil(items.length/5);i++){
        const b=el('button');b.setAttribute('aria-label',`第 ${i+1} 頁`);
        b.onclick=()=>page(i-start/5);pager.append(b);
      }
      window.researchSwipe(cards,page);page(0);
    }
  }
  function archiveFlow(data,rows,key,side){
    const type=key==='foreign_net_rank'?'foreign':'trust';
    const group=data.leaders.find(c=>c.id===type);
    const items=(group?.leaders||[]).filter(r=>r.side===(side==='buy'?'increase':'decrease'));
    const peak=Math.max(1,...items.map(r=>Math.abs(r.value)));
    const title=el('small',`${data.cutoff} · 上市${type==='foreign'?'外資':'投信'}${side==='buy'?'買超':'賣超'}`);
    const cards=el('div',null,'flowPages'),pager=el('div',null,'rankPosition');
    rows.replaceChildren(title,cards,pager);
    for(const [i,item] of items.entries()){
      const link=el('a',null,'row');link.href=stockUrl(item.code,'market');
      const name=el('span',item.name,'flowName'),meter=el('i',null,'lotMeter');
      meter.dataset.sign=side==='buy'?'+':'-';meter.style.setProperty('--lots',Math.abs(item.value)/peak);
      name.append(el('small',item.code),meter);
      const v=el('b',`${num(Math.abs(item.value),1)} ${item.unit}`);v.dataset.sign=meter.dataset.sign;
      link.append(el('span',i+1,'flowRank'),name,v);cards.append(link);
    }
    if(!items.length)rows.append(el('p','這一天沒有可核對的名單。'));
    flowPages(cards,pager);
  }
  function navAvailableAt(nav,cutoff,stamp=nav?.fetched_at){
    if(!date(nav?.day)||!/(?:Z|[+-][0-9]{2}:[0-9]{2})$/.test(stamp))return false;
    const ts=Date.parse(stamp);
    if(!Number.isFinite(ts))return false;
    const received=new Date(ts+8*3600000).toISOString().slice(0,10);
    if(!isCurrent(received)||received>cutoff||nav.day>received)return false;
    if(nav.frequency==='daily')return nav.day===cutoff;
    const start=Date.parse(cutoff.slice(0,7)+'-01T00:00:00Z');
    if(nav.frequency!=='monthly'||!Number.isFinite(start))return false;
    const previousEnd=new Date(start-86400000).toISOString().slice(0,10);
    const currentEnd=new Date(start+31*86400000);
    currentEnd.setUTCDate(0);
    return nav.day===previousEnd||nav.day===currentEnd.toISOString().slice(0,10);
  }
  function monthlyRanking(pack){
    const {nav,checked}=pack.FOCUS;
    if(!navAvailableAt(nav,taipeiDay(),checked)||Date.parse(checked)>Date.now())return null;
    const byCode=new Map(nav.funds.map(r=>[r.code,r]));
    const ranks={};
    for(const [k,codes] of Object.entries(nav.ranks)){
      if((nav.asOf?.[k]||nav.day)!==nav.day || !codes?.length)continue;
      const rows=codes.slice(0,5).map(code=>({code,name:byCode.get(code)?.name,pct:byCode.get(code)?.returns[k]}));
      if(rows.every(r=>r.name&&Number.isFinite(r.pct)))ranks[k]=rows;
    }
    return {day:nav.day,frequency:nav.frequency,ranks};
  }
  function indexRange(row) {
    const range=$('dailyRange');
    range.replaceChildren();range.hidden=true;
    if(!row || ![row.high,row.low,row.close].every(Number.isFinite) || row.high<=row.low || row.close<row.low || row.close>row.high)return;
    const channel=el('div',null,'indexTrack');
    channel.style.setProperty('--at',`${100*(row.close-row.low)/(row.high-row.low)}%`);
    channel.setAttribute('aria-label',`收盤 ${num(row.close)}`);
    range.append(el('span',`日低 ${num(row.low)}`),channel,el('span',`日高 ${num(row.high)}`));
    range.hidden=false;
  }
  function pricePanel(model) {
    const days=model.analysis.daily.filter(r=>date(r.date) && r.date<=model.cutoff);
    const figure=priceFigure(model.series,null,{zones:amountZones(days,model.cutoff),density:window.researchPeriod.density(days.slice(-20),'amount')});
    $('panel').replaceChildren(figure,el('p',model.headline,'verdict'));
  }
  function stockUrl(code, section) {
    return '/v2/stock.html?code='+encodeURIComponent(code)+'#'+section;
  }
  function flowPanel(data) {
    const bar=el('div',null,'switch'),rows=el('div');rows.id='screenRows';
    const sides=el('div',null,'switch');
    $('panel').replaceChildren(bar,sides,rows);
    let selected,request=0;
    for (const [side,label] of [['buy','買超'],['sell','賣超']]) {
      const b=el('button',label);b.dataset.flowSide=side;b.onclick=()=>select(selected,side);sides.append(b);
    }
    async function select(key,side='buy') {
      const token=++request,cacheKey=key+':'+side;
      selected=key; pressed('screen',key);pressed('flow-side',side);
      sides.hidden=key==='rotation_etf_constituent';
      if(data.archive){
        if(sides.hidden){studyPack().then(pack=>{if(request===token&&rows.isConnected)fundStudy(rows,pack.FOCUS);});return;}
        archiveFlow(data,rows,key,side);return;
      }
      rows.setAttribute('aria-busy','true');
      if(!rows.childElementCount)rows.textContent='讀取榜單…';
      try {
        const screen=await (data[cacheKey] ||= read(`/api/screens?key=${key}&days=1&side=${side}`));
        if (request!==token || !rows.isConnected) return;
        if (screen.key!==key || !isCurrent(screen.data_date) || !Array.isArray(screen.items) || screen.status!=='ok') {
          rows.textContent='這項榜單尚未就緒。';return;
        }
        const title=el('small',`${screen.display_name} · ${screen.data_date}`);
        rows.replaceChildren(title);
        if (!screen.items.length) rows.append(el('p','沒有符合條件的公司。'));
        const visible=screen.items.slice(0,sides.hidden?5:10);
        const cards=el('div',null,'flowPages'),pager=el('div',null,'rankPosition');
        rows.append(cards,pager);
        const peak=Math.max(1,...visible.map(item=>Math.abs(item.metric_lots||0)));
        for (const [i,item] of visible.entries()) {
          if (!/^[0-9A-Z]{4,12}$/.test(item.code)) continue;
          const link=el('a',null,'row');link.href=stockUrl(item.code,'market');
          const rank=el('span',i+1,'flowRank');
          const name=el('span',`${item.name}　${item.code}`,'flowName');
          const size=Number.isFinite(item.metric_lots)?num(Math.abs(item.metric_lots),1):'—';
          const label=sides.hidden?'ETF 成分股':`${side==='buy'?'買超':'賣超'} ${size} 張`;
          name.append(el('small',label));
          if(!sides.hidden && Number.isFinite(item.metric_lots)){
            const meter=el('i',null,'lotMeter');meter.dataset.sign=side==='buy'?'+':'-';
            meter.style.setProperty('--lots',Math.abs(item.metric_lots)/peak);
            name.append(meter);
          }
          const price=el('span',num(item.close)),change=el('small',pct(item.change_pct));
          change.dataset.sign=sign(item.change_pct);price.append(change);
          link.append(rank,name,price);cards.append(link);
        }
        flowPages(cards,pager);
      } catch (_) {
        delete data[cacheKey];
        if (request===token) rows.textContent='榜單讀取失敗，請重試。';
      } finally {
        if(request===token)rows.removeAttribute('aria-busy');
      }
    }
    for (const [key,label] of [['foreign_net_rank','外資'],['trust_net_rank','投信'],['rotation_etf_constituent','ETF 成分']]) {
      const button=el('button',label);button.dataset.screen=key;button.onclick=()=>select(key);bar.append(button);
    }
    select('foreign_net_rank');
    marketFilter(bar,'screen','資金排行');
    marketFilter(sides,'flow-side','買賣方向');
  }
  function marketFilter(rail,key,label){
    const host=document.querySelector('.marketModes');
    host.querySelector(`[data-choice="${key}"]`)?.remove();
    window.deskChoice(rail,key,label,{host});
  }
  let generation=0, lens='price', list='holdings', model;
  function moveSelection(button) {
    const bar=button.parentElement;
    if (!bar.matches('.switch,nav')) return;
    bar.dataset.track='';
    bar.style.setProperty('--slots',bar.childElementCount);
    bar.style.setProperty('--slot',[...bar.children].indexOf(button));
  }
  function pressed(key,selected) {
    for (const button of document.querySelectorAll(`[data-${key}]`)) {
      const on=button.getAttribute(`data-${key}`)===selected;
      button.setAttribute('aria-pressed',String(on));
      if (on) moveSelection(button);
    }
  }
  function insight(title,lines) {
    const row=el('details',null,'insight');
    row.append(el('summary',title));
    for(const line of lines)if(typeof line==='string' && line.trim())row.append(el('p',line));
    return row;
  }
  function newsEntry(title,source,stamp,lines=[]) {
    const card=el('article',null,'newsEntry');
    card.append(el('small',[stamp,source].filter(Boolean).join(' · ')));
    if(lines.length)card.append(insight(title,lines));else card.append(el('p',title));
    return card;
  }
  const regions={tw:'台股',us:'美股',asia:'亞洲',mine:'自選'};
  const categories={policy:'政策',earnings:'財報',deal:'合作訂單',flows:'法人',macro:'總經',other:'其他'};
  const stockCategories={earnings:'財報營收',guidance:'法說',deal:'訂單合作',policy:'政策',rating:'法人評等',incident:'異常事件'};
  function newsTime(value){
    const ms=Date.parse(value);
    if(!Number.isFinite(ms)||ms>Date.now())return '';
    const local=new Date(ms+28800000).toISOString();
    return isCurrent(local.slice(0,10))?local.slice(0,value.length===10?10:16).replace('T',' '):'';
  }
  function headline(item,stamp,mine){
    const lines=[];
    if(item.reason)lines.push(item.reason);
    for(const effect of [item.effect,item.owner_effect])if(effect)lines.push(`影響：${effect}`);
    for(const [label,values] of [['觀察',item.conditions],['因應',item.prepare]]){
      if(Array.isArray(values))for(const value of values)if(typeof value==='string'&&value.trim())lines.push(`${label}：${value}`);
    }
    const card=newsEntry(item.title,[item.source,item.translated?'譯':''].filter(Boolean).join(' · '),stamp,lines);
    const labels=el('div',null,'newsLabels');
    const tone={up:'利多',down:'利空',flat:'中性'}[item.tone];
    const kind=(mine?stockCategories:categories)[item.kind];
    const impact={3:'大',2:'中',1:'小'}[item.impact];
    if(tone){const tag=el('b',tone);tag.dataset.sign=item.tone==='up'?'+':item.tone==='down'?'-':'';labels.append(tag);}
    if(kind)labels.append(el('span',kind));
    if(impact)labels.append(el('span',`影響${impact}`));
    if(item.market)labels.append(el('span',item.market));
    if(mine&&item.code)labels.append(el('b',[item.code,item.name].filter(Boolean).join(' ')));
    if(labels.childElementCount)card.prepend(labels);
    if(typeof item.link==='string'&&/^https:\/\//i.test(item.link)){
      const link=el('a','原文 ↗');link.href=item.link;link.target='_blank';link.rel='noopener noreferrer';
      card.append(link);
    }
    return card;
  }
  function showNews(panel,result,data,group){
    if(result.available===false){panel.textContent='此帳戶尚未開放市場消息。';return;}
    const run=result.run;
    const items=key=>key==='mine'?result.mine?.items||[]:result.groups?.[key]||[];
    const initial=group||Object.keys(regions).find(key=>items(key).some(r=>newsTime(r.published_at)))||'tw';
    const board=el('div',null,'newsBoard');panel.replaceChildren(board);
    board.dataset.day=run?.trade_date||'';
    tabs(board,'region',regions,initial,(host,key)=>{
      host.className='newsFeed';
      if(run?.trade_date&&!isCurrent(run.trade_date)){host.textContent='本月尚無已發布的消息。';return;}
      if(key!=='mine'&&run?.missed?.includes(key)){
        const carried=newsTime(run.carried?.[key]);
        host.append(el('small',carried?`本時段未更新，以下為 ${carried} 消息。`:'本時段未更新。'));
      }
      const seen=new Set();
      for(const item of items(key)){
        const stamp=newsTime(item.published_at),id=(item.code||'')+'|'+(item.link||item.title);
        if(!stamp||!item.title||seen.has(id))continue;
        seen.add(id);host.append(headline(item,stamp,key==='mine'));
      }
      if(!host.childElementCount)host.append(el('small',key==='mine'?'本月尚無相關自選消息。':'尚無已發布的市場消息。'));
    });
    if(run?.classified&&run.summary&&isCurrent(run.trade_date)){
      const summary=insight(`${run.trade_date} 盤勢成因`,[run.summary,run.effect,run.owner_effect,...(run.conditions||[]),...(run.prepare||[])]);
      panel.prepend(summary);
    }
    const current=run?.trade_date;
    const days=[...new Set([...(result.dates||[]),current].filter(isCurrent))].sort();
    if(days.length<2||!days.includes(current))return;
    const archive=el('div',null,'newsDates'),at=days.indexOf(current);
    const dialog=el('dialog',null,'newsCalendar'),grid=el('div'),error=el('small');
    dialog.setAttribute('aria-label','當月消息日期');error.setAttribute('role','status');
    async function go(day){
      if(dialog.open)dialog.close();
      if(day===current||archive.inert)return;
      archive.inert=true;error.textContent='';
      try{
        const prior=await read('/api/market-news?date='+day);
        if(!archive.isConnected||model!==data||lens!=='news')return;
        if(prior.run?.trade_date!==day||!isCurrent(day))throw new Error();
        const selected=board.querySelector('[aria-pressed=true]')?.dataset.region;
        showNews(panel,{...prior,dates:prior.dates?.length?prior.dates:days},data,selected);
        panel.querySelector('.newsDay')?.focus({preventScroll:true});
      }catch{if(archive.isConnected)error.textContent='未更新，請重試';}
      finally{archive.inert=false;}
    }
    function key(text,label,day){
      const b=el('button',text);b.setAttribute('aria-label',label);
      b.disabled=!day||day===current;b.onclick=()=>go(day);return b;
    }
    const pick=el('button',current.slice(5).replace('-',' / '),'newsDay');
    pick.setAttribute('aria-label','選擇消息日期');pick.setAttribute('aria-haspopup','dialog');
    pick.onclick=()=>dialog.showModal();
    const close=el('button','×');close.setAttribute('aria-label','關閉日曆');close.onclick=()=>dialog.close();
    const top=el('div',null,'line');top.append(el('strong',current.slice(0,7).replace('-',' 年 ')+' 月'),close);
    for(const d of '日一二三四五六')grid.append(el('small',d));
    const month=current.slice(0,7),start=new Date(month+'-01T00:00:00Z');
    for(let i=0;i<start.getUTCDay();i++)grid.append(el('span'));
    const count=new Date(Date.UTC(start.getUTCFullYear(),start.getUTCMonth()+1,0)).getUTCDate();
    for(let i=1;i<=count;i++){
      const day=month+'-'+String(i).padStart(2,'0');
      if(!days.includes(day)){grid.append(el('span',i));continue;}
      const b=key(i,day,day);b.dataset.day=day;
      if(day===current)b.setAttribute('aria-current','date');
      grid.append(b);
    }
    dialog.append(top,grid);
    archive.append(key('‹','上一個消息日',days[at-1]),pick,key('›','下一個消息日',days[at+1]),key('最新','最新',days.at(-1)),error,dialog);
    panel.prepend(archive);
  }
  function closeContext(data,panel,brief) {
    // 公開行情包隨收盤附帶的文字，獨立於另有開關的日報與快訊。
    panel.replaceChildren();
    const {cutoff,plain,dashboard}=data;
    if(brief && plain?.data_dates?.price_and_foreign===cutoff && plain.one_line){
      panel.append(el('small',`收盤摘要 · ${cutoff}`),el('p',plain.one_line,'briefLead'));
      for(const point of plain.points||[]){
        const field={margin:'margin',short:'margin',trust:'foreign'}[point.key]||point.key;
        if(!point.title || !point.lines?.length || (plain.data_dates[field]||plain.data_dates.price_and_foreign)!==cutoff)continue;
        panel.append(insight(point.title,point.lines));
      }
    } else if(!brief && dashboard?.market_date===cutoff){
      const seen=new Set();
      for(const item of dashboard.news||[]){
        if(!isCurrent(item.published_at) || item.published_at>cutoff || !Array.isArray(item.facts))continue;
        const [title,...lines]=item.facts;
        if(!title || seen.has(title))continue;
        seen.add(title);
        if(item.analyst_inference)lines.push('當日解讀：'+item.analyst_inference);
        panel.append(newsEntry(title,item.source,`報導 ${item.published_at}`,lines));
      }
    }
    if(!panel.childElementCount)panel.textContent=brief?'尚無同日盤勢解讀。':'尚無同日市場消息。';
  }
  async function showLens(next) {
    if (!model) return;
    lens=next; pressed('lens',lens);
    const data=model,panel=$('panel');
    panel.dataset.lensView=lens;
    if (lens==='price') {
      pricePanel(data);window.marketChart.show(data.analysis);return;
    }
    window.marketChart.reset();
    if (lens==='flow') return flowPanel(data);
    const brief=lens==='brief';
    if (!data.features?.[brief?'market_brief_v1':'market_news_v1']) {
      closeContext(data,panel,brief);return;
    }
    panel.textContent='讀取已發布資料…';
    try {
      const result=await (data[next] ||= read(brief?'/api/market-brief':'/api/market-news'));
      if (model!==data || lens!==next) return;
      panel.replaceChildren();
      if (brief) {
        const entry=result.brief;
        if (!entry || entry.trade_date!==data.cutoff) {panel.textContent='尚無同一交易日的盤勢解讀。';return;}
        panel.append(el('small',`盤勢解讀 · ${entry.trade_date}`),el('p',entry.one_line,'briefLead'));
        for (const cat of entry.cats||[]) {
          const title={overseas:'國際股市',chips:'籌碼',tech:'技術',tracking:'追蹤'}[cat.key];
          if (!title || !cat.say || !date(cat.data_date) || cat.data_date>data.cutoff) continue;
          panel.append(insight(`${title} · ${cat.data_date}`,[cat.say]));
        }
      } else {
        showNews(panel,result,data);
      }
    } catch (_) {
      delete data[next];
      if (model===data && lens===next) panel.textContent='這項資料讀取失敗，行情仍可查看。';
    }
  }
  async function market(ticket,updating=false) {
    const payload=await marketSource();
    if(ticket!==generation)return;
    if(updating&&(lens!=='price'||sheet.open||model?.version===payload.version&&model?.cutoff===payload.analysis.meta.cutoff_date))return;
    const cutoff=date(payload.analysis?.meta?.cutoff_date);
    const series=seriesOf(payload.analysis?.daily,'close',cutoff);
    if (!cutoff || series.at(-1)?.date!==cutoff || series.some(r=>r.value<=0)) throw new Error();
    const closes=series.map(r=>r.value),last=closes.at(-1),previous=closes.at(-2);
    const delta=previous?100*(last/previous-1):null;
    const ma5=closes.length>=5?mean(closes.slice(-5)):null;
    const ma20=closes.length>=20?mean(closes.slice(-20)):null;
    model={...payload,series,cutoff,ma5,ma20,details:{}};
    $('asOf').textContent=`${cutoff} ${payload.archive?'本月封存':cutoff.startsWith(monthNow())?'收盤':'最近資料'}`;
    $('close').textContent=num(last);$('delta').textContent=pct(delta);$('delta').dataset.sign=sign(delta);
    model.headline=!ma20?'均線資料未齊':last<ma5&&ma5<ma20?(delta>0?'反彈仍在雙線下，止跌待確認':'收在雙線下，短線偏弱'):last>ma5&&ma5>ma20?'站上雙線，觀察買盤能否延續':'均線交錯，留意區間突破';
    indexRange(payload.analysis.daily.find(r=>r.date===cutoff && r.close===last));
    signalRows(model);$('market').hidden=false;status('');
    if(updating){pricePanel(model);window.marketChart.update(model.analysis);}
    else showLens(lens);
  }
  async function updateDesk(){
    if(!enabled||document.hidden||previewSection||sheet.open)return;
    const ticket=generation,data=model,section=currentSection();
    try{
      if(section==='ideas'){
        const report=await snapshot('/api/research-desk/daily');
        if(ticket===generation&&report.day!==$('ideaDay').textContent)await ideas(ticket);
      }
      if(section!=='market'||!data)return;
      if(lens==='price')return await market(ticket,true);
      if(lens!=='news'||!data.features?.market_news_v1)return;
      const board=$('panel').querySelector('.newsBoard'),before=await data.news;
      const latest=await read('/api/market-news');
      if(data!==model||lens!=='news'||!latest.run||!isCurrent(latest.run.trade_date))return;
      if(JSON.stringify(latest)===JSON.stringify(before))return;
      if(board&&(!board.isConnected||board.dataset.day!==before?.run?.trade_date||$('panel').querySelector('dialog[open],details[open],[inert]')))return;
      data.news=Promise.resolve(latest);
      showNews($('panel'),latest,data,board?.querySelector('[aria-pressed=true]')?.dataset.region);
    }catch{ /* 保留已驗資料和原始日期，下次再試。 */ }
  }
  function tabs(root,key,labels,initial,renderTab) {
    const bar=el('div',null,'switch'), body=el('div');
    function select(value) {
      pressed(key,value);
      body.replaceChildren();
      renderTab(body,value);
    }
    for (const [value,label] of Object.entries(labels)) {
      const b=el('button',label); b.dataset[key]=value;
      b.onclick=()=>select(value); bar.append(b);
    }
    root.replaceChildren(bar,body);
    select(initial);
    if(key==='region')marketFilter(bar,key,'消息地區');
    else if(bar.childElementCount>2){
      const name={kind:'選股策略',research:'績效期間',move:'成分異動'}[key];
      if(name)window.deskChoice(bar,key,name,{host:key==='kind'?$('pickHeading'):null});
    }
  }
  let selectedStock=null,selectedPeriod=null;
  const stockHistory=document.querySelector('[data-study=stock]');
  function showPicksV2(data, v2) {
    selectedPeriod=data.period;
    const picksRoot=$('picks');
    const reg=v2.regime||{};
    if(v2.day!==data.day){
      stockHistory.hidden=true;selectedStock=null;picksRoot.textContent='選股與收盤日期不同，暫不顯示。';return;
    }
    const banner=el('details',null,'pbStrip');
    const top=el('summary');
    top.append(el('strong',reg.label||'大盤待確認'),el('span',`總水位 ${reg.exposure_min_pct??'—'}–${reg.exposure_max_pct??'—'}%`));
    banner.append(top);
    if(reg.summary)banner.append(el('p',reg.summary));
    banner.append(el('small',`篩選 ${v2.universe_count??'—'} 檔 · 單筆風險 ≤ ${reg.risk_per_trade_pct??'—'}% · ${reg.stop_mode_label||'—'}`));
    const tabsHost=el('div',null,'pbStrategies');
    picksRoot.replaceChildren(banner,tabsHost);
    const order=Array.isArray(v2.order)&&v2.order.length?v2.order:Object.keys(v2.strategies||{});
    const short={breakout:'突破',pullback:'回測',inst_wave:'法人',growth:'成長',short_mom:'短線'};
    const labels=Object.fromEntries(order.map(k=>[k,short[k]||v2.strategies?.[k]?.name||k]));
    const firstActive=order.find(k=>v2.strategies?.[k]?.items?.length)||order[0];
    tabs(tabsHost,'kind',labels,firstActive,(body,key)=>{
      const group=v2.strategies?.[key]||{},items=group.items;
      selectedStock=null;
      const term=el('div',null,'line pickTerm');
      const hasPeriod=Boolean(items?.length && selectedPeriod?.stocks?.[items[0]?.code]);
      stockHistory.hidden=!hasPeriod;
      term.append(el('small',[group.name,group.term].filter(Boolean).join(' · '),'term'),stockHistory);
      body.append(term);
      if (!Array.isArray(items) || !items.length) {
        body.append(el('p',group.empty_reason||'今日全市場大量股無符合條件標的，建議空手等待。','pickEmpty'));
        return;
      }
      const card=el('article'),pos=el('small',null,'pickPosition');
      pos.setAttribute('aria-live','polite');
      const dots=items.map(()=>el('i'));
      let i=0;
      function show(n) {
        if (n<0 || n>=items.length) return;
        const direction=Math.sign(n-i);
        if (direction && !reduceMotion.matches) {
          card.getAnimations().forEach(animation=>animation.cancel());
          card.animate([{transform:`translate3d(${direction*38}%,0,0) scale(.97)`,opacity:.66},
            {transform:`translate3d(${-direction*1.2}%,0,0)`,opacity:1,offset:.74},{transform:'none'}],
            {duration:390,easing:'cubic-bezier(.2,.78,.26,1)'});
        }
        i=n;const r=items[i];selectedStock=r;
        stockHistory.hidden=!selectedPeriod?.stocks?.[r.code];
        dots.forEach((dot,j)=>dot.classList.toggle('here',j===i));
        pos.replaceChildren(...dots,` ${i+1} / ${items.length}`);
        card.setAttribute('aria-label',`${r.name}，第 ${i+1} 檔，共 ${items.length} 檔`);
        card.replaceChildren();delete card.dataset.pick;
        if (!/^\d{4}$/.test(r.code) || r.trend?.length!==20 || r.trend.at(-1)[0]!==data.day) {
          card.textContent='個股價格未能核對。';return;
        }
        card.dataset.pick=r.code;
        card.classList.add('pbPick');
        const heading=el('div',null,'pbPickTitle');
        const stock=el('a',r.name);stock.href=stockUrl(r.code,'ideas');
        stock.append(el('small',` ${r.code} ›`));
        const name=el('h3');name.append(stock);
        const price=el('strong',num(r.close)),move=el('small',pct(r.day_chg_pct));
        move.dataset.sign=sign(r.day_chg_pct);price.append(move);
        heading.append(name,price);
        const figure=priceFigure(r.trend.map(([d,v])=>({date:d,value:v})),r);
        const directive=window.stockPlaybook?.renderCompactDirective?.(r.action_plan,{figure,trend:r.trend});
        const why=el('details',null,'pbReasons');
        const summary=el('summary','入選依據');summary.append(el('span',`選股 ${num(r.score,0)} 分`));
        why.append(summary);
        if(group.subtitle)why.append(el('p',group.subtitle));
        if(Array.isArray(r.tags)&&r.tags.length)why.append(el('p',r.tags.join(' · ')));
        if(r.action_plan?.headline)why.append(el('p',r.action_plan.headline));
        card.append(heading,figure,directive||el('p','本次無操作劇本。','verdict'),why);
      }
      body.append(card);
      if (items.length>1) {
        body.append(pos);
        window.researchSwipe(card,step=>{
          if(i+step<0 || i+step>=items.length)return false;
          show(i+step);return true;
        });
      }
      show(0);
    });
  }
  function showPicks(data) {
    if (data?.screener_v2?.version==='screener-v2' && data.screener_v2.strategies) {
      return showPicksV2(data, data.screener_v2);
    }
    selectedPeriod=data.period;
    const titles={day:'弱市突破 · 下一交易日盤前觀察',swing:'回測後轉強 · 4～5 日',short:'順勢波段 · 2～4 週',
      mid:'成長與籌碼 · 1～6 個月',long:'現金流與估值 · 1 年以上'};
    tabs($('picks'),'kind',{day:'當沖',swing:'極短線',short:'短期',mid:'中期',long:'長期'},'mid',(body,key)=>{
      const group=data.groups[key],items=group?.items;
      selectedStock=null;
      const term=el('div',null,'line pickTerm');
      stockHistory.hidden=!items?.length;
      term.append(el('small',titles[key],'term'),stockHistory);body.append(term);
      if (!Array.isArray(items) || !items.length) {
        const why=key==='day' && group?.weak===false?'上個月非弱市，不列盤前觀察。':'資料不足或沒有符合條件的股票。';
        body.append(el('p',why));return;
      }
      const card=el('article'),pos=el('small',null,'pickPosition');
      pos.setAttribute('aria-live','polite');
      const dots=items.map(()=>el('i'));
      let i=0;
      function show(n) {
        if (n<0 || n>=items.length) return;
        const direction=Math.sign(n-i);
        if (direction && !reduceMotion.matches) {
          card.getAnimations().forEach(animation=>animation.cancel());
          card.animate([{transform:`translate3d(${direction*38}%,0,0) scale(.97)`,opacity:.66},
            {transform:`translate3d(${-direction*1.2}%,0,0)`,opacity:1,offset:.74},{transform:'none'}],
            {duration:390,easing:'cubic-bezier(.2,.78,.26,1)'});
        }
        i=n;const r=items[i];selectedStock=r;
        dots.forEach((dot,j)=>dot.classList.toggle('here',j===i));
        pos.replaceChildren(...dots,` ${i+1} / ${items.length}`);
        card.setAttribute('aria-label',`${r.name}，第 ${i+1} 檔，共 ${items.length} 檔`);
        card.replaceChildren();delete card.dataset.pick;
        if (!/^\d{4}$/.test(r.code) || r.trend?.length!==20 || r.trend.at(-1)[0]!==data.day ||
            r.trend.at(-1)[1]!==r.close || !r.trend.every(([d,v])=>date(d) && d<=data.day && Number.isFinite(v))) {
          card.textContent='個股價格未能核對。';return;
        }
        card.dataset.pick=r.code;
        const heading=el('div',null,'line');
        const grade={prior:'盤前觀察',pending:'待確認',qualified:'符合條件'}[r.grade];
        const stock=el('a',`${r.name} ${r.code} ›`);stock.href=stockUrl(r.code,'ideas');
        const name=el('h3');name.append(stock);heading.append(name,el('small',grade));
        const line=r.grade==='prior'?'尚未確認盤中突破。':r.wait.length?`等待${r.wait.join('、')}。`:
          key==='long'?'現金流或毛利率轉弱時，重新檢查估值。':`收破 ${num(r.support)}，取消觀察。`;
        const figure=priceFigure(r.trend.map(([date,value])=>({date,value})),r);
        card.append(heading,figure,el('p',line,'verdict'));
      }
      body.append(card);
      if (items.length>1) {
        body.append(pos);
        window.researchSwipe(card,step=>{
          if(i+step<0 || i+step>=items.length)return false;
          show(i+step);return true;
        });
      }
      show(0);
    });
  }
  function stockStudy(body,item) {
    const days=selectedPeriod?.stocks?.[item.code]?.daily;
    const active=days?.filter(r=>isCurrent(r[0]));
    if(!active?.length || active.at(-1)[4]!==item.close){body.textContent='本月尚無完整個股行情。';return;}
    const stamp=active.at(-1)[0];
    const prior=days.findLast(r=>r[0]<monthNow()+'-01');
    const index=selectedPeriod.index.filter(([d])=>d<=stamp);
    const before=index.findLast(([d])=>d<monthNow()+'-01');
    body.replaceChildren(el('small',`${stamp} · 本月至今價格漲跌`));
    if(prior?.[4]>0 && before?.[1]>0 && before[0]===prior[0]){
      const own=100*(item.close/prior[4]-1),base=100*(index.at(-1)[1]/before[1]-1);
      for(const [name,value] of [[`${item.name} ${item.code}`,own],['加權指數',base]]){
        const row=el('div',null,'row'),v=el('b',pct(value));v.dataset.sign=sign(value);
        row.append(el('span',name),v);body.append(row);
      }
      body.append(el('p',`${own>=base?'領先':'落後'}大盤 ${num(Math.abs(own-base))} 個百分點。`,'verdict'));
    }
    const rows=el('div',null,'studyMonths');
    for(const r of active.slice().reverse()){
      const line=el('span',r[0].slice(5));line.append(el('b',num(r[4])));rows.append(line);
    }
    body.append(rows);
  }
  const fundPeriods={'1m':'1 個月','3m':'3 個月','6m':'6 個月','1y':'1 年',ytd:'今年'};
  function returnView(){
    const value=new URLSearchParams(location.search).get('fundView');
    if(!value)return null;
    const url=new URL(location.href);url.searchParams.delete('fundView');
    history.replaceState(history.state,'',url);
    const match=/^(1m|3m|6m|1y|ytd)~(\d{5}A)~(changes|all|exit|new|monthly|shares|weights|history(?:1m|3m|6m|1y|ytd))~(\d{1,3})$/.exec(value);
    if(!match)return null;
    const [,period,code,view,page]=match;
    return {period,code,view,page:Number(page)};
  }
  function constituent(code,fund,view,page=0,cls='row'){
    if(!/^\d{4}$/.test(code))return el('div',null,cls);
    const row=el('a',null,cls);
    if($('ideas').hidden){row.href=stockUrl(code,'market');return row;}
    const period=$('navRanks').querySelector('[data-period][aria-pressed=true]')?.dataset.period||'3m';
    const state=[period,fund,view,page].join('~');
    const target=new URL(stockUrl(code,'ideas'),location.href);target.searchParams.set('fundView',state);
    row.href=target.pathname+target.search+target.hash;
    row.onclick=e=>{
      if(e.defaultPrevented||e.metaKey||e.ctrlKey||e.shiftKey||e.altKey)return;
      const here=new URL(location.href);here.searchParams.set('fundView',state);
      history.replaceState(history.state,'',here);
    };
    return row;
  }
  function fundList(body,items,render,initial,daily=false){
    if(!items.length)return;
    const cards=el('div',null,'fundViewport '+(daily?'holdingRows':'archiveRows'));
    const pages=[],pager=el('div',null,'fundPager');
    items.forEach((item,i)=>{
      if(i%5===0)pages.push(el('div'));
      pages.at(-1).append(render(item,pages.length-1));
    });
    body.append(cards,pager);
    const range=el('input');range.type='range';range.min=0;range.max=pages.length-1;
    const go=window.fundPages(cards,pages,initial,index=>{
      range.value=index;pager.textContent=pages.length>1?`${index+1} / ${pages.length}`:'';
    });
    if(pages.length>1&&daily){
      range.setAttribute('aria-label','持股頁次');range.oninput=()=>go(+range.value);body.append(range);
    }
  }
  function fundChanges(box,focus,code,restore){
    const cutoff=$('ideaDay').textContent;
    if(!isCurrent(cutoff)||!monthlyRanking({FOCUS:focus})||!navAvailableAt(focus.nav,cutoff,focus.checked)){
      box.textContent='本期沒有可核對的持股揭露。';return;
    }
    const select=el('select'),detail=el('div');
    select.setAttribute('aria-label','選擇主動 ETF');
    for(const f of focus.nav.funds){
      if(focus.profiles[f.code]?.day===focus.nav.day)select.add(new Option(`${f.code} ${f.name}`,f.code));
    }
    if(!select.length){box.textContent='本期未取得持股。';return;}
    if(code&&[...select.options].some(o=>o.value===code))select.value=code;
    else if(code){box.textContent='這檔基金尚無可查的月報前十。';return;}
    function rows(view,items,format){
      fundList(detail,items,(h,page)=>{
        const row=constituent(h.code,select.value,view,page),name=el('span',h.name),[prev,change,delta]=format(h);
        name.append(el('small',prev));const value=el('b',change);value.dataset.sign=sign(delta);
        row.append(name,value);return row;
      },restore?.view===view?restore.page:0);
    }
    select.onchange=()=>{
      const p=focus.profiles[select.value],d=p.daily;
      detail.replaceChildren();
      if(date(d?.previous)&&date(d.day)&&d.previous<d.day&&d.day<=cutoff&&isCurrent(d.day)){
        detail.append(el('h3','股數變化'),el('small',`${d.previous} 至 ${d.day} · 申贖調整估計`));
        rows('shares',d.moves.filter(r=>Number.isFinite(r.raw)&&Number.isFinite(r.adjusted)),h=>[
          `原始 ${num(h.raw,0)} 股`,`${num(h.adjusted,0)} 股`,h.adjusted]);
        detail.append(el('small','調整值不是實際買賣股數。'));
      }else detail.append(el('small','無兩日完整持股，以下比較月報。'));
      if(!date(p.previous)||p.previous>=p.day){detail.append(el('p','尚缺可比較的前期月報。'));return;}
      detail.append(el('h3','前十大持股權重'),el('small',`${p.previous} 至 ${p.day}`));
      rows('weights',p.moves.filter(r=>[r.prior,r.weight,r.delta].every(Number.isFinite)),h=>[
        `${num(h.prior)}% → ${num(h.weight)}%`,`${h.delta>0?'+':''}${num(h.delta)} 個百分點`,h.delta]);
      for(const [label,items] of [['新進前十',p.entered],['跌出前十',p.absent]]){
        const group=el('div',items.length?null:'無','archiveGroup');
        for(const h of items){
          const link=constituent(h.code,select.value,'monthly',0,'');link.textContent=h.name;group.append(link);
        }
        detail.append(el('h4',label),group);
      }
      detail.append(el('small','權重受價格影響，跌出前十不等於清倉。'));
    };
    box.replaceChildren(select,detail);select.onchange();restore=null;
  }
  function fundStudy(body,focus,code,initial='3m') {
    if(!monthlyRanking({FOCUS:focus})){body.textContent='本月未取得已核實基金報告。';return;}
    const {nav,profiles}=focus;
    tabs(body,'research',{ '1m':'1 個月','3m':'3 個月','6m':'6 個月','1y':'1 年',ytd:'今年'},initial,(box,k)=>{
      const codes=nav.ranks[k]||[],day=date(nav.asOf?.[k]||nav.day);
      if (!codes.length || !day) {box.textContent='此期間沒有完整排行。';return;}
      const chart=el('div',null,'fundHistory'),detail=el('div');
      box.append(el('small',`${day} · ${nav.frequency==='monthly'?'月榜':'日榜'} · 含息淨值報酬`),chart,detail);
      const ranked=codes.slice(0,5).map(code=>nav.funds.find(f=>f.code===code));
      const top=Math.max(1,...ranked.map(r=>Math.abs(r.returns[k])));
      function show(r) {
        for (const b of chart.children) b.setAttribute('aria-pressed',String(b.dataset.fund===r.code));
        const p=profiles[r.code];detail.replaceChildren();
        if(!p?.latest?.length || !date(p.day) || p.day>day){detail.textContent='本期尚無持股明細。';return;}
        detail.append(el('h3',`${r.name} · 前五大持股`),el('small',p.day));
        for(const h of p.latest.slice(0,5)){
          const row=constituent(h.code,r.code,'history'+k);row.append(el('span',`${h.name} ${h.code}`),el('b',Number.isFinite(h.weight)?`${num(h.weight)}%`:'—'));detail.append(row);
        }
      }
      ranked.forEach((r,i)=>{
        const button=el('button',null,'row'),v=r.returns[k];button.dataset.fund=r.code;
        const text=el('span',r.name);text.append(el('small',r.code));
        const score=el('b',pct(v));score.dataset.sign=sign(v);score.style.setProperty('--share',Math.abs(v)/top);
        button.append(el('span',i+1,'rankMedal'),text,score);button.onclick=()=>show(r);chart.append(button);
      });
      show(ranked.find(r=>r.code===code)||ranked[0]);
    });
  }
  let studyData;
  function studyPack() {
    return studyData ||= read('/api/research-desk/replay').then(p=>{
      if(p.schema!=='research-replay/v1')throw new Error();
      return {layers:p.CHAIN.layers,FOCUS:{checked:p.FOCUS.checked,nav:p.FOCUS.nav,profiles:p.FOCUS.profiles}};
    }).catch(e=>{studyData=null;throw e;});
  }
  function fundFoot(code){
    const foot=el('div',null,'line holdingFoot');
    const monthly=el('button','月報前十 ›','historyLink'),history=el('button','歷史績效 ›','historyLink');
    monthly.onclick=()=>study('monthly',code());history.onclick=()=>study('funds',code());
    foot.append(monthly,history);return foot;
  }
  function dailyPositions(box,report,requested,restore){
    const picker=el('select'),detail=el('div'),foot=fundFoot(()=>picker.value);
    box.classList.add('fundStudy');
    picker.id='holdingFund';picker.setAttribute('aria-label','選擇主動 ETF');
    for(const fund of report.funds)picker.add(new Option(`${fund.code} ${fund.name}`,fund.code));
    if(requested&&!report.funds.some(f=>f.code===requested))picker.add(new Option(`${requested} · 無持股資料`,requested));
    if(requested)picker.value=requested;
    foot.prepend(el('small',`可比 ${report.count}/${report.universe} · ${report.cutoff.slice(5).replace('-','/')} 更新 ${report.current} 檔`));
    const kinds={up:'增加',down:'減少',new:'新進',exit:'退出',same:'不變'};
    const signed=(v,d=0)=>`${v>0?'+':''}${num(v,d)}`;
    picker.onchange=()=>{
      detail.replaceChildren();
      const f=report.funds.find(v=>v.code===picker.value);
      if(!f?.day||!isCurrent(f.day)||f.day>report.cutoff||!date(f.previous)||f.previous>=f.day||!f.items?.length){
        detail.append(el('p','尚缺可比較的兩個交易日持股。'));return;
      }
      const stamp=el('div',null,'holdingStamp');
      stamp.append(el('small',`${f.previous} → ${f.day}`));
      if(f.day!==report.cutoff)stamp.append(el('b','尚未更新'));
      detail.append(stamp);
      const counts=Object.fromEntries(Object.keys(kinds).map(k=>[k,f.items.filter(r=>r.kind===k).length]));
      const changes=f.items.length-counts.same;
      const summary=el('div',null,'holdingCounts');
      for(const k of ['up','down','new','exit']){
        const cell=el('span',kinds[k]),v=el('b',counts[k]);v.dataset.sign=['up','new'].includes(k)?'+':'-';cell.append(v);summary.append(cell);
      }
      detail.append(summary);
      if(!changes)detail.append(el('p','兩日股數沒有變化。'));
      const group=el('div');detail.append(group);
      const initial=restore?.view||(changes?'changes':'all');
      const max=Math.max(1,...f.items.map(h=>Math.max(h.prior,h.weight)));
      tabs(group,'move',{changes:'異動',new:'新進',exit:'退出',all:'全部'},initial,(content,kind)=>{
        const items=f.items.filter(h=>kind==='all'||(kind==='changes'?h.delta!==0:h.kind===kind));
        if(!items.length){content.append(el('p',kind==='changes'?'兩日股數沒有變化。':`本期沒有${kind==='exit'?'退出':'新進'}。`));return;}
        if(kind==='all')items.sort((a,b)=>b.weight-a.weight);
        fundList(content,items,(h,page)=>{
          const row=constituent(h.code,f.code,kind,page,'row positionLink'),title=el('span',h.name),data=el('span');
          const diff=el('b',`${signed(h.delta)} 股`);diff.dataset.sign=sign(h.delta);
          const change=h.before>0&&h.delta!==0?` · ${signed(h.delta/h.before*100,2)}%`:'';
          title.append(el('small',`${h.code} · ${kinds[h.kind]}${change}`));
          data.append(diff,el('small',`權重 ${num(h.prior)}% → ${num(h.weight)}%`));
          const meter=el('span',null,'weightMeter');
          meter.style.setProperty('--now',h.weight/max);meter.style.setProperty('--was',h.prior/max);
          const shares=el('small',`${num(h.before,0)} → ${num(h.shares,0)} 股`);
          if(Number.isFinite(h.adjusted))shares.append(el('span',`申贖調整估計 ${signed(h.adjusted,2)} 股`));
          row.append(title,data,meter,shares);return row;
        },restore?.page||0,true);
      });
      const [name,url]={
        report:['SheenArtem 公開彙整','https://github.com/SheenArtem/TWActiveETFCrawler'],
        supplement:['Crawler_ETF 公開彙整','https://github.com/wangdriver1-lgtm/Crawler_ETF'],
        fubon:['富邦投信資產明細','https://websys.fsit.com.tw/FubonETF/Trade/Assets.aspx?stkId=00405A&ddate='+f.day.replaceAll('-','/')+'&lan=TW']
      }[f.source];
      const source=el('small',null,'holdingSource'),link=el('a',name+' ↗');
      link.href=url;link.target='_blank';link.rel='noopener noreferrer';
      source.append(link,' · 股數差不等於實際買賣。');detail.append(source);
    };
    box.replaceChildren(picker,detail,foot);picker.onchange();restore=null;
  }
  async function study(mode,code,restore) {
    const item=selectedStock,box=el('div',null,'study');
    $('chipTitle').textContent=mode==='stock'?(item?.name||'個股歷史'):'主動 ETF 歷史研究';
    $('chipBody').replaceChildren(box);box.textContent='載入歷史資料…';presentSheet();
    if(mode==='stock'){if(item)stockStudy(box,item);else box.textContent='本期沒有可查詢的個股。';return;}
    if(mode==='changes'){
      $('chipTitle').textContent='每日持股變化';box.textContent='讀取每日持股…';
      const report=await read('/api/research-desk/holdings').catch(()=>null);
      if(!box.isConnected||!sheet.open)return;
      if(report?.funds?.length&&isCurrent(report.cutoff)&&report.cutoff===$('ideaDay').textContent){
        dailyPositions(box,report,code,restore);return;
      }
      box.replaceChildren(el('p','此期每日持股尚未就緒。'),fundFoot(()=>code));return;
    }
    try {
      const pack=await studyPack();
      if(!box.isConnected||!sheet.open)return;
      if(mode==='monthly'){
        $('chipTitle').textContent='月報前十與歷史持股';
        fundChanges(box,pack.FOCUS,code,restore);
      }else fundStudy(box,pack.FOCUS,code,restore?.view.slice(7));
    } catch (_) {studyData=null;box.textContent='歷史資料暫時無法載入。';}
  }
  document.querySelectorAll('[data-study]').forEach(b=>b.onclick=()=>study(b.dataset.study));
  function showNav(nav) {
    const root=$('navRanks'),restore=returnView();
    const keys=Object.keys(fundPeriods),bar=el('div',null,'switch'),cards=el('div',null,'fundViewport');
    function unavailable(body,message){
      const fallback=el('button','查看主動 ETF 明細 ›','historyLink');
      fallback.setAttribute('aria-haspopup','dialog');fallback.onclick=()=>study('changes');
      body.replaceChildren(el('p',message),fallback);
    }
    const pages=keys.map((key,i)=>{
      const b=el('button',fundPeriods[key]);b.dataset.period=key;b.onclick=()=>go(i);bar.append(b);
      const body=el('div'),rows=nav?.ranks?.[key]?.slice(0,5);
      if(!rows?.length){unavailable(body,'這段期間資料未齊，不排名。');return body;}
      const monthly=nav.frequency==='monthly';
      body.append(el('small',`${monthly?'本月取得 · '+nav.day+' 月榜':nav.day+' 日榜'} · 含息淨值報酬`));
      const board=el('div',null,'fundBoard');
      const top=Math.max(1,...rows.map(r=>Math.abs(r.pct)));
      for (const [i,r] of rows.entries()) {
        const row=el('button',null,'row'),name=el('span',r.name),value=el('b',pct(r.pct));
        row.setAttribute('aria-haspopup','dialog');row.onclick=()=>study('changes',r.code);
        value.dataset.sign=sign(r.pct);value.style.setProperty('--share',Math.abs(r.pct)/top);
        name.append(el('small',r.code));row.append(el('span',i+1,'rankMedal'),name,value);board.append(row);
      }
      body.append(board);

      if (monthly && key==='1m') body.append(el('small','月末累計報酬換算'));
      return body;
    });
    let go;
    if(keys.some(k=>nav?.ranks?.[k]?.length)){
      root.replaceChildren(bar,cards);
      window.deskChoice(bar,'period','ETF 排名期間',{host:$('fundHeading')});
      go=window.fundPages(cards,pages,keys.indexOf(restore?.period||'3m'),index=>{
        [...bar.children].forEach((b,i)=>b.setAttribute('aria-pressed',String(i===index)));
        moveSelection(bar.children[index]);
      });
    }else unavailable(root,'主動 ETF 淨值資料尚未就緒。');
    if(restore){
      root.scrollIntoView({block:'center'});
      const mode=restore.view.startsWith('history')?'funds':['monthly','shares','weights'].includes(restore.view)?'monthly':'changes';
      study(mode,restore.code,restore);
    }
  }
  async function ideas(ticket) {
    const picks=$('picks'),ranks=$('navRanks');
    $('pickHeading').querySelector('.deskChoice')?.remove();
    $('fundHeading').querySelector('.deskChoice')?.remove();
    $('ideas').hidden=false;stockHistory.hidden=true;selectedStock=null;selectedPeriod=null;
    status('');picks.textContent=ranks.textContent='讀取中…';
    try {
      const current=()=>Promise.all([marketSource(),snapshot('/api/research-desk/daily')]);
      let [overview,data]=await current();
      if(ticket===generation&&overview.analysis.meta.cutoff_date!==data.day){
        resetOverview();[overview,data]=await current();
      }
      if (ticket!==generation) return;
      const day=date(overview.analysis?.meta?.cutoff_date);
      if (!isCurrent(day) || data.day!==day || data.schema!=='research-daily/v1') throw new Error();
      $('ideaDay').textContent=day;
      const close=overview.analysis.daily?.find(r=>r.date===day)?.close;
      if (data.market?.day===day && Number.isFinite(close) && data.market.index_close===close) showPicks(data.market);
      else picks.textContent='尚無同日選股資料。';
      const nav=data.nav;
      if (navAvailableAt(nav,day)) showNav(nav);
      else if(document.documentElement.hasAttribute('data-snapshot-preview')){
        ranks.textContent='主動 ETF 淨值資料尚未就緒。';
        const archive=await studyPack().then(monthlyRanking).catch(()=>null);
        if(ticket===generation && archive)showNav(archive);
      }else showNav(null);
    } catch (_) {
      if (ticket===generation) {
        picks.textContent='尚無同日選股資料。';ranks.textContent='主動 ETF 榜單尚未就緒。';
      }
    }
  }
  function quoteButton(code) {
    const button=el('button','尚未查價','quote');
    button.dataset.quote='';
    button.onclick=async()=>{
      button.disabled=true;button.textContent='查詢中…';
      try {
        const value=await read(`/api/stocks/${encodeURIComponent(code)}/analysis`);
        const price=value?.quote?.close,day=date(value?.as_of);
        button.textContent=value.code===code && isCurrent(day) && Number.isFinite(price) ? `${day} 收盤 ${num(price)}` : '缺報價';
      } catch (error) {
        button.textContent=error.status===404?'缺報價':'查詢失敗 · 重試';
      } finally { button.disabled=false; }
    };
    return button;
  }
  const advanced=$('advanced'),management=$('advancedBody');
  let revision=0,stopQuotes;
  function clearManagement(){
    stopQuotes?.();stopQuotes=null;
    ++revision;advanced.hidden=true;advanced.ontoggle=null;advanced.open=false;management.replaceChildren();
  }
  async function updateAccount(path,body,method='POST'){
    const result=await fetch(path,{method,credentials:'same-origin',redirect:'error',cache:'no-store',
      headers:{'content-type':'application/json'},body:JSON.stringify(body)});
    if(!result.ok)throw new Error();
    return result.status===204?null:result.json();
  }
  function cashForm(level,active,reload){
    const {current,advice,adjustment}=level;
    const form=el('form'),label=el('label','計入總資金的現金（元）'),input=el('input');
    Object.assign(input,{name:'amount_twd',type:'number',inputMode:'numeric',min:'0',max:'1000000000000',step:'1',required:true,
      autocomplete:'off',value:current.cash_twd??''});
    const save=el('button','更新現金'),notice=el('small',current.cash_warning||'');
    notice.setAttribute('role','status');label.append(input);form.append(label,save);
    const card=el('div',null,'levelSummary');
    const ratio=v=>Number.isFinite(v)?`${num(v)}%`:'—';
    card.append(el('h3','股票水位'),el('strong',current.complete?ratio(current.level):'—'));
    if(Number.isFinite(current.total_assets))card.append(el('small',`總資金 ${num(current.total_assets)} 元`));
    if(!current.complete)card.append(el('p',current.warning||'現金或報價未齊，暫不計算。'));
    if(current.missing_price_codes?.length)card.append(el('small',`缺報價：${current.missing_price_codes.join('、')}`));
    if(advice&&isCurrent(advice.data_date)){
      card.append(el('p',`${advice.data_date} 建議水位 ${ratio(advice.recommended_level)}`));
      if(advice.warning)card.append(el('small',advice.warning));
      if(current.complete&&adjustment&&Number.isFinite(adjustment.percentage_points)&&Number.isFinite(adjustment.amount_twd)){
        const direction=adjustment.percentage_points>0?'增加':'減少';
        card.append(el('p',adjustment.within_tolerance?'在容忍範圍內，無需調整。':`差 ${num(adjustment.percentage_points)} 個百分點 · ${direction}約 ${num(adjustment.amount_twd)} 元`));
      }
    }else card.append(el('small',level.warning||'本月尚無水位建議。'));
    form.onsubmit=async e=>{
      e.preventDefault();const amount=input.valueAsNumber;
      if(form.inert||!active()||!Number.isSafeInteger(amount)||amount<0||amount>1e12)return;
      form.inert=true;notice.textContent='更新中…';
      try{
        const receipt=await updateAccount('/api/holdings/cash',{amount_twd:amount});
        if(!receipt?.version||receipt.amount_twd!==amount)throw new Error();
        if(active())await reload();
      }catch{if(active())notice.textContent='更新未確認，請重新讀取後核對。';}
      finally{form.inert=false;}
    };
    management.append(card,form,notice);
  }
  function watchControls(items,watch,active,reload){
    const names=[...new Set(items.map(r=>r.group).filter(Boolean))];
    if(names.length){
      const section=el('details'),note=el('small');section.append(el('summary','管理自選分組'));
      for(const from of names){
        const form=el('form'),label=el('label',`${from} · ${items.filter(r=>r.group===from).length} 檔`),input=el('input');
        Object.assign(input,{value:from,required:true,maxLength:12,autocomplete:'off'});label.append(input);
        form.append(label,el('button','改名'));section.append(form);
        form.onsubmit=async e=>{
          e.preventDefault();const to=input.value.trim();
          if(!to||from===to||section.inert||!active())return;
          if(names.includes(to)&&!confirm(`將「${from}」全部併入「${to}」？`))return;
          section.inert=true;
          try{await updateAccount('/api/watchlist/groups',{from,to});if(active())render();}
          catch{if(active())note.textContent='分組變更未確認，請先核對分組。';}
          finally{section.inert=false;}
        };
      }
      section.append(note);management.append(section);
    }
    if(!watch?.available)return;
    const current=new Set(watch.items.map(r=>r.code));
    const list=el('div',null,'watchControls'),notice=el('small');notice.setAttribute('role','status');
    list.append(el('h3',`關注 ${current.size}／${watch.limit}`),notice);
    for(const item of items){
      const label=el('label',`${item.name} · ${item.code}`),input=el('input');input.type='checkbox';
      input.checked=current.has(item.code);
      input.disabled=!input.checked&&(watch.unwatchable?.includes(item.code)||current.size>=watch.limit);
      input.onchange=async()=>{
        if(list.inert||!active())return;
        const wanted=input.checked;list.inert=true;
        try{
          const result=await updateAccount('/api/watch/'+encodeURIComponent(item.code),{},wanted?'POST':'DELETE');
          if(wanted&&!result?.watching)throw new Error();
          if(active())await reload();
        }catch{
          input.checked=!wanted;
          if(active())notice.textContent='關注變更未確認，請重新讀取。';
        }finally{list.inert=false;}
      };
      label.append(input);list.append(label);
    }
    management.append(list);
  }
  function manage(ticket,held,items){
    advanced.hidden=false;
    advanced.ontoggle=async function load(){
      const id=++revision,active=()=>ticket===generation&&id===revision&&advanced.open;
      management.replaceChildren();if(!active())return;
      management.textContent='讀取管理設定…';
      const [level,watchlist,watch]=await Promise.allSettled([
        held&&levelEnabled?read('/api/holdings/level'):null,
        held?read('/api/watchlist'):{items},notifyEnabled?read('/api/watch'):null
      ]);
      if(!active())return;
      management.replaceChildren();
      if(level.value?.current)cashForm(level.value,active,load);
      if(held&&items.length){
        const costs=el('details');costs.append(el('summary','持股成本明細'));
        for(const item of items){
          const line=el('div',null,'line');line.append(el('span',item.name),el('b',num(item.cost_basis??item.total_cost_twd)));costs.append(line);
        }
        management.append(costs);
      }
      if(watchlist.value?.items?.length)watchControls(watchlist.value.items,watch.value,active,load);
      if([level,watchlist,watch].some(r=>r.status==='rejected'))management.append(el('p','部分設定讀取失敗，請收合後重試。'));
      if(!management.childElementCount)management.append(el('p','加入自選並設定分組後，即可在此管理。'));
    };
  }
  async function positions(ticket) {
    const held=list==='holdings';pressed('list',list);
    const box=$('positions');box.replaceChildren();$('portfolio').hidden=false;
    const {items}=await read(held?'/api/holdings':'/api/watchlist');
    if (ticket!==generation) return;
    if (!Array.isArray(items)) throw new Error();
    manage(ticket,held,items);
    function edit(item){
      window.editPosition(list,items,item,()=>{if(ticket===generation)render();});
    }
    $('newPosition').textContent=held?'新增庫存':'新增自選';
    $('newPosition').disabled=false;$('newPosition').onclick=()=>edit(null);
    if (!items.length) box.append(el('p',held?'尚未建立持股。':'尚未加入自選股。'));
    const usable=r=>isCurrent(r.price_as_of?.slice(0,10))&&!r.price_stale&&r.price_session!=='close_pending'&&
      [r.latest_price,r.market_value,r.cost_basis,r.unrealized_pnl].every(Number.isFinite);
    const cells=[],summary=el('div',null,'positionTotals');
    function paint(items){
      if(ticket!==generation)return;
      summary.replaceChildren();
      const complete=items.every(usable)&&new Set(items.map(r=>r.price_as_of?.slice(0,10))).size===1;
      if(complete){
        for(const [key,title] of [['market_value','總市值'],['cost_basis','總成本'],['unrealized_pnl','未實現損益']]){
          const total=items.reduce((sum,r)=>sum+r[key],0),cell=el('span',title),value=el('b',num(total));
          if(key==='unrealized_pnl')value.dataset.sign=sign(total);
          cell.append(value);summary.append(cell);
        }
      }else summary.append(el('small','報價未齊或日期不同，暫不合計。'));
      items.forEach((item,i)=>{
        const {detail,value}=cells[i];
        const current=isCurrent(item.price_as_of?.slice(0,10));
        const live=item.price_session==='live',ref=item.price_session==='reference';
        const stamp=live?`盤中 ${item.time}`:ref?'參考價':item.price_stale?'舊報價':item.price_session==='close_pending'?'待收盤確認':'';
        const quoted=current&&Number.isFinite(item.latest_price);
        detail.replaceChildren(el('b',quoted?num(item.latest_price):'—'));
        if(quoted){
          const gain=el('span',pct(item.return_pct));gain.dataset.sign=sign(item.return_pct);
          detail.append(gain);
        }
        detail.append(el('small',quoted?[stamp,live?'':item.time||item.price_as_of].filter(Boolean).join(' '):'本月未報價'));
        value.hidden=!usable(item)&&!(ref&&current&&[item.market_value,item.unrealized_pnl].every(Number.isFinite));
        value.textContent=value.hidden?'':`${ref?'參考':''}市值 ${num(item.market_value)} · 損益 ${num(item.unrealized_pnl)}`;
      });
    }
    if(held&&items.length)box.append(summary);
    for (const item of items) {
      const entry=el('div',null,'positionEntry'),button=el('button','編輯');
      button.dataset.editPosition='';button.setAttribute('aria-label','編輯 '+item.name);
      button.onclick=()=>edit(item);box.append(entry);
      const link=el('a',null,'row'),name=el('span',`${item.name}　${item.code}`);
      if (/^[0-9A-Z]{4,12}$/.test(item.code)) link.href=stockUrl(item.code,'portfolio');
      const detail=el('span');
      if (held) {
        name.append(el('small',item.kind==='fund'?`${num(item.shares,4)} 單位 · 台幣總成本 ${num(item.total_cost_twd)}`:`${num(item.shares,0)} 股 · 均價 ${num(item.average_cost)}`));
        const value=el('small');name.append(value);cells.push({detail,value});
        if(item.note)name.append(el('small',item.note));
        link.append(name,detail);entry.append(link,button);
      } else {
        const term={short:'短期',long:'長期'}[item.horizon];
        name.append(el('small',[item.group||item.market,term].filter(Boolean).join(' · ')));
        link.className='';link.append(name);
        const row=el('div',null,'row');
        row.append(link,link.href?quoteButton(item.code):el('small','缺報價'));
        entry.append(row,button);
      }
    }
    if(held&&items.length){paint(items);stopQuotes=window.watchPositions(items,paint);}
    status('');
  }
  document.querySelectorAll('[data-lens]').forEach(b=>b.onclick=()=>showLens(b.dataset.lens));
  document.querySelectorAll('[data-list]').forEach(b=>b.onclick=()=>{if(list!==b.dataset.list){list=b.dataset.list;render();}});
  let atlasLoading,atlasView;
  async function mountAtlas(){
    const host=$('atlas'),root=host.shadowRoot||host.attachShadow({mode:'open'});
    const base='/v2/replay/';
    const response=await fetch(base,{credentials:'same-origin',cache:'no-store',redirect:'error'});
    if(!response.ok)throw new Error();
    const page=new DOMParser().parseFromString(await response.text(),'text/html');
    if(!page.getElementById('cv')||!page.getElementById('dock'))throw new Error();
    function asset(selector,attr,name){
      const path=page.querySelector(selector)?.getAttribute(attr);
      if(path!==name&&!path?.startsWith(name+'?v='))throw new Error();
      return base+path;
    }
    const script=asset('script[src^="app.js"]','src','app.js');
    const css=asset('link[rel="stylesheet"]','href','style.css');
    page.body.querySelectorAll('script').forEach(node=>node.remove());
    const link=el('link');link.rel='stylesheet';link.href=css;
    const loaded=new Promise((resolve,reject)=>{link.onload=resolve;link.onerror=reject;});
    root.replaceChildren(link,...page.body.children);
    await Promise.all([loaded,import(script)]);
    return window.mountResearchAtlas(host,snapshot);
  }
  async function atlas(ticket){
    const host=$('atlas');
    host.dataset.palette=document.documentElement.dataset.palette;
    host.dataset.theme='light';host.dataset.motion=document.documentElement.dataset.motion;
    host.hidden=false;
    try{
      atlasLoading??=mountAtlas();
      atlasView=await atlasLoading;
      if(ticket!==generation)return;
      status('');atlasView.open();
    }catch{
      atlasLoading=null;
      if(ticket!==generation)return;
      host.hidden=true;status('本月產業鏈資料尚未就緒。');$('title').parentNode.hidden=false;
    }
  }
  async function settings(ticket){
    $('settings').hidden=false;status('');
    $('accountNote').textContent='';$('accessLevel').textContent='確認中';
    for(const id of ['accountLink','notifyLink','portfolioLink'])$(id).hidden=true;
    const health=$('health');health.textContent='讀取中…';
    const preview=location.protocol==='http:'&&['18771','18782'].includes(location.port);
    const [account,report,summary]=await Promise.allSettled([preview?null:read('/api/me'),preview?null:read('/api/settings/data-health'),marketSource()]);
    if(ticket!==generation)return;
    const owner=account.value?.owner===true;
    $('accessLevel').textContent=preview?'本機預覽':owner?'站主':account.value?'已登入':'無法確認';
    $('accountLink').hidden=!owner;$('notifyLink').hidden=!owner||!notifyEnabled;
    $('portfolioLink').hidden=!account.value;
    $('accountNote').textContent=preview?'預覽未連接正式帳戶或到價推播。':owner&&notifyEnabled?'管理與到價通知沿用經典版。':'此環境未開放到價推播。';
    health.replaceChildren();
    const row=(name,text)=>{
      const item=el('div',null,'settingRow');item.append(el('span',name),el('b',text));health.append(item);
    };
    row('市場資料日',summary.value?.analysis?.meta?.cutoff_date||'本月尚未就緒');
    const states={ok:'正常',late:'延遲',failed:'停止更新',degraded:'部分異常',error:'無法檢查'};
    const items=report.value?.available&&Array.isArray(report.value.items)?report.value.items:[];
    for(const item of items){
      if(!item?.label||!Object.hasOwn(states,item.state))continue;
      const time=Date.parse(item.last_ok_at);
      const last=Number.isFinite(time)?new Date(time+28800000).toISOString().slice(5,16).replace('T',' ')+' · ':'';
      row(item.label,last+states[item.state]);
    }
    if(!items.length)health.append(el('small','暫無各來源更新狀態。'));
  }
  const currentSection=()=>Object.hasOwn(sections,location.hash.slice(1))?location.hash.slice(1):'market';
  let previewSection=null;
  const nav=document.querySelector('nav[data-desk-nav]');
  const handle=$('deskHandle'),mobile=matchMedia('(max-width:959px)');
  let restTimer,scrollAnchor=0;
  const canFold=()=>mobile.matches&&!nav.hidden&&!document.hidden&&!nav.matches('.tracking,:has(:focus-visible)');
  function armNav(){
    clearTimeout(restTimer);
    if(canFold())restTimer=setTimeout(foldNav,4000);
  }
  function foldNav(){
    if(!canFold())return;
    const active=nav.querySelector('[aria-current=page]');
    if(!active)return;
    clearTimeout(restTimer);
    handle.replaceChildren(active.querySelector('svg').cloneNode(true),active.textContent);
    handle.setAttribute('aria-label','展開主導覽，目前在'+active.textContent);
    handle.hidden=false;nav.hidden=true;
  }
  function expandNav(){
    nav.hidden=false;handle.hidden=true;
    scrollAnchor=Math.max(0,scrollY);armNav();
  }
  handle.onclick=e=>{
    expandNav();
    if(e.detail===0)nav.querySelector('[aria-current=page]')?.focus({preventScroll:true});
  };
  nav.addEventListener('focusin',armNav);
  nav.addEventListener('focusout',()=>queueMicrotask(armNav));
  mobile.addEventListener('change',expandNav);
  window.addEventListener('scroll',()=>{
    if(!mobile.matches||nav.classList.contains('tracking')||document.hidden)return;
    const y=Math.max(0,Math.min(scrollY,document.documentElement.scrollHeight-innerHeight));
    if(nav.hidden){
      scrollAnchor=Math.max(scrollAnchor,y);
      if(y<=1||scrollAnchor-y>=18)expandNav();
    }else{
      scrollAnchor=Math.min(scrollAnchor,y);
      if(y-scrollAnchor>=36){scrollAnchor=y;foldNav();}
    }
  },{passive:true});
  document.addEventListener('visibilitychange',armNav);
  nav.onpreview=a=>{
    const next=a.hash.slice(1);
    moveSelection(a);
    if(next===(previewSection||currentSection()))return;
    previewSection=next;render();
  };
  nav.oncommit=a=>{
    armNav();
    const last=previewSection;previewSection=null;
    if(!a){render();return;}
    if(last===a.hash.slice(1)){
      if(location.hash!==a.hash)history.pushState(null,'',a.hash);
    } else if(currentSection()!==a.hash.slice(1))location.hash=a.hash;
  };
  async function render() {
    if (!enabled) return;
    const section = previewSection || currentSection();
    if(sheet.open)sheet.close();
    window.marketChart.reset();clearManagement();
    const ticket=++generation;
    model=null;
    if(section!=='atlas'&&!$('atlas').hidden)atlasView?.leave();
    for(const key of Object.keys(sections))$(key).hidden=true;
    $('title').parentNode.hidden=section==='atlas';
    document.body.dataset.section=section;
    $('newPosition').disabled=true;$('newPosition').onclick=null;
    $('positions').replaceChildren();$('panel').replaceChildren();$('ideaDay').textContent='';
    status('讀取中…');
    $('title').textContent=sections[section];
    $('title').append(el('small',monthNow().replace('-', ' / '),'activeMonth'));
    for (const a of document.querySelectorAll('nav a')) {
      if (a.getAttribute('href') === '#' + section) {a.setAttribute('aria-current','page');moveSelection(a);}
      else a.removeAttribute('aria-current');
    }
    window.scrollTo(0,0);
    expandNav();
    try {
      if (section==='atlas')return await atlas(ticket);
      if (section==='settings')return await settings(ticket);
      if (section==='ideas') return await ideas(ticket);
      if (section==='market') await market(ticket);
      else await positions(ticket);
    } catch (e) {
      if(ticket!==generation)return;
      status(e.message==='outside-month'?'本月收盤資料尚未就緒。':section==='market'?'無法取得本月完整收盤資料。':'帳戶清單讀取失敗，稍後自動重試。');
      setTimeout(()=>{if(ticket===generation&&!document.hidden)render();},30000);
    }
  }
  window.addEventListener('pagehide',()=>{
    clearManagement();generation++;model=null;$('newPosition').disabled=true;$('newPosition').onclick=null;
    $('positions').replaceChildren();$('panel').replaceChildren();
  });
  window.addEventListener('pageshow',e=>{if(e.persisted)location.reload();});
  setInterval(updateDesk,300000);
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden)resetOverview();
    else if((currentSection()==='portfolio'&&$('newPosition').disabled)||(currentSection()==='market'&&!model))render();
    else updateDesk();
  });
  window.addEventListener('pagehide',resetOverview);
  window.addEventListener('hashchange',render);
  init();
})();
