/* Isolated test server: no live-server reuse, desktop windows, or user profiles. */
const fs=require('node:fs'),path=require('node:path'),http=require('node:http');
const {spawn,spawnSync}=require('node:child_process');
const root=path.resolve(__dirname,'..'),site=path.join(root,'.test-site');
const build=spawnSync(process.execPath,[path.join(__dirname,'build.cjs'),'--test'],{cwd:root,stdio:'inherit',windowsHide:true});
if(build.status!==0)process.exit(build.status||1);
const types={'.html':'text/html','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'};
const files=new Set(['Calendar.html','app.js','sw.js','calendar.css','cec-base.css','calendar-icon.svg','manifest.webmanifest']);
const server=http.createServer((req,res)=>{
  const name=new URL(req.url,'http://127.0.0.1:8754').pathname.slice(1);
  if(!['GET','HEAD'].includes(req.method)||!files.has(name)){res.writeHead(404);res.end();return;}
  res.writeHead(200,{'Content-Type':types[path.extname(name)],'Cache-Control':'no-store','X-Chronoblocks-Environment':'isolated-test'});
  if(req.method==='HEAD')res.end();else fs.createReadStream(path.join(site,name)).pipe(res);
});
server.on('error',e=>{console.error('Test server could not start; no existing server will be reused:',e.message);process.exitCode=1;});
server.listen(8754,'127.0.0.1',()=>{
  console.log('Isolated calendar tests: http://127.0.0.1:8754/Calendar.html');
  const child=spawn(process.execPath,[require.resolve('@playwright/test/cli'),'test',...process.argv.slice(2)],{cwd:root,stdio:'inherit',windowsHide:true,env:{...process.env,CHRONO_TEST_RUNNER:'1'}});
  const close=code=>{server.closeAllConnections();server.close();process.exitCode=code||0;};
  child.on('error',e=>{console.error(e);close(1);});
  child.on('exit',code=>close(code??1));
  process.on('SIGINT',()=>{child.kill();close(130);});
  process.on('SIGTERM',()=>{child.kill();close(143);});
});
