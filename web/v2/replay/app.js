// Historical research stays in memory and never modifies the account portfolio.
(async () => {
'use strict';
async function readPrivate(url) {
  const response=await fetch(url,{signal:stockPage?.signal,credentials:'same-origin',cache:'no-store',redirect:'error',headers:{Accept:'application/json'}});
  if(!response.ok){
    if(response.status===404&&url.endsWith('/analysis')){
      const error=await response.json();
      if(error.error==='outside-universe')return {outside:true};
    }
    throw new Error();
  }
  return response.json();
}
const embedded=!!document.getElementById('atlas');
const accountStock=!embedded&&/^\/v2\/stock(?:\.html)?$/.test(location.pathname);
const stockPage=accountStock?new AbortController():null;
if(stockPage){
  window.addEventListener('pagehide',()=>stockPage.abort(),{once:true});
  window.addEventListener('pageshow',event=>{if(event.persisted)location.reload();});
}
if(location.pathname.startsWith('/v2/replay/')&&new URLSearchParams(location.search).get('research')!=='1'){
  const destination={'#watch':'portfolio','#market':'market','#today':'market','#ideas':'ideas','#funds':'ideas'}[location.hash]||'atlas';
  location.replace('/v2/#'+destination);return;
}
const requested=accountStock?new URLSearchParams(location.search).get('code'):null;
const fundView=new URLSearchParams(location.search).get('fundView');
const deskHome=accountStock&&location.hash==='#ideas'&&/^[a-z0-9]{2,3}~\d{5}A~[a-z0-9]{2,10}~\d{1,3}$/.test(fundView)
  ? '/v2/?fundView='+encodeURIComponent(fundView) : '/v2/';
let departure;
if(deskHome!=='/v2/')window.navigation?.addEventListener('navigate',event=>{
  if(!event.destination.sameDocument&&event.downloadRequest==null&&!event.defaultPrevented)departure=event.signal;
});
const listed=/^[0-9A-Z]{4,12}$/.test(requested||'');
const analysis=listed?readPrivate(`/api/stocks/${requested}/analysis`).catch(()=>null):null;
if(accountStock)document.getElementById('loadMessage').textContent='讀取個股行情…';
const number = (v,d=1) => v == null ? '—' : v.toLocaleString('en-US',{maximumFractionDigits:d,minimumFractionDigits:d});
const signed = (v,unit='%') => v==null?'—':`${v>0?'+':''}${number(v)}${unit}`;
const dir=v=>v>0?'pos':v<0?'neg':'';
const fmtPrice=v=>v==null?'—':number(v,Number.isInteger(v)?0:2);
const note=s=>`<p class="note">${s}</p>`;
function netText(v,unit=' 億'){
  if(v==null)return '—';
  const sign=v>0?'+':v<0?'-':'';
  const magnitude=Math.abs(v);
  if(unit==='股')return sign+number(magnitude,0);
  return sign+(magnitude && magnitude<.005?'<0.01':number(magnitude,2))+unit;
}
function priceChart(rows,compact,bars=false,daily=true){
  if(rows.length<2)return note('此期間走勢資料不足');
  const w=compact?350:Math.max(272,Math.min(innerWidth-44,545)),h=compact?80:178;
  const hi=Math.max(...rows.map(r=>r[2])),lo=Math.min(...rows.map(r=>r[3]));
  const x=i=>5+(w-(compact?12:60))*i/(rows.length-1),y=v=>9+(hi-v)/(hi-lo||1)*(h-24);
  const band=window.researchPeriod.density(rows.map(r=>({close:r[4],volume:r[5]})));
  let marks=band?`<rect data-density="volume" x="5" width="${w-(compact?12:60)}" y="${y(band.high)}" height="${Math.max(3,y(band.low)-y(band.high))}" fill="${bars?'#b0884e':'#d49629'}" opacity="${bars ? .09 : .26}"/>`:'';
  if(!compact){
    for(const price of [hi,(hi+lo)/2,lo])marks+=`<path d="M3 ${y(price)}H${w-50}" stroke="var(--line)" ${bars?'stroke-dasharray="2 4"':''}/><text x="${w-1}" y="${y(price)+4}" text-anchor="end">${number(price,1)}</text>`;
    for(const i of [0,Math.floor(rows.length/2),rows.length-1])marks+=`<text x="${x(i)}" text-anchor="${i===0?'start':i===rows.length-1?'end':'middle'}" y="${h+6}">${daily?rows[i][0].slice(5):rows[i][0].slice(0,7)}</text>`;
  }
  if(bars){
    const pen=window.researchInk,colors=pen.colors;
    rows.forEach(([,o,h,l,c],i)=>{
      const locked=h===l,rise=c===o?!(c<rows[i-1]?.[4]):c>o;
      const height=locked?3:Math.max(1,Math.abs(y(c)-y(o))),top=locked?y(c)-1.5:y(Math.max(o,c));
      const {width,hollow,stroke}=pen.candle(x(1)-x(0),o,c,locked,height);
      const color=rise?colors.up:colors.down,cx=x(i);
      marks+=`<path d="M${cx} ${y(h)}V${top}M${cx} ${top+height}V${y(l)}" stroke="${color}" stroke-width="1.1"/><rect x="${cx-(width-stroke)/2}" width="${width-stroke}" y="${top+stroke/2}" height="${height-stroke}" rx="${hollow ? .8 : .6}" fill="${hollow?(colors.paper||'var(--panel)'):color}" stroke="${color}" stroke-width="${stroke}"/>`;
    });
  }else{
    const line=rows.map((r,i)=>`${i?'L':'M'}${x(i)} ${y(r[4])}`).join(' ');
    marks+=`<path d="${line}" fill="none" stroke="var(--accent)" stroke-width="2.2" stroke-linejoin="round"/><circle cx="${x(rows.length-1)}" cy="${y(rows.at(-1)[4])}" r="4" fill="var(--accent)"/>`;
  }
  return `<svg class="${compact?'quickline':'chart'}" role="img" aria-label="${rows[0][0]} 至 ${rows.at(-1)[0]} ${bars?'日 K':'收盤價'}" viewBox="0 0 ${w} ${h+(compact?0:12)}" preserveAspectRatio="${compact?'none':'xMidYMid meet'}" font-size="11" fill="var(--dim)">${marks}<line id="${compact?'miniCursor':'cursor'}" y1="0" y2="${h-10}" stroke="var(--dim)" visibility="hidden"/></svg>`;
}
let watchRequest=0;
async function watchState(code){
  const button=document.getElementById('follow');
  const id=++watchRequest;
  button.disabled=true;button.textContent='確認自選…';
  try{
    const {items}=await readPrivate('/api/watchlist');
    if(id!==watchRequest)return;
    const saved=items.some(item=>item.code===code);
    button.textContent=saved?'已自選':'加入自選';button.disabled=saved;
  }catch{
    if(id===watchRequest) {button.textContent='重查自選';button.disabled=false;}
  }
}
async function addWatch(code){
  const button=document.getElementById('follow');
  if(button.disabled)return;
  if(button.textContent==='重查自選')return watchState(code);
  const id=++watchRequest;
  button.disabled=true;button.textContent='儲存中…';
  try{
    const response=await fetch('/api/watchlist',{method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',
      headers:{'content-type':'application/json'},body:JSON.stringify({code})});
    if(!response.ok||(await response.json()).code!==code)throw new Error();
    if(id===watchRequest)watchState(code);
  }catch{
    if(id===watchRequest){button.textContent='重查自選';button.disabled=false;}
  }
};
function gestureAxis(start,e){
  const x=Math.abs(e.clientX-start.x0),y=Math.abs(e.clientY-start.y0);
  if(!start.axis && Math.hypot(x,y)>8)start.axis=y>x?'y':'x';
  return start.axis;
}
function bindDrag(lift,book,hideBook,expand){
  let drag=null;
  lift.onpointerdown=e=>{
    if(!e.isPrimary || e.button || e.target.closest('button') || !e.target.closest('#grip,#brief'))return;
    drag={x0:e.clientX,y0:e.clientY,id:e.pointerId};lift.setPointerCapture(e.pointerId);
  };
  lift.onpointermove=e=>{
    if(drag?.id!==e.pointerId || gestureAxis(drag,e)!=='y')return;
    const dy=e.clientY-drag.y0;
    book.classList.add('drag');lift.style.transform=`translateY(${dy<0?dy*.17:dy*.72}px)`;
  };
  function endDrag(e){
    if(drag?.id!==e.pointerId)return;
    const start=drag;drag=null;book.classList.remove('drag');lift.style.transform='';
    if(e.type!=='pointerup'||gestureAxis(start,e)!=='y')return;
    const dy=e.clientY-start.y0;
    if(Math.abs(e.clientX-start.x0)>=Math.abs(dy))return;
    if(dy>48)hideBook();else if(dy< -36 && !book.classList.contains('full'))expand();
  }
  lift.onpointerup=lift.onpointercancel=endDrag;
  lift.onlostpointercapture=e=>{if(e.target===lift)endDrag(e);};
}
let quickOpen=false;
if(embedded){window.mountResearchAtlas=mount;return;}
await mount();
async function mount(host,readSnapshot=readPrivate){
try {
  const releaseRequest=readSnapshot('/api/research-desk/daily');
  if(listed){
    const [data,release]=await Promise.all([analysis,releaseRequest]);
    if(stockPage.signal.aborted)return;
    const record=release.market?.period?.stocks?.[requested];
    if(!record||data?.outside||data?.qa?.blocking||(data&&data.code!==requested))return singleStock(data);
    if(data?.code===requested&&window.researchPeriod.isCurrent(data.as_of)&&data.as_of>release.day)return singleStock(data);
    if(canPreview(release,record,data))await previewStock(release.day,record,data);
    else if(deskHome!=='/v2/'){
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    }
    // WebKit can reject new reads between navigate and pagehide. A cancelled navigation resumes them.
    while(departure&&!departure.aborted&&!stockPage.signal.aborted){
      await new Promise(resolve=>{
        departure.addEventListener('abort',resolve,{once:true});
        stockPage.signal.addEventListener('abort',resolve,{once:true});
      });
    }
    if(stockPage.signal.aborted)return;
  }
  const [release,overview,pack]=await Promise.all([releaseRequest,readSnapshot('/api/market/overview'),readPrivate('/api/research-desk/replay')]);
  if(!window.researchPeriod.isCurrent(release.day))throw new Error('month');
  if(pack.schema!=='research-replay/v1')throw new Error();
  applyCurrentMonth(pack,release,overview);
  if(host)return boot(pack,host.shadowRoot,host);
  document.body.dataset.ready='true';
  boot(pack,document,document.documentElement);
  try { window.researchVersion.enter(); } catch (_) { /* 儲存停用不影響研究回放 */ }
  document.getElementById('loadMessage').hidden=true;
  if(!stockPage)window.addEventListener('pageshow',event=>{if(event.persisted)location.reload();});
} catch (error) {
  if(stockPage?.signal.aborted)return;
  if(host)throw error;
  if(quickOpen){
    const more=document.getElementById('more');more.disabled=false;more.textContent='重試深入研究';
    more.onclick=()=>location.reload();return;
  }
  if(listed)return singleStock(await analysis);
  delete document.body.dataset.ready;
  document.getElementById('loadMessage').textContent='本月研究資料尚未齊備，請稍後再查看。';
}

}

function el(tag,cls,text){
  const n=document.createElement(tag);
  if(cls)n.className=cls;
  if(text!=null)n.textContent=text;
  return n;
}
function eventList(host,items,render){
  const append=rows=>host.append(...rows.map(render));
  append(items.slice(0,5));
  if(items.length<=5)return;
  const more=el('button','eventMore',`更多（共 ${items.length} 則）`);
  more.onclick=()=>{more.remove();append(items.slice(5));};
  host.append(more);
}
function eventCard(item){
  const card=el('article','studyCard stockEvent');
  card.append(el('small','',`${item.when}　${item.source}`));
  if(item.mark){
    const {tone,impact,kind}=item.mark;
    const label={earnings:'財報營收',guidance:'法說',deal:'訂單合作',policy:'政策',rating:'法人評等',incident:'異常事件'}[kind];
    const strength={3:'影響大',2:'影響中',1:'影響小'}[impact];
    const tag=el('b','stockTone',[{up:'利多',down:'利空',flat:'中性'}[tone],label,strength].filter(Boolean).join(' · '));
    tag.dataset.dir=tone==='up'?'pos':tone==='down'?'neg':'';
    if(tag.textContent)card.prepend(tag);
  }
  if(item.notice){
    const details=el('details'),summary=el('summary','',item.title);
    details.append(summary);
    if(item.summary)details.append(el('p','',item.summary));
    if(item.meta)details.append(el('p','eventMeta',item.meta));
    card.append(details);
  }else{
    const title=el('h3','',item.title);
    if(typeof item.link==='string'&&/^https:\/\//i.test(item.link)){
      const link=el('a','',item.title);link.href=item.link;link.target='_blank';link.rel='noopener noreferrer';
      title.replaceChildren(link);
    }
    card.append(title);
    if(item.mark?.reason&&item.summary!==item.mark.reason)card.append(el('p','eventReason',item.mark.reason));
    if(item.summary)card.append(el('p','',item.summary));
  }
  return card;
}
function stockNews(code,host,{active,sector:industry,notices:archive=[],q,day,signed}){
  const stamp=window.researchPeriod.taipeiDay(),month=stamp.slice(0,7);
  const sector=el('div','eventIndustry'),notices=el('section'),press=el('section');
  const endpoint=`/api/stocks/${encodeURIComponent(code)}/`;
  const dateText=ts=>new Date(ts+28800000).toISOString().slice(0,16).replace('T',' ');
  const inMonth=day=>typeof day==='string'&&day.startsWith(month+'-')&&day<=stamp;
  sector.textContent=q?.sector?`產業　${q.sector}`:industry||'';
  host.replaceChildren(sector,notices,press);
  if(day)(code===requested?analysis:readPrivate(endpoint+'analysis')).then(data=>{
    if(active()&&data?.code===code&&data.as_of===day&&!data.qa?.blocking&&data.facts?.industry&&
       (!data.facts.data_date||data.facts.data_date<=data.as_of))sector.textContent=`產業　${data.facts.industry}`;
  }).catch(()=>{});
  for(const [path,section,label] of [['announcements',notices,'公司公告'],['headlines',press,'個股新聞']]){
    section.append(el('h3','',label),el('small','','讀取中…'));
    readPrivate(endpoint+path).then(data=>{
      if(!active())return;
      section.lastChild.remove();
      if(data.available===false){section.append(el('small','','此來源尚未開放'));return;}
      if(data.code!==code||!Array.isArray(data.items))throw new Error();
      const rows=[],seen=new Set(),announcement=path==='announcements';
      function add(item){
        if(!inMonth(item.when.slice(0,10))||typeof item.title!=='string'||!item.title.trim())return;
        const key=item.when.slice(0,10)+item.title.trim();
        if(!seen.has(key)){seen.add(key);rows.push(item);}
      }
      for(const r of data.items){
        if(!r||r.code&&r.code!==code)continue;
        if(announcement){
          if(!inMonth(r.date))continue;
          const time=r.time||'00:00',ts=Date.parse(`${r.date}T${time}+08:00`);
          if(!Number.isFinite(ts)||ts>Date.now())continue;
          const meta=[r.clause,r.fact_date&&`事實發生日 ${r.fact_date}`].filter(Boolean).join(' · ');
          add({when:r.time?dateText(ts):r.date,title:r.subject,source:label,notice:!!(r.body||meta),summary:r.body,meta});
        }else{
          const ts=Date.parse(r.published_at);
          if(Number.isFinite(ts)&&ts<=Date.now())add({when:dateText(ts),title:r.title,source:r.publisher||label,summary:r.summary,link:r.link});
        }
      }
      if(announcement){
        for(const n of archive)if(n.code===code&&inMonth(n.day)&&n.day<stamp)add({when:n.day,title:n.title,source:label});
      }
      const sources=Array.isArray(data.sources)?data.sources:[];
      for(const src of sources.filter(s=>!s.ok)){
        const last=Date.parse(src.last_success_at),attempt=Date.parse(src.last_attempt_at);
        const since=Number.isFinite(last)&&(!Number.isFinite(attempt)||!dateText(attempt).startsWith(stamp))?dateText(last).slice(5,10)+' 之後':'今日';
        section.append(el('small','',`${src.label} ${since}無資料`));
      }
      if(rows.length){
        const cards=new Map();
        eventList(section,rows.sort((a,b)=>b.when.localeCompare(a.when)),row=>{
          const card=eventCard(row);cards.set(row,card);return card;
        });
        if(!announcement&&accountStock)readPrivate('/api/market-news').then(result=>{
          if(!active()||result.available===false)return;
          for(const mark of result.mine?.items||[]){
            const ts=Date.parse(mark.published_at);
            if(mark.code!==code||!mark.link||!Number.isFinite(ts)||ts>Date.now())continue;
            const row=rows.find(r=>r.link===mark.link&&r.when===dateText(ts));
            if(!row||row.mark)continue;
            row.mark=mark;cards.get(row)?.replaceWith(eventCard(row));
          }
        }).catch(()=>{});
      }
      else if(announcement||sources.some(s=>s.ok))section.append(el('small','',announcement?'本月暫無公告':'近日無消息'));
      else if(!sources.length)section.append(el('small','','暫無可核對的新聞來源'));
    }).catch(()=>{if(active())section.replaceChildren(el('h3','',label),el('small','',`${label}暫無法讀取`));});
  }
  if(inMonth(q?.issued)&&q.month&&Number.isFinite(q.yoy))host.append(eventCard({when:q.issued,title:`${q.month} 營收年增 ${signed(q.yoy)}`,source:'月營收出表',summary:Number.isFinite(q.ytd)?`累計年增 ${signed(q.ytd)}`:''}));
}

function canPreview(release,record,data){
  const {day,market}=release,rows=record.daily;
  if(release.schema!=='research-daily/v1'||!window.researchPeriod.isCurrent(day)||market.day!==day||
     market.period.index?.at(-1)?.[0]!==day||market.period.index.at(-1)[1]!==market.index_close)return false;
  if(data?.code!==requested||data.schema!=='stock-analysis/v2'||data.error||data.qa?.blocking||data.as_of!==day)return false;
  return Array.isArray(rows)&&rows.length>=2&&rows.at(-1)[0]===day&&rows.at(-1)[4]===data.quote?.close&&
    rows.every((r,i)=>/^\d{4}-\d{2}-\d{2}$/.test(r[0])&&(!i||rows[i-1][0]<r[0])&&
      r.slice(1,5).length===4&&r.slice(1,5).every(v=>Number.isFinite(v)&&v>0)&&r[2]>=Math.max(r[1],r[4])&&r[3]<=Math.min(r[1],r[4]));
}
function previewStock(day,record,data){
  const $=id=>document.getElementById(id),book=$('book'),more=$('more');
  const from=['#ideas','#portfolio','#market','#atlas'].includes(location.hash)?location.hash:'#market';
  const back=document.querySelector('#replayBar a');back.href=deskHome+from;
  const rows=record.daily,tail=rows.at(-1),revenue=record.revenue?.filter(r=>r[0]<=day).at(-1);
  const pct=100*(tail[4]/rows.at(-2)[4]-1);
  document.body.dataset.ready='true';$('loadMessage').hidden=true;
  document.querySelector('.app').hidden=true;$('routes').hidden=true;$('sheet').hidden=true;
  $('company').textContent=data.name;$('price').textContent=fmtPrice(tail[4]);
  $('role').textContent=data.facts?.industry||data.market||'';
  $('ticker').textContent=requested+'　'+day;
  $('delta').textContent='日漲跌 '+signed(pct);$('delta').dataset.dir=dir(pct);
  $('smallPlot').innerHTML=priceChart(rows.slice(-40),true);
  const quick=$('quickPlaybook');
  if(quick&&data.action_plan&&window.stockPlaybook){
    quick.onpointerdown=quick.ontouchmove=e=>e.stopPropagation();
    window.stockPlaybook.renderPlaybook(quick,data,{code:requested});
  }
  const facts=[['營收年增',signed(revenue?.[3]),revenue?.[3]],['當日成交股數',number(tail[5],0),null],
    ['外資淨股數',netText(tail[6],'股'),tail[6]],['投信淨股數',netText(tail[7],'股'),tail[7]]];
  $('quickFacts').replaceChildren(...facts.map(([label,text,value])=>{
    const cell=el('div','',label),b=el('b','',text);b.dataset.dir=dir(value);cell.append(b);return cell;
  }));
  $('stockMinutes').hidden=false;
  $('stockMinutes').onclick=()=>window.openQuotes({code:requested,name:data.name,bars:rows});
  $('follow').onclick=()=>addWatch(requested);watchState(requested);
  const close=()=>location.replace(back.href);
  $('return').onclick=close;book.oncancel=e=>{e.preventDefault();close();};
  book.onclick=e=>{if(e.target===book)close();};
  book.showModal();book.classList.add('shown');quickOpen=true;
  try{window.researchVersion.enter();}catch{}
  return new Promise(resolve=>{
    const expand=()=>{more.disabled=true;more.textContent='載入深入研究…';resolve();};
    bindDrag($('lift'),book,close,expand);more.onclick=expand;
  });
}
function singleStock(data){
  const $=id=>document.getElementById(id),code=requested;
  const entry=document.querySelector('#replayBar a');
  entry.href=deskHome+(['#ideas','#portfolio','#market','#atlas'].includes(location.hash)?location.hash:'#market');
  document.body.dataset.ready='true';
  for(const node of document.querySelectorAll('body > :not(dialog,#replayBar)'))node.hidden=true;
  const panel=$('pulse'),body=$('pulseBody');
  panel.classList.add('singleQuote');
  panel.onclose=()=>location.replace(entry.href);
  const valid=data?.code===code&&data.schema==='stock-analysis/v2'&&!data.error&&!data.qa?.blocking;
  const dateOK=valid&&window.researchPeriod.isCurrent(data.as_of);
  const bars=dateOK&&Array.isArray(data.bars)?data.bars:[];
  const last=bars.at(-1),price=data?.quote?.close;
  $('pulseTitle').textContent=valid?`${data.name} · ${code}`:code;
  const message=document.createElement('p');
  const minutes=document.createElement('button');
  minutes.type='button';minutes.className='key';minutes.dataset.minutes='';minutes.textContent='分時';
  minutes.onclick=()=>window.openQuotes({code,name:valid?data.name:code});
  minutes.hidden=!/^\d{4,6}[A-Z]?$/.test(code);
  body.replaceChildren(message,minutes);
  panel.showModal();
  if(!dateOK||!Number.isFinite(price)||price<=0){
    message.textContent=valid?'本月收盤尚未就緒。':data?.outside?'不在本站分析涵蓋範圍。':data?.qa?.blocking?'行情待核對，暫不顯示。':'個股行情暫時無法取得。';
    return;
  }
  const value=document.createElement('strong');value.className='singlePrice';
  value.textContent=price.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:4});
  const stamp=document.createElement('small');stamp.textContent=`${data.as_of} 收盤`;
  message.append(value,stamp);
  const chart=document.createElement('div');chart.className='singleChart';
  body.append(chart);
  const plan=data.action_plan&&window.stockPlaybook?.renderPlaybook(chart,data,{code});
  if(plan?.querySelector('.pbChart'))minutes.hidden=true;
  const facts=data.facts?.data_date===data.as_of?data.facts:null;
  if(facts?.summary?.length){
    const summary=el('details');summary.append(el('summary','','基本面與技術摘要'));
    for(const line of facts.summary)if(typeof line==='string')summary.append(el('p','',line));
    body.append(summary);
  }
  const chips=data.institutional?.find(r=>r.date===data.as_of);
  if(chips){
    const summary=el('details');summary.append(el('summary','','三大法人淨股數'));
    for(const [k,label] of [['foreign','外資'],['trust','投信'],['dealer','自營商']]){
      const line=el('p','pair',label),v=el('b','',netText(chips[k],'股'));v.dataset.dir=dir(chips[k]);line.append(v);summary.append(line);
    }
    body.append(summary);
  }
  const detail=el('details'),heading=el('summary','','個股消息');
  const events=el('div');detail.append(heading,events);body.append(detail);
  detail.ontoggle=()=>{if(detail.open&&!events.childElementCount)stockNews(code,events,{sector:facts?.industry,active:()=>panel.open});};
  if(!last||last.date!==data.as_of||last.close!==price||bars.some((r,i)=>!/^\d{4}-\d{2}-\d{2}$/.test(r.date)||
      (i&&r.date<=bars[i-1].date)||![r.open,r.high,r.low,r.close].every(v=>Number.isFinite(v)&&v>0)||
      r.low>Math.min(r.open,r.close)||r.high<Math.max(r.open,r.close))){chart.textContent='K 線尚未核對。';return;}
  if(plan?.querySelector('.pbChart'))return;
  const rail=document.createElement('div');rail.className='switch singleCycle';
  const candles=bars.map(r=>({...r,t:r.date,label:r.date}));
  const plot=new window.KChart(chart,{deskInk:window.researchInk,height:()=>Math.min(300,innerHeight*.32),macd:false,inlineAxis:true,
    fitCandles:true,twoAxisPinch:true,legend:false,maPeriods:window.researchChart.ma});
  for(const unit of ['日','週','月']){
    const b=document.createElement('button');b.textContent=unit+' K';b.dataset.unit=unit;rail.append(b);
    b.onclick=()=>{
      for(const other of rail.children)other.setAttribute('aria-pressed',String(other===b));
      plot.setData(window.researchPeriod.aggregate(candles,unit),{unit,count:45});
    };
  }
  chart.before(rail);rail.firstChild.click();
  if(!minutes.hidden)rail.prepend(minutes);
  window.deskChoice(rail,'unit','圖表週期');
}

function applyCurrentMonth(pack,release,overview){
  const day=release?.day,market=release?.market,period=market?.period;
  const {isCurrent}=window.researchPeriod;
  if(!isCurrent(day) || release.schema!=='research-daily/v1' || market?.day!==day || !period?.stocks ||
     !Array.isArray(period.index) || period.index.at(-1)?.[0]!==day || period.index.at(-1)?.[1]!==market.index_close ||
     overview?.analysis?.meta?.cutoff_date!==day || overview.analysis.daily?.find(r=>r.date===day)?.close!==market.index_close)throw new Error('month');
  const {BOOK,FLOWS,PACK,LEVELS,INDEX_DAYS,FOCUS,VISUAL,INDEX_LINES}=pack;
  const month=day.slice(0,7),byMonth=new Map();
  for(const [d,index] of period.index){
    if(d>day||!Number.isFinite(index)||index<=0)throw new Error('bad index');
    const m=d.slice(0,7);
    if(!byMonth.has(m))byMonth.set(m,[]);
    byMonth.get(m).push([d,index]);
  }
  const first=period.index[0][0];
  INDEX_DAYS.splice(0,INDEX_DAYS.length,...INDEX_DAYS.filter(([d])=>d<first),...period.index);
  if(FLOWS.months.at(-1)>month)throw new Error('future archive');
  for(const [m,days] of byMonth){
    if(!FLOWS.months.includes(m))FLOWS.months.push(m);
    PACK.market[m]={start:days[0][0],end:days.at(-1)[0],index:days.at(-1)[1],vol:days.length};
    for(const region of ['tw','us'])for(const row of Object.values(FLOWS[region]||{}))if(row.t)row.t[FLOWS.months.indexOf(m)]=null;
  }
  const actual={};
  for(const [code,b] of Object.entries(BOOK)){
    const record=period.stocks[code];
    if(!record){delete BOOK[code];continue;}
    const rows=record.daily,tail=rows.at(-1);
    if(tail?.[0]!==day||!Number.isFinite(tail[4])||tail[4]<=0||rows.some((r,i)=>r[0]<first||r[0]>day||(i&&r[0]<=rows[i-1][0])))throw new Error('stock cutoff');
    const prior=(old,updates)=>{
      const map=new Map(old.filter(r=>r[0]<=day).map(r=>[r[1],r]));
      for(const r of updates)if(r[0]<=day)map.set(r[1],r);
      return [...map.values()].sort((a,b)=>a[1].localeCompare(b[1]));
    };
    b.revenue=prior(b.revenue,record.revenue);b.profit=prior(b.profit,record.profit);
    b.candles=b.candles.filter(r=>r[0]<first).concat(rows.map(r=>r.slice(0,6)));
    for(const [m,days] of byMonth){
      const part=rows.filter(r=>r[0].startsWith(m));
      const last=part.at(-1),end=days.at(-1)[0];
      if(last?.[0]===end)b.price[m]=[end,last[4]];else delete b.price[m];
      if(record.pe[m]?.[0]===end && record.pe[m][1]>0)b.pe[m]=record.pe[m];else delete b.pe[m];
      b.trades[m]=part.map(r=>[r[0],r[6],r[7],r[4]]);
      const volume=FLOWS.tw[code]?.t;
      if(volume&&part.length===days.length&&part.every(r=>Number.isFinite(r[8])))volume[FLOWS.months.indexOf(m)]=part.reduce((s,r)=>s+r[8],0)/1e8;
    }
    const {support,resistance,...levels}=record.levels;
    LEVELS[code]||={};
    LEVELS[code][month]={...levels,day,price:tail[4],support:support?[[support,['當日結構支撐']]]:[],resistance:resistance?[[resistance,['當日結構壓力']]]:[]};
    const rev=b.revenue.at(-1);
    const old=FOCUS.stocks[code]||{};
    actual[code]={...old,price:tail[4],pct:rows.at(-2)?.[4]>0?100*(tail[4]/rows.at(-2)[4]-1):null,
      foreign:tail[6],trust:tail[7],turnover:tail[8],yoy:rev?.[3],month:rev?.[1],
      issued:old.month===rev?.[1]?old.issued:null,ytd:old.month===rev?.[1]?old.ytd:null};
  }
  const current=FOCUS.close.day===day;
  FOCUS.stocks=current?{...FOCUS.stocks,...actual}:actual;
  const candles=overview.analysis.daily.filter(r=>r.date<=day).slice(-20);
  const values=candles.map(r=>[r.date,r.close]);
  if(!current){
    const spec=[['foreign','外資現貨','億元','foreign','net_billion'],['trust','投信現貨','億元','foreign','trust_billion'],
      ['futures','外資期貨淨額','口','futures','net_contracts'],['margin','融資餘額','億元','margin','margin_balance_billion'],
      ['short','融券餘額','張','margin','short_units'],['volume','成交金額','億元']];
    const chips=spec.map(([id,label,unit,from,field])=>{
      const archive=overview.leaders?.find(c=>c.id===id && c.history?.at(-1)?.[0]===day);
      const history=from?(overview.chips?.[from]||[]).filter(r=>r.date<=day).slice(-20).map(r=>[r.date,r[field]]):candles.map(r=>[r.date,Number.isFinite(r.amount)?r.amount/1e8:null]);
      const valid=history.at(-1)?.[0]===day?history:values.map(([d])=>[d,null]);
      return archive||{id,label,unit,history:valid,value:valid.at(-1)?.[1],leaders:[],leaders_info:{scope:'名單見市場環境'},read:'',watch:''};
    });
    FOCUS.history=Object.fromEntries(chips.map(r=>[r.id,r.history]));
    const last=values.at(-1)?.[1],previous=values.at(-2)?.[1];
    FOCUS.close={day,index:last,change:previous?last-previous:null,pct:previous?100*(last/previous-1):null,headline:overview.plain?.one_line||'',chips,news:[],observations:[],gaps:[]};
    VISUAL.news=(overview.dashboard?.news||[]).filter(n=>n.published_at?.slice(0,7)===month&&n.published_at<=day&&n.facts?.length).map(n=>({day:n.published_at,title:n.facts[0],summary:n.facts.slice(1).join(' ')}));
    VISUAL.day=day;VISUAL.indices=[{day,label:'加權指數',unit:'點',values}];
    for(const [d] of values){
      const latest=INDEX_DAYS.filter(([date])=>date<=d).slice(-20);
      INDEX_LINES[d]=[5,20].map(n=>latest.length>=n?latest.slice(-n).reduce((s,r)=>s+r[1],0)/n:null);
    }
  }
  pack.publishedGroups=market.groups;
}

