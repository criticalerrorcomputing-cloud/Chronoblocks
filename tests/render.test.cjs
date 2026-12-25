const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),esbuild=require('esbuild');
const React=require('react'),{renderToStaticMarkup}=require('react-dom/server');
const {harness,root,state,block,date}=require('./helpers.cjs');
function ui(initial=state()){
  const h=harness();h.stored.set('chrono-state-v1',JSON.stringify(initial));h.stored.set('cb-help','0');
  h.sandbox.React={...React,useLayoutEffect:React.useEffect};
  h.sandbox.document={documentElement:{dataset:{}}};
  const files=['cal-grid.jsx','cal-panels.jsx','cal-month.jsx','cal-ui.jsx','cal-features.jsx','cal-app.jsx'];
  const source=files.map(f=>fs.readFileSync(root+'/'+f,'utf8')).join('\n').replace(/ReactDOM\.createRoot\(document\.getElementById\("root"\)\)\.render\(<CalendarApp \/>\);/,'');
  vm.runInContext(esbuild.transformSync(source+'\nwindow.testUI={CalendarApp,Tray,TraySizePreview,SearchModal,RecurrenceMoveDialog,LocalSettings,Onboarding,DepartureDialog,ResolverDock};',{loader:'jsx',target:'es2020'}).code,h.sandbox);
  return {C:h.C,render:(name,props={})=>renderToStaticMarkup(React.createElement(h.sandbox.testUI[name],props))};
}
test('complete app renders the local workflow and search controls without browser globals',()=>{
  const iso=harness().C.isoOf(new Date()),h=ui(state([block('a',540,600,{date:iso})]));const html=h.render('CalendarApp');assert.match(html,/Search blocks/);assert.match(html,/Select multiple/);assert.match(html,/a, 9:00 AM to 10:00 AM/);
});
test('search, recurrence, onboarding and departure dialogs render concrete accessible choices',()=>{
  const h=ui(),noop=()=>{};const r={id:'r',title:'Focus',enabled:true,typeId:'work',freq:'daily',segments:[{start:540,end:600}]},e=h.C.occurrence(r,date,0);
  const recurring=h.render('RecurrenceMoveDialog',{request:{event:e},horizon:90,onChoose:noop,onRoutine:noop,onClose:noop});assert.match(recurring,/Move only this block/);assert.match(recurring,/Move this \+ all future blocks/);assert.match(recurring,/90 days/);
  const search=h.render('SearchModal',{events:[],rules:[],tray:[],types:[],calendars:[],onPick:noop,onClose:noop});assert.match(search,/Search calendar/);assert.match(search,/role="dialog"/);
  assert.match(h.render('Onboarding',{stage:'choose',onStage:noop,onImport:noop,onEmpty:noop,onClose:noop}),/Skip tutorial/);
  assert.match(h.render('Onboarding',{stage:'setup',onStage:noop,onImport:noop,onEmpty:noop,onClose:noop}),/Skip setup/);
  assert.match(h.render('DepartureDialog',{pending:2,queued:false,busy:false,connected:false,onSync:noop,onLeave:noop,onClose:noop}),/Leave without sync/);
});
test('settings state exposes local limits without promising background notification delivery',()=>{
  const h=ui(),noop=()=>{},preferences=h.C.validateState(state()).preferences;
  const html=h.render('LocalSettings',{preferences,onChange:noop,calendars:[{id:'chronoblocks',name:'Chronoblocks'}],offlineStatus:'Ready',onPermission:noop,onOnboarding:noop,onDeparture:noop});
  assert.match(html,/app must remain open/);assert.match(html,/Hidden blocks still reserve their time/);assert.match(html,/Setup \/ import/);
});
test('compact tray preserves title, duration, type, and template lock without scheduling a hover block',()=>{
  const h=ui(),item={id:'t',title:'Deep focus',duration:90,typeId:'work',locked:true};
  const html=h.render('Tray',{tray:[item],traySections:[],typeMap:{work:{name:'Work',color:'#3388ee'}},glowIds:[]});
  assert.match(html,/class="tc-dur">1.5hr<\/span>/);assert.match(html,/class="tc-title">Deep focus<\/div>/);assert.match(html,/class="tc-type">Work<\/span>/);assert.match(html,/aria-label="Unlock Deep focus tray template"/);assert.doesNotMatch(html,/tray-size-preview/);
});
test('tray size preview keeps the actual block height and color inside a clipped noninteractive window',()=>{
  const h=ui(),height=h.C.calendarBlockHeight(0,1440,h.C.PX_PER_MIN);
  const html=h.render('TraySizePreview',{preview:{left:900,top:150,width:130,height,visibleHeight:650,clipped:true,item:{duration:1440,title:'Long block'}},type:{color:'#3388ee'}});
  assert.match(html,/aria-hidden="true"/);assert.match(html,/--ev:#3388ee/);assert.match(html,new RegExp('height:'+height+'px'));assert.match(html,/height:650px/);assert.match(html,/Continues below/);assert.doesNotMatch(html,/tabindex|data-evid/);
});

test('resolver renders consequence-based choices without Jump or Park controls',()=>{
  const h=ui(),board=[block('a',540,600),block('b',630,690)],res=h.C.resolveDrop(board,date,570,90);
  const html=h.render('ResolverDock',{session:{res,_d:{mode:'tray',trayItem:{title:'Incoming'}},config:{},active:0}});
  assert.match(html,/rz-opt scootch/);assert.match(html,/rz-opt squeeze/);assert.match(html,/rz-opt stash/);assert.match(html,/Precision/);assert.doesNotMatch(html,/rz-opt (?:jump|park)|>Jump<|>Park</);
});
