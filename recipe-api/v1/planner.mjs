import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import {fileURLToPath} from 'node:url';
const dir=path.dirname(fileURLToPath(import.meta.url));
const source=fs.readFileSync(path.join(dir,'engine.js'),'utf8');
const createEngine=new Function(source+'\nreturn createEngine')();
const s=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
const raw=process.argv[3];
const pin='8c5167f6c260a2ac8dff63cd0df0dee37e232d0c';
async function load(key){
 if(raw)return JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(raw,key+'.bin'))));
 const local=path.join(dir,'../../bridge-v051',key+'.txt');
 let b64;
 if(fs.existsSync(local))b64=fs.readFileSync(local,'utf8');
 else {
  const res=await fetch('https://raw.githubusercontent.com/amanitaserenitew2/gtnh-base-atlas-/'+pin+'/bridge-v051/'+key+'.txt');
  if(!res.ok)throw Error('HTTP '+res.status+' for '+key);
  b64=await res.text();
 }
 return JSON.parse(zlib.gunzipSync(Buffer.from(b64,'base64')));
}
const [graph,catalog]=await Promise.all(['graph','catalog'].map(load));
const input={...s,storage:new Map(s.storage),pins:new Map(s.pins||[]),excluded:new Set(s.excluded||[])};
if(s.allowedMaps)input.allowedMaps=new Set(s.allowedMaps);
const answer=createEngine(graph,catalog).solve(input);
console.log(JSON.stringify(answer,(_,v)=>v instanceof Map?[...v]:v instanceof Set?[...v]:v,null,2));
