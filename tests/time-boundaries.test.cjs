const {test}=require('node:test'),assert=require('node:assert/strict'),{spawnSync}=require('node:child_process'),path=require('node:path');
for(const zone of ['UTC','America/Chicago','America/New_York','Europe/Berlin','Australia/Lord_Howe','Asia/Kathmandu'])test('time boundary matrix in '+zone,()=>{
  const result=spawnSync(process.execPath,[path.join(__dirname,'timezone-fixture.cjs')],{env:{...process.env,TZ:zone},encoding:'utf8',windowsHide:true,timeout:15000});
  assert.equal(result.status,0,result.stdout+result.stderr);console.log(result.stdout.trim());
});
