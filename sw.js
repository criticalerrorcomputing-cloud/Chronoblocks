/* Generated into sw.js by npm run build. Cache only the public app shell. */
const BUILD='567ef18e391e350e';
const ROOT=new URL('./',self.location.href);
const PREFIX='chronoblocks-shell-'+encodeURIComponent(ROOT.pathname)+'-';
const CACHE=PREFIX+BUILD;
const FILES=['Calendar.html','app.js','calendar.css','cec-base.css','manifest.webmanifest','calendar-icon.svg'];
self.addEventListener('install',event=>event.waitUntil((async()=>{
  const cache=await caches.open(CACHE);
  try{await cache.addAll(FILES.map(file=>new Request(new URL(file,ROOT),{cache:'reload'})));}
  catch(error){await caches.delete(CACHE);throw error;}
  // Do not skipWaiting: an open workspace must not reload underneath a preview.
})()));
self.addEventListener('activate',event=>event.waitUntil((async()=>{
  for(const name of await caches.keys())if(name.startsWith(PREFIX)&&name!==CACHE)await caches.delete(name);
  await self.clients.claim();
})()));
self.addEventListener('fetch',event=>{
  const request=event.request,url=new URL(request.url);
  if(request.method!=='GET'||url.origin!==ROOT.origin||!url.pathname.startsWith(ROOT.pathname))return;
  const file=url.pathname.slice(ROOT.pathname.length);
  if(!FILES.includes(file))return;
  event.respondWith((async()=>{
    const cache=await caches.open(CACHE),saved=await cache.match(new URL(file,ROOT).href,{ignoreSearch:true});
    // Serve the active build consistently while its replacement is waiting.
    // Network-first could mix new scripts/styles with an old, open workspace.
    if(saved)return saved;
    try{const response=await fetch(request);if(response.ok)return response;}catch(_){}
    return new Response('Offline files are not ready. Reconnect and reload Chronoblocks.',{status:503,headers:{'Content-Type':'text/plain'}});
  })());
});
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  event.waitUntil((async()=>{
    const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});
    const existing=windows.find(client=>new URL(client.url).origin===ROOT.origin&&new URL(client.url).pathname===ROOT.pathname+'Calendar.html');
    if(existing){await existing.focus();return;}
    await self.clients.openWindow(new URL('Calendar.html',ROOT).href);
  })());
});
