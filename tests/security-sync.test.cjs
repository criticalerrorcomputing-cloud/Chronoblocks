const {test}=require('node:test'),assert=require('node:assert/strict');
const {harness,block,state,date}=require('./helpers.cjs');
function fake(responses){let i=0;const calls=[];const h=harness({google:{accounts:{oauth2:{initTokenClient:o=>({requestAccessToken:()=>o.callback({access_token:'SYNTHETIC-SECRET',expires_in:3600})})}}},fetch:async(url,opts)=>{calls.push({url,opts});const r=responses[Math.min(i++,responses.length-1)];return {ok:!r.status||r.status<400,status:r.status||200,json:async()=>r.body,text:async()=>r.text||''};}});return {...h,calls};}
test('Google pagination is bounded, rejects duplicate/invalid pages and never returns a partial success',async()=>{
  for(const replies of [[{body:{}}],[{body:{items:null}}],[{body:{items:[],nextPageToken:'repeat'}}],[{body:{items:[{id:'bad',start:{dateTime:'bad'},end:{dateTime:'bad'}}]}}],[{body:{items:[],nextPageToken:'p'}},{status:503,text:'failure'}]]){
    const {G,calls}=fake(replies);await G.connect();await assert.rejects(G.listRange('2026-06-15T00:00:00Z','2026-06-17T00:00:00Z'));assert(calls.length<=2);
  }
  const {G}=fake([{body:{kind:'calendar#events'}}]);await G.connect();assert.equal((await G.listRange('2026-06-15','2026-06-17')).blocks.length,0);
});
test('HTTP permission/precondition errors do not leak remote bodies and deletes require a version',async()=>{
  for(const status of [401,403,412,429,500]){
    const {G,calls}=fake([{status,text:'SYNTHETIC-SECRET private event details'}]);await G.connect();
    await assert.rejects(G.patchEvent(block('x',600,660,{gid:'remote',etag:'old'})),e=>!e.message.includes('SYNTHETIC-SECRET')&&!e.message.includes('private event'));
    assert.equal(calls[0].opts.headers['If-Match'],'old');if(status===401)assert.equal(G.connected(),false);
  }
  const {G,calls}=fake([{status:204}]);await G.connect();
  for(const extra of [{},{etag:'v',readOnly:true},{etag:'v',recovery:true}])await assert.rejects(G.deleteEvent(block('x',600,660,{gid:'g',...extra})));
  assert.equal(calls.length,0);await G.deleteEvent(block('x',600,660,{gid:'g',etag:'v'}));assert.equal(calls[0].opts.headers['If-Match'],'v');
});
test('both authority preferences preserve competing edits for explicit review and do not discard tombstones',()=>{
  const {C}=harness();for(const authority of ['google','chronoblocks']){
    const old=block('x',600,660,{gcal:true,gid:'g',etag:'v1'});old.gBase=C.googleBaseline(old);const local={...old,start:700,end:760},remote={...old,id:'g',start:800,end:860,etag:'v2'};
    const sync=C.reconcilePending({authority,pending:[],recovery:[]},[local],[old]);const result=C.mergeGoogle([local],[remote],date,date,sync.pending);
    assert.equal(result[0].start,700);assert.equal(result[0].gRemote.start,800);assert.equal(sync.authority,authority);
    const deleted=C.reconcilePending(sync,[],[local]);assert.equal(C.mergeGoogle([], [remote],date,date,deleted.pending).length,0);
  }
});
test('portable backups never include auth storage; unsafe expressions and prototype keys remain inert',async()=>{
  const {C,G,stored,session}=fake([{body:{items:[]}}]);await G.connect();assert(session.size);assert(![...stored.values()].some(v=>v.includes('SYNTHETIC-SECRET')));
  const text=C.exportState(state([block('x',600,660,{title:'<img src=x onerror=alert(1)>'})]));assert(!text.includes('SYNTHETIC-SECRET'));assert.equal(C.parseImport(text).events[0].title,'<img src=x onerror=alert(1)>');
  for(const code of ['return constructor.constructor("return this")()','return localStorage.getItem("token")','return fetch("https://invalid")','return window.location'])assert(C.ruleCodeError(code));
  const malicious=JSON.stringify(state());const raw=JSON.parse(malicious);Object.defineProperty(raw,'__proto__',{value:{polluted:true},enumerable:true});C.parseImport(JSON.stringify(raw));assert.equal({}.polluted,undefined);
});
