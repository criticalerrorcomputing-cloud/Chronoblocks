const {test}=require('node:test'),assert=require('node:assert/strict');const {harness,block}=require('./helpers.cjs');
test('remote changes retain local baseline until conflict review',()=>{
 const {C}=harness(),base=block('a',540,600,{gcal:true,gid:'g',etag:'v1'});base.gBase=C.googleBaseline(base);const dirty={...base,start:600,end:660},remote=block('g',700,760,{gid:'g',etag:'v2'});
 const result=C.mergeGoogle([dirty],[remote],'2026-06-15','2026-06-15')[0];assert.equal(result.start,600);assert.equal(result.etag,'v1');assert.equal(result.gBase.start,540);assert.equal(result.gRemote.start,700);
 const pin={...base,pinned:true};assert(C.mergeGoogle([pin],[remote],'2026-06-15','2026-06-15')[0].gRemote);
});
test('all-day and multi-day Google events become fixed per-day occupancy',()=>{
 const {G}=harness();const all=G.mapToBlocks({id:'holiday',start:{date:'2026-06-15'},end:{date:'2026-06-18'}}).blocks;assert.equal(all.length,3);assert(all.every(e=>e.start===0&&e.end===1440&&e.readOnly));
 const multi=G.mapToBlocks({id:'travel',start:{dateTime:'2026-06-15T23:00:00'},end:{dateTime:'2026-06-17T01:00:00'}}).blocks;assert.equal(multi.length,3);assert.equal(multi[0].start,1380);assert.equal(multi[2].end,60);
});
test('refresh recovers uncertain inserts without duplicating or discarding later local edits',()=>{
 const {C}=harness(),sent=block('local',540,600),local={...sent,gInsertId:'cb12345',gBase:C.googleBaseline(sent),start:600,end:660};
 const remote={...sent,id:'cb12345',gid:'cb12345',etag:'v1',gcalId:'primary'};
 const result=C.mergeGoogle([local],[remote],'2026-06-15','2026-06-15');assert.equal(result.length,1);assert.equal(result[0].id,'local');assert.equal(result[0].start,600);assert.equal(result[0].gid,'cb12345');assert(C.gDirty(result[0]));assert(!C.canStash(local));
});
test('retrying a Google insert uses a stable ID and checks ownership on 409',async()=>{
 let callback,calls=[];const {G}=harness({google:{accounts:{oauth2:{initTokenClient:opts=>{callback=opts.callback;return {requestAccessToken:()=>callback({access_token:'test',expires_in:3600})};}}}},fetch:async(url,opts={})=>{calls.push({url,opts});return opts.method==='POST'?{ok:false,status:409,text:async()=>''}:{ok:true,status:200,json:async()=>({id:'cb12345',extendedProperties:{private:{chronoblocksId:'a'}}})};}});
 await G.connect();const e=block('a',540,600,{gInsertId:'cb12345'});const response=await G.insertEvent(e);assert.equal(response.id,'cb12345');assert.equal(JSON.parse(calls[0].opts.body).id,'cb12345');assert(calls[1].url.endsWith('/cb12345'));
});
