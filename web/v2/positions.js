(() => {
  'use strict';
  const $=id=>document.getElementById(id);
  const dialog=$('positionEditor'),form=$('positionForm'),query=$('positionQuery');
  const results=$('positionResults'),error=$('positionError');
  let timer,revision=0,busy=false;

  function clear(){
    clearTimeout(timer);revision++;
    form.reset();form.hidden=true;query.value='';results.replaceChildren();
    $('positionName').textContent=error.textContent='';
    form.onsubmit=$('removePosition').onclick=query.oninput=null;
  }
  dialog.oncancel=e=>{if(busy)e.preventDefault();};
  $('closeEditor').onclick=()=>{if(!busy)dialog.close();};
  dialog.onclose=clear;
  window.addEventListener('pagehide',()=>{dialog.close();clear();});
  window.addEventListener('hashchange',()=>dialog.close());

  function tradingWindow(){
    const now=new Date(Date.now()+8*3600000),minutes=now.getUTCHours()*60+now.getUTCMinutes();
    return now.getUTCDay()%6!==0&&minutes>=540&&minutes<810;
  }
  function mark(item,data){
    const q=data?.quote,day=window.researchPeriod.taipeiDay();
    const stamp=Date.parse(q?.data_time),age=Date.now()-stamp;
    if(data?.ok!==true||data.code!==item.code||data.market_open!==true||data.live!==true||data.stale||data.error||
       q?.data_date!==day||!q.data_time?.startsWith(day+'T')||!(age>=-5000&&age<=30000)||
       !Number.isFinite(q.price)||q.price<=0)return null;
    const value=Number((item.shares*q.price).toFixed(2));
    const pnl=Number((value-item.cost_basis).toFixed(2));
    return {...item,latest_price:q.price,price_as_of:day,price_session:'live',price_stale:false,
      market_value:value,unrealized_pnl:pnl,return_pct:item.cost_basis>0?100*pnl/item.cost_basis:null,
      stamp,time:q.data_time.slice(11,19)};
  }

  window.watchPositions=function(items,paint){
    const stocks=items.filter(r=>r.kind!=='fund'&&/^[0-9A-Z]{4,6}$/.test(r.code)&&/\d/.test(r.code));
    const prices=new Map(),unavailable=new Set();
    let timer,expiry,request,cursor=0,wasOpen=false,closedDay;
    function stop(){
      clearTimeout(timer);clearTimeout(expiry);request?.abort();
    }
    function show(){
      clearTimeout(expiry);
      const open=tradingWindow();
      let next=Infinity;
      paint(items.map(item=>{
        if(!open||!stocks.includes(item))return item;
        const row=prices.get(item.code),left=row?.stamp+30000-Date.now();
        if(left>0&&!row.price_stale){next=Math.min(next,left);return row;}
        return {...(row||item),price_stale:true,price_session:'reference'};
      }));
      if(Number.isFinite(next))expiry=setTimeout(show,next);
    }
    async function tick(){
      stop();
      if(document.hidden)return;
      const open=tradingWindow(),day=window.researchPeriod.taipeiDay();
      if(!open){
        prices.clear();unavailable.clear();
        if(wasOpen){wasOpen=false;show();}
        if(closedDay!==day||items.some(r=>r.price_session==='close_pending')){
          closedDay=day;
          const controller=request=new AbortController();
          const response=await fetch('/api/holdings',{cache:'no-store',redirect:'error',signal:controller.signal})
            .then(r=>r.ok?r.json():null).catch(()=>null);
          if(controller.signal.aborted)return;
          if(!Array.isArray(response?.items)){closedDay=null;timer=setTimeout(tick,60000);return;}
          for(const r of response?.items||[]){
            const prior=stocks.find(item=>item.code===r.code);
            if(prior&&prior.shares===r.shares&&prior.average_cost===r.average_cost&&r.price_as_of===day)Object.assign(prior,r);
          }
          show();
        }
        timer=setTimeout(tick,60000);return;
      }
      wasOpen=true;closedDay=null;show();
      const active=stocks.filter(item=>!unavailable.has(item.code));
      // 個股 live 每分鐘上限 20 次，保留額度給切頁與個股圖。
      const batch=Array.from({length:Math.min(4,active.length)},()=>active[cursor++%active.length]);
      const controller=request=new AbortController(),{signal}=controller;
      const timeout=setTimeout(()=>controller.abort(),9000);
      let delay=15000;
      await Promise.all(batch.map(async item=>{
        try{
          const r=await fetch(`/api/stocks/${item.code}/live`,{cache:'no-store',redirect:'error',signal});
          if(r.status===429)delay=Math.max(delay,1000*(Number(r.headers.get('retry-after'))||60));
          if(r.status===404||r.status===403)unavailable.add(item.code);
          const row=r.ok?mark(item,await r.json()):null;
          if(signal.aborted)return;
          const prior=prices.get(item.code);
          if(row&&(!prior||prior.stamp<=row.stamp))prices.set(item.code,row);
          else if(prior)prior.price_stale=true;
        }catch{
          const prior=prices.get(item.code);
          if(!signal.aborted&&prior)prior.price_stale=true;
        }
      }));
      clearTimeout(timeout);
      if(request!==controller||document.hidden)return;
      show();timer=setTimeout(tick,batch.length?delay:60000);
    }
    closedDay=window.researchPeriod.taipeiDay();
    function visibility(){if(document.hidden){stop();request=null;}else tick();}
    if(stocks.length){document.addEventListener('visibilitychange',visibility);tick();}
    return ()=>{stop();request=null;document.removeEventListener('visibilitychange',visibility);};
  };

  window.editPosition=function(list,items,existing,refresh){
    if(busy||dialog.open)return;
    clear();
    const held=list==='holdings',path=held?'/api/holdings':'/api/watchlist';
    const fields=form.elements;
    $('editorTitle').textContent=(existing?'編輯':'新增')+(held?'庫存':'自選');
    $('positionSearch').hidden=Boolean(existing);
    $('holdingFields').disabled=$('holdingFields').hidden=!held;
    $('watchFields').disabled=$('watchFields').hidden=held;
    function choose(item){
      ++revision;results.replaceChildren();error.textContent='';
      const prior=items.find(row=>row.code===item.code);
      const fund=item.kind==='fund'||item.security_type==='基金';
      const cost=fund?'total_cost_twd':'average_cost';
      $('positionSearch').hidden=true;
      $('positionName').textContent=`${item.name} ${item.code}`;
      $('quantityTitle').textContent=fund?'單位數':'股數（股）';
      fields.shares.step=fund?'any':'1';fields.shares.value=prior?.shares??'';
      $('costTitle').textContent=fund?'台幣總成本':'平均成本（每股）';
      fields.cost.value=prior?.[cost]??'';fields.note.value=prior?.note??'';
      fields.group.value=prior?.group??'';fields.horizon.value=prior?.horizon||'none';
      form.hidden=false;$('removePosition').hidden=!prior;
      async function save(remove){
        if(busy)return;
        if(remove&&!confirm(`確定移除 ${item.name} 的${held?'庫存紀錄':'自選與相關關注'}？`))return;
        const data=held?{shares:fields.shares.valueAsNumber,[cost]:fields.cost.valueAsNumber,note:fields.note.value.trim()}:
          {group:fields.group.value.trim(),horizon:fields.horizon.value};
        if(!remove&&held&&(!(data.shares>0)||!(data[cost]>0))){error.textContent='數量與成本須大於零。';return;}
        const id=revision;
        busy=true;form.inert=true;error.textContent='處理中…';
        try{
          const response=await fetch(remove?`${path}/${encodeURIComponent(item.code)}`:path,{
            method:remove?'DELETE':'POST',credentials:'same-origin',cache:'no-store',redirect:'error',
            headers:{'content-type':'application/json'},body:JSON.stringify(remove?{}:{code:item.code,...data})
          });
          if(!response.ok)throw new Error();
          if(id===revision){dialog.close();refresh();}
        }catch{
          if(id===revision)error.textContent=remove?'移除未確認，請先核對清單。':'未儲存或未收到確認，請先核對清單。';
        }finally{busy=false;form.inert=false;}
      }
      form.onsubmit=e=>{e.preventDefault();save(false);};
      $('removePosition').onclick=()=>save(true);
    }
    query.oninput=()=>{
      const id=++revision,q=query.value.trim();
      clearTimeout(timer);results.replaceChildren();error.textContent='';
      if(!q)return;
      timer=setTimeout(async()=>{
        try{
          const res=await fetch('/api/stocks/search?'+new URLSearchParams({q,limit:20}),{cache:'no-store',redirect:'error'});
          if(!res.ok)throw new Error();
          const data=await res.json();
          if(id!==revision)return;
          for(const item of data.items){
            if(!/^[A-Z0-9]{4,12}$/.test(item.code))continue;
            const b=document.createElement('button');b.type='button';
            const duplicate=items.some(r=>r.code===item.code);
            b.textContent=`${item.name} ${item.code}${duplicate?' · 已在清單':''}`;
            b.disabled=duplicate;b.onclick=()=>choose(item);results.append(b);
          }
          if(!results.childElementCount)error.textContent='沒有符合的標的。';
        }catch{if(id===revision)error.textContent='搜尋失敗，請稍後再試。';}
      },260);
    };
    if(existing)choose(existing);
    dialog.showModal();if(!existing)query.focus();
  };
})();
