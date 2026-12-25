const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {root}=require('./helpers.cjs');
function worker(build='test',stores=new Map()) {
  const handlers={},state={online:true,failInstall:false,claimed:0,focused:0,opened:[]};
  const caches={async keys(){return [...stores.keys()];},async delete(name){return stores.delete(name);},async open(name){if(!stores.has(name))stores.set(name,new Map());const store=stores.get(name);return {async addAll(requests){if(state.failInstall)throw Error('missing asset');for(const r of requests)store.set(r.url,new Response('cached '+new URL(r.url).pathname));},async match(url){return store.get(String(url))?.clone();}};}};
  const self={location:{href:'http://127.0.0.1:8753/sw.js'},addEventListener:(key,fn)=>handlers[key]=fn,clients:{claim:async()=>{state.claimed++;},matchAll:async()=>[{url:'http://127.0.0.1:8753/Calendar.html',focus:async()=>{state.focused++;}}],openWindow:async url=>state.opened.push(url)}};
  const ctx=vm.createContext({self,caches,URL,Request,Response,fetch:async()=>{if(!state.online)throw Error('offline');return new Response('network');}});
  vm.runInContext(fs.readFileSync(root+'/sw-template.js','utf8').replace('__BUILD__',build),ctx);
  const lifecycle=async name=>{let promise;handlers[name]({waitUntil:p=>promise=p});await promise;};
  const request=(url,method='GET')=>{let promise;handlers.fetch({request:new Request(url,{method}),respondWith:p=>promise=p});return promise;};
  return {state,stores,handlers,lifecycle,request};
}
test('offline shell serves cached calendar/assets while leaving Google, storage exports, and writes alone',async()=>{
  const w=worker();await w.lifecycle('install');await w.lifecycle('activate');w.state.online=false;
  assert.match(await (await w.request('http://127.0.0.1:8753/Calendar.html')).text(),/cached/);
  assert.match(await (await w.request('http://127.0.0.1:8753/app.js?v=30')).text(),/cached/);
  assert.equal(w.request('https://www.googleapis.com/calendar/v3/calendars/primary/events'),undefined);
  assert.equal(w.request('http://127.0.0.1:8753/calendar-backup.json'),undefined);
  assert.equal(w.request('http://127.0.0.1:8753/app.js','POST'),undefined);
  assert.equal([...w.stores.values()][0].size,6);assert.equal(w.state.claimed,1);
  w.state.online=true;assert.match(await (await w.request('http://127.0.0.1:8753/app.js')).text(),/cached/);
});

test('waiting upgrade retains the active cache; failed replacements cannot destroy it',async()=>{
  const old=worker('old');await old.lifecycle('install');await old.lifecycle('activate');
  const next=worker('next',old.stores);await next.lifecycle('install');
  assert.equal(next.state.claimed,0);assert.equal(old.stores.size,2);
  const failed=worker('failed',old.stores);failed.state.failInstall=true;await assert.rejects(failed.lifecycle('install'));
  assert.equal(old.stores.size,2);old.state.online=false;assert.match(await (await old.request('http://127.0.0.1:8753/app.js')).text(),/cached/);
  await next.lifecycle('activate');assert.equal(old.stores.size,1);assert(old.stores.has('chronoblocks-shell-%2F-next'));
});
test('failed shell installs are discarded, and activation cleans only this app scope',async()=>{
  const w=worker();w.stores.set('unrelated-cache',new Map());w.stores.set('chronoblocks-shell-%2Fother%2F-old',new Map());w.stores.set('chronoblocks-shell-%2F-old',new Map());
  w.state.failInstall=true;await assert.rejects(w.lifecycle('install'),/missing/);assert.equal(w.stores.has('chronoblocks-shell-%2F-test'),false);
  w.state.failInstall=false;await w.lifecycle('install');await w.lifecycle('activate');assert.equal(w.stores.has('chronoblocks-shell-%2F-old'),false);assert.equal(w.stores.has('unrelated-cache'),true);assert.equal(w.stores.has('chronoblocks-shell-%2Fother%2F-old'),true);
});
test('notification clicks focus the existing workspace instead of opening duplicate tabs',async()=>{
  const w=worker();let promise,closed=false;w.handlers.notificationclick({notification:{close(){closed=true;}},waitUntil:p=>promise=p});await promise;assert.equal(closed,true);assert.equal(w.state.focused,1);assert.equal(w.state.opened.length,0);
});
