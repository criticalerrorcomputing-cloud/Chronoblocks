const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const root=path.resolve(__dirname,'..');
function harness(extra={}){
  const stored=new Map(),session=new Map();const storage=m=>({getItem:k=>m.get(k)??null,setItem:(k,v)=>m.set(k,String(v)),removeItem:k=>m.delete(k)});
  const sandbox={console,Date,Math,JSON,URLSearchParams,Intl,setTimeout,clearTimeout,localStorage:storage(stored),sessionStorage:storage(session),...extra};sandbox.window=sandbox;
  vm.createContext(sandbox);for(const f of ['cal-core.js','cal-model.js','cal-state.js','cal-engine.js','cal-local.js','cal-sync.js','gcal.js'])vm.runInContext(fs.readFileSync(path.join(root,f),'utf8'),sandbox,{filename:f});
  return {C:sandbox.CHRONO,G:sandbox.GCAL,sandbox,stored,session};
}
const date='2026-06-15';
const block=(id,start,end,extra={})=>({id,title:id,date,start,end,typeId:'work',notes:'',...extra});
const state=(events=[],extra={})=>({events,types:[{id:'work',name:'Work',color:'#3366ff'}],tray:[],rules:[],traySections:[],weekOffset:0,...extra});
module.exports={harness,block,state,date,root};
