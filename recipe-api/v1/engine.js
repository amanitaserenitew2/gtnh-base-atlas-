// All quantities and EU are integers. Never round an unsafe intermediate.
function createEngine(graph,catalog) {
 const {rows,groups,basic,points}=graph, producers=new Map(),length=catalog.length;
 function add(map,key,val){if(!map.has(key))map.set(key,[]);map.get(key).push(val)}
 for(let j=0;j<rows.length;j++){
  const out=new Set();
  for(const [a,q,c] of rows[j][6])if(c===10000)out.add(a);
  for(const a of out)add(producers,a,j)
 }
 function options(j,profile,max,heat){
  const [id,pid,p,t,k]=rows[j];
  if(rows[j][7]==='manual')return [0,0,0,0];
  if(k>heat)return null;
  if(profile===-1){
   // MTEBasicMachineBronze + SteamOverclockDescriber(BRONZE,1,2), 5.09.54.277.
   const model=pid===19?118:pid===75?112:null;
   const gs=rows[j][5],out=rows[j][6];
   if(!model||p>30||k||out.length!==1||catalog[out[0][0]][3]||gs.length>(pid===19?2:1))return null;
   if(gs.some(g=>groups[g].some(([a])=>catalog[a][3])))return null;
   return [0,t*2,0,model,p*2]
  }
  let actual=[p,t,0,0];
  if(profile){
   const model=basic[pid]?.[profile],pt=points[p+'/'+t+'/'+profile];
   if(!model||!pt||p>profile)return null;
   actual=[...pt,model]
  }
  return actual[0]<=max?actual:null;
 }
 function solve(s){
  const guard=(ok,why)=>{if(!ok)throw new RangeError(why)};
  const integer=x=>Number.isSafeInteger(x)&&x>=0;
  const exact=x=>{guard(integer(x),'переполнение');return x};
  const valid=a=>Number.isSafeInteger(a)&&catalog[a]&&catalog[a][1]&&!catalog[a][5];
  const {goal,qty,storage,profile=0,max=Number.MAX_SAFE_INTEGER,heat=Number.MAX_SAFE_INTEGER,depth=6,budget=96}=s;
  guard(valid(goal)&&integer(qty)&&qty>0&&qty<=1000000,'Укажи цель и целое количество от 1 до 1 000 000.');
  guard(integer(max)&&max>0&&integer(heat)&&integer(depth)&&depth>0&&depth<=12&&integer(budget)&&budget<=256,'Проверь пределы расчёта.');
  const targets=new Map([[goal,qty]]),pins=s.pins||new Map();
  for(const [a,n] of s.additional||[]){
   guard(valid(a)&&integer(n)&&n>0&&n<=1000000,'Проверь дополнительную цель.');
   targets.set(a,exact((targets.get(a)||0)+n))
  }
  const eligible=(a,j)=>!pins.has(a)||rows[j][0]===pins.get(a);
  const excluded=s.excluded||new Set();
  const raw=new Set(),init=new Map(),dist=new Uint8Array(length).fill(255);
  for(const [a,n] of storage){
   guard(valid(a)&&(n===null||integer(n)),'Проверь запасы. Нужен конкретный вариант и целое количество.');
   if(n===null)raw.add(a);else init.set(a,n);
   if(n===null||n>0)dist[a]=0;
  }
  for(const a of targets.keys())guard(!raw.has(a),'Цель уже отмечена как неограниченное сырьё. Убери её из сырья или укажи конечный запас.');
  const dgroup=new Uint8Array(groups.length).fill(255),drecipe=new Uint8Array(rows.length).fill(255);
  // Optimistic availability ignores stock quantities. A full branch simulation checks them.
  for(let level=1;level<=depth;level++){
   for(let g=0;g<groups.length;g++){
    if(dgroup[g]!==255)continue;
    for(const [a,q,tool] of groups[g])if(tool||dist[a]<level){dgroup[g]=tool?0:dist[a];break}
   }
   let more=false;
   for(let j=0;j<rows.length;j++){
    if(drecipe[j]!==255)continue;
    const r=rows[j];
    let ok=true;for(const g of r[5])if(dgroup[g]>=level){ok=false;break}
    if(!ok||s.allowedMaps&&!s.allowedMaps.has(r[1])||excluded.has(r[1])||!options(j,profile,max,heat))continue;
    drecipe[j]=level;
    for(const [a,q,c] of r[6])if(c===10000&&eligible(a,j)&&dist[a]===255){dist[a]=level;more=true}
   }
   if(!more)break;
  }
  // A diagnostic trail, never a partial bill of materials. Follow one short route per missing target.
  function trace(a,left,path){
   const head={a,inputs:[]};
   if(raw.has(a))return {...head,why:'сырьё'};
   if(path.includes(a))return {...head,why:'цикл'};
   if(!left)return {...head,why:'предел глубины'};
   const all=producers.get(a)||[];
   if(!all.length)return {...head,why:'нет гарантированного рецепта в графе'};
   const choices=all.filter(j=>eligible(a,j)&&(!s.allowedMaps||s.allowedMaps.has(rows[j][1]))&&!excluded.has(rows[j][1])&&options(j,profile,max,heat));
   if(!choices.length)return {...head,why:'ограничения машин, режима или рецепта'};
   const row=rows[choices.sort((a,b)=>drecipe[a]-drecipe[b]||rows[a][5].length-rows[b][5].length)[0]];
   head.rid=row[0];
   for(const g of row[5]){
    if(groups[g].some(([x,q,tool])=>tool||raw.has(x)))continue;
    const x=groups[g].reduce((x,y)=>dist[x[0]]<=dist[y[0]]?x:y)[0];
    head.inputs.push(trace(x,left-1,[...path,a]));
    if(head.inputs.length===2)break
   }
   if(!head.inputs.length)head.why='проверь количество на складе и лимиты';
   return head
  }
  const rejected={},signatures=new Set(),plans=[],queue=[[]];
  let tries=0,truncated=false;
  const byGoal=producers.get(goal)||[], available=byGoal.filter(j=>eligible(goal,j)&&(!s.allowedMaps||s.allowedMaps.has(rows[j][1]))&&!excluded.has(rows[j][1])&&options(j,profile,max,heat));
  function run(choices){
   let pos=0,steam=0,steamPeak=0,energy=0,ticks=0,peak=0,calls=0;
   const roots=[],used=new Map(),initialLeft=new Map(init);
   const stock=new Map(init),feed=new Map(),tools=new Map(),steps=[],prefix=[];
   const plus=(map,a,n)=>map.set(a,exact((map.get(a)||0)+n));
   function pick(opts){
    if(!opts.length)throw 'нет доступного варианта';
    if(opts.length===1)return opts[0];
    const idx=choices[pos]??0;
    if(pos>=choices.length){
     // Bound both the frontier and the total work. Explore more than the first parent.
     for(let k=1;k<opts.length;k++){
      if(queue.length+tries>=budget){truncated=true;break}
      queue.push([...prefix,k]);
     }
    }
    prefix.push(idx);pos++;return opts[idx]
   }
   function need(a,n,path){
    const node={a,n,children:[]};
    if(++calls>512||steps.length>=96)throw 'предел размера';
    let take=Math.min(stock.get(a)||0,n);
    if(take){
     const u=Math.min(initialLeft.get(a)||0,take);
     if(u){plus(used,a,u);initialLeft.set(a,initialLeft.get(a)-u)}
     node.stock=u;node.surplus=take-u;stock.set(a,stock.get(a)-take);n-=take}
    if(!n)return node;
    if(raw.has(a)){plus(feed,a,n);node.feed=n;return node}
    if(path.includes(a))throw 'цикл';
    if(path.length>=depth)throw 'глубина';
    let candidates=(producers.get(a)||[]).filter(j=>eligible(a,j)&&drecipe[j]+path.length<=depth);
    if(!candidates.length)throw 'не хватает сырья или запасов · #'+a;
    const j=pick(candidates.sort((x,y)=>drecipe[x]-drecipe[y]||rows[x][2]*rows[x][3]-rows[y][2]*rows[y][3]));
    node.variants=candidates.map(j=>rows[j][0]);
    const [rid,pid,base,baseT,k,gs,outs]=rows[j];
    const [eu,t,oc,model,rate=0]=options(j,profile,max,heat);
    let per=0;
    for(const [x,q,c] of outs)if(x===a&&c===10000)per=exact(per+q);
    const runs=Number((BigInt(n)+BigInt(per)-1n)/BigInt(per));
    const consume=new Map(),presence=new Map(),produce=new Map(),returns=new Map(),chance=[];
    for(const g of gs){
     const choices=groups[g].filter(([x,q,tool])=>tool||dist[x]+path.length<depth);
     const priority=([x,q,tool])=>tool||stock.get(x)>=q*runs?-1:dist[x];
     const [x,q,tool,back]=pick(choices.sort((a,b)=>priority(a)-priority(b)));
     if(back)plus(returns,back,runs);
     if(tool)plus(presence,x,Math.max(1,q));else plus(consume,x,exact(q*runs))
    }
    if(!consume.size)throw 'нет расходуемых входов';
    for(const [x,q] of consume){node.children.push(need(x,q,path.concat(a)))}
    for(const [x,q] of presence)tools.set(x,Math.max(tools.get(x)||0,q));
    for(const [x,q] of returns){plus(stock,x,q);plus(produce,x,q)}
    for(const [x,q,c] of outs){
     const total=exact(q*runs);
     if(c===10000){plus(produce,x,total);plus(stock,x,total)}
     else if(c>0)chance.push([x,total,c,exact(total*c)/10000]);
    }
    stock.set(a,exact(stock.get(a)-n));
    let duration=exact(runs*t),cost=exact(eu*duration);
    energy=exact(energy+cost);ticks=exact(ticks+duration);peak=Math.max(peak,eu);
    const liters=exact(rate*duration);steam=exact(steam+liters);steamPeak=Math.max(steamPeak,rate);
    node.step=steps.length;node.rid=rid;node.runs=runs;
    steps.push({rate,liters,manual:rows[j][7]==='manual',target:a,returns,rid,pid,base,baseT,k,eu,t,oc,model,runs,consume,presence,produce,chance,duration,cost});return node;
   }
   for(const [a,n] of targets)roots.push(need(a,n,[]));
   if(steps.length>96)throw 'предел размера';
   for(const [a,n] of stock)if(!n)stock.delete(a);
   const id=JSON.stringify(steps.map(x=>[x.rid,x.runs,[...x.consume],[...x.presence]]));
   if(!signatures.has(id)){
    signatures.add(id);plans.push({steam,steamPeak,roots,used,manual:steps.some(x=>x.manual),steps,energy,ticks,peak,tools,feed,stock})
   }
  }
  while(queue.length&&tries<budget&&plans.length<12){
   tries++;
   try{run(queue.shift())}
   catch(e){
    if(typeof e!=='string'&&!(e instanceof RangeError))throw e;
    const kind=String(e.message||e);rejected[kind]=(rejected[kind]||0)+1;
   }
  }
  if(queue.length)truncated=true;
  const fuel=x=>profile===-1?x.steam:x.energy;
  plans.sort((a,b)=>s.sort==='time'?a.ticks-b.ticks||fuel(a)-fuel(b):fuel(a)-fuel(b)||a.ticks-b.ticks);
  return {plans,tries,truncated,rejected,missing:plans.length?[]:[...targets].filter(([a,n])=>(init.get(a)||0)<n).slice(0,6).map(([a])=>trace(a,Math.min(depth,4),[])),producers:byGoal.length,compatible:available.length,
   hints:available.slice().sort((x,y)=>rows[x][5].length-rows[y][5].length||rows[x][2]-rows[y][2]).slice(0,6).map(j=>rows[j])}
 }
 return {solve,groups,producers,rows};
}
