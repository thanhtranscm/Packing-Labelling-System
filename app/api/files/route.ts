import {fileAccessIndex} from '@/lib/file-access';
import {parsePointer,readWorkspaceCore,readWorkspaceItems} from '@/lib/workspace-store';
import {bucket,db,identity,fail} from '@/lib/server';

type AccessEntry={all:Set<string>;visible:Set<string>;expiresAt:number};
type ItemEntry={ids:Set<string>;expiresAt:number};

const coreAccessCache=new Map<string,AccessEntry>();
const itemAccessCache=new Map<string,ItemEntry>();
const legacyAccessCache=new Map<string,AccessEntry>();

const inFlightCore=new Map<string,Promise<AccessEntry>>();
const inFlightItems=new Map<string,Promise<ItemEntry>>();
const inFlightLegacy=new Map<string,Promise<AccessEntry>>();

let restoredMetaCache:Record<string,any>|null=null;
let restoredMetaExpiresAt=0;
let restoredMetaInFlight:Promise<Record<string,any>>|null=null;

const CACHE_TTL_MS=120_000;
const RESTORED_META_TTL_MS=300_000;

function clearCompanyPrefix<T>(map:Map<string,T>,company:string){
 const prefix=`${company}:`;
 for(const k of map.keys()){
  if(k.startsWith(prefix))map.delete(k);
 }
}

function collectCoreFiles(core:any):AccessEntry{
 const all=new Set<string>();
 const visible=new Set<string>();
 for(const info of core?.information||[]){
  if(typeof info?.id==='string'&&info.id){
   all.add(info.id);
   visible.add(info.id);
  }
 }
 for(const m of core?.months||[]){
  const show=!!m?.show;
  for(const v of m?.versions||[]){
   if(typeof v?.fileId==='string'&&v.fileId){
    all.add(v.fileId);
    if(show)visible.add(v.fileId);
   }
  }
  for(const imp of m?.imports||[]){
   if(typeof imp?.fileId==='string'&&imp.fileId){
    all.add(imp.fileId);
    if(show)visible.add(imp.fileId);
   }
  }
 }
 return {all,visible,expiresAt:Date.now()+CACHE_TTL_MS};
}

function collectItemFiles(items:any[]):ItemEntry{
 const ids=new Set<string>();
 for(const item of items||[]){
  for(const v of item?.versions||[]){
   for(const im of v?.images||[]){
    if(typeof im?.id==='string'&&im.id)ids.add(im.id);
   }
  }
 }
 return {ids,expiresAt:Date.now()+CACHE_TTL_MS};
}

async function getCoreAccess(company:string,record:any,storageKey:string):Promise<AccessEntry>{
 const cacheKey=`${company}:${storageKey}`;
 const now=Date.now();
 const cached=coreAccessCache.get(cacheKey);
 if(cached&&cached.expiresAt>now)return cached;

 let pending=inFlightCore.get(cacheKey);
 if(!pending){
  pending=(async()=>{
   const core=await readWorkspaceCore(record);
   const entry=collectCoreFiles(core);
   clearCompanyPrefix(coreAccessCache,company);
   coreAccessCache.set(cacheKey,entry);
   return entry;
  })().finally(()=>{inFlightCore.delete(cacheKey);});
  inFlightCore.set(cacheKey,pending);
 }
 return pending;
}

async function getItemAccess(company:string,record:any,itemsKey:string):Promise<ItemEntry>{
 const cacheKey=`${company}:${itemsKey}`;
 const now=Date.now();
 const cached=itemAccessCache.get(cacheKey);
 if(cached&&cached.expiresAt>now)return cached;

 let pending=inFlightItems.get(cacheKey);
 if(!pending){
  pending=(async()=>{
   const items=await readWorkspaceItems(record);
   const entry=collectItemFiles(items);
   clearCompanyPrefix(itemAccessCache,company);
   itemAccessCache.set(cacheKey,entry);
   return entry;
  })().finally(()=>{inFlightItems.delete(cacheKey);});
  inFlightItems.set(cacheKey,pending);
 }
 return pending;
}

