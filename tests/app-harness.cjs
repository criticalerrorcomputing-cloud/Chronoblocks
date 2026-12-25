const fs=require('node:fs'),vm=require('node:vm'),{webcrypto}=require('node:crypto');const {root,state}=require('./helpers.cjs');
const methods=['applyResolution','openResolverFor','openCollision','closeResolver','commitPlan','evaluateOption','buildPreview','chooseTier','previewCollision','previewTier','clearPreview','goToTier','approveProposal','consumeTray','undo','redo','refreshGcal','syncGcal','disconnectGcal','replaceBoard','beginMove','onDragMove','onDragUp','beginResize','beginTrayDrag','cancelDrag','boardFor','sanRule','routineConflicts','setEvents','setTray','setRules','setTypes','setCollision','setProposals','setAiAuto','setWeekOffset','setViewMode','togglePin','setSyncAuthority','setPreferences','startQueue','queueMoves','commitQueue','backQueue','chooseRecurringMove','keyboardMove','finishLocally','syncRef','eventsRef','trayRef','rulesRef','histRef','dragRef','colRefs','scrollRef','selRef','resolvingRef','queueRef'];
const source=fs.readFileSync(root+'/cal-app.jsx','utf8');const head=source.slice(0,source.indexOf('  /* ---------- render ---------- */'))+'\nreturn {'+methods.join(',')+',api:apiRef.current,snapshot:{events,tray,rules,types,collision,preview,proposals,toasts,weekOffset,days,aiAuto,preferences,queueState,recurrenceMove}};\n}';
function appHarness(initial={},prefs={}){
 const memory=new Map(Object.entries(prefs));memory.set('chrono-state-v1',JSON.stringify(state([],initial)));const listeners=b=>({addEventListener:(k,f)=>(b[k]||=new Set()).add(f),removeEventListener:(k,f)=>b[k]?.delete(f)});
 const storage={getItem:k=>memory.get(k)??null,setItem:(k,v)=>memory.set(k,String(v)),removeItem:k=>memory.delete(k)};
 const docListeners={},winListeners={};
 const document={...listeners(docListeners),documentElement:{dataset:{}},activeElement:{tagName:'BODY'},querySelector:()=>null,querySelectorAll:()=>[],elementFromPoint:()=>null};
 const window={...listeners(winListeners),innerWidth:1440,innerHeight:900,confirm:()=>true,crypto:webcrypto};
 const slots=[],deps=[],cleanups=[];let cursor=0,dirty=true,effects=[],a;
 const same=(a,b)=>a&&b&&a.length===b.length&&a.every((x,i)=>Object.is(x,b[i]));
 const React={useState(initial){const i=cursor++;if(!(i in slots))slots[i]=typeof initial==='function'?initial():initial;return [slots[i],v=>{const n=typeof v==='function'?v(slots[i]):v;if(!Object.is(n,slots[i])){slots[i]=n;dirty=true;}}];},useRef(init){const i=cursor++;return slots[i]||=( {current:init});},useMemo(f,d){const i=cursor++;if(!same(deps[i],d)){slots[i]=f();deps[i]=d;}return slots[i];},useEffect(f,d){const i=cursor++;if(!same(deps[i],d)){deps[i]=d;effects.push(()=>{cleanups[i]?.();cleanups[i]=f();});}}};
 const context=vm.createContext({window,document,React,localStorage:storage,console,crypto:webcrypto,setTimeout:()=>1,clearTimeout:()=>{},setInterval:()=>1,clearInterval:()=>{},requestAnimationFrame:()=>1,URL,Blob});
 for(const f of ['cal-core.js','cal-model.js','cal-state.js','cal-engine.js','cal-local.js','cal-sync.js'])vm.runInContext(fs.readFileSync(root+'/'+f,'utf8'),context,{filename:f});
 vm.runInContext(head,context,{filename:'cal-app.jsx'});
 function flush(){let turns=0;while(dirty){if(turns++>45)throw Error('Render loop');dirty=false;cursor=0;a=vm.runInContext('CalendarApp()',context);const run=effects;effects=[];run.forEach(f=>f());}return a;}
 flush();return {get a(){return a;},flush,window,document,memory,storage,C:window.CHRONO,winListeners,docListeners};
}
module.exports={appHarness};
