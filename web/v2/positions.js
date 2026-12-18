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
          if(id===revision)error.textContent=remove?'移除未確認，請重新整理。':'未儲存或未收到確認，請重新整理核對。';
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
