/* Repeatable local release gate. No user profile, calendar storage or network sync. */
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),{spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'..'),all=process.argv.includes('--all-browsers'),promote=process.argv.includes('--promote');
const inputs=fs.readdirSync(root).filter(f=>/^(cal-.*\.(js|jsx)|gcal\.js|calendar\.css|cec-base\.css|Calendar\.html|sw-template\.js|package.*\.json|manifest\.webmanifest|calendar-icon\.svg)$/.test(f)).concat(['scripts/build.cjs']);
const signature=()=>{const h=crypto.createHash('sha256');for(const f of inputs.sort())h.update(f+'\0').update(fs.readFileSync(path.join(root,f)));return h.digest('hex');};
const before=signature();
function run(args,env={}){const r=spawnSync(process.execPath,args,{cwd:root,stdio:'inherit',windowsHide:true,env:{...process.env,CHRONO_TEST_ENGINE:'chromium',CHRONO_TEST_CHANNEL:'',...env}});if(r.status!==0){console.error('Release gate stopped; normal bundles were not promoted.');process.exit(r.status||1);}}
run(['--test',...fs.readdirSync(path.join(root,'tests')).filter(f=>f.endsWith('.test.cjs')).map(f=>'tests/'+f)]);
const browsers=all?['chrome','msedge','firefox','webkit']:[process.env.CI?'chromium':'chrome'];
for(const browser of browsers)run(['scripts/test-browser.cjs'],['firefox','webkit'].includes(browser)?{CHRONO_TEST_ENGINE:browser}:{CHRONO_TEST_CHANNEL:browser==='chromium'?'':browser});
if(signature()!==before)throw Error('Source changed during verification. Verify again before promotion.');
if(promote){
  const folder=path.join(root,'.release-backups',new Date().toISOString().replace(/[:.]/g,'-'));fs.mkdirSync(folder,{recursive:true});
  for(const file of ['app.js','sw.js','Calendar.html','calendar.css','cec-base.css','manifest.webmanifest','calendar-icon.svg'])if(fs.existsSync(path.join(root,file)))fs.copyFileSync(path.join(root,file),path.join(folder,file));
  run(['scripts/build.cjs']);
  for(const file of ['app.js','sw.js'])if(!fs.readFileSync(path.join(root,file)).equals(fs.readFileSync(path.join(root,'.test-site',file))))throw Error('Promotion differs from tested artifact: '+file);
  console.log('Local bundles promoted. Previous public files saved at '+folder);
}else console.log('Beta verification passed. Normal bundles were not changed.');