async function getLegacyAccess(company:string,record:any):Promise<AccessEntry>{
 const cacheKey=`${company}:${record.revision}`;
 const now=Date.now();
 const cached=legacyAccessCache.get(cacheKey);
 if(cached&&cached.expiresAt>now)return cached;

 let pending=inFlightLegacy.get(cacheKey);
 if(!pending){
  pending=(async()=>{
   const idx=await fileAccessIndex(record);
   const entry:AccessEntry={
    all:idx.all,
    visible:idx.visible,
    expiresAt:Date.now()+CACHE_TTL_MS
   };
   clearCompanyPrefix(legacyAccessCache,company);
   legacyAccessCache.set(cacheKey,entry);
   return entry;
  })().finally(()=>{inFlightLegacy.delete(cacheKey);});
  inFlightLegacy.set(cacheKey,pending);
 }
 return pending;
}

async function checkFileAccess(company:string,id:string,role:string){
 const meta:any=await db()
  .prepare('SELECT data,revision FROM workspaces WHERE company = ?')
  .bind(company)
  .first();
 if(!meta)throw Error('File unavailable');
 const pointer=parsePointer(meta.data);
 if(pointer.storageKey&&pointer.itemsKey){
  const [coreIdx,itemIdx]=await Promise.all([
   getCoreAccess(company,meta,pointer.storageKey),
   getItemAccess(company,meta,pointer.itemsKey)
  ]);
  meta.data=null;
  const exists=coreIdx.all.has(id)||itemIdx.ids.has(id);
  if(!exists)throw Error('File unavailable');
  if(role==='user'&&!coreIdx.visible.has(id)&&!itemIdx.ids.has(id))throw Error('Access denied');
  return;
 }
 const idx=await getLegacyAccess(company,meta);
 meta.data=null;
 if(!idx.all.has(id))throw Error('File unavailable');
 if(role==='user'&&!idx.visible.has(id))throw Error('Access denied');
}

async function getRestoredFileName(id:string):Promise<string|undefined>{
 const now=Date.now();
 if(!restoredMetaCache||restoredMetaExpiresAt<=now){
  if(!restoredMetaInFlight){
   restoredMetaInFlight=(async()=>{
    try{
     const restored=await bucket().get('_restored-file-metadata.json');
     restoredMetaCache=restored?JSON.parse(await restored.text()):{};
    }catch{
     restoredMetaCache={};
    }
    restoredMetaExpiresAt=Date.now()+RESTORED_META_TTL_MS;
    return restoredMetaCache!;
   })().finally(()=>{restoredMetaInFlight=null;});
  }
  await restoredMetaInFlight;
 }
 return restoredMetaCache?.[id]?.customMetadata?.name;
}

export async function POST(req:Request){
 try{
  const user=await identity();
  if(user.role==='user')throw Error('Access denied');
  const f=await req.formData();
  const file=f.get('file') as File,company=f.get('company') as string;
  if(!file||!['WSV','CTC'].includes(company)||file.size>25000000){
   throw Error('Choose a file smaller than 25 MB');
  }
  const id=company+'/'+crypto.randomUUID();
  await bucket().put(id,file.stream(),{
   httpMetadata:{contentType:file.type||'application/octet-stream'},
   customMetadata:{name:file.name}
  });
  return Response.json({id,name:file.name,type:file.type});
 }catch(e){
  return fail(e);
 }
}

export async function GET(req:Request){
 try{
  const user=await identity();
  const params=new URL(req.url).searchParams;
  const id=params.get('id')||'';
  if(!/^(WSV|CTC)\//.test(id))throw Error('Invalid file');
  const company=id.split('/')[0];

  await checkFileAccess(company,id,user.role);

  const obj=await bucket().get(id);
  if(!obj)return new Response('File unavailable',{status:404,headers:{'Cache-Control':'no-store'}});

  const etag=obj.httpEtag;
  const cacheHeaders={
   'Cache-Control':'private, max-age=31536000, immutable',
   ETag:etag,
   'X-Content-Type-Options':'nosniff',
   'Content-Security-Policy':"sandbox; default-src 'none'; style-src 'unsafe-inline'"
  };
  if(req.headers.get('if-none-match')===etag)return new Response(null,{status:304,headers:cacheHeaders});

  const filename=obj.customMetadata?.name||await getRestoredFileName(id);
  return new Response(obj.body,{
   headers:{
    'Content-Type':obj.httpMetadata?.contentType||'application/octet-stream',
    'Content-Disposition':`${params.get('download')==='1'?'attachment':'inline'}; filename*=UTF-8''${encodeURIComponent(filename||'file')}`,
    ...cacheHeaders
   }
  });
 }catch(e){
  return fail(e);
 }
}