const {defineConfig}=require('@playwright/test');
const path=require('node:path');
if(process.env.CHRONO_TEST_RUNNER!=='1')throw Error('Use npm run test:browser so the isolated server is managed safely.');
const engine=process.env.CHRONO_TEST_ENGINE||'chromium';
if(!['chromium','firefox','webkit'].includes(engine))throw Error('Invalid test engine');
if(engine!=='chromium')process.env.PLAYWRIGHT_BROWSERS_PATH||=path.join(__dirname,'.test-browsers');
const channel=engine==='chromium'?(process.env.CHRONO_TEST_CHANNEL||(process.env.CI?undefined:'chrome')):undefined;
if(channel&&!['chrome','msedge'].includes(channel))throw Error('CHRONO_TEST_CHANNEL must be chrome or msedge.');
const output='test-results/'+(channel||engine);
module.exports=defineConfig({
  testDir:'./tests/browser',timeout:30000,fullyParallel:false,workers:1,outputDir:output,
  ...(engine!=='chromium'?{testMatch:'portable.spec.cjs'}:{}),
  reporter:[['list'],['json',{outputFile:output+'/results.json'}]],
  use:{browserName:engine,baseURL:'http://127.0.0.1:8754',headless:true,viewport:{width:1440,height:900},channel,trace:'retain-on-failure',screenshot:'only-on-failure'}
});
