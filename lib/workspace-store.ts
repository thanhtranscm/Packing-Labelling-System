import {bucket} from './server';
import {auditSummary} from './audit-summary';

export type ReadRunner=(name:string,fn:()=>Promise<any>,timeoutMs?:number)=>Promise<any>;
export type WorkspacePointer={storageKey?:string;itemsKey?:string};

export function parsePointer(raw:any):WorkspacePointer{
 const parsed=typeof raw==='string'?JSON.parse(raw):raw;
 if(!parsed||typeof parsed!=='object')return {};
 return {
  ...(typeof parsed.storageKey==='string'&&parsed.storageKey?{storageKey:parsed.storageKey}:{}),
  ...(typeof parsed.itemsKey==='string'&&parsed.itemsKey?{itemsKey:parsed.itemsKey}:{})
 };
}

// Retry only reads of the same immutable snapshot, never a write or an older revision.
async function readR2Json(key:string,label:string,read:ReadRunner=(_name,fn)=>fn()){
 let text='',snapshotSize=0;
 for(let attempt=0;attempt<2;attempt++){
  let abandoned=false;
  try{
   text=await read(`${label} ${attempt+1}`,async()=>{
    const object=await bucket().get(key);
    if(!object)throw Error(`${label} unavailable`);
    snapshotSize=object.size||snapshotSize;
    if(abandoned){void object.body?.cancel().catch(()=>{});throw Error(`${label} read abandoned`);}
    return object.text();
   },attempt===0?20000:30000);
   break;
  }catch(error){
   abandoned=true;
   const message=error instanceof Error?error.message:String(error);
   if(!/(timed out|temporar|network|connection|internal error|fetch failed)/i.test(message))throw error;
   if(attempt){
    if(!Number.isSafeInteger(snapshotSize)||snapshotSize<=0||snapshotSize>128*1024*1024)throw error;
    text=await read(`${label} range recovery`,async()=>{
     const chunkSize=1024*1024,count=Math.ceil(snapshotSize/chunkSize),parts:Uint8Array[]=new Array(count);let next=0;
     const worker=async()=>{while(next<count){const i=next++,offset=i*chunkSize,length=Math.min(chunkSize,snapshotSize-offset);const part=await bucket().get(key,{range:{offset,length}});if(!part)throw Error(`${label} range unavailable`);const bytes=new Uint8Array(await part.arrayBuffer());if(bytes.length!==length)throw Error(`${label} range incomplete`);parts[i]=bytes;}};
     await Promise.all(Array.from({length:Math.min(3,count)},worker));
     const decoder=new TextDecoder('utf-8',{fatal:true});return parts.map((part,i)=>decoder.decode(part,{stream:i<count-1})).join('');
    },30000);
    break;
   }
  }
 }
 return JSON.parse(text);
}

export async function readWorkspaceSplit(record:any,read:ReadRunner=(_name,fn)=>fn()):Promise<{core:any;items:any[];storageKey:string;itemsKey:string;isSplit:boolean}>{
 const stored=typeof record.data==='string'?JSON.parse(record.data):record.data;
 if(!stored?.storageKey){
  const {items,...core}=stored||{};
  return {core,items:Array.isArray(items)?items:[],storageKey:'',itemsKey:'',isSplit:false};
 }
 if(!stored.itemsKey){
  const full=await readR2Json(stored.storageKey,'workspace snapshot',read);
  const {items,...core}=full||{};
  return {core,items:Array.isArray(items)?items:[],storageKey:stored.storageKey,itemsKey:'',isSplit:false};
 }
 const [coreRaw,itemsRaw]=await Promise.all([
  readR2Json(stored.storageKey,'workspace core',read),
  readR2Json(stored.itemsKey,'workspace items',read)
 ]);
 if(coreRaw&&'items' in coreRaw)delete coreRaw.items;
 return {
  core:coreRaw||{},
  items:Array.isArray(itemsRaw)?itemsRaw:[],
  storageKey:stored.storageKey,
  itemsKey:stored.itemsKey,
  isSplit:true
 };
}

export async function readWorkspaceCore(record:any,read:ReadRunner=(_name,fn)=>fn()){
 const stored=typeof record.data==='string'?JSON.parse(record.data):record.data;
 if(!stored?.storageKey){
  const {items:_ignored,...core}=stored||{};
  return core;
 }
 const core=await readR2Json(stored.storageKey,stored.itemsKey?'workspace core':'workspace snapshot',read);
 if(core&&'items' in core)delete core.items;
 return core||{};
}

export async function readWorkspaceItems(record:any,read:ReadRunner=(_name,fn)=>fn()):Promise<any[]>{
 const stored=typeof record.data==='string'?JSON.parse(record.data):record.data;
 if(!stored?.storageKey)return Array.isArray(stored?.items)?stored.items:[];
 if(stored.itemsKey){
  const items=await readR2Json(stored.itemsKey,'workspace items',read);
  return Array.isArray(items)?items:[];
 }
 const full=await readR2Json(stored.storageKey,'workspace snapshot',read);
 return Array.isArray(full?.items)?full.items:[];
}

export async function workspaceData(record:any,read:ReadRunner=(_name,fn)=>fn()){
 const {core,items}=await readWorkspaceSplit(record,read);
 return {...core,items};
}

