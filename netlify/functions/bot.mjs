import { getStore } from "@netlify/blobs";
// The trading engine. Runs every minute on Netlify, with or without any browser open.
export const DEF={sym:'BTCUSDT',tf:'5m',mode:'live',only:'',minVol:0,start:100,risk:1,sl:'extreme',buf:.05,rr:1.5,n:12,need:1,fee:.06,minStop:.3,hold:12,auto:true,trend:true,bos:true,engulf:true,retrace:true,maru:false,max:10,lev:10,size:'risk',margin:5};
const MS={'1m':6e4,'5m':3e5,'15m':9e5}, wait=ms=>new Promise(r=>setTimeout(r,ms));
export const users=()=>[1,2,3,4].map(i=>[(process.env['USER'+i]||'').trim().toLowerCase(),process.env['PASS'+i]]).filter(([u,p])=>u&&p);
const api=async q=>(await (await fetch('https://api.bitget.com/api/v2/mix/market/'+q,{signal:AbortSignal.timeout(6000)})).json()).data;
export const candles=async(s,tf,n=200)=>(await api(`candles?symbol=${s}&productType=USDT-FUTURES&granularity=${tf}&limit=${n}`)).map(a=>({t:+a[0],o:+a[1],h:+a[2],l:+a[3],c:+a[4]})).sort((a,b)=>a.t-b.t);
export const tickers=async()=>Object.fromEntries((await api('tickers?productType=USDT-FUTURES')).map(t=>[t.symbol,{px:+t.lastPr,vol:+t.usdtVolume}]));
export const fresh=cfg=>({cfg:{...DEF,...cfg},bal:+(cfg?.start??DEF.start),trades:[],ps:[],wait:{},running:false,paused:false,note:''});
function norm(d){if(d?.s)d=JSON.parse(d.s);if(!d)return fresh();d.cfg={...DEF,...d.cfg,mode:'live'};d.ps||=[];d.trades||=[];d.wait||={};d.pend={};return d}
export const store=()=>getStore({name:'paper',consistency:'strong'});
export async function read(name){return norm(await store().get(name,{type:'json'}))}
/* safe write: retries if the other function saved in between */
export async function update(name,fn){for(let i=0;i<5;i++){const r=await store().getWithMetadata(name,{type:'json'}),S=norm(r?.data);fn(S);S.u=Date.now();
 const w=await store().setJSON(name,S,r?{onlyIfMatch:r.etag}:{onlyIfNew:true});if(w?.modified!==false)return S}throw new Error('busy')}
export function open(S,sym,dir,px,k,name){const f=S.cfg;if(S.ps.length>=f.max||S.bal<=1||!px)return;
 let sl=(f.sl==='open'?k.o:dir>0?k.l:k.h)*(1-dir*f.buf/100);const dist=Math.max((px-sl)*dir,px*f.minStop/100);sl=px-dir*dist;
 const free=S.bal-S.ps.reduce((a,p)=>a+p.margin,0),lev=+f.lev;
 let qty=f.size==='margin'?S.bal*f.margin/100*lev/px:S.bal*f.risk/100/(dist+px*f.fee/50);
 qty=Math.min(qty,free*lev/(px*(1+lev*f.fee/50)));if(!(qty*px>1))return;
 const now=Date.now();S.ps.push({sym,dir,entry:px,sl,tp:px+dir*dist*f.rr,liq:px*(1-dir*(1/lev-.005)),lev,qty,margin:qty*px/lev,fee:f.fee,end:now+f.hold*MS[f.tf],name,time:now,seen:now,src:'live',bars:0})}
export function exit(S,p,px,why){const i=S.ps.indexOf(p);if(i<0||!px)return;const fee=p.fee??S.cfg.fee;
 const g=why==='Liquidation'?-p.margin:Math.max(-p.margin,(px-p.entry)*p.dir*p.qty-fee/100*(p.entry+px)*p.qty);
 S.bal+=g;S.ps.splice(i,1);S.trades.push({...p,exit:px,out:Date.now(),pnl:g,why});S.trades=S.trades.slice(-500)}