function boot({CHAIN, FLOWS, BOOK, VISUAL, INDEX_DAYS, INDEX_LINES, TRAIL, PACK, LEVELS, EXCHANGE, DAILY, FOCUS, LONG,publishedGroups},scope,themeRoot) {
/* ---------- 小工具 ---------- */
const $ = (s, r) => (r || scope).querySelector(s);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const mix = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const rgb = (c, a) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a == null ? 1 : a})`;
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const EASE = 'cubic-bezier(.16, 1, .3, 1)';
let REDUCED = window.researchChart.reduce||matchMedia('(prefers-reduced-motion: reduce)').matches;
const WIDE = matchMedia('(min-width: 960px)');
const nf0 = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });

/* ---------- 資料：個股 → 環節 → 層 → 全產業鏈 ---------- */
const MONTHS = FLOWS.months, N = MONTHS.length, I0 = FLOWS.inst0;
const LAYERS = CHAIN.layers, NODES = CHAIN.nodes, BY = {}, OTC = new Set(CHAIN.otc || []), ROWS = LAYERS.length;
const LSHORT = { L1: '能源電力', L2: '資料中心', L3: '半導體上游', L4: '晶片設計', L5: '製造封測', L6: '記憶體', L7: '伺服器', L8: '網通光通', L9: '雲端', L10: '模型', L11: '軟體資料', L12: '應用' };
const NSHORT = { dc_power: '資料中心電源', cooling: '散熱', asic: 'AI ASIC', netchip: '網通晶片', adv_pkg: '先進封裝', enterprise: '企業軟體', datadev: '資料平台', aidevice: 'AI PC／手機', hyperscaler: '超大型雲端', bmc: 'BMC', pcb: 'PCB／載板', osat: '封測', eda: 'EDA／矽智財', grid: '電網設備', power_gen: '發電', dc_ops: '資料中心營運', chassis: '機殼機櫃', chem: '特用化學', equip: '半導體設備', foundation: '基礎模型', memory: 'HBM／DRAM', ssd: '企業級 SSD', odm: 'AI 伺服器', connector: '連接器', cpo: 'CPO／矽光子', ads: '廣告搜尋', pmic: '電源管理 IC' };
const short = n => NSHORT[n.id] || n.name;
NODES.forEach(n => { BY[n.id] = n; n.up = []; });
NODES.forEach(n => { n.down = (n.down || []).filter(d => BY[d]); n.down.forEach(d => BY[d].up.push(n.id)); });
LAYERS.forEach((L, k) => { L.k = k; L.nodes = NODES.filter(n => n.layer === L.id); L.nodes.forEach(n => { n.row = k; }); });
const STK = { tw: {}, us: {} };
NODES.forEach(n => ['tw', 'us'].forEach(m => (n[m] || []).forEach(r => {
  const s = STK[m][r[0]] || (STK[m][r[0]] = { code: r[0], market: m, name: (m === 'tw' ? CHAIN.tw : CHAIN.us)[r[0]] || r[0], nodes: [], roles: {} });
  s.nodes.push(n.id); s.roles[n.id] = r[1];
})));
const zeros = () => new Array(N).fill(0), nulls = () => new Array(N).fill(null);
const TOT = { tw: zeros(), us: zeros() };
['tw', 'us'].forEach(m => Object.values(STK[m]).forEach(s => {
  const f = (FLOWS[m] || {})[s.code];
  s.owner = s.nodes.length > 1 ? ((FLOWS.owner || {})[(m === 'tw' ? 'TW ' : 'US ') + s.code] || s.nodes[0]) : s.nodes[0];
  s.t = f && f.t ? f.t : null;
  if (s.t) s.t.forEach((v, i) => { TOT[m][i] += v || 0; });
}));
const stocksOf = (n, m) => (n[m] || []).map(r => STK[m][r[0]]);
const SER = { tw: {}, us: {} }, RAW = { tw: {}, us: {} };
const addInto = (dst, src) => { for (let i = 0; i < N; i++) if (src[i] != null) dst[i] = (dst[i] == null ? 0 : dst[i]) + src[i]; };
['tw', 'us'].forEach(m => {
  Object.values(STK[m]).forEach(s => {
    SER[m]['S:' + s.code] = s.t ? s.t.map((v, i) => TOT[m][i] ? (v || 0) / TOT[m][i] * 100 : 0) : zeros();
    RAW[m]['S:' + s.code] = s.t || zeros();

  });
  NODES.forEach(n => {
    const sh = zeros(), raw = zeros();
    stocksOf(n, m).forEach(s => { if (s.owner !== n.id) return; addInto(sh, SER[m]['S:' + s.code]); addInto(raw, RAW[m]['S:' + s.code]); });
    SER[m]['N:' + n.id] = sh; RAW[m]['N:' + n.id] = raw;

  });
  LAYERS.forEach(L => {
    const sh = zeros(), raw = zeros();
    L.nodes.forEach(n => { addInto(sh, SER[m]['N:' + n.id]); addInto(raw, RAW[m]['N:' + n.id]); });
    SER[m]['L:' + L.id] = sh; RAW[m]['L:' + L.id] = raw;
  });
  RAW[m].C = TOT[m]; SER[m].C = TOT[m];
});

const METRICS = {
  tw:   { kind: 'share', market: 'tw', title: '資金最集中的環節' },
  foreign: { kind:'flow', market:'tw', who:'外資', title:'外資淨額 · 絕對值排序' },
  trust: { kind:'flow', market:'tw', who:'投信', title:'投信淨額 · 絕對值排序' },
  us:   { kind: 'share', market: 'us', title: '資金最集中的環節' }
};
const FM = [1, 1, 1];   // 法人金額在三個層級各自的最大值（決定顏色深淺）
function V(id,key,t){return SER[id][key]?.[Math.round(t)]??null;}
function monthScale(){
  FM.fill(1);
  if(METRICS[S.metric].kind!=='flow')return;
  for(const [key,values] of Object.entries(SER[S.metric])){
    const lv='LNS'.indexOf(key[0]);
    if(lv>=0)FM[lv]=Math.max(FM[lv],Math.abs(values[S.mi]||0));
  }
}
const isZero = (m, v) => v == null || !m.unit && Math.abs(v) < (m.kind === 'share' ? .05 : 1e-10);
const fmtVal = (m, v, bare) => v == null ? '—' : m.unit ? metricText(m,v) : m.kind==='share' ? v.toFixed(1)+'%' : netText(v,bare?'':' 億');
const fmtRaw = (m, v) => v == null ? '' : m.market === 'tw' ? `成交 ${nf0.format(Math.round(v))} 億` : v >= 1000 ? `成交約 ${(v / 1000).toFixed(2)} 兆美元` : `成交約 ${nf0.format(Math.round(v * 10))} 億美元`;



const change = (v,base) => v==null || !base ? null : 100*(v/base-1);
const metricText = (m,v) => m.unit==='倍' ? number(v)+'×' : signed(v);
const peText=v=>v==null?'—':number(v)+'×';
function netSide(days,index,shares=false){
  if(!days?.length || days.some(r=>r[index]==null || (!shares && !r[3])))return null;
  if(shares)return days.reduce((sum,r)=>sum+r[index],0);
  // 收盤價換成分後再累加，避免浮點誤差把淨零顯示為有方向。
  return days.reduce((sum,r)=>sum+r[index]*Math.round(r[3]*100),0)/1e10;
}
function separate(days,shares=false){return [netSide(days,1,shares),netSide(days,2,shares)];}
function monthFlows(code,i,shares=false){return separate(BOOK[code]?.trades[MONTHS[i]],shares);}
const byInvestor=['foreign','trust'];
for(const id of byInvestor)SER[id]={};
for(const c of Object.keys(STK.tw)){
  const totals=MONTHS.map((_,i)=>monthFlows(c,i));
  byInvestor.forEach((id,k)=>{SER[id]['S:'+c]=totals.map(v=>v[k]);});
}
// Multi-role stocks contribute once. An unavailable component is not a zero balance.
function rollUp(key,nodes){
  const codes=nodes.flatMap(n=>stocksOf(n,'tw').filter(s=>s.owner===n.id).map(s=>s.code));
  for(const id of byInvestor){
    SER[id][key]=MONTHS.map((_,i)=>{
      if(i<I0 || !codes.length)return null;
      const values=codes.map(c=>SER[id]['S:'+c][i]);
      return values.every(Number.isFinite)?values.reduce((a,b)=>a+b,0):null;
    });
  }
}
for(const node of NODES)rollUp('N:'+node.id,[node]);
for(const layer of LAYERS)rollUp('L:'+layer.id,layer.nodes);
rollUp('C',NODES);
const known = (rows,i) => rows.filter(r=>r[0].slice(0,7)<=MONTHS[i]);
const lastKnown = (rows,i) => known(rows,i).at(-1);
const closing = (code,i) => BOOK[code]?.price[MONTHS[i]]?.[1];
const median = values => {
  const a=values.filter(Number.isFinite).sort((x,y)=>x-y), k=Math.floor(a.length/2);
  return !a.length ? null : a.length%2 ? a[k] : (a[k-1]+a[k])/2;
};
const extended = {
  chg:['漲跌','月漲跌幅',18,(c,i)=>change(closing(c,i),closing(c,i-1))],
  rev:['營收','已揭露月營收年增',45,(c,i)=>{
    const r=lastKnown(BOOK[c].revenue,i);
    return r && r[1]===MONTHS[i-1] ? r[3] : null;
  }],
  pe:['估值','本益比',60,(c,i)=>BOOK[c].pe[MONTHS[i]]?.[1]],
  mom:['動能','近三個月漲跌幅',35,(c,i)=>change(closing(c,i),closing(c,i-3))]
};
for (const [id,[label,name,scale,fn]] of Object.entries(extended)) {
  METRICS[id]={kind:'stat',market:'tw',label,scale,unit:id==='pe'?'倍':'%',title:`${name} · 絕對值排序`,basis:`${name}中位數 · ${id==='pe'?'倍數越高':'幅度越大'}格子越大`};
  const values=SER[id]={};
  for(const code of Object.keys(STK.tw)) values['S:'+code]=MONTHS.map((_,i)=>BOOK[code]?fn(code,i)??null:null);
  const aggregate = codes=>MONTHS.map((_,i)=>median(codes.map(c=>values['S:'+c][i])));
  const owners=ns=>ns.flatMap(n=>stocksOf(n,'tw').filter(s=>s.owner===n.id).map(s=>s.code));
  for(const n of NODES) values['N:'+n.id]=aggregate(owners([n]));
  for(const layer of LAYERS) values['L:'+layer.id]=aggregate(owners(layer.nodes));
  values.C=aggregate(owners(NODES));
}

/* ---------- 狀態 ---------- */
// row：展開的那一層（-1＝全景）；node：展開的環節；stock：選到的個股
const S = { metric: 'tw', pos: N - 1, posT: N - 1, mi: -1, playing: false, scrubbing: false, row: -1, node: null, stock: null, hover: null, press: null };
const level = () => S.stock ? 3 : S.node ? 2 : S.row >= 0 ? 1 : 0;
const PLAY_MS = 420, PEEK = 64, TUCK = 18;
let vw = 0, vh = 0, DPR = 1, PAL = null, FONT_SANS = 'sans-serif', FONT_MONO = 'monospace', sheetState = 'hidden', bootAt = 0;

/* ---------- 顏色 ---------- */
function parseColor(str) {
  str = String(str).trim();
  if (str[0] === '#') { if (str.length === 4) str = '#' + str[1] + str[1] + str[2] + str[2] + str[3] + str[3]; const v = parseInt(str.slice(1, 7), 16); return [(v >> 16) & 255, (v >> 8) & 255, v & 255]; }
  const m = str.match(/[\d.]+/g) || [0, 0, 0]; return [+m[0], +m[1], +m[2]];
}
function readTheme() {
  const cs = getComputedStyle(themeRoot), g = n => parseColor(cs.getPropertyValue(n));
  const ink = g('--ink');
  PAL = { dark: ink[0] > 128, ink, dim: g('--dim'), faint: g('--faint'), slab: g('--panel'), well: g('--panel2'), edge: g('--edge'), accent: g('--accent'), amber: g('--amber'), us: g('--us'), up: g('--up'), down: g('--down'), stone: g('--stone'), shade: g('--shade') };
  FONT_SANS = cs.getPropertyValue('--sans').trim() || 'sans-serif'; FONT_MONO = cs.getPropertyValue('--mono').trim() || 'monospace';
}
const REF = [30, 14, 6];   // 占比到多少算「最深的顏色」：層、環節、個股各自一把尺
function colorFor(id, v, lv) {
  const P=PAL, m=METRICS[id];
  if(v==null)return P.slab;
  const signed=m.kind==='flow'||(m.unit&&id!=='pe');
  const tone=signed?(v>=0?P.up:P.down):m.market==='us'?P.us:P.accent;
  const scale=m.unit?m.scale:m.kind==='share'?REF[lv]:FM[lv];
  const strength=scale>0?Math.sqrt(clamp(Math.abs(v)/scale,0,1)):0;
  return mix(P.slab,tone,strength*(signed ? .31 : .21));
}
/* ---------- 版面：把一段長度照比例分給每一格，太小的給最小尺寸 ---------- */
function metricSizes(weights,total,min,zmin){
  // Reserve readable labels first. Clamping after proportional sizing can freeze every row except the largest.
  const units=weights.map(Math.sqrt), sum=units.reduce((a,b)=>a+b,0);
  if(!sum)return fitSizes(weights,total,min,zmin);
  const base=units.map(w=>w?min:zmin),budget=base.reduce((a,b)=>a+b,0);
  const scale=budget?Math.min(1,.76*total/budget):1;
  const room=total-budget*scale;
  return units.map((w,j)=>base[j]*scale+room*w/sum);
}
function fitSizes(ws, total, min, zmin) {
  const n = ws.length, out = new Array(n).fill(0), fixed = new Array(n).fill(false);
  let rest = total, wrest = 0;
  ws.forEach((w, i) => { if (w > 0) wrest += w; else { out[i] = zmin; fixed[i] = true; rest -= zmin; } });
  if (wrest <= 0) return out.fill(total / n);
  for (let pass = 0; pass < n; pass++) {
    let changed = false;
    for (let i = 0; i < n; i++) if (!fixed[i] && ws[i] / wrest * rest < min) { out[i] = min; fixed[i] = true; rest -= min; wrest -= ws[i]; changed = true; }
    if (!changed) break;
  }
  for (let i = 0; i < n; i++) if (!fixed[i]) out[i] = wrest > 0 ? ws[i] / wrest * rest : 0;
  const sum = out.reduce((a, b) => a + b, 0); if (sum > total + .5) for (let i = 0; i < n; i++) out[i] *= total / sum;
  return out;
}
const GAP = 7, HEAD = 30, HEAD2 = 26, INSET = 4, CGAP = 4, CSTRIP = 26, MINCELL = 30, TGAP = 3, MINTILE = 20;
const view = $('#view'), cv = $('#cv'), ctx = cv.getContext('2d');
function mapArea() {
  const wide = WIDE.matches, padX = wide ? 6 : 12, w = Math.min(vw - padX * 2, 780);
  return { x: (vw - w) / 2, y: 6, w, h: vh - 6 - 16 - (!wide && sheetState !== 'hidden' ? PEEK : 0) };
}
const ents = new Map();
function ent(key, type, id, parent, dir, i, n) {
  let e = ents.get(key);
  if (!e) {
    e = { key, type, id, x: 0, y: 0, w: 0, h: 0, a: 0, c: null, open: 0, press: 0, t: {}, fresh: true };
    if (parent) {   // 新切出來的格子：從上一層那一格目前的位置、照順序切開的地方長出來
      if (dir === 'h') { e.x = parent.x + parent.w * i / n; e.w = parent.w / n; e.y = parent.y; e.h = parent.h; }
      else { e.y = parent.y + parent.h * i / n; e.h = parent.h / n; e.x = parent.x; e.w = parent.w; }
      e.c = parent.c ? parent.c.slice() : null; e.fresh = false;
    }
    ents.set(key, e);
  }
  e.live = true; return e;
}
function aim(e, x, y, w, h, c, open) { const t = e.t; t.x = x; t.y = y; t.w = w; t.h = h; t.a = 1; t.c = c; t.open = open; if (!e.c) e.c = c.slice(); }
function targets() {
  ents.forEach(e => { e.live = false; });
  const t = S.pos, id = S.metric, m = METRICS[id], A = mapArea(), lv = level(), wide = WIDE.matches;
  let strip = lv >= 2 ? (wide ? 12 : 9) : (wide ? 22 : 17), rowGap = !wide && A.h<300 ? 3 : !wide && A.h<425 ? 4 : GAP;
  if (hasRail && S.row >= 0) {
    const count = S.node ? (BY[S.node][m.market] || []).length : 0;
    const needed = count ? HEAD + HEAD2 + 2 * INSET + (34 + TGAP) * count : 175;
    const pitch = (A.h - needed) / (ROWS - 1);
    if (pitch < strip + GAP) {
      rowGap = pitch < 5 ? 0 : Math.min(GAP, pitch * .4);
      strip = pitch < 5 ? 0 : pitch - rowGap;
    }
  }
  const sizes = m.unit ? metricSizes : fitSizes;
  const weight = v => isZero(m, v) ? 0 : Math.abs(v);
  const available = A.h - rowGap * (ROWS - 1), minRow = wide ? 26 : A.h<300 ? 16 : A.h<425 ? 18 : 22;
  const rowFloor = m.unit ? clamp(.54 * available / ROWS, 16, minRow) : minRow;
  const vals = LAYERS.map(L => V(id, 'L:' + L.id, t));
  let hs;
  if (S.row < 0) hs = sizes(vals.map(weight), available, rowFloor, Math.min(rowFloor, wide ? 20 : 16));
  else { hs = vals.map(() => strip); hs[S.row] = A.h - (rowGap + strip) * (ROWS - 1); }
  let y = A.y;
  LAYERS.forEach((L, k) => { const e = ent('L:' + L.id, 'L', L.id); e.k = k; e.v = vals[k]; aim(e, A.x, y, A.w, hs[k], colorFor(id, vals[k], 0), S.row === k ? 1 : 0); y += hs[k] + rowGap; });
  if (S.row < 0) return;
  const L = LAYERS[S.row], pe = ents.get('L:' + L.id), R = { x: pe.t.x + INSET, y: pe.t.y + HEAD, w: pe.t.w - INSET * 2, h: pe.t.h - HEAD - INSET };
  const nv = L.nodes.map(n => V(id, 'N:' + n.id, t)), cnt = L.nodes.length, ni = S.node ? L.nodes.findIndex(n => n.id === S.node) : -1;
  let ws;
  if (ni < 0) ws = sizes(nv.map(weight), R.w - CGAP * (cnt - 1), MINCELL, MINCELL);
  else { ws = nv.map(() => CSTRIP); ws[ni] = R.w - CGAP * (cnt - 1) - CSTRIP * (cnt - 1); }
  let x = R.x;
  L.nodes.forEach((n, i) => { const e = ent('N:' + n.id, 'N', n.id, pe, 'h', i, cnt); e.v = nv[i]; aim(e, x, R.y, ws[i], R.h, colorFor(id, nv[i], 1), ni === i ? 1 : 0); x += ws[i] + CGAP; });
  if (ni < 0) return;
  const nd = L.nodes[ni], ne = ents.get('N:' + nd.id), Q = { x: ne.t.x + INSET, y: ne.t.y + HEAD2, w: ne.t.w - INSET * 2, h: ne.t.h - HEAD2 - INSET };
  const list = stocksOf(nd, m.market), sv = list.map(s => V(id, 'S:' + s.code, t));
  const hh = sizes(list.map((s, i) => s.owner === nd.id ? weight(sv[i]) : 0), Q.h - TGAP * (list.length - 1), hasRail ? 29 : MINTILE, hasRail ? 29 : MINTILE);
  let yy = Q.y;
  list.forEach((s, i) => { const e = ent('S:' + nd.id + ':' + m.market + ':' + s.code, 'S', s.code, ne, 'v', i, list.length); e.v = sv[i]; e.own = s.owner === nd.id; e.stock = s; aim(e, Q.x, yy, Q.w, hh[i], colorFor(id, e.own ? sv[i] : null, 2), 0); yy += hh[i] + TGAP; });
}

/* ---------- 每一格的運算 ---------- */
let tweenTime = PLAY_MS;
function monthBlend(dt) {
  const start = tweenTime / PLAY_MS;
  tweenTime = Math.min(PLAY_MS, tweenTime + dt);
  const end = tweenTime / PLAY_MS;
  // The renderer applies a fraction of the remaining distance, not of the full path.
  const ease = t => t * t * (3 - 2 * t);
  return end === 1 ? 1 : (ease(end) - ease(start)) / (1 - ease(start));
}

// Only the soft shadow is rasterized once. Edges and text stay at display resolution.
const shadeTile = document.createElement('canvas');
shadeTile.width = shadeTile.height = 112;
let shadeColor;
function tileShadow(x, y, w, h, color) {
  if (shadeColor !== color) {
    const g = shadeTile.getContext('2d');
    g.clearRect(0, 0, 112, 112);
    g.shadowColor = color; g.shadowBlur = 12; g.shadowOffsetX = 112;
    g.beginPath(); g.roundRect(24 - 112, 24, 64, 64, 9); g.fill();
    shadeColor = color;
  }
  const a = Math.min(18, w / 2), b = Math.min(18, h / 2);
  const left = x - 24, top = y + 7 - 24, right = x + w - a, bottom = y + 7 + h - b;
  const cw = 24 + a, ch = 24 + b;
  function band(sy, sh, dy, dh) {
    ctx.drawImage(shadeTile, 0, sy, cw, sh, left, dy, cw, dh);
    if (w > 2*a) ctx.drawImage(shadeTile, 55, sy, 2, sh, x + a, dy, w - 2*a, dh);
    ctx.drawImage(shadeTile, 112 - cw, sy, cw, sh, right, dy, cw, dh);
  }
  band(0, ch, top, ch);
  if (h > 2*b) band(55, 2, y + 7 + b, h - 2*b);
  band(112 - ch, ch, bottom, ch);
}

let running = false, lastT = 0;
function kick() { if (!accountStock && !running) { running = true; lastT = performance.now(); requestAnimationFrame(frame); } }
function frame(now) {
  if(embedded&&themeRoot.hidden){running=false;return;}
  const dt = Math.min(48, now - lastT); lastT = now;
  const busy = step(dt, now); draw(); syncHead(dt);
  if (busy) requestAnimationFrame(frame); else running = false;
}
function step(dt, now) {
  let busy = false;
  if (S.playing) { S.pos += dt / PLAY_MS; if (S.pos >= N - 1) { S.pos = N - 1; stopTime(); } S.posT = S.pos; busy = true; }
  else if (!S.scrubbing) { if (Math.abs(S.posT - S.pos) > .002) { S.pos += (S.posT - S.pos) * (1 - Math.exp(-dt / 90)); busy = true; } else S.pos = S.posT; }
  const mi = Math.round(S.pos); if (mi !== S.mi) {
    tweenTime = S.playing && !REDUCED && mi === S.mi + 1 ? 0 : PLAY_MS;
    S.mi = mi; onMonth();
  }
  targets();
  const fast = S.playing || S.scrubbing;
  const blend = tweenTime < PLAY_MS ? monthBlend(dt) : null;
  const kp = blend ?? (1 - Math.exp(-dt / (fast ? 70 : 150))), ka = 1 - Math.exp(-dt / 110), kc = blend ?? (1 - Math.exp(-dt / 170)), kq = 1 - Math.exp(-dt / 55);
  ents.forEach((e, key) => {
    const t = e.t;
    if (!e.live) { ents.delete(key); return; }
    if (e.fresh) {   // 第一次出現（進場）：由上游到下游一格一格浮上來
      const wait = REDUCED ? 0 : bootAt + (e.k || 0) * 38;
      e.x = t.x; e.w = t.w; e.h = t.h; e.open = t.open;
      if (now < wait) { e.y = t.y + 14; e.a = 0; busy = true; return; }
      e.y = t.y + (REDUCED ? 0 : 14); e.fresh = false;
    }
    for (const p of ['x', 'y', 'w', 'h']) { const d = t[p] - e[p]; if (Math.abs(d) > .08) { e[p] += d * kp; busy = true; } else e[p] = t[p]; }
    { const d = t.a - e.a; if (Math.abs(d) > .012) { e.a += d * ka; busy = true; } else e.a = t.a; }
    { const d = (t.open || 0) - e.open; if (Math.abs(d) > .012) { e.open += d * ka; busy = true; } else e.open = t.open || 0; }
    { const tp = S.press === key ? 1 : 0, d = tp - e.press; if (Math.abs(d) > .02) { e.press += d * kq; busy = true; } else e.press = tp; }
    if (t.c) for (let i = 0; i < 3; i++) { const d = t.c[i] - e.c[i]; if (Math.abs(d) > .6) { e.c[i] += d * kc; busy = true; } else e.c[i] = t.c[i]; }

  });
  return busy;
}

/* ---------- 畫 ---------- */
function rr(x, y, w, h, r) { r = Math.max(0, Math.min(r, w / 2, h / 2)); ctx.beginPath(); ctx.roundRect(x, y, Math.max(0, w), Math.max(0, h), r); }
function label(str, x, y, font, color, align) { ctx.font = font; ctx.fillStyle = color; ctx.textAlign = align || 'left'; ctx.textBaseline = 'middle'; ctx.fillText(str, x, y); }
const fitCache = new Map();
function fitText(str, maxW, font) {   // 放不下就截短加「…」
  const key = str + '|' + (maxW | 0) + '|' + font; let r = fitCache.get(key); if (r != null) return r;
  ctx.font = font; r = str;
  if (ctx.measureText(str).width > maxW) { let s = str; while (s.length > 1 && ctx.measureText(s + '…').width > maxW) s = s.slice(0, -1); r = s.length > 1 ? s + '…' : ''; }
  if (fitCache.size > 4000) fitCache.clear(); fitCache.set(key, r); return r;
}
// 有厚度的一格：落影、下緣的厚度、上面、亮邊；按下去會沉
function block(e, r) {
  const P=PAL, depth=Math.min(2.6,r.h*.09), dy=depth*e.press, th=depth-dy;
  const c=S.hover===e.key?mix(e.c,[255,255,255],.16):e.c;
  const rad=Math.min(17,r.h/2.25,r.w/2.25);
  if(r.h>12)tileShadow(r.x,r.y+dy+th,r.w,r.h,rgb(P.shade,.16));
  rr(r.x,r.y+dy+th,r.w,r.h,rad);ctx.fillStyle=rgb(mix(c,P.shade,.19));ctx.fill();
  rr(r.x,r.y+dy,r.w,r.h,rad);ctx.fillStyle=rgb(c);ctx.fill();
  if(r.h>12){
    rr(r.x+.5,r.y+dy+.5,r.w-1,r.h-1,rad);
    ctx.strokeStyle=rgb([255,255,255],.64);ctx.lineWidth=1;ctx.stroke();
  }
  return dy;
}
function dashed(r) { rr(r.x + .5, r.y + .5, r.w - 1, r.h - 1, Math.min(7, r.h / 2.4)); ctx.setLineDash([4, 3]); ctx.strokeStyle = rgb(PAL.ink, .24); ctx.lineWidth = 1; ctx.stroke(); ctx.setLineDash([]); }
function well(r, alpha) {   // 展開後的那一格：變成一個凹槽，裡面放切出來的小格
  const P = PAL; ctx.save(); ctx.globalAlpha *= alpha;
  rr(r.x, r.y, r.w, r.h, 11); ctx.fillStyle = rgb(P.well); ctx.fill();
  rr(r.x + .5, r.y + .5, r.w - 1, r.h - 1, 11); ctx.strokeStyle = rgb(P.shade, P.dark ? .6 : .13); ctx.lineWidth = 1; ctx.stroke(); ctx.restore();
}
function chevron(x, y, color) { ctx.beginPath(); ctx.moveTo(x - 5, y + 2.5); ctx.lineTo(x, y - 2.5); ctx.lineTo(x + 5, y + 2.5); ctx.strokeStyle = color; ctx.lineWidth = 1.8; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.stroke(); }
function spark(key, x, y, w, h, color) {   // 大格子裡淡淡的 70 個月走勢，圓點是現在這個月
  const a = SER[S.metric][key]?.slice(0,S.mi+1); if (!a || METRICS[S.metric].kind!=='share') return; let mx = 0; for (const v of a) if (v != null && Math.abs(v) > mx) mx = Math.abs(v); if (!mx) return;
  ctx.beginPath(); let started = false;
  for (let i = 0; i < a.length; i++) { if (a[i] == null) continue; const px = x + i / (N - 1) * w, py = y + h - Math.abs(a[i]) / mx * h; if (started) ctx.lineTo(px, py); else { ctx.moveTo(px, py); started = true; } }
  ctx.strokeStyle = color; ctx.lineWidth = 1.3; ctx.lineJoin = 'round'; ctx.stroke();
  const v = V(S.metric, key, S.pos); if (v != null) { ctx.beginPath(); ctx.arc(x + S.pos / (N - 1) * w, y + h - Math.abs(v) / mx * h, 2.6, 0, 6.3); ctx.fillStyle = color; ctx.fill(); }
}
function draw() {
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0); ctx.clearRect(0, 0, vw, vh);
  const P = PAL, id = S.metric, m = METRICS[id], lv = level();
  const all = [...ents.values()].filter(e=>e.live), by = t => all.filter(e => e.type === t);
  const sans = (w, px) => `${w} ${px}px ${FONT_SANS}`, mono = (w, px) => `${w} ${px}px ${FONT_MONO}`;
  const signCol = v => m.kind==='flow' && v ? rgb(v>0?P.up:P.down) : null;

  // 第一層：12 層
  for (const e of by('L')) { if(e.h<1) continue;
    if (e.a <= .01) continue; ctx.globalAlpha = e.a;
    const L = LAYERS[e.k], r = { x: e.x, y: e.y, w: e.w, h: e.h }, name = e.h > 44 ? L.name : LSHORT[L.id], nodata = e.v == null, zero = !nodata && isZero(m, e.v);
    if (e.open > .02) well(r, e.open);
    if (!e.t.open) {
      ctx.save(); ctx.globalAlpha = e.a * (1 - e.open);
      if (nodata || zero) { dashed(r); if (e.h >= 13) label(name, r.x + 13, r.y + r.h / 2 + .5, sans(500, e.h < 20 ? 10.5 : 11.5), rgb(P.faint)); }
      else {
        const dy = block(e, r), fg = rgb(P.ink), big = e.h > 44, small = e.h < 20, cy = r.y + dy + r.h / 2 + .5;
        if (e.h >= 13) {
          const ta = clamp((e.h - 12) / 4, 0, 1); ctx.globalAlpha = e.a * (1 - e.open) * ta;
          const val = fmtVal(m, e.v, true), vf = mono(600, big ? Math.min(26, 14 + e.h * .13) : small ? 10.5 : 12.5);
          ctx.font = vf; const vwid = ctx.measureText(val).width;
          if (big && r.w > 300 && e.h >= 54) spark('L:' + L.id, r.x + r.w * .42, r.y + dy + 12, r.w * .58 - vwid - 34, r.h - 24, rgb(m.market==='us'?P.us:P.accent,.75));
          label(fitText(name, r.w - vwid - 38, sans(700, big ? 15 : small ? 11 : 12.5)), r.x + 14, cy, sans(700, big ? 15 : small ? 11 : 12.5), fg);
          label(val, r.x + r.w - 14, cy, vf, signCol(e.v)||rgb(big?P.ink:P.dim), 'right');
        }
      }
      ctx.restore();
    }
    if (e.t.open && e.open > .3) {   // 展開後的標題列：名稱、數字、收合的箭頭
      ctx.save(); ctx.globalAlpha = e.a * clamp((e.open - .3) / .5, 0, 1);
      const cy = r.y + HEAD / 2 + 1, val = fmtVal(m, e.v);
      label(L.name, r.x + 12, cy, sans(700, 14), rgb(P.ink)); chevron(r.x + r.w - 17, cy, rgb(P.dim));
      label(val, r.x + r.w - 34, cy, mono(600, 13.5), signCol(e.v) || rgb(P.ink), 'right');
      ctx.restore();
    }
  }
  // 第二層：環節
  for (const e of by('N')) {
    if (e.a <= .01) continue; ctx.globalAlpha = e.a;
    const n = BY[e.id], r = { x: e.x, y: e.y, w: e.w, h: e.h }, listed = (n[m.market] || []).length > 0, nodata = !listed || isZero(m, e.v);
    if (e.open > .02) well(r, e.open);
    if (!e.t.open) {
      ctx.save(); ctx.globalAlpha = e.a * (1 - e.open);
      let dy = 0;
      if (nodata) dashed(r); else dy = block(e, r);
      const fg = nodata ? rgb(P.faint) : rgb(P.ink), val = nodata ? '' : fmtVal(m, e.v, true);
      ctx.save(); rr(r.x, r.y + dy, r.w, r.h, 9); ctx.clip();
      if (r.w >= 62 && r.h >= 40) {
        const nf = sans(700, 12.5), big = r.w >= 96 && r.h >= 74;
        label(fitText(short(n), r.w - 20, nf), r.x + 11, r.y + dy + 18, nf, fg);
        if (val) {
          const size=Math.min(big?20:13, (r.w-16)/(.59*val.length));
          label(val,r.x+9,r.y+dy+(big?44:38),mono(600,Math.max(9,size)),fg);
        }
        if (!nodata && big && r.h >= 120 && r.w >= 110) spark('N:' + n.id, r.x + 12, r.y + dy + r.h - 46, r.w - 24, 32, rgb(m.market==='us'?P.us:P.accent,.65));
      } else if (r.h >= 34) {   // 很窄的一格：字轉 90 度直著寫
        ctx.translate(r.x + r.w / 2 + .5, r.y + dy + 10); ctx.rotate(Math.PI / 2);
        const f = sans(600, 11); label(fitText(short(n) + (val ? '  ' + val : ''), r.h - 20, f), 0, 0, f, fg);
      }
      ctx.restore(); ctx.restore();
    }
    if (e.t.open && e.open > .3) {
      ctx.save(); ctx.globalAlpha = e.a * clamp((e.open - .3) / .5, 0, 1);
      const cy = r.y + HEAD2 / 2 + 1, val = fmtVal(m, e.v), vf = mono(600, 12.5); ctx.font = vf; const vwid = ctx.measureText(val).width;
      label(fitText(n.name, r.w - vwid - 58, sans(700, 13)), r.x + 10, cy, sans(700, 13), rgb(P.ink)); chevron(r.x + r.w - 15, cy, rgb(P.dim));
      label(val, r.x + r.w - 30, cy, vf, signCol(e.v) || rgb(P.ink), 'right');
      ctx.restore();
    }
  }
  // 第三層：個股
  for (const e of by('S')) {
    if (e.a <= .01) continue; ctx.globalAlpha = e.a * (S.stock && S.stock !== e.id ? .62 : 1);
    const s = e.stock, r = { x: e.x, y: e.y, w: e.w, h: e.h }, ghost = !e.own || isZero(m, e.v);
    let dy = 0;
    if (ghost) dashed(r); else dy = block(e, r);
    const fg = ghost ? rgb(P.faint) : rgb(P.ink), cy = r.y + dy + r.h / 2 + .5, small = r.h < 24;
    if (r.h >= 13) {
      const val = e.v == null || !e.own ? '' : fmtVal(m, e.v, true), vf = mono(500, small ? 10.5 : 12); ctx.font = vf; const vwid = val ? ctx.measureText(val).width : 0;
      const cf = mono(600, small ? 10.5 : 11.5); ctx.font = cf; const cw = ctx.measureText(s.code).width;
      label(s.code, r.x + 10, cy, cf, fg);
      label(fitText(s.name, r.w - cw - vwid - 42, sans(700, small ? 11 : 12.5)), r.x + 10 + cw + 9, cy, sans(700, small ? 11 : 12.5), fg);
      if (val) label(val, r.x + r.w - 10, cy, vf, fg, 'right');
    }
    if (S.stock === e.id) { ctx.globalAlpha = e.a; rr(r.x - 2, r.y + dy - 2, r.w + 4, r.h + 4, 10); ctx.strokeStyle = rgb(P.ink); ctx.lineWidth = 1.8; ctx.stroke(); }
  }
  ctx.globalAlpha = 1;
}

/* ---------- 點選 ---------- */
function hit(mx, my) {
  const inside = (e, pad) => e.a > .5 && mx >= e.x && mx <= e.x + e.w && my >= e.y - pad && my <= e.y + e.h + pad;
  const all = [...ents.values()].filter(e => e.live);
  for (const e of all) if (e.type === 'S' && inside(e, 1.5)) return { e, what: 'stock' };
  for (const e of all) if (e.type === 'N' && inside(e, 0)) return e.t.open ? (my < e.y + HEAD2 ? { e, what: 'nodeHead' } : null) : { e, what: 'node' };
  let best = null, bd = 1e9;
  for (const e of all) if (e.type === 'L' && e.h>=1 && inside(e, 2.6)) { const d = Math.abs(my - (e.y + e.h / 2)); if (d < bd) { bd = d; best = e; } }
  if (best) return best.t.open ? (my < best.y + HEAD ? { e: best, what: 'layerHead' } : null) : { e: best, what: 'layer' };
  return null;
}
let down = null;
const local = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
cv.addEventListener('pointerdown', e => { const [x, y] = local(e), h = hit(x, y); down = { id: e.pointerId, x: e.clientX, y: e.clientY, key: h ? h.e.key : null }; S.press = h && h.what !== 'layerHead' && h.what !== 'nodeHead' ? h.e.key : null; kick(); });
cv.addEventListener('pointermove', e => {
  if (down && down.id === e.pointerId && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 10) { S.press = null; down.moved = true; kick(); }
  if (e.pointerType === 'mouse') { const [x, y] = local(e), h = hit(x, y), key = h ? h.e.key : null; cv.classList.toggle('is-pointing', !!h); if (key !== S.hover) { S.hover = key; kick(); } }
});
function release(e, cancelled) {
  if (!down || down.id !== e.pointerId) return; const d = down; down = null; S.press = null; kick();
  if (cancelled || d.moved) return;
  const [x, y] = local(e), h = hit(x, y); if (!h) return;
  if (h.what === 'layer') openLayer(h.e.k); else if (h.what === 'layerHead') goHome();
  else if (h.what === 'node') openNode(h.e.id); else if (h.what === 'nodeHead') openLayer(S.row);
  else if (h.what === 'stock') pickStock(h.e.id);
}
cv.addEventListener('pointerup', e => release(e, false));
cv.addEventListener('pointercancel', e => release(e, true));
cv.addEventListener('pointerleave', () => { if (S.hover) { S.hover = null; cv.classList.remove('is-pointing'); kick(); } });

scope.addEventListener('keydown', e => { if (!scope.querySelector('dialog[open]') && e.key === 'Escape' && route==='atlas' && level() && !e.target.closest('input')) up(); });

/* ---------- 一層一層展開、收合 ---------- */
function afterNav(fromList) { tweenTime = PLAY_MS;
  const lv = level(), wide = WIDE.matches;
  renderPanel();
  if (wide) slot.classList.toggle('on', lv >= 1);
  else { setSheet(lv >= 2 ? (sheetState === 'open' ? 'open' : 'peek') : 'hidden'); if (fromList) window.scrollTo({ top: 0, behavior: REDUCED ? 'auto' : 'smooth' }); }
  markSel(); updateWave(); syncMonth(); kick();
}
function goHome() { S.row = -1; S.node = null; S.stock = null; afterNav(); }
function openLayer(k) { S.row = k; S.node = null; S.stock = null; afterNav(); }
function openNode(id, fromList) { const n = BY[id]; if (!n) return; S.row = n.row; S.node = id; S.stock = null; afterNav(fromList); }
function pickStock(code, fromList) { if (BOOK[code] && METRICS[S.metric].market==='tw') {showBook(code,S.node);return;}  if (S.stock === code) { if (!WIDE.matches) setSheet(sheetState === 'open' ? 'peek' : 'open'); return; } S.stock = code; afterNav(fromList); }
function up() { if (S.stock) S.stock = null; else if (S.node) S.node = null; else S.row = -1; afterNav(); }
const scopeKey = () => S.stock ? 'S:' + S.stock : S.node ? 'N:' + S.node : S.row >= 0 ? 'L:' + LAYERS[S.row].id : 'C';

/* ---------- 月份帶 ---------- */
const track = $('#track'), trackIn = $('#trackIn'), head = $('#head'), monthOut = $('#month'), playBtn = $('#play');
let trackW = 0, trendBox = null, trendMark = null, markW = 0;
function measureTrack() { trackW = trackIn.getBoundingClientRect().width; markW = trendBox ? trendBox.getBoundingClientRect().width : 0; }
let lastHeadX = -1;
function syncHead(dt) {
  const x = S.pos / (N - 1) * trackW;
  // On slow frames even subpixel DOM writes can force the whole dock to repaint.
  if (S.playing && dt > 25 && Math.abs(x - lastHeadX) < 1.5) return;
  lastHeadX = x;
  head.style.transform = `translate3d(${x.toFixed(1)}px,0,0)`;
  if (trendMark && !trendBox.hidden && (WIDE.matches || sheetState !== "hidden")) trendMark.style.transform = `translate3d(${(S.pos / (N - 1) * markW).toFixed(1)}px,0,0)`;
}
function stopTime() {
  S.playing=false;S.posT=S.pos;S.scrubbing=false;
  $('#currentMonth').disabled=S.pos>=N-1;
  playBtn.classList.remove('playing');playBtn.setAttribute('aria-label','播放');
  kick();
}
function seekMonth(index){
  stopTime();
  S.mi=S.posT=S.pos=clamp(Math.round(index),0,N-1);
  onMonth();syncHead(0);kick();
}
function currentMonth(){seekMonth(N-1);}
if(embedded){
  $('#dock').hidden=false;
  let finger=null;
  playBtn.onclick=()=>{
    if(S.playing){stopTime();return;}
    if(S.mi===N-1)seekMonth(0);
    S.playing=true;playBtn.classList.add('playing');playBtn.setAttribute('aria-label','暫停');kick();
  };
  $('#currentMonth').onclick=currentMonth;
  $('#prev').onclick=()=>seekMonth(S.mi-1);
  $('#next').onclick=()=>seekMonth(S.mi+1);
  function scrub(e){
    if(finger!==e.pointerId)return;
    const r=trackIn.getBoundingClientRect();
    const pos=clamp((e.clientX-r.left)/r.width,0,1)*(N-1);
    S.pos=S.posT=pos;
    if(Math.round(pos)!==S.mi){S.mi=Math.round(pos);onMonth();}
    syncHead(0);kick();
  }
  track.onpointerdown=e=>{
    if(!e.isPrimary||e.button!==0)return;
    stopTime();finger=e.pointerId;S.scrubbing=true;track.setPointerCapture(finger);scrub(e);
  };
  track.onpointermove=scrub;
  track.onpointerup=track.onpointercancel=track.onlostpointercapture=e=>{
    if(finger!==e.pointerId)return;
    finger=null;seekMonth(S.mi);
  };
  track.onkeydown=e=>{
    const move={ArrowLeft:S.mi-1,ArrowRight:S.mi+1,Home:0,End:N-1};
    if(Object.hasOwn(move,e.key)){e.preventDefault();seekMonth(move[e.key]);}
  };
  document.addEventListener('visibilitychange',()=>{if(document.hidden&&S.playing)stopTime();});
}
function sparkSVG(values, W, H, signed) {
  values=values.slice(0,Math.max(0,S.mi+1)); if(!values.length) return ""; const n=N, x=i=>i/(n-1)*W;
  if (signed) {
    const mx = Math.max(1, ...values.map(v => Math.abs(v || 0))), mid = H / 2, bw = W / n * .7; let s = `<line class="axis" x1="0" x2="${W}" y1="${mid}" y2="${mid}"/>`;
    values.forEach((v, i) => { if (!v) return; const h = Math.max(1, Math.abs(v) / mx * (H / 2 - 1)); s += `<rect class="${v > 0 ? 'up' : 'down'}" x="${(x(i) - bw / 2).toFixed(1)}" y="${(v > 0 ? mid - h : mid).toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}"/>`; });
    return s;
  }
  const mx = Math.max(1e-9, ...values.map(v => v || 0)); let d = '';
  values.forEach((v, i) => { d += (i ? 'L' : 'M') + x(i).toFixed(1) + ' ' + (H - 1 - (v || 0) / mx * (H - 4)).toFixed(1); });
  return `<path class="area" d="${d}L${x(values.length-1)} ${H}L0 ${H}Z"/><path class="line" d="${d}"/>`;
}
function updateWave() {
  const flow = METRICS[S.metric].kind === 'flow';
  $('#wave').innerHTML = METRICS[S.metric].unit ? '' : sparkSVG(SER[S.metric][scopeKey()] || [], 690, 34, flow);
  const v = $('#void'); v.hidden = !flow; if (flow) v.style.width = `calc(10px + ${((I0 - .5) / (N - 1) * 100).toFixed(2)}%)`;
}
(function years() { const box = $('#years'); MONTHS.forEach((m, i) => { if (m.slice(5) === '01') { const s = el('span', '', m.slice(0, 4)); s.style.left = (i / (N - 1) * 100) + '%'; box.append(s); } }); })();

/* ---------- 電腦右欄：全產業鏈前 6 個環節（點了直接展開到那個環節） ---------- */
const rankEls = new Map();
function rankNow() {
  const a = [], id = S.metric; for (const n of NODES) { const s = SER[id]['N:' + n.id], v = s ? s[S.mi] : null; if (v!=null && (v || METRICS[id].unit)) a.push({ id: n.id, v }); }
  return a.sort((p, q) => Math.abs(q.v) - Math.abs(p.v));
}
function renderRank(animate) {
  const m = METRICS[S.metric], list = WIDE.matches ? rankNow().slice(0, 6) : [], ol = $('#rank'), top = Math.abs(list[0]?.v) || 1;
  $('#rankCard').hidden = !list.length; $('#rankTitle').textContent = m.title; $('#rankMonth').textContent = MONTHS[S.mi];
  rankEls.forEach(li=>li.getAnimations().forEach(a=>a.cancel())); const first = new Map(); if (animate) rankEls.forEach((li, id) => first.set(id, li.getBoundingClientRect().top));
  const keep = new Set(list.map(r => r.id)); rankEls.forEach((li, id) => { if (!keep.has(id)) { li.remove(); rankEls.delete(id); } });
  list.forEach((r, i) => {
    let li = rankEls.get(r.id); const n = BY[r.id];
    if (!li) { li = el('li'); li.innerHTML = '<button class="row" type="button"><span class="rk"></span><span class="nm"></span><span class="ly"></span><span class="val"></span><span class="bar"><i></i></span></button>'; $('.nm', li).textContent = n.name; $('.ly', li).textContent = LAYERS[n.row].name; li.firstChild.addEventListener('click', () => openNode(n.id, true)); li._new = true; rankEls.set(r.id, li); }
    $('.rk', li).textContent = i + 1; const val = $('.val', li); val.textContent = fmtVal(m, r.v); if (m.kind === 'flow') val.dataset.sign = r.v >= 0 ? 'up' : 'down'; else delete val.dataset.sign;
    const bar = $('.bar i', li); bar.style.transform = `scaleX(${Math.max(.03, Math.abs(r.v) / top).toFixed(3)})`; bar.style.backgroundColor = rgb(colorFor(S.metric, r.v, 1));
    if (ol.children[i] !== li) ol.insertBefore(li, ol.children[i] || null);
  });
  rankEls.forEach((li, id) => {
    const fresh = li._new; li._new = false; if (!animate || REDUCED) return;
    if (fresh) { li.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: EASE }); return; }
    const d = first.get(id) - li.getBoundingClientRect().top; if (Math.abs(d) > 1) li.animate([{ transform: `translateY(${d}px)` }, { transform: 'none' }], { duration: 320, easing: EASE });
  });
  markSel();
}
const markSel = () => rankEls.forEach((li, k) => li.classList.toggle('sel', k === S.node));

/* ---------- 說明板：手機從月份帶上方浮起，電腦在右欄最上面 ---------- */
const detail = el('article', 'detail');
detail.innerHTML = '<header class="d-head" id="dHead"><span class="grab" aria-hidden="true"></span><div class="d-id"><span class="d-layer" id="dLayer"></span><h2 id="dName"></h2></div><div class="d-num"><b id="dVal"></b><span id="dSub"></span></div><button class="key icon" id="dClose" type="button" aria-label="收合這一層"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/></svg></button></header><div class="d-body" id="dBody"><p class="d-desc" id="dDesc"></p><div class="trend" id="trend"><svg viewBox="0 0 690 64" preserveAspectRatio="none" aria-hidden="true"></svg><div class="mark"></div><div class="ends"><span></span><span></span></div></div><div id="dMore"></div></div>';
const sheet = $('#sheet'), slot = $('#slot');
function mountDetail() {
  (WIDE.matches ? $('#slotIn') : $('#sheetIn')).append(detail); trendBox = $('#trend'); trendMark = $('.mark', trendBox);
}
function listHTML(title, rows) {   // 可以點的清單（這一層的環節、這個環節的個股）
  if (!rows.length) return '';
  return `<h3>${title}</h3><ol class="plist">` + rows.map(r => `<li><button class="row" type="button" data-kind="${r.kind}" data-id="${esc(r.id)}" data-key="${esc(r.key)}"${r.off ? ' data-off="1"' : ''}><span class="rk">${esc(r.rk)}</span><span class="nm">${esc(r.name)}${r.tag ? `<em>${esc(r.tag)}</em>` : ''}</span><span class="ly">${esc(r.sub)}</span><span class="val"></span><span class="bar"><i></i></span></button></li>`).join('') + '</ol>';
}
function plainList(title, rows, names, notes, otc) {
  if (!rows || !rows.length) return '';
  return `<h3>${title}</h3><ul class="stocks">` + rows.map(r => `<li><span class="cd">${esc(r[0])}</span><span class="nm">${esc(names[r[0]] || r[0])}${otc && OTC.has(r[0]) ? '<em>櫃</em>' : ''}${notes[r[0]] ? `<em>${esc(notes[r[0]])}</em>` : ''}</span><span class="rl">${esc(r[1])}</span></li>`).join('') + '</ul>';
}
const chips = (title, ids) => ids.length ? `<h3>${title}</h3><div class="chips">` + ids.map(id => `<button class="key" type="button" data-node="${id}">${esc(short(BY[id]))}</button>`).join('') + '</div>' : '';
function renderPanel() {
  const lv = level(); if (!lv) return;
  const m = METRICS[S.metric], mk = m.market; let eyebrow, title, desc = '', more = '';
  if (lv === 1) {
    const L = LAYERS[S.row]; eyebrow = `產業鏈第 ${S.row + 1} 層`; title = L.name;
    more = listHTML('環節', L.nodes.map((n, i) => ({ kind: 'node', id: n.id, key: 'N:' + n.id, rk: i + 1, name: n.name, sub: (n[mk] || []).length ? `${(n[mk] || []).length} 家公司` : (mk === 'tw' ? '沒有台股公司' : '沒有美股公司'), off: !(n[mk] || []).length })));
  } else if (lv === 2) {
    const n = BY[S.node]; eyebrow = LAYERS[n.row].name; title = n.name; desc = n.desc || '';
    more = listHTML(mk === 'tw' ? '台灣' : '美國', stocksOf(n, mk).map(s => ({ kind: 'stock', id: s.code, key: 'S:' + s.code, rk: s.code, name: s.name, tag: (mk === 'tw' && OTC.has(s.code) ? '櫃' : '') , sub: s.owner === n.id ? s.roles[n.id] : `${s.roles[n.id]}；金額算在「${short(BY[s.owner])}」`, off: s.owner !== n.id })))
      + (mk === 'tw' ? plainList('美國', n.us, CHAIN.us, CHAIN.usNote || {}, false) : plainList('台灣', n.tw, CHAIN.tw, CHAIN.twNote || {}, true))
      + (n.other && n.other.length ? '<h3>未上市與其他國家</h3><ul class="stocks other">' + n.other.slice(0, 4).map(r => `<li><span class="nm">${esc(r[0])}</span><span class="rl">${esc(r[1])}</span></li>`).join('') + '</ul>' : '')
      + chips('上游', n.up) + chips('下游', n.down);
  } else {
    const s = STK[mk][S.stock], n = BY[S.node]; eyebrow = n.name; title = s.code + ' ' + s.name; desc = s.roles[n.id] + (s.owner !== n.id ? `。這家公司的金額算在「${BY[s.owner].name}」。` : '。');
    more = chips('也出現在', s.nodes.filter(x => x !== n.id));
  }
  $('#dLayer').textContent = eyebrow; $('#dName').textContent = title; $('#dDesc').textContent = desc; $('#dDesc').hidden = !desc; $('#dMore').innerHTML = more;
  const ends = trendBox.querySelectorAll('.ends span'); ends[0].textContent = MONTHS[0]; ends[1].textContent = MONTHS[N - 1];
  $('svg', trendBox).innerHTML = sparkSVG(SER[S.metric][scopeKey()] || [], 690, 64, m.kind === 'flow');
  updatePanelNumbers(); measureTrack();
  if (!REDUCED) $('#dDesc').animate([{ opacity: 0, transform: 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 260, easing: EASE });
  $('#dBody').scrollTop = 0;
}
function updatePanelNumbers() {
  if (!level()) return;
  const id = S.metric, m = METRICS[id], key = scopeKey(), a = SER[id][key], v = a ? a[S.mi] : null, val = $('#dVal'), sub = $('#dSub');
  val.textContent = fmtVal(m, v); if (m.kind === 'flow' && v) val.dataset.sign = v > 0 ? 'up' : 'down'; else delete val.dataset.sign;
  if(m.unit) sub.textContent=m.label;
  else if (m.kind === 'flow') sub.textContent = m.who+'估計';
  else { const raw = RAW[m.market][key], prev = a && S.mi > 0 ? a[S.mi - 1] : null, d = v != null && prev != null ? v - prev : null; sub.innerHTML = fmtRaw(m, raw ? raw[S.mi] : null) + (d != null && Math.abs(d) >= .05 ? `<i class="${d > 0 ? 'up' : 'down'}">${d > 0 ? '▲' : '▼'}${Math.abs(d).toFixed(1)}</i>` : ''); }
  const rows = [...detail.querySelectorAll('.plist .row')], vs = rows.map(b => { const s = SER[id][b.dataset.key]; return b.dataset.off ? null : (s ? s[S.mi] : null); }), top = Math.max(1e-9, ...vs.map(x => Math.abs(x || 0)));
  rows.forEach((b, i) => {
    const x = vs[i], vEl = $('.val', b), bar = $('.bar i', b); vEl.textContent = x == null ? '' : fmtVal(m, x, true);
    if (m.kind === 'flow' && x) vEl.dataset.sign = x > 0 ? 'up' : 'down'; else delete vEl.dataset.sign;
    bar.style.transform = `scaleX(${x ? Math.max(.03, Math.abs(x) / top).toFixed(3) : 0})`; bar.style.backgroundColor = rgb(colorFor(id, x, b.dataset.kind === 'node' ? 1 : 2));
    b.parentNode.classList.toggle('sel', b.dataset.kind === 'stock' && b.dataset.id === S.stock);
  });
}
detail.addEventListener('click', e => {
  const row = e.target.closest('.plist .row'); if (row) { if (row.dataset.kind === 'node') openNode(row.dataset.id); else pickStock(row.dataset.id); return; }
  const chip = e.target.closest('[data-node]'); if (chip) { openNode(chip.dataset.node); return; }
  if (e.target.closest('#dClose')) up();
});
function setSheet(state) { sheetState = state; sheet.dataset.state = state; sheet.style.transform = ''; kick(); }
(function sheetDrag() {
  const headEl = $('#dHead', detail); let d = null;
  const offsetOf = state => { const H = sheet.offsetHeight; return state === 'open' ? 0 : state === 'peek' ? H - PEEK - TUCK : H; };
  headEl.addEventListener('pointerdown', e => { if (WIDE.matches || !e.isPrimary || e.button || e.target.closest('button')) return; d = { id: e.pointerId, x0: e.clientX, y0: e.clientY, t0: offsetOf(sheetState), H: sheet.offsetHeight, ly: e.clientY, lt: e.timeStamp, v: 0, moved: false }; headEl.setPointerCapture(e.pointerId); });
  headEl.addEventListener('pointermove', e => {
    if (!d || d.id !== e.pointerId) return; const dy = e.clientY - d.y0;
    if (gestureAxis(d,e)!=='y') return;
    sheet.classList.add('dragging'); sheet.style.transform = `translateY(${clamp(d.t0 + dy, 0, d.H)}px)`;
    const dt = e.timeStamp - d.lt; if (dt > 0) d.v = lerp(d.v, (e.clientY - d.ly) / dt, .6); d.ly = e.clientY; d.lt = e.timeStamp;
  });
  const end = e => {
    if (!d || d.id !== e.pointerId) return; const k = d; d = null; sheet.classList.remove('dragging');
    if (e.type!=='pointerup' || gestureAxis(k,e)==='x') { setSheet(sheetState); return; }
    if (!k.axis) { setSheet(sheetState === 'open' ? 'peek' : 'open'); return; }
    const y = clamp(k.t0 + (e.clientY - k.y0), 0, k.H), peekY = k.H - PEEK - TUCK;
    let next; if (k.v > .45) next = y < peekY - 20 ? 'peek' : 'hidden'; else if (k.v < -.45) next = 'open'; else next = y < peekY / 2 ? 'open' : y < peekY + 30 ? 'peek' : 'hidden';
    if (next === 'hidden') { S.stock = null; S.node = null; afterNav(); } else setSheet(next);
  };
  headEl.addEventListener('pointerup', end); headEl.addEventListener('pointercancel', end); headEl.addEventListener('lostpointercapture', end);
})();

/* ---------- 指標切換 ---------- */
const seg = $('#seg'), pill = $('#pill');
function setMetric(id) {
  if (id === S.metric) return; const was = METRICS[S.metric].market; S.metric = id;
  seg.style.setProperty('--i', METRICS[id].unit ? 4 : ['tw','foreign','trust','us'].indexOf(id));
  $('#modeLabel').textContent=METRICS[id].label||'更多';
  $('#mode').classList.toggle('active',!!METRICS[id].unit);
  const metric=METRICS[id];
  const basis=$('#basis');
  basis.textContent=metric.who ? `${metric.who}淨額估計（億）` : metric.basis||'';
  if(metric.who)basis.append(el('b','buy','＋ 買超'),el('b','sell','− 賣超'));
  basis.hidden=!basis.textContent;layout();
  seg.querySelectorAll('button').forEach(b => b.setAttribute('aria-selected', String(b.dataset.m === id)));
  if (METRICS[id].market !== was) S.stock = null;
  onMonth(); afterNav();
}
seg.addEventListener('click', e => { const b = e.target.closest('button[data-m]'); if (b) setMetric(b.dataset.m); });
function onMonth() { monthScale();
  const m = METRICS[S.metric]; monthOut.textContent = MONTHS[S.mi];
  const missing=m.kind==='share'&&!TOT[m.market][S.mi];
  const stamp=$('#atlasStamp');
  if(stamp){
    const past=S.mi<N-1;
    stamp.toggleAttribute('data-history',past);
    stamp.textContent=past?'回放 · '+MONTHS[S.mi]:missing?'本月缺資料':PACK.market[MONTHS[S.mi]]?.end||MONTHS[S.mi];
  }
  $('#currentMonth').disabled=S.mi===N-1&&!S.playing;
  $('#prev').disabled=S.mi<=0;$('#next').disabled=S.mi===N-1;
  track.setAttribute('aria-valuemin', 0); track.setAttribute('aria-valuemax', N - 1); track.setAttribute('aria-valuenow', S.mi); track.setAttribute('aria-valuetext', MONTHS[S.mi]);
  $('#legend').hidden = true;
  const none = m.kind === 'flow' && S.mi < I0; pill.hidden = !none; if (none) pill.textContent = `${m.who}資料自 ${MONTHS[I0]} 起`;
  updateWave(); renderRank(!S.scrubbing); updatePanelNumbers(); syncMonth();
}

/* ---------- 搜尋 ---------- */
(function search() {
  const top = $('#top'), q = $('#q'), box = $('#results'), key = $('#searchKey'), index = [];
  NODES.forEach(n => {
    index.push({ label: n.name, sub: LAYERS[n.row].name, node: n.id, text: n.name.toLowerCase() });
    ['tw', 'us'].forEach(mk => stocksOf(n, mk).forEach(s => index.push({ label: s.code + ' ' + s.name, sub: n.name, node: n.id, code: s.code, market: mk, text: (s.code + ' ' + s.name).toLowerCase() })));
    (n.other || []).forEach(r => index.push({ label: r[0], sub: n.name, node: n.id, text: r[0].toLowerCase() }));
  });
  const close = () => { box.hidden = true; if (!WIDE.matches) { top.classList.remove('searching'); q.value = ''; } };
  function go(f) {
    close(); q.blur();
    if (route!=="atlas") changeRoute("atlas");
    if (f.market && METRICS[S.metric].market !== f.market) setMetric(f.market === 'us' ? 'us' : 'tw');
    openNode(f.node, true); if (f.code) pickStock(f.code, true);
  }
  function run() {
    const s = q.value.trim().toLowerCase(); if (!s) { box.hidden = true; return; }
    const found = index.filter(x => x.text.includes(s)).slice(0, 12); box.innerHTML = '';
    if (!found.length) box.append(el('div', 'none', '找不到這家公司或這個環節'));
    found.forEach(f => { const b = el('button'); b.type = 'button'; b.append(el('b', '', f.label), el('span', '', f.sub)); b.addEventListener('click', () => go(f)); box.append(b); });
    box.hidden = false;
  }
  q.addEventListener('input', run); q.addEventListener('focus', run);
  q.addEventListener('keydown', e => { if (e.key === 'Escape') { close(); q.blur(); } else if (e.key === 'Enter') { const b = $('button', box); if (b) b.click(); } });
  key.addEventListener('click', () => { if (top.classList.toggle('searching')) q.focus(); else close(); });
  scope.addEventListener('pointerdown', e => { if (!e.target.closest('#search')) close(); });
})();

/* ---------- 起動 ---------- */
let hasRail = false;
function layout() {
  if (route!=="atlas") return;
  const wide = WIDE.matches, dock = $('#dock');
  themeRoot.style.setProperty('--dock-h', (wide ? 0 : dock.offsetHeight) + 'px');
  if (wide) view.style.height = ''; else view.style.height = clamp(window.innerHeight - (view.getBoundingClientRect().top + window.scrollY) - dock.offsetHeight - parseFloat(getComputedStyle(dock).bottom) - 8, embedded?245:310, 720) + 'px';
  hasRail = embedded?!wide:getComputedStyle(routes).position === "fixed";
}
function resize() {
  const r = view.getBoundingClientRect(); if (!r.width || !r.height) return;
  vw = r.width; vh = r.height; DPR = Math.min(window.devicePixelRatio || 1, 2.5);
  const w=Math.round(vw*DPR), h=Math.round(vh*DPR);
  if(cv.width!==w || cv.height!==h){
    cv.width=w;cv.height=h;
    if(S.mi>=0 && ents.size)draw();
  }
  measureTrack(); kick();
}
const book=$('#book'), lift=$('#lift'), peers=$('#peers'), page=$('#page');
const studyScroll=$('#studyScroll'), tabs=$('#tabs');
const {taipeiDay,density,aggregate}=window.researchPeriod;
const asOf=taipeiDay(),thisMonth=asOf.slice(0,7);
const currentStock=code=>FOCUS.close.day<=asOf && FOCUS.close.day.startsWith(thisMonth)?FOCUS.stocks[code]:null;
const stockTape=new Map();
function fetchTape(code){
  if(stockTape.has(code)||BOOK[code]?.candles.at(-1)?.[0]===dataAt(S.mi)?.end)return;
  stockTape.set(code,null);
  readPrivate(`/api/stocks/${encodeURIComponent(code)}/analysis`).then(data=>{
    if(data.code!==code||!data.as_of||data.as_of>asOf||data.qa?.blocking||!Array.isArray(data.bars))return;
    const last=BOOK[code]?.candles.at(-1)?.[0];
    if(!last||data.as_of<=last)return;
    const rows=data.bars.filter(r=>r.date<=data.as_of && [r.open,r.high,r.low,r.close].every(n=>Number.isFinite(n)&&n>0));
    if(!rows.length||rows.at(-1).date!==data.as_of||rows.some((r,j)=>j>0&&r.date<=rows[j-1].date))return;
    const flows=new Map((data.institutional||[]).map(r=>[r.date,r]));
    const joined=rows.map(r=>({t:r.date,label:r.date,open:r.open,high:r.high,low:r.low,close:r.close,volume:r.volume,foreign:flows.get(r.date)?.foreign??null,trust:flows.get(r.date)?.trust??null}));
    stockTape.set(code,{rows:joined,day:data.as_of,levels:data.levels});
    if(stock!==code||!book.open)return;
    if(!book.classList.contains('full')){
      const sample=joined.slice(-40).map(r=>[r.t,r.open,r.high,r.low,r.close,r.volume]);
      $('#smallPlot').innerHTML=chart(sample,true);$('#smallPlot').append(el('small','plotStamp','日線至 '+data.as_of));
    }
    if(book.classList.contains('full')){
      studyPages.delete(1);
      if(tab===1)renderStudy(true);
    }
    syncQuote();
  }).catch(()=>stockTape.delete(code));
}
function syncQuote(){
  const q=currentStock(stock),tape=stockTape.get(stock),useTape=tape&&tape.day.startsWith(thisMonth)&&(!q||tape.day>=FOCUS.close.day);
  if(!q&&!useTape)return;
  const stamp=useTape?tape.day:FOCUS.close.day;
  const pct=useTape?change(tape.rows.at(-1).close,tape.rows.at(-2)?.close):q.pct;
  $('#ticker').textContent=stock+'　'+stamp;
  $('#price').textContent=fmtPrice(useTape?tape.rows.at(-1).close:q.price);
  $('#delta').textContent='日漲跌 '+signed(pct);$('#delta').dataset.dir=dir(pct);
}
let stock, origin, tab=0, savingFocus=null, reviewMonth=null;

const pair=(name,value,v)=>`<div class="pair"><span>${name}</span><b data-dir="${dir(v)}">${value}</b></div>`;
const valAt=(key,id='tw',idx=S.mi)=>SER[id][key]?.[idx];
const netColumns='<span>外資</span><span>投信</span>';

const turnover=(id,i)=>RAW.tw['N:'+id]?.[i];

$('#about').onclick=()=>{stopTime();$('#info').showModal();};
const picker=$('#picker'), mode=$('#mode');
function placePicker(){
  const box=mode.getBoundingClientRect();
  picker.style.setProperty('--px',Math.max(12,Math.min(innerWidth-292,box.right-280))+'px');
  picker.style.setProperty('--py',Math.max(12,Math.min(innerHeight-326,box.bottom+10))+'px');
}
mode.onclick=()=>{
  stopTime();placePicker();
  for(const b of picker.querySelectorAll('[data-choice]'))b.setAttribute('aria-pressed',b.dataset.choice===S.metric);
  mode.setAttribute('aria-expanded','true');picker.showModal();
  ($('#picker [aria-pressed=true]')||$('#picker [data-choice]')).focus({preventScroll:true});
  if(!REDUCED)picker.animate([{opacity:0,transform:WIDE.matches?'translateY(-8px) scale(.96)':'translateY(100%)'},{opacity:1,transform:'none'}],{duration:340,easing:EASE});
};
window.addEventListener('resize',()=>{if(picker.open)placePicker();});
picker.onclose=()=>mode.setAttribute('aria-expanded','false');
picker.onclick=e=>{
  const b=e.target.closest('[data-choice]');
  if(b){picker.close();setMetric(b.dataset.choice);return;}
  if(e.target.closest('#pickerClose') || (e.target===picker && !picker.matches(':hover')))picker.close();
};
picker.onkeydown=e=>{
  if(e.key==='Escape'){e.preventDefault();e.stopPropagation();picker.close();return;}
  if(!['ArrowDown','ArrowUp','Home','End'].includes(e.key))return;
  e.preventDefault();const list=[...picker.querySelectorAll('[data-choice]')];
  const i=list.indexOf(scope.activeElement);
  list[e.key==='Home'?0:e.key==='End'?list.length-1:(i+(e.key==='ArrowUp'?-1:1)+list.length)%list.length].focus();
};
let startY;
picker.onpointerdown=e=>{
  const r=picker.getBoundingClientRect();
  if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom){picker.close();return;}
  if(e.target.closest('header')&&!e.target.closest('button')){startY=e.clientY;picker.setPointerCapture(e.pointerId);}
};
picker.onpointerup=e=>{if(startY!=null && e.clientY-startY>48)picker.close();startY=null;};
picker.onpointercancel=()=>startY=null;
const mini=el('div');mini.id='nodeInfo';$('#dMore',detail).before(mini);
function syncMonth(){
  if(S.mi<0)return;
  updateAlerts();
  $('#prev').disabled=S.mi===0;$('#next').disabled=S.mi===N-1;
  if(level()){
    trendBox.hidden=!!METRICS[S.metric].unit;
    if(!trendBox.hidden)$('svg',trendBox).innerHTML=sparkSVG(SER[S.metric][scopeKey()]||[],690,64,METRICS[S.metric].kind==='flow');
  }
  mini.innerHTML='';
  if(S.node && !S.stock && S.metric!=='us'){
    const n=BY[S.node], cs=stocksOf(n,'tw').filter(s=>s.owner===n.id), i=S.mi;
    const mom=change(turnover(n.id,i),turnover(n.id,i-1));
    let text=mom!=null ? `成交額月變動 ${signed(mom)}`:'';
    if(cs.length && i>=I0){
      const values=byInvestor.map(id=>valAt('N:'+n.id,id));
      const counts=byInvestor.map(id=>{
        const data=cs.map(s=>valAt('S:'+s.code,id)).filter(Number.isFinite);
        return data.length?`${data.filter(x=>x>0).length}／${data.length} 家`:'—';
      });
      text+=`<div class="totals"><div class="splitGrid"><span>估計（億）</span>${netColumns}</div><div class="splitGrid"><span>買賣超</span>${flowCells(values,false,'b')}</div><div class="splitGrid"><span>買超家數</span>${counts.map(x=>`<span>${x}</span>`).join('')}</div></div>`;
    }
    const peer=n.down[0]||n.up[0];
    mini.innerHTML=(text?`<div id="summary">${text}</div>`:'')+`<div id="segmentActions"><button class="key" data-peer="${n.id}">同業比較</button>${peer?`<button class="key ink" data-peer="${n.id},${peer}">對照${n.down.length?'下':'上'}游 ›</button>`:''}</div>`;
  }
  if(book.open)refreshBook();
}
function compareRows(id,kind){
  const n=BY[id];
  const rows=stocksOf(n,'tw').map(s=>({s,v:valAt('S:'+s.code,kind)}));
  rows.sort((a,b)=>(b.v??-Infinity)-(a.v??-Infinity));
  if(!rows.length)return note('此環節無台股資料');
  if(byInvestor.includes(kind))return `<div class="splitGrid"><span>公司</span>${netColumns}</div>`+rows.map(({s})=>`<button class="comp splitGrid" data-code="${s.code}" data-sector="${id}"><span>${esc(s.name)} <small>${s.code}</small><small class="product">${esc(s.roles[id])}</small></span>${flowCells(monthFlows(s.code,S.mi),false,'b')}</button>`).join('');
  return rows.map(({s,v})=>`<button class="comp ${book.open&&s.code===stock?'current':''}" data-code="${s.code}" data-sector="${id}"><span>${esc(s.name)} <small>${s.code}</small></span><span>${esc(s.roles[id])}</span><b data-dir="${METRICS[kind].unit&&kind!=='pe'?dir(v):''}">${fmtVal(METRICS[kind],v)}</b></button>`).join('');
}
let peerIds=[];
function openPeers(ids){
  peerIds=ids;
  stopTime();
  const k=METRICS[S.metric].unit||byInvestor.includes(S.metric)?S.metric:S.mi>=I0?'foreign':'tw';
  peers.innerHTML=`<form method="dialog"><button class="key" aria-label="關閉比較">×</button></form><h2 id="peerTitle">${ids.length>1?'相鄰環節':'同業比較'}</h2><p class="note">${MONTHS[S.mi]}　${byInvestor.includes(k)?`淨額估計（億） · ${S.mi<I0?'尚無資料':'按'+METRICS[k].who+'排序'}`:k==='tw'?'鏈內成交占比':extended[k][1]}</p>`+ids.map(id=>`<h3>${esc(BY[id].name)}</h3>${compareRows(id,k)}`).join('');
  peers.dataset.month=MONTHS[S.mi];
  if(!peers.open)peers.showModal();
}
mini.addEventListener('click',e=>{const b=e.target.closest('[data-peer]');if(b)openPeers(b.dataset.peer.split(','));});
function chooseCompany(e){
  const b=e.target.closest('[data-code]');if(!b)return;
  showBook(b.dataset.code,b.dataset.sector);
}
peers.addEventListener('click',chooseCompany);
page.addEventListener('click',chooseCompany);
function candles(i,limit=45){
  const b=BOOK[stock];
  return b.candles.filter(r=>r[0].slice(0,7)<=MONTHS[i]).slice(-limit);
}
function chart(rows,compact=false,bars=false){
  return priceChart(rows,compact,bars,BOOK[stock].candles.length>0);
}
function connectChart(rows){
  const g=$('.chart',page);if(!g)return;
  const width=g.viewBox.baseVal.width;
  const select=i=>{
    const [d,o,h,l,p]=rows[i];
    const fields=BOOK[stock].candles.length?[d,`開 ${o}`,`高 ${h}`,`低 ${l}`,`收 ${p}`]:[d,`收 ${p}`];
    $('#readout').replaceChildren(...fields.map(v=>el('span','',v)));
    const cursor=$('#cursor',g),x=5+(width-60)*i/(rows.length-1);
    cursor.setAttribute('x1',x);cursor.setAttribute('x2',x);cursor.setAttribute('visibility','visible');
  };
  g.onpointerdown=g.onpointermove=e=>{const r=g.getBoundingClientRect();select(clamp(Math.round(((e.clientX-r.left)/r.width*width-5)/(width-60)*(rows.length-1)),0,rows.length-1));};
  select(rows.length-1);
}
function showBook(code,node){
  if(embedded){currentMonth();location.assign('/v2/stock.html?code='+encodeURIComponent(code)+'#atlas');return;}
  stopTime();stock=code;origin=node;tab=0;fetchTape(code);
  const fresh=!book.open;
  if(fresh){
    const direct=route!=='atlas';
    reviewMonth=$('#pulse').open?S.mi:null;
    savingFocus=scope.activeElement;book.classList.toggle('full',direct);$('#study').hidden=!direct;$('#brief').hidden=direct;
    book.showModal();book.classList.add('shown');
    const tile=ents.get('S:'+node+':tw:'+code);
    const source=cv.getBoundingClientRect(), dest=book.getBoundingClientRect();
    const fromMap=!direct && tile?.live && !peers.open && sheetState!=='open';
    const dx=fromMap?source.left+tile.x+tile.w/2-dest.left-dest.width/2:0;
    const dy=fromMap?source.top+tile.y+tile.h/2-dest.top-dest.height/2:48;
    if(!REDUCED)lift.animate([{transform:`translate(${dx}px,${dy}px) scale(${fromMap ? .58 : .96})`,opacity:0},{transform:'none',opacity:1}],{duration:390,easing:EASE});
  }
  refreshBook();
}
function hideBook(){
  kplot?.cancelDrawing();book.classList.remove('focused','techOpen');interval='日';
  book.classList.remove('shown');book.close();
  if(reviewMonth!=null && S.mi!==reviewMonth){
    S.pos=S.posT=S.mi=reviewMonth;onMonth();kick();
  }
  reviewMonth=null;
  if(route!=='atlas' && !desk.classList.contains('daily') && $('#deskDate').textContent!==MONTHS[S.mi])drawDesk();
  if(peers.open && peers.dataset.month!==MONTHS[S.mi]){
    const scroll=peers.scrollTop;openPeers(peerIds);peers.scrollTop=scroll;
  }
  savingFocus?.focus({preventScroll:true});
}
function expand(){
  const y=REDUCED?0:lift.getBoundingClientRect().top;
  book.classList.add('full');$('#brief').hidden=true;$('#study').hidden=false;
  renderStudy();
  if(!REDUCED){
    const dy=y-lift.getBoundingClientRect().top;
    if(Math.abs(dy)>1)lift.animate([{transform:`translateY(${dy}px)`},{transform:'none'}],{duration:280,easing:EASE});
  }
}
$('#more').onclick=expand;$('#return').onclick=hideBook;
book.oncancel=e=>{e.preventDefault();hideBook();};
let outside=false;
book.onpointerdown=e=>{outside=e.target===book;};
book.onclick=e=>{if(outside && e.target===book)hideBook();outside=false;};
// Let only drag handles own their fling; the content, chart and tool rail keep native gestures.
for(const handle of [$('#grip'),$('#brief'),$('#dHead',detail),$('#picker header')]){
  handle.addEventListener('touchmove',e=>{
    if(e.cancelable && e.touches.length===1 && !e.target.closest('button'))e.preventDefault();
  },{passive:false});
}
bindDrag(lift,book,hideBook,expand);
function refreshBook(){
  if(!quickOpen)refreshWatch();
  const b=BOOK[stock],s=STK.tw[stock],i=S.mi,p=b.price[MONTHS[i]],d=valAt('S:'+stock,'chg');
  $('#company').textContent=s.name;$('#price').textContent=fmtPrice(p?.[1]);
  $('#role').textContent=short(BY[origin])+'  /  '+s.roles[origin];
  $('#ticker').textContent=stock+'　'+(p?.[0]||MONTHS[i]);
  $('#delta').textContent=p?'月漲跌 '+signed(d):'缺當月報價';$('#delta').dataset.dir=dir(d);
  const rows=candles(i,40);
  $('#smallPlot').innerHTML=p?chart(rows,true):note('此月無完整報價');
  const [foreign,trust]=monthFlows(stock,i);
  const live=currentStock(stock);
  const facts=live?[['營收年增',signed(live.yoy),live.yoy],['累計年增',signed(live.ytd),live.ytd],['外資淨股數',netText(live.foreign,'股'),live.foreign],['投信淨股數',netText(live.trust,'股'),live.trust]]:
    [['營收年增',signed(valAt('S:'+stock,'rev'))],['本益比',peText(b.pe[MONTHS[i]]?.[1])],['外資估計',netText(foreign),foreign],['投信估計',netText(trust),trust]];
  if(live && rows.length && rows.at(-1)[0]!==FOCUS.close.day)$('#smallPlot').append(el('small','plotStamp','日線至 '+rows.at(-1)[0]));
  $('#quickFacts').innerHTML=facts.map(([k,v,value])=>`<div>${k}<b data-dir="${dir(value)}">${v}</b></div>`).join('');
  syncQuote();
  if(book.classList.contains('full'))renderStudy();
}
let shares=false;
function flowCells(values,asShares,tag='td'){
  return values.map(v=>`<${tag} data-dir="${dir(v)}">${netText(v,asShares?'股':'')}</${tag}>`).join('');
}
function flowTable(label,rows){
  return `<table class="flowTable"><thead><tr><th scope="col">${label}</th><th scope="col">外資</th><th scope="col">投信</th></tr></thead><tbody>${rows.map(([t,values])=>`<tr><th scope="row">${t}</th>${flowCells(values,shares)}</tr>`).join('')}</tbody></table>`;
}
function chipView(i){
  const trades=BOOK[stock].trades, month=MONTHS[i], days=trades[month];
  if(!days?.length)return '<h3>外資與投信</h3>'+note(`尚無完整月份資料，自 ${MONTHS[I0]} 起提供。`);
  const history=MONTHS.slice(I0,i+1).flatMap(m=>trades[m]||[]);
  const [a,b]=monthFlows(stock,i,shares);
  const direction=v=>v==null?'缺資料':v>0?'買超':v<0?'賣超':'持平';
  const windows=[['本月', [a,b]],...[5,10,20].map(n=>[`近 ${n} 日`,history.length>=n?separate(history.slice(-n),shares):[null,null]])];
  const prior=[];
  for(let j=i-1;j>=Math.max(I0,i-6);j--)prior.push([MONTHS[j],monthFlows(stock,j,shares)]);
  const limit=Math.max(Math.abs(a||0),Math.abs(b||0),.00001);
  const side=(label,v)=>`<div><span>${label} · ${direction(v)}</span><b data-dir="${dir(v)}">${netText(v,shares?'股':' 億')}</b>${balanceTrack(v,limit)}</div>`;
  return `<section class="studyCard investorCard"><div class="studyCap"><span>本月法人動向</span><small>${days.length} 個交易日</small></div>
    <div class="investors">${side('外資',a)}${side('投信',b)}</div>
    <div id="units"><button data-unit="amount" aria-pressed="${!shares}">估計金額（億）</button><button data-unit="shares" aria-pressed="${shares}">淨股數（股）</button></div></section>`+
    `<section class="studyCard">${flowTable('期間',windows.slice(1))}${note(`截至 ${days.at(-1)[0]}`)}</section>`+
    `<div id="dailyFlow">${expandablePlot({id:'stockFlow',label:'外資與投信',unit:shares?'股':'估計億元',history:days.map(r=>[r[0],...separate([r],shares)])},history.slice(-60).map(r=>[r[0],...separate([r],shares)]),true)}</div>`+
    (prior.length?'<section class="studyCard"><h3>過去月份</h3>'+flowTable('月份',prior)+'</section>':'')+
    '<details><summary>外資與投信口徑</summary><p>外資含陸資及外資自營商。金額按每日淨股數乘當日收盤價估計，並非實際成交金額。</p></details>';
}
function performanceCard(i,delta,peerRate) {
  const rel=delta==null||peerRate==null?null:delta-peerRate;
  const max=Math.max(.01,Math.abs(delta||0),Math.abs(peerRate||0));
  const row=(label,value)=>`<div class="peerPulse"><span>${label}</span>${balanceTrack(value,max)}<b data-dir="${dir(value)}">${signed(value)}</b></div>`;
  const read=rel==null?'同業資料不足':Math.abs(rel)<.05?'與同業持平':`${rel>0?'領先':'落後'}同業 ${number(Math.abs(rel))} 個百分點`;
  return `<section class="studyCard comparePulse"><div class="studyCap"><span>相對強弱</span><small>${MONTHS[i]}</small></div>
    <h3>${read}</h3>${row(companyName(stock),delta)}${row('同業中位數',peerRate)}
    <small>${esc(BY[origin].name)} · 月漲跌</small></section>`;
}
function balanceTrack(v,max){
  if(!Number.isFinite(v))return '<span class="balanceTrack"></span>';
  return `<span class="balanceTrack" aria-hidden="true"><i data-dir="${dir(v)}" style="--fill:${Math.min(1,Math.abs(v)/max)}"></i></span>`;
}
const visibleRevenue=(b,i)=>known(b.revenue,i).filter(r=>r[0]<=dataAt(i).end&&Number.isFinite(r[2])).slice(-12);
function revenueCard(b,i) {
  const rows=visibleRevenue(b,i);
  if(!rows.length)return `<section class="studyCard"><h3>月營收</h3>${note('尚無可用營收')}</section>`;
  const max=Math.max(.01,...rows.map(r=>r[2]));
  const bars=rows.map(([day,month,value,growth],k)=>`<button type="button" data-rev="${k}" aria-label="${esc(month)}，${number(value,2)} 億，年增 ${signed(growth)}" aria-pressed="${k===rows.length-1}" style="--fill:${Math.max(0,value)/max}"><i></i></button>`).join('');
  const [day,month,value,growth]=rows.at(-1);
  return `<section class="studyCard revenueCard"><div class="studyCap"><span>月營收</span><small id="revMonth">${month}</small></div>
    <div class="studyValues"><strong id="revAmount">${number(value,2)} 億</strong><b id="revChange" data-dir="${dir(growth)}">年增 ${signed(growth)}</b></div>
    <div class="revenueBars" role="group" aria-label="各月營收">${bars}</div>
    <div class="studyCap"><small>${rows[0][1]}</small><small>${month}</small></div>
    <small id="revKnown">可用日 ${day}</small></section>`;
}
function financialStudy(b,i,profit,pe){
  const section=profit?`<div class="studyCap"><span>${profit[1]} 累計財報</span><small>可用日 ${profit[0]}</small></div>
    <div class="detailStats">${pair('累計 EPS',profit[2]==null?'—':number(profit[2],2)+' 元')}${pair('累計毛利率',profit[3]==null?'—':number(profit[3])+'%')}</div>`:note('尚無可用財報');
  return revenueCard(b,i)+`<section class="studyCard reportCard">${section}${valuationView(stock,i,profit,pe)}</section>`;
}
function peerStudy(i,delta) {
  const peers=stocksOf(BY[origin],'tw').map(s=>({s,v:valAt('S:'+s.code,'chg',i)})).sort((a,b)=>(b.v??-Infinity)-(a.v??-Infinity));
  const max=Math.max(.01,...peers.map(r=>Math.abs(r.v||0)));
  const list=peers.map(({s,v},index)=>`<button class="peerStock${s.code===stock?' here':''}" data-code="${s.code}" data-sector="${esc(origin)}">
    <span>${index+1}</span><span>${esc(s.name)} <small>${s.code}</small><small>${esc(s.roles[origin]||'')}</small></span>
    <span><b data-dir="${dir(v)}">${signed(v)}</b>${balanceTrack(v,max)}</span></button>`);
  return performanceCard(i,delta,valAt('N:'+origin,'chg',i))+`<section class="studyCard peerList"><div class="studyCap"><span>${esc(BY[origin].name)}</span><small>月漲跌</small></div>${swipePages(list,5)}</section>`+relatedView(origin,i);
}
const studyPages=new Map();
function renderStudy(switching=false){
  if(!switching)studyPages.clear();
  const i=S.mi,b=BOOK[stock],m=MONTHS[i],p=closing(stock,i),prev=closing(stock,i-1),delta=change(p,prev);
  const profit=lastKnown(b.profit,i),pe=b.pe[m];
  const last=stockTape.get(stock)?.day||b.candles.at(-1)?.[0]||m;
  const basis=tab===1?last:tab===5?thisMonth:dataAt(i).end;
  $('#studyStamp').textContent=tab===5?`${thisMonth} · 個股消息`:`${basis.startsWith(thisMonth)?'資料日':'最近完整資料'} ${basis}`;
  book.classList.toggle('techOpen',tab===1);
  if(tab!==1&&chartPanel.isConnected){book.classList.remove('focused');kplot?.cancelDrawing();if(kplot)showTools(false);}
  tabs.style.setProperty('--selected',tab);
  [...tabs.children].forEach((btn,k)=>btn.setAttribute('aria-pressed',k===tab));
  page.dataset.view=String(tab);
  studyScroll.scrollTop=0;
  if(studyPages.has(tab)) {
    page.replaceChildren(...studyPages.get(tab));
    return;
  }
  const rows=tab<=1?candles(i,tab===1?48:35):[];
  let body='';
  if(tab===0||tab===1){
    if(tab===0){
      if(accountStock)body+='<div id="playbookSlot"></div>';
      body+=pricePlan(stock,i)+performanceCard(i,delta,valAt('N:'+origin,'chg',i));
    }
    if(p && rows.length>=2){
      body+=tab===1?'<div id="chartSlot"></div>':`<section class="studyCard overviewK"><div class="chartCap"><strong>日 K</strong><span>${rows[0][0]} — ${rows.at(-1)[0]}</span></div>`+chart(rows,false,true)+'<div id="readout"></div></section>';
      if(tab===0){
        const [foreign,trust]=monthFlows(stock,i);
        body+='<section class="studyCard snapshotGrid">'+pair('外資估計',netText(foreign),foreign)+pair('投信估計',netText(trust),trust)+pair('本益比',pe?number(pe[1])+' 倍':'—')+'</section>';
        body+=priceContext(stock,i);
      }
    }else body+=note('未收錄這個月的完整走勢。');
  }else if(tab===2){
    body=financialStudy(b,i,profit,pe);
  }else if(tab===3){
    body=chipView(i);
  }else if(tab===4){
    body=peerStudy(i,delta);
  }else{
    body='<div id="stockEvents" aria-live="polite">讀取個股消息…</div>';
  }
  page.innerHTML=body;
  if(tab===0&&accountStock&&window.stockPlaybook){
    const slot=$('#playbookSlot',page),quick=$('#quickPlaybook .playbookCard');
    if(quick?.dataset.playbook===stock)slot.append(quick);
    else {
      const strip=$('.pricePlan .levelStrip',page),record=levelAt(stock,i);
      if(strip&&record&&window.stockPlaybook.renderQuote(strip,stock,barsAt(stock,i,'日'),record)){
        strip.className='quotePlot';
        $('.overviewK',page)?.remove();
      }
    }
  }
  if(tab===5){
    const code=stock,host=$('#stockEvents');
    stockNews(code,host,{active:()=>host.isConnected&&stock===code,sector:`產業鏈　${short(BY[origin])}`,
      notices:FOCUS.notices||[],q:currentStock(code),day:FOCUS.close.day,signed});
  }
  if($('#chartSlot'))mountChart();
  const evidence=$('#signalBasis',page);
  if(evidence)evidence.ontoggle=()=>{if(evidence.open)$('.examples',evidence).innerHTML=pastSetups(stock,i);};
  if(tab===0&&$('.overviewK',page))connectChart(rows);
  if(tab!==5)studyPages.set(tab,[...page.childNodes]);
}
function selectTab(b){
  const next=[...tabs.children].indexOf(b);
  if(next>=0 && next!==tab){tab=next;renderStudy(true);}
}
// The browser may omit click after a sheet drag, or dispatch it to a different control after reflow.
let tabTap=null;
tabs.addEventListener('touchstart',e=>{
  const button=e.target.closest('button');
  tabTap=e.touches.length===1&&button?{button,start:e.touches[0],scroll:studyScroll.scrollTop}:null;
},{passive:true});
function withinTap(t){
  return tabTap && t && t.identifier===tabTap.start.identifier &&
    Math.hypot(t.clientX-tabTap.start.clientX,t.clientY-tabTap.start.clientY)<=8 &&
    Math.abs(studyScroll.scrollTop-tabTap.scroll)<=1;
}
tabs.addEventListener('touchmove',e=>{
  if(e.touches.length!==1 || !withinTap(e.touches[0]))tabTap=null;
},{passive:true});
tabs.addEventListener('touchcancel',()=>{tabTap=null;});
tabs.addEventListener('touchend',e=>{
  const t=e.changedTouches[0];
  if(e.cancelable)e.preventDefault();
  const button=!e.touches.length && withinTap(t) && tabTap.button;
  tabTap=null;
  if(button && button.contains(scope.elementFromPoint(t.clientX,t.clientY)))selectTab(button);
},{passive:false});
$('#study').addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b)return;
  if(b.dataset.rev!=null){
    const [day,m,v,g]=visibleRevenue(BOOK[stock],S.mi)[Number(b.dataset.rev)];
    for(const btn of b.parentNode.children)btn.setAttribute('aria-pressed',String(btn===b));
    $('#revMonth').textContent=m;$('#revKnown').textContent='可用日 '+day;
    $('#revAmount').textContent=number(v,2)+' 億';
    $('#revChange').textContent='年增 '+signed(g);$('#revChange').dataset.dir=dir(g);
  }else if(b.dataset.unit){
    const rail=$('#dailyFlow .dayRail');
    const open=$('#dailyFlow .plotToggle')?.getAttribute('aria-expanded')==='true';
    const offset=open?(rail.scrollWidth-rail.clientWidth-rail.scrollLeft)/Number(rail.dataset.pitch):0;
    shares=b.dataset.unit==='shares';studyPages.delete(3);renderStudy(true);
    if(open){
      zoomPlot($('#dailyFlow .reading'));
      const next=$('#dailyFlow .dayRail');
      next.scrollLeft=next.scrollWidth-next.clientWidth-Math.round(offset)*Number(next.dataset.pitch);
    }
  }
  else if(b.parentNode===tabs)selectTab(b);
  else if(b.dataset.related){hideBook();if(peers.open)peers.close();if($('#pulse').open)$('#pulse').close();changeRoute('atlas');if(S.metric==='us')setMetric('tw');openNode(b.dataset.related,true);}
});

function swipePages(rows,size=3){
  if(rows.length<=size)return rows.join('');
  const count=Math.ceil(rows.length/size);
  const items=Array.from({length:count},(_,i)=>`<div data-page="${i}" ${i?'inert':''} aria-label="第 ${i+1} 組，共 ${count} 組">${rows.slice(i*size,(i+1)*size).join('')}</div>`);
  return `<div class="briefPages" tabindex="0" role="group" aria-label="第 1 組，共 ${count} 組" aria-keyshortcuts="ArrowLeft ArrowRight" data-index="0"><div class="pageStrip">${items.join('')}</div></div>`;
}

(function directGestures(){
  let drag=null,suppress=null,lastWheel=0;
  const selector='.briefPages,.dayRail';
  function turn(root,step){
    const strip=root.firstElementChild;
    const index=clamp(+root.dataset.index+step,0,strip.children.length-1);
    root.dataset.index=index;
    strip.style.transform=`translate3d(${-100*index}%,0,0)`;
    const old=strip.querySelector('[data-page]:not([inert])');
    if(old?.contains(scope.activeElement))root.focus({preventScroll:true});
    if(old)old.inert=true;
    const active=strip.children[index];active.inert=false;
    root.setAttribute('aria-label',active.getAttribute('aria-label'));
    root.classList.remove('sliding');
    if(active!==old&&root.closest('.ideaDeck'))root.dispatchEvent(new Event('pickchange',{bubbles:true}));
  }
  function cancel(){
    if(drag?.root.matches('.briefPages'))turn(drag.root,0);
    drag?.root.classList.remove('dragReading');drag=null;
  }
  // A cancelled native pan can suppress the next synthetic tap on mobile browsers.
  let tap=null;
  scope.addEventListener('touchstart',e=>{
    if(e.touches.length===1)suppress=null;
    const button=e.target.closest('.briefPages button,#pulse [data-pulse-back],.plotToggle,.compactPlot,.mTabs button,.strategyNav button,#dateKey');
    const point=e.touches[0];
    tap=button&&e.touches.length===1?{button,x:point.clientX,y:point.clientY}:null;
  },{capture:true,passive:true});
  scope.addEventListener('touchmove',e=>{
    const p=e.touches[0];
    if(tap&&(!p||Math.hypot(p.clientX-tap.x,p.clientY-tap.y)>=8))tap=null;
  },{capture:true,passive:true});
  scope.addEventListener('touchcancel',()=>tap=null,true);
  scope.addEventListener('touchend',e=>{
    const t=tap;tap=null;
    if(!t||!e.cancelable||suppress||e.touches.length)return;
    const p=e.changedTouches[0];
    if(!t.button.contains(scope.elementFromPoint(p.clientX,p.clientY)))return;
    e.preventDefault();t.button.click();
  },{capture:true,passive:false});
  scope.addEventListener('pointerdown',e=>{
    suppress=null;
    if(drag)cancel();
    const root=e.target.closest(selector);
    if(!root||!e.isPrimary||e.button!==0||e.target.closest('input,select'))return;
    if(root.matches('.dayRail')&&e.pointerType!=='mouse')return;
    drag={root,id:e.pointerId,x:e.clientX,y:e.clientY,left:root.scrollLeft,axis:null};
  },true);
  scope.addEventListener('pointermove',e=>{
    if(!drag||e.pointerId!==drag.id)return;
    const {root,x,y}=drag,dx=e.clientX-x,dy=e.clientY-y;
    if(!drag.axis){
      if(Math.hypot(dx,dy)<8)return;
      drag.axis=Math.abs(dx)>Math.abs(dy)*1.25?'x':'y';
      suppress=root;
      if(drag.axis==='x'&&root.isConnected)root.setPointerCapture(e.pointerId);
    }
    if(drag.axis!=='x')return;
    if(root.matches('.dayRail')){root.classList.add('dragReading');root.scrollLeft=drag.left-dx;}
    if(root.matches('.briefPages')){
      const index=+root.dataset.index,strip=root.firstElementChild;
      const edge=dx>0?index===0:index===strip.children.length-1;
      const shift=clamp(dx,-root.clientWidth,root.clientWidth)*(edge ? .16 : 1);
      root.classList.add('sliding');
      strip.style.transform=`translate3d(calc(${-100*index}% + ${shift}px),0,0)`;
    }
  },true);
  scope.addEventListener('pointerup',e=>{
    if(!drag||e.pointerId!==drag.id)return;
    const {root,x,y,axis}=drag,dx=e.clientX-x;
    drag=null;
    const step=axis==='x'&&Math.abs(dx)>=32&&Math.abs(dx)>Math.abs(e.clientY-y)*1.1?(dx<0?1:-1):0;
    if(root.matches('.briefPages')){if(axis==='x')turn(root,step);return;}
    if(root.matches('.dayRail')){root.classList.remove('dragReading');return;}
  },true);
  scope.addEventListener('pointercancel',e=>{if(drag?.id===e.pointerId)cancel();},true);
  window.addEventListener('blur',cancel);
  scope.addEventListener('click',e=>{
    if(suppress && e.detail!==0 && suppress.contains(e.target)){
      e.preventDefault();e.stopImmediatePropagation();suppress=null;
    }
  },true);
  scope.addEventListener('keydown',e=>{
    const root=e.target.closest('.briefPages');
    if(!root||!['ArrowLeft','ArrowRight'].includes(e.key)||e.altKey||e.ctrlKey||e.metaKey)return;
    e.preventDefault();e.stopPropagation();turn(root,e.key==='ArrowLeft'?-1:1);
  },true);
  scope.addEventListener('wheel',e=>{
    const root=e.target.closest('.briefPages');
    const dx=e.shiftKey&&!e.deltaX?e.deltaY:e.deltaX;
    if(!root||Math.abs(dx)<3||(!e.shiftKey&&Math.abs(dx)<=Math.abs(e.deltaY)))return;
    e.preventDefault();
    if(performance.now()-lastWheel>320)turn(root,Math.sign(dx));
    lastWheel=performance.now();
  },{passive:false});
})();

function comparison(title,rows,format=signed,ceiling=0){
  const valid=rows.map(r=>r[1]).filter(Number.isFinite);
  if(!valid.length)return note('缺少可比較資料。');
  const low=Math.min(0,...valid),range=Math.max(ceiling,0,...valid)-low||1;
  const zero=-low/range*100;
  return `<figure class="comparison"><figcaption>${esc(title)}</figcaption>${rows.map(([label,value])=>{
    const ok=Number.isFinite(value),width=ok?Math.abs(value)/range*100:0;
    return `<div><span>${esc(label)}</span><i aria-hidden="true" style="--origin:${zero}%;--offset:${value<0?zero-width:zero}%;--extent:${width}%" data-dir="${dir(value)}"></i><b>${ok?esc(format(value)):'—'}</b></div>`;
  }).join('')}</figure>`;
}

function indexBand(values){
  const amounts=new Map(FOCUS.history.volume);
  return density(values.map(([d,close])=>({close,amount:amounts.get(d)})),'amount');
}
function readingPlot(chip,values,wide,net,space=0){
  const dual=chip.id==='stockFlow';
  const valid=values.flatMap(a=>a.slice(1)).filter(Number.isFinite);
  if(!valid.length)return '';
  const averages=chip.id==='index'?values.map(([day])=>INDEX_LINES[day]):[];
  const bounds=valid.concat(averages.flat().filter(Number.isFinite));
  const hi=Math.max(...bounds,net?0:-Infinity),lo=Math.min(...bounds,net?0:Infinity);
  const places=chip.unit==='口'||chip.unit==='股'?0:2;
  const fmt=v=>v==null?'—':`${net&&v>0?'+':''}${number(v,places)}`;
  const minWidth=Math.max(76,...valid.map(v=>fmt(v).length*7.5+(dual?38:14)));
  const pitch=space?space/Math.max(1,Math.floor(space/minWidth)):minWidth;
  const width=wide?pitch*values.length:326;
  const x=i=>wide?pitch*(i+.5):60+i*242/Math.max(1,values.length-1);
  const top=wide?(dual?46:25):14,bottom=wide&&!dual?108:130;
  const y=v=>hi===lo?72:top+(hi-v)*(bottom-top)/(hi-lo);
  const band=chip.id==='index'?indexBand(values):null;
  const layer=band?`<rect x="${wide?0:52}" width="${wide?width:258}" y="${y(band.high)}" height="${Math.max(3,y(band.low)-y(band.high))}" fill="#daa13a" opacity=".28" rx="2" data-density="amount"/>`:'';
  const ticks=hi===lo?[hi]:[hi,(hi+lo)/2,lo];
  const axis=v=>chip.unit==='股'&&Math.abs(v)>9999?`${number(v/10000,1)}萬`:number(v,0);
  let reference='';
  if(averages.length===20&&averages.every(a=>a?.length===2&&a.every(Number.isFinite))){
    reference=['rolling5','meanRule'].map((name,k)=>{
      const path=averages.map((a,j)=>`${j?'L':'M'}${x(j)} ${y(a[k])}`).join(' ');
      return `<path class="${name}" d="${path}" fill="none"/>`;
    }).join('');
  }
  const grid=ticks.map(v=>`<path d="M${wide?0:52} ${y(v)}H${wide?width:310}"/>${wide?'':`<text x="49" y="${y(v)+4}" text-anchor="end">${axis(v)}</text>`}`).join('')+reference;
  const marks=values.map(([,v,t],i)=>{
    if(net){
      const w=wide?18:4;
      return (dual?[v,t]:[v]).map((n,k)=>{
        if(n==null)return '';
        const bar=dual?w:2*w,base=x(i)+(dual?k*(w+1):0)-w;
        return `<rect x="${base}" width="${bar}" y="${Math.min(y(0),y(n))}" height="${Math.abs(y(n)-y(0))}" rx="1.5" opacity="${k ? .58 : 1}" fill="${n<0?'var(--down)':'var(--up)'}"/>`;
      }).join('');
    }
    if(v==null)return '';
    const prev=values[i-1]?.[1];
    return (prev==null?'':`<path vector-effect="non-scaling-stroke" d="M${x(i-1)} ${y(prev)}L${x(i)} ${y(v)}"/>`)+`<circle data-point="${i}" r="${wide?3:2}" cx="${x(i)}" cy="${y(v)}"/>`;
  }).join('');
  const dates=values.map(([d,v],i)=>{
    if(!wide&&i!==0&&i!==values.length-1&&i!==Math.floor((values.length-1)/2))return '';
    const labelY=v==null?72:y(v)+(net&&v<0?16:-10);
    const date=chip.id==='later'?d:wide&&values[0][0].slice(0,4)!==values.at(-1)[0].slice(0,4)?d.slice(2):d.slice(5);
    return `<text x="${x(i)}" y="151" text-anchor="middle">${esc(date)}</text>`+
      (wide?(dual?[v,values[i][2]]:[v]).map((n,k)=>`<text data-value="${esc(d)}" x="${x(i)}" y="${dual?15+k*18:labelY}" text-anchor="middle" data-dir="${net?dir(n):''}">${dual?(k?'投信 ':'外資 '):''}${fmt(n)}</text>`).join(''):'');
  }).join('');
  return `<svg class="${wide?'dayPlot':'mPlot'}" width="${width}" height="160" viewBox="0 0 ${width} 160" ${wide?'':'aria-hidden="true"'}>${layer}<g class="mGrid">${grid}</g>${net?`<path d="M${wide?0:52} ${y(0)}H${wide?width:310}" stroke="var(--dim)"/>`:''}<g class="${net?'mBars':'mSeries'}">${marks}</g><g class="dayText">${dates}</g></svg>`;
}

function expandablePlot(chip,series,net){
  const compact=readingPlot(chip,chip.history.slice(-20),false,net);
  if(!compact)return '<p class="mEmpty">此時段沒有已揭露數值。</p>';
  const unit=esc(chip.unit),label=esc(chip.label),monthly=chip.id==='later';
  const detail=monthly?'逐月收盤':'逐日數值';
  return `<div class="reading" data-short="${chip.history.slice(-20).length}" data-long="${series.length}">
    <small${monthly?' hidden':''}>近 <span class="spanLength">${chip.history.slice(-20).length}</span> 日 · ${chip.id==='trust'?'單日淨額 · ':chip.id==='stockFlow'?'左外資、右投信 · ':''}${unit}</small>
    <div class="plotStage"><button class="compactPlot" aria-label="展開${label}${detail}">${compact}</button>
    <div class="dayRail" role="region" aria-label="${label}${detail}，單位${unit}" tabindex="0" data-series="${esc(JSON.stringify({id:chip.id,unit:chip.unit,series,net}))}" hidden></div></div>
    <button class="plotToggle" aria-expanded="false">${detail} · ${unit}</button></div>`;
}

function sizeDayRail(rail,fromEnd=0){
  const {series,net,unit,id}=JSON.parse(rail.dataset.series);
  const space=rail.clientWidth;if(!space||!series.length)return;
  const svg=readingPlot({unit,id},series,true,net,space);
  rail.innerHTML=svg;
  const width=rail.querySelector('svg').width.baseVal.value,pitch=width/series.length;
  rail.dataset.pitch=pitch;
  rail.insertAdjacentHTML('beforeend',`<div class="dayStops" aria-hidden="true" style="width:${width}px">${'<i></i>'.repeat(series.length)}</div>`);
  rail.scrollLeft=width-space-Math.round(fromEnd)*pitch;
}
window.addEventListener('resize',()=>{
  for(const rail of scope.querySelectorAll('.dayRail:not([hidden])')){
    const last=(rail.scrollWidth-rail.clientWidth-rail.scrollLeft)/Number(rail.dataset.pitch);
    sizeDayRail(rail,Math.max(0,last));
  }
});
function zoomPlot(root){
  const rail=root.querySelector('.dayRail');
  const compact=root.querySelector('.compactPlot'),key=root.querySelector('.plotToggle');
  const expanding=key.getAttribute('aria-expanded')!=='true';
  if(expanding){rail.hidden=false;sizeDayRail(rail);}
  const chart=rail.querySelector('.dayPlot');if(!chart)return;
  const text=chart.querySelector('.dayText'),series=chart.querySelector('.mBars,.mSeries');
  const move={duration:REDUCED?0:390,easing:EASE};
  const compactLabels=compact.querySelectorAll('.mGrid,.dayText');
  for(const el of [rail,compact,text,series,...compactLabels])for(const a of el.getAnimations())a.cancel();
  key.setAttribute('aria-expanded',String(expanding));
  root.querySelector('.spanLength').textContent=expanding?root.dataset.long:root.dataset.short;
  compact.inert=expanding;compact.style.opacity=expanding?0:1;
  rail.hidden=false;
  if(expanding)rail.scrollLeft=rail.scrollWidth;
  const pitch=chart.clientWidth/Number(root.dataset.long);
  const scale=Math.min(1,rail.clientWidth*.74/(pitch*Math.max(1,Number(root.dataset.short)-1)));
  const anchor=rail.scrollLeft+rail.clientWidth-pitch/2;
  series.style.transformOrigin=`${anchor}px 80px`;
  series.animate([{transform:`scaleX(${scale})`},{transform:'scaleX(1)'}],{...move,direction:expanding?'normal':'reverse'});
  const transition={...move,direction:expanding?'normal':'reverse'};
  compact.animate([{opacity:1},{opacity:0,offset:.55},{opacity:0}],transition);
  for(const labels of compactLabels)labels.animate([{opacity:1},{opacity:0,offset:.23},{opacity:0}],transition);
  text.animate([{opacity:0},{opacity:0,offset:.66},{opacity:1}],transition);
  const fade=rail.animate([{opacity:0},{opacity:1,offset:.55},{opacity:1}],transition);
  if(!expanding)fade.onfinish=()=>{if(key.getAttribute('aria-expanded')==='false')rail.hidden=true;};
  if(expanding&&scope.activeElement===compact)key.focus({preventScroll:true});
}

scope.addEventListener('click',e=>{
  const key=e.target.closest('.plotToggle,.compactPlot');
  if(key)zoomPlot(key.closest('.reading'));
});

let route='atlas';
// Some touch browsers synthesize click after a short drag, even on controls inside a scrolling list.
function rejectSwipeClicks(root,selector){
  let start=null;
  root.addEventListener('pointerdown',e=>{
    const button=e.target.closest(selector);
    start=button&&e.isPrimary?{button,id:e.pointerId,x:e.clientX,y:e.clientY,moved:false}:null;
  },true);
  // Like the tabs, a stationary touch on a chart key must survive an interrupted fling.
  if(root===page)root.addEventListener('touchend',e=>{
    if(!start||!e.cancelable)return;
    e.preventDefault();
    const {button,moved}=start,t=e.changedTouches[0];start=null;
    if(!moved&&!e.touches.length&&t&&button.contains(scope.elementFromPoint(t.clientX,t.clientY)))button.click();
  },{passive:false});
  function move(e){
    if(start?.id!==e.pointerId)return;
    if(e.type==='pointercancel'||Math.hypot(e.clientX-start.x,e.clientY-start.y)>8)start.moved=true;
  }
  for(const name of ['pointermove','pointercancel','pointerup'])root.addEventListener(name,move,true);
  root.addEventListener('click',e=>{
    if(start?.moved&&e.detail!==0){e.preventDefault();e.stopImmediatePropagation();}
    start=null;
  },true);
}
rejectSwipeClicks($('#deskBody'),'.stockCard');
rejectSwipeClicks($('#page'),'.workbench button');
function arrangeHeader(){
  const top=$('#top');
  top.classList.remove('searching');
  $('#results').hidden=true;
  (WIDE.matches ? $('#mast') : top).append($('#search'));
  if(WIDE.matches)top.append($('#basis'));
  else top.after($('#basis'));
}
arrangeHeader();
WIDE.addEventListener('change',arrangeHeader);
const desk=$('#desk'), content=$('#deskBody');
const pageNames={market:'市場環境',watch:'我的持股',ideas:'探索機會'};
const dataAt=i=>PACK.market[MONTHS[i]];
const rate=(a,b)=>b?100*a/b:null;
const percent=v=>v==null?'—':number(v)+'%';
function breadth(m){
  const {listed:a,secondary:b}=m;
  if(!a||!b)return null;
  return rate(a.above+b.above,a.base+b.base);
}
function marketView(i){
  const m=dataAt(i),p=dataAt(i-1),d=change(m.index,p?.index),o=change(m.otc,p?.otc);
  if(!m.listed||!m.secondary)return note('本月沒有完整市場廣度統計。');
  const a=m.listed,b=m.secondary,up=a.advance+b.advance,down=a.decline+b.decline,flat=a.flat+b.flat;
  const band=breadth(m),prevBand=p?breadth(p):null;
  const both=b.n>0&&a.n>0,scope=both?'上市櫃':a.n?'上市':'上櫃';
  const summary=d==null?'市場起始月':band==null?'廣度資料不足':d>=0?(band>=50?'指數上漲，多數個股站上月線':'指數上漲，過半個股仍在月線下'):(band>=50?'指數回落，多數個股仍守月線':'指數下跌，過半個股在月線下');
  const indexBox=(title,value,v)=>`<div><small>${title}</small><strong>${number(value,2)}</strong><b data-dir="${dir(v)}">${signed(v)}</b></div>`;
  const breadthRow=(label,v)=>v.n?pair(label,`${number(v.above,0)}／${number(v.base,0)}　${percent(rate(v.above,v.base))}`):pair(label,'—');
  const broadDiff=prevBand!=null&&both&&p.listed.n&&p.secondary.n?band-prevBand:null;
  const details=both?'上市與上櫃普通股':'上櫃或上市資料不足，僅統計'+scope+'普通股';
  const flows=m.flows?['外資（不含外資自營）','投信','自營商（含避險）'].map((label,k)=>pair(label,netText(m.flows[k]),m.flows[k])).join(''):note('此月缺完整的上市法人統計。');
  return `<div class="deskGrid"><div class="deskStack"><section class="paperBlock"><p class="headline">${summary}</p><small>${m.end} 收盤 · 指數月漲跌</small><div class="marketIndex">${indexBox('加權指數',m.index,d)}${indexBox('櫃買指數',m.otc,o)}</div>
    <div class="bandLegend"><span>上漲 ${up}</span><span>平盤 ${flat}</span><span>下跌 ${down}</span></div><div class="dist" aria-hidden="true"><i style="flex:${up}"></i><i style="flex:${flat}"></i><i style="flex:${down}"></i></div><p class="deskMeta">${scope}普通股 · 最後交易日</p>
    </section><section class="paperBlock"><h3>站上 20 日均線　${percent(band)}</h3>${breadthRow('上市',a)}${breadthRow('上櫃',b)}${pair('較上月',signed(broadDiff,' 個百分點'),broadDiff)}${pair('站上 60 日均線',percent(rate(a.long+b.long,a.lbase+b.lbase)))}${pair('20 日新高／新低',`${a.high+b.high}／${a.low+b.low} 家`)}
    ${both?'':note(details)}</section></div>
    <div class="deskStack"><section class="paperBlock"><h3>量能與集中度</h3>${pair('上市普通股成交',number(a.amount/1e8,0)+' 億')}${pair('上櫃普通股成交',b.n?number(b.amount/1e8,0)+' 億':'—')}${pair('上市前五大成交占比',percent(rate(a.leaders,a.amount)))}${pair('上市普通股月均漲跌',signed(a.equal),a.equal)}${pair('上櫃普通股月均漲跌',signed(b.equal),b.equal)}</section>
    <section class="paperBlock"><h3>上市法人 · 月買賣超</h3>${flows}${pair('外資台指期淨未平倉',m.tx==null?'—':netText(m.tx,'股')+' 口')}${pair('上市融資餘額',m.margin==null?'—':number(m.margin,1)+' 億')}</section></div></div>`;
}
function drawDesk(){
  updateAlerts();
  if(route==='atlas')return;
  $('#deskHeader h1').textContent=pageNames[route];$('#deskDate').textContent=MONTHS[S.mi];
  $('#deskDate').hidden=true;$('#dateKey').hidden=false;$('#dateKey').textContent=thisMonth;
  const daily=route==='market' && marketDesk.active();
  desk.classList.toggle('daily',daily);
  desk.classList.toggle('liveMarket',daily&&marketDesk.live());
  desk.dataset.section=route;
  content.innerHTML=route==='market'?marketDesk.render(S.mi):route==='watch'?watchView(S.mi):ideasView(S.mi);
  content.querySelectorAll('[data-follow]').forEach(b=>paintFollow(b,b.dataset.follow));
}
function changeRoute(next){
  // A direct link can open before the atlas has run its first animation frame.
  if(S.mi<0){S.mi=Math.round(S.pos);onMonth();}
  if(route==='atlas'&&next!=='atlas')marketDesk.fromMap(S.mi);
  stopTime();S.posT=S.pos=S.mi;route=next;
  routeKeys.forEach(b=>{if(b.dataset.route===route)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');});
  moveKey(activeKey());
  $('.app').hidden=route!=='atlas';desk.hidden=route==='atlas';sheet.style.display=route!=='atlas'?'none':'';
  window.scrollTo(0,0);
  if(route==='atlas'){layout();resize();onMonth();afterNav();}else drawDesk();
  // Keep the interactive panel out of the animated layer after closing a native dialog.
  if(!REDUCED)(route==='atlas'?$('.brand h1'):$('#deskHeader h1')).animate([{opacity:.45,transform:'translateY(6px)'},{opacity:1,transform:'none'}],{duration:260,easing:EASE});
}
const routes=$('#routes'),routeKeys=[...routes.querySelectorAll('button')];
const activeKey=()=>routeKeys.findIndex(b=>b.dataset.route===route);
let slide=null,skipClick=false;
function moveKey(position){
  routes.style.setProperty('--travel',`${position*100}%`);
}
function stopSliding(){
  if(!slide)return;
  const {id}=slide;slide=null;
  if(routes.hasPointerCapture(id))routes.releasePointerCapture(id);
  routes.classList.remove('dragging');
  routeKeys.forEach(b=>b.classList.remove('aim'));
  moveKey(activeKey());
}
routes.addEventListener('pointerdown',e=>{
  if(!e.isPrimary||e.button!==0)return;
  skipClick=false;
  if(getComputedStyle(routes).position!=='fixed')return;
  const cell=routeKeys[0].getBoundingClientRect();
  slide={id:e.pointerId,x:e.clientX,y:e.clientY,first:cell.left+cell.width/2,width:cell.width,drag:false};
});
// A native fling can consume the first tap after a horizontal selection.
routes.addEventListener('touchmove',e=>{
  if(!slide || !e.cancelable || e.touches.length!==1)return;
  const touch=e.touches[0];
  if(slide.drag || Math.abs(touch.clientX-slide.x)>Math.abs(touch.clientY-slide.y))e.preventDefault();
},{passive:false});
routes.addEventListener('pointermove',e=>{
  if(slide?.id!==e.pointerId)return;
  const dx=e.clientX-slide.x,dy=e.clientY-slide.y;
  if(!slide.drag){
    if(Math.max(Math.abs(dx),Math.abs(dy))<8)return;
    skipClick=true;
    if(Math.abs(dy)>Math.abs(dx)){stopSliding();return;}
    slide.drag=true;routes.setPointerCapture(e.pointerId);routes.classList.add('dragging');
  }
  const pos=clamp((e.clientX-slide.first)/slide.width,0,routeKeys.length-1);
  const preview=routeKeys[Math.round(pos)].dataset.route;
  if(preview!==route)changeRoute(preview);
  moveKey(pos);
  routeKeys.forEach((b,k)=>b.classList.toggle('aim',k===Math.round(pos)));
});
routes.addEventListener('pointerup',e=>{
  if(slide?.id!==e.pointerId)return;
  const {x,y,width,first,drag}=slide;
  const dx=e.clientX-x,dy=e.clientY-y;
  const indexAt=px=>clamp(Math.round((px-first)/width),0,routeKeys.length-1);
  let target=indexAt(e.clientX);
  if(drag && target===indexAt(x) && target===activeKey() && Math.abs(dx)>=24){
    target=clamp(target+Math.sign(dx),0,routeKeys.length-1);
  }
  const tapped=e.pointerType==='touch' && !drag && Math.hypot(dx,dy)<8 &&
    e.target.closest('button')===routeKeys[target] && target===indexAt(x);
  stopSliding();
  if(tapped)skipClick=true;
  if((tapped||drag&&Math.abs(dy)<60) && target!==activeKey())changeRoute(routeKeys[target].dataset.route);
});
// A page fling can suppress click even when a stationary finger lands on the fixed bar.
routes.addEventListener('touchend',e=>{if(skipClick && e.cancelable)e.preventDefault();},{passive:false});
routes.addEventListener('pointercancel',e=>{if(slide?.id===e.pointerId)stopSliding();});
routes.addEventListener('lostpointercapture',e=>{if(e.target===routes&&slide?.id===e.pointerId)stopSliding();});
window.addEventListener('resize',stopSliding);
window.addEventListener('blur',stopSliding);
routes.onclick=e=>{
  // A touch drag may emit a click on its original button after release.
  if(skipClick && e.detail!==0){skipClick=false;return;}
  const b=e.target.closest('button');if(b)changeRoute(b.dataset.route);
};
$('#deskInfo').onclick=()=>$('#info').showModal();

const tickers=Object.keys(BOOK);
const watchCodes=[...new Set([...tickers,...Object.keys(FOCUS.stocks)])];
const nameOf=c=>STK.tw[c]?.name||FOCUS.stocks[c]?.name||c;
const companyName=c=>esc(nameOf(c)), sectorOf=c=>STK.tw[c].owner;
const yoy=(c,i)=>valAt('S:'+c,'rev',i);
const mom3=(c,i)=>valAt('S:'+c,'mom',i);
const peAt=(c,i)=>BOOK[c].pe[MONTHS[i]]?.[1];
const diff=(v,u)=>v==null||u==null?null:v-u;
function marginDifference(c,i){
  const records=known(BOOK[c].profit,i),now=records.at(-1);
  if(!now)return null;
  const before=records.find(r=>r[1]===(Number(now[1].slice(0,4))-1)+now[1].slice(4));
  return diff(now[3],before?.[3]);
}
function relative(c,i){return diff(valAt('S:'+c,'chg',i),valAt('N:'+sectorOf(c),'chg',i));}
let notice='',editing=null;
const tracking=new Map();
function addCodes(value,held){
  const tokens=[...new Set(value.trim().split(/[\s,，、;；]+/).filter(Boolean))];let count=0;const unmatched=[];
  for(const t of tokens){
    const code=watchCodes.find(c=>c===t||nameOf(c)===t);
    if(!code){unmatched.push(t);continue;}
    if(tracking.has(code))continue;
    tracking.set(code,{code,held,reason:'',basis:'growth',month:MONTHS[S.mi]});count++;
  }
  notice=`新增 ${count} 檔`+(unmatched.length?` · 未收錄：${unmatched.join('、')}`:'');updateAlerts();
}
function stockHeading(c){
  return `<h2><button type="button" data-view="${c}" aria-label="研究 ${companyName(c)} ${c}">${companyName(c)} <small>${c}</small></button></h2>`;
}
function watchItem(r,i,alert,current){
  const c=r.code;
  if(!Object.hasOwn(BOOK,c))return `<article class="paperBlock" data-record="${c}"><h2>${companyName(c)} <small>${c}</small></h2>${current?marketDesk.watchLine(c):note('此檔未收錄月回放行情。')}
    <div class="watchActions"><button data-move="${c}" class="routeLink">${r.held?'移至觀察':'轉為持股'}</button><button class="routeLink" data-forget="${c}">移出清單</button></div></article>`;
  const rev=yoy(c,i),margin=marginDifference(c,i),gap=relative(c,i),test=r.basis==='growth'?rev:margin;
  const need=test==null?'資料不足':test<0?'理由待複核':'目前未觸發';
  const message=r.basis==='growth'?'營收年增為負':'累計毛利率低於去年同期';
  const edit=`<form id="reasonForm"><label>當初看好的原因<input id="thesis" maxlength="150" value="${esc(r.reason)}" placeholder="例如：高階材料占比提升"></label>
    <fieldset><legend>提醒我複核的條件</legend><label><input type="radio" name="basis" value="growth" ${r.basis==='growth'?'checked':''}> 營收年增為負</label><label><input type="radio" name="basis" value="margin" ${r.basis==='margin'?'checked':''}> 累計毛利率低於去年同期</label></fieldset>
    <div class="deskActions"><button class="key ink" id="saveReason">儲存理由</button><button type="button" class="key" data-edit="${c}">取消</button></div></form>`;
  const history=`${pricePlan(c,i,true)}${alert?`<p class="changeLine">${esc(alert)}</p>`:''}
    ${pair('營收年增',signed(rev),rev)}${pair('毛利率年變化',signed(margin,' 個百分點'),margin)}${pair('月漲跌相對同業',signed(gap,' 個百分點'),gap)}${pair('本益比',peText(peAt(c,i)))}`;
  return `<article class="paperBlock stockCard" data-record="${c}">${stockHeading(c)}
    ${current?marketDesk.watchLine(c):''}
    ${editing===c?edit:r.reason?`<p class="thesis">${esc(r.reason)}</p>`:''}
    ${current?`<details><summary>${MONTHS[i]} 月回放</summary>${history}</details>`:history}
    ${editing===c?'':`<div class="watchActions"><button class="routeLink" data-edit="${c}">${r.reason?'編輯理由':'記錄理由'}</button><details><summary>${test!=null&&test<0?'理由待複核':'管理'}</summary><p>${message} · ${need}</p><div class="deskActions"><button class="key" data-move="${c}">${r.held?'移至觀察':'轉為持股'}</button><button class="routeLink" data-forget="${c}">移出清單</button></div></details></div>`}</article>`;
}
function watchView(i){
  const all=[...tracking.values()],alerts=new Map(changes(i).map(x=>[x.code||'market',x.detail]));
  const current=marketDesk.live()&&i===N-1;
  const group=(held,title)=>{const rows=all.filter(r=>r.held===held);return rows.length?`<h2>${title} · ${rows.length}</h2>`+rows.map(r=>watchItem(r,i,alerts.get(r.code),current)).join(''):'';};
  const panel=current&&all.length?watchPulse(all)||`<small>${FOCUS.close.day} 收盤</small>`:'';
  return `<div class="deskGrid watchGrid"><div class="deskStack">${panel}<details class="paperBlock" id="manageList" ${!all.length || notice.includes('未收錄')?'open':''}><summary>加入清單 · 僅限本次回放</summary><form id="listForm"><input id="symbols" placeholder="代號或公司名，以逗號分隔" maxlength="1000" aria-label="代號或公司名"><div class="deskActions"><button id="importList" class="key ink">加入持股</button><button id="importWatch" class="key">加入觀察</button></div></form>${notice?`<p role="status">${esc(notice)}</p>`:''}
    <button class="routeLink" id="importAccount">帶入帳戶持股與自選</button><small>只複製代號，回放變更不會寫回帳戶。</small></details>
    ${all.length&&(current||(!marketDesk.live()&&marketDesk.active()))?marketDesk.reviewEntry('watch'):''}${alerts.has('market')?`<button id="marketChange" data-market>${MONTHS[i]} 廣度 · ${alerts.get('market')} ›</button>`:''}</div><div class="deskStack">${group(true,'已持有')+group(false,'觀察中')||'<p>貼上代號，或從機會頁追蹤公司。</p>'}</div></div>`;
}
content.addEventListener('submit',e=>{
  e.preventDefault();
  if(e.target.id==='listForm')addCodes($('#symbols').value,e.submitter?.id!=='importWatch');
  if(e.target.id==='reasonForm'){
    const r=tracking.get(editing);r.reason=$('#thesis').value.trim();r.basis=e.target.elements.basis.value;r.month=MONTHS[S.mi];editing=null;notice='已更新投資理由';updateAlerts();
  }
  drawDesk();
});
content.addEventListener('click', async event=>{
  const button=event.target.closest('#importAccount');
  if(!button)return;
  button.disabled=true;
  try{
    const [held,watch]=await Promise.all(['/api/holdings','/api/watchlist'].map(readPrivate));
    if(!button.isConnected)return;
    if(!Array.isArray(held?.items)||!Array.isArray(watch?.items))throw new Error();
    let count=0,skipped=0,kept=0;
    for(const [rows,isHeld] of [[held.items,true],[watch.items,false]])for(const r of rows){
      if(!watchCodes.includes(r.code)){skipped++;continue;}
      if(tracking.has(r.code)){kept++;continue;}
      tracking.set(r.code,{code:r.code,held:isHeld,reason:'',basis:'growth',month:MONTHS[S.mi]});count++;
    }
    notice=`帶入 ${count} 檔，保留 ${kept} 筆既有項目，未收錄 ${skipped} 檔`;
    updateAlerts();drawDesk();
  }catch{if(button.isConnected){button.disabled=false;button.textContent='帳戶讀取失敗，重試';}}
});
content.addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b)return;
  const {view,edit,move,forget,locate}=b.dataset;
  if(view){showBook(view,sectorOf(view));return;}
  if(locate){changeRoute('atlas');if(S.metric==='us')setMetric('tw');openNode(locate,true);return;}
  if(edit){editing=editing===edit?null:edit;drawDesk();$('#thesis')?.focus();}
  if(move){const r=tracking.get(move);r.held=!r.held;updateAlerts();drawDesk();}
  if(forget && confirm('從本次回放移除 '+nameOf(forget)+' 和它的理由？')){tracking.delete(forget);editing=null;updateAlerts();drawDesk();}
});
function followState(code){
  const item=tracking.get(code);
  if(item?.held)return {held:true,text:'已持有',hint:'已持有，請在持股頁管理'};
  return {held:false,text:item?'已追蹤':'追蹤',hint:item?'取消追蹤':'加入觀察清單'};
}
function paintFollow(b,code){
  const {held,text,hint}=followState(code);
  b.disabled=held;b.textContent=text;b.title=hint;
  b.setAttribute('aria-label',`${hint} · ${STK.tw[code].name}`);
  if(held)b.removeAttribute('aria-pressed');else b.setAttribute('aria-pressed',String(tracking.has(code)));
}
if(accountStock){
  $('#stockMinutes').hidden=false;
  $('#stockMinutes').onclick=()=>window.openQuotes({code:stock,name:STK.tw[stock].name,bars:BOOK[stock].candles});
}
function refreshWatch(){return accountStock?watchState(stock):paintFollow($('#follow'),stock);}
function toggleFollow(code){
  const item=tracking.get(code);
  if(item?.held)return;
  if(!item)addCodes(code,false);
  else{
    const draft=editing===code && $('#thesis')?.value.trim();
    if((item.reason||draft||item.basis!=='growth')&&!confirm(`取消追蹤${STK.tw[code].name}？這也會移除投資理由與複核設定。`))return;
    tracking.delete(code);if(editing===code)editing=null;
    notice=`已取消追蹤 ${STK.tw[code].name}`;updateAlerts();
  }
  if(book.open&&stock===code)refreshWatch();
  const card=content.querySelector(`[data-follow="${code}"]`);
  if(card)paintFollow(card,code);
  if(route==='watch')drawDesk();
}
$('#follow').onclick=()=>accountStock?addWatch(stock):toggleFollow(stock);

function rankedChoices(eligible,pending=[]){
  const list=eligible.slice(0,5);
  if(list.length<3)list.push(...pending.slice(0,3-list.length));
  return {lead:eligible[0],list};
}
function priceWatch(kind,item,v){
  const s=fmtPrice(v.support[0][0]);
  return {verdict:`等待${item.wait.join('、')}`,confirm:`收盤高於 ${s} 且缺少的條件補齊後再評估`,
    exit:kind==='long'?'若現金流或毛利率轉弱，重新檢查估值':`收破 ${s}，取消觀察`,
    basis:'尚未通過全部條件，僅作比較。首選驗證不含這些待確認股票。'};
}
function stockDeck(list,i,render){
  const rows=list.map((item,k)=>`<div class="deckSlide" data-pick="${item.code}" data-grade="${item.wait?'pending':horizon==='day'?'prior':'qualified'}"><div class="deckPosition"><small>${item.wait?'待確認':horizon==='day'?'盤前觀察':'符合條件'}</small><span class="deckDots" aria-hidden="true">${list.map((_,j)=>`<i${j===k?' class="here"':''}></i>`).join('')}</span><small>${k+1} / ${list.length}</small></div><div class="deckLayout">${render(item,i)}</div></div>`);
  return `<div class="strategyBody ideaDeck">${swipePages(rows,1)}</div>`;
}
function openingWatch(i){
  if(!priorRegime(i)?.weak)return [];
  const prior=i-1,day=dataAt(prior).end;
  return tickers.flatMap(code=>{
    const v=levelAt(code,prior);
    if(!v||v.day!==day||!(v.relative_volume>=1))return [];
    const prices=v.adjusted||BOOK[code].candles.filter(r=>r[0]<=day).slice(-20).map(r=>r[4]);
    const ma=mean(prices.slice(-5)),lift=change(v.price,prices.at(-2));
    return v.price>ma&&lift>0?[{code,ma,lift,v}]:[];
  }).sort((a,b)=>b.v.relative_volume-a.v.relative_volume||b.lift-a.lift||a.code.localeCompare(b.code)).slice(0,5);
}
function dayCandidate({code,v,ma,lift},i){
  return `<section class="dayCandidate"><div class="folioHead"><h3>${esc(companyName(code))} <small>${code}</small></h3><b data-dir="pos">${signed(lift)}</b></div>${pair('前收／五日線',`${fmtPrice(v.price)} ／ ${fmtPrice(ma)}`)}${pair('前日量比',number(v.relative_volume,2)+' 倍')}</section><p class="dayContext">${v.day} 收盤後 · 依強勢與量比排序，未確認盤中突破。</p>`;
}

function watchPulse(items){
  const held=items.filter(r=>r.held);
  if(!held.length)return '';
  const values=held.map(t=>FOCUS.stocks[t.code]?.pct).filter(Number.isFinite);
  if(!values.length)return note('持股缺同日收盤資料。');
  const up=values.filter(v=>v>0).length,down=values.filter(v=>v<0).length;
  const missing=held.length-values.length;
  return `<section class="watchPulse"><div class="folioHead"><h3>持股漲跌</h3><small>${FOCUS.close.day}</small></div>${distribution(up,values.length-up-down,down)}${missing?note(`缺報價 ${missing} 檔`):''}</section>`;
}
function distribution(up,flat,down){
  return `<div class="bandLegend"><span data-dir="pos">漲 ${up}</span><span>平 ${flat}</span><span data-dir="neg">跌 ${down}</span></div><div class="dist" aria-hidden="true"><i style="flex:${up}"></i><i style="flex:${flat}"></i><i style="flex:${down}"></i></div>`;
}
function levelAt(code,i){
  const row=LEVELS[code]?.[MONTHS[i]];
  return row&&row.day===dataAt(i).end&&row.price===closing(code,i)?row:null;
}
function fiveFlows(code,i){
  const rows=BOOK[code].trades[MONTHS[i]]?.slice(-5);
  if(rows?.length!==5||rows.at(-1)[0]!==dataAt(i).end||rows.some(r=>![r[1],r[2]].every(Number.isFinite)))return null;
  return [1,2].map(k=>rows.reduce((sum,r)=>sum+r[k],0));
}
function shortlist(picks,i){
  const eligible=[],pending=[];
  for(const item of picks){
    const c=item.code,v=levelAt(c,i),funds=fiveFlows(c,i),profit=lastKnown(BOOK[c].profit,i);
    if(!v||!funds||funds.some(n=>n<=0)||!v.support.length||!v.resistance.length)continue;
    if(!(yoy(c,i)>0&&marginDifference(c,i)>=0&&marginDifference(c,i)!=null&&profit?.[2]>0&&profit?.[4]>0))continue;
    const {price,ma20,ma60,atr14,relative_volume}=v;
    const floor=price-v.support[0][0],room=v.resistance[0][0]-price;
    if(!(ma20>0&&ma60>0&&relative_volume>0&&floor<=atr14&&room>floor))continue;
    const wait=[];
    if(price<=ma20)wait.push('收復月線');
    if(ma20<=ma60)wait.push('月線站上季線');
    if(relative_volume<1)wait.push('成交量回到月均量');
    const ranked={...item,room:room/atr14};
    if(!wait.length)eligible.push(ranked);
    else if(wait.length<=2)pending.push({...ranked,wait});
  }
  const order=(a,b)=>b.room-a.room||b.score-a.score||a.code.localeCompare(b.code);
  return rankedChoices(eligible.sort(order),pending.sort((a,b)=>a.wait.length-b.wait.length||order(a,b)));
}
function actionLine(code,v){
  const held=tracking.get(code)?.held,s=v.support[0]?.[0],r=v.resistance[0]?.[0];
  if(!s)return '支撐未明，暫不判定進場位置。';
  if(held)return `收盤跌破 ${fmtPrice(s)}，先複核持有理由。`;
  if(!r)return '未見上方壓力，等回測支撐，不預設目標價。';
  if(v.price<v.ma20)return `月線下先等，收復 ${fmtPrice(v.ma20)} 再評估。`;
  if(v.price-s>v.atr14)return `離支撐較遠，等回測 ${fmtPrice(s)}。`;
  return `先等帶量收過 ${fmtPrice(r)}，未突破不追。`;
}
function levelStrip(v){
  const s=v.support[0]?.[0],r=v.resistance[0]?.[0],p=v.price;
  const low=s??p-v.atr14,high=r??p+v.atr14;
  const row=(name,n)=>`<span>${name}<b>${n==null?'—':number(n,2)}</b></span>`;
  return `<div class="levelStrip"><div>${row('支撐',s)}${row('收盤',p)}${row('壓力',r)}</div><div class="priceTrack" aria-hidden="true" style="--at:${100*(p-low)/(high-low)}%">${s?'<i></i>':''}<b></b>${r?'<i></i>':''}</div></div>`;
}
function selectionPlot(c,v){
  const bars=BOOK[c].candles.filter(b=>b[0]<=v.day).slice(-20);
  const prices=v.adjusted||bars.map(b=>b[4]);
  const floor=v.support[0][0],top=v.resistance[0][0];
  const lo=Math.min(...prices,floor),hi=Math.max(...prices,top);
  const x=j=>7+j*210/(prices.length-1),y=p=>12+(hi-p)*112/(hi-lo);
  const path=prices.map((p,j)=>`${j?'L':'M'}${x(j)} ${y(p)}`).join(' ');
  const upper=Math.max(14,Math.min(66,y(top))),lower=Math.min(125,Math.max(upper+55,y(floor)));
  const labels=[[top,'壓力',upper],[v.price,'收盤',(upper+lower)/2],[floor,'支撐',lower]];
  const guides=labels.map(([n,label,h],j)=>`<path d="M${j===1?217:7} ${y(n)}H225L241 ${h}H247" ${j===1?'':'stroke-dasharray="3 3"'} stroke="var(--dim)"/><text x="254" y="${h+4}" class="${j===1?'current':''}">${label} ${fmtPrice(n)}</text>`).join('');
  const dates=[0,9,19].map(j=>`<text x="${x(j)}" y="148" text-anchor="${j===0?'start':j===19?'end':'middle'}">${bars[j][0].slice(5)}</text>`).join('');
  return `<svg class="selectionPlot" role="img" aria-label="近二十日收盤，支撐 ${floor}，收盤 ${v.price}，壓力 ${top}" viewBox="0 0 360 156"><g fill="none">${guides}<path class="trace" pathLength="1" d="${path}" stroke="#a9471e" stroke-width="2.2" stroke-linejoin="round"/><circle cx="217" cy="${y(v.price)}" r="4" fill="#a9471e" stroke="var(--slab)" stroke-width="2"/></g>${dates}</svg>`;
}
function pricePlan(c,i,compact=false){
  const v=levelAt(c,i);
  if(!v)return note(`${MONTHS[i]} 價位資料不足，暫不判讀。`);
  const s=v.support[0]?.[0],r=v.resistance[0]?.[0];
  const reasons=(side,name)=>side.map(([price,labels],k)=>pair(`${name} ${k+1} · ${fmtPrice(price)}`,esc(labels.join('、')))).join('');
  const selected=route==='ideas'&&horizon!=='day'?screenHorizon(horizon,i).list.find(x=>x.code===c):null;
  const plan=selected?horizonPlan(horizon,selected,i):null;
  const action=v.day.startsWith(thisMonth)?(plan?.verdict||actionLine(c,v)):`${v.day} 價位紀錄`;
  const fallback=!r&&!action.includes('未見')?'<small>未見上方壓力，不推算目標。</small>':'';
  const decision=compact?'':`<div class="planNotes" ${v.day.startsWith(thisMonth)?'':'hidden'}>${plan?pair('失效條件',esc(plan.exit)):s&&!tracking.get(c)?.held?pair('失效條件',`收盤跌破 ${fmtPrice(s)}`):''}${!plan&&r&&tracking.get(c)?.held?pair('上方觀察',`量增收過 ${fmtPrice(r)} 再評估`):''}${fallback}</div>
    <details><summary>價位依據與趨勢</summary>${reasons(v.support,'支撐')}${reasons(v.resistance,'壓力')}${pair('20 日／60 日均價',`${fmtPrice(v.ma20)} ／ ${fmtPrice(v.ma60)}`)}${pair('14 日平均真實波幅',fmtPrice(v.atr14))}${pair('當日量／20 日均量',v.relative_volume==null?'—':number(v.relative_volume,2)+' 倍')}${note('帶量指成交量高於 20 日均量。價位是觀察條件，不是保證。')}</details>`;
  return `<section class="pricePlan"><div class="folioHead"><strong>${v.day.startsWith(thisMonth)?(tracking.get(c)?.held?'已持有':'未持有')+' · 操作觀察':'歷史結構 · 非當月訊號'}</strong><small>${plan?horizons[horizon].term:''}</small></div><p>${esc(action)}</p>${levelStrip(v)}${decision}</section>`;
}
function selectionView(item,i){
  const c=item.code,v=levelAt(c,i),s=v.support[0][0],r=v.resistance[0][0];
  const plan=horizonPlan(horizon,item,i),space=(r-v.price)/(v.price-s);
  return `<article class="stockCard selection thesisView" data-candidate="${c}"><div class="folioHead">${stockHeading(c)}<button class="key" data-follow="${c}"></button></div>
    <p class="tradeVerdict">${esc(plan.verdict)}</p>
    ${selectionPlot(c,v)}<div class="edgeLine"><span>距支撐 ${signed(change(s,v.price))}</span><span>距壓力 ${signed(change(r,v.price))}</span></div>
    <div class="folioHead stockFoot"><button class="routeLink" data-locate="${sectorOf(c)}">${esc(short(BY[sectorOf(c)]))} ›</button><button class="routeLink" data-analysis="${c}">個股與日 K ›</button></div></article>
    <section class="ruleColumn"><div class="folioHead"><h3>操作條件</h3><small>${tracking.get(c)?.held?'已持有':'未持有'} · ${v.day}</small></div>
      <dl class="planRows"><dt>確認</dt><dd>${esc(plan.confirm)}</dd><dt>失效</dt><dd>${esc(plan.exit)}</dd></dl>
      <h3>篩選依據</h3>${plan.why.map(([label,value])=>pair(label,esc(value))).join('')}
      <details class="screenReason"><summary>價位與風險</summary>${pair('上方／下方空間',number(space,2)+'：1')}${pair('14 日平均波幅',fmtPrice(v.atr14))}
      ${note((r-v.price<v.atr14?'壓力不到一個平均波幅，留意假突破。':'')+'空間比按收盤到壓力與支撐的距離計算，並非預期盈虧。')}${note(esc(plan.basis))}</details>
      ${horizon==='mid'?breakdown(c,i):''}</section>`;
}

const horizons={
  day:{label:'當沖',term:'當日',title:'弱市開盤突破'},
  swing:{label:'極短線',term:'4～5 日',title:'回測後轉強',windows:[4,5]},
  short:{label:'短期',term:'2～4 週',title:'順勢波段',windows:[10,20]},
  mid:{label:'中期',term:'1～6 個月',title:'成長與籌碼',months:[1,3,6]},
  long:{label:'長期',term:'1 年以上',title:'現金流與估值',months:[12,24]}
};
let horizon='mid',researchOpen=false;
const horizonCache=new Map();
function liquidSetup(c,i,kind,v){
  const {price,ma20,ma60,relative_volume:vol,atr14:atr}=v;
  const s=v.support[0][0],r=v.resistance[0][0];
  const fund=fiveFlows(c,i);
  if(!fund||!vol||!atr||!ma20||!ma60)return null;
  const entries=BOOK[c].candles.filter(row=>row[0]<=v.day).slice(-20);
  const p=v.adjusted||entries.map(row=>row[4]);
  const last=INDEX_DAYS.filter(row=>row[0]<=v.day).slice(-20);
  if(last.length!==20||entries.some((bar,j)=>bar[0]!==last[j][0]))return null;
  const ma5=mean(p.slice(-5)),yesterday=p.at(-2);
  if(kind==='swing'){
    const prior=mean(p.slice(-6,-1)),lift=change(price,yesterday);
    if(!(price>ma5&&price>yesterday&&Math.max(...fund)>0&&price-s<=atr&&r-price>price-s))return null;
    const wait=[];
    if(ma5<prior)wait.push('五日線走平');
    if(Math.min(...p.slice(-5,-1))>ma5)wait.push('回測五日線');
    if(vol<1)wait.push('成交量回到月均量');
    return wait.length>1?null:{code:c,score:lift/atr*price/100,ma5,lift,vol,fund,wait:wait.length?wait:null};
  }
  const edge=change(price,p[0])-change(last.at(-1)[1],last[0][1]);
  if(!(price>ma20&&edge>0&&price-s<=2*atr&&fund[0]+fund[1]>0&&r-price>price-s))return null;
  const wait=[];
  if(ma20<=ma60)wait.push('月線站上季線');
  if(vol<.8)wait.push('量比回到 0.8 倍');
  return wait.length>1?null:{code:c,score:edge,edge,vol,fund,wait:wait.length?wait:null};
}
function qualitySetup(c,i,v){
  const profit=lastKnown(BOOK[c].profit,i),margin=marginDifference(c,i),pe=peAt(c,i);
  if(!(pe>0&&profit?.[2]>0&&profit[4]>0&&Number.isFinite(margin)&&margin>=0))return null;
  const growth=[i,i-1,i-2].map(j=>j>0?yoy(c,j):null);
  if(!growth.every(x=>x>0))return null;
  const ratios=MONTHS.slice(Math.max(0,i-35),i+1).map(m=>BOOK[c].pe[m]?.[1]).filter(x=>x>0);
  const normal=median(ratios);
  if(ratios.length<12||pe>normal||!(v.ma60>0))return null;
  return {code:c,score:100*(1-pe/normal),pe,normal,margin,profit,growth,wait:v.price<v.ma60?['收復季線']:null};
}
function screenHorizon(kind,i){
  if(i===N-1 && publishedGroups?.[kind] && (kind!=='mid'||filter==='growth')){
    const list=publishedGroups[kind].items.flatMap(t=>{
      const code=t.code,v=levelAt(code,i);
      if(!v||v.price!==t.close)return [];
      const p=t.trend.map(r=>r[1]);
      const item={code,v,ma:t.ma5,ma5:t.ma5,vol:t.volume,lift:change(t.close,p.at(-2)),wait:t.wait?.length?t.wait:null};
      if(kind==='short') item.edge=change(t.close,p[0])-change(INDEX_DAYS.at(-1)[1],INDEX_DAYS.at(-20)[1]);
      if(kind==='mid')item.why='營收年增加速，毛利率上升，雙法人近五日買超。';
      if(kind==='long')Object.assign(item,{pe:peAt(code,i),profit:lastKnown(BOOK[code].profit,i),margin:marginDifference(code,i),
        normal:median(MONTHS.slice(-36).map(m=>BOOK[code].pe[m]?.[1]).filter(v=>v>0))});
      return [item];
    });
    return {lead:kind==='day'?null:list.find(r=>!r.wait),count:list.length,list};
  }
  if(kind==='day')return {lead:null,count:0,list:openingWatch(i)};
  if(kind==='mid'){
    const pool=cohort(i,filter);
    return {...shortlist(pool,i),count:pool.length};
  }
  const key=kind+':'+i;
  if(horizonCache.has(key))return horizonCache.get(key);
  const eligible=[];
  for(const c of tickers){
    const v=levelAt(c,i);
    if(!v?.support.length||!v.resistance.length)continue;
    const item=kind==='long'?qualitySetup(c,i,v):liquidSetup(c,i,kind,v);
    if(item)eligible.push(item);
  }
  eligible.sort((a,b)=>b.score-a.score||a.code.localeCompare(b.code));
  const result={...rankedChoices(eligible.filter(r=>!r.wait),eligible.filter(r=>r.wait)),count:eligible.length};
  horizonCache.set(key,result);return result;
}
function horizonPlan(kind,item,i){
  const plan=fullPlan(kind,item,i);
  return item.wait?{...plan,...priceWatch(kind,item,levelAt(item.code,i))}:plan;
}
function fullPlan(kind,item,i){
  const c=item.code,v=levelAt(c,i),s=v.support[0][0],r=v.resistance[0][0],p=v.price;
  const held=tracking.get(c)?.held;
  const a=fmtPrice(s),b=fmtPrice(r),stop=`收破 ${a}，取消觀察`;
  const money=lastKnown(BOOK[c].profit,i),gm=marginDifference(c,i);
  const flows=fiveFlows(c,i),flowText=flows?.map(n=>`${n>0?'+':''}${number(n/1000,1)} 張`).join(' ／ ');
  const entry=`${a}～${fmtPrice(Math.min(p,Math.round((s+v.atr14*.25)*100)/100))}`;
  if(kind==='swing')return {
    verdict:held?`看 ${a} 能否守住，第 4 日複核`:`等回測 ${entry} 守穩，不追跳空`,
    confirm:`重新站上五日線 ${fmtPrice(item.ma5)}，成交量不低於均量`,
    exit:`${stop}；第 5 個交易日結束觀察`,
    why:[['單日漲幅',signed(item.lift)],['量比',number(item.vol,2)+' 倍'],['近五日外資／投信',flowText]],
    basis:'最近四個交易日曾收在當前五日線附近或以下，收盤轉強、五日均線未下彎，至少一方法人五日淨買。量比至少 1，距支撐不超過一個平均波幅，依當日漲幅相對波幅排序。'};
  if(kind==='short')return {
    verdict:held?`月線 ${fmtPrice(v.ma20)} 上方觀察續航`:`等帶量收過 ${b}，再看回測能否守住`,
    confirm:`維持強於加權指數，月線 ${fmtPrice(v.ma20)} 高於季線 ${fmtPrice(v.ma60)}`,
    exit:`${stop}；第 10、20 個交易日複核`,
    why:[['20 日窗領先大盤',signed(item.edge,' 個百分點')],['量比',number(item.vol,2)+' 倍'],['近五日外資／投信',flowText]],
    basis:'收盤高於月線、月線高於季線，五日雙法人合計淨買，量比至少 0.8，距支撐不超過兩個平均波幅。比較相同 20 筆收盤的首尾漲跌，依領先加權的幅度排序。'};
  if(kind==='long')return {
    verdict:held?'按季檢查獲利品質，不因單日漲跌換股':`估值偏低，回測 ${a} 先查獲利能否延續`,
    confirm:'連三期營收年增，累計 EPS 與營業現金流維持正值',
    exit:'毛利率轉為年減或營業現金流轉負，重估長期理由',
    why:[['本益比／歷史中位',`${number(item.pe)} ／ ${number(item.normal)} 倍`],['累計營業現金流',number(item.profit[4],2)+' 億'],['毛利率年變化',signed(item.margin,' 個百分點')]],
    basis:'股價不低於季線；近 36 個月須有至少 12 筆正本益比。依相對自身中位數的折價排序，並非合理價保證。圖中支撐與壓力只作布局參考。'};
  return {
    verdict:held?`持有期間，每月檢查營收與買盤`:actionLine(c,v),confirm:held?`帶量收過 ${b}，再評估加碼條件`:'成交量超過 20 日均量，下一期營收年增仍為正',
    exit:`收破 ${a} 或營收年增轉負，重查持有理由`,
    why:[['營收年增／毛利率年變化',`${signed(yoy(c,i))} ／ ${signed(gm,' 點')}`],['近五日外資／投信',flowText],['累計營業現金流',number(money[4],2)+' 億']],
    basis:`${item.why}。營收年增、毛利率未退、累計 EPS 與營業現金流為正。雙法人五日各自淨買，月線高於季線，收盤站上月線，量比至少 1。依上方空間相對平均波幅排序。`};
}
function historyFor(kind,i,n){
  const days=!!horizons[kind].windows,rows=[];
  let absent=0,pending=0,missing=0;
  for(let j=1;j<=i;j++){
    const lead=screenHorizon(kind,j).lead;
    if(!lead){absent++;continue;}
    const first=MONTHS[j+1],last=MONTHS[j+n],k=[4,5,10,20].indexOf(n);
    const end=days?TRAIL.windows[MONTHS[j]]?.[k+1]:dataAt(j+n)?.end;
    if(!end||end>dataAt(i).end){pending++;continue;}
    function net(c){
      const gain=days?TRAIL.gross[c]?.[first]?.[k]:change(PACK.returns[c]?.[last],PACK.entry[c]?.[first]);
      return Number.isFinite(gain)?gain-.5:null;
    }
    const own=net(lead.code),base=net('0050');
    if(own==null||base==null){missing++;continue;}
    rows.push({start:MONTHS[j],end,own,base});
  }
  return {rows,absent,pending,missing};
}
function horizonAudit(i){
  const h=horizons[horizon],periods=h.windows||h.months;
  const lines=periods.map(n=>{
    const {rows,pending,missing}=historyFor(horizon,i,n),done=rows.length;
    const won=rows.filter(r=>r.own>r.base).length;
    const worst=done?Math.min(...rows.map(r=>r.own)):null;
    const status=done?`${won} / ${done}`:pending?'尚未到期':missing?'缺報價':'尚無入選';
    const exclusions=[pending?`未到期 ${pending}`:'',missing?`缺價 ${missing}`:''].filter(Boolean);
    const meter=done?`<span class="auditMeter" aria-hidden="true"><i style="width:${100*won/done}%"></i></span>`:'';
    return `<div class="auditRow"><span>${n} ${h.windows?'交易日':'個月'}${exclusions.length?`<small>${exclusions.join(' · ')}</small>`:''}</span><span class="auditResult">${meter}<b>${status}</b></span><b data-dir="${dir(worst)}">${signed(worst)}</b></div>`;
  }).join('');
  return `<div class="auditRow auditHead"><span>持有期間</span><span>勝過 0050／到期</span><span>最差報酬</span></div>${lines}
    <details class="auditMethod"><summary>計算方式與限制</summary>${note(`截至 ${MONTHS[i]}，每月只計首檔達標股，不含候補。假設次月首個交易日收盤投入，雙方各扣 0.5 個百分點。未到期或缺價不計。固定名單回看，期間可重疊，不含等待進場、提前退出與滑價，並非實單或勝率預測。`)}</details>`;
}

function priorRegime(i){
  if(i<2)return null;
  const past=INDEX_DAYS.filter(([day])=>day<MONTHS[i]).slice(-60);
  if(past.length<60||past.at(-1)[0]!==dataAt(i-1).end)return null;
  const avg=mean(past.map(r=>r[1])),close=dataAt(i-1).index,move=change(close,dataAt(i-2).index);
  return {avg,close,move,weak:move<0&&close<avg};
}
function parseMinutes(text,i){
  if(!priorRegime(i)?.weak)throw Error('此月份不屬於弱市研究範圍。');
  const lines=text.trim().split(/\r?\n/);
  if(lines.shift()!=='date,code,time,open,high,low,close,shares,amount,taiex')throw Error('欄位順序不符，請看檔案格式。');
  if(lines.length<40||lines.length>270)throw Error('須從 09:00 開始，至少 40 根已完成的 1 分 K。');
  let code,date;
  const bars=lines.map((line,j)=>{
    const cells=line.split(',').map(s=>s.trim());
    const [d,c,t]=cells;
    if(!j){code=c;date=d;}
    const minute=540+j,clock=String(Math.floor(minute/60)).padStart(2,'0')+':'+String(minute%60).padStart(2,'0');
    if(cells.length!==10||d!==date||c!==code||t!==clock||!cells.slice(3).every(v=>/^\d+(?:\.\d+)?$/.test(v)))throw Error(`第 ${j+1} 根的時間、代號或數值不符。`);
    const [o,h,l,p,q,a,index]=cells.slice(3).map(Number);
    if(![o,h,l,p,q,a,index].every(v=>v>0&&Number.isFinite(v))||!Number.isSafeInteger(q)||h<Math.max(p,o)||l>Math.min(p,o)||a/q>h+.01||a/q<l-.01)throw Error(`第 ${j+1} 根價格或成交額有誤。`);
    return {t,h,l,p,q,a,index};
  });
  const k=INDEX_DAYS.findIndex(r=>r[0]===date);
  if(k<1||!date.startsWith(MONTHS[i]+'-')||!Object.hasOwn(BOOK,code))throw Error('限所選月份的一個交易日及版圖內一檔公司。');
  const prior=BOOK[code].candles.filter(b=>b[0]<date).slice(-6);
  if(prior.length<6||prior.at(-1)[0]!==INDEX_DAYS[k-1][0])throw Error('缺前一交易日行情。');
  const strong=prior[5][4]>prior[4][4]&&prior[5][4]>mean(prior.slice(-5).map(r=>r[4]));
  return {date,code,bars,strong,previousIndex:INDEX_DAYS[k-1][1]};
}
function replayDay({bars,strong,previousIndex}){
  const opening=bars.slice(0,40),pivot=opening.reduce((a,b)=>a.q>=b.q?a:b);
  const market=change(opening.at(-1).index,previousIndex);
  let amount=0,shares=0,trigger=null,exit=null;
  for(const bar of bars){
    shares+=bar.q;amount+=bar.a;
    if(!strong||market< -1||bar.t<'09:40'||exit)continue;
    if(!trigger){
      if(bar.t<'13:20'&&bar.p>pivot.h&&bar.p>amount/shares)trigger=bar.t;
    }else if(bar.l<=pivot.l||bar.t>='13:20')exit=bar.t;
  }
  const state=!strong?'前日強勢條件未過':market< -1?'大盤跌逾 1%，不做多':exit?`${exit} 結束觀察`:trigger?`${trigger} 出現突破，尚未觸及退出條件`:bars.at(-1).t>='13:20'?'已過觀察時間':'尚未確認突破';
  return {state,trigger,exit,pivot,market,vwap:amount/shares};
}
function dayPanel(i){
  const state=priorRegime(i);
  let earlier=i-1;while(earlier>=0&&!priorRegime(earlier)?.weak)earlier--;
  const can=state?.weak;
  return `<section class="thesisView dayStudy"><div class="folioHead"><h2>弱市開盤突破</h2><small>僅當沖研究</small></div>
    <h3>${!state?'前月資料不足':can?'符合弱市條件，需分時資料':'上月底未同時符合弱市條件'}</h3>
    ${state?pair('上月加權漲跌',signed(state.move),state.move)+pair('上月收盤／60 日均線',`${number(state.close,0)} ／ ${number(state.avg,0)}`):''}
    <div class="daySequence"><span><b>09:00</b>觀察量能</span><span><b>09:40</b>鎖定量峰</span><span><b>13:20</b>停止觀察</span></div>
    <div id="replayResult" aria-live="polite">${note('未載入分時行情，不提供即時訊號。')}</div>
    ${can?`<label class="key localTape">讀取本機分時 CSV<input type="file" id="tapeFile" accept=".csv,text/csv"></label><details><summary>分時檔格式</summary><code>date,code,time,open,high,low,close,shares,amount,taiex</code>${note('單一交易日與代號，日期 YYYY-MM-DD，台北時間 HH:MM 為每分鐘起點。從 09:00 連續填入已完成的 1 分 K、該分鐘成交股數、成交金額（元）及加權收盤。僅本機讀取，不儲存。')}</details>`:earlier>=0?`<button class="key" data-weak-month="${earlier}">回放 ${MONTHS[earlier]} 弱市月份 ›</button>`:''}
    </section><div class="ruleColumn"><h3>判斷順序</h3><dl class="planRows"><dt>市場</dt><dd>上月下跌且收在季線下。開盤前 40 分鐘大盤跌逾 1% 就不做多。</dd><dt>觀察</dt><dd>前日收漲且站上五日線。09:40 後，收過首 40 分鐘最大量單根高點與當時成交均價。</dd><dt>失效</dt><dd>後續碰到該根低點，或到 13:20 即停止追蹤，當日結束、不隔夜。</dd></dl>${note('時間標示每根的起點，收完才確認。同量取先出現的一根。回放不模擬成交與費稅。')}</div>`;
}
function clearMinuteReadout(){
  const out=$('#replayResult');if(!out)return;
  out.replaceChildren();
  out.textContent='未載入分時行情，不提供即時訊號。';
  $('.horizonDesk')?.classList.remove('separateTape');
}
content.addEventListener('pickchange',clearMinuteReadout);
content.addEventListener('click',e=>{if(e.target.closest('[data-back-to-picks]'))clearMinuteReadout();});
content.addEventListener('change',async e=>{
  if(e.target.id!=='tapeFile')return;
  const file=e.target.files[0],out=$('#replayResult'),i=S.mi;if(!file)return;
  clearMinuteReadout();
  const loading=el('span','','檢查分時資料…');out.replaceChildren(loading);e.target.disabled=true;
  try{
    if(file.size>128*1024)throw Error('檔案超過 128 KB。');
    const tape=parseMinutes(await file.text(),i);
    if(!loading.isConnected)return;
    const v=replayDay(tape);
    const current=$('.ideaDeck [data-page]:not([inert]) .deckSlide,.ideaDeck>.deckSlide');
    const separate=current&&(current.dataset.pick!==tape.code||dataAt(i).start!==tape.date);
    $('.horizonDesk').classList.toggle('separateTape',!!separate);
    const back=separate?'<button class="routeLink" data-back-to-picks>‹ 返回盤前觀察</button>':'';
    out.innerHTML=`${back}<h3>${companyName(tape.code)} · ${tape.date}</h3><strong>${v.state}</strong>`+pair('量峰時間',v.pivot.t)+pair('突破／失效價',`${fmtPrice(v.pivot.h)} ／ ${fmtPrice(v.pivot.l)}`)+pair('09:40 前大盤',signed(v.market))+pair(`截至 ${tape.bars.at(-1).t} 該根 VWAP`,number(v.vwap,2));
  }catch(err){if(loading.isConnected)out.textContent=err.message;}
  finally{e.target.value='';e.target.disabled=false;}
});

function relatedView(id,i){
  const n=BY[id],ids=[...n.up,id,...n.down];
  const row=k=>{
    const tag=k===id?'本環節':n.up.includes(k)?'上游':'下游',rev=valAt('N:'+k,'rev',i),ret=valAt('N:'+k,'chg',i);
    const cells=`<span><small>${tag}</small> ${esc(short(BY[k]))}${k!==id?' ›':''}</span><b data-dir="${dir(rev)}">${signed(rev)}</b><b data-dir="${dir(ret)}">${signed(ret)}</b>`;
    return k===id?`<div class="linkLine here">${cells}</div>`:`<button class="linkLine" data-related="${k}">${cells}</button>`;
  };
  return `<section id="links"><h3>上下游 · 台股中位數</h3><div class="linkLine labels"><span>環節</span><span>營收年增</span><span>月漲跌</span></div>${ids.map(row).join('')}</section>`;
}
function valuationView(c,i,profit,pe){
  const m=MONTHS[i],values=MONTHS.slice(Math.max(0,i-35),i+1).map((_,k)=>peAt(c,Math.max(0,i-35)+k)).filter(v=>v>0);
  const mid=values.length>=12?median(values):null,other=valAt('N:'+origin,'pe',i),now=pe?.[1],price=closing(c,i);
  const year=marginDifference(c,i),cash=profit?.[4],debt=profit?.[5];
  let result=pair('毛利率年變化',signed(year,' 個百分點'),year)+pair('累計營業現金流',cash==null?'—':number(cash,2)+' 億',cash)+pair('負債比',percent(debt));
  result+=`<section id="valuation"><h3>估值 · ${pe?.[0]||m}</h3>`+pair('本益比',peText(now))+pair('同業本益比中位數',peText(other))+pair(`近 36 月中位數（${values.length} 筆）`,peText(mid));
  if(now&&mid&&price){
    const implied=price/mid,changeNeeded=change(now,mid);
    result+=pair('歷史分位',percent(rate(values.filter(x=>x<=now).length,values.length)))+`<p class="scenario">若回到 ${number(mid)} 倍，要維持 ${fmtPrice(price)} 元，年 EPS 需達 <b>${number(implied,2)} 元</b>，相對目前隱含 EPS 的變化為 ${signed(changeNeeded)}。</p>`;
    result+=`<details><summary>不同本益比下所需的 EPS</summary>${[.8,1,1.2].map(f=>pair(number(mid*f,2)+' 倍',number(price/(mid*f),2)+' 元')).join('')}${note('以歷史中位數的 0.8、1、1.2 倍反推，使用當月收盤價。這是估值假設，不是預測或目標價。')}</details>`;
  }else result+=note('需同月收盤價與正本益比，以及近 36 個月至少 12 筆有效估值才能反推。');
  return result+'</section>';
}
const rules={
 growth:['成長加速','月營收年增率為正且高於上月，並且累計毛利率比去年同期高。按年增加速幅度排序。'],
 turn:['營運轉折','月營收年增由非正轉正，累計毛利率不低於去年同期。按年增率排序。'],
 gap:['預期落差','月營收年增為正、毛利率年增，但本月漲跌落後同業中位數。按落後幅度排序。'],
 funds:['法人布局','外資或投信連續兩個月估計買超，股價月漲幅不超過 5%。按最大單方買超占成交額比重排序。'],
 chain:['產業傳導','直接上游環節營收年增中位數加速、公司營收年增為正且月漲跌落後該上游。按上游加速幅度排序。'],
 pull:['成長回檔','月營收年增、毛利率年增，近三個月股價仍上漲，本月回落。按回檔幅度排序。']
};
let filter='growth',showAll=false;
function qualify(code,i,kind){
  if(kind==='custom')return customPick(code,i);
  const key='S:'+code,n=BY[sectorOf(code)],g=yoy(code,i),prior=yoy(code,i-1),p=valAt(key,'chg',i),gm=marginDifference(code,i);
  if(i<1||p==null||!closing(code,i))return null;
  const found=(score,why)=>({code,score,why});
  if(kind==='funds'){
    const amount=RAW.tw[key]?.[i];if(!amount)return null;
    const sides=byInvestor.filter(k=>valAt(key,k,i)>0 && valAt(key,k,i-1)>0);
    if(sides.length&&p<=5)return found(Math.max(...sides.map(k=>valAt(key,k,i)))/amount,`${sides.map(k=>METRICS[k].who).join('、')}連兩月買超 · 月漲跌 ${signed(p)}`);
  }
  if(!(g>0))return null;
  if(kind==='growth'&&prior!=null&&g>prior&&gm>0)return found(g-prior,`營收年增 ${signed(prior)} → ${signed(g)}`);
  if(kind==='turn'&&prior!=null&&prior<=0&&gm!=null&&gm>=0)return found(g,`營收轉正 ${signed(g)} · 毛利率年變 ${signed(gm,' 個百分點')}`);
  const gap=relative(code,i);
  if(kind==='gap'&&gm>0&&gap<0)return found(-gap,`營收年增 ${signed(g)} · 落後同業 ${number(-gap)} 個百分點`);
  if(kind==='pull'&&gm>0&&mom3(code,i)>0&&p<0)return found(-p,`近三月 ${signed(mom3(code,i))} · 本月 ${signed(p)}`);
  if(kind==='chain'){
    let best=null;
    for(const id of n.up){
      const a='N:'+id,acc=diff(valAt(a,'rev',i),valAt(a,'rev',i-1));
      if(acc>0 && valAt(a,'chg',i)!=null && valAt(a,'chg',i)>p && (!best||acc>best.score))best=found(acc,`${short(BY[id])}營收年增加速 · 本月 ${signed(p)}`);
    }
    return best;
  }
  return null;
}
const cohorts=new Map();
function cohort(i,k){
  const key=i+':'+k;
  if(!cohorts.has(key))cohorts.set(key,tickers.map(c=>qualify(c,i,k)).filter(Boolean).sort((a,b)=>b.score-a.score||a.code.localeCompare(b.code)));
  return cohorts.get(key);
}
function candidate(item,i){
  const c=item.code,id=sectorOf(c),n=BY[id];
  const cautions=[];
  if(marginDifference(c,i)<0)cautions.push('毛利率年減');
  const f=monthFlows(c,i);if(f[0]*f[1]<0)cautions.push('外資與投信反向');
  if(peAt(c,i)==null)cautions.push('缺本益比');
  if(yoy(c,i)<0)cautions.push('營收年減');
  return `<article class="paperBlock stockCard candidate" data-candidate="${c}">${stockHeading(c)}
  <p>${esc(item.why)}</p>${breakdown(c,i)}${cautions.length?`<details><summary>留意 ${cautions.length} 項</summary>${cautions.join(' · ')}</details>`:''}
  <div class="folioHead"><button class="routeLink" data-locate="${id}">${esc(short(n))} ›</button><button class="key" data-follow="${c}"></button></div></article>`;
}
let hold='3';
function strategyLens(i){
  const label=rules[filter][0];
  const choices=[['1','1 個月'],['3','3 個月'],['6','6 個月'],['long','跨年']];
  const tabs=choices.map(([key,range])=>`<button data-hold="${key}" aria-pressed="${key===hold}">${range}</button>`).join('');
  let result='';
  if(hold==='long'){
    const {dates,sub}=longSample(i);
    result=dates.length?longChart(sub)+note(`${dates[0][1]} 至 ${dates.at(-1)[2]} · 上市股獨立策略，與上方選股條件無關。`):note('尚無完成的回測期間。');
  }else{
    const {groups,missing}=holdingStudy(i,filter,Number(hold));
    if(groups.length){
      const avg=k=>mean(groups.map(g=>g[k]));
      const wins=groups.filter(g=>g.selected>g.fund).length;
      const overlap=groups.some((g,j)=>j>0&&g.start<=groups[j-1].last);
      const worst=Math.min(...groups.map(g=>g.selected-g.fund));
      const low=Math.min(...groups.map(g=>g.selected));
      result=comparison('各批平均含息報酬',[[label,avg('selected')],['0050',avg('fund')]])+
        `<div class="researchStatus"><div>勝過 0050<b>${wins} / ${groups.length} 批</b></div><div>最差一批<b data-dir="${dir(low)}">${signed(low)}</b></div></div>`+
        note(`${overlap?'期間重疊。':''}相較 0050，${worst<0?'最多落後':worst>0?'最少領先':'最差持平'}${worst===0?'':` ${number(Math.abs(worst),2)} 個百分點`}。`)+
        `<details><summary>逐批比較與費用</summary>${note(`固定 120 檔。月底選股，次月首交易日收盤等權投入，第 ${hold} 個月底結算。雙方各扣來回 0.5 個百分點，未計滑價。無入選不計，缺價排除 ${missing} 批。批次可能重疊，不能連乘。`)}${groups.map(g=>pair(`${g.signal} 入選 ${g.count} 檔`,`${signed(g.selected)} ／ ${signed(g.fund)}`)).join('')}</details>`;
    }else result=note(`截至 ${MONTHS[i]}，尚無持滿 ${hold} 個月且報價完整的入選組合。`);
  }
  return `<section id="strategyLens" class="paperBlock"><h3>${hold==='long'?'上市股長期比較':'初篩組合 · 非精選績效'}</h3><div class="horizons">${tabs}</div>${result}</section>`;
}
function researchSummary(title,context,icon){
  return `<summary><svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${icon}</svg><span>${title}<small>${esc(context)}</small></span></summary>`;
}
function ideasView(i){
  const {list}=screenHorizon(horizon,i),h=horizons[horizon];
  const passed=list.filter(item=>!item.wait).length;
  const status=horizon==='day'?(list.length?`盤前 ${list.length} 檔`:'開盤後 40 分鐘'):!list.length?'未入選':`${passed} 檔符合`+(list.length>passed?` · ${list.length-passed} 檔待確認`:'');
  const headings=Object.entries(horizons).map(([key,meta])=>`<button data-horizon="${key}" aria-pressed="${key===horizon}">${meta.label}<small>${meta.term}</small></button>`).join('');
  const reason={swing:'收復五日線、量能與近端支撐沒有同時確認。',short:'均線、相對強度、法人與價位空間未同時達標。',mid:'檢查營收、獲利及法人動向後，沒有符合價位條件的公司。',long:'營運品質、估值與季線條件未同時通過。'}[horizon];
  const unavailable=horizon!=='long'&&i<I0?'本月缺少完整法人紀錄。':horizon==='mid'&&filter==='custom'&&!selected.size?'請先勾選自訂條件。':reason;
  const heading=horizon==='mid'?rules[filter][0]+'與籌碼':h.title;
  const main=horizon==='day'?`${list.length?stockDeck(list,i,dayCandidate):''}<div class="strategyBody">${dayPanel(i)}</div>`:
    list.length?stockDeck(list,i,selectionView):`<div class="strategyBody"><section class="thesisView quietState"><h2>本月不選</h2><p>${unavailable}</p></section></div>`;
  return `<div class="horizonDesk"><nav class="strategyNav" aria-label="操作策略">${headings}</nav>
    <div class="folioHead strategyName"><h3>${horizon==='day'?'分時研究':heading}</h3><small>${status}</small></div>
    ${main}
    ${horizon==='day'?'':`<div class="researchTray"><details id="trackRecord">${researchSummary('歷史驗證',`每月首檔達標股 · 截至 ${MONTHS[i]}`,'<path d="M3 4v16h18M7 15l4-5 4 2 6-8M16 4h5v5"/>')}<div class="auditBody"></div></details>
      ${horizon==='mid'?researchTools(i,list):''}</div>`}</div>`;
}
function researchTools(i,list){
  const picks=cohort(i,filter),others=picks.filter(x=>!list.some(item=>item.code===x.code));
  return `<details id="researchTools" ${researchOpen?'open':''}>${researchSummary('調整中期篩選與回測',`${rules[filter][0]} · 初篩 ${picks.length} 檔`,'<path d="M3 6h4m4 0h10M3 12h11m4 0h3M3 18h6m4 0h8"/><circle cx="9" cy="6" r="2"/><circle cx="16" cy="12" r="2"/><circle cx="11" cy="18" r="2"/>')}
    <div class="filterBody deskGrid ideaGrid"><div class="deskStack"><div class="ideaTools"><div id="filters">${Object.entries(rules).filter(([k])=>k!=='custom').map(([k,[label]])=>`<button data-filter="${k}" aria-pressed="${filter===k}">${label}</button>`).join('')}</div>${criteriaView()}</div>
      ${strategyLens(i)}</div><div class="deskStack researchLinks">
      <details id="gateRules"><summary>精選條件</summary><p>${rules[filter][1]}</p><p>營收年增、毛利率不退、累計 EPS 與營業現金流為正；五日雙法人分別淨買。收盤高於月線、月線高於季線，量比至少 1。支撐距離不超過平均波幅，壓力距離更大，依上方空間相對波幅排序。</p></details>
      ${others.length?`<button class="routeLink" id="allIdeas" aria-expanded="${showAll}">${showAll?'收合初篩':'其餘初篩 '+others.length+' 檔 · 非精選'}</button>`:''}
      ${showAll?others.map(x=>candidate(x,i)).join(''):''}
      <section class="studyLinks">${marketDesk.reviewEntry('ideas')}
      <button class="deskRow" id="trialOpen"><span>每月換股與 0050</span><b>›</b></button>
      <button class="deskRow" id="longOpen"><span>長期策略與回撤</span><b>›</b></button>
      <details id="auditCases"><summary>檢查歷史樣本</summary><button class="routeLink" id="historyOpen">檢視初篩失敗案例與分布 ›</button></details></section></div></div></details>`;
}
content.addEventListener('toggle',e=>{
  const panel=e.target;if(!panel.isConnected)return;
  if(panel.id==='researchTools')researchOpen=panel.open;
  if(panel.id==='trackRecord'&&panel.open)panel.querySelector('.auditBody').innerHTML=horizonAudit(S.mi);
},true);
content.addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b)return;
  if(b.dataset.horizon){
    if(horizon===b.dataset.horizon)return;
    horizon=b.dataset.horizon;researchOpen=false;showAll=false;drawDesk();
    $(`[data-horizon="${horizon}"]`).focus({preventScroll:true});return;
  }
  if(b.dataset.analysis){showBook(b.dataset.analysis,sectorOf(b.dataset.analysis));return;}
  if(b.dataset.hold){
    hold=b.dataset.hold;$('#strategyLens').outerHTML=strategyLens(S.mi);
    $(`[data-hold="${hold}"]`).focus({preventScroll:true});
  }
  if(b.dataset.filter){filter=b.dataset.filter;showAll=false;drawDesk();}
  if(b.id==='allIdeas'){showAll=!showAll;drawDesk();if(!showAll)window.scrollTo(0,0);}
  if(b.dataset.follow)toggleFollow(b.dataset.follow);
});

function changes(i){
  const found=[];
  if(i<1)return found;
  const a=breadth(dataAt(i)),b=breadth(dataAt(i-1));
  if(a!=null&&b!=null&&dataAt(i).secondary.n&&dataAt(i-1).secondary.n&&(a>=50)!==(b>=50))found.push({label:'市場廣度',detail:`站上月線 ${percent(b)} → ${percent(a)}`});
  for(const r of tracking.values()){
    if(!Object.hasOwn(BOOK,r.code))continue;
    const code=r.code,events=[];
    const test=r.basis==='growth'?yoy:marginDifference,now=test(code,i),prior=test(code,i-1);
    if(now<0 && prior!=null && prior>=0)events.push(r.basis==='growth'?'月營收年增轉負':'累計毛利率轉為年減');
    const [f,t]=monthFlows(code,i),[pf,pt]=monthFlows(code,i-1);
    if(f*t<0&&pf!=null&&pt!=null&&(Math.sign(f)!==Math.sign(pf)||Math.sign(t)!==Math.sign(pt)))events.push(f>0?'外資買超、投信賣超':'外資賣超、投信買超');
    const gap=relative(code,i),old=relative(code,i-1);
    if(gap<0&&old!=null&&old>=0)events.push('月表現轉為落後同業');
    if(events.length)found.push({code,label:companyName(code),detail:events.join(' · ')});
  }
  return found;
}
function updateAlerts(){
  if(S.mi<0)return;
  const n=changes(S.mi).length;
  $('#alerts').textContent=n?String(n):'';
  $('#alerts').setAttribute('aria-label',`${n} 項變化`);
}
content.addEventListener('click',e=>{if(e.target.closest('[data-market]'))changeRoute('market');});
const proof=$('#studyProof');
let span=3,cost=0;
const mean=values=>values.length?values.reduce((a,b)=>a+b,0)/values.length:null;
function performanceFor(c,i,n){
  const series=PACK.returns[c],a=series?.[MONTHS[i]],b=series?.[MONTHS[i+n]];
  return change(b,a);
}
function drawdown(c,i,n){
  let high=PACK.returns[c][MONTHS[i]],worst=0;
  for(let k=i+1;k<=i+n;k++){
    const bounds=PACK.risk[c]?.[MONTHS[k]];
    if(!bounds)return null;
    const [low,peak,internal]=bounds;
    worst=Math.min(worst,internal,low/high-1);high=Math.max(high,peak);
  }
  return 100*worst;
}
function proofRows(end,n){
  const rows=[];let missing=0;
  for(let i=1;i+n<=end;i++){
    const fund=performanceFor('0050',i,n),tsmc=performanceFor('2330',i,n),market=performanceFor('TAIEX',i,n);
    for(const {code} of cohort(i,filter)){
      const gross=performanceFor(code,i,n);
      if([gross,fund,tsmc,market].some(v=>v==null)){missing++;continue;}
      const dd=drawdown(code,i,n);
      if(dd==null){missing++;continue;}
      const net=gross-cost;
      rows.push({code,i,net,fund,tsmc,market,dd,excess:net-fund});
    }
  }
  return {rows,missing};
}
function showProof(){
  const {rows,missing}=proofRows(S.mi,span),count=rows.length;
  const avg=key=>mean(rows.map(r=>r[key]));
  const positive=rows.filter(r=>r.net>0).length,behind=rows.filter(r=>r.excess<0).sort((a,b)=>a.excess-b.excess);
  $('#proofTitle').textContent=rules[filter][0]+' · 歷史驗證';
  let html=note(`只看截至 ${MONTHS[S.mi]} 已到期案例 · 固定名單回看`)+`<div class="barChoices">${[1,3,6,12].map(n=>`<button data-period="${n}" aria-pressed="${n===span}">${n} 個月</button>`).join('')}</div><div class="cost">個股單次來回成本假設<button data-cost aria-pressed="${cost>0}">${cost?'扣 0.5%':'不扣成本'} ⇄</button></div>`;
  if(count){
    html+=`<h3>${count} 筆入選，${behind.length} 筆落後 0050</h3>`;
    html+=pair('正報酬占比',percent(rate(positive,count)))+pair('平均／中位報酬',`${signed(avg('net'))} ／ ${signed(median(rows.map(r=>r.net)))}`)+pair('最差單筆期間回撤',signed(Math.min(...rows.map(r=>r.dd))));
    html+=comparison('同期平均報酬 · 每檔每月一筆',[[rules[filter][0],avg('net')],['0050',avg('fund')],['台積電 2330',avg('tsmc')],['大盤報酬指數',avg('market')]])+pair('個股平均相對 0050',signed(avg('excess'),' 個百分點'),avg('excess'));
    html+='<h3>入選時的市場環境</h3>';
    for(const strong of [true,false]){
      const segment=rows.filter(r=>{const broad=breadth(dataAt(r.i));return broad!=null&&(broad>=50)===strong;});
      html+=pair(strong?'至少半數站上月線':'不足半數站上月線',`${segment.length} 筆 · ${signed(mean(segment.map(r=>r.net)))}`);
    }
    if(behind.length)html+='<h3>落後最多 · 相對 0050</h3>'+behind.slice(0,5).map(r=>`<button class="failRow" data-replay="${r.i}" data-ticker="${r.code}"><span>${MONTHS[r.i]}　${companyName(r.code)}</span><b>${signed(r.excess,' 個百分點')} ›</b></button>`).join('');
  }else{
    const first=MONTHS.slice(1,S.mi+1).findIndex((_,k)=>cohort(k+1,filter).length)+1;
    html+=note(first && first+span>S.mi ? `首批符合條件的月份為 ${MONTHS[first]}，截至 ${MONTHS[S.mi]} 尚未滿 ${span} 個月。` : '沒有可比較的已到期案例。');
  }
  html+=note(`排除 ${missing} 筆缺資料的案例。每月全數入選個股各算一筆，可能重複且期間重疊。不是投資組合績效。`);
  html+=`<details><summary>計算方式與限制</summary><p>以訊號月和期末最後交易日比較，沿用原站含息及公司行動近似調整，回撤按日收盤。成本情境只從個股報酬扣 0.5 個百分點，基準與回撤未扣成本。上櫃早期股息與財務資料可能不完整。</p><p>使用固定名單，財報可能事後修正；未模擬次日成交、滑價或資金配置。這是回溯檢視，不是樣本外驗證，不能證明策略有效。</p></details>`;
  $('#proofBody').innerHTML=html;proof.scrollTop=0;
}
content.addEventListener('click',e=>{if(e.target.closest('#historyOpen')){showProof();proof.showModal();}});
proof.onclick=e=>{
  const b=e.target.closest('button');if(!b)return;
  if(b.dataset.period){span=Number(b.dataset.period);showProof();}
  if(b.hasAttribute('data-cost')){cost=cost?0:.5;showProof();}
  if(b.dataset.replay){
    proof.close();
    showBook(b.dataset.ticker,sectorOf(b.dataset.ticker));
  }
};

const criteria=[['lines','收盤站上 5、10、20 日均線'],['cap','當月最後交易日收盤漲停'],['records','月營收連三月創收錄新高'],['increase','月營收高於上月'],['high','收盤創 20 日新高'],['eps','最新累計 EPS 為正']];
const selected=new Set(criteria.map(([k])=>k));
rules.custom=['自訂條件','必要條件缺資料就不列入；其他條件只用於排序，不重複計算分數。'];
const checked=new Map();
function facts(c,i){
  const cache=c+':'+i;if(checked.has(cache))return checked.get(cache);
  const b=BOOK[c],m=MONTHS[i],last=dataAt(i)?.end;
  const recent=b.candles.filter(r=>r[0]<=last).slice(-20),enough=recent.length===20&&recent.at(-1)[0]===last;
  const prices=recent.map(r=>Math.round(r[4]*100)),p=prices.at(-1);
  const revenue=known(b.revenue,i),eps=lastKnown(b.profit,i)?.[2];
  const covers=n=>revenue.length>=n && Array.from({length:n},(_,j)=>revenue.at(-1-j)[1]===MONTHS[i-1-j]).every(Boolean);
  const result={lines:enough?[5,10,20].every(n=>p*n>prices.slice(-n).reduce((a,b)=>a+b,0)):null,
    cap:recent.at(-1)?.[0]===last?b.limit[m]??null:null,
    high:enough?p>Math.max(...prices.slice(0,-1)):null,
    records:covers(4)?[1,2,3].every(n=>revenue.at(-n)[2]>Math.max(...revenue.slice(0,-n).map(r=>r[2]))):null,
    increase:covers(2)?revenue.at(-1)[2]>revenue.at(-2)[2]:null,eps:eps==null?null:eps>0};
  checked.set(cache,result);return result;
}
function customPick(c,i){
  if(!selected.size||!closing(c,i))return null;
  const row=facts(c,i),must=criteria.slice(0,2).filter(([k])=>selected.has(k)),extra=criteria.slice(2).filter(([k])=>selected.has(k));
  if(must.some(([k])=>row[k]!==true))return null;
  const hit=extra.filter(([k])=>row[k]===true),unknown=extra.filter(([k])=>row[k]==null);
  if(!must.length&&!hit.length)return null;
  const why=[must.length?`必要 ${must.length} 項皆符合`:'',extra.length?`加分 ${hit.length} 項`:'',unknown.length?`${unknown.length} 項未知`:''].filter(Boolean).join(' · ');
  return {code:c,score:hit.length,why};
}
function criteriaView(){
  const options=(start,end)=>criteria.slice(start,end).map(([k,label])=>`<label><input type="checkbox" data-condition="${k}" ${selected.has(k)?'checked':''}>${label}</label>`).join('');
  return `<button id="customRule" aria-pressed="${filter==='custom'}">自訂條件 <span>${filter==='custom'?'收起':'›'}</span></button>`+(filter==='custom'?`<div id="choices"><b>必要 · 全部符合</b>${options(0,2)}<b>加分 · 每項一分</b>${options(2)}<details><summary>月末判定方式</summary><p>漲停依參考價及一般股跳動單位估算。缺值標未知，不把 EPS 當 0。不選必要條件時至少符合一項加分。</p></details><button class="routeLink" id="restoreRules">恢復六項</button></div>`:'');
}
function breakdown(c,i){
  if(filter!=='custom')return '';
  const items=facts(c,i);
  return `<details><summary>逐項核對</summary>${criteria.filter(([k])=>selected.has(k)).map(([k,n])=>pair(n,items[k]==null?'未知':items[k]?'符合':'未符合')).join('')}</details>`;
}
content.addEventListener('click',e=>{
  if(e.target.closest('#customRule')){filter=filter==='custom'?'growth':'custom';showAll=false;drawDesk();}
  if(e.target.closest('#restoreRules')){criteria.forEach(([k])=>selected.add(k));cohorts.clear();showAll=false;drawDesk();}
});
content.addEventListener('change',e=>{
  const k=e.target.dataset.condition;if(!k)return;
  if(e.target.checked)selected.add(k);else selected.delete(k);
  cohorts.clear();showAll=false;drawDesk();content.querySelector(`[data-condition="${k}"]`).focus({preventScroll:true});
});

function holdingStudy(end,kind,months,fee=.005){
  const groups=[];let missing=0;
  for(let i=1;i+months<=end;i++){
    const picks=cohort(i,kind);if(!picks.length)continue;
    const start=MONTHS[i+1],last=MONTHS[i+months];
    const net=code=>{
      const a=PACK.entry[code]?.[start],b=PACK.returns[code]?.[last];
      return a>0&&b>0?100*(b/a-1-fee):null;
    };
    const fund=net('0050'),returns=picks.map(p=>net(p.code));
    if(fund==null||returns.includes(null)){missing++;continue;}
    groups.push({signal:MONTHS[i],start,last,count:picks.length,selected:mean(returns),fund});
  }
  return {groups,missing};
}

// Same start for all screens: the two-month flow rule first becomes observable in Dec 2025.
function trial(end,from=MONTHS.indexOf('2025-12')){
  if(from<0||end<=from)return null;
  const start=MONTHS[from+1],last=MONTHS[end],fee=.005;
  const benchmark=PACK.returns['0050'][last]/PACK.entry['0050'][start]-fee;
  const rows=Object.keys(rules).map(kind=>{
    let wealth=1,peak=1,dd=0,count=0,miss=0,active=0;
    const periods=[];
    for(let i=from;i<end;i++){
      const buys=cohort(i,kind),month=MONTHS[i+1],returns=[];
      for(const {code} of buys){
        const entry=PACK.entry[code]?.[month];
        const exit=i+1===end ? PACK.returns[code]?.[last] : PACK.entry[code]?.[MONTHS[i+2]];
        if(!entry || !exit){miss++;returns.push(0);continue;}
        returns.push(exit/entry-1-fee);count++;
      }
      const r=returns.length?mean(returns):0;
      if(returns.length)active++;
      wealth*=1+r;peak=Math.max(peak,wealth);dd=Math.min(dd,wealth/peak-1);
      periods.push({month,positions:buys.length,r});
    }
    return {kind,wealth,dd,active,count,miss,periods};
  });
  return {start:PACK.market[start].start,end:PACK.market[last].end,benchmark,rows,months:end-from};
}
function showTrial(){
  const result=trial(S.mi);
  $('#proofTitle').textContent='同一筆本金，和 0050 比';
  let html=note('六種篩選條件分開試算，另列自訂條件。');
  if(!result)html+=note('法人連買資料到 2025 年 12 月才滿兩個月，請選 2026 年 1 月以後。');
  else{
    const {start,end,benchmark,rows,months}=result;
    html=note(`${start} 至 ${end} · ${months} 期 · 起始各 100 元`)+pair('0050 買入持有',`${number(benchmark*100,2)} 元　${signed((benchmark-1)*100)}`);
    html+=comparison('每月換股相對 0050 · 期末多賺或少賺（元）',rows.map(r=>[rules[r.kind][0],100*(r.wealth-benchmark)]),v=>(v>0?'+':'')+number(v,2));
    html+=`<table class="flowTable trial"><thead><tr><th>篩選</th><th>期末金額</th><th>累計報酬</th><th>有持股</th></tr></thead><tbody>${rows.map(r=>`<tr><th>${rules[r.kind][0]}</th><td>${number(r.wealth*100,2)}</td><td data-dir="${dir(r.wealth-1)}">${signed((r.wealth-1)*100)}</td><td>${r.active}/${months}</td></tr>`).join('')}</tbody></table>`;
    html+='<details><summary>換股與費用</summary><p>月末選股，下一交易日收盤等額投入，下一次換股或最後月底結算。沒入選就保留現金。每次整組重買扣 0.5 個百分點，0050 只扣一次。</p></details>';
    const miss=rows.reduce((a,r)=>a+r.miss,0);
    if(miss)html+=note(`${miss} 筆缺進出價格，該筆當現金，非實際成交。`);
    html+=`<details><summary>各期明細</summary>${rows.map(r=>`<h3>${rules[r.kind][0]}</h3>`+r.periods.map(p=>pair(`${p.month}　${p.positions} 檔`,signed(p.r*100))).join('')).join('')}</details>`;
  }
  $('#proofBody').innerHTML=html+note('固定名單，含息估算；未計滑價，非實單績效。');
  proof.showModal();proof.scrollTop=0;
}
content.addEventListener('click',e=>{if(e.target.closest('#trialOpen'))showTrial();});

const chartPanel=el('section','workbench');
const shapes={hline:'水平線',trend:'趨勢線',measure:'量測'};
const chartMarks=new Map(),periods=new Set(window.researchChart.ma);
let kplot=null,interval='日',shownBands=false,markKey='',bands=[],levels=false;
const periodList=()=>[...periods].sort((a,b)=>a-b);
const maPalette=['#a74413','#285997','#75429a','#117164','#89345d','#635847'];
chartPanel.innerHTML=`<div class="plotCommands">
<div class="chartToolbar"><div class="cycle">${['日','週','月'].map(u=>`<button data-cycle="${u}" aria-label="${u} K">${u}</button>`).join('')}</div><div class="chartNav"><button id="plotReset" aria-label="重設圖表" title="重設圖表"><svg aria-hidden="true" width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 10a8 8 0 1 1 2 8M4 4v6h6"/></svg></button></div><button id="toolsButton" aria-expanded="false" aria-controls="toolsBox">工具</button><button id="enlarge">放大</button></div>
<div id="toolsBox" hidden><button data-back aria-label="收起工具">關閉工具 ×</button><div id="toolRail"><button id="levels">前高低</button>${Object.entries(shapes).map(([k,v])=>`<button data-shape="${k}">${v}</button>`).join('')}<button id="bb">布林</button>${[5,10,20,60,120,240].map(n=>`<button data-ma="${n}">MA${n}</button>`).join('')}<button id="removeTool" disabled>刪選線</button></div></div></div>
<div id="prices"></div><div id="refLegend"></div><div id="pricePane"></div><div id="plotTools" hidden></div><div id="osc"></div>`;
const inside=s=>$(s,chartPanel);
const cycles=inside('.cycle');
for(const button of cycles.children)button.textContent=button.getAttribute('aria-label');
const cycleChoice=window.deskChoice(cycles,'cycle','圖表週期');
if(cycleChoice&&accountStock){
  const minute=el('button','','分時');minute.dataset.techMinutes='';
  minute.onclick=()=>$('#stockMinutes').click();cycles.prepend(minute);
}
function barsAt(c,i,cycle){
  const b=BOOK[c],byDate=new Map();
  for(const [m,trades] of Object.entries(b.trades))if(m<=MONTHS[i])for(const row of trades)byDate.set(row[0],row);
  let daily=b.candles.filter(r=>r[0].slice(0,7)<=MONTHS[i]).map(([t,open,high,low,close,volume])=>{
    const flow=byDate.get(t);
    return {t,label:t,open,high,low,close,volume,foreign:flow?.[1]??null,trust:flow?.[2]??null};
  });
  const extra=stockTape.get(c)?.rows;
  if(extra?.length){
    const shared=daily.findIndex(r=>r.t===extra[0].t);
    const match=shared>=0 && daily.slice(shared).every((r,k)=>r.t===extra[k]?.t && r.close===extra[k].close);
    daily=match?[...daily.slice(0,shared),...extra]:extra;
  }
  return aggregate(daily,cycle);
}
let priceBand=null,bandKey='';
function chartBand(rows,start,end){
  const id=markKey+':'+start+':'+end;
  if(id!==bandKey){
    priceBand=density(rows.slice(start,end));bandKey=id;
    const hint=inside('#bandHint');
    if(hint)hint.textContent=priceBand?`成交密集 ${number(priceBand.low,2)}–${number(priceBand.high,2)}`:'';
  }
  return priceBand;
}
function readChart(){
  if(!kplot||!chartPanel.isConnected)return;
  const j=kplot.hover>=0?kplot.hover:kplot.view.end-1,bar=kplot.candles[j];if(!bar)return;
  const fields=[bar.label,`開 ${bar.open}`,`高 ${bar.high}`,`低 ${bar.low}`,`收 ${bar.close}`];
  if(inside('#prices').dataset.candle!==fields.join('|')){
    inside('#prices').dataset.candle=fields.join('|');inside('#prices').replaceChildren(...fields.map(s=>el('span','',s)));
  }
}
function toolState(){
  if(!kplot)return;
  const tool=kplot.drawings.tool;
  chartPanel.querySelectorAll('[data-shape]').forEach(b=>b.setAttribute('aria-pressed',tool===b.dataset.shape));
  chartPanel.querySelectorAll('[data-ma]').forEach(b=>b.setAttribute('aria-pressed',periods.has(+b.dataset.ma)));
  inside('#bb').setAttribute('aria-pressed',shownBands);
  inside('#levels').setAttribute('aria-pressed',levels);
  inside('#removeTool').disabled=!kplot.drawings.selected;
  inside('#plotTools').hidden=!tool&&!kplot.drawings.selected;
  inside('#plotTools').innerHTML=tool?`<span>${shapes[tool]} · ${tool==='hline'?'點一下定位':'選起點和終點'}</span><button data-stop>取消</button>`:'<button data-delete>刪除選線</button><button data-stop>完成</button>';
}
function showTools(open){
  inside('#toolsBox').hidden=!open;
  inside('#toolsButton').setAttribute('aria-expanded',open);
  if(open)inside('#toolRail').scrollTop=0;
}
const shown=[...window.researchChart.panes];
let paneHeight=72;
function fitPlots(){
  if(!chartPanel.isConnected || !chartPanel.clientHeight)return;
  const available=chartPanel.clientHeight-inside('.plotCommands').offsetHeight-inside('#plotTools').offsetHeight-inside('#prices').offsetHeight-inside('#refLegend').offsetHeight-48-5*shown.length;
  paneHeight=clamp(Math.floor(available/(shown.length+4.6)),38,74);
  chartPanel.style.setProperty('--sub-h',paneHeight+'px');
}
let plotFrame;
new ResizeObserver(()=>{
  if(!kplot||!chartPanel.isConnected||plotFrame)return;
  plotFrame=requestAnimationFrame(()=>{
    plotFrame=null;
    if(!chartPanel.isConnected)return;
    const previous=paneHeight;
    fitPlots();
    if(paneHeight!==previous)kplot.draw();
  });
}).observe(chartPanel);
function configurePanes(s){
  const pane=k=>s.institutionalPanes[k]?.pane||s[k+'Pane'];
  const keys=new Map([...s.switcher.querySelectorAll('[data-study]')].map(b=>[b.dataset.study,b]));
  s.root.prepend(s.switcher);
  for(const k of ['volume','foreign','trust','macd','kd','rsi'])s.switcher.append(keys.get(k));
  const add=window.deskChoice(s.switcher,'panes','副圖',{host:inside('.chartToolbar'),multiple:true});
  if(add)inside('.chartNav').before(add);
  const render=s.draw.bind(s);
  // The original single-pane painters share the main K chart's time axis and crosshair.
  s.draw=()=>{
    s.root.hidden=false;s.switcher.hidden=false;
    for(const k of shown){s.active=k;render();}
    s.active=shown[0]||'volume';
    for(const [k,b] of keys){
      const selected=shown.includes(k);
      pane(k).hidden=!selected;b.setAttribute('aria-pressed',selected);b.disabled=!selected&&shown.length>=3;
    }
  };
  function refresh(){
    for(const id of shown)s.root.append(pane(id));
    fitPlots();kplot.draw();
  }
  s.select=k=>{
    if(!keys.has(k)||shown.includes(k)||shown.length>=3)return;
    shown.push(k);refresh();
  };
  for(const [k,button] of keys){
    const title=pane(k).querySelector('.kc-study-title');
    const close=el('button','dropPane','×');close.setAttribute('aria-label','移除'+button.textContent);
    close.onclick=()=>{
      const index=shown.indexOf(k);if(index<0)return;
      shown.splice(index,1);refresh();(add||button).focus({preventScroll:true});
    };
    title.replaceChildren(el('span','indicatorName',button.textContent),close);
  }
}
function setOverlays(){
  const r=kplot.candles.slice(-21,-1);
  const source=levelAt(stock,S.mi);
  const tape=stockTape.get(stock),stamp=kplot.candles.at(-1)?.t;
  const v=source?.day===stamp?source:tape?.day===stamp&&tape.levels?{
    support:[[tape.levels.support?.[0]?.level]],resistance:[[tape.levels.resistance?.[0]?.level]]
  }:null;
  const priceLines=v?['support','resistance'].flatMap((key,k)=>{
    const value=v[key][0]?.[0],label=k?'壓力':'支撐';
    return value?[{value,color:k?'#a33924':'#157157',label,short:label}]:[];
  }):[];
  kplot.overlays=levels&&r.length===20?[
    {value:Math.max(...r.map(x=>x.high)),color:'#a33924',label:'前高',short:'前高'},
    {value:Math.min(...r.map(x=>x.low)),color:'#157157',label:'前低',short:'前低'}]:priceLines;
  inside('#refLegend').innerHTML=kplot.overlays.map(o=>`<span style="--lineColor:${o.color}">${o.label} ${number(o.value,2)}</span>`).join('');
  inside('#refLegend').insertAdjacentHTML('beforeend','<span id="bandHint"></span>');bandKey='';
  fitPlots();
  const labels=kplot.overlays.map(o=>`${o.label} ${number(o.value,2)}`).join('，');
  kplot.canvas.setAttribute('aria-label',`${STK.tw[stock].name} ${interval}K，${kplot.candles.length} 根。可平移和縮放。${labels}`);
  kplot.draw();toolState();
}
function sizePlot(){return Math.max(92,inside('#pricePane').clientHeight);}
function mountChart(){
  $('#chartSlot').append(chartPanel);
  if(!kplot){
    // 更換週期時，資料、布林與畫線必須屬於同一根末日才可顯示。
    class StudyPlot extends window.KChart {
      draw(){if(!this.loading)super.draw();}
      load(rows,marks){
        this.loading=true;
        try{
          this.cancelDrawing();
          this.setData(rows,{unit:interval,count:innerWidth<600?48:80});
          bands=this.boll;this.boll=shownBands?bands:[];
          this.setDrawings(marks);
        }finally{this.loading=false;}
      }
    }
    kplot=new StudyPlot(inside('#pricePane'),{deskInk:window.researchInk,height:sizePlot,periodStudies:true,densityBand:chartBand,twoAxisPinch:true,macd:false,inlineAxis:true,fitCandles:true,legend:false,
      maPeriods:periodList(),maColors:maPalette,studyHost:inside('#osc'),volumeKind:'volume',studies:['volume','macd','kd','rsi','foreign','trust'],selectionRoots:[chartPanel],onDraw:readChart,
      studyHeight:()=>paneHeight,
      onView:(a,b)=>{inside('#pricePane').setAttribute('aria-label',a&&b?`可見區間 ${a.t} 至 ${b.t}`:'尚無資料');},
      drawings:{onChange:()=>{chartMarks.set(markKey,kplot.drawings.items.map(r=>JSON.parse(JSON.stringify(r))));toolState();},onTool:toolState,onSelect:toolState}});
    for(const chip of chartPanel.querySelectorAll('.chart-chip'))chip.replaceWith(el('span','indicatorName',chip.textContent));
    configurePanes(kplot.studies);
  }
  showTools(false);
  const rows=barsAt(stock,S.mi,interval);
  markKey=stock+':'+interval+':'+rows.at(-1)?.t;
  kplot.load(rows,chartMarks.get(markKey)||[]);
  chartPanel.querySelectorAll('[data-cycle]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.cycle===interval));
  inside('#enlarge').textContent=book.classList.contains('focused')?'縮回':'放大';
  setOverlays();
}
book.addEventListener('pointerdown',e=>{
  if(!inside('#toolsBox').hidden&&!e.target.closest('#toolsBox,#toolsButton'))showTools(false);
});
book.addEventListener('cancel',e=>{
  if(!inside('#toolsBox').hidden){e.preventDefault();showTools(false);inside('#toolsButton').focus();}
});
chartPanel.addEventListener('click',e=>{
  const b=e.target.closest('button');if(!b)return;
  const {cycle,ma,shape}=b.dataset;
  if(cycle){interval=cycle;mountChart();}
  if(b.id==='plotReset')kplot.reset();
  if(b.id==='enlarge'){
    const large=book.classList.toggle('focused');b.textContent=large?'縮回':'放大';studyScroll.scrollTop=0;fitPlots();kplot.draw();
  }
  if(b.id==='toolsButton')showTools(inside('#toolsBox').hidden);
  if(b.hasAttribute('data-back'))showTools(false);
  if(ma){
    if(periods.has(+ma))periods.delete(+ma);else periods.add(+ma);
    kplot.setMaPeriods(periodList(),maPalette);toolState();
  }
  if(b.id==='levels'){levels=!levels;setOverlays();}
  if(b.id==='bb'){shownBands=!shownBands;kplot.boll=shownBands?bands:[];kplot.draw();toolState();}
  if(shape){kplot.setTool(shape);showTools(false);}
  if(b.hasAttribute('data-stop'))kplot.cancelDrawing();
  if(b.id==='removeTool'||b.hasAttribute('data-delete'))kplot.deleteSelectedDrawing();
});

function daySetup(rows,j){
    const recent=rows.slice(j-59,j+1),close=recent.at(-1)[4],prev=rows[j-1];
    const highs=recent.map(r=>r[2]),lows=recent.map(r=>r[3]);
    const low=Math.min(...lows.slice(-20)),high=Math.max(...highs.slice(-20));
    const near=Math.min(...lows.slice(-5))<=low*1.02;
    const m5=mean(recent.slice(-5).map(r=>r[4])),m10=mean(recent.slice(-10).map(r=>r[4]));
    const lifted=close>m5&&close>prev[2];
    const run=high>=Math.min(...lows.slice(0,40))*1.2;
    const lost=close<m10&&close<prev[3];
    const rebound=near?(lifted?'收復昨高':'低檔待確認'):'未靠近區間低點';
    const pressure=run?(lost?'跌破昨低與十日線':close<m10?'退回十日線下':'仍在十日線上'):'未見急漲後轉弱';
    return {low,high,close,prev,m5,m10,near,lifted,run,lost,rebound,pressure};
}
function priceContext(c,i){
  const rows=BOOK[c].candles.filter(r=>r[0].slice(0,7)<=MONTHS[i]);
  if(rows.length<61||rows.at(-1)[0]!==dataAt(i).end)return note('月底行情缺漏或未滿 61 日，暫不判讀。');
  const last=rows.length-1;
  const x=daySetup(rows,last),goal=Math.max(x.prev[2],x.m5),line=Math.min(x.prev[3],x.m10);
  const label=x.run&&x.lost?'急漲後轉弱':x.near&&x.lifted?'低檔回升':x.near?'反彈尚未確認':x.close>=x.m10?'守住十日線':'跌回十日線下';
  return `<section class="priceCheck"><div class="signalHead"><h3>${label}</h3><span>日線 · ${rows[last][0].slice(5)}</span></div>
    ${pair('反彈觀察',x.rebound)}${pair('回吐風險',x.pressure)}
    <details id="signalBasis"><summary>關鍵價位與過去案例</summary>
    ${pair('近 20 日低點',fmtPrice(x.low))}${pair('近 20 日高點',fmtPrice(x.high))}${pair('距近期高點',signed(change(x.close,x.high)))}
    ${pair('昨高與五日線較高者',fmtPrice(goal))}${pair('昨低與十日線較低者',fmtPrice(line))}
    <p>近五日曾靠近 20 日低點（差距 2% 以內），且收盤站上昨高及五日線，才算低檔回升。近 20 日高點比前 40 日低點高至少 20%，再跌破昨低與十日線，列為急漲後轉弱。</p><div class="examples"></div>
    <p>只看收盤前已發生的事。未還原日線可能受除權息影響；不等於已找到底部或應該賣出。</p></details></section>`;
}
function pastSetups(c,i){
  const bars=BOOK[c].candles.filter(r=>r[0].slice(0,7)<=MONTHS[i]);
  const results=[[],[]],next=[60,60];
  for(let j=60;j+10<bars.length;j++){
    const {near,lifted,run,lost,close}=daySetup(bars,j);
    [near&&lifted,run&&lost].forEach((met,k)=>{
      if(!met||j<next[k])return;
      results[k].push(change(bars[j+10][4],close));next[k]=j+11;
    });
  }
  return results.map((xs,k)=>`<h3>${k?'急漲後轉弱':'低檔回升'} · ${xs.length} 次</h3>`+(xs.length<5?note('不足 5 次，暫不顯示比例。'):pair(k?'10 日後收低':'10 日後收高',percent(rate(xs.filter(r=>k?r<0:r>0).length,xs.length)))+pair('10 日漲跌中位數',signed(median(xs))))).join('')+note('同檔、不重疊，僅含所選月份結束前已滿 10 個交易日的案例。');
}

const longNames={fund:'0050',trend:'相對動能',stable:'波動過濾'};
function longTable(values){
  return `<table class="flowTable longTable"><thead><tr><th>組合</th><th>期末金額</th><th>年化</th><th>最大回撤</th></tr></thead><tbody>${Object.keys(longNames).map(k=>{
    const a=values[k],end=a.at(-1).cashOut,dd=Math.min(...a.map(r=>r.dd));
    const annual=100*(Math.pow(end/100,12/a.length)-1);
    return `<tr><th>${longNames[k]}</th><td>${number(end,2)}</td><td>${signed(annual)}</td><td data-dir="neg">${signed(dd*100)}</td></tr>`;
  }).join('')}</tbody></table>`;
}
function originalWindows(){
  const candidates=Object.entries(rules);
  const lines=candidates.map(([k,[label]])=>{
    const start=MONTHS.indexOf(({growth:'2025-11',turn:'2025-11',gap:'2025-11',funds:'2025-12',chain:'2024-12',pull:'2025-11',custom:'2021-01'})[k]);
    if(S.mi<=start)return '';
    const window=trial(S.mi,start),row=window.rows.find(r=>r.kind===k);
    if(!row.active)return '';
    return `<tr><th>${label}</th><td>${window.months}</td><td>${number(row.wealth*100,2)}</td><td>${number(window.benchmark*100,2)}</td></tr>`;
  }).join('');
  return lines?`<table class="flowTable longTable"><thead><tr><th>篩選</th><th>月數</th><th>期末金額</th><th>同期 0050</th></tr></thead><tbody>${lines}</tbody></table>`+note('每列各從 100 元起算，只與同列 0050 比。固定 120 檔，條件依可取得資料起算，沒有符合的月份持現金。自訂使用目前勾選條件。每次整組換股扣 0.5 個百分點，0050 扣一次。'):note('這個月份之前還沒有可比較的組合。');
}
function longCandidates(){
  const group=LONG.picks[MONTHS[S.mi]];if(!group)return '';
  const section=k=>`<h3>${longNames[k]} · ${group[k].length} 檔</h3>`+group[k].map(([code,name,move])=>{
    const cells=`<span>${esc(name)} ${esc(code)}</span><b>${signed(move)}${BOOK[code]?' ›':''}</b>`;
    return BOOK[code]?`<button class="failRow" data-long-code="${code}">${cells}</button>`:`<div class="pair">${cells}</div>`;
  }).join('');
  return `<details id="longPicks"><summary>${group.date} 入選名單</summary>${note('數字是過去動能，不是未來報酬。帶箭頭的公司可查看個股。')}${section('trend')}${section('stable')}</details>`;
}
proof.addEventListener('click',e=>{
  const c=e.target.closest('[data-long-code]')?.dataset.longCode;
  if(c){proof.close();showBook(c,sectorOf(c));}
});
function longSample(i){
  const cutoff=dataAt(i).end,dates=LONG.dates.filter(d=>d[2]<=cutoff);
  return {dates,sub:Object.fromEntries(Object.keys(longNames).map(k=>[k,LONG[k].slice(0,dates.length)]))};
}
function longChart(sub){
  return comparison('各投入 100 元 · 估計清倉後金額（元）',Object.entries(longNames).map(([k,name])=>[name,sub[k].at(-1).cashOut]),v=>number(v,2));
}
function showLong(){
  const {dates,sub}=longSample(S.mi),n=dates.length;
  if(!n)return;
  const end=dates.at(-1)[2];
  const tail=k=>sub[k].at(-1),ratio=tail('trend').cashOut/tail('fund').cashOut;
  const split=dates.findIndex(d=>d[2]>='2022-01-01');
  const later=k=>tail(k).cashOut/sub[k][split].value;
  const splitRows=split>=0&&split<n-1?`<h3>2022 年起再看</h3>`+Object.keys(longNames).map(k=>pair(longNames[k],signed((later(k)-1)*100))).join('')+note('由 2022 年首個交易日接續持有，不是重新選參數。'):'';
  const extra=Object.keys(longNames).map(k=>pair(longNames[k],number(tail(k).stress,2)+' 元')).join('');
  const losses=k=>sub[k].reduce((t,r)=>t+r.written.length,0);
  $('#proofTitle').textContent='上市股長期比較';
  $('#proofBody').innerHTML=`<p>${dates[0][1]} — ${end} · ${n} 期</p>${comparison('從高點到低點 · 最大回撤',Object.entries(longNames).map(([k,name])=>[name,100*Math.min(...sub[k].map(r=>r.dd))]))}<h3>起始各 100 元</h3>${longTable(sub)}<p>動能版期末是 0050 的 ${number(ratio,2)} 倍，${Math.min(...sub.trend.map(r=>r.dd))<Math.min(...sub.fund.map(r=>r.dd))?'回撤也更深。':'仍須看回撤。'}</p>${splitRows}
    ${longCandidates()}<details><summary>成本加倍後還剩多少？</summary>${extra}${note('每邊成本從 0.25% 改為 0.5%，依實際買賣金額重算。')}</details>
    <details id="oldWindows"><summary>原選股條件的最長區間</summary><div></div></details>
    <details><summary>規則、風險與限制</summary><p>每月以當時有行情的上市普通股選取近 20 日平均成交額前 200。至少有連續 200 筆有效收盤，並具備 240 與 20 個交易日前的資料。</p><p>動能版：以第 240 日至第 20 日前的含息漲幅取前 20。波動過濾：動能為正且在 200 日均線上，除以近 60 日波動排名，原持股仍在前 30 優先留。每檔目標 5%，不足留現金。</p><p>月底選，次月首交易日收盤換股，成本每邊 0.25%，末期估計清倉。0050 同期買入持有。缺報價、無量或近漲跌停且一價時不交易。連續 20 個交易日缺價假設全損：動能 ${losses('trend')} 次、波動過濾 ${losses('stable')} 次；沒有計入下市補償。</p><p>股利再投入與公司行動近似調整。最大回撤按每日收盤相對先前高點計算；月度可能跨到下月第一個交易日。非實單，未模擬成交排隊與完整滑價。分段比較不是獨立樣本外驗證。</p></details>`;
  $('#oldWindows').ontoggle=e=>{if(e.target.open)$('div',e.target).innerHTML=originalWindows();};
  proof.showModal();proof.scrollTop=0;
}
content.addEventListener('click',e=>{if(e.target.closest('#longOpen'))showLong();});

function makeFocus({caption,empty,block,row,action,select,sections,openDetail,pages,redraw}){
  const {nav,profiles,stocks,close,notices}=FOCUS;
  const periods={'1m':'近一個月','3m':'近三個月','6m':'近六個月','1y':'近一年',ytd:'今年以來'};
  let period='3m',selected='',lens='core',flowSide='opposite',industry='';
  const lookup=Object.fromEntries(nav.funds.map(f=>[f.code,f]));
  const rank=()=>nav.ranks[period]||[];
  const rankDay=()=>nav.asOf?.[period]||nav.day;
  const monthly=()=>nav.frequency==='monthly'||rankDay()!==nav.day;
  const holdingDay=()=>rank().map(c=>profiles[c]?.day).filter(Boolean).sort().at(-1);
  const pct=v=>v==null?'—':(v>0?'+':'')+number(v,2)+'%';
  const pp=v=>v==null?'—':(v>0?'+':'')+number(v,2)+' 個百分點';
  const sign=(v,text)=>`<span data-dir="${dir(v)}">${text}</span>`;
  const shares=v=>v==null?'—':(v>0?'+':'')+number(v/1000,Math.abs(v)<1000?3:1)+' 張';
  const weight=h=>h.weight==null?'—':number(h.weight,2)+'%';
  const link=(c,name,why,right)=>row(`<strong>${esc(name)}</strong> ${caption(c)}${why?caption(why):''}`,right,`data-focus-stock="${esc(c)}"`);
  const marketDay=()=>close?.day||'未取得';
  const stockName=(c,fallback)=>stocks[c]?.name||STK.tw[c]?.name||fallback||c;
  const tagsFor=c=>rank().filter(f=>profiles[f]?.core.some(h=>h.code===c));
  function overlap(){
    const names=new Map();
    for(const f of rank()){
      const p=profiles[f];if(!p || p.day!==holdingDay())continue;
      for(const r of p.core.filter(h=>h.count>=6)){
        const item=names.get(r.code)||{code:r.code,name:r.name,n:0};item.n++;names.set(r.code,item);
      }
    }
    return [...names.values()].filter(r=>r.n>=2).sort((a,b)=>b.n-a.n||a.code.localeCompare(b.code));
  }
  function fundPanel(){
    const ids=rank(),code=ids.includes(selected)?selected:ids[0];
    const returns=ids.map(id=>lookup[id].returns[period]);
    const negative=returns.filter(v=>v<0).length;
    const common=overlap();
    const finding=negative===ids.length?'前五名皆為負報酬':negative===0?'前五名均未下跌':`前五名有 ${negative} 檔下跌`;
    const low=Math.min(0,...returns),span=Math.max(0,...returns)-low||1;
    const rows=ids.map((id,i)=>{
      const f=lookup[id],v=f.returns[period];
      const bar=`<span class="yieldRail" aria-hidden="true" style="--zero:${-100*low/span}%;--from:${100*(Math.min(v,0)-low)/span}%;--length:${100*Math.abs(v)/span}%"><i data-dir="${dir(v)}"></i></span>`;
      return `<button class="bestFund" data-rank="${i+1}" data-focus-fund="${esc(id)}" aria-pressed="${id===code}"><span>${i+1}</span><span><strong>${esc(f.name)}</strong>${caption(id)}</span><b>${sign(v,pct(v))}${bar}</b></button>`;
    }).join('');
    const count=nav.funds.filter(f=>f.returns[period]!=null).length;
    const header=`<div class="mLine"><h3>績效前五名</h3>${select('id="focusPeriod"','排名期間',periods,period)}</div>`;
    const text=ids.length?`<div class="yieldCaption"><strong>${finding}</strong>${caption(`首尾差 ${number(returns[0]-returns.at(-1),2)} 個百分點`)}</div>${rows}`:empty('公會缺這段期間的可比績效，不用市價替代。');
    return `<div class="deskGrid fundFocus marketPaper ${selected?'hasFund':''}"><section class="paperBlock rankPaper">${header}${caption(`${rankDay()} · ${monthly()?'月底':''}含息淨值報酬 · ${count} 檔可比`)}${text}
      ${common.length?`<div class="coreLine"><strong>共同核心 · 連六個月在前十大</strong>${common.slice(0,3).map(r=>link(r.code,r.name,'',`${r.n}／${ids.length} 檔`)).join('')}</div>`:''}
      <details><summary>基準日與範圍</summary>${caption(`來源：${monthly()?'投信投顧公會':'MoneyDJ 淨值報酬與證交所名錄'}。${nav.funds.length} 檔台股主動式股票 ETF，不設成交額門檻。未滿期不列入。${monthly()?'績效以公會月末為準，不是盤中或每日滾動績效。':''}${monthly()&&period==='1m'?'一個月以連續兩月底自成立以來的含息報酬換算。來源四捨五入，接近的名次可能互換。':''}重複持有同一股票也會集中風險。`)}</details></section>
      ${code?`<section id="mHoldings" class="paperBlock"><button class="rankBack" data-back-rank>‹　${periods[period]}績效前五</button><div class="mLine"><h3>${esc(lookup[code].name)}</h3>${caption(code)}</div>${profile(code)}</section>`:''}</div>`;
  }
  function profile(code){
    const p=profiles[code];if(!p)return empty('沒有可核對的持股揭露。');
    const tabs=sections('data-lens',{core:'長期核心',moves:'近期變化',hold:'持股'},lens);
    let content='';
    if(lens==='core'){
      const rows=p.core.map(h=>link(h.code,h.name,`連 ${h.count} 個月底前十`,weight(h)));
      content=caption(`${p.day||'—'} · 近 ${p.months} 期月報 · 右列為最新權重`)+
        (pages(rows)||empty('還沒有連三個月底進入前十的紀錄。'));
      if(p.core.length){
        const first=p.core[0];
        content+=`<p class="focusFinding">${esc(first.name)}連續 ${first.count} 期在前十大。${first.weight>=20?'單一公司占比超過兩成，留意集中風險。':'這是持續持有的線索，不代表每月加碼。'}</p>`;
      }
    }else if(lens==='moves'){
      const daily=p.daily;
      if(daily?.previous){
        const rows=daily.moves.map(h=>link(h.code,h.name,`原始股數差 ${shares(h.raw)}`,sign(h.adjusted,shares(h.adjusted))));
        content=`<h4>持股股數 · 按流通單位調整</h4>${caption(`${daily.previous} 至 ${daily.day}`)}${pages(rows)||empty('兩份揭露未見可辨識的股數調整。')}${caption('調整值為申贖比例估計，非實際成交；未排除所有公司行動。')}`;
      }else content=caption(daily?`實持只取得 ${daily.day} 一期，暫無日差。`:'缺完整的兩日持股，改看月報。');
      if(p.previous){
        const rows=p.moves.map(h=>link(h.code,h.name,`${number(h.prior,2)}% → ${weight(h)}`,sign(h.delta,pp(h.delta))));
        content+=`<h4>前十大權重 · ${p.previous.slice(5,7)} 月至 ${p.day.slice(5,7)} 月</h4>${pages(rows)||empty('沒有可比較的權重變動。')}`;
        for(const [label,items] of [['新進前十',p.entered],['跌出前十',p.absent]])if(items.length)content+=`<p class="moveText"><b>${label}</b>　${items.map(r=>esc(r.name)).join('、')}</p>`;
        content+=caption('權重也受股價影響。跌出前十不代表清倉。');
      }
    }else{
      const rows=p.daily?.holdings||p.latest;
      content=caption(`${p.daily?.day||p.day||'—'} · ${p.daily?'投信股票持股':'公會月報前十大'}`)+pages(rows.map(h=>link(h.code,h.name,h.shares==null?'':number(h.shares,0)+' 股',weight(h))),5);
    }
    return `${tabs}<div class="fundLens">${content}</div>`;
  }
  function review(c){
    const s=stocks[c];if(!s)return {kind:'wait',reason:'缺同日資料，不判定方向。'};
    const f=s.foreign,t=s.trust;
    const signal=[];
    if(s.yoy!=null&&s.yoy<0)signal.push(`${s.month} 營收年減 ${number(-s.yoy,1)}%`);
    if(s.ytd!=null&&s.ytd<0)signal.push('累計營收年減');
    if(f<0&&t<0)signal.push('外資、投信同賣');
    if(signal.length)return {kind:'risk',reason:signal.slice(0,2).join('，')};
    const nextMonth=s.month && new Date(s.month+'-01T00:00:00Z');
    if(nextMonth)nextMonth.setUTCMonth(nextMonth.getUTCMonth()+1);
    const recent=nextMonth&&nextMonth.toISOString().slice(0,7)===marketDay().slice(0,7);
    if(recent&&s.yoy>0&&s.ytd>0&&f>0&&t>0&&s.pct!=null&&s.pct>=0){
      return {kind:'study',reason:`${s.month} 單月及累計營收成長，外資與投信同買`};
    }
    if(f*t<0)return {kind:'wait',reason:f<0?'外資賣、投信買，兩者分歧':'外資買、投信賣，兩者分歧'};
    if(!recent||s.yoy==null||s.pct==null||t==null||f==null)return {kind:'wait',reason:'營收或收盤資料不齊，不列加碼觀察'};
    return {kind:'wait',reason:'營收、股價與法人買盤尚未同時確認'};
  }
  const labels={risk:'優先複核',study:'加碼前觀察',wait:'再觀察'};
  function watch(){
    const held=[...tracking.values()].filter(t=>t.held);
    if(!held.length)return block('我的持股',empty('在本機加入持股後，這裡會列出需優先複核的公司。'),action('data-go-watch','加入持股'));
    const picks=held.map(r=>({code:r.code,...review(r.code)}));
    const rows=Object.keys(labels).flatMap(k=>picks.filter(x=>x.kind===k).map(x=>link(x.code,stockName(x.code),x.reason,`<span class="flag-${k}">${labels[k]}</span>`)));
    return block('我的持股',pages(rows)+caption('依收盤與最近營收篩選。單日法人同買不是進場訊號。'),caption(marketDay()));
  }
  function ideas(){
    const list=Object.keys(BOOK).filter(c=>review(c).kind==='study'&&tagsFor(c).length).sort((a,b)=>tagsFor(b).length-tagsFor(a).length||(stocks[b].turnover||0)-(stocks[a].turnover||0));
    const c=list[0];
    if(!c)return empty('未見同時符合營收、雙法人及基金持股條件的公司。');
    return comparison(`${periods[period]}榜前五 · 月底前十連續至少三期的基金數（${rankDay()}）`,[[stockName(c),tagsFor(c).length]],v=>v+' 檔',5)+block('當日交叉觀察',link(c,stockName(c),`營收年增 ${number(stocks[c].yoy,1)}% · 外資、投信同買`,sign(stocks[c].pct,pct(stocks[c].pct))),caption('非回放精選績效'))+
      `<details class="whyFocus"><summary>篩選與失效條件</summary><p>限版圖公司，前月營收及累計營收均年增，當日股價未跌，外資與投信同買。依近三月榜長期持有檔數、成交額排序。單日訊號可能反轉，若營收轉弱或法人轉賣，先複核原來的理由。未考慮成本、估值或部位大小。</p></details>`;
  }
  function company(code){
    const s=stocks[code],r=review(code),titles=tagsFor(code).map(c=>lookup[c].name);
    const detail=s?`${pair('收盤價',number(s.price,2))}${pair('日漲跌',pct(s.pct),s.pct)}${pair('外資',shares(s.foreign),s.foreign)}${pair('投信',shares(s.trust),s.trust)}${pair((s.month||'未取得')+' 營收年增',pct(s.yoy),s.yoy)}${pair('累計營收年增',pct(s.ytd),s.ytd)}`:'';
    const risks=r.kind==='risk'?'下次核對營收與法人賣壓是否改善，再檢查原來的持有理由。':r.kind==='study'?'先查估值與持股集中度。若下期營收轉弱或法人轉賣，這個觀察條件就失效。':'等營收與買盤方向一致，再評估是否增加曝險。';
    const note=notices.filter(n=>n.code===code&&n.day<=marketDay()).map(n=>`<p>${esc(n.day)} · ${esc(n.title)}</p>`).join('');
    const found=Object.values(profiles).flatMap(p=>[...p.latest,...(p.daily?.holdings||[])]).find(h=>h.code===code);
    openDetail(`${stockName(code,found?.name||code)}　${code}`,`${caption(marketDay()+' 收盤')}<h3 class="flag-${r.kind}">${labels[r.kind]}</h3><p>${esc(r.reason)}</p>${detail}<h3>要注意什麼</h3><p>${risks}</p>${note}
      ${titles.length?`<h3>${periods[period]}榜 · 月底前十連續至少三期</h3><p>${esc(titles.join('、'))}</p>${caption('依公會持股月報，不是今天的買進紀錄。')}`:''}
      ${Object.hasOwn(BOOK,code)?action(`data-view="${code}"`,'開啟 '+MONTHS[S.mi]+' 歷史研究'):''}`);
  }
  function currentFlow(){
    const byIndustry=new Map();
    for(const [c,s] of Object.entries(stocks)){
      if(!s.sector||s.turnover==null)continue;
      const p=byIndustry.get(s.sector)||{amount:0,list:[]};p.amount+=s.turnover;p.list.push(c);byIndustry.set(s.sector,p);
    }
    const sorted=[...byIndustry].sort((a,b)=>b[1].amount-a[1].amount);
    const options=Object.fromEntries(sorted.map(([k])=>[k,k]));
    const filter=select('id="todaySector"','產業',{'':'全部產業',...options},industry);
    const picked=industry?byIndustry.get(industry)?.list||[]:Object.keys(stocks);
    const choices={opposite:'分歧',up:'同買',down:'同賣'};
    const groups={opposite:[],up:[],down:[]};
    for(const c of picked){
      const {foreign:f,trust:t}=stocks[c];
      if(f*t<0)groups.opposite.push(c);
      else if(f*t>0)groups[f>0?'up':'down'].push(c);
    }
    const rows=groups[flowSide].sort((a,b)=>stocks[b].turnover-stocks[a].turnover);
    const total=sorted.reduce((sum,[,s])=>sum+s.amount,0),top=sorted.slice(0,5);
    const concentration=total>0?number(100*top.reduce((sum,[,s])=>sum+s.amount,0)/total,1)+'%':'—';
    const leaders=top.map(([k,s])=>`<button class="industryBar" data-live-group="${esc(k)}" aria-pressed="${industry===k}"><span>${esc(k)}</span><b>${number(s.amount/1e8,1)} 億</b><i aria-hidden="true" style="--share:${sorted[0][1].amount>0?100*s.amount/sorted[0][1].amount:0}%"></i></button>`).join('');
    const sizes=Object.entries(groups).map(([side,items])=>[side,items.length]);
    const labels=Object.fromEntries(sizes.map(([id,n])=>[id,`${choices[id]} <small>${n}</small>`]));
    return `<div class="deskGrid moneyPaper marketPaper"><section><div class="mLine"><h3>產業成交前五</h3><strong class="concentration">${concentration}</strong></div>
      ${caption('占已分類上市櫃公司成交額 · 非淨流入')}${leaders||empty('缺少產業成交資料。')}</section>
      ${block('外資與投信',sections('data-live-side',labels,flowSide)+pages(rows.slice(0,15).map(c=>{const s=stocks[c];return link(c,s.name,`外資 ${shares(s.foreign)} · 投信 ${shares(s.trust)}`,sign(s.pct,pct(s.pct)));}))+caption(rows.length?'依成交額排序 · 最多 15 檔':'無符合或資料不足。'),filter)}</div>`;
  }
  let brief='tech',stream='market';
  const sameDay=VISUAL.day===marketDay();
  const headlines=sameDay?VISUAL.news.filter(n=>n.day?.startsWith(thisMonth)&&n.day<=marketDay()):[];
  function newsFeed(list){
    return list.map(n=>`<details class="wireStory"><summary><strong>${esc(n.title)}</strong></summary><p>${esc(n.day)}　${esc(n.summary)}</p></details>`).join('')||empty('此日未收錄已核實的大盤消息。');
  }
  function streams(market,stock){
    return `<div class="newsSheet marketPaper"><div class="newsSwitch">${sections('data-stream',{market:'大盤消息',stock:'個股公告'},stream)}</div>${stream==='market'?market:stock}</div>`;
  }
  function todayNews(){
    const relevant=notices.filter(n=>n.day?.startsWith(thisMonth)&&n.day<=marketDay()).sort((a,b)=>Number(tracking.has(b.code))-Number(tracking.has(a.code))||b.day.localeCompare(a.day));
    return streams(block('盤後摘要',newsFeed(headlines),caption(`中央社 · ${headlines.length} 則 · 非即時`)),
      block('上市櫃重大訊息',pages(relevant.map(n=>link(n.code,stockName(n.code),n.title,n.day.slice(5))))||empty('本次未取得近期公告，不代表沒有事件。'),caption(`交易所 · ${relevant.length} 則`)));
  }
  function dailySeries(id){
    const rows=close.chips.find(c=>c.id===id)?.history||[];
    return rows.at(-1)?.[0]===marketDay()?rows:[];
  }
  function volumeBase(){
    const rows=dailySeries('volume').slice(-20);
    return rows.length===20&&rows.every(([,v])=>Number.isFinite(v))?mean(rows.map(([,v])=>v)):null;
  }
  function conditionPlot(days,cashScale,base,format){
    const cash=!!cashScale,nums=days.map(([,v])=>v).filter(Number.isFinite);
    if(!nums.length)return '<span>—</span>';
    if(cash)nums.push(0,...cashScale);
    if(base>0)nums.push(base);
    const hi=Math.max(...nums),lo=Math.min(...nums);
    const x=i=>9+16*(5-days.length+i),y=v=>hi===lo?20:5+30*(hi-v)/(hi-lo);
    const guide=cash?0:base;
    const rule=guide==null?'':`<path class="level" d="M0 ${y(guide)}H82" ${cash?'':'stroke-dasharray="3 2"'}/>`;
    const marks=days.map(([date,v],i)=>{
      if(!Number.isFinite(v))return '';
      const prev=days[i-1]?.[1];
      const bar=`<rect data-dir="${dir(v)}" x="${x(i)-5}" y="${Math.min(y(0),y(v))}" width="10" height="${Math.abs(y(0)-y(v))}" rx="1"/>`;
      const line=Number.isFinite(prev)?`<path d="M${x(i-1)} ${y(prev)}L${x(i)} ${y(v)}"/>`:'';
      const dot=`<circle cx="${x(i)}" cy="${y(v)}" r="${i===days.length-1?3:1.6}"/>`;
      return `<g><title>${esc(date)} · ${format(v)}</title>${cash?bar:line+dot}<rect x="${x(i)-8}" width="16" height="40" fill="transparent"/></g>`;
    }).join('');
    return `<svg viewBox="0 0 82 40" aria-hidden="true">${rule}${marks}</svg>`;
  }
  function conditions(){
    const metrics={volume:'成交金額',foreign:'外資現貨',trust:'投信現貨',futures:'外資期貨淨額',margin:'融資餘額',short:'融券餘額'};
    const cashScale=['foreign','trust'].flatMap(id=>dailySeries(id).slice(-5).map(r=>r[1])).filter(Number.isFinite);
    const rows=Object.entries(metrics).map(([id,label])=>{
      const chip=close.chips.find(c=>c.id===id),days=dailySeries(id).slice(-5);
      const value=days.at(-1)?.[1],prev=days.at(-2)?.[1];
      const cash=id==='foreign'||id==='trust',net=cash||id==='futures';
      const format=v=>Number.isFinite(v)?number(v,['張','口'].includes(chip.unit)?0:2):'—';
      const signedValue=v=>(v>0?'+':'')+format(v);
      const base=id==='volume'?volumeBase():null;
      let cue='缺少對照',detail='—';
      if(Number.isFinite(value)){
        if(id==='volume'&&base>0){cue=number(value/base,2)+' 倍';detail='均 '+format(base);}
        else if(cash){
          const side=value>0?'買':value<0?'賣':'';
          const turn=value*prev<0?'轉'+side:side?side+'超':'持平';
          label=(id==='foreign'?'外資':'投信')+turn;
          cue='五日合計';
          if(days.length===5&&days.every(([,v])=>Number.isFinite(v)))detail=signedValue(days.reduce((sum,[,v])=>sum+v,0));
        }else if(id!=='volume'&&Number.isFinite(prev)){
          cue='較前日';detail=signedValue(value-prev);
          if(id==='futures'&&value*prev>0&&value!==prev){
            cue=(value<0?'淨空':'淨多')+(Math.abs(value)<Math.abs(prev)?'減少':'增加');
            detail=format(Math.abs(value-prev))+' 口';
          }
        }
      }
      return `<button data-chip-id="${id}" ${Number.isFinite(value)?'':'disabled'}><span>${caption(label+' · '+chip.unit)}<strong data-dir="${net?dir(value):''}">${net?signedValue(value):format(value)}</strong></span>
        ${conditionPlot(days,cash?cashScale:null,base,format)}<span>${caption(cue)}<b>${detail}</b></span></button>`;
    });
    return `<section class="paperBlock conditionBoard"><h3>盤勢解讀與觀察條件</h3><div class="conditionLabels"><span>收盤數據</span><span>近 5 日</span><span>比較基準</span></div>${rows.join('')}${caption('證交所、櫃買中心、期交所 · 成交額比 20 日均額')}</section>`;
  }
  function technicalRead(index,ratio){
    const s=index?.values.map(a=>a[1]);
    if(s?.length!==20||!s.every(n=>Number.isFinite(n)&&n>0))return null;
    const price=s.at(-1),ma5=mean(s.slice(-5)),prior=mean(s.slice(-6,-1)),ma20=mean(s);
    const slope=ma5>prior?'上揚':ma5<prior?'下彎':'走平';
    const ceiling=Math.max(...s.slice(-6,-1)),floor=Math.min(...s.slice(-6,-1));
    const zone=price>ma5&&price>ma20?'上':price<ma5&&price<ma20?'下':'間';
    const trend=zone==='上'&&ma5>ma20&&ma5>prior?'多頭排列':zone==='下'&&ma5<ma20&&ma5<prior?'空頭排列':'均線交錯';
    const move=price>s.at(-2)?'漲':price<s.at(-2)?'跌':'平';
    const volume=ratio==null?'成交額待補':`成交額為均額 ${number(ratio,2)} 倍`;
    let call='方向未明，先看區間突破';
    if(zone==='下')call=price<floor?'跌破前五日最低收盤，短線轉弱':move==='漲'?'反彈仍在雙線下，止跌待確認':'雙線下整理，短線偏弱';
    if(zone==='上')call=price>ceiling?(ratio>=1?'量價同步突破，留意回測':'突破前五日收盤高點，量能待確認'):move==='跌'?'拉回仍守雙線，觀察支撐':'站上雙線，等前高確認';
    const context=zone==='間'?'收盤在兩條均線之間或線上':trend==='均線交錯'?`收盤在雙線${zone}`:trend;
    const test=price<floor?`收復 ${number(floor,2)}`:`守住 ${number(floor,2)}`;
    const html=`<section class="marketVerdict"><strong>${call}</strong><p>${context}，${volume}。</p><div class="swingPair"><span>5 日線${slope}<b>${number(ma5,2)}</b></span><span>前 5 日最低收盤<b>${number(floor,2)}</b></span></div></section>`;
    return {ma5,ma20,ceiling,floor,low:Math.min(...s),high:Math.max(...s),test,html};
  }
  function reading(){
    const {chips}=close,flow=id=>dailySeries(id).at(-1)?.[1];
    const f=flow('foreign'),t=flow('trust');
    const data=EXCHANGE?.day===marketDay()?EXCHANGE:null;
    const [up,flat,down]=data?.breadth||[];
    const head=![f,t].every(Number.isFinite)?'法人當日資料未齊':f*t<0?`外資${f>0?'買':'賣'}、投信${t>0?'買':'賣'}，法人分歧`:f*t>0?`外資、投信同${f>0?'買':'賣'}`:'法人現貨未同向';
    const breadth=data?`<section class="breadthNow"><div class="folioHead"><strong>上市股票</strong>${caption(`漲停 ${data.limits[0]} · 跌停 ${data.limits[1]}`)}</div>${distribution(up,flat,down)}</section>`:'';
    const held=[...tracking.values()].filter(r=>r.held).map(({code})=>({code,...review(code)}));
    const order={risk:0,study:1,wait:2};
    const priority=pages(held.sort((a,b)=>order[a.kind]-order[b.kind]).map(key=>`<button class="attention" data-focus-stock="${esc(key.code)}">持股焦點 · <b>${esc(stockName(key.code))}　${labels[key.kind]} ›</b></button>`),1);
    const choices=sections('data-brief',{tech:'技術面',industry:'類股',flow:'籌碼面',world:'海外 ETF',track:'追蹤'},brief);
    const chart=id=>{
      const chip=chips.find(c=>c.id===id);
      return expandablePlot(chip,FOCUS.history?.[id]||chip.history,['foreign','trust','futures'].includes(id));
    };
    const amount=flow('volume'),avgAmount=volumeBase();
    const ratio=avgAmount>0&&Number.isFinite(amount)?amount/avgAmount:null;
    const volumeCue=ratio==null?'量能待確認':`成交額${ratio<1?'低於':ratio>1?'高於':'等於'} 20 日均額`;
    const index=sameDay&&VISUAL.indices.find(v=>v.label==='加權指數'&&v.day===marketDay()&&v.values.at(-1)?.[1]===close.index);
    const technical=technicalRead(index,ratio);
    let title={tech:volumeCue,flow:head,track:'追蹤條件',world:'台灣掛牌海外 ETF',industry:'類股強弱'}[brief],view='';
    if(brief==='tech'){
      if(technical){
        const avg=technical.ma20,gap=100*(close.index/avg-1),band=indexBand(index.values);
        if(Number.isFinite(close.pct))title=close.pct>0&&down>up?'指數收紅，下跌家數多於上漲':close.pct<0&&up>down?'指數回落，上漲家數較多':`${close.pct>0?'收漲':close.pct<0?'收跌':'平盤'}，${volumeCue}`;
        view=expandablePlot({...index,id:'index',history:index.values},index.values,false)+`<div class="refLine"><span>20 日均線 ${number(avg,2)}</span><b data-dir="${dir(gap)}">距均線 ${pct(gap)}</b></div>${band?`<div class="denseKey">成交額密集區 ${number(band.low,2)}–${number(band.high,2)}</div>`:''}${technical.html}`;
      }else view=caption('指數日線未齊，改看成交金額。')+chart('volume');
    }else if(brief==='flow'){
      const totals=['foreign','trust'].map((id,k)=>{
        const days=dailySeries(id).slice(-20).map(r=>r[1]);
        const valid=days.length===20&&days.every(Number.isFinite);
        return [k?'投信':'外資',valid?days.reduce((a,b)=>a+b,0):null,valid?days.filter(n=>n>0).length:null];
      });
      view=comparison('20 日累計買賣超 · 億元',totals,v=>(v>0?'+':'')+number(v,2))+totals.map(([label,,n])=>pair(label+'買超天數',n==null?'—':n+' ／ 20 日')).join('');
    }else if(brief==='track'){
      title=technical?`短線先看能否${technical.test}`:'追蹤條件';
      if(technical){
        const {ma5,ma20,ceiling,floor,low,high}=technical;
        const levels=[['五日線',ma5],['月線',ma20],['前五日最高收盤',ceiling],['前五日最低收盤',floor]];
        view=comparison('收盤相對參考價 · 點',levels.map(([name,n])=>[name,close.index-n]),v=>(v>0?'+':'')+number(v,2));
        const reclaim=Math.max(ma5,ma20);
        view+=pair(close.index<reclaim?'重新站上雙線':'雙線上緣',number(reclaim,2)+' 點');
        view+=pair('近 20 日最低／最高收盤',`${number(low,2)} ／ ${number(high,2)}`);
        if(avgAmount>0)view+=caption(`若收過 ${number(ceiling,2)}，再看成交額是否超過近 20 日均額 ${number(avgAmount,0)} 億。`);
      }else view=empty('缺完整日線，暫不列價位。');
    }else if(!data){view=empty('沒有同日的交易所資料。');}
    else if(brief==='world'){
      const funds=Object.entries(data.overseas);
      view=comparison('台幣市價日漲跌 · 非海外指數收盤',funds.map(([code,[name,p]])=>[name,p]),pct)+`<details><summary>對照代號</summary>${funds.map(([code,[name]])=>pair(esc(name),esc(code))).join('')}${caption('受匯率、折溢價及交易時差影響。')}</details>`;
    }else{
      const sorted=Object.entries(data.sectors).sort((a,b)=>b[1]-a[1]);
      const edges=sorted.length>6?[...sorted.slice(0,3),...sorted.slice(-3)]:sorted;
      if(sorted.length)title=`${sorted[0][0]}領先，${sorted.at(-1)[0]}落後`;
      view=comparison('上市類股指數 · 當日兩端',edges,pct)+`<details><summary>其餘類股與規模指數</summary>${comparison('規模與非電子',Object.entries(data.sizes),pct)}${sorted.length>6?comparison('其餘類股',sorted.slice(3,-3),pct):''}</details>`;
    }
    return `<p class="headline">${esc(title)}</p>${breadth}<div class="briefSwitch">${choices}</div><div class="marketLens">${view}</div>${priority}`;
  }
  function click(d){
    if(d.stream){stream=d.stream;redraw();return true;}
    if(d.brief){brief=d.brief;redraw();return true;}
    if(d.focusStock){company(d.focusStock);return true;}
    if('goWatch' in d){if($('#pulse').open)$('#pulse').close();changeRoute('watch');return true;}
    if('backRank' in d){selected='';redraw(true);return true;}
    if(d.focusFund){selected=d.focusFund;lens='core';redraw(!WIDE.matches);return true;}
    if(d.lens){lens=d.lens;redraw();return true;}
    if(d.liveGroup){industry=d.liveGroup;redraw();$('#todaySector')?.scrollIntoView({block:'center'});return true;}
    if(d.liveSide){flowSide=d.liveSide;redraw();return true;}
    return false;
  }
  function change(id,val){
    if(id==='todaySector')industry=val;
    else if(id==='focusPeriod'){period=val;selected='';lens='core';}
    else return false;
    redraw();return true;
  }
  function watchLine(code){
    const r=review(code),s=stocks[code];
    const quote=s?.price!=null?`<span class="watchQuote">${fmtPrice(s.price)}　${sign(s.pct,pct(s.pct))}</span>`:'—';
    return `<button class="deskRow focusWatch" data-focus-stock="${esc(code)}"><span>${quote}${caption(r.reason)}</span><b class="flag-${r.kind}">${labels[r.kind]} ›</b></button>`;
  }
  return {fundPanel,watch,watchLine,ideas,company,currentFlow,todayNews,streams,reading,conditions,click,change,marketDay,rankDay};
}

const marketDesk=(()=>{
  const days=[...new Set([...Object.keys(DAILY.close),...Object.keys(DAILY.flow),...Object.keys(DAILY.funds)])].sort();
  const pulse=$('#pulse'), body=$('#pulseBody');
  const tabs={close:'盤勢',flow:'資金',funds:'主動 ETF',news:'消息'};
  const periods={'1m':'近一月','3m':'近三月','6m':'近六月','1y':'近一年',ytd:'今年以來'};
  const stateNames={leading:'領先',improving:'回溫',weakening:'減速',lagging:'落後'};
  const stack=[];
  let daily=true,day=days.at(-1),tab='close';
  let sector='',side='split',period='3m',fund='',group='all',fundView='list',showAllRows=false;
  const flow=()=>DAILY.flow[day];
  const funds=()=>DAILY.funds[day];
  let latest=true;
  const close=()=>latest?FOCUS.close:DAILY.close[day];
  const records=()=>flow()?.stocks||[];
  const lookup=c=>records().find(s=>s.code===c);
  const caption=s=>`<small>${esc(s)}</small>`;
  const empty=s=>`<p class="mEmpty">${esc(s)}</p>`;
  const block=(title,html,extra='')=>`<section class="paperBlock mBlock"><div class="mLine"><h3>${esc(title)}</h3>${extra}</div>${html}</section>`;
  const row=(left,right,attrs)=>`<button type="button" class="deskRow" ${attrs}><span>${left}</span><b>${right}</b></button>`;
  const action=(attr,label)=>`<button type="button" class="routeLink" ${attr}>${esc(label)} ›</button>`;
  function select(attr,label,choices,value){
    return `<select aria-label="${esc(label)}" ${attr}>${Object.entries(choices).map(([key,name])=>`<option value="${esc(key)}" ${key===value?'selected':''}>${esc(name)}</option>`).join('')}</select>`;
  }
  function sections(attr,items,selected){
    return `<div class="mTabs">${Object.entries(items).map(([k,name])=>`<button type="button" ${attr}="${k}" aria-pressed="${selected===k}">${name}</button>`).join('')}</div>`;
  }
  function openDetail(title,html){
    if(pulse.open)stack.push({title:$('#pulseTitle').textContent,html:body.innerHTML,scroll:pulse.scrollTop,offsets:[...body.querySelectorAll('.dayRail')].map(el=>el.scrollLeft)});
    $('#pulseTitle').textContent=title;
    body.innerHTML=(stack.length?action('data-pulse-back','返回上一層'):'')+html;
    if(!pulse.open)pulse.showModal();
    pulse.scrollTop=0;
  }
  pulse.addEventListener('close',()=>{stack.length=0;body.replaceChildren();});
  function previous(){
    const last=stack.pop();if(!last)return;
    $('#pulseTitle').textContent=last.title;body.innerHTML=last.html;pulse.scrollTop=last.scroll;
    body.querySelectorAll('.dayRail').forEach((el,i)=>el.scrollLeft=last.offsets[i]);
  }
  function measurement(chip,v){
    if(v==null)return '—';
    if(chip.id==='short' && chip.unit==='張')return `${number(v/10000,2)} 萬張`;
    const places=chip.id==='futures'?0:2;
    return `${['foreign','trust','futures'].includes(chip.id)&&v>0?'+':''}${number(v,places)} ${esc(chip.unit)}`;
  }
  function chart(chip){
    const history=latest?FOCUS.history?.[chip.id]||chip.history:chip.history;
    const scale=rows=>rows.map(([d,v])=>[d,v==null?null:v/10000]);
    const short=chip.id==='short'&&chip.unit==='張';
    const display=short?{...chip,unit:'萬張',history:scale(chip.history)}:chip;
    return expandablePlot(display,short?scale(history):history,['foreign','trust','futures'].includes(chip.id));
  }
  const pages=swipePages;
  function leadersFor(chip,direction){
    const {id,leaders}=chip,dual=['foreign','trust','margin','short'].includes(id);
    const labels=['margin','short'].includes(id)?{increase:'增加',decrease:'減少'}:{increase:'買超',decrease:'賣超'};
    const list=leaders.filter(s=>!dual||s.side===direction);
    const rows=list.map((s,i)=>`<button class="deskRow" data-company="${esc(s.code)}"><span>${i+1}. ${esc(s.name)} ${caption(s.code)}</span><b data-dir="${id==='volume'?'':dir(s.value)}">${s.value>0&&id!=='volume'?'+':''}${number(s.value,2)} ${esc(s.unit)}</b></button>`);
    const title=id==='futures'?'外資現貨賣超對照 · 非個股期貨':id==='volume'?'當日成交排行':'當日排行';
    return `<div class="mLine"><strong>${title}</strong>${dual?sections('data-direction',labels,direction):''}</div>${rows.length?pages(rows,5):empty('當日未收錄此方向的名單。')}`;
  }
  function chipDetail(id){
    const chip=close().chips.find(c=>c.id===id);
    const rows=chip.history.slice(-20),last=rows.at(-1),net=['foreign','trust','futures'].includes(id);
    const numbers=rows.map(r=>r[1]).filter(Number.isFinite);
    if(!numbers.length)return openDetail(chip.label,empty('尚無完整資料。'));
    const high=Math.max(...numbers,net?0:-Infinity),low=Math.min(...numbers,net?0:Infinity);
    const lo=net?low:low-(high-low)*.12;
    const pos=n=>100*(n-lo)/(high-lo||1),zero=net?pos(0):0;
    const bars=rows.map(([day,value],i)=>{
      if(!Number.isFinite(value))return '<button disabled></button>';
      return `<button data-report-day="${i}" aria-label="${day} ${measurement(chip,value)}" aria-pressed="${i===rows.length-1}"><i data-dir="${net?dir(value):''}" style="bottom:${Math.min(zero,pos(value))}%;height:${Math.max(2,Math.abs(zero-pos(value)))}%"></i></button>`;
    }).join('');
    const ticks=[0,Math.floor(rows.length/2),rows.length-1].map(i=>`<small>${rows[i][0].slice(5).replace('-','/')}</small>`).join('');
    const direction=last[1]<0?'decrease':'increase';
    openDetail(chip.label,`<div class="chipBrief" data-report="${id}"><div class="mLine"><strong class="mNumber" data-dir="${net?dir(last[1]):''}">${measurement(chip,last[1])}</strong><small class="reportDate">${last[0]}</small></div>
      <div class="reportBars">${bars}</div><div class="reportTicks">${ticks}</div>
      <section data-leaders="${id}">${leadersFor(chip,direction)}</section>
      <details><summary>解讀與注意事項</summary><p>${esc(chip.read)}</p><p>${esc(chip.watch)}</p>${caption(chip.leaders_info.scope)}</details></div>`);
  }
  function reportDay(button){
    const panel=button.closest('[data-report]'),id=panel.dataset.report;
    const chip=close().chips.find(c=>c.id===id),rows=chip.history.slice(-20);
    const [d,v]=rows[+button.dataset.reportDay];
    for(const b of button.parentNode.children)b.setAttribute('aria-pressed',String(button===b));
    $('.reportDate',panel).textContent=d;
    const n=$('.mNumber',panel);n.textContent=measurement(chip,v);n.dataset.dir=['foreign','trust','futures'].includes(id)?dir(v):'';
    const target=$('[data-leaders]',panel);
    target.innerHTML=d===rows.at(-1)[0]?leadersFor(chip,v<0?'decrease':'increase'):empty(`${d} 未收錄個股排行。`);
    $('details',panel).hidden=d!==rows.at(-1)[0];
  }
  function chooseDate(){
    const dates=days.slice().reverse().map(d=>row(esc(d),'資金與明細',`data-snapshot="${esc(d)}"`)).join('');
    openDetail('市場日期',row('目前收盤',esc(focus.marketDay()),'data-market-mode="latest"')+
      row('月回放',esc(MONTHS[S.mi]),'data-market-mode="monthly"')+`<h3>歷史資料</h3>${dates}`);
  }
  function pickDate(mode,date){
    if(pulse.open)pulse.close();
    latest=mode==='latest';daily=mode!=='monthly';
    if(date)day=date;
    tab=date?'flow':'close';sector='';group='all';side='split';fund='';fundView='list';showAllRows=false;
    redraw(true);
  }
  function overview(){
    const d=close();if(!d)return empty('此日沒有同步收盤資料。可查閱已收錄的基金持股。');
    const chips=latest?'':d.chips.map(c=>`<button type="button" data-chip-id="${esc(c.id)}"><small>${esc(c.label)}</small><strong data-dir="${['foreign','trust','futures'].includes(c.id)?dir(c.value):''}">${measurement(c,c.value)}</strong></button>`).join('');
    const amount=`<div class="mLine"><strong class="mNumber">${number(d.index,2)}</strong><b class="mDelta" data-dir="${dir(d.pct)}">${d.pct==null?'—':(d.pct>0?'+':'')+number(d.pct,2)+'%'}</b></div>`;
    const six=latest?focus.conditions():block('籌碼與資金',`<div class="mChips">${chips}</div>`);
    if(!latest)return `<div class="deskGrid marketPaper archiveClose">${block('加權收盤',amount+caption('事後整理 · '+day))}${six}</div>`;
    return `<div class="deskGrid overviewNow marketPaper"><section class="mSummary"><h3>加權指數</h3>${amount}${focus.reading()}</section>${six}</div>`;
  }
  function streak(s,key){
    const n=s?.[key];
    if(n==null)return '—';
    return n===0?'持平':`<b data-dir="${dir(n)}">${n>0?'買':'賣'} ${Math.abs(n)}${s[key+'Floor']?'+':''} 天</b>`;
  }
  const sides={split:'法人分歧',bothBuy:'同步買超',bothSell:'同步賣超',foreignBuy:'外資連買',foreignSell:'外資連賣',trustBuy:'投信連買',trustSell:'投信連賣',strength:'當日漲幅',all:'全部公司'};
  function score(s){
    const f=s.foreign,t=s.trust;
    switch(side){
      case 'split':return f*t<0?Math.min(Math.abs(f),Math.abs(t)):null;
      case 'bothBuy':return f>0&&t>0?Math.min(f,t):null;
      case 'bothSell':return f<0&&t<0?Math.min(-f,-t):null;
      case 'strength':return s.pct>0?s.pct:null;
      case 'all':return 1;
      default:{const v=side.startsWith('foreign')?f:t;return v*(side.endsWith('Buy')?1:-1)>0?Math.abs(v):null;}
    }
  }
  function stockRows(list){
    return `<div class="mRank mRankHead"><span>公司</span><span>外資</span><span>投信</span></div>`+list.map(s=>`<button class="mRank" data-company="${esc(s.code)}"><span>${esc(s.name)}${caption(s.code+' · '+signed(s.pct))}</span><span>${streak(s,'foreign')}</span><span>${streak(s,'trust')}</span></button>`).join('');
  }
  function flowView(){
    const data=flow();if(!data)return empty('此日無法人與產業封存。');
    const sorted=data.sectors.slice().sort((a,b)=>b.amount-a.amount),peak=sorted[0]?.amount||1;
    const chosen=sorted.find(s=>s.name===sector);
    const bar=s=>`<button class="mSector" aria-pressed="${s===chosen}" data-sector="${esc(s.name)}"><span>${esc(s.name)} ${caption(stateNames[s.state]||'—')}</span><b>${number(s.amount,1)}</b><i style="width:${100*s.amount/peak}%"></i></button>`;
    const selected=group==='all'?sorted:sorted.filter(s=>group==='recovery'?s.recovery?.startsWith('封存回溫名單內'):s.state===group);
    const sectors=block('產業資金流向',`<p>${esc(data.summary)}</p><div class="mLine mSectorChoice">${select('id="mGroup"','產業狀態',{all:'全部產業',...stateNames,recovery:'回溫訊號'},group)}${caption('當日成交額 · 億元')}</div>
      ${selected.slice(0,5).map(bar).join('')||empty('本日無符合產業。')}
      ${selected.length>5?`<details><summary>其餘 ${selected.length-5} 個產業</summary>${selected.slice(5).map(bar).join('')}</details>`:''}
      ${caption('產業成交熱度不是法人淨流入。')}`);
    const listing=records().filter(s=>(!sector||s.sector===sector)&&score(s)!=null).sort((a,b)=>score(b)-score(a)||a.code.localeCompare(b.code));
    const subset=listing.slice(0,showAllRows||10);
    const sectorChoices={'':'全部產業',...Object.fromEntries(sorted.map(s=>[s.name,s.name]))};
    const trader=block('法人連續買賣超',`<div class="mChoices">${select('id="mSector"','公司產業',sectorChoices,sector)}${select('id="mSide"','買賣條件',sides,side)}</div>
      ${chosen?`<div class="mInsight"><strong>${esc(chosen.name)} · ${stateNames[chosen.state]}</strong><p>${esc(chosen.change||'無可比較的前一日')}</p>${caption(chosen.read)}<br>${caption(chosen.recovery)}</div>
        <h3>三日強勢股 ${caption('事後重算')}</h3>
        ${(chosen.rebuiltStrong||[]).map(r=>row(`${esc(r.name)}　${caption(r.code)}`,signed(r.pct),`data-company="${esc(r.code)}"`)).join('')||empty('沒有足夠資料或符合條件的公司。')}
        <details><summary>三日漲幅怎麼算</summary>${caption(data.rebuiltNote||'沒有重算資料。')}</details>`:''}
      ${listing.length?stockRows(subset):empty('此範圍沒有符合條件的公司。')}
      ${listing.length>subset.length?action('data-all-rows',`再看 ${Math.min(30,listing.length-subset.length)} 檔（已列 ${subset.length}／${listing.length}）`):''}
      <details><summary>排名與資料範圍</summary>${caption(`當日上市櫃普通股 ${records().length} 檔。分歧或同步按兩者重疊天數排序；個別法人按連續天數排序，＋代表至少這麼多天。當日漲幅非持續強勢訊號。`)}<p>${caption(data.strongNote||'')}</p>${caption('名單封存：'+data.published.slice(0,10))}</details>`,caption(listing.length+' 檔'));
    return `<div class="deskGrid"><div>${sectors}</div><div id="mTraders">${trader}</div></div>`;
  }
  function eventSectors(n){
    return (flow()?.sectors||[]).filter(s=>n.sectors.some(name=>name===s.name||name+'業'===s.name));
  }
  function eventDetail(n){
    const linked=records().filter(s=>n.codes.includes(s.code));
    const sectors=eventSectors(n).map(s=>action(`data-related-sector="${esc(s.name)}"`,s.name+'公司')).join('');
    return `<div class="mEvent">${caption('事件 '+(n.event_day||'未標明')+' · 報導 '+n.day)}<h3>已知消息</h3>${n.facts.map(f=>`<p>${esc(f)}</p>`).join('')}<h3>可能影響</h3><p>${esc(n.impact)}</p><h3>接著觀察</h3><p>${esc(n.watch.replaceAll('。；','。'))}</p><div class="mChoices">${sectors}</div>${linked.length?stockRows(linked):caption('原報導未指名公司，產業名單僅供對照。')}<details><summary>消息來源</summary>${caption(n.source)}</details></div>`;
  }
  function newsView(){
    const list=close()?.news||[];
    const feed=items=>items.length?`<div class="deskGrid">${items.map(n=>block(n.title,eventDetail(n))).join('')}</div>`:empty('當日未收錄此類消息，不代表沒有事件。');
    return focus.streams(feed(list.filter(n=>!n.codes.length)),feed(list.filter(n=>n.codes.length)));
  }
  function company(code){
    const s=lookup(code),sectorInfo=flow()?.sectors.find(a=>a.name===s?.sector);
    const heldBy=holders(code),name=s?.name||heldBy[0]?.h.name||STK.tw[code]?.name||code;
    const research=Object.hasOwn(BOOK,code);
    const related=(close()?.news||[]).filter(n=>n.codes.includes(code)||eventSectors(n).some(a=>a.name===s?.sector));
    const same=s?.foreign*s?.trust;
    const conclusion=same<0?'外資與投信方向相反':same>0?(s.foreign>0?'外資與投信都在買超':'外資與投信都在賣超'):'沒有明確的法人同向訊號';
    const details=research?`${pair('月營收年增',signed(yoy(code,S.mi)),yoy(code,S.mi))}${pair('三個月漲跌',signed(mom3(code,S.mi)),mom3(code,S.mi))}${pair('本益比',peText(peAt(code,S.mi)))}${action(`data-view="${code}"`,'開啟 '+MONTHS[S.mi]+' 個股研究')}`:empty('此公司不在原版圖的 120 檔名單，尚無個股研究頁。');
    openDetail(`${name}　${code}`,`${caption(day+' 收盤回顧 · '+(s?.sector||'產業未收錄'))}<h3>${conclusion}</h3>${pair('外資',streak(s,'foreign'))}${pair('投信',streak(s,'trust'))}${pair('當日漲跌',signed(s?.pct),s?.pct)}
      ${sectorInfo?`<p>${esc(sectorInfo.name)} · ${stateNames[sectorInfo.state]}，成交 ${number(sectorInfo.amount,1)} 億。</p>`:''}
      <h3>主動式 ETF 持股</h3>${holdingEvidence(heldBy)}
      <h3>相關消息</h3>${related.map(n=>row(esc(n.title),'›',`data-event="${close().news.indexOf(n)}"`)).join('')||empty('此日沒有可對應的封存事件。')}
      <h3>研究與反證 · ${MONTHS[S.mi]} 月回放</h3>${details}`);
  }
  function reviewEntry(kind){
    if(kind==='ideas')return `<button class="deskRow" data-m-review="ideas"><span>${latest?'哪些成長股獲雙法人買超？':'哪些股票有多檔 ETF 持有？'}<small>${latest?'另看 '+focus.marketDay()+' 收盤與 ETF 布局':'另看封存 '+day+' 共同持股與法人'}</small></span><b>›</b></button>`;
    return `<button class="key mReview" data-m-review="watch">用收盤資料複核清單　›</button>`;
  }
  function crossReview(kind){
    const ideas=kind==='ideas';
    const joint=jointRows(),byCode=new Map(joint.map(r=>[r.code,r]));
    const list=ideas?joint.filter(r=>r.count>=2&&Object.hasOwn(BOOK,r.code)):
      [...tracking.values()].filter(r=>Object.hasOwn(BOOK,r.code)).map(r=>byCode.get(r.code)||{code:r.code,name:nameOf(r.code),count:null,compared:0});
    const items=pages(list.map(r=>{
      const s=lookup(r.code),sectorInfo=flow()?.sectors.find(a=>a.name===s?.sector);
      const growth=yoy(r.code,S.mi),trend=mom3(r.code,S.mi);
      const notes=[];
      if(s?.foreign<0&&s?.trust<0)notes.push('雙法人賣超');
      if(s?.foreign*s?.trust<0)notes.push('法人分歧');
      if(s?.foreign>0&&s?.trust>0)notes.push('雙法人買超');
      if(r.down>0)notes.push(`${r.down} 檔調整後股數減少`);
      if(r.up>0)notes.push(`${r.up} 檔調整後股數增加`);
      if(sectorInfo)notes.push(`產業${stateNames[sectorInfo.state]}`);
      if(growth!=null&&growth<0)notes.push('營收年減');
      if(trend!=null&&trend<0)notes.push('近三月下跌');
      return row(`<strong>${esc(r.name)}　${esc(r.code)}</strong>${caption(notes.join(' · ')||'尚無可核對的交叉條件')}`,r.count==null?'未見部位':`${r.count} 檔持有`,`data-company="${esc(r.code)}"`);
    }),5);
    openDetail(ideas?'共同持股與法人':'持股與觀察複核',`${caption(day+' 事後整理 · '+scopeText())}<p>${ideas?'列出至少兩檔共同持有、且版圖有研究資料的公司。共同持有不是同步買進。':'未見部位不等於基金已賣出。'}營收及股價取 ${MONTHS[S.mi]} 月回放。</p>${items||empty(ideas?'目前沒有符合且可核對的交集。':'尚未加入持股或觀察公司。')}`);
  }
  function drill(d){
    if(d.mReview){
      if(latest)openDetail(focus.marketDay(),d.mReview==='watch'?focus.watch():focus.ideas());
      else crossReview(d.mReview);
      return;
    }
    if(d.company){if(latest)focus.company(d.company);else company(d.company);}
    else if(d.view && pulse.open && Object.hasOwn(BOOK,d.view))showBook(d.view,sectorOf(d.view));
    else if(d.event!=null){const n=close().news[Number(d.event)];openDetail(n.title,eventDetail(n));}
    else if('sector' in d || d.relatedSector){
      if(pulse.open)pulse.close();
      const name=d.sector??d.relatedSector;
      sector=sector===name && d.sector?'':name;
      side='all';tab='flow';showAllRows=false;daily=true;
      if(route!=='market')changeRoute('market');else redraw();
      $('#mTraders')?.scrollIntoView({block:'start'});
    }else if('allRows' in d){showAllRows=(showAllRows||10)+30;redraw();}
    else handleFund(d);
  }
  content.addEventListener('change',e=>{
    const id=e.target.id,val=e.target.value;
    if(focus.change(id,val))return;
    if(id==='mGroup')group=val;
    else if(id==='mSector')sector=val;
    else if(id==='mSide')side=val;
    else if(id==='mPeriod'){period=val;fund='';}
    else return;
    showAllRows=false;redraw();$('#'+id)?.focus({preventScroll:true});
  });
  const actual=f=>f.complete && f.sharesBasis==='fund_shares';
  const fundType=f=>!f.day?'未收錄':!f.complete?'月底前十大':actual(f)?'股票持股':'申贖清單';
  const statuses={new:'新進',exited:'退出',increased:'增加',decreased:'減少',flow_only:'隨申贖變動',unchanged:'持平',increased_after_flow:'扣除申贖後增加',decreased_after_flow:'扣除申贖後減少',not_comparable:'不可比'};
  function comparable(){
    const data=funds(),rank=data?.ranks[period];
    return (data?.funds||[]).filter(f=>actual(f)&&f.day===day&&(!rank||rank.includes(f.code)));
  }
  function holders(code){
    return comparable().map(f=>({f,h:f.holdings.find(h=>h.code===code)})).filter(a=>a.h);
  }
  const current=h=>h.status!=='exited' && (h.shares==null||h.shares>0);
  const weightText=h=>h.weight==null?'—':number(h.weight,2)+'%';
  function deltaText(h){
    if(h.delta==null)return '無可比股數';
    const shares=n=>`${n>0?'+':''}${number(n,Number.isInteger(n)?0:2)} 股`;
    const adjusted=h.flowAdjustedDelta;
    if(adjusted!=null && adjusted!==h.delta)return `${statuses[h.status]} · 原始 ${shares(h.delta)} · 申贖調整後 ${shares(adjusted)}`;
    return `${statuses[h.status]} · ${shares(h.delta)}`;
  }
  function scopeText(){
    const n=comparable().length;
    return funds()?.ranks[period]?`${periods[period]}前五名 · ${n} 檔有同日持股`:`${n} 檔有同日完整股票表 · 非績效排名`;
  }
  function holdingEvidence(items){
    if(!items.length)return empty('未找到同日可核對的部位，不能推定沒有基金持有。');
    return caption(scopeText())+pages(items.map(({f,h})=>row(`${esc(f.code)}　${esc(f.name)}${caption(deltaText(h))}`,weightText(h),`data-fund-detail="${esc(f.code)}"`)));
  }
  function fundCard(f){
    if(!f?.day)return empty('這檔基金尚無可核持股。');
    const list=f.holdings.slice().sort((a,b)=>(b.weight??-1)-(a.weight??-1));
    const comparison=actual(f)&&list.some(h=>h.delta!=null);
    const changes=list.filter(h=>h.delta!=null&&h.status!=='unchanged');
    const secs=new Map();
    if(actual(f)&&f.day===day&&flow())for(const h of list){
      const key=lookup(h.code)?.sector||'未對應產業';
      const a=secs.get(key)||{now:0,before:0};
      a.now=a.now==null||h.weight==null?null:a.now+h.weight;
      a.before=a.before==null||h.previousWeight==null?null:a.before+h.previousWeight;
      secs.set(key,a);
    }
    const allocation=[...secs].sort((a,b)=>b[1].now-a[1].now).map(([name,a])=>{
      const delta=diff(a.now,a.before);
      return pair(esc(name),a.now==null?'—':number(a.now,2)+'%'+(delta==null?'':` · ${signed(delta,' 個百分點')}`));
    }).join('');
    const changeList=changes.map(h=>row(esc(h.name),esc(deltaText(h)),`data-company="${esc(h.code)}"`)).join('');
    const rows=pages(list.map(h=>row(`<strong>${esc(h.name)}</strong> ${caption(h.code)}${caption(h.shares==null?'股數未揭露':number(h.shares,0)+' 股')}`,weightText(h),`data-company="${esc(h.code)}" data-holding="${esc(h.code)}"`)),5);
    return `<div class="mFundMeta">${esc(f.code)} · ${fundType(f)} · ${esc(f.day)}${f.stale?'（非當日）':''}</div>
      ${caption(`封存 ${f.availableOn||'日期不明'} · ${list.filter(current).length} 檔`)}
      ${!actual(f)?empty(f.complete?'申贖用股票清單，不當作基金實際持股。':'只收錄月底前十大，不作完整投資組合比較。'):''}
      ${f.lastComplete?`<details><summary>上次完整持股 · ${esc(f.lastComplete.day)}</summary>${caption('不是當日持股，不納入當日重疊計算。')}${f.lastComplete.holdings.map(h=>pair(esc(h.name)+' '+esc(h.code),weightText(h))).join('')}</details>`:''}
      ${allocation?`<details><summary>產業配置 · 已揭露權重</summary>${allocation}${caption('依同日產業名錄加總，未將現金或缺值分攤至股票。')}</details>`:''}
      ${comparison?`<details><summary>持股變化 · 對照 ${esc(f.comparisonDay)}</summary>${changeList||empty('可比股數沒有變化。')}${caption('股數差與扣除申贖後的方向分列，不等於經理人的實際買賣。')}</details>`:empty('缺可比的兩日股票表、單位數或公司行動資料，無法判定增減。')}
      <div class="mLine mMuted"><span>公司與股數</span><span>權重</span></div>${rows}`;
  }
  function jointRows(){
    const companies=new Map();
    for(const f of comparable())for(const h of f.holdings){
      if(!companies.has(h.code))companies.set(h.code,{code:h.code,name:h.name,count:0,up:0,down:0,compared:0});
      const r=companies.get(h.code);
      if(current(h))r.count++;
      if(h.flowAdjustedDelta!=null){r.compared++;if(h.flowAdjustedDelta>0)r.up++;if(h.flowAdjustedDelta<0)r.down++;}
    }
    return [...companies.values()].sort((a,b)=>b.count-a.count||a.code.localeCompare(b.code));
  }
  function opportunityList(items){
    return pages(items.map(r=>{
      const s=lookup(r.code);
      return row(`<strong>${esc(r.name)}</strong> ${caption(r.code)}<small>外資 ${streak(s,'foreign')}　投信 ${streak(s,'trust')}</small>`,`${r.count} 檔持有${r.compared?`<small>增 ${r.up} · 減 ${r.down}</small>`:''}`,`data-company="${esc(r.code)}"`);
    }),5);
  }
  function jointView(){
    const items=jointRows();
    const overlap=items.filter(r=>r.count>=2),rise=items.filter(r=>r.up>=2),fall=items.filter(r=>r.down>=2);
    return block('共同持股',`${caption(scopeText())}<p>只比對同一天的完整持股，排除申贖清單及過期名單。</p>
      ${items.some(r=>r.compared>=2)?`<details><summary>多檔同步增加 · ${rise.length} 家</summary>${opportunityList(rise)}</details><details><summary>多檔同步減少 · ${fall.length} 家</summary>${opportunityList(fall)}</details>`:empty('股數缺少跨日對照，不能從共同持有推斷同步加碼。')}
      ${opportunityList(overlap)||empty('這一天沒有足夠的同日重疊資料。')}`,caption(overlap.length+' 家'));
  }
  function fundViewPanel(){
    const data=funds();if(!data)return empty('該日沒有基金封存資料。');
    const ranked=data.ranks[period];
    const all=data.funds;
    const byCode=c=>all.find(f=>f.code===c);
    const ordered=ranked?ranked.map(byCode):all.slice().sort((a,b)=>Number(actual(b)&&b.day===day)-Number(actual(a)&&a.day===day));
    const selected=ordered.find(f=>f.code===fund)||ordered[0];
    const list=ordered.map((f,k)=>{
      const value=f.returns[period];
      return `<button type="button" class="deskRow" data-fund="${esc(f.code)}" ${ranked?`data-rank="${k+1}"`:''} aria-pressed="${f===selected}"><span><strong>${ranked?k+1+'. ':''}${esc(f.code)}</strong> ${esc(f.name)}${caption(fundType(f)+' · '+(f.day||'缺資料'))}</span><b>${ranked?signed(value):f.day?f.holdings.filter(current).length+' 檔':'—'}</b></button>`;
    });
    const excluded=data.ineligible[period]||[];
    const excludedText=excluded.length?`<details><summary>成立未滿期 · ${excluded.length} 檔</summary>${excluded.map(c=>pair(esc(byCode(c).name),esc(byCode(c).inceptionDay))).join('')}</details>`:'';
    const extra=(ranked?caption(`${data.universeCount-excluded.length} 檔可比 · 含息淨值報酬 · ${data.returnWindows[period].join(' 至 ')}`):`<div class="mInsight">${data.universeCount==null?'缺完整名錄或含息淨值':'同期含息淨值不足'}，暫不排名。${caption(`以下為 ${data.catalogDay} 名錄，非績效前五名。`)}</div>`)+excludedText;
    const left=block('績效前五名',`${extra}${sections('data-fund-view',{list:'查成分股',overlap:'共同持股'},fundView)}${fundView==='list'?pages(list,5):caption('同一家公司有幾家基金持有？點公司對照法人、產業與研究。')}`,select('id="mPeriod"','績效期間',periods,period));
    return `<div class="deskGrid"><div class="mFunds">${left}</div><div id="mHoldings">${fundView==='overlap'?jointView():selected?block(selected.name,fundCard(selected),action('data-fund-list','回名錄')):empty('此日沒有可查基金。')}</div></div>`;
  }
  function handleFund(d){
    if(d.fundDetail){const f=funds()?.funds.find(f=>f.code===d.fundDetail);if(f)openDetail(f.name,fundCard(f));}
    if(d.fundView){fundView=d.fundView;fund='';redraw();}
    if(d.fund){
      const menu=content.querySelector('.mFunds'),scroll=menu.scrollTop;
      fund=d.fund;redraw();content.querySelector('.mFunds').scrollTop=scroll;
      if(!WIDE.matches)$('#mHoldings').scrollIntoView({block:'start'});
    }
    if('fundList' in d)content.querySelector('.mFunds')?.scrollIntoView({block:'start'});
  }
  const focus=makeFocus({caption,empty,block,row,action,select,sections,openDetail,pages,redraw});
  function render(i){
    const dateKey=$('#dateKey');
    if(!daily){dateKey.textContent=MONTHS[i];return marketView(i);}
    const stamp=latest?(tab==='funds'?focus.rankDay():focus.marketDay()):day;
    $('#deskDate').textContent=stamp;
    dateKey.textContent=stamp.startsWith(thisMonth)?stamp:`${thisMonth} · 資料至 ${stamp}`;
    const current={close:overview,flow:focus.currentFlow,funds:focus.fundPanel,news:focus.todayNews};
    const archive={close:overview,flow:flowView,funds:fundViewPanel,news:newsView};
    const labels=latest?tabs:{close:'數據',flow:'資金',funds:'ETF 持股',news:'消息'};
    const status=latest&&FOCUS.checked?caption(`檢查時間 ${FOCUS.checked.slice(0,16).replace('T',' ')} · 台北`):caption('事後整理 · '+day);
    const warning=latest&&FOCUS.warnings?.length?`<p class="mMuted">${esc(FOCUS.warnings.join('、'))}，各項日期見明細。</p>`:'';
    return `${sections('data-mtab',labels,tab)}<div class="mPanel" data-section-view="${tab}">${warning}${(latest?current:archive)[tab]()}</div>${status}`;
  }
  function redraw(top=false){
    drawDesk();
    if(top)window.scrollTo(0,0);
    const panel=content.querySelector('.mPanel');
    if(top && panel && !REDUCED)panel.animate([{opacity:.6,transform:'translateY(5px)'},{opacity:1,transform:'none'}],{duration:180,easing:EASE});
  }
  function step(delta){
    day=days[clamp(days.indexOf(day)+delta,0,days.length-1)];
    sector='';fund='';showAllRows=false;redraw(true);
  }
  function click(e){
    const button=e.target.closest('button');if(!button)return;
    const d=button.dataset;
    if(d.reportDay!=null){reportDay(button);return;}
    if(d.direction){
      const box=button.closest('[data-leaders]');
      box.innerHTML=leadersFor(close().chips.find(c=>c.id===box.dataset.leaders),d.direction);
      box.querySelector('[aria-pressed=true]').focus({preventScroll:true});return;
    }
    if(focus.click(d))return;
    if(d.marketMode||d.snapshot)pickDate(d.marketMode,d.snapshot);
    else if(d.mtab){tab=d.mtab;redraw(true);}
    else if(d.chipId)chipDetail(d.chipId);
    else if('pulseBack' in d)previous();
    else drill(d);
  }
  content.addEventListener('click',click);body.addEventListener('click',click);
  queueMicrotask(()=>{
    if(embedded)return;
    const code=new URLSearchParams(location.search).get('code');
    if(accountStock){
      const from=['#ideas','#portfolio','#market','#atlas'].includes(location.hash)?location.hash:'#market';
      const back=$('#replayBar a');back.href=deskHome+from;
      S.mi=N-1;
      let dialog=book;
      if(code && Object.hasOwn(BOOK,code)){
        showBook(code,sectorOf(code));
        if(quickOpen){quickOpen=false;$('#more').disabled=false;$('#more').textContent='深入研究　↑';expand();}
      }
      else {
        dialog=pulse;
        if(code && Object.hasOwn(FOCUS.stocks,code)) focus.company(code);
        else openDetail('個股研究',empty('這檔股票尚未收錄在本期研究資料中。'));
        if(/^\d{4,6}[A-Z]?$/.test(code)){
          const minutes=document.createElement('button');
          minutes.className='key';minutes.dataset.minutes='';minutes.textContent=`${code} 分時`;
          minutes.onclick=e=>{e.stopPropagation();window.openQuotes({code,name:code});};
          body.prepend(minutes);
        }
      }
      dialog.addEventListener('close',()=>location.replace(back.href),{once:true});
      return;
    }
    if(location.hash==='#ideas')return changeRoute('ideas');
    if(location.hash==='#watch')return changeRoute('watch');
    if(!['#market','#today','#funds'].includes(location.hash))return;
    latest=true;daily=true;tab=location.hash==='#funds'?'funds':'close';changeRoute('market');
  });
  function fromMap(i){
    if(i<N-1){daily=false;latest=false;}
  }
  return {active:()=>daily,live:()=>latest,render,step,fromMap,reviewEntry,watchLine:focus.watchLine};
})();

for(const range of scope.querySelectorAll('.atlasRange'))range.textContent=MONTHS[0]+' — '+PACK.market[MONTHS[N-1]].end;
readTheme();
if(accountStock){
  $('.app').hidden=true;routes.hidden=true;sheet.hidden=true;
  return;
}
mountDetail(); layout(); updateWave();
bootAt = performance.now() + 140;
new ResizeObserver(resize).observe(view);
window.addEventListener('resize', () => { layout(); });
WIDE.addEventListener('change', () => { mountDetail(); layout(); afterNav(); renderRank(false); resize(); });
const themeChanged = () => { readTheme(); renderRank(false); updatePanelNumbers(); kick(); };
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', themeChanged);
new MutationObserver(themeChanged).observe(themeRoot, { attributes: true, attributeFilter: ['data-theme'] });
resize();
if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { readTheme(); fitCache.clear(); layout(); resize(); });
if(embedded)return {
  open(){
    REDUCED=window.researchChart.reduce||matchMedia('(prefers-reduced-motion: reduce)').matches;
    readTheme();layout();resize();currentMonth();
  },
  leave(){stopTime();S.pos=S.posT=S.mi=N-1;for(const d of scope.querySelectorAll('dialog[open]'))d.close();}
};
}
})();
