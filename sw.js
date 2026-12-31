const C='maz-cuadrante-v13';
const ASSETS=['.','index.html','app.js','manifest.webmanifest','icons/icon-192.png','icons/icon-512.png','icons/icon-180.png','icons/logo.jpg'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(C).then(c=>c.addAll(ASSETS)).then(()=>self.skipWaiting()));});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==C).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));});
self.addEventListener('fetch',e=>{
  if(e.request.method!=='GET')return;
  e.respondWith(caches.match(e.request).then(hit=>hit||fetch(e.request).then(res=>{
    const copy=res.clone();
    if(res.ok&&(e.request.url.includes('cdnjs')||e.request.url.includes('jsdelivr')||e.request.url.includes('tessdata')))
      caches.open(C).then(c=>c.put(e.request,copy));
    return res;
  }).catch(()=>caches.match('index.html'))));
});
