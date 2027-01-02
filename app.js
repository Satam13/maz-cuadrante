'use strict';
/* Vigía — PWA autónoma. Datos en localStorage de cada móvil. */
/* Versión de prueba: para alargar la caducidad, cambiar SOLO esta fecha
   (inclusive: la app funciona todo el día 30/04/2027 y bloquea el 01/05/2027). */
const TRIAL_EXPIRES='2027-04-30';
const TRIAL_CONTACT='manuelarandazamora@gmail.com';
function trialStatus(now){
  const today=now?new Date(now):new Date();
  const expiry=new Date(TRIAL_EXPIRES+'T23:59:59');
  const[y,m,d]=TRIAL_EXPIRES.split('-');
  return{expired:today>expiry,expires:TRIAL_EXPIRES,expiresLabel:d+'/'+m+'/'+y,contact:TRIAL_CONTACT};
}
const POSTS=['GARITA','MOSTRADOR','SALA','RONDAS'];
const DAY_TABLE=[['SALA','MOSTRADOR','RONDAS','GARITA'],['GARITA','SALA','MOSTRADOR','RONDAS'],['RONDAS','GARITA','SALA','MOSTRADOR'],['MOSTRADOR','RONDAS','GARITA','SALA']];
const G='GARITA',S='SALA',R='RONDAS';
const NIGHT_TABLE={1:[G,S,R],2:[R,G,S],3:[S,R,G],4:[G,S,R],5:[R,G,S],6:[S,R,G],7:[G,S,R],8:[R,G,S],9:[S,R,G],10:[G,S,R],11:[R,G,S],12:[S,R,G],13:[G,S,R],14:[R,G,S],15:[S,R,G],16:[G,S,R],17:[R,G,S],18:[S,R,G],19:[G,S,R],20:[R,G,S],21:[S,R,G],22:[G,S,R],23:[S,R,G],24:[G,S,R],25:[R,G,S],26:[S,R,G],27:[G,S,R],28:[R,G,S],29:[G,S,R],30:[R,G,S],31:[S,R,G]};
const MONTHS=['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];

/* ---------- Puestos personalizables (2-1-2027) ----------
   El puesto interno (GARITA/MOSTRADOR/SALA/RONDAS/PENDIENTE) manda en
   descansos, colores y nómina; el nombre visible lo elige el usuario
   para su servicio y queda guardado en su móvil. Sin configurar nada,
   se ven los nombres de siempre. */
const POST_KEYS=['GARITA','MOSTRADOR','SALA','RONDAS','PENDIENTE'];
const POST_NAMES_DEFAULT={GARITA:'GARITA',MOSTRADOR:'MOSTRADOR',SALA:'SALA',RONDAS:'RONDAS',PENDIENTE:'PENDIENTE'};
function normalizePostNames(saved){
  const out={...POST_NAMES_DEFAULT};
  if(saved&&typeof saved==='object')for(const k of POST_KEYS){
    const v=typeof saved[k]==='string'?saved[k].trim().slice(0,24):'';
    if(v)out[k]=v;
  }
  return out;
}
function postLabel(post,names){
  const n=normalizePostNames(names);
  return n[post]||post||n.PENDIENTE;
}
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
/* ---------- Pluses desde la descripción «SERVICIO-PRODUCTO» (2-1-2027) ----------
   La columna identifica el producto que Securitas factura al cliente y los
   pluses que genera el turno: «Vigilante con arma» = peligrosidad con arma,
   «Radioscopia Básica» = plus de radioscopia por hora de ese turno.
   Diccionario SOLO con pluses con precio ya verificado en las tablas de la
   app (peligrosidad con arma, radioscopia, responsable de equipo art. 43.d).
   Variantes sin precio verificado (explosivos, guía canino, escolta, CRA…)
   NO se inventan: quedan como descripción no reconocida y el usuario indica
   en la revisión qué plus lleva; su elección se guarda en el móvil
   (maz-plus-descripciones-v1) para próximas importaciones. */
const PLUS_LABEL={arma:'con arma',radioscopia:'radioscopia',responsable:'responsable de equipo'};
const PLUS_KNOWN_WORDS=new Set(('BANCA VIG VIGILANTE VIGILANCIA ESTATICA ESTATICO DINAMICA DINAMICO SEGURIDAD SERVICIO '+
  'CON SIN ARMA ARMADO DESARMADO RADIOSCOPIA ESCANER SCANNER RAYOS BASICA BASICO BASI AVANZADA AVANZADO '+
  'RESPONSABLE JEFE EQUIPO DE LA EL LOS LAS Y EN A POR PARA DEL AL BASIC FORMACION HORAS TIRO EJERCICIO').split(' '));
function plusDescKey(desc){ // clave estable: sin código de producto ni acentos
  return norm(desc||'').replace(/^\d[\d/]*\s+/,'').replace(/\s+/g,' ').trim();
}
function detectPluses(desc,savedMap){
  const key=plusDescKey(desc);
  if(!key)return null;
  if(savedMap&&savedMap[key])return{pluses:{arma:!!savedMap[key].arma,
    radioscopia:!!savedMap[key].radioscopia,responsable:!!savedMap[key].responsable},
    unknown:[],saved:true};
  const n=' '+key+' ';
  const pluses={
    arma:(/\bCON ARMA\b|\bARMADO\b|\bTIRO\b/.test(n))&&!/\bSIN ARMA\b/.test(n),
    radioscopia:/RADIOSCOPIA|ESCANER|SCANNER|RAYOS X/.test(n),
    responsable:/RESPONSABLE DE EQUIPO|JEFE DE EQUIPO/.test(n)
  };
  const unknown=[...new Set(key.split(/[^A-Z0-9]+/).filter(w=>
    w.length>2&&!/^\d+$/.test(w)&&!PLUS_KNOWN_WORDS.has(w)))];
  return{pluses,unknown,saved:false};
}
function parseWorkOrder(items,savedPlusMap){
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
  // Columnas de la cabecera para aislar la descripción SERVICIO-PRODUCTO
  // (sin arrastrar centro de trabajo/dirección a la detección de pluses)
  let descColX=null,centroColX=null;
  for(const it of its){
    if(/SERVICIO\s*-?\s*PRODUCTO/.test(it.n)&&descColX==null)descColX=it.x;
    if(/^CENTRO\b/.test(it.n)&&centroColX==null)centroColX=it.x;
  }
  const found={};
  for(const row of rows){
    const text=row.items.sort((a,b)=>a.x-b.x).map(i=>i.n).join(' ');
    // Ausencias: «2 VACACIONES Vacaciones 0,00»,
    // «12 00:00-23:59 ABSENTISMO Permiso Retribuido (...) 0,00», baja/IT propia.
    // OJO: «Permiso Retribuido (Enfermedad Familiar)» es permiso, NO baja.
    const am=text.match(/^(\*)?\s*(\d{1,2})\s+(?:\d{1,2}:\d{2}\s*-\s*\d{1,2}:\d{2}\s+)?(VACACIONES|ABSENTISMO|PERMISO|AUSENCIA|BAJA|INCAPACIDAD|PR)\b(.*)$/);
    if(am&&+am[2]>=1&&+am[2]<=31){
      let tipo=null;
      if(am[3]==='VACACIONES')tipo='vac';
      else if(/PERMISO\s+RETRIBUIDO|AUSENCIA\s+JUSTIFICADA/.test(text)||am[3]==='PERMISO'||am[3]==='PR')tipo='permiso';
      else if(am[3]==='BAJA'||am[3]==='INCAPACIDAD'||/\bBAJA\b|INCAPACIDAD|\bIT\b|ENFERMEDAD/.test(am[4]||''))tipo='baja';
      if(tipo){const e=found[+am[2]]=found[+am[2]]||{parts:[]};e.festivo=!!am[1];e.tipo=tipo;continue;}
    }
    const m=text.match(/^(\*)?\s*(\d{1,2})\s+(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})\s+SERVICIO\b/);
    if(!m)continue;
    const day=+m[2];if(day<1||day>31)continue;
    // Asterisco a la izquierda del día = festivo/fin de semana con plus (fuente autoritativa)
    const festivo=!!m[1];
    const start=m[3].padStart(5,'0'),end=m[4].padStart(5,'0');
    // Descripción SERVICIO-PRODUCTO de esta línea (columna de la cabecera;
    // sin cabecera legible, lo que sigue a SERVICIO en la fila)
    let desc='';
    if(descColX!=null){
      desc=row.items.filter(i=>i.x>=descColX-5&&(centroColX==null||i.x<centroColX-5))
        .map(i=>i.text).join(' ').replace(/\s+/g,' ').trim();
    }
    if(!desc){
      const dm=text.match(/\bSERVICIO\b\s+(.+?)(?:\s+\d{1,3}[.,]\d{2})?$/);
      desc=dm?dm[1].trim().split(/\s+/).slice(0,8).join(' '):'';
    }
    const det=detectPluses(desc,savedPlusMap);
    const radio=det?det.pluses.radioscopia:/RADIOSCOPIA/.test(text);
    let suggested=null,choices=null;
    const dur=hoursOf(start,end);
    if(radio&&dur===12)suggested='GARITA';
    else if(radio&&dur===8)suggested='MOSTRADOR';
    else if(!radio)choices=['SALA','RONDAS'];
    const entry=found[day]=found[day]||{festivo,parts:[]};
    entry.festivo=festivo;delete entry.tipo;
    const part={post:suggested,start,end,pending:!suggested,choices,radio};
    if(desc&&det){part.desc=desc;part.pluses=det.pluses;
      if(det.unknown.length)part.unknown=det.unknown;
      if(det.saved)part.plusSaved=true;}
    entry.parts.push(part);
  }
  const days=Object.keys(found).map(Number).sort((a,b)=>a-b)
    .map(day=>({day,festivo:found[day].festivo,tipo:found[day].tipo||null,parts:found[day].parts.sort((a,b)=>a.start.localeCompare(b.start))}));
  if(!days.length)return{error:'Es una orden de trabajo pero no se han leído días de servicio ni ausencias.'};
  return{month,year,days,source:'orden',needsPost:true};
}
function isWorkOrder(items){
  const j=items.map(i=>norm(i.text)).join(' ');
  return (/ORDEN\s+TRABAJO/.test(j)||(/\bDIA\b/.test(j)&&/HORARIO/.test(j)&&/SITUACION/.test(j)))
    &&(/SERVICIO/.test(j)||/VACACIONES|ABSENTISMO/.test(j))&&(/LIBRE/.test(j)||/VACACIONES|ABSENTISMO/.test(j));
}
function mergeImportedMonth(existing,importedDays){
  const out={days:{}};
  const src=(existing&&existing.days)||{};
  for(const d in src){out.days[d]={parts:(src[d].parts||[]).map(p=>({...p}))};
    if(src[d].festivo!=null)out.days[d].festivo=src[d].festivo;
    if(src[d].tipo)out.days[d].tipo=src[d].tipo;}
  for(const d of importedDays){
    if(d.tipo&&!(d.parts&&d.parts.length)){ // ausencia detectada manda sobre servicio previo
      out.days[d.day]={parts:[],tipo:d.tipo};
      if(d.festivo!=null)out.days[d.day].festivo=d.festivo;continue;}
    const cur=out.days[d.day]&&out.days[d.day].parts.length?out.days[d.day].parts:null;
    if(!cur){out.days[d.day]={parts:d.parts.map(p=>{const q={post:p.post||'PENDIENTE',start:p.start,end:p.end};
        if(p.desc)q.desc=p.desc;if(p.pluses)q.pluses={...p.pluses};return q;})};
      if(d.festivo!=null)out.days[d.day].festivo=d.festivo;continue;}
    const merged=d.parts.map(p=>{
      const match=cur.find(q=>q.start===p.start)||cur.find(q=>q.end===p.end);
      const post=(p.post&&p.post!=='PENDIENTE')?p.post:(match&&match.post?match.post:'PENDIENTE');
      const q={post,start:p.start,end:p.end};
      // Pluses leídos de la orden mandan; importación sin descripción
      // (cuadrante PDF) no borra los ya guardados de ese tramo
      const desc=p.desc||(match&&match.desc),pluses=p.pluses||(match&&match.pluses);
      if(desc)q.desc=desc;if(pluses)q.pluses={...pluses};
      return q;
    });
    // Conservar tramos existentes que la importación no trae (no perder horarios)
    for(const q of cur)if(!merged.some(p=>p.start===q.start&&p.end===q.end))merged.push({...q});
    const prevFestivo=out.days[d.day].festivo;
    out.days[d.day]={parts:merged.sort((a,b)=>a.start.localeCompare(b.start))};
    // Asterisco de la orden manda; importación sin asterisco (cuadrante PDF) no borra el dato
    if(d.festivo!=null)out.days[d.day].festivo=d.festivo;
    else if(prevFestivo!=null)out.days[d.day].festivo=prevFestivo;
  }
  return out;
}
function parseItems(items,savedPlusMap){
  if(isWorkOrder(items))return parseWorkOrder(items,savedPlusMap);
  const its=items.map(i=>({text:String(i.text),n:norm(i.text),x:i.x,y:i.y})).filter(i=>i.n);
  // Mes/año
  let month=null,year=null;
  const joined=its.map(i=>i.n).join(' ');
  const mm=joined.match(new RegExp('('+MONTHS.join('|')+')\\D{0,3}(20\\d\\d)','i'));
  if(mm){month=MONTHS.indexOf(mm[1].toLowerCase())+1;year=+mm[2];}
  // Filas por etiqueta
  const rowDefs=[['GARITA',/GARITA/],['MOSTRADOR',/MOSTRADOR/],['SALA',/SALA/],['RONDAS',/RONDAS/],['_TIRO',/TIRO/],['_FORM',/FORMACION/],['_VAC',/VACACIONES/],['_PERM',/PERMISO|AUSENCIA JUSTIFICADA/],['_BAJA',/BAJA|INCAPACIDAD/]];
  const rows=[];
  for(const[post,re]of rowDefs){
    const hits=its.filter(i=>re.test(i.n)&&!/DESCANSO/.test(i.n));
    if(hits.length){const h=hits.sort((a,b)=>a.x-b.x)[0];rows.push({post,y:h.y,x:h.x});}
  }
  // Etiqueta combinada tipo «BAJA/VACACIONES»: una sola fila, no se puede separar
  for(let i=rows.length-1;i>0;i--)if(Math.abs(rows[i].y-rows[i-1].y)<=2.5&&rows[i].post.startsWith('_')&&rows[i-1].post.startsWith('_'))rows.splice(i-1,1);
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
  if(dayCols.length<20)return{error:'No se ha podido leer la fila de días (1-31). Revisa que sea el PDF del cuadrante por puestos.'};
  const colW=dayCols.length>1?(dayCols[dayCols.length-1].x-dayCols[0].x)/(dayCols.length-1):20;
  // Bandas de fila: entre etiquetas
  const bands=rows.map((r,i)=>({post:r.post,y0:i===0?topY-(rows[1]? (rows[1].y-topY)/2:40):(rows[i-1].y+r.y)/2,y1:i===rows.length-1?r.y+((rows[i-1]?r.y-rows[i-1].y:80)): (r.y+rows[i+1].y)/2}));
  // Horas
  const times=its.filter(i=>/^\d{1,2}[:.]\d{2}$/.test(i.n.replace(/\s/g,'')));
  const found={}; // day -> [{post,start,end}]
  const byCell={};
  for(const t of times){
    let band=bands.find(b=>t.y>=b.y0&&t.y<b.y1);
    if(!band||(band.post.startsWith('_')&&band.post!=='_FORM'))continue;
    if(band.post==='_FORM')band={...band,post:'SALA'}; // formación: horas sin radioscopia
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
  // Filas VACACIONES/PERMISO/BAJA del cuadrante: celdas marcadas (X, horas o número)
  const absences={};
  for(const band of bands){
    if(!['_VAC','_PERM','_BAJA'].includes(band.post))continue;
    const tipo=band.post==='_VAC'?'vac':band.post==='_PERM'?'permiso':'baja';
    for(const it of its){
      if(it.y<band.y0||it.y>=band.y1)continue;
      if(!/^(X|✓|\d{1,2}([:.]\d{2})?)$/.test(it.n.replace(/\s/g,'')))continue;
      if(/^0+([:.]0+)?$/.test(it.n.replace(/\s/g,'')))continue; // 0:00 de la fila de totales no es ausencia
      let best=null,bd=1e9;
      for(const d of dayCols){const dd=Math.abs(d.x-it.x);if(dd<bd){bd=dd;best=d;}}
      if(!best||bd>colW*0.9)continue;
      if(!found[+best.n])absences[+best.n]=tipo;
    }
  }
  // Celdas «PR» dentro de las filas de puesto (cuadrante rectificado del
  // servicio): SOLO esos días marcados cuentan como permiso retribuido,
  // no se inventan días seguidos ni intermedios.
  for(const it of its){
    if(it.n!=='PR')continue;
    let best=null,bd=1e9;
    for(const d of dayCols){const dd=Math.abs(d.x-it.x);if(dd<bd){bd=dd;best=d;}}
    if(!best||bd>colW*0.9)continue;
    if(!found[+best.n])absences[+best.n]='permiso';
  }
  const allDays=[...new Set([...Object.keys(found),...Object.keys(absences)].map(Number))].sort((a,b)=>a-b);
  const days=allDays.map(day=>{
    const parts=(found[day]||[]).sort((a,b)=>a.start.localeCompare(b.start));
    return{day,tipo:parts.length?null:(absences[day]||null),parts};
  });
  if(!days.length)return{error:'Se leyeron los puestos pero ninguna hora. Revisa el archivo o mete los días a mano.'};
  return{month,year,days};
}

/* ---------- PDF con varios meses (orden histórica / cuadrante multipágina) ----------
   Solo se actúa si se detecta MÁS DE UN mes distinto en el PDF: entonces se
   muestra selector de mes(es) y revisión por cada mes elegido. Con un solo
   mes (aunque ocupe varias páginas) el flujo es el de siempre, sin selector. */
function monthSummary(res){
  const svc=(res.days||[]).filter(d=>d.parts&&d.parts.length);
  const hours=svc.reduce((a,d)=>a+d.parts.reduce((b,p)=>b+hoursOf(p.start,p.end),0),0);
  const abs={vac:0,permiso:0,baja:0};
  for(const d of res.days||[])if(d.tipo&&abs[d.tipo]!=null)abs[d.tipo]++;
  return{serviceDays:svc.length,hours:Math.round(hours*10)/10,abs};
}
function mergeMonthResults(a,b){ // mismo mes partido en varias páginas
  const byDay={};
  for(const res of[a,b])for(const d of res.days||[]){
    const cur=byDay[d.day]=byDay[d.day]||{day:d.day,parts:[]};
    if(d.festivo!=null)cur.festivo=d.festivo;
    if(d.tipo&&!(d.parts&&d.parts.length)){cur.tipo=d.tipo;cur.parts=[];continue;}
    if(d.parts&&d.parts.length)delete cur.tipo;
    for(const p of d.parts||[])
      if(!cur.parts.some(q=>q.start===p.start&&q.end===p.end&&(q.post||null)===(p.post||null)))cur.parts.push({...p});
  }
  const days=Object.values(byDay).sort((x,y)=>x.day-y.day);
  days.forEach(d=>d.parts.sort((x,y)=>x.start.localeCompare(y.start)));
  return{month:a.month,year:a.year,days,source:a.source||b.source,needsPost:a.needsPost||b.needsPost};
}
function parsePDFPages(pagesItems,savedPlusMap){
  const results=[];
  (pagesItems||[]).forEach((items,i)=>{
    if(!items||!items.length)return;
    const res=parseItems(items,savedPlusMap);
    if(res&&!res.error&&res.days&&res.days.length)results.push({...res,page:i+1});
  });
  if(!results.length){
    // Sin ningún mes legible: error del flujo normal sobre todo el PDF
    const all=(pagesItems||[]).flat();
    return all.length?parseItems(all,savedPlusMap):{error:'El PDF no trae texto legible.'};
  }
  const groups=new Map();
  for(const res of results){
    const k=(res.month&&res.year)?res.year+'-'+res.month:'pagina-'+res.page;
    groups.set(k,groups.has(k)?mergeMonthResults(groups.get(k),res):res);
  }
  const months=[...groups.values()].sort((a,b)=>
    ((a.year||9999)*100+(a.month||99))-((b.year||9999)*100+(b.month||99))||(a.page||0)-(b.page||0));
  if(months.length===1)return months[0]; // un solo mes: sin selector, como siempre
  return{multi:true,months};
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
  if(t&&t.parts&&t.parts.length)return{kind:'work',parts:t.parts};
  if(t&&t.tipo)return{kind:'absence',tipo:t.tipo};
  return{kind:'free'};
}

const TIPO_LABEL={vac:'VACACIONES',permiso:'PERMISO RETRIBUIDO',baja:'BAJA'};
const TIPO_SHORT={vac:'VAC',permiso:'PERM',baja:'BAJA'};
function absenceCounts(days){const c={vac:0,permiso:0,baja:0};
  for(const d in (days||{}))if(days[d].tipo&&c[days[d].tipo]!=null)c[days[d].tipo]++;
  return c;}

/* ---------- Compartir cuadrante: imagen PNG limpia del mes ---------- */
const SHARE_COLORS={
  GARITA:{bg:'#dbeafe',border:'#2563eb',text:'#1e3a8a'},
  MOSTRADOR:{bg:'#ffedd5',border:'#ea580c',text:'#7c2d12'},
  SALA:{bg:'#fbcfe8',border:'#be185d',text:'#500724'},
  RONDAS:{bg:'#f3e8ff',border:'#9333ea',text:'#581c87'},
  PENDIENTE:{bg:'#e5e7eb',border:'#6b7280',text:'#374151'},
  LIBRE:{bg:'#f0fdf4',border:'#86efac',text:'#166534'},
  VAC:{bg:'#ccfbf1',border:'#0d9488',text:'#134e4a'},
  PERM:{bg:'#fef3c7',border:'#d97706',text:'#78350f'},
  BAJA:{bg:'#fee2e2',border:'#dc2626',text:'#7f1d1d'}
};
function buildShareModel(year,month,days,postNames){ // month 1-12
  const names=normalizePostNames(postNames);
  const ndays=new Date(year,month,0).getDate();
  const startDow=(new Date(year,month-1,1).getDay()+6)%7; // lunes=0
  const cells=[];let svc=0,hrs=0;const free=[];
  for(let d=1;d<=ndays;d++){
    const e=(days||{})[d]||(days||{})[String(d)];
    const date=new Date(year,month-1,d);
    const festivo=e&&e.festivo!=null?!!e.festivo:isFestiveDate(date);
    let kind='LIBRE',lines=[];
    if(e&&e.parts&&e.parts.length){
      svc++;hrs+=e.parts.reduce((a,p)=>a+hoursOf(p.start,p.end),0);
      kind=e.parts.length===1?(SHARE_COLORS[e.parts[0].post]?e.parts[0].post:'PENDIENTE'):'SALA';
      lines=e.parts.map(p=>({post:postLabel(p.post||'PENDIENTE',names),color:p.post||'PENDIENTE',time:p.start+'–'+p.end}));
    }else if(e&&e.tipo){
      kind=TIPO_SHORT[e.tipo]||'BAJA';
      lines=[{post:TIPO_LABEL[e.tipo]||kind,time:''}];
    }else free.push(d);
    cells.push({day:d,dow:(startDow+d-1)%7,festivo,kind,lines});
  }
  const rows=Math.ceil((startDow+ndays)/7);
  const title=MONTHS[month-1][0].toUpperCase()+MONTHS[month-1].slice(1)+' '+year;
  const ac=absenceCounts(days);
  const absTxt=[ac.vac?ac.vac+' vacaciones':null,ac.permiso?ac.permiso+' permiso':null,ac.baja?ac.baja+' baja':null].filter(Boolean).join(' · ');
  const summary=svc+' días de servicio · '+hrs+' horas'+(absTxt?' · '+absTxt:'');
  const workTxt=cells.filter(c=>c.lines.length&&c.kind!=='VAC'&&c.kind!=='PERM'&&c.kind!=='BAJA')
    .map(c=>c.day+': '+c.lines.map(l=>l.post+' '+l.time).join(' + ')).join('\n');
  const text='🛡️ Vigía · Mi cuadrante de '+title+'\n'+summary+'\n'+workTxt+(free.length?'\nLibres: '+free.join(', '):'');
  return{year,month,title,ndays,startDow,rows,cells,svc,hrs,free,summary,text,postNames:names};
}
function rr(ctx,x,y,w,h,r){ctx.beginPath();ctx.moveTo(x+r,y);ctx.arcTo(x+w,y,x+w,y+h,r);
  ctx.arcTo(x+w,y+h,x,y+h,r);ctx.arcTo(x,y+h,x,y,r);ctx.arcTo(x,y,x+w,y,r);ctx.closePath();}
function fitFont(ctx,text,maxW,weight,size){
  let s=size;ctx.font=weight+' '+s+'px system-ui,Arial,sans-serif';
  while(ctx.measureText(text).width>maxW&&s>14){s-=2;ctx.font=weight+' '+s+'px system-ui,Arial,sans-serif';}
  return s;
}
function drawShareImage(canvas,model,logo){
  const W=1400,M=48,GAP=10,CW=(W-2*M-6*GAP)/7,CH=172,HEAD=190,DOWH=56,LEG=104;
  const H=HEAD+DOWH+model.rows*(CH+GAP)+LEG;
  canvas.width=W;canvas.height=H;
  const ctx=canvas.getContext('2d');
  ctx.fillStyle='#ffffff';ctx.fillRect(0,0,W,H);
  // Cabecera oscura con logo y mes
  ctx.fillStyle='#0b0e14';ctx.fillRect(0,0,W,HEAD-24);
  ctx.fillStyle='#d4af37';ctx.fillRect(0,HEAD-24,W,6);
  if(logo){try{const lh=118,lw=lh*(logo.naturalWidth/logo.naturalHeight||0.78);ctx.drawImage(logo,M+(118-lw)/2,28,lw,lh);}catch(e){}}
  ctx.textBaseline='alphabetic';ctx.textAlign='left';
  ctx.fillStyle='#d4af37';fitFont(ctx,'VIGÍA',W-2*M-150,'800',44);
  ctx.fillText('VIGÍA',M+142,78);
  ctx.fillStyle='#ffffff';fitFont(ctx,model.title,W-2*M-150,'900',72);
  ctx.fillText(model.title,M+142,150);
  ctx.fillStyle='#cbd5e1';ctx.font='600 30px system-ui,Arial,sans-serif';ctx.textAlign='right';
  ctx.fillText(model.summary,W-M,78);ctx.textAlign='left';
  // Días de la semana
  const dow=['LUNES','MARTES','MIÉRCOLES','JUEVES','VIERNES','SÁBADO','DOMINGO'];
  ctx.textAlign='center';
  dow.forEach((d,i)=>{ctx.fillStyle=i>=5?'#b91c1c':'#334155';
    fitFont(ctx,d,CW-8,'800',30);ctx.fillText(d,M+i*(CW+GAP)+CW/2,HEAD+38);});
  // Celdas
  for(const c of model.cells){
    const idx=model.startDow+c.day-1,col=idx%7,row=Math.floor(idx/7);
    const x=M+col*(CW+GAP),y=HEAD+DOWH+row*(CH+GAP);
    const colr=SHARE_COLORS[c.kind]||SHARE_COLORS.PENDIENTE;
    ctx.fillStyle=colr.bg;rr(ctx,x,y,CW,CH,16);ctx.fill();
    ctx.strokeStyle=colr.border;ctx.lineWidth=3;rr(ctx,x,y,CW,CH,16);ctx.stroke();
    ctx.textAlign='left';ctx.fillStyle='#111827';ctx.font='900 40px system-ui,Arial,sans-serif';
    ctx.fillText(String(c.day),x+14,y+46);
    if(c.festivo){ctx.textAlign='right';ctx.fillStyle='#dc2626';ctx.font='900 44px system-ui,Arial,sans-serif';
      ctx.fillText('*',x+CW-12,y+46);ctx.textAlign='left';}
    ctx.textAlign='center';
    if(!c.lines.length){
      ctx.fillStyle=colr.text;fitFont(ctx,'LIBRE',CW-16,'900',36);
      ctx.fillText('LIBRE',x+CW/2,y+112);
    }else if(c.lines.length===1){
      const l=c.lines[0];ctx.fillStyle=colr.text;
      fitFont(ctx,l.post,CW-14,'900',34);ctx.fillText(l.post,x+CW/2,y+104);
      if(l.time){ctx.fillStyle='#1f2937';fitFont(ctx,l.time,CW-14,'700',30);
        ctx.fillText(l.time,x+CW/2,y+146);}
    }else{
      let yy=y+80;
      for(const l of c.lines){const cc=SHARE_COLORS[l.color||l.post]||colr;ctx.fillStyle=cc.text;
        fitFont(ctx,l.post,CW-14,'900',27);ctx.fillText(l.post,x+CW/2,yy);
        ctx.fillStyle='#1f2937';fitFont(ctx,l.time,CW-14,'700',25);
        ctx.fillText(l.time,x+CW/2,yy+31);yy+=58;}
    }
    ctx.textAlign='left';
  }
  // Leyenda
  const ly=HEAD+DOWH+model.rows*(CH+GAP)+18;
  const pn=model.postNames||POST_NAMES_DEFAULT;
  const legend=[['GARITA',pn.GARITA],['MOSTRADOR',pn.MOSTRADOR],['SALA',pn.SALA],['RONDAS',pn.RONDAS],
    ['LIBRE','Libre'],['VAC','Vacaciones'],['PERM','Permiso'],['BAJA','Baja']];
  let lx=M;ctx.textBaseline='middle';
  for(const[k,label]of legend){
    const cc=SHARE_COLORS[k];ctx.font='700 27px system-ui,Arial,sans-serif';
    const w=34+ctx.measureText(label).width+26;
    if(lx+w>W-M){lx=M;}
    ctx.fillStyle=cc.bg;rr(ctx,lx,ly,30,30,8);ctx.fill();
    ctx.strokeStyle=cc.border;ctx.lineWidth=3;rr(ctx,lx,ly,30,30,8);ctx.stroke();
    ctx.fillStyle='#1f2937';ctx.textAlign='left';ctx.fillText(label,lx+38,ly+17);lx+=w;
  }
  ctx.fillStyle='#b91c1c';ctx.font='800 27px system-ui,Arial,sans-serif';
  ctx.fillText('* festivo / fin de semana',M,ly+62);
  ctx.fillStyle='#64748b';ctx.font='600 24px system-ui,Arial,sans-serif';ctx.textAlign='right';
  ctx.fillText('Vigía',W-M,ly+62);ctx.textAlign='left';ctx.textBaseline='alphabetic';
  return{width:W,height:H};
}
function validTimeRange(start,end){
  if(!/^\d{2}:\d{2}$/.test(start||'')||!/^\d{2}:\d{2}$/.test(end||''))return false;
  if(start==='00:00')return false;
  const h=hoursOf(start,end);return h>=2&&h<=16;
}

/* ---------- Avisos por calendario .ics (2-1-2027) ----------
   Un evento por turno. Aviso 1 SIEMPRE: 1 h antes del inicio, sea mañana,
   tarde o noche. Aviso 2 SOLO en turnos de mañana (inicio antes de las
   12:00): la noche antes a las 21:00. Tarde/noche sin segundo aviso: el
   vigilante de noche duerme de día y una alarma a media mañana lo
   despertaría. Horas flotantes (hora local del móvil que lo importa) y
   alarmas relativas al inicio. */
function icsEscape(s){return String(s).replace(/\\/g,'\\\\').replace(/;/g,'\\;').replace(/,/g,'\\,').replace(/\n/g,'\\n');}
function icsStamp(y,m,d,hh,mm){
  return y+String(m).padStart(2,'0')+String(d).padStart(2,'0')+'T'+String(hh).padStart(2,'0')+String(mm).padStart(2,'0')+'00';
}
function icsTrigger(minutesBefore){
  const h=Math.floor(minutesBefore/60),m=minutesBefore%60;
  return '-PT'+(h?h+'H':'')+(m?m+'M':'')||'-PT0M';
}
function buildICS(year,month,days,postNames,now){
  const names=normalizePostNames(postNames);
  const stamp=now?icsStamp(now.getFullYear(),now.getMonth()+1,now.getDate(),now.getHours(),now.getMinutes()):'20270101T000000';
  const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Vigia//Cuadrante//ES','CALSCALE:GREGORIAN','METHOD:PUBLISH',
    'X-WR-CALNAME:Vigía · '+MONTHS[month-1]+' '+year];
  let events=0;
  for(const d of Object.keys(days||{}).map(Number).sort((a,b)=>a-b)){
    const parts=(days[d]&&days[d].parts)||[];
    parts.forEach((p,i)=>{
      // Defensivo: un tramo guardado sin horas válidas no debe tumbar el .ics entero
      if(!p||!/^\d{2}:\d{2}$/.test(p.start||'')||!/^\d{2}:\d{2}$/.test(p.end||''))return;
      const[sh,sm]=p.start.split(':').map(Number),[eh,em]=p.end.split(':').map(Number);
      const endNextDay=(eh*60+em)<=(sh*60+sm);
      const endDate=new Date(year,month-1,d+(endNextDay?1:0));
      const label=postLabel(p.post||'PENDIENTE',names);
      const r=restTurn(d,p.post,p.start,p.end);
      const restTxt=(!p.post||p.post==='PENDIENTE')?'Puesto pendiente de asignar'
        :(r?('Descanso '+label+(r.night?' (noche)':'')+': '+r.turn+'º turno'):'Descanso '+label+': —');
      // Aviso 1 siempre: 1 h antes. Aviso 2 solo mañana (<12:00): noche antes 21:00
      const startMin=sh*60+sm;
      lines.push('BEGIN:VEVENT',
        'UID:vigia-'+year+String(month).padStart(2,'0')+String(d).padStart(2,'0')+'-'+p.start.replace(':','')+'-'+(p.post||'PENDIENTE')+'-'+i+'@vigia',
        'DTSTAMP:'+stamp,
        'DTSTART:'+icsStamp(year,month,d,sh,sm),
        'DTEND:'+icsStamp(endDate.getFullYear(),endDate.getMonth()+1,endDate.getDate(),eh,em),
        'SUMMARY:'+icsEscape(label+' '+p.start+'–'+p.end),
        'DESCRIPTION:'+icsEscape(restTxt+' · Vigía'));
      if(startMin<12*60){
        lines.push('BEGIN:VALARM','ACTION:DISPLAY','DESCRIPTION:'+icsEscape('Mañana trabajas: '+label+' '+p.start+'–'+p.end),
          'TRIGGER:'+icsTrigger(startMin+3*60),'END:VALARM'); // 21:00 del día anterior
      }
      lines.push('BEGIN:VALARM','ACTION:DISPLAY','DESCRIPTION:'+icsEscape('Hoy trabajas: '+label+' '+p.start+'–'+p.end+' · '+restTxt),
        'TRIGGER:-PT1H','END:VALARM',
        'END:VEVENT');
      events++;
    });
  }
  lines.push('END:VCALENDAR');
  return{ics:lines.join('\r\n')+'\r\n',events};
}

/* ---------- Estimador de nómina (lógica verificada feb-nov 2026) ----------
   Trabajo mes X se cobra en nómina X+1. Umbral ordinario = días activos × 5,335 h.
   Vacaciones no cuentan en el umbral; permiso retribuido sí cuenta como día activo
   pero sin pluses de servicio. Peligrosidad con arma (verificado 1-1-2027 con
   las 12 nóminas de 2026): total mensual 183,58 € en 2026 (fija 24,08 +
   variable 159,50; 2027 +3,5%), prorrateado por días naturales de presencia/31.
   El fijo se paga siempre; el variable es la diferencia hasta el prorrateo
   (nunca negativo). Vacaciones/permiso/baja no generan peligrosidad.
   Permiso: solo cuentan los días marcados PR/permiso en cuadrante u orden
   (no se inventan días seguidos); se retribuyen a 7 h/día dentro del salario
   base aunque no hubiera turno, sin generar peligrosidad ni pluses.
   Constantes 2026 de nóminas reales; 2027 = +3,5% (convenio estatal empresas de
   seguridad 2026-2030, BOE 18-04-2026: base 1.201,92, peligrosidad mín. 24,93,
   transporte 142,63, vestuario 116,21, nocturnidad 1,30 €/h, festivo 1,06 €/h,
   Nochebuena/Nochevieja 86,40 €). 2028 = +4% sobre 2027 (estimación).
   Nocturnidad: 1,26 €/h en 2026 por hora entre 22:00 y 06:00; si hay 4 o más
   horas nocturnas en la jornada se paga la jornada entera hasta 8 h (art. 43.g).
   En las nóminas de Manolo (turno de día) solo consta «Nocturnidad Vac. Disf.»
   ~0,05 €/día de vacaciones, por eso el precio es editable.
   Responsable de equipo (art. 43.d): 10% del sueldo base del nivel vigilante
   según tabla del año trabajado, por hora efectiva (base/162×10%:
   2026 0,72 €/h, 2027 0,74 €/h). No forma parte de las pagas extraordinarias.
   Antigüedad (art. 42): quinquenios desde 1997, valor tabla del año
   (2026 45,86 €, 2027 47,47 €); se devenga desde el primer día del mes en
   que se cumple el quinquenio. Ingreso 15/05/2014 = 2 quinquenios en 2026
   = 91,72 €, como en nómina (antes se modelaba como 4 trienios × 22,93,
   mismo importe por casualidad).
   Pagas extraordinarias (art. 45): tres (marzo, julio, Navidad), cada una
   base + peligrosidad mínima + antigüedad, sin transporte/vestuario/
   responsable. Prorrateadas = paga×3/12 al mes (con 2 quinquenios 2026:
   1.277,08/4 = 319,27 €, como en nómina). Sin prorratear no van en el mes;
   en marzo/julio/diciembre se muestran aparte. La cotización a la SS sí
   incluye siempre el prorrateo en la base, se cobren como se cobren. */
const PAY_BASE_2026={base:1161.28,quinquenio:45.86,peligFija:24.08,transporte:137.81,vestuario:112.28,extra:10.75,extraPelig:1.31,festivo:1.02,festivoExtra:1.11,radio:0.21,radioExtra:0.23,
  nocturnidad:1.26,nocheEspecial:83.48,seguro:1.77,
  peligArmaTotal:183.58}; // peligrosidad con arma mes completo 2026 = fija 24,08 + variable 159,50
function payFactor(year){
  if(year<=2026)return 1;
  let f=1.035; // 2027
  for(let y=2028;y<=year;y++)f*=1.04;
  return f;
}
function payConstants(year){
  const f=payFactor(year),c={};
  for(const k in PAY_BASE_2026)c[k]=PAY_BASE_2026[k]*f;
  return c;
}
/* Festivos España + Cataluña (sin festivos locales) */
const HOLIDAYS={'2026':['01-01','01-06','04-03','04-06','05-01','06-24','08-15','09-11','10-12','11-01','12-06','12-08','12-25','12-26'],
  '2027':['01-01','01-06','03-26','03-29','05-01','06-24','08-15','09-11','10-12','11-01','12-06','12-08','12-25','12-26']};
function isFestiveDate(d){
  const dow=d.getDay();if(dow===0||dow===6)return true;
  const key=String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0');
  return (HOLIDAYS[d.getFullYear()]||[]).includes(key);
}
function seniorityFromHire(hire,ref){
  // ref = primer día del mes de cobro. Quinquenio efectivo desde el día 1
  // del mes en que se cumplen 5, 10, 15... años desde el ingreso.
  if(!hire)return null;const h=new Date(hire+'T00:00:00');if(isNaN(h))return null;
  let q=0;
  while(new Date(h.getFullYear()+5*(q+1),h.getMonth(),1)<=ref)q++;
  const next=new Date(h.getFullYear()+5*(q+1),h.getMonth(),1);
  return{quinquenios:q,hireYear:h.getFullYear(),nextYear:next.getFullYear(),nextMonth:next.getMonth()+1};
}
function estimatePayroll(opts){
  const{year,month,days}=opts; // month 1-12 = mes trabajado; days {dia:{parts:[{post,start,end}]}}
  const irpfPct=opts.irpfPct!=null?opts.irpfPct:12.5;
  const pagasProrrateadas=opts.pagasProrrateadas!==false;
  const detected=absenceCounts(days);
  const vacaciones=Math.max(0,opts.vacaciones!=null?opts.vacaciones:detected.vac),
        permiso=Math.max(0,opts.permiso!=null?opts.permiso:detected.permiso),
        baja=Math.max(0,opts.baja!=null?opts.baja:detected.baja);
  const sindicato=opts.sindicato!=null?opts.sindicato:14;
  const payDate=new Date(year,month,1); // mes siguiente
  const cw=payConstants(year),cp=payConstants(payDate.getFullYear());
  const seniority=seniorityFromHire(opts.hireDate,payDate);
  const quinquenios=seniority?seniority.quinquenios
    :Math.max(0,opts.quinquenios!=null?opts.quinquenios:(opts.trienios?opts.trienios/2:0));
  const antiguedad=quinquenios*cp.quinquenio;
  const pagaExtra=cp.base+cp.peligFija+antiguedad; // art. 45, sin transporte/vestuario/responsable
  const prorrateo=pagaExtra*3/12;
  const noctRate=opts.nocturnidadRate!=null?opts.nocturnidadRate:cw.nocturnidad;
  const daysInMonth=new Date(year,month,0).getDate();
  const activeDays=Math.max(0,daysInMonth-vacaciones-baja); // baja: día no activo, sin pluses de servicio
  const threshold=activeDays*5.335;
  // Segmentos por minuto en orden cronológico: hasta el umbral = ordinario, resto = extra
  const parts=[];
  for(const d of Object.keys(days||{}).map(Number).sort((a,b)=>a-b))
    for(const p of (days[d].parts||[]))parts.push({day:d,festivo:days[d].festivo,...p});
  parts.sort((a,b)=>a.day-b.day||a.start.localeCompare(b.start));
  let totalMin=0;const agg={radioOrd:0,radioExt:0,festOrd:0,festExt:0,noctOrd:0,noctExt:0};
  const specialNights=new Set();let pendingPosts=0;
  const segments=[];
  for(const p of parts){
    const durMin=Math.round(hoursOf(p.start,p.end)*60);
    const[sh,sm]=p.start.split(':').map(Number);
    const startDate=new Date(year,month-1,p.day,sh,sm);
    const mins=[];
    let nightOverlap=0;
    for(let i=0;i<durMin;i++){
      const t=new Date(startDate.getTime()+i*60000),h=t.getHours();
      const night=(h>=22||h<6);if(night)nightOverlap++;
      mins.push({t,night});
      // Nochebuena / Nochevieja: solape con la noche del 24 / 31 (22:00-06:00)
      if(night&&t.getMonth()===11&&(t.getDate()===24||t.getDate()===31))specialNights.add(t.getDate());
      if(night&&t.getMonth()===0&&t.getDate()===1&&h<6)specialNights.add(31);
      if(night&&t.getMonth()===11&&t.getDate()===25&&h<6)specialNights.add(24);
    }
    // >=4h nocturnas: se paga jornada entera hasta 8h (prioriza minutos nocturnos reales)
    let paidNight=new Set();
    if(nightOverlap>=240){
      mins.forEach((m,i)=>{if(m.night&&paidNight.size<480)paidNight.add(i);});
      for(let i=0;paidNight.size<Math.min(480,durMin)&&i<durMin;i++)paidNight.add(i);
    }else mins.forEach((m,i)=>{if(m.night)paidNight.add(i);});
    // Radioscopia: manda la descripción SERVICIO-PRODUCTO si se leyó;
    // sin descripción (cuadrante PDF), inferencia de siempre por puesto
    const radio=(p.pluses&&typeof p.pluses.radioscopia==='boolean')
      ?p.pluses.radioscopia:(p.post==='GARITA'||p.post==='MOSTRADOR');
    if((!p.post||p.post==='PENDIENTE')&&!(p.pluses&&typeof p.pluses.radioscopia==='boolean'))pendingPosts++;
    // festivo del asterisco (orden) es autoritativo; sin ese dato, inferir por calendario
    mins.forEach((m,i)=>segments.push({fest:p.festivo!=null?!!p.festivo:isFestiveDate(m.t),radio,noct:paidNight.has(i)}));
    totalMin+=durMin;
  }
  const thresholdMin=Math.round(threshold*60);
  segments.forEach((s,i)=>{
    const ext=i>=thresholdMin;
    if(s.radio)agg[ext?'radioExt':'radioOrd']++;
    if(s.fest)agg[ext?'festExt':'festOrd']++;
    if(s.noct)agg[ext?'noctExt':'noctOrd']++;
  });
  const totalHours=totalMin/60;
  const extraHours=Math.max(0,totalHours-threshold);
  const H=m=>Math.round(m/60*100)/100;
  const radioOrd=H(agg.radioOrd),radioExt=H(agg.radioExt),festOrd=H(agg.festOrd),festExt=H(agg.festExt);
  const noctOrd=H(agg.noctOrd),noctExt=H(agg.noctExt);
  const r2=v=>Math.round(v*100)/100;
  // Peligrosidad con arma: total mensual del año trabajado prorrateado por
  // días naturales de presencia/31; variable = prorrateo − fija (año trabajado)
  const presenceDays=Math.max(0,daysInMonth-vacaciones-permiso-baja);
  // ¿Servicio con arma según la descripción? Sin descripción se asume con
  // arma (comportamiento de siempre). Todo con arma = fórmula intacta;
  // nada con arma = sin variable (queda la peligrosidad mínima fija);
  // mixto = prorrateo por proporción de horas con arma.
  const armaParts=parts.filter(p=>p.pluses&&typeof p.pluses.arma==='boolean');
  const armaHours=armaParts.filter(p=>p.pluses.arma)
    .reduce((a,p)=>a+hoursOf(p.start,p.end),0);
  const armaKnownHours=armaParts.reduce((a,p)=>a+hoursOf(p.start,p.end),0);
  const armaRatio=armaKnownHours>0?armaHours/armaKnownHours:1;
  const peligTotal=r2(cw.peligArmaTotal*presenceDays/31*armaRatio);
  const peligVar=armaRatio===0?0
    :Math.max(0,r2(cw.peligArmaTotal*presenceDays/31*armaRatio-cw.peligFija)); // sin redondear el total antes: conserva predicción feb-2027 al céntimo
  const permisoHours=permiso*7; // retribuidas en salario base, sin peligrosidad
  const lines=[];
  const add=(label,qty,price,amount)=>{if(amount)lines.push({label,qty,price,amount:r2(amount)});};
  add('Salario Base',1,cp.base,cp.base);
  add('Antigüedad ('+quinquenios+' quinquenio'+(quinquenios===1?'':'s')+')',quinquenios,cp.quinquenio,antiguedad);
  add('Plus Peligrosidad',1,cp.peligFija,cp.peligFija);
  add('Plus de Transporte',1,cp.transporte,cp.transporte);
  add('Plus Vestuario',1,cp.vestuario,cp.vestuario);
  if(pagasProrrateadas)add('Paga Extra Prorrateada',1,prorrateo,prorrateo);
  add('Plus Peligrosidad Variable',null,null,peligVar);
  add('Plus Peligr. Prorrateo Extras',null,null,peligVar*0.2727);
  add('Plus Peligr. Prorrateo Vacac.',null,null,peligVar/11);
  add('Plus Festivo',festOrd,cw.festivo,festOrd*cw.festivo);
  add('Plus Radioscopia Básica',radioOrd,cw.radio,radioOrd*cw.radio);
  add('Plus Nocturnidad',noctOrd,noctRate,noctOrd*noctRate);
  if(vacaciones>0){ // pluses medios en vacaciones (medias observadas en nómina)
    const f=payFactor(year);
    add('Plus Festivo Vac. Disfrutadas',vacaciones,1.24*f,vacaciones*1.24*f);
    add('Plus Nocturnidad Vac. Disf.',vacaciones,0.05*f,vacaciones*0.05*f);
    add('Plus Radio Básica Vac. Disf.',vacaciones,0.51*f,vacaciones*0.51*f);
  }
  if(specialNights.size)add('Plus Nochebuena/Nochevieja',specialNights.size,cw.nocheEspecial,specialNights.size*cw.nocheEspecial);
  // Plus de servicio personalizable (persistente en el móvil): €/mes y/o €/h trabajada
  const plusName=(opts.plusServicioNombre||'Plus de servicio').trim()||'Plus de servicio';
  const plusMes=Math.max(0,opts.plusServicioMes||0),plusHora=Math.max(0,opts.plusServicioHora||0);
  if(plusMes)add(plusName,1,plusMes,plusMes*Math.max(0,daysInMonth-baja)/daysInMonth); // sin plus de servicio los días de baja
  if(plusHora)add(plusName+' (por hora)',r2(totalHours),plusHora,totalHours*plusHora);
  // Responsable de equipo (art. 43.d): 10% sueldo base año trabajado /162 por hora efectiva
  const respRate=cw.base/162*0.10;
  // Responsable: tilde manual = todas las horas; si la descripción lo trae
  // en algunos turnos, solo esas horas (sin duplicar si la tilde está puesta)
  const respDescHours=parts.filter(p=>p.pluses&&p.pluses.responsable)
    .reduce((a,p)=>a+hoursOf(p.start,p.end),0);
  const respHours=opts.responsableEquipo?totalHours:respDescHours;
  const respAmount=respHours?r2(respHours*respRate):0;
  if(respAmount)add('Plus Responsable de Equipo',r2(respHours),r2(respRate),respAmount);
  const extraLinesStart=lines.length;
  add('Horas Extras Normales',r2(extraHours),cw.extra,extraHours*cw.extra);
  add('Plus Peligrosidad en Hora Extra',r2(extraHours),cw.extraPelig,extraHours*cw.extraPelig);
  add('Plus Festivo en Hora Extra',festExt,cw.festivoExtra,festExt*cw.festivoExtra);
  add('Plus Radioscopia Básica en Hora Extra',radioExt,cw.radioExtra,radioExt*cw.radioExtra);
  add('Plus Nocturnidad en Hora Extra',noctExt,noctRate,noctExt*noctRate);
  const gross=r2(lines.reduce((a,l)=>a+l.amount,0));
  const extrasAmount=r2(lines.slice(extraLinesStart).reduce((a,l)=>a+l.amount,0));
  const cotizaProrrateo=pagasProrrateadas?0:prorrateo; // la SS cotiza el prorrateo aunque la paga no se prorratee en nómina
  const baseCC=r2(gross-extrasAmount+cotizaProrrateo+cp.seguro),baseDFP=r2(gross+cotizaProrrateo+cp.seguro);
  const ded=[
    {label:'Retención a Cuenta del IRPF',qty:irpfPct+' %',price:gross,amount:r2(gross*irpfPct/100)},
    {label:'Cotización Cont. Comunes',qty:'4,70 %',price:baseCC,amount:r2(baseCC*0.047)},
    {label:'Cotización D+FP',qty:'1,65 %',price:baseDFP,amount:r2(baseDFP*0.0165)},
    {label:'Cotización MEI',qty:'0,15 %',price:baseCC,amount:r2(baseCC*0.0015)},
  ];
  if(extrasAmount)ded.push({label:'Cotización Horas Extras',qty:'4,70 %',price:extrasAmount,amount:r2(extrasAmount*0.047)});
  if(sindicato)ded.push({label:'Cuota Sindical',qty:null,price:null,amount:r2(sindicato)});
  const totalDed=r2(ded.reduce((a,l)=>a+l.amount,0));
  let extraPay=null;
  if(!pagasProrrateadas&&[3,7,12].includes(payDate.getMonth()+1)){
    const names={3:'marzo',7:'julio',12:'Navidad'};
    // SS ya cotizada mes a mes vía prorrateo en la base: neto = bruto − IRPF
    extraPay={name:names[payDate.getMonth()+1],gross:r2(pagaExtra),
      irpf:r2(pagaExtra*irpfPct/100),net:r2(pagaExtra*(1-irpfPct/100))};
  }
  return{vacaciones,permiso,baja,detected,quinquenios,seniority,pagasProrrateadas,prorrateo:r2(prorrateo),extraPay,workYear:year,workMonth:month,payYear:payDate.getFullYear(),payMonth:payDate.getMonth()+1,
    daysInMonth,activeDays,presenceDays,peligTotal,peligVar,permisoHours,threshold:r2(threshold),totalHours:r2(totalHours),extraHours:r2(extraHours),
    radioHours:r2(radioOrd+radioExt),festHours:r2(festOrd+festExt),noctHours:r2(noctOrd+noctExt),
    specialNights:specialNights.size,pendingPosts,responsableRate:r2(respRate),responsableAmount:respAmount,
    armaRatio:r2(armaRatio),armaHours:r2(armaHours),plusDescParts:armaParts.length,lines,deductions:ded,gross,extrasAmount,
    ss:r2(totalDed-ded[0].amount-(sindicato||0)),irpf:ded[0].amount,totalDed,net:r2(gross-totalDed)};
}

/* Estimación de un mes con los ajustes guardados (para el mes en pantalla
   y para el histórico). absOverride solo para el mes en pantalla, donde
   vacaciones/permiso son editables; en el histórico mandan los detectados
   de la orden de cada mes. */
function estimateForMonth(year,month,days,s,absOverride){
  s=s||{};const det=absenceCounts(days);
  return estimatePayroll({year,month,days,baja:det.baja,hireDate:s.hire||'',
    quinquenios:+s.quinquenios||0,pagasProrrateadas:s.pagasProrrateadas!==false,
    irpfPct:s.irpf!=null?+s.irpf:12.5,
    nocturnidadRate:s.noct!=null?+s.noct:payConstants(year).nocturnidad,
    vacaciones:absOverride&&absOverride.vac!=null?+absOverride.vac||0:det.vac,
    permiso:absOverride&&absOverride.permiso!=null?+absOverride.permiso||0:det.permiso,
    sindicato:s.sindicato!=null?+s.sindicato||0:14,
    plusServicioNombre:s.plusNombre,plusServicioMes:+s.plusMes||0,
    plusServicioHora:+s.plusHora||0,responsableEquipo:!!s.responsable});
}
/* Histórico: una fila por mes importado + totales del año pedido.
   Un solo camino de cálculo: cada mes se estima con estimateForMonth y
   los mismos ajustes guardados que el estimador principal. El mes en
   pantalla (current={key,est}) usa tal cual la estimación ya calculada
   arriba, con sus datos editados en la app (vacaciones/permiso a mano,
   turnos corregidos): el mes en curso puede tener cambios que la orden
   de Securitas aún no refleja. Los demás meses salen de su orden
   importada, ya actualizada. Sin esto, enero 2027 editado a 160 h con
   8 días de permiso a mano daba 1.745,22 € arriba y 1.799,38 € en el
   acumulado (el histórico contaba 0 permisos: +54,16 € de peligrosidad
   variable y sus prorrateos).
   Vacaciones restantes = días/año (ajuste editable) − disfrutadas.
   Día personal: contador manual (la orden no lo distingue del resto). */
function historicoSummary(months,year,s,current){
  s=s||{};const vacAno=s.vacAno!=null?+s.vacAno:31;
  const rows=Object.keys(months||{}).sort().map(k=>{
    const[y,m]=k.split('-').map(Number),days=(months[k]||{}).days||{};
    const isCurrent=!!(current&&current.key===k&&current.est);
    const est=isCurrent?current.est:estimateForMonth(y,m,days,s);
    const det=isCurrent?{vac:est.vacaciones,permiso:est.permiso,baja:est.baja}
      :absenceCounts(days);
    return{key:k,year:y,month:m,hours:est.totalHours,extraHours:est.extraHours,
      festHours:est.festHours,noctHours:est.noctHours,vac:det.vac,
      permiso:det.permiso,baja:det.baja,net:est.net};
  });
  const yr=rows.filter(r=>r.year===year),r2=v=>Math.round(v*100)/100;
  const vacUsed=yr.reduce((a,r)=>a+r.vac,0);
  return{rows,year,monthsInYear:yr.length,
    netYear:r2(yr.reduce((a,r)=>a+r.net,0)),
    extraHoursYear:r2(yr.reduce((a,r)=>a+r.extraHours,0)),
    vacUsed,vacAno,vacLeft:vacAno-vacUsed,
    permisoYear:yr.reduce((a,r)=>a+r.permiso,0),
    diaPersonal:!!s.diaPersonal};
}

if(typeof document!=='undefined'){
const $=id=>document.getElementById(id);
const POST_NAMES_LS='maz-post-names-v1';
let postNames=normalizePostNames(null);
try{postNames=normalizePostNames(JSON.parse(localStorage.getItem(POST_NAMES_LS)||'null'));}catch(e){}
const pLabel=post=>postLabel(post||'PENDIENTE',postNames);
const escHtml=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmtDay=d=>d.toLocaleDateString('es-ES',{weekday:'long',day:'numeric',month:'long'});
function shiftText(parts){return parts.map(p=>pLabel(p.post)+' '+p.start+'–'+p.end).join(' + ');}
function restText(day,parts){
  return parts.map(p=>{const r=restTurn(day,p.post,p.start,p.end);
    if(!p.post||p.post==='PENDIENTE')return 'Puesto pendiente de asignar';
    return r?('Descanso '+pLabel(p.post)+(r.night?' (noche)':'')+': '+r.turn+'º turno'):'Descanso '+pLabel(p.post)+': —';}).join(' · ');
}
function render(){
  const now=new Date(),st=todayStatus(now,state.months);
  $('today-date').textContent=fmtDay(now).toUpperCase();
  if(st.kind==='work'){
    $('today-post').textContent=st.parts.map(p=>pLabel(p.post)).join(' + ');
    $('today-detail').textContent=shiftText(st.parts)+' · '+restText(now.getDate(),st.parts);
  }else if(st.kind==='absence'){$('today-post').textContent=TIPO_LABEL[st.tipo]||'AUSENCIA';
    $('today-detail').textContent=st.tipo==='vac'?'Hoy estás de vacaciones.':st.tipo==='permiso'?'Hoy tienes permiso retribuido.':'Hoy estás de baja.';}
  else if(st.kind==='free'){$('today-post').textContent='LIBRAS';$('today-detail').textContent='Hoy no trabajas.';}
  else{$('today-post').textContent='SIN CUADRANTE';$('today-detail').textContent='Sin cuadrante cargado para '+st.month+' '+st.year+'. Sube el PDF de tu orden de trabajo o cuadrante, el que te llega al correo personal, de ese mes para ver tu puesto de hoy.';}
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
      inner+='<span class="dpost'+(e.parts.length===1&&e.parts[0].post==='SALA'?' sala':'')+'">'+e.parts.map(p=>escHtml(pLabel(p.post).slice(0,4).toUpperCase())).join('+')+'</span><span class="dtime">'+e.parts[0].start+'–'+e.parts[e.parts.length-1].end+'</span>';}
    else if(e&&e.tipo)inner+='<span class="dpost absence">'+(TIPO_SHORT[e.tipo]||e.tipo)+'</span>';
    html+='<button class="cell'+(e&&e.parts.length?' work'+(e.parts.length===1&&e.parts[0].post==='SALA'?' sala':''):e&&e.tipo?' absence':'')+(isToday?' today':'')+'" data-day="'+d+'">'+inner+'</button>';
  }
  $('calendar').innerHTML=html;
  const ac=absenceCounts(vd.days),absTxt=[ac.vac?ac.vac+' vac':null,ac.permiso?ac.permiso+' permiso':null,ac.baja?ac.baja+' baja':null].filter(Boolean).join(' · ');
  $('month-summary').textContent=monthLoaded(vk)?(svc+' días de servicio · '+hrs+' horas'+(absTxt?' · '+absTxt:'')):('Sin cuadrante cargado para '+MONTHS[m]+' '+y);
  document.querySelectorAll('.cell[data-day]').forEach(c=>c.onclick=()=>editDay(+c.dataset.day));
  if(typeof renderPayroll==='function')renderPayroll();
}
async function shareMonth(){
  const y=view.getFullYear(),m=view.getMonth()+1,vk=keyOf(view);
  const status=$('share-status');
  if(!monthLoaded(vk)){status.textContent='Carga primero el cuadrante de este mes para poder compartirlo.';return;}
  status.textContent='Generando imagen del mes…';
  try{
    const model=buildShareModel(y,m,monthData(vk).days,postNames);
    const logo=await new Promise(res=>{
      const img=new Image();let done=false;
      const fin=v=>{if(!done){done=true;res(v);}};
      img.onload=()=>fin(img);img.onerror=()=>fin(null);
      setTimeout(()=>fin(null),2500);
      const hdr=document.querySelector('header img');
      img.src=(hdr&&hdr.src)||'icons/logo.png';
    });
    const canvas=document.createElement('canvas');
    drawShareImage(canvas,model,logo);
    const blob=await new Promise(res=>canvas.toBlob(res,'image/png'));
    if(!blob)throw new Error('sin imagen');
    const fname='cuadrante-'+vk+'.png';
    const file=new File([blob],fname,{type:'image/png'});
    const shareData={title:'Vigía · Mi cuadrante de '+model.title,text:model.text,files:[file]};
    if(navigator.canShare&&navigator.canShare(shareData)){
      await navigator.share(shareData);
      status.textContent='Imagen lista para enviar. Elige WhatsApp y a quién de la familia.';
    }else{
      // Fallback: descargar la imagen y copiar el texto acompañante
      const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=fname;
      document.body.appendChild(a);a.click();a.remove();
      setTimeout(()=>URL.revokeObjectURL(a.href),4000);
      let copied=false;
      try{await navigator.clipboard.writeText(model.text);copied=true;}catch(e){}
      status.textContent='Tu móvil no deja compartir la imagen directamente: te la he descargado'+
        (copied?' y te he copiado el texto':'')+'. Adjúntala en WhatsApp como foto.';
    }
  }catch(e){
    if(e&&e.name==='AbortError'){status.textContent='Compartir cancelado.';return;}
    status.textContent='No se pudo generar la imagen. Prueba de nuevo.';
  }
}

function downloadICS(blob,fname,events,status){
  const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=fname;
  document.body.appendChild(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(a.href),4000);
  status.textContent='Descargado '+fname+' con '+events+' turno(s): ábrelo para añadirlo a tu calendario (aviso 1 hora antes de cada turno; si entras de mañana, también la noche antes a las 21:00).';
}
async function addCalendarAlerts(){
  const y=view.getFullYear(),m=view.getMonth()+1,vk=keyOf(view);
  const status=$('calendar-status');
  if(!monthLoaded(vk)){status.textContent='Carga primero el cuadrante de este mes para añadir sus avisos al calendario.';return;}
  let ics,events;
  try{({ics,events}=buildICS(y,m,monthData(vk).days,postNames,new Date()));}
  catch(e){status.textContent='No se pudo generar el archivo de avisos. Prueba de nuevo.';return;}
  if(!events){status.textContent='Este mes no tiene turnos cargados: no hay avisos que añadir.';return;}
  const fname='vigia-avisos-'+vk+'.ics';
  const blob=new Blob([ics],{type:'text/calendar;charset=utf-8'});
  // Compartir es solo el primer intento: en Android Chrome canShare puede
  // decir que sí y luego navigator.share rechazar el .ics (tipo no
  // compartible o sin app destino). Si compartir falla o no está
  // disponible, se cae SIEMPRE a la descarga directa, nunca a un error.
  try{
    const file=new File([blob],fname,{type:'text/calendar'});
    const shareData={title:'Vigía · Avisos de '+MONTHS[m-1]+' '+y,files:[file]};
    if(navigator.share&&navigator.canShare&&navigator.canShare(shareData)){
      await navigator.share(shareData);
      status.textContent='Archivo de avisos listo: ábrelo o impórtalo en Google Calendar y tendrás aviso 1 hora antes de cada turno y, si entras de mañana, también la noche antes a las 21:00.';
      return;
    }
  }catch(e){/* compartir falló: descargar el .ics directamente */}
  downloadICS(blob,fname,events,status);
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
  const opts=['PENDIENTE',...POSTS].map(x=>'<option value="'+x+'"'+(x===p.post?' selected':'')+'>'+escHtml(pLabel(x))+'</option>').join('');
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
    const prevDay=state.months[vk].days[editingDay];
    const prevFestivo=prevDay&&prevDay.festivo;
    // Editar a mano no borra descripción/pluses leídos de la orden
    parts.forEach(p=>{const q=prevDay&&prevDay.parts.find(x=>x.start===p.start);
      if(q&&q.desc)p.desc=q.desc;if(q&&q.pluses)p.pluses={...q.pluses};});
    if(parts.length){state.months[vk].days[editingDay]={parts};
      if(prevFestivo!=null)state.months[vk].days[editingDay].festivo=prevFestivo;}
    else delete state.months[vk].days[editingDay];
    save();$('editor').hidden=true;render();$('calendar').scrollIntoView({behavior:'smooth',block:'nearest'});
  };
  $('free-day').onclick=()=>{const vk=keyOf(view);if(state.months[vk])delete state.months[vk].days[editingDay];save();$('editor').hidden=true;render();$('calendar').scrollIntoView({behavior:'smooth',block:'nearest'});};
  $('share-month').onclick=shareMonth;
  const calBtn=$('calendar-ics');
  if(calBtn)calBtn.onclick=addCalendarAlerts;
  document.querySelectorAll('.post-name-input').forEach(inp=>{
    inp.value=postNames[inp.dataset.post]===POST_NAMES_DEFAULT[inp.dataset.post]?'':postNames[inp.dataset.post];
    inp.addEventListener('input',()=>{
      postNames=normalizePostNames({...postNames,[inp.dataset.post]:inp.value});
      try{localStorage.setItem(POST_NAMES_LS,JSON.stringify(postNames));}catch(e){}
      render();
    });
  });

  $('prev-month').onclick=()=>{view.setMonth(view.getMonth()-1);$('editor').hidden=true;render();};
  $('next-month').onclick=()=>{view.setMonth(view.getMonth()+1);$('editor').hidden=true;render();};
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
const PLUS_LS='maz-plus-descripciones-v1';
function loadPlusMap(){try{return JSON.parse(localStorage.getItem(PLUS_LS))||{};}catch(e){return{};}}
function savePlusMap(map){try{localStorage.setItem(PLUS_LS,JSON.stringify(map));}catch(e){}}
let pending=null;
let reviewQueue=[]; // meses elegidos de un PDF histórico, pendientes de revisión
let reviewTotal=0,reviewSaved=0;
function showMonthPicker(multi){
  const box=$('month-picker');box.hidden=false;$('review').hidden=true;
  let html='<p>He detectado <b>'+multi.months.length+' meses</b> en el PDF. Marca el mes o los meses que quieres cargar; revisarás cada uno antes de guardarlo. No se carga nada sin que lo elijas.</p><ul class="review-list">';
  multi.months.forEach((res,i)=>{
    const s=monthSummary(res);
    const name=(res.month&&res.year)
      ?MONTHS[res.month-1][0].toUpperCase()+MONTHS[res.month-1].slice(1)+' '+res.year
      :'Página '+res.page+' (mes sin detectar, lo eliges en la revisión)';
    const absTxt=[s.abs.vac?s.abs.vac+' vacaciones':null,s.abs.permiso?s.abs.permiso+' permiso':null,s.abs.baja?s.abs.baja+' baja':null].filter(Boolean).join(' · ');
    html+='<li><label><input type="checkbox" class="picker-month" data-i="'+i+'"> <b>'+name+'</b> — '+
      s.serviceDays+' días de servicio · '+s.hours+' horas'+(absTxt?' · '+absTxt:'')+'</label></li>';
  });
  html+='</ul><p class="err" id="month-picker-error"></p>';
  $('month-picker-body').innerHTML=html;
  $('month-picker-confirm').onclick=()=>{
    const sel=[...box.querySelectorAll('.picker-month:checked')].map(cb=>multi.months[+cb.dataset.i]);
    if(!sel.length){$('month-picker-error').textContent='Marca al menos un mes para cargarlo.';return;}
    box.hidden=true;
    reviewQueue=sel;reviewTotal=sel.length;reviewSaved=0;
    nextReview();
  };
  $('month-picker-all').onclick=()=>box.querySelectorAll('.picker-month').forEach(cb=>cb.checked=true);
  $('month-picker-cancel').onclick=()=>{box.hidden=true;$('import-status').textContent='Importación cancelada: no se ha cargado ningún mes.';};
  box.scrollIntoView({behavior:'smooth'});
}
function nextReview(){
  const res=reviewQueue.shift();
  if(!res){ // cola terminada
    $('review').hidden=true;pending=null;
    $('import-status').textContent=reviewSaved
      ?'✅ '+reviewSaved+' mes(es) guardado(s) en tu móvil.'
      :'No se ha guardado ningún mes.';
    reviewTotal=0;return;
  }
  const pos=reviewTotal-reviewQueue.length;
  const label='PDF leído'+(reviewTotal>1?' · mes '+pos+' de '+reviewTotal:'');
  showReview(res,label);
  $('review-confirm').textContent=reviewQueue.length?'Guardar y seguir con el siguiente mes':'Guardar cuadrante';
  $('review-cancel').textContent=reviewQueue.length?'Saltar este mes':'Cancelar';
}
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
  const abs=[...document.querySelectorAll('.review-absence:checked')];
  const absC={vac:0,permiso:0,baja:0};abs.forEach(cb=>absC[cb.dataset.tipo]++);
  const absTxt=[absC.vac?absC.vac+' vacaciones':null,absC.permiso?absC.permiso+' permiso':null,absC.baja?absC.baja+' baja':null].filter(Boolean).join(' · ');
  const el=$('review-totals');if(!el)return;
  const pend=rows.filter(cb=>cb.checked&&!cb.dataset.post).length;
  el.textContent='Seleccionado: '+days.size+' días · '+(Math.round(hrs*10)/10)+' horas'+(absTxt?' · '+absTxt:'')+
    (pend?' · '+pend+' tramo(s) sin puesto (se guardarán como '+pLabel('PENDIENTE')+')':'')+
    (invalid?' · ⚠️ '+invalid+' tramo(s) con hora imposible (ej. 00:00): corrige la hora o desmárcalo, no se guardará así.':'');
}
function showReview(res,sourceLabel){
  const box=$('review');box.hidden=false;
  if(res.error){$('review-body').innerHTML='<p class="err">'+res.error+'</p>';$('review-confirm').hidden=true;pending=null;return;}
  pending=res;
  const mName=res.month?MONTHS[res.month-1]:MONTHS[view.getMonth()];
  const yr=res.year||view.getFullYear();
  let html='<p>'+sourceLabel+' · '+res.days.length+' días detectados. Desmarca lo que sobre; ⚠️ = dudoso, revísalo. Puedes corregir las horas.</p>';
  if(res.source==='orden')html+='<p><b>Orden de trabajo:</b> trae días y horarios exactos, pero no el puesto. Con radioscopia ya viene puesto: 12 horas = '+escHtml(pLabel('GARITA'))+' (día o noche) y 8 horas = '+escHtml(pLabel('MOSTRADOR'))+'. Sin radioscopia solo tienes que elegir '+escHtml(pLabel('SALA'))+' o '+escHtml(pLabel('RONDAS'))+'. Lo que dejes sin tocar se guarda como <b>'+escHtml(pLabel('PENDIENTE'))+'</b> y lo puedes completar luego tocando el día, o subiendo el PDF del cuadrante por puestos del mismo mes.</p>'+
    '<p><b>Pluses:</b> se leen de la descripción «SERVICIO-PRODUCTO» de cada turno (con arma, radioscopia…) y alimentan el cálculo de nómina. Si una descripción no se reconoce, te la muestro tal cual para que indiques qué plus lleva; quedará guardado en tu móvil para la próxima vez.</p>';
  html+='<p id="review-totals"></p>';
  html+='<p class="row"><label>Mes <select id="review-month">'+MONTHS.map((mn,i)=>'<option value="'+(i+1)+'"'+(mn===mName?' selected':'')+'>'+mn+'</option>').join('')+'</select></label>'+
    '<label>Año <input id="review-year" type="number" value="'+yr+'" style="width:6em"></label></p><ul class="review-list">';
  for(const d of res.days){
   if(d.tipo&&!d.parts.length){
    html+='<li><label><input type="checkbox" class="review-absence" checked data-day="'+d.day+'" data-tipo="'+d.tipo+'"'+(d.festivo!=null?' data-festivo="'+(d.festivo?'1':'0')+'"':'')+'> <b>Día '+d.day+(d.festivo?' *':'')+'</b>'+(d.festivo?' (festivo)':'')+': '+(TIPO_LABEL[d.tipo]||d.tipo)+'</label></li>';
    continue;
   }
   for(const part of d.parts){
    const bad=!validTimeRange(part.start,part.end);
    const postBtns=res.source==='orden'
      ?'<span class="post-btns">'+(part.choices||POSTS).map(x=>'<button type="button" class="post-btn'+(x===part.post?' sel':'')+'" data-post-btn="'+x+'">'+escHtml(pLabel(x))+'</button>').join('')+'</span>'
      :escHtml(pLabel(part.post));
    const plusAttrs=part.desc?' data-desc="'+escHtml(part.desc)+'" data-arma="'+(part.pluses&&part.pluses.arma?'1':'0')+
      '" data-radio="'+(part.pluses&&part.pluses.radioscopia?'1':'0')+
      '" data-resp="'+(part.pluses&&part.pluses.responsable?'1':'0')+'"':'';
    let plusHtml='';
    if(part.desc){
      const chips=Object.keys(PLUS_LABEL).filter(k=>part.pluses&&part.pluses[k])
        .map(k=>PLUS_LABEL[k]).join(' · ');
      plusHtml='<br><small>«'+escHtml(part.desc)+'»'+
        (chips?' → pluses: <b>'+chips+'</b>':' → sin pluses detectados')+
        (part.plusSaved?' (guardado por ti)':'')+'</small>';
      if(part.unknown&&part.unknown.length){
        plusHtml+='<br><small>⚠️ Descripción no reconocida ('+escHtml(part.unknown.join(', ').toLowerCase())+
          '). Indica qué plus lleva este servicio; se guardará para próximas órdenes:</small><br>'+
          Object.keys(PLUS_LABEL).map(k=>'<label><input type="checkbox" class="plus-choice" data-plus="'+k+'"'+
            (part.pluses&&part.pluses[k]?' checked':'')+'> '+PLUS_LABEL[k]+'</label>').join(' ')+
          ' <small>(sin marcar ninguno = sin plus)</small>';
      }
    }
    html+='<li'+(bad?' class="invalid"':'')+'><label><input type="checkbox" class="review-part" checked data-day="'+d.day+'" data-post="'+(part.post||'')+'"'+(d.festivo!=null?' data-festivo="'+(d.festivo?'1':'0')+'"':'')+plusAttrs+'> <b>Día '+d.day+(d.festivo?' *':'')+'</b>'+(d.festivo?' (festivo)':'')+': </label>'+postBtns+' '+
      '<input type="time" class="review-start" value="'+part.start+'">–<input type="time" class="review-end" value="'+part.end+'">'+
      ((part.uncertain||bad)?' ⚠️':'')+plusHtml+'</li>';
   }
  }
  html+='</ul><p class="err" id="review-error"></p>';
  $('review-body').innerHTML=html;$('review-confirm').hidden=false;
  box.querySelectorAll('.review-part,.review-absence,.review-start,.review-end').forEach(el=>el.addEventListener('input',updateReviewTotals));
  box.querySelectorAll('.post-btn').forEach(btn=>btn.onclick=()=>{
    const li=btn.closest('li');
    li.querySelectorAll('.post-btn').forEach(b=>b.classList.toggle('sel',b===btn));
    li.querySelector('.review-part').dataset.post=btn.dataset.postBtn;
    try{localStorage.setItem('maz-ultimo-puesto',btn.dataset.postBtn);}catch(e){}
    updateReviewTotals();
  });
  // Misma descripción no reconocida en varios días: elegir una vez vale para todos
  box.querySelectorAll('.plus-choice').forEach(cb=>cb.addEventListener('change',()=>{
    const li=cb.closest('li'),desc=li.querySelector('.review-part').dataset.desc;
    box.querySelectorAll('.review-part').forEach(rp=>{
      if(rp.dataset.desc!==desc)return;
      rp.closest('li').querySelectorAll('.plus-choice').forEach(o=>{
        if(o.dataset.plus===cb.dataset.plus)o.checked=cb.checked;});
    });
  }));
  updateReviewTotals();
  box.scrollIntoView({behavior:'smooth'});
}
function wireImport(){
  $('review-confirm').onclick=()=>{
    if(!pending)return;
    const m=+$('review-month').value,y=+$('review-year').value||view.getFullYear();
    const k=y+'-'+String(m).padStart(2,'0');
    const checked=[...document.querySelectorAll('.review-part:checked')];
    const checkedAbs=[...document.querySelectorAll('.review-absence:checked')];
    const bad=checked.filter(cb=>{const li=cb.closest('li');
      return !validTimeRange(li.querySelector('.review-start').value,li.querySelector('.review-end').value);});
    if(bad.length){$('review-error').textContent='⚠️ Hay '+bad.length+' tramo(s) con hora imposible (ej. inicio 00:00). Corrige la hora o desmárcalo antes de guardar.';
      updateReviewTotals();bad[0].closest('li').scrollIntoView({behavior:'smooth',block:'center'});return;}
    if(!checked.length&&!checkedAbs.length){$('review-error').textContent='No hay ningún día seleccionado.';return;}
    const imported={};
    const plusMap=loadPlusMap();let plusMapDirty=false;
    checked.forEach(cb=>{
      const li=cb.closest('li'),day=+cb.dataset.day;
      imported[day]=imported[day]||{day,parts:[]};
      if(cb.dataset.festivo!=null)imported[day].festivo=cb.dataset.festivo==='1';
      const part={post:cb.dataset.post||'PENDIENTE',start:li.querySelector('.review-start').value,end:li.querySelector('.review-end').value};
      if(cb.dataset.desc){
        part.desc=cb.dataset.desc;
        const choices=li.querySelectorAll('.plus-choice');
        if(choices.length){ // descripción no reconocida: manda lo indicado por el usuario
          part.pluses={arma:false,radioscopia:false,responsable:false};
          choices.forEach(c=>{part.pluses[c.dataset.plus]=c.checked;});
          plusMap[plusDescKey(cb.dataset.desc)]={...part.pluses};plusMapDirty=true;
        }else part.pluses={arma:cb.dataset.arma==='1',radioscopia:cb.dataset.radio==='1',responsable:cb.dataset.resp==='1'};
      }
      imported[day].parts.push(part);
    });
    if(plusMapDirty)savePlusMap(plusMap);
    checkedAbs.forEach(cb=>{
      const day=+cb.dataset.day;
      imported[day]={day,parts:[],tipo:cb.dataset.tipo};
      if(cb.dataset.festivo!=null)imported[day].festivo=cb.dataset.festivo==='1';
    });
    state.months[k]=mergeImportedMonth(state.months[k],Object.values(imported));
    view=new Date(y,m-1,1);save();pending=null;render();
    if(reviewTotal){reviewSaved++;nextReview();}
    else{$('review').hidden=true;$('import-status').textContent='✅ Cuadrante guardado en tu móvil.';}
  };
  $('review-cancel').onclick=()=>{
    pending=null;
    if(reviewTotal)nextReview(); // saltar este mes (o terminar la cola)
    else $('review').hidden=true;
  };
  $('file-input').addEventListener('change',async e=>{
    const f=e.target.files[0];if(!f)return;
    $('import-status').textContent='Leyendo '+f.name+'…';
    try{
      if(f.type==='application/pdf'||/\.pdf$/i.test(f.name)){
        const res=await readPDF(f);
        if(res&&res.multi)showMonthPicker(res); // solo si hay más de un mes
        else showReview(res,'PDF leído');
      }
      else throw new Error('Solo se aceptan PDF: sube el PDF de tu orden de trabajo o cuadrante, el que te llega al correo personal.');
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
  const pagesItems=[];
  for(let p=1;p<=pdf.numPages;p++){
    const page=await pdf.getPage(p),tc=await page.getTextContent();
    const items=[];
    for(const it of tc.items){
      const x=it.transform[4],y=-it.transform[5]; // y hacia abajo
      items.push({text:it.str,x,y});
    }
    pagesItems.push(items);
  }
  return parsePDFPages(pagesItems,loadPlusMap());
}
/* ---------- UI estimador nómina ---------- */
const PAY_LS='maz-payroll-v1';
let paySettings={hire:'',quinquenios:0,irpf:12.5,noct:null,vac:0,permiso:0,sindicato:14,
  plusNombre:'Plus de servicio',plusMes:0,plusHora:0,responsable:false,pagasProrrateadas:true,vacAno:31,diaPersonal:false};
try{const saved=JSON.parse(localStorage.getItem(PAY_LS)||'{}');
  paySettings={...paySettings,...saved};
  if(saved.quinquenios==null&&saved.trienios)paySettings.quinquenios=saved.trienios/2; // migración: 4 trienios = 2 quinquenios
}catch(e){}
const eur=v=>v.toLocaleString('es-ES',{style:'currency',currency:'EUR'});
function savePay(){try{localStorage.setItem(PAY_LS,JSON.stringify(paySettings));}catch(e){}}
function updateAntiguedadInfo(){
  const el=$('pay-antiguedad-info');if(!el)return;
  const ref=new Date(view.getFullYear(),view.getMonth()+1,1); // mes de cobro
  const sen=seniorityFromHire(paySettings.hire,ref);
  $('pay-quinquenios').disabled=!!sen;
  if(sen){
    $('pay-quinquenios').value=sen.quinquenios;
    el.textContent=sen.quinquenios+' quinquenio'+(sen.quinquenios===1?'':'s')+' desde '+sen.hireYear+
      ', '+(sen.quinquenios?'próximo':'primero')+' '+MONTHS[sen.nextMonth-1]+' '+sen.nextYear+
      ' (se suma solo al cumplirlo)';
  }else el.textContent='Sin fecha de ingreso: pon los quinquenios a mano.';
}
function renderPayroll(){
  const sum=$('pay-summary');if(!sum)return;
  const y=view.getFullYear(),m=view.getMonth()+1,vk=keyOf(view);
  // nocturnidad por defecto según año del mes trabajado si el usuario no la tocó
  if(paySettings.noct==null)$('pay-noct').value=payConstants(y).nocturnidad.toFixed(2);
  if(!monthLoaded(vk)){
    sum.innerHTML='<p>Sin cuadrante cargado para '+MONTHS[m-1]+' '+y+'. Carga la orden de trabajo o el cuadrante de ese mes y te estimo la nómina del mes siguiente.</p>';
    $('pay-detail').innerHTML='';renderHistorico(null);return;
  }
  updateAntiguedadInfo();
  // Ausencias detectadas de la orden/cuadrante: rellenan vac/permiso (editables)
  const det=absenceCounts(monthData(vk).days);
  const detSig=vk+'|'+det.vac+'|'+det.permiso+'|'+det.baja;
  if((det.vac||det.permiso||det.baja)&&paySettings.autoAbsenceSig!==detSig&&paySettings.manualAbsenceMonth!==vk){
    paySettings.vac=det.vac;paySettings.permiso=det.permiso;paySettings.autoAbsenceSig=detSig;
    $('pay-vac').value=det.vac;$('pay-permiso').value=det.permiso;savePay();
  }
  const absInfo=$('pay-absence-info');
  if(absInfo)absInfo.innerHTML=(det.vac||det.permiso||det.baja)?
    'Detectado de la orden: '+[det.vac?det.vac+' días de vacaciones':null,det.permiso?det.permiso+' días de permiso retribuido':null,det.baja?det.baja+' días de baja':null].filter(Boolean).join(', ')+
    '. Campos de vacaciones/permiso rellenados automáticamente; puedes corregirlos.'+
    (det.baja?' <b>Baja:</b> sin pluses de servicio esos días; la prestación de IT <b>no</b> está calculada en esta estimación (no se inventa importe), así que el neto real variará.':''):'';
  const est=estimateForMonth(y,m,monthData(vk).days,
    {...paySettings,noct:paySettings.noct!=null?paySettings.noct:+$('pay-noct').value},
    {vac:+paySettings.vac||0,permiso:+paySettings.permiso||0});
  const payName=MONTHS[est.payMonth-1]+' '+est.payYear;
  sum.innerHTML='<p>Trabajo de <b>'+MONTHS[m-1]+' '+y+'</b> → se cobra en la nómina de <b>'+payName+'</b>: '+
    est.totalHours+' h trabajadas, umbral '+est.threshold+' h ('+est.activeDays+' días activos × 5,335), '+
    '<b>'+est.extraHours+' h extras</b>'+(est.noctHours?', '+est.noctHours+' h nocturnas':'')+
    (est.plusDescParts?' · pluses leídos de la orden: '+(est.armaRatio===1?'con arma':est.armaRatio===0?'sin arma':'con arma '+est.armaHours+' h')+', '+est.radioHours+' h de radioscopia':'')+
    (est.pendingPosts?' · ⚠️ '+est.pendingPosts+' tramo(s) con puesto '+escHtml(pLabel('PENDIENTE'))+': radioscopia no contada en ellos':'')+
    (est.permiso?' · '+est.permiso+' día(s) de permiso retribuido marcados ('+est.permisoHours+' h a 7 h/día, incluidas en el salario base; sin peligrosidad esos días)':'')+'</p>'+
    '<div class="pay-grid">'+
    '<div class="pay-box">Bruto<b>'+eur(est.gross)+'</b></div>'+
    '<div class="pay-box">Seguridad Social<b>−'+eur(est.ss)+'</b></div>'+
    '<div class="pay-box">IRPF ('+paySettings.irpf+'%)<b>−'+eur(est.irpf)+'</b></div>'+
    '<div class="pay-box">Neto estimado<b>'+eur(est.net)+'</b></div></div>'+
    (est.extraPay?'<p style="margin-top:10px">➕ <b>Más paga extra de '+est.extraPay.name+': '+eur(est.extraPay.gross)+
      ' brutos / '+eur(est.extraPay.net)+' netos estimados</b> <small>(aparte del neto mensual; la Seguridad Social ya se cotiza mes a mes)</small></p>':'')+
    (!est.pagasProrrateadas&&!est.extraPay?'<p><small>Pagas extras sin prorratear: este mes no toca paga (marzo, julio y Navidad).</small></p>':'');
  const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const row=l=>'<tr><td>'+esc(l.label)+'</td><td>'+(l.qty==null?'':l.qty)+'</td><td>'+(l.price==null?'':eur(l.price))+'</td><td>'+eur(l.amount)+'</td></tr>';
  $('pay-detail').innerHTML='<table class="pay"><tr><th>Concepto</th><th>Cantidad</th><th>Precio</th><th>Importe</th></tr>'+
    est.lines.map(row).join('')+
    '<tr class="total"><td>Total bruto</td><td></td><td></td><td>'+eur(est.gross)+'</td></tr>'+
    est.deductions.map(row).join('')+
    '<tr class="total"><td>Neto estimado</td><td></td><td></td><td>'+eur(est.net)+'</td></tr>'+
    (est.extraPay?'<tr><td>Más paga extra de '+est.extraPay.name+' (aparte)</td><td></td><td>'+eur(est.extraPay.gross)+' bruto</td><td>'+eur(est.extraPay.net)+' neto est.</td></tr>':'')+
    '</table>'+
    '<p><small>Estimación: la nómina real puede variar por regularizaciones (IRPF, radioscopia, horas), festivos locales y conceptos no cargados en el cuadrante.</small></p>';
  renderHistorico(est);
}
function renderHistorico(currentEst){
  const box=$('hist-summary');if(!box)return;
  const y=view.getFullYear(),m=view.getMonth()+1;
  // Mismos ajustes efectivos que el estimador (incl. nocturnidad del campo)
  // y, para el mes en pantalla, su estimación ya calculada con los datos
  // editados: un solo cálculo, ningún número distinto arriba y abajo.
  const effSettings={...paySettings,
    noct:paySettings.noct!=null?paySettings.noct:+($('pay-noct')||{}).value};
  const h=historicoSummary(state.months,y,effSettings,
    currentEst?{key:keyOf(view),est:currentEst}:null);
  const netoTxt=h.monthsInYear?eur(h.netYear):'—';
  box.innerHTML='<div class="pay-grid">'+
    '<div class="pay-box">Horas extras '+y+'<b>'+h.extraHoursYear+' h</b></div>'+
    '<div class="pay-box">Vacaciones '+y+'<b>'+h.vacUsed+' disfrutadas · '+h.vacLeft+' restantes</b></div>'+
    '<div class="pay-box">Neto acumulado '+y+'<b>'+netoTxt+'</b></div></div>'+
    '<p style="margin:8px 0 0"><small>Según los meses importados de '+y+
    (h.monthsInYear?' ('+h.monthsInYear+' mes'+(h.monthsInYear===1?'':'es')+')':' (ninguno todavía)')+
    '. Vacaciones: '+h.vacAno+' días/año (editable en ⚙️ Mis datos). Día personal: '+
    (h.diaPersonal?'ya disfrutado':'sin disfrutar')+'.</small></p>';
  const det=$('hist-detail');if(!det)return;
  if(!h.rows.length){det.innerHTML='<p><small>Todavía no hay meses importados. Sube tu orden de trabajo y aquí verás tu año.</small></p>';return;}
  const num=v=>String(v).replace('.',',');
  det.innerHTML='<div class="hist-scroll"><table class="pay hist"><tr><th>Mes</th><th>Horas</th><th>Extras</th><th>Festivos</th><th>Noct.</th><th>Vac.</th><th>Permiso</th><th>Neto est.</th></tr>'+
    h.rows.map(r=>'<tr'+(r.year===y&&r.month===m?' class="total"':'')+'><td>'+MONTHS[r.month-1]+' '+r.year+'</td><td>'+num(r.hours)+'</td><td>'+num(r.extraHours)+'</td><td>'+num(r.festHours)+' h</td><td>'+num(r.noctHours)+' h</td><td>'+r.vac+'</td><td>'+r.permiso+'</td><td>'+eur(r.net)+'</td></tr>').join('')+
    '</table></div>'+
    (h.rows.length===1?'<p><small>Solo hay un mes importado: importa más meses (o la orden histórica completa) para ver tu año entero.</small></p>':'')+
    '<p><small>Neto estimado con tus ajustes actuales y el mismo cálculo que «¿Cuánto voy a cobrar?»: el mes en pantalla, con tus datos editados; los demás, según su orden importada.</small></p>';
}
function wirePayroll(){
  $('pay-hire').value=paySettings.hire||'';$('pay-quinquenios').value=paySettings.quinquenios;
  $('pay-pagas-prorrateadas').checked=paySettings.pagasProrrateadas!==false;
  $('pay-irpf').value=paySettings.irpf;$('pay-vac').value=paySettings.vac;
  $('pay-permiso').value=paySettings.permiso;$('pay-sindicato').value=paySettings.sindicato;
  if(paySettings.noct!=null)$('pay-noct').value=paySettings.noct;
  $('pay-plus-nombre').value=paySettings.plusNombre||'Plus de servicio';
  $('pay-plus-mes').value=paySettings.plusMes||0;$('pay-plus-hora').value=paySettings.plusHora||0;
  $('pay-responsable').checked=!!paySettings.responsable;
  $('pay-vac-ano').value=paySettings.vacAno!=null?paySettings.vacAno:31;
  $('pay-dia-personal').checked=!!paySettings.diaPersonal;
  const upd=e=>{const manualAbs=e&&e.target&&['pay-vac','pay-permiso'].includes(e.target.id);
    paySettings={...paySettings,autoAbsenceSig:paySettings.autoAbsenceSig,
    manualAbsenceMonth:manualAbs?keyOf(view):paySettings.manualAbsenceMonth,
    hire:$('pay-hire').value,quinquenios:+$('pay-quinquenios').value||0,
    pagasProrrateadas:$('pay-pagas-prorrateadas').checked,
    irpf:+$('pay-irpf').value||0,noct:+$('pay-noct').value,vac:+$('pay-vac').value||0,
    permiso:+$('pay-permiso').value||0,sindicato:+$('pay-sindicato').value||0,
    plusNombre:$('pay-plus-nombre').value,plusMes:+$('pay-plus-mes').value||0,
    plusHora:+$('pay-plus-hora').value||0,responsable:$('pay-responsable').checked,
    vacAno:+$('pay-vac-ano').value||0,diaPersonal:$('pay-dia-personal').checked};savePay();renderPayroll();};
  $('pay-hire').addEventListener('input',upd);
  ['pay-quinquenios','pay-irpf','pay-noct','pay-vac','pay-permiso','pay-sindicato',
   'pay-plus-nombre','pay-plus-mes','pay-plus-hora','pay-vac-ano']
    .forEach(id=>$(id).addEventListener('input',upd));
  $('pay-responsable').addEventListener('change',upd);
  $('pay-pagas-prorrateadas').addEventListener('change',upd);
  $('pay-dia-personal').addEventListener('change',upd);
  updateAntiguedadInfo();
  $('pay-detail-btn').onclick=()=>{
    const d=$('pay-detail');d.hidden=!d.hidden;
    $('pay-detail-btn').textContent=d.hidden?'Ampliar desglose':'Ocultar desglose';};
  $('pay-settings-btn').onclick=()=>{
    const d=$('pay-settings');d.hidden=!d.hidden;
    $('pay-settings-btn').setAttribute('aria-expanded',String(!d.hidden));
    $('pay-settings-btn').textContent=d.hidden?'⚙️ Mis datos':'⚙️ Ocultar mis datos';};
  $('hist-btn').onclick=()=>{
    const d=$('hist-detail');d.hidden=!d.hidden;
    $('hist-btn').setAttribute('aria-expanded',String(!d.hidden));
    $('hist-btn').textContent=d.hidden?'Ver histórico':'Ocultar histórico';};
}

function trialBanner(){
  const t=trialStatus();
  const mail='<a href="mailto:'+t.contact+'" style="color:#d4af37">'+t.contact+'</a>';
  if(t.expired){
    // Bloqueo sin borrar nada: localStorage queda intacto por si se alarga.
    document.body.innerHTML='<main style="max-width:560px;margin:auto;padding:24px 14px">'+
      '<section class="card" style="text-align:center;padding:28px 18px">'+
      '<h1 style="color:#d4af37;margin-top:0">Vigía</h1>'+
      '<p><b>La versión de prueba ha caducado</b> (hasta el '+t.expiresLabel+').</p>'+
      '<p>Tus datos siguen guardados en este móvil.</p>'+
      '<p>Para más información: '+mail+'</p></section></main>';
    return true;
  }
  // El banner ya viene escrito en index.html (visible aunque app.js sea viejo);
  // aquí solo se actualiza el texto por si se alarga la fecha, sin duplicarlo.
  let banner=document.getElementById('trial-banner');
  if(!banner){
    banner=document.createElement('div');
    banner.id='trial-banner';
    banner.style.cssText='background:#2b2410;border-bottom:1px solid #8a6d1f;color:#ffd75e;text-align:center;padding:8px 12px;font-size:.9em';
    document.body.insertBefore(banner,document.body.firstChild);
  }
  banner.innerHTML='Versión de prueba hasta el '+t.expiresLabel+'. Para más información: '+mail;
  return false;
}
document.addEventListener('DOMContentLoaded',()=>{
  if('serviceWorker'in navigator){
    // Si ya había un SW controlando y entra uno nuevo (actualización),
    // recargar una sola vez para ver la versión nueva sin cerrar la app.
    // En la primera instalación no hay controlador previo: no recargar.
    const hadController=!!navigator.serviceWorker.controller;
    let reloaded=false;
    navigator.serviceWorker.addEventListener('controllerchange',()=>{
      if(hadController&&!reloaded){reloaded=true;location.reload();}
    });
    navigator.serviceWorker.register('sw.js',{updateViaCache:'none'})
      .then(reg=>reg.update()).catch(()=>{});
  }
  if(trialBanner())return;
  document.querySelectorAll('.info-btn').forEach(b=>b.onclick=()=>{
    const box=$(b.dataset.info);if(!box)return;
    box.hidden=!box.hidden;b.setAttribute('aria-expanded',String(!box.hidden));
  });
  wireEditor();wireImport();wirePayroll();render();
});
}
if(typeof module!=='undefined')module.exports={parseItems,parseWorkOrder,isWorkOrder,parsePDFPages,monthSummary,mergeImportedMonth,restTurn,todayStatus,absenceCounts,NIGHT_TABLE,DAY_TABLE,validTimeRange,estimatePayroll,payConstants,isFestiveDate,seniorityFromHire,buildShareModel,drawShareImage,SHARE_COLORS,trialStatus,TRIAL_EXPIRES,TRIAL_CONTACT,detectPluses,plusDescKey,PLUS_LABEL,POST_KEYS,POST_NAMES_DEFAULT,normalizePostNames,postLabel,buildICS,estimateForMonth,historicoSummary};
