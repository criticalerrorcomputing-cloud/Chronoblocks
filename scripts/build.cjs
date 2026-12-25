const fs=require('node:fs');
const path=require('node:path');
const esbuild=require('esbuild');
const crypto=require('node:crypto');
const root=path.resolve(__dirname,'..');
// Test builds never replace the bundle served by the user's everyday calendar.
const output=process.argv.includes('--test')?path.join(root,'.test-site'):root;
fs.mkdirSync(output,{recursive:true});
const files=['cal-core.js','cal-model.js','cal-state.js','cal-engine.js','cal-local.js','cal-sync.js','gcal.js','cal-grid.jsx','cal-panels.jsx','cal-month.jsx','cal-ui.jsx','cal-features.jsx','cal-app.jsx'];
const identity=crypto.createHash('sha256');for(const f of [...files,'calendar.css','cec-base.css','Calendar.html','sw-template.js','package.json','package-lock.json','scripts/build.cjs','manifest.webmanifest','calendar-icon.svg'])identity.update(f+'\0').update(fs.readFileSync(path.join(root,f)));
const buildInfo={version:require('../package.json').version,id:identity.digest('hex').slice(0,12)};
const source='window.CHRONO_BUILD='+JSON.stringify(buildInfo)+';\n'+"const React=require('react'); const ReactDOM=require('react-dom/client');\n"+files.map(f=>fs.readFileSync(path.join(root,f),'utf8')).join('\n');
esbuild.buildSync({stdin:{contents:source,resolveDir:root,sourcefile:'chronoblocks.jsx',loader:'jsx'},bundle:true,outfile:path.join(output,'app.js'),minify:true,legalComments:'eof',define:{'process.env.NODE_ENV':'"production"'},target:['es2020']});
const assets=['app.js','calendar.css','cec-base.css','Calendar.html','manifest.webmanifest','calendar-icon.svg','sw-template.js'];
if(output!==root)for(const file of assets.filter(f=>f!=='app.js'))fs.copyFileSync(path.join(root,file),path.join(output,file));
const hash=crypto.createHash('sha256');for(const file of assets)hash.update(fs.readFileSync(path.join(output,file)));
const version=hash.digest('hex').slice(0,16);
fs.writeFileSync(path.join(output,'sw.js'),fs.readFileSync(path.join(root,'sw-template.js'),'utf8').replace('__BUILD__',version));
console.log('Built '+(output===root?'':'isolated test ')+'app.js + offline shell '+version+' — no React/Babel CDNs.');
