const C='maz-cuadrante-v17';
const ASSETS=['.','index.html','app.js?v=17','manifest.webmanifest','icons/icon-192.png','icons/icon-512.png','icons/icon-180.png','icons/logo.jpg'];
self.addEventListener('install',e=>{
  // cache:'reload' salta la caché HTTP: sin esto, la precarga puede guardar
  // el app.js/index.html viejos dentro de la caché nueva y la app nunca se actualiza.
  e.waitUntil(caches.open(C)
    .then(c=>c.addAll(ASSETS.map(u=>new Request(u,{cache:'reload'}))))
    .then(()=>self.skipWaiting()));
});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==C).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));});
function isAppShell(req,url){
  if(req.mode==='navigate')return true;
  if(url.origin!==self.location.origin)return false;
  return /(^|\/)(index\.html|app\.js)$/.test(url.pathname)||url.pathname.endsWith('/');
}
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET')return;
  const url=new URL(e.request.url);
  if(isAppShell(e.request,url)){
    // Network-first sin caché HTTP para navegación/index/app.js:
    // con conexión siempre llega la última versión; sin conexión, la guardada.
    e.respondWith(fetch(e.request.url,{cache:'no-store',credentials:'same-origin'})
      .then(res=>{
        if(res.ok){
          const copy=res.clone(),copy2=res.clone();
          caches.open(C).then(c=>{c.put(e.request,copy);if(e.request.mode==='navigate')c.put('index.html',copy2);});
        }
        return res;
      })
      .catch(()=>caches.match(e.request,{ignoreSearch:true})
        .then(hit=>hit||caches.match('index.html'))));
    return;
  }
  // Resto (iconos, manifest, CDN de pdf.js/tesseract): cache-first.
  e.respondWith(caches.match(e.request).then(hit=>hit||fetch(e.request).then(res=>{
    const copy=res.clone();
    if(res.ok&&(url.origin===self.location.origin||e.request.url.includes('cdnjs')||e.request.url.includes('jsdelivr')||e.request.url.includes('tessdata')))
      caches.open(C).then(c=>c.put(e.request,copy));
    return res;
  }).catch(()=>caches.match('index.html'))));
});