/** Offloads heavy version snapshots (result + items) and trims duplicate import order arrays before saving workspace JSON. */
export async function slimWorkspaceForStorage(company:string,data:any){
 if(!data||!Array.isArray(data.months))return;
 const uploads:Promise<any>[]=[];
 for(const m of data.months){
  if(Array.isArray(m?.versions)){
   for(const v of m.versions){
    if(v&&(v.result!==undefined||v.items!==undefined)){
     const snapshotKey=typeof v.snapshotKey==='string'&&v.snapshotKey.startsWith(company+'/snapshots/')?v.snapshotKey:`${company}/snapshots/${v.id||crypto.randomUUID()}.json`;
     const payload=JSON.stringify({result:v.result??null,items:v.items??null});
     uploads.push(bucket().put(snapshotKey,payload,{httpMetadata:{contentType:'application/json'}}));
     v.snapshotKey=snapshotKey;
     delete v.result;
     delete v.items;
    }
   }
  }
  if(Array.isArray(m?.imports)){
   for(const imp of m.imports){
    if(imp&&Array.isArray(imp.orders)){
     imp.orderCount=imp.orders.length;
     delete imp.orders;
    }
   }
  }
 }
 if(uploads.length)await Promise.all(uploads);
}

export async function readVersionSnapshot(company:string,snapshotKey:string){
 if(typeof snapshotKey!=='string'||!snapshotKey.startsWith(company+'/snapshots/'))throw Error('Invalid snapshot key');
 const object=await bucket().get(snapshotKey);
 if(!object)throw Error('Version snapshot unavailable');
 return JSON.parse(await object.text());
}

export function sameValue(a:any,b:any):boolean{
 if(Object.is(a,b))return true;
 if(!a||!b||typeof a!=='object'||typeof b!=='object')return false;
 if(Array.isArray(a)!==Array.isArray(b))return false;
 if(Array.isArray(a)){
  if(a.length!==b.length)return false;
  for(let i=0;i<a.length;i++)if(!sameValue(a[i],b[i]))return false;
  return true;
 }
 const ka=Object.keys(a),kb=Object.keys(b);
 if(ka.length!==kb.length)return false;
 for(const k of ka)if(!Object.prototype.hasOwnProperty.call(b,k)||!sameValue(a[k],b[k]))return false;
 return true;
}

export function auditChanges(before:any,after:any){
 const changes:any[]=[];
 const describe=(v:any)=>v?.orders&&(v?.result||v?.snapshotKey)?{name:v.name,created:v.created,POs:v.orders.map((o:any)=>o.factoryPo||o.onPo),pairs:v.orders.reduce((n:number,o:any)=>n+(o.total||0),0),actor:v.actor}:v;
 function walk(a:any,b:any,path:string){
  if(Object.is(a,b))return;
  if(Array.isArray(a)&&Array.isArray(b)){
   if(a.length===0&&b.length===0)return;
   let allWithId=true;
   for(let i=0;i<a.length;i++){const v=a[i];if(!v||typeof v!=='object'||!v.id){allWithId=false;break;}}
   if(allWithId)for(let i=0;i<b.length;i++){const v=b[i];if(!v||typeof v!=='object'||!v.id){allWithId=false;break;}}
   if(allWithId){
    const x=new Map<any,any>(),y=new Map<any,any>(),ids=new Set<any>();
    for(let i=0;i<a.length;i++){x.set(a[i].id,a[i]);ids.add(a[i].id);}
    for(let i=0;i<b.length;i++){y.set(b[i].id,b[i]);ids.add(b[i].id);}
    for(const id of ids){
     const old=x.get(id),cur=y.get(id),v=cur||old;
     const label=v.destination?`${v.destination} No.${v.list_no}`:v.name||v.item_code||v.factoryPo||v.onPo||v.text||id;
     walk(old,cur,path+' / '+label);
    }
    return;
   }
   if(sameValue(a,b))return;
   changes.push({path,before:describe(a),after:describe(b)});
   return;
  }
  if(a&&b&&typeof a==='object'&&typeof b==='object'&&!Array.isArray(a)&&!Array.isArray(b)){
   const keys=new Set([...Object.keys(a),...Object.keys(b)]);
   for(const key of keys)walk(a[key],b[key],path?path+'.'+key:key);
   return;
  }
  changes.push({path,before:describe(a),after:describe(b)});
 }
 walk(before,after,'');
 return {changes};
}

/** The optimistic write and its audit record commit in one D1 transaction. */
export async function commitWorkspace(database:any,company:string,revision:number,storageKey:string,actor:string,action:string,detail:any,itemsKey?:string){
 const pointer=JSON.stringify({storageKey,...(itemsKey?{itemsKey}:{})});
 let auditDetail=JSON.stringify(detail);
 // Keep large change records in R2; D1 rows have a 2 MB limit.
 if(auditDetail.length>400_000&&new TextEncoder().encode(auditDetail).byteLength>512_000){
  const auditKey=company+'/audit/'+crypto.randomUUID();
  await bucket().put(auditKey,auditDetail,{httpMetadata:{contentType:'application/json'}});
  const summary=auditSummary(detail,action,true).slice(0,120).map(row=>({label:row.label.slice(0,300),before:row.before.slice(0,1000),after:row.after.slice(0,1000)}));
  auditDetail=JSON.stringify({storageKey:auditKey,summary});
 }
 const results=await database.batch([
  database.prepare('UPDATE workspaces SET data = ?, revision = revision + 1 WHERE company = ? AND revision = ?').bind(pointer,company,revision),
  database.prepare('INSERT INTO audit(company,actor,action,detail,created) SELECT ?,?,?,?,? WHERE EXISTS (SELECT 1 FROM workspaces WHERE company = ? AND revision = ? AND data = ?)').bind(company,actor,action,auditDetail,new Date().toISOString(),company,revision+1,pointer),
 ]);
 return results[0].meta.changes>0;
}