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
function parseWorkOrder(items){
  const its=items.map(i=>({text:String(i.text),n:norm(i.text),x:i.x,y:i.y})).filter(i=>i.n);
  const joined=its.map(i=>i.n).join(' ');
  let month=null,year=null;
  const mm=joined.match(new RegExp('('+MONTHS.join('|')+')\\D{0,3}(20\\d\\d)','i'));
  if(mm){month=MONTHS.indexOf(mm[1].toLowerCase())+1;year=+mm[2];}
  // Agrupar por fila (y parecida), ordenar por x
  const rows=[];
  for(const it of [...its].sort((a,b)=>a.y-b.y||a.x-b.x)){
    const row=rows.find(r=>Math.abs(r.y-it.y)<=2.5);
    if(row)row.items.push(it);else rows.push({y:it.y,items:[it]});
  }
  const found={};
  for(const row of rows){
    const text=row.items.sort((a,b)=>a.x-b.x).map(i=>i.n).join(' ');
    const m=text.match(/^\*?\s*(\d{1,2})\s+(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})\s+SERVICIO\b/);
    if(!m)continue;
    const day=+m[1];if(day<1||day>31)continue;
    const start=m[2].padStart(5,'0'),end=m[3].padStart(5,'0');
    const radio=/RADIOSCOPIA/.test(text);
    let suggested=null,choices=null;
    const dur=hoursOf(start,end);
    if(radio&&dur===12)suggested='GARITA';
    else if(radio&&dur===8)suggested='MOSTRADOR';
    else if(!radio)choices=['SALA','RONDAS'];
    (found[day]=found[day]||[]).push({post:suggested,start,end,pending:!suggested,choices,radio});
  }
  const days=Object.keys(found).map(Number).sort((a,b)=>a-b)
    .map(day=>({day,parts:found[day].sort((a,b)=>a.start.localeCompare(b.start))}));
  if(!days.length)return{error:'Es una orden de trabajo pero no se han leído días de servicio.'};
  return{month,year,days,source:'orden',needsPost:true};
}
function isWorkOrder(items){
  const j=items.map(i=>norm(i.text)).join(' ');
  return (/ORDEN\s+TRABAJO/.test(j)||(/\bDIA\b/.test(j)&&/HORARIO/.test(j)&&/SITUACION/.test(j)))
    &&/SERVICIO/.test(j)&&/LIBRE/.test(j);
}
function mergeImportedMonth(existing,importedDays){
  const out={days:{}};
  const src=(existing&&existing.days)||{};
  for(const d in src)out.days[d]={parts:src[d].parts.map(p=>({...p}))};
  for(const d of importedDays){
    const cur=out.days[d.day]&&out.days[d.day].parts.length?out.days[d.day].parts:null;
    if(!cur){out.days[d.day]={parts:d.parts.map(p=>({post:p.post||'PENDIENTE',start:p.start,end:p.end}))};continue;}
    const merged=d.parts.map(p=>{
      const match=cur.find(q=>q.start===p.start)||cur.find(q=>q.end===p.end);
      const post=(p.post&&p.post!=='PENDIENTE')?p.post:(match&&match.post?match.post:'PENDIENTE');
      return{post,start:p.start,end:p.end};
    });
    // Conservar tramos existentes que la importación no trae (no perder horarios)
    for(const q of cur)if(!merged.some(p=>p.start===q.start&&p.end===q.end))merged.push({...q});
    out.days[d.day]={parts:merged.sort((a,b)=>a.start.localeCompare(b.start))};
  }
  return out;
}
function parseItems(items){
  if(isWorkOrder(items))return parseWorkOrder(items);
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

/* ---------- Foto: detección especializada de rejilla Securitas ---------- */
function median(a){const s=[...a].sort((x,y)=>x-y);return s[Math.floor(s.length/2)];}
function defaultGeometry(W,H){return{x0:W*0.137,cw:W*0.0266,y0:H*0.31,rh:H*0.06,slope:0,xref:W*0.137,W,H};}
function detectGrid(rgba,W,H,override){
  const gray=new Float32Array(W*H),sat=new Float32Array(W*H);
  for(let i=0;i<W*H;i++){const r=rgba[i*4],g=rgba[i*4+1],b=rgba[i*4+2];
    gray[i]=0.299*r+0.587*g+0.114*b;sat[i]=(Math.max(r,g,b)>70)?Math.max(r,g,b)-Math.min(r,g,b):0;}
  const II=new Float64Array((W+1)*(H+1));
  for(let y=0;y<H;y++){let row=0;for(let x=0;x<W;x++){row+=gray[y*W+x];II[(y+1)*(W+1)+x+1]=II[y*(W+1)+x+1]+row;}}
  const box=(x0,y0,x1,y1)=>{x0=Math.max(0,x0);y0=Math.max(0,y0);x1=Math.min(W,x1);y1=Math.min(H,y1);
    return (II[y1*(W+1)+x1]-II[y0*(W+1)+x1]-II[y1*(W+1)+x0]+II[y0*(W+1)+x0])/Math.max(1,(x1-x0)*(y1-y0));};
  const R=Math.max(6,Math.round(W/85)),ink0=new Float32Array(W*H);
  for(let y=0;y<H;y++)for(let x=0;x<W;x++)
    ink0[y*W+x]=Math.max(0,box(x-R,y-R,x+R,y+R)-gray[y*W+x]-8);
  let slope=override?(override.slope||0):0,yband=Math.round(H*0.29);
  if(!override){
    const rp=new Float32Array(H);
    for(let y=0;y<H;y++){let c=0;for(let x=0;x<W;x++)if(sat[y*W+x]>50)c++;rp[y]=c;}
    let found=-1,bestSm=-1;
    for(let y=Math.round(H*0.15);y<H*0.65;y++){let sm=0;for(let k=-7;k<=7;k++)sm+=rp[y+k]||0;
      let bins=0;for(let b=0;b<10;b++){let c=0;
        for(let yy=Math.max(0,y-10);yy<Math.min(H,y+10);yy++)for(let xx=Math.floor(b*W/10);xx<(b+1)*W/10;xx++)if(sat[yy*W+xx]>50)c++;
        if(c>30)bins++;}
      if(bins>=6&&sm/15>W*0.12&&sm>bestSm){bestSm=sm;found=y;}}
    if(found<0)return{error:'No se ve la cabecera de días. Ajusta la rejilla a mano sobre la foto o sube el PDF.',geometry:defaultGeometry(W,H)};
    yband=found;
    const pts=[];
    for(let x=Math.round(W*0.08);x<W*0.98;x+=Math.round(W/10)){
      const ys=[];
      for(let yy=Math.max(0,yband-25);yy<Math.min(H,yband+25);yy++)for(let xx=x;xx<Math.min(W,x+W/10);xx++)
        if(sat[yy*W+xx]>50)ys.push(yy);
      if(ys.length>40)pts.push([x+W/20,median(ys)]);
    }
    if(pts.length>2){const mx=pts.reduce((a,q)=>a+q[0],0)/pts.length,my=pts.reduce((a,q)=>a+q[1],0)/pts.length;
      slope=pts.reduce((a,q)=>a+(q[0]-mx)*(q[1]-my),0)/Math.max(1,pts.reduce((a,q)=>a+(q[0]-mx)**2,0));}
    slope=Math.max(-0.03,Math.min(0.03,slope));
  }
  const xref=override&&override.xref!=null?override.xref:W*0.137;
  const ink=new Float32Array(W*H);
  for(let x=0;x<W;x++){const sh=Math.round(slope*(x-xref));
    for(let y=0;y<H;y++){const sy=y+sh;ink[y*W+x]=(sy>=0&&sy<H)?ink0[sy*W+x]:0;}}
  const II2=new Float64Array((W+1)*(H+1));
  for(let y=0;y<H;y++){let row=0;for(let x=0;x<W;x++){row+=ink[y*W+x];II2[(y+1)*(W+1)+x+1]=II2[y*(W+1)+x+1]+row;}}
  const cellMean=(x0,y0,x1,y1)=>{x0=Math.max(0,Math.round(x0));y0=Math.max(0,Math.round(y0));
    x1=Math.min(W,Math.round(x1));y1=Math.min(H,Math.round(y1));
    return (II2[y1*(W+1)+x1]-II2[y0*(W+1)+x1]-II2[y1*(W+1)+x0]+II2[y0*(W+1)+x0])/Math.max(1,(x1-x0)*(y1-y0));};
  function evaluate(x0,cw,y0,rh){
    const V=[];
    for(let ri=0;ri<7;ri++){V.push([]);
      for(let d=0;d<31;d++)V[ri].push(cellMean(x0+d*cw+cw*0.14,y0+ri*rh+rh*0.1,x0+(d+1)*cw-cw*0.14,y0+(ri+1)*rh-rh*0.1));}
    const S=[];
    for(let ri=0;ri<7;ri++){S.push([]);
      for(let d=0;d<31;d++){
        const neigh=[];for(let j=Math.max(0,d-3);j<=Math.min(30,d+3);j++)if(j!==d)neigh.push(V[ri][j]);
        const col=[];for(let j=0;j<7;j++)if(j!==ri)col.push(V[j][d]);
        S[ri].push(Math.min(V[ri][d]-median(neigh),V[ri][d]-median(col)+1.5));
      }}
    const s4=S.slice(0,4).flat().sort((a,b)=>b-a);
    const npos=s4.filter(v=>v>2.4).length;
    const obj=s4.slice(0,20).reduce((a,b)=>a+b,0)-2*Math.max(0,npos-22);
    return{obj,x0,cw,y0,rh,S};
  }
  let best=null;
  const consider=(x0,cw,y0,rh)=>{
    if(x0<0||cw<W*0.016||x0+31*cw>W*1.005||x0+31*cw<W*0.7||y0<0||y0+7*rh>H*1.03)return;
    const e=evaluate(x0,cw,y0,rh);if(!best||e.obj>best.obj)best=e;
  };
  if(override){best=evaluate(override.x0,override.cw,override.y0,override.rh);}
  else{
    for(let x0=W*0.115;x0<W*0.165;x0+=W*0.004)
     for(let cw=W*0.0245;cw<W*0.029;cw+=W*0.0007)
      for(let y0=yband-4;y0<yband+H*0.035;y0+=3)
       for(let rh=H*0.056;rh<H*0.076;rh+=2)consider(x0,cw,y0,rh);
    if(best){const b={...best};
      for(let x0=b.x0-W*0.004;x0<=b.x0+W*0.004;x0+=W*0.001)
       for(let cw=b.cw-W*0.0007;cw<=b.cw+W*0.0007;cw+=W*0.0002)
        for(let y0=b.y0-3;y0<=b.y0+3;y0+=1.5)
         for(let rh=b.rh-2;rh<=b.rh+2;rh+=1)consider(x0,cw,y0,rh);
    }
  }
  if(!best)return{error:'No se ha podido localizar la rejilla. Ajusta la rejilla a mano sobre la foto o sube el PDF.',geometry:defaultGeometry(W,H)};
  const posts=['GARITA','MOSTRADOR','SALA','RONDAS'],cands=[];
  for(let ri=0;ri<4;ri++)for(let d=0;d<31;d++){
    const score=best.S[ri][d];
    if(score>0.4||d<2)cands.push({post:posts[ri],day:d+1,score:Math.round(score*10)/10,uncertain:score<=2.4});
  }
  return{geometry:{x0:best.x0,cw:best.cw,y0:best.y0,rh:best.rh,slope,xref,W,H},candidates:cands,scores:best.S};
}
function validTimeRange(start,end){
  if(!/^\d{2}:\d{2}$/.test(start||'')||!/^\d{2}:\d{2}$/.test(end||''))return false;
  if(start==='00:00')return false;
  const h=hoursOf(start,end);return h>=2&&h<=16;
}
if(typeof document!=='undefined'){
const $=id=>document.getElementById(id);
const fmtDay=d=>d.toLocaleDateString('es-ES',{weekday:'long',day:'numeric',month:'long'});
function shiftText(parts){return parts.map(p=>p.post+' '+p.start+'–'+p.end).join(' + ');}
function restText(day,parts){
  return parts.map(p=>{const r=restTurn(day,p.post,p.start,p.end);
    if(!p.post||p.post==='PENDIENTE')return 'Puesto pendiente de asignar';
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
  const opts=['PENDIENTE',...POSTS].map(x=>'<option'+(x===p.post?' selected':'')+'>'+x+'</option>').join('');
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
function updateReviewTotals(){
  const rows=[...document.querySelectorAll('.review-part')];
  let days=new Set(),hrs=0,invalid=0;
  for(const cb of rows){
    const li=cb.closest('li'),st=li.querySelector('.review-start').value,en=li.querySelector('.review-end').value;
    const ok=validTimeRange(st,en);
    li.classList.toggle('invalid',cb.checked&&!ok);
    if(cb.checked&&ok){days.add(+cb.dataset.day);hrs+=hoursOf(st,en);}
    else if(cb.checked&&!ok)invalid++;
  }
  const el=$('review-totals');if(!el)return;
  const pend=rows.filter(cb=>cb.checked&&!cb.dataset.post).length;
  el.textContent='Seleccionado: '+days.size+' días · '+(Math.round(hrs*10)/10)+' horas'+
    (pend?' · '+pend+' tramo(s) sin puesto (se guardarán como PENDIENTE)':'')+
    (invalid?' · ⚠️ '+invalid+' tramo(s) con hora imposible (ej. 00:00): corrige la hora o desmárcalo, no se guardará así.':'');
}
function showReview(res,sourceLabel){
  const box=$('review');box.hidden=false;
  if(res.error){$('review-body').innerHTML='<p class="err">'+res.error+'</p>';$('review-confirm').hidden=true;pending=null;return;}
  pending=res;
  const mName=res.month?MONTHS[res.month-1]:MONTHS[view.getMonth()];
  const yr=res.year||view.getFullYear();
  let html='<p>'+sourceLabel+' · '+res.days.length+' días detectados. Desmarca lo que sobre; ⚠️ = dudoso, revísalo. Puedes corregir las horas.</p>';
  if(res.source==='orden')html+='<p><b>Orden de trabajo:</b> trae días y horarios exactos, pero no el puesto. Con radioscopia ya viene puesto: 12 horas = GARITA (día o noche) y 8 horas = MOSTRADOR. Sin radioscopia solo tienes que elegir SALA o RONDAS. Lo que dejes sin tocar se guarda como <b>PENDIENTE</b> y lo puedes completar luego tocando el día, o subiendo la foto/PDF del cuadrante por puestos del mismo mes.</p>';
  html+='<p id="review-totals"></p>';
  html+='<p class="row"><label>Mes <select id="review-month">'+MONTHS.map((mn,i)=>'<option value="'+(i+1)+'"'+(mn===mName?' selected':'')+'>'+mn+'</option>').join('')+'</select></label>'+
    '<label>Año <input id="review-year" type="number" value="'+yr+'" style="width:6em"></label></p><ul class="review-list">';
  for(const d of res.days)for(const part of d.parts){
    const bad=!validTimeRange(part.start,part.end);
    const postBtns=res.source==='orden'
      ?'<span class="post-btns">'+(part.choices||POSTS).map(x=>'<button type="button" class="post-btn'+(x===part.post?' sel':'')+'" data-post-btn="'+x+'">'+x+'</button>').join('')+'</span>'
      :part.post;
    html+='<li'+(bad?' class="invalid"':'')+'><label><input type="checkbox" class="review-part" checked data-day="'+d.day+'" data-post="'+(part.post||'')+'"> <b>Día '+d.day+'</b>: </label>'+postBtns+' '+
      '<input type="time" class="review-start" value="'+part.start+'">–<input type="time" class="review-end" value="'+part.end+'">'+
      ((part.uncertain||bad)?' ⚠️':'')+'</li>';
  }
  html+='</ul><p class="err" id="review-error"></p>';
  $('review-body').innerHTML=html;$('review-confirm').hidden=false;
  box.querySelectorAll('.review-part,.review-start,.review-end').forEach(el=>el.addEventListener('input',updateReviewTotals));
  box.querySelectorAll('.post-btn').forEach(btn=>btn.onclick=()=>{
    const li=btn.closest('li');
    li.querySelectorAll('.post-btn').forEach(b=>b.classList.toggle('sel',b===btn));
    li.querySelector('.review-part').dataset.post=btn.dataset.postBtn;
    try{localStorage.setItem('maz-ultimo-puesto',btn.dataset.postBtn);}catch(e){}
    updateReviewTotals();
  });
  updateReviewTotals();
  box.scrollIntoView({behavior:'smooth'});
}
function wireImport(){
  $('review-confirm').onclick=()=>{
    if(!pending)return;
    const m=+$('review-month').value,y=+$('review-year').value||view.getFullYear();
    const k=y+'-'+String(m).padStart(2,'0');
    const checked=[...document.querySelectorAll('.review-part:checked')];
    const bad=checked.filter(cb=>{const li=cb.closest('li');
      return !validTimeRange(li.querySelector('.review-start').value,li.querySelector('.review-end').value);});
    if(bad.length){$('review-error').textContent='⚠️ Hay '+bad.length+' tramo(s) con hora imposible (ej. inicio 00:00). Corrige la hora o desmárcalo antes de guardar.';
      updateReviewTotals();bad[0].closest('li').scrollIntoView({behavior:'smooth',block:'center'});return;}
    if(!checked.length){$('review-error').textContent='No hay ningún día seleccionado.';return;}
    const imported={};
    checked.forEach(cb=>{
      const li=cb.closest('li'),day=+cb.dataset.day;
      imported[day]=imported[day]||{day,parts:[]};
      imported[day].parts.push({post:cb.dataset.post||'PENDIENTE',start:li.querySelector('.review-start').value,end:li.querySelector('.review-end').value});
    });
    state.months[k]=mergeImportedMonth(state.months[k],Object.values(imported));
    view=new Date(y,m-1,1);save();pending=null;$('review').hidden=true;render();
    $('import-status').textContent='✅ Cuadrante guardado en tu móvil.';
  };
  $('review-cancel').onclick=()=>{pending=null;$('review').hidden=true;};
  $('file-input').addEventListener('change',async e=>{
    const f=e.target.files[0];if(!f)return;
    $('import-status').textContent='Leyendo '+f.name+'…';
    try{
      if(f.type==='application/pdf'||/\.pdf$/i.test(f.name))showReview(await readPDF(f),'PDF leído');
      else await preparePhotoAlign(f);
      $('import-status').textContent='';
    }catch(err){$('import-status').textContent='❌ '+err.message;}
    e.target.value='';
  });
  wireAlign();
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
let alignState=null;
async function preparePhotoAlign(file){
  const url=URL.createObjectURL(file);
  const img=new Image();await new Promise((res,rej)=>{img.onload=res;img.onerror=rej;img.src=url;});
  const W=Math.min(1600,img.naturalWidth),H=Math.round(W*img.naturalHeight/img.naturalWidth);
  const cv=document.createElement('canvas');cv.width=W;cv.height=H;
  const ctx=cv.getContext('2d');ctx.drawImage(img,0,0,W,H);
  $('import-status').textContent='Buscando la rejilla de la tabla…';
  await new Promise(r=>setTimeout(r,30));
  const data=ctx.getImageData(0,0,W,H).data;
  const det=detectGrid(data,W,H);
  alignState={img,url,W,H,data,geom:det.geometry||defaultGeometry(W,H)};
  $('align-img').src=url;
  $('align').hidden=false;$('review').hidden=true;
  $('import-status').textContent=det.error?('⚠️ '+det.error):'Rejilla detectada. Comprueba que encaja y pulsa «Leer con esta rejilla».';
  syncAlignUI();
  $('align').scrollIntoView({behavior:'smooth'});
}
function syncAlignUI(){
  if(!alignState)return;const g=alignState.geom,W=alignState.W,H=alignState.H;
  $('align-x').value=g.x0/W*100;$('align-y').value=g.y0/H*100;
  $('align-w').value=31*g.cw/W*100;$('align-h').value=7*g.rh/H*100;
  $('align-slope').value=Math.atan(g.slope||0)*180/Math.PI;
  drawAlign();
}
function drawAlign(){
  if(!alignState)return;const g=alignState.geom,W=alignState.W,H=alignState.H;
  const wrap=$('align-wrap'),cv=$('align-canvas');
  const dw=wrap.clientWidth,dh=wrap.clientHeight;if(!dw||!dh)return;
  const dpr=window.devicePixelRatio||1;cv.width=dw*dpr;cv.height=dh*dpr;
  const c=cv.getContext('2d');c.scale(dpr,dpr);c.clearRect(0,0,dw,dh);
  const X=x=>x/W*dw,Y=(x,y)=>(y+(g.slope||0)*(x-g.xref))/H*dh;
  c.fillStyle='rgba(212,175,55,0.13)';
  c.beginPath();
  c.moveTo(X(g.x0),Y(g.x0,g.y0));c.lineTo(X(g.x0+31*g.cw),Y(g.x0+31*g.cw,g.y0));
  c.lineTo(X(g.x0+31*g.cw),Y(g.x0+31*g.cw,g.y0+4*g.rh));c.lineTo(X(g.x0),Y(g.x0,g.y0+4*g.rh));
  c.closePath();c.fill();
  c.strokeStyle='rgba(255,60,60,0.95)';c.lineWidth=1.4;
  for(let d=0;d<=31;d++){const x=g.x0+d*g.cw;
    c.beginPath();c.moveTo(X(x),Y(x,g.y0));c.lineTo(X(x),Y(x,g.y0+7*g.rh));c.stroke();}
  const labels=['GARITA','MOSTRADOR','SALA','RONDAS'];
  c.font='bold 10px system-ui';c.fillStyle='#ff3c3c';
  for(let r=0;r<=7;r++){const y=g.y0+r*g.rh;
    c.lineWidth=r<=4?1.8:1;c.strokeStyle=r<=4?'rgba(255,60,60,0.95)':'rgba(255,60,60,0.45)';
    c.beginPath();c.moveTo(X(g.x0),Y(g.x0,y));c.lineTo(X(g.x0+31*g.cw),Y(g.x0+31*g.cw,y));c.stroke();
    if(r<4)c.fillText(labels[r],Math.max(2,X(g.x0)-62),Y(g.x0,y+g.rh/2)+3);}
  c.fillStyle='#fff';
  for(let d=0;d<31;d+=1){const x=g.x0+(d+0.5)*g.cw;
    c.fillText(String(d+1),X(x)-4,Y(x,g.y0)-3);}
  const corners={nw:[g.x0,g.y0],ne:[g.x0+31*g.cw,g.y0],sw:[g.x0,g.y0+7*g.rh],se:[g.x0+31*g.cw,g.y0+7*g.rh]};
  document.querySelectorAll('.handle').forEach(h=>{
    const[x,y]=corners[h.dataset.h];
    h.style.left=X(x)+'px';h.style.top=Y(x,y)+'px';});
}
function wireAlign(){
  const fromSliders=()=>{if(!alignState)return;const g=alignState.geom,W=alignState.W,H=alignState.H;
    g.x0=+$('align-x').value/100*W;g.y0=+$('align-y').value/100*H;
    g.cw=+$('align-w').value/100*W/31;g.rh=+$('align-h').value/100*H/7;
    g.slope=Math.tan(+$('align-slope').value*Math.PI/180);g.xref=g.x0;
    drawAlign();};
  ['align-x','align-y','align-w','align-h','align-slope'].forEach(id=>$(id).addEventListener('input',fromSliders));
  window.addEventListener('resize',drawAlign);
  const wrap=$('align-wrap');let drag=null;
  wrap.addEventListener('pointerdown',e=>{
    if(!alignState)return;
    const r=wrap.getBoundingClientRect();
    drag={h:e.target.classList.contains('handle')?e.target.dataset.h:'move',
      px:e.clientX,py:e.clientY,geom:{...alignState.geom},rw:r.width,rhPx:r.height};
    wrap.setPointerCapture(e.pointerId);e.preventDefault();
  });
  wrap.addEventListener('pointermove',e=>{
    if(!drag||!alignState)return;const g=alignState.geom,o=drag.geom;
    const dx=(e.clientX-drag.px)/drag.rw*alignState.W,dy=(e.clientY-drag.py)/drag.rhPx*alignState.H;
    const right=o.x0+31*o.cw,bottom=o.y0+7*o.rh;
    if(drag.h==='move'){g.x0=o.x0+dx;g.y0=o.y0+dy;}
    else{
      if(drag.h.includes('w')){g.x0=o.x0+dx;g.cw=(right-g.x0)/31;}
      if(drag.h.includes('e')){g.cw=(right+dx-o.x0)/31;}
      if(drag.h.includes('n')){g.y0=o.y0+dy;g.rh=(bottom-g.y0)/7;}
      if(drag.h.includes('s')){g.rh=(bottom+dy-o.y0)/7;}
    }
    g.cw=Math.max(alignState.W*0.012,g.cw);g.rh=Math.max(alignState.H*0.02,g.rh);
    g.xref=g.x0;syncAlignUI();
  });
  const end=()=>{drag=null;};
  wrap.addEventListener('pointerup',end);wrap.addEventListener('pointercancel',end);
  $('align-cancel').onclick=()=>{$('align').hidden=true;
    if(alignState)URL.revokeObjectURL(alignState.url);alignState=null;$('import-status').textContent='';};
  $('align-read').onclick=async()=>{
    if(!alignState)return;
    $('align-read').disabled=true;
    try{showReview(await ocrPhoto(),'Foto leída');$('align').hidden=true;}
    catch(err){$('import-status').textContent='❌ '+err.message;}
    $('align-read').disabled=false;
  };
}
async function ocrPhoto(){
  const{img,W,H,data,geom}=alignState;
  const det=detectGrid(data,W,H,geom);
  const g=det.geometry,scale=img.naturalWidth/W;
  const byDay={};let worker=null;
  if(window.Tesseract&&det.candidates.length<=50){try{worker=await Tesseract.createWorker('eng');await worker.setParameters({tessedit_char_whitelist:'0123456789:.',tessedit_pageseg_mode:'6'});}catch(e){}}
  for(const c of det.candidates){
    let start=DEFAULT_TIMES[c.post][0],end=DEFAULT_TIMES[c.post][1],ocr=false,invalid=false;
    if(worker){
      try{
        $('import-status').textContent='Leyendo horas de '+c.post+' día '+c.day+'…';
        const ri=['GARITA','MOSTRADOR','SALA','RONDAS'].indexOf(c.post);
        const cx=(g.x0+(c.day-1)*g.cw)*scale,cy=(g.y0+ri*g.rh+g.slope*((g.x0+(c.day-1)*g.cw)-g.xref))*scale;
        const cell=document.createElement('canvas');
        cell.width=Math.round(g.cw*scale*3);cell.height=Math.round(g.rh*scale*3);
        const cctx=cell.getContext('2d');cctx.filter='grayscale(1) contrast(1.4)';
        cctx.drawImage(img,cx,cy,g.cw*scale,g.rh*scale,0,0,cell.width,cell.height);
        const{data:ocrData}=await worker.recognize(cell);
        let raw=[...(ocrData.text||'').matchAll(/(\d{1,2})[:.](\d{2})/g)];
        if(raw.length<2){const loose=[...(ocrData.text||'').matchAll(/(?<![\d:.])(\d{1,2})(\d{2})(?![\d])/g)];
          if(loose.length>raw.length)raw=loose;}
        const times=raw
          .map(m=>[+m[1],+m[2]]).filter(t=>t[0]<24&&t[1]<60)
          .map(t=>{let hh=t[0],mm=t[1]<15?0:t[1]<45?30:0;if(t[1]>=45)hh=(hh+1)%24;
            return String(hh).padStart(2,'0')+':'+String(mm).padStart(2,'0');});
        if(times.length>=2){start=times[0];end=times[times.length-1];ocr=true;}
        else if(times.length===1){ocr=true;
          if(times[0]===DEFAULT_TIMES[c.post][1])start=DEFAULT_TIMES[c.post][0];
          else start=times[0];}
        if(ocr&&start!=='00:00'&&Math.abs(+start.slice(0,2)- +DEFAULT_TIMES[c.post][0].slice(0,2))<=1&&start.slice(3)==='00'&&end===DEFAULT_TIMES[c.post][1])start=DEFAULT_TIMES[c.post][0];
        if(ocr&&!validTimeRange(start,end))invalid=true;
      }catch(e){}
    }
    if(worker&&!ocr&&c.uncertain)continue; // dudoso sin horas = falso positivo; fuerte sin OCR se queda ⚠️
    (byDay[c.day]=byDay[c.day]||[]).push({post:c.post,start,end,uncertain:c.uncertain||invalid||(worker&&!ocr),score:c.score});
  }
  if(worker)await worker.terminate();
  $('import-status').textContent='';
  const days=Object.keys(byDay).map(Number).sort((x,y)=>x-y)
    .map(day=>({day,parts:byDay[day].sort((x,y)=>x.start.localeCompare(y.start))}));
  if(!days.length)return{error:'No se detectó ningún servicio con esa rejilla. Reajústala sobre la tabla o sube el PDF.'};
  return{month:null,year:null,days,photo:true};
}
document.addEventListener('DOMContentLoaded',()=>{wireEditor();wireImport();render();
  if('serviceWorker'in navigator)navigator.serviceWorker.register('sw.js').catch(()=>{});
});
}
if(typeof module!=='undefined')module.exports={parseItems,parseWorkOrder,isWorkOrder,mergeImportedMonth,restTurn,todayStatus,NIGHT_TABLE,DAY_TABLE,detectGrid,defaultGeometry,validTimeRange};
