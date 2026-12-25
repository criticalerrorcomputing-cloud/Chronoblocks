const test=require('node:test'),assert=require('node:assert/strict');
const {harness}=require('./helpers.cjs');
const geometry={duration:90,pxPerMin:.92,card:{top:380,height:51},tray:{left:1160},grid:{top:120,bottom:870,left:0},columnWidth:156,viewportHeight:900};

test('tray hover is exactly calendar sized and placed left of the tray',()=>{
  const {C}=harness(),p=C.trayPreviewLayout(geometry);
  assert.equal(p.height,C.calendarBlockHeight(0,90,.92));assert.equal(p.width,146);assert.equal(p.left+p.width,geometry.tray.left-14);assert.equal(p.visibleHeight,p.height);assert.equal(p.clipped,false);
  assert.ok(Math.abs(p.top+p.height/2-(geometry.card.top+geometry.card.height/2))<.001);
});
test('tray hover clamps near viewport edges without changing duration scale',()=>{
  const {C}=harness();
  for(const top of [-10,850,1200]){const p=C.trayPreviewLayout({...geometry,card:{top,height:51}});assert.ok(p.top>=geometry.grid.top+28);assert.ok(p.top+p.visibleHeight<=geometry.grid.bottom-12);assert.equal(p.height,79.8);}
  const day=C.trayPreviewLayout({...geometry,duration:1440});assert.equal(day.height,1321.8);assert.equal(day.visibleHeight,710);assert.equal(day.clipped,true);
});
test('tiny tray durations use the same no-gap height as tiny calendar blocks',()=>{
  const {C}=harness();for(const duration of [1,5,15,30,60,240]){const p=C.trayPreviewLayout({...geometry,duration});assert.equal(p.height,C.calendarBlockHeight(300,300+duration,.92));}
  assert.equal(C.trayPreviewLayout({...geometry,duration:15}).height,13.8);
});
test('unusable preview geometry never stretches or fabricates a duration',()=>{
  const {C}=harness();for(const patch of [{duration:0},{duration:1441},{duration:NaN},{columnWidth:0},{tray:{left:30}},{viewportHeight:100},{card:{top:NaN,height:51}}])assert.equal(C.trayPreviewLayout({...geometry,...patch}),null);
});
