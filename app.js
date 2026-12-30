'use strict';
/* MAZ Cuadrante — PWA autónoma. Datos en localStorage de cada móvil. */
const POSTS=['GARITA','MOSTRADOR','SALA','RONDAS'];
const DAY_TABLE=[['SALA','MOSTRADOR','RONDAS','GARITA'],['GARITA','SALA','MOSTRADOR','RONDAS'],['RONDAS','GARITA','SALA','MOSTRADOR'],['MOSTRADOR','RONDAS','GARITA','SALA']];
const G='GARITA',S='SALA',R='RONDAS';
const NIGHT_TABLE={1:[G,S,R],2:[R,G,S],3:[S,R,G],4:[G,S,R],5:[R,G,S],6:[S,R,G],7:[G,S,R],8:[R,G,S],9:[S,R,G],10:[G,S,R],11:[R,G,S],12:[S,R,G],13:[G,S,R],14:[R,G,S],15:[S,R,G],16:[G,S,R],17:[R,G,S],18:[S,R,G],19:[G,S,R],20:[R,G,S],21:[S,R,G],22:[G,S,R],23:[S,R,G],24:[G,S,R],25:[R,G,S],26:[S,R,G],27:[G,S,R],28:[R,G,S],29:[G,S,R],30:[R,G,S],31:[S,R,G]};
const MONTHS=['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
const DEFAULT_TIMES={GARITA:['06:00','18:00'],MOSTRADOR:['06:00','14:00'],SALA:['06:00','18:00'],RONDAS:['06:00','18:00']};

function restTurn(day,post,start,end){
  const night=(start==='18:00'&&end==='06:00');
  const table=night?NIGHT_TABLE[day]:DAY_TABLE[(day-1)%4];
  if(!table)return null;
  const i=table.indexOf(post);
  return i<0?null:{turn:i+1,night};
}
function hoursOf(start,end){const[a,b]=start.split(':').map(Number),[c,d]=end.split(':').map(Number);let h=(c+d/60)-(a+b/60);if(h<=0)h+=24;return h;}

/* ---------- Parser común: items = [{text,x,y}] (y creciente hacia abajo) ---------- */
function norm(t){return t.toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').trim();}
function parseItems(items){
  const its=items.map(i=>({text:String(i.text),n:norm(i.text),x:i.x,y:i.y})).filter(i=>i.n);
  // Mes/año
  let month=null,year=null;
  const joined=its.map(i=>i.n).join(' ');
  const mm=joined.match(new RegExp('('+MONTHS.join('|')+')\\D{0,3}(20\\d\\d)','i'));
  if(mm){month=MONTHS.indexOf(mm[1].toLowerCase())+1;year=+mm[2];}
  // Filas por etiqueta
  const rowDefs=[['GARITA',/GARITA/],['MOSTRADOR',/MOSTRADOR/],['SALA',/SALA/],['RONDAS',/RONDAS/],['_TIRO',/TIRO/],['_FORM',/FORMACION/],['_BAJA',/BAJA|VACACIONES/]];
  const rows=[];
  for(const[post,re]of rowDefs){
    const hits=its.filter(i=>re.test(i.n)&&!/DESCANSO/.test(i.n));
    if(hits.length){const h=hits.sort((a,b)=>a.x-b.x)[0];rows.push({post,y:h.y,x:h.x});}
  }
  rows.sort((a,b)=>a.y-b.y);
  if(!rows.length)return{error:'No se han encontrado los puestos (GARITA, MOSTRADOR, SALA, RONDAS).'};
  const topY=rows[0].y;
  // Cabecera de días: números 1-31 por encima de la primera fila, x creciente
  let dayCols=its.filter(i=>/^\d{1,2}$/.test(i.n)&&+i.n>=1&&+i.n<=31&&i.y<topY)
    .sort((a,b)=>a.x-b.x);
  // Quedarse con la secuencia más larga creciente en valor
  const seq=[];let last=0;
  for(const d of dayCols){if(+d.n>last){seq.push(d);last=+d.n;}}
  dayCols=seq;
  if(dayCols.length<20)return{error:'No se ha podido leer la fila de días (1-31). Prueba con el PDF o una foto más recta y nítida.'};
  const colW=dayCols.length>1?(dayCols[dayCols.length-1].x-dayCols[0].x)/(dayCols.length-1):20;
  // Bandas de fila: entre etiquetas
  const bands=rows.map((r,i)=>({post:r.post,y0:i===0?topY-(rows[1]? (rows[1].y-topY)/2:40):(rows[i-1].y+r.y)/2,y1:i===rows.length-1?r.y+((rows[i-1]?r.y-rows[i-1].y:80)): (r.y+rows[i+1].y)/2}));
  // Horas
  const times=its.filter(i=>/^\d{1,2}[:.]\d{2}$/.test(i.n.replace(/\s/g,'')));
  const found={}; // day -> [{post,start,end}]
  const byCell={};
  for(const t of times){
    const band=bands.find(b=>t.y>=b.y0&&t.y<b.y1);
    if(!band||band.post.startsWith('_'))continue;
    let best=null,bd=1e9;
    for(const d of dayCols){const dd=Math.abs(d.x-t.x);if(dd<bd){bd=dd;best=d;}}
    if(!best||bd>colW*0.9)continue;
    const day=+best.n;
    const time=t.n.replace(/\s/g,'').replace('.',':').padStart(5,'0');
    const key=day+'|'+band.post;
    (byCell[key]=byCell[key]||{day,post:band.post,times:[],ys:[]});
    byCell[key].times.push({time,y:t.y});
  }
  for(const key in byCell){
    const c=byCell[key];
    c.times.sort((a,b)=>a.y-b.y);
    const uniq=[...new Set(c.times.map(t=>t.time))];
    let start,end;
    if(uniq.length>=2){start=uniq[0];end=uniq[uniq.length-1];}
    else{start=uniq[0];end=DEFAULT_TIMES[c.post][1];}
    (found[c.day]=found[c.day]||[]).push({post:c.post,start,end});
  }
  const days=Object.keys(found).map(Number).sort((a,b)=>a-b).map(day=>{
    const parts=found[day].sort((a,b)=>a.start.localeCompare(b.start));
    return{day,parts};
  });
  if(!days.length)return{error:'Se leyeron los puestos pero ninguna hora. Revisa el archivo o mete los días a mano.'};
  return{month,year,days};
}

/* ---------- Estado ---------- */
const LS='maz-cuadrante-v1';
let state={months:{}}; // "2027-01" -> {days:{1:{parts:[{post,start,end}]}}}
try{state=JSON.parse(localStorage.getItem(LS))||state;}catch(e){}
let view=new Date();view.setDate(1);
function save(){try{localStorage.setItem(LS,JSON.stringify(state));}catch(e){}}
function keyOf(d){return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0');}
function monthData(k){return state.months[k]||{days:{}};}
function monthLoaded(k){return Object.prototype.hasOwnProperty.call(state.months,k);}
function todayStatus(now,months){
  const k=now.getFullYear()+'-'+String(now.getMonth()+1).padStart(2,'0');
  if(!Object.prototype.hasOwnProperty.call(months,k))return{kind:'not-loaded',month:MONTHS[now.getMonth()],year:now.getFullYear()};
  const t=months[k].days[now.getDate()];
  return t&&t.parts&&t.parts.length?{kind:'work',parts:t.parts}:{kind:'free'};
}

if(typeof document!=='undefined'){
const $=id=>document.getElementById(id);
const fmtDay=d=>d.toLocaleDateString('es-ES',{weekday:'long',day:'numeric',month:'long'});
function shiftText(parts){return parts.map(p=>p.post+' '+p.start+'–'+p.end).join(' + ');}
function restText(day,parts){
  return parts.map(p=>{const r=restTurn(day,p.post,p.start,p.end);
    return r?('Descanso '+p.post+(r.night?' (noche)':'')+': '+r.turn+'º turno'):'Descanso '+p.post+': —';}).join(' · ');
}
function render(){
  const now=new Date(),st=todayStatus(now,state.months);
  $('today-date').textContent=fmtDay(now).toUpperCase();
  if(st.kind==='work'){
    $('today-post').textContent=st.parts.map(p=>p.post).join(' + ');
    $('today-detail').textContent=shiftText(st.parts)+' · '+restText(now.getDate(),st.parts);
  }else if(st.kind==='free'){$('today-post').textContent='LIBRAS';$('today-detail').textContent='Hoy no trabajas.';}
  else{$('today-post').textContent='SIN CUADRANTE';$('today-detail').textContent='Sin cuadrante cargado para '+st.month+' '+st.year+'. Sube el PDF o la foto de ese mes para ver tu puesto de hoy.';}
  // Calendario
  const y=view.getFullYear(),m=view.getMonth(),vk=keyOf(view),vd=monthData(vk);
  $('month-title').textContent=MONTHS[m][0].toUpperCase()+MONTHS[m].slice(1)+' '+y;
  const first=new Date(y,m,1),startDow=(first.getDay()+6)%7,ndays=new Date(y,m+1,0).getDate();
  let html='',svc=0,hrs=0;
  for(let i=0;i<startDow;i++)html+='<div class="cell empty"></div>';
  for(let d=1;d<=ndays;d++){
    const e=vd.days[d],isToday=(y===now.getFullYear()&&m===now.getMonth()&&d===now.getDate());
    let inner='<span class="dnum">'+d+'</span>';
    if(e&&e.parts.length){svc++;hrs+=e.parts.reduce((a,p)=>a+hoursOf(p.start,p.end),0);
      inner+='<span class="dpost">'+e.parts.map(p=>p.post.slice(0,4)).join('+')+'</span><span class="dtime">'+e.parts[0].start+'–'+e.parts[e.parts.length-1].end+'</span>';}
    html+='<button class="cell'+(e&&e.parts.length?' work':'')+(isToday?' today':'')+'" data-day="'+d+'">'+inner+'</button>';
  }
  $('calendar').innerHTML=html;
  $('month-summary').textContent=monthLoaded(vk)?(svc+' días de servicio · '+hrs+' horas'):('Sin cuadrante cargado para '+MONTHS[m]+' '+y);
  document.querySelectorAll('.cell[data-day]').forEach(c=>c.onclick=()=>editDay(+c.dataset.day));
}
let editingDay=null;
function editDay(d){
  editingDay=d;const vk=keyOf(view),e=monthData(vk).days[d];
  $('editor').hidden=false;
  $('editor-title').textContent='Editar: '+d+' de '+MONTHS[view.getMonth()];
  const parts=e&&e.parts.length?e.parts:[{post:'GARITA',start:'06:00',end:'18:00'}];
  $('editor-parts').innerHTML=parts.map((p,i)=>partRow(p,i)).join('');
  $('editor').scrollIntoView({behavior:'smooth'});
}
function partRow(p,i){
  const opts=POSTS.map(x=>'<option'+(x===p.post?' selected':'')+'>'+x+'</option>').join('');
  return '<div class="part" data-i="'+i+'"><select class="p-post">'+opts+'</select>'+
    '<input class="p-start" type="time" value="'+p.start+'"><input class="p-end" type="time" value="'+p.end+'">'+
    '<button class="p-night" type="button">🌙 18–06</button><button class="p-del" type="button">✕</button></div>';
}
function wireEditor(){
  $('editor-parts').addEventListener('click',e=>{
    const row=e.target.closest('.part');if(!row)return;
    if(e.target.classList.contains('p-night')){row.querySelector('.p-start').value='18:00';row.querySelector('.p-end').value='06:00';}
    if(e.target.classList.contains('p-del'))row.remove();
  });
  $('add-part').onclick=()=>{$('editor-parts').insertAdjacentHTML('beforeend',partRow({post:'SALA',start:'14:00',end:'18:00'},Date.now()));};
  $('save-day').onclick=()=>{
    const parts=[...document.querySelectorAll('#editor-parts .part')].map(r=>({
      post:r.querySelector('.p-post').value,start:r.querySelector('.p-start').value||'06:00',end:r.querySelector('.p-end').value||'18:00'}));
    const vk=keyOf(view);state.months[vk]=state.months[vk]||{days:{}};
    if(parts.length)state.months[vk].days[editingDay]={parts};else delete state.months[vk].days[editingDay];
    save();$('editor').hidden=true;render();
  };
  $('free-day').onclick=()=>{const vk=keyOf(view);if(state.months[vk])delete state.months[vk].days[editingDay];save();$('editor').hidden=true;render();};
  $('prev-month').onclick=()=>{view.setMonth(view.getMonth()-1);render();};
  $('next-month').onclick=()=>{view.setMonth(view.getMonth()+1);render();};
  $('simulate').onclick=()=>{
    const now=new Date(),st=todayStatus(now,state.months);
    $('simulate-out').textContent=st.kind==='work'?
      '🔔 05:00 — Hoy '+shiftText(st.parts)+'. '+restText(now.getDate(),st.parts):
      st.kind==='free'?'🔔 05:00 — Hoy libras: no suena ningún aviso.':
      '🔔 05:00 — Sin cuadrante cargado para '+st.month+': carga ese mes para recibir el aviso.';
  };
  $('load-example').onclick=()=>{
    const ex={1:[['SALA','06:00','18:00']],2:[['SALA','06:00','18:00']],3:[['SALA','06:00','18:00']],
      5:[['GARITA','06:00','18:00']],6:[['RONDAS','06:00','18:00']],8:[['MOSTRADOR','06:00','14:00']],
      11:[['MOSTRADOR','06:00','14:00']],15:[['MOSTRADOR','06:00','14:00']],16:[['MOSTRADOR','06:00','14:00']],
      17:[['RONDAS','06:00','18:00']],20:[['MOSTRADOR','06:00','14:00'],['SALA','14:00','18:00']],
      21:[['MOSTRADOR','06:00','14:00']],25:[['GARITA','06:00','18:00']],26:[['GARITA','06:00','18:00']],
      30:[['SALA','06:00','18:00']],31:[['SALA','06:00','18:00']]};
    state.months['2027-01']={days:{}};
    for(const d in ex)state.months['2027-01'].days[d]={parts:ex[d].map(p=>({post:p[0],start:p[1],end:p[2]}))};
    view=new Date(2027,0,1);save();render();
  };
  $('delete-all').onclick=()=>{if(confirm('¿Borrar tu cuadrante guardado en este móvil?')){state={months:{}};save();render();}};
}

/* ---------- Importación: revisión ---------- */
let pending=null;
function showReview(res,sourceLabel){
  const box=$('review');box.hidden=false;
  if(res.error){$('review-body').innerHTML='<p class="err">'+res.error+'</p>';$('review-confirm').hidden=true;pending=null;return;}
  pending=res;
  const mName=res.month?MONTHS[res.month-1]:MONTHS[view.getMonth()];
  const yr=res.year||view.getFullYear();
  let html='<p>'+sourceLabel+': <b>'+mName+' '+yr+'</b> · '+res.days.length+' días de servicio. Revisa y corrige tocando un día tras guardar si algo falló.</p><ul class="review-list">';
  for(const d of res.days)html+='<li><b>Día '+d.day+'</b>: '+shiftText(d.parts)+'</li>';
  html+='</ul>';
  $('review-body').innerHTML=html;$('review-confirm').hidden=false;
  box.scrollIntoView({behavior:'smooth'});
}
function wireImport(){
  $('review-confirm').onclick=()=>{
    if(!pending)return;
    const m=pending.month||view.getMonth()+1,y=pending.year||view.getFullYear();
    const k=y+'-'+String(m).padStart(2,'0');
    state.months[k]={days:{}};
    for(const d of pending.days)state.months[k].days[d.day]={parts:d.parts};
    view=new Date(y,m-1,1);save();pending=null;$('review').hidden=true;render();
    $('import-status').textContent='✅ Cuadrante guardado en tu móvil.';
  };
  $('review-cancel').onclick=()=>{pending=null;$('review').hidden=true;};
  $('file-input').addEventListener('change',async e=>{
    const f=e.target.files[0];if(!f)return;
    $('import-status').textContent='Leyendo '+f.name+'…';
    try{
      if(f.type==='application/pdf'||/\.pdf$/i.test(f.name))showReview(await readPDF(f),'PDF leído');
      else showReview(await readPhoto(f),'Foto leída');
      $('import-status').textContent='';
    }catch(err){$('import-status').textContent='❌ '+err.message;}
    e.target.value='';
  });
}
async function readPDF(file){
  if(!window.pdfjsLib)throw new Error('No se pudo cargar el lector PDF (¿sin conexión la primera vez?).');
  pdfjsLib.GlobalWorkerOptions.workerSrc='https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
  const buf=await file.arrayBuffer();
  const pdf=await pdfjsLib.getDocument({data:buf}).promise;
  const items=[];
  for(let p=1;p<=pdf.numPages;p++){
    const page=await pdf.getPage(p),tc=await page.getTextContent();
    for(const it of tc.items){
      const x=it.transform[4],y=-it.transform[5]; // y hacia abajo
      items.push({text:it.str,x,y});
    }
  }
  return parseItems(items);
}
async function readPhoto(file){
  if(!window.Tesseract)throw new Error('No se pudo cargar el OCR (¿sin conexión la primera vez?).');
  const url=URL.createObjectURL(file);
  const img=new Image();await new Promise((res,rej)=>{img.onload=res;img.onerror=rej;img.src=url;});
  const scale=Math.min(2,2400/img.naturalWidth)||1;
  const cv=document.createElement('canvas');
  cv.width=img.naturalWidth*scale;cv.height=img.naturalHeight*scale;
  const ctx=cv.getContext('2d');ctx.filter='grayscale(1) contrast(1.25)';
  ctx.drawImage(img,0,0,cv.width,cv.height);
  $('import-status').textContent='OCR en marcha, puede tardar unos segundos…';
  const {data}=await Tesseract.recognize(cv,'spa+eng');
  const items=(data.words||[]).map(w=>({text:w.text,x:(w.bbox.x0+w.bbox.x1)/2,y:(w.bbox.y0+w.bbox.y1)/2}));
  URL.revokeObjectURL(url);
  return parseItems(items);
}
document.addEventListener('DOMContentLoaded',()=>{wireEditor();wireImport();render();
  if('serviceWorker'in navigator)navigator.serviceWorker.register('sw.js').catch(()=>{});
});
}
if(typeof module!=='undefined')module.exports={parseItems,restTurn,todayStatus,NIGHT_TABLE,DAY_TABLE};