const body=c=>Math.abs(c.c-c.o),ratio=c=>c.h>c.l?body(c)/(c.h-c.l):0,ema=(a,n)=>a.reduce((e,c)=>e+(c.c-e)*2/(n+1),a[0].c);
function signal(C,f){const i=C.length-2,c=C[i],p=C[i-1],dir=c&&Math.sign(c.c-c.o);if(i<50||!dir)return;
 const w=C.slice(i-f.n,i),avg=C.slice(i-20,i).reduce((s,x)=>s+body(x),0)/20,names=[];
 if(f.bos&&ratio(c)>=.5&&(dir>0?c.c>Math.max(...w.map(x=>x.h))&&p.c<=Math.max(...w.map(x=>x.h)):c.c<Math.min(...w.map(x=>x.l))&&p.c>=Math.min(...w.map(x=>x.l))))names.push('BOS');
 if(f.engulf&&Math.sign(p.c-p.o)===-dir&&body(c)>body(p)&&(c.o-p.c)*dir<=c.c*1e-4&&(c.c-p.o)*dir>=0)names.push('Engulfing');
 if(f.maru&&ratio(c)>=.75&&body(c)>avg)names.push('Marubozu');
 const imp=f.retrace&&ratio(c)>=.7&&body(c)>avg;if(names.length+(imp?1:0)<f.need)return;
 if(f.trend){const h=C.slice(Math.max(0,i-150),i+1),fast=ema(h,20),slow=ema(h,50);if((fast-slow)*dir<=0||(c.c-slow)*dir<=0)return}
 return{dir,names,candle:c}}
const beat=d=>store().setJSON('_health',d);
export default async()=>{try{await run();await beat({lastRun:new Date().toISOString(),error:null})}catch(e){await beat({lastRun:new Date().toISOString(),error:String(e.message||e)});throw e}return new Response('ok')};
async function run(){const began=Date.now(),T=await tickers(),cache={};
 const get=(s,tf,n)=>cache[s+tf+n]||=candles(s,tf,n).catch(()=>[]);
 for(const [name] of users()){const S=await read(name);if(!S.running&&!S.ps.length)continue;const f=S.cfg;
  const mins={};for(const s of new Set([...S.ps.map(p=>p.sym),...Object.keys(S.wait)]))mins[s]=await get(s,'1m',200);
  const found={},id=Math.floor(began/MS[f.tf]);let done=S.scan?.id===id?S.scan.done:0,hits=S.scan?.id===id?S.scan.hits:0,total=0,ran=false;
  if(S.running&&!S.paused&&f.auto){
   const only=String(f.only).toUpperCase().split(/[\s,]+/).filter(Boolean);
   // every USDT futures pair, most traded first; each run continues where the last one stopped
   const L=Object.keys(T).filter(s=>T[s].vol>=f.minVol*1e6&&(!only.length||only.includes(s))).sort((a,b)=>T[b].vol-T[a].vol);total=L.length;
   while(done<L.length){const part=L.slice(done,done+12),fresh=part.some(s=>!cache[s+f.tf+200]);
    if(fresh&&Date.now()-began>17000)break;
    await Promise.all(part.map(async s=>{const g=signal(await get(s,f.tf,200),f);if(g)found[s]=g}));done+=part.length;ran=true;if(fresh)await wait(700)}
   hits+=Object.keys(found).length}
  await update(name,S=>{
   for(const p of [...S.ps]){for(const c of mins[p.sym]||[]){if(c.t<=p.seen)continue;const stop=p.dir>0?Math.max(p.sl,p.liq):Math.min(p.sl,p.liq);
      if(p.dir>0?c.l<=stop:c.h>=stop){exit(S,p,stop,stop===p.liq?'Liquidation':'SL');break}
      if(p.dir>0?c.h>=p.tp:c.l<=p.tp){exit(S,p,p.tp,'TP');break}if(c.t+6e4<=Date.now())p.seen=c.t}
    if(S.ps.includes(p)&&Date.now()>=(p.end??p.time+S.cfg.hold*MS[S.cfg.tf]))exit(S,p,T[p.sym]?.px,'Time')}
   const can=s=>S.running&&!S.paused&&S.cfg.auto&&!S.ps.some(p=>p.sym===s);
   for(const [s,q] of Object.entries(S.wait)){const px=T[s]?.px;if(Date.now()>q.until)delete S.wait[s];else if(can(s)&&(q.dir>0?px<=q.level:px>=q.level)){open(S,s,q.dir,px,q.candle,'50% retrace');delete S.wait[s]}}
   for(const [s,g] of Object.entries(found)){if(!can(s))continue;if(g.names.length)open(S,s,g.dir,T[s].px,g.candle,g.names.join('+'));
    else S.wait[s]={dir:g.dir,level:(g.candle.o+g.candle.c)/2,candle:g.candle,until:Date.now()+3*MS[S.cfg.tf]}}
   if(ran){S.scan={id,done,hits};S.note=`Last scan ${new Date().toISOString().slice(11,16)} UTC: ${done} of ${total} pairs checked, ${hits} signals this candle`}})}
}
export const config={schedule:'* * * * *'};
