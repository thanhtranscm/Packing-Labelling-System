import {visiblePoMonthNotices,applyPoMonthNotices} from '@/lib/po-month-notices';
import {readStage} from '@/lib/read-stage';
import {validateImageMonthChanges,validateVersionImages,validatePerSkuPoSelection} from '@/lib/image-application';
import {syncStandard,isPerSkuImage,standardImageVersion} from '@/lib/material-state';
import {reconcileSummaryRows} from '@/lib/order-rows';
import {workspaceData,auditChanges,commitWorkspace,sameValue,slimWorkspaceForStorage,readVersionSnapshot} from '@/lib/workspace-store';
import {db,bucket,identity,fail} from '@/lib/server';
import {prepareMonthSettings,validateSizeProfile} from '@/lib/size-settings';
import {validateWorkspaceShape,validateWorkspaceCompany} from '@/lib/workspace-validation';
import {makeWorkspace} from '@/lib/bootstrap';
import {validateStandardAdditions} from '@/lib/master-validation';
import {defaultSettings} from '@/lib/model';
import {sortMonths,formatIsoDate,formatMonthName,makeMonthId,monthPeriodSignature,type ExgoSlot} from '@/lib/month-order';

let isolateBornAt=Date.now();
let lastHeavyAt=0;
let lastErrorAt=0;
let heavyWriteCount=0;

function markHeavy(bytes:number){
 if(bytes>=3*1048576){
  const now=Date.now();
  if(now-lastHeavyAt>30000)heavyWriteCount=0;
  lastHeavyAt=now;
  heavyWriteCount++;
 }
}

function purgeDeletedMonthRefs(data:any,targetMonthId:string){
 if(!targetMonthId)return;
 for(const item of data.items||[]){
  for(const v of item.versions||[]){
   if(Array.isArray(v.months)){
    v.months=v.months.filter((id:string)=>id!==targetMonthId);
   }
   for(const im of v.images||[]){
    if(Array.isArray(im.months)&&im.months.includes(targetMonthId)){
     im.months=im.months.filter((id:string)=>id!==targetMonthId);
     if(!im.months.length)im.poIds=[];
    }
   }
  }
 }
 if(Array.isArray(data.poMonthNotices)){
  data.poMonthNotices=data.poMonthNotices.filter((n:any)=>n?.sourceMonthId!==targetMonthId);
 }
}

function parseValidatedExgoSlots(year:number,month:number,rawSlots:any):ExgoSlot[]{
 if(!Array.isArray(rawSlots))return [];
 if(rawSlots.length>31)throw Error('Too many EXGO dates.');
 const maxDay=new Date(Date.UTC(year,month,0)).getUTCDate();
 const seen=new Set<number>();
 const slots:ExgoSlot[]=[];
 for(const raw of rawSlots){
  if(!raw||typeof raw!=='object')throw Error('Invalid EXGO slot.');
  const rawDay=raw.day;
  if(rawDay===''||rawDay===undefined||rawDay===null)continue;
  const day=Number(rawDay);
  if(!Number.isInteger(day)||day<1||day>maxDay)throw Error(`Invalid EXGO day (1–${maxDay}).`);
  if(seen.has(day))throw Error(`Duplicate EXGO day: ${day}.`);
  seen.add(day);
  const prefix=String(raw.prefix??'').trim();
  if(prefix.length>50)throw Error('EXGO prefix is too long.');
  slots.push({day,...(prefix?{prefix}:{})});
 }
 return slots.sort((a,b)=>a.day-b.day);
}

function buildExgoMetadata(year:number,month:number,slots:ExgoSlot[],fallbackPrefix=''){
 const cleanFallback=String(fallbackPrefix??'').trim();
 if(cleanFallback.length>50)throw Error('EXGO prefix is too long.');
 const exgoDates=slots.map(s=>formatIsoDate(year,month,s.day));
 const slotPrefixes=[...new Set(slots.map(s=>s.prefix).filter(Boolean) as string[])];
 const prefix=slotPrefixes.length?slotPrefixes.join(' / '):cleanFallback;
 const baseName=formatMonthName(year,month,slots);
 const name=!slots.length&&prefix?`${prefix} ${baseName}`:baseName;
 return {
  exgoSlots:slots,
  day:slots[0]?.day??null,
  exgoDate:exgoDates[0]||'',
  exgoDates,
  prefix,
  name
 };
}

function sameMonthSlotIdentity(m:any,year:number,month:number,slots:ExgoSlot[],prefix:string){
 const sig=monthPeriodSignature({year,month,exgoSlots:slots});
 return monthPeriodSignature(m)===sig&&String(m.prefix||'').trim().toUpperCase()===String(prefix||'').trim().toUpperCase();
}

function validateItemsPayload(beforeItems:any[],rawItems:any[]){
 validateStandardAdditions(beforeItems,rawItems);
 validateImageMonthChanges(beforeItems,rawItems);
 const nextItems=syncStandard(beforeItems,rawItems);
 for(const m of nextItems){
  const vs=m.versions||[];
  if(new Set(vs.map((v:any)=>JSON.stringify([String(v.item_code||'').trim().toUpperCase().replace(/×/g,'*').replace(/\s+/g,' '),String(v.description||'').trim().toUpperCase().replace(/×/g,'*').replace(/\s+/g,' ')]))).size!==vs.length)throw Error('Duplicate item code and description version');
  if(vs.filter((v:any)=>v.all).length>1)throw Error('Only one default version per No.');
  const months=vs.flatMap((v:any)=>v.months);
  if(new Set(months).size!==months.length)throw Error('Conflicting version month assignments');
  for(const v of vs){
   validateVersionImages(v.images||[]);
   if(vs.length>1&&(v.images||[]).some((im:any)=>im.months.some((id:string)=>!v.months.includes(id))))throw Error('Image month is outside version coverage');
  }
 }
 return nextItems;
}

function diffChangedItems(beforeItems:any[],nextItems:any[]){
 const beforeMap=new Map<string,string>(beforeItems.map((m:any)=>[m.id,JSON.stringify(m)]));
 const nextMap=new Map<string,string>(nextItems.map((m:any)=>[m.id,JSON.stringify(m)]));
 return auditChanges(
  {items:beforeItems.filter((m:any)=>beforeMap.get(m.id)!==nextMap.get(m.id))},
  {items:nextItems.filter((m:any)=>beforeMap.get(m.id)!==nextMap.get(m.id))}
 );
}

function timedJson(body:any,t0:number,bytes=0){
 return Response.json(body,{headers:{'X-Worker-Ms':String(Date.now()-t0),...(bytes?{'X-Workspace-Bytes':String(bytes)}:{})}});
}

export async function GET(req:Request){
 const t0=Date.now();
 try{
  const url=new URL(req.url);
  if(url.searchParams.get('ping')==='1'){
   const now=Date.now();
   const sinceErrorMs=lastErrorAt>0?now-lastErrorAt:999999;
   const sinceHeavyMs=lastHeavyAt>0?now-lastHeavyAt:999999;
   const requiredRestMs=Math.max(
    sinceErrorMs<10000?10000:0,
    heavyWriteCount>=3?14000:heavyWriteCount===2?9000:heavyWriteCount===1?5000:0
   );
   const cooling=sinceErrorMs<10000||sinceHeavyMs<requiredRestMs;
   return Response.json(
    {ok:true,ts:now,cooling,sinceHeavyMs,sinceErrorMs,heavyWriteCount,isolateAgeMs:now-isolateBornAt},
    {headers:{'Cache-Control':'no-store','X-Worker-Ms':String(now-t0)}}
   );
  }
  const user=await readStage('account/database',()=>identity());
  const company=url.searchParams.get('company');
  if(!['WSV','CTC'].includes(company||''))throw Error('Invalid workspace');
  if(url.searchParams.get('ppOnly')==='1'){
   let ppWorkspace:any=null;
   try{
    const ppObj=await bucket().get(`${company}/pp-workspace.json`);
    if(ppObj)ppWorkspace=await ppObj.json();
   }catch{}
   return timedJson({ppWorkspace},t0);
  }
  const snapshotKey=url.searchParams.get('snapshotKey');
  if(snapshotKey){
   const snap=await readStage('version snapshot',()=>readVersionSnapshot(company!,snapshotKey));
   return timedJson(snap,t0);
  }
  let r:any=await readStage('workspace database',()=>db().prepare('SELECT * FROM workspaces WHERE company = ?').bind(company).first());
  if(!r){
   const data=makeWorkspace(company!);
   await db().prepare('INSERT OR IGNORE INTO workspaces(company,data,revision) VALUES(?,?,0)').bind(company,JSON.stringify(data)).run();
   r=await db().prepare('SELECT * FROM workspaces WHERE company = ?').bind(company).first();
  }
  const data=await workspaceData(r,readStage);
  if(r)r.data=null;
  if(!data.ppWorkspace){
   try{
    const ppObj=await bucket().get(`${company}/pp-workspace.json`);
    if(ppObj)data.ppWorkspace=await ppObj.json();
   }catch{}
  }
  if(user.role==='user'){
   data.months=(data.months||[]).filter((m:any)=>m.show);
   data.poMonthNotices=visiblePoMonthNotices(data.poMonthNotices,data.months);
  }
  data.workspaceCompany=company;
  const payload=JSON.stringify({data,revision:r.revision,user});
  return new Response(payload,{headers:{'Content-Type':'application/json','X-Worker-Ms':String(Date.now()-t0),'X-Workspace-Bytes':String(payload.length)}});
 }catch(e){lastErrorAt=Date.now();return fail(e);}
}

export async function PUT(req:Request){
 const t0=Date.now();
 try{
  const user=await identity();
  if(user.role==='user')throw Error('Access denied');
  const {company,data,revision,action}=await req.json() as any;
  if(!['WSV','CTC'].includes(company))throw Error('Invalid workspace');
  validateWorkspaceCompany(data,company);
  if(!Number.isSafeInteger(revision)||revision<0)throw Error('Invalid revision');
  const old:any=await db().prepare('SELECT data FROM workspaces WHERE company = ? AND revision = ?').bind(company,revision).first();
  if(!old)return Response.json({error:'Workspace changed in another session. Reload before saving.'},{status:409});
  let before:any=await workspaceData(old);
  old.data=null;
  const monthsOrProfilesChanged=!sameValue(before.months,data.months)||!sameValue(before.profiles,data.profiles);
  if(monthsOrProfilesChanged)reconcileSummaryRows(data);
  validateWorkspaceShape(data);
  const itemsChanged=!sameValue(before.items,data.items);
  if(itemsChanged)data.items=validateItemsPayload(before.items,data.items);
  data.workspaceCompany=company;
  for(const p of data.profiles)validateSizeProfile(p);
  if(monthsOrProfilesChanged){
   data.months=data.months.map((m:any)=>{
    for(const p of m.profiles||data.profiles)validateSizeProfile(p);
    if(m.status==='Reroute'&&m.versions.length<2)throw Error('Reroute requires two Excel versions');
    return prepareMonthSettings(m,data);
   });
  }
  const auditBefore:any={},auditAfter:any={};
  for(const k of Object.keys({...before,...data})){
   if(k==='workspaceCompany'||k==='items'||k==='ppWorkspace')continue;
   if(!sameValue(before[k],data[k])){auditBefore[k]=before[k];auditAfter[k]=data[k];}
  }
  const detail=auditChanges(auditBefore,auditAfter);
  if(itemsChanged){
   const itemDetail=diffChangedItems(before.items,data.items);
   if(itemDetail?.changes?.length)detail.changes=[...(detail.changes||[]),...itemDetail.changes];
  }
  before=null;
  const ppBackup=data.ppWorkspace;
  if(ppBackup&&typeof ppBackup==='object'){
   await bucket().put(`${company}/pp-workspace.json`,JSON.stringify(ppBackup),{httpMetadata:{contentType:'application/json'}});
   delete data.ppWorkspace;
  }
  await slimWorkspaceForStorage(company,data);
  const storageKey=company+'/workspace/'+crypto.randomUUID();
  const serializedData=JSON.stringify(data);
  markHeavy(serializedData.length);
  await bucket().put(storageKey,serializedData,{httpMetadata:{contentType:'application/json'}});
  const committed=await commitWorkspace(db(),company,revision,storageKey,user.email,action||'Updated workspace',detail);
  if(!committed)return Response.json({error:'Concurrent edit: reload and retry.'},{status:409});
  if(ppBackup)data.ppWorkspace=ppBackup;
  return Response.json({revision:revision+1,data},{headers:{'X-Worker-Ms':String(Date.now()-t0),'X-Workspace-Bytes':String(serializedData.length)}});
 }catch(e){lastErrorAt=Date.now();return fail(e);}
}

// Narrow writes avoid uploading/downloading the complete workspace for targeted updates.
export async function PATCH(req:Request){
 const t0=Date.now();
 try{
 const user=await identity();if(user.role==='user')throw Error('Access denied');
 const input:any=await req.json(),{company,revision,monthId,operation}=input;
 if(operation==='pp-workspace'){
  if(!['WSV','CTC'].includes(company))throw Error('Invalid workspace');
  const nextPp=input.ppWorkspace;
  if(!nextPp||typeof nextPp!=='object')throw Error('Invalid PP workspace data');
  const serializedPp=JSON.stringify(nextPp);
  await bucket().put(`${company}/pp-workspace.json`,serializedPp,{httpMetadata:{contentType:'application/json'}});
  return timedJson({revision:Number.isSafeInteger(revision)?revision:0,ppWorkspace:nextPp},t0,serializedPp.length);
 }
 const workspaceOps=['quantity-basis','po-month-notices','items','reuse','image-coverage','create-month','delete-month','default-settings-month','exgo-calendar','reuse-rules','information','balance-rule','rename-workspace'];
 const monthOps=['visibility','import','month-update'];
 if(!['WSV','CTC'].includes(company)||!Number.isSafeInteger(revision)||revision<0||(!workspaceOps.includes(operation)&&typeof monthId!=='string')||![...workspaceOps,...monthOps].includes(operation))throw Error('Invalid workspace update');
 const database=db(),storage=bucket(),record:any=await database.prepare('SELECT data FROM workspaces WHERE company = ? AND revision = ?').bind(company,revision).first();
 if(!record)return Response.json({error:'Workspace changed in another session. Reload before saving.'},{status:409});
 const data=await workspaceData(record);
 record.data=null;

 const commitSlim=async(action:string,detail:any,responseBody:any)=>{
  if(data.ppWorkspace)delete data.ppWorkspace;
  await slimWorkspaceForStorage(company,data);
  const serialized=JSON.stringify(data);
  const bytes=serialized.length;
  data.items=null;
  data.months=null;
  markHeavy(bytes);
  const key=company+'/workspace/'+crypto.randomUUID();
  await storage.put(key,serialized,{httpMetadata:{contentType:'application/json'}});
  if(!await commitWorkspace(database,company,revision,key,user.email,action,detail))return Response.json({error:'Concurrent edit: reload and retry.'},{status:409});
  return timedJson({revision:revision+1,...responseBody},t0,bytes);
 };

 if(operation==='create-month'){
  const year=Number(input.year),month=Number(input.month);
  const exgoYear=Number(input.exgoYear),exgoMonth=Number(input.exgoMonth);
  if(!Number.isInteger(exgoYear)||exgoYear<2020||exgoYear>2100||!Number.isInteger(exgoMonth)||exgoMonth<1||exgoMonth>12)throw Error('Invalid EXGO start year or month.');
  if(!Number.isInteger(month)||!Number.isInteger(year)||month<1||month>12||year<2020||year>2100)throw Error('Invalid month');
  const rawSlots=Array.isArray(input.exgoSlots)?input.exgoSlots:[{day:input.day,prefix:input.prefix}];
  const slots=parseValidatedExgoSlots(year,month,rawSlots);
  const meta=buildExgoMetadata(year,month,slots,input.prefix);
  const baseId=makeMonthId(year,month,slots);
  const id=!slots.length&&meta.prefix?`${baseId}-${meta.prefix.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'')}`:baseId;
  if((data.months||[]).some((m:any)=>m.id===id||sameMonthSlotIdentity(m,year,month,slots,meta.prefix)))throw Error('Month with the same EXGO date(s) and prefix already exists.');
  purgeDeletedMonthRefs(data,id);
  const templateMonth=(data.defaultSettingsMonthId&&(data.months||[]).find((m:any)=>m.id===data.defaultSettingsMonthId))||(input.fallbackMonthId&&(data.months||[]).find((m:any)=>m.id===input.fallbackMonthId))||data.months?.[0];
  const templateProfiles=templateMonth?.profiles?.length?templateMonth.profiles:data.profiles;
  const templateProfileId=templateMonth?.profileId||templateProfiles?.[0]?.id||'adult';
  let newMonth:any={
   id,year,month,...meta,
   status:'Active',show:true,
   exgoCalendar:{year:exgoYear,month:exgoMonth,overrides:{}},
   settings:structuredClone(templateMonth?.settings||defaultSettings),
   profiles:structuredClone(templateProfiles),
   profileId:templateProfileId,
   orders:[],latest:[],versions:[]
  };
  newMonth=prepareMonthSettings(newMonth,data);
  data.months=sortMonths([...(data.months||[]),newMonth]);
  return commitSlim('Created month',{changes:[{path:'months / '+newMonth.name,before:null,after:{id:newMonth.id,name:newMonth.name,exgoSlots:slots,prefix:meta.prefix}}]},{month:newMonth,items:data.items,poMonthNotices:data.poMonthNotices||[]});
 }

 if(operation==='delete-month'){
  const target=(data.months||[]).find((m:any)=>m.id===input.targetMonthId);
  if(!target)throw Error('Month unavailable');
  data.months=(data.months||[]).filter((m:any)=>m.id!==input.targetMonthId);
  purgeDeletedMonthRefs(data,input.targetMonthId);
  if(data.defaultSettingsMonthId===input.targetMonthId)data.defaultSettingsMonthId='';
  return commitSlim('Deleted month',{changes:[{path:'months / '+target.name,before:{id:target.id,name:target.name},after:null}]},{deletedMonthId:input.targetMonthId,defaultSettingsMonthId:data.defaultSettingsMonthId||'',items:data.items,poMonthNotices:data.poMonthNotices||[]});
 }

 if(operation==='default-settings-month'){
  const nextId=typeof input.defaultSettingsMonthId==='string'?input.defaultSettingsMonthId:'';
  if(nextId&&!(data.months||[]).some((m:any)=>m.id===nextId))throw Error('Month unavailable');
  const before=data.defaultSettingsMonthId||'';
  if(before===nextId)return timedJson({revision,defaultSettingsMonthId:nextId},t0);
  data.defaultSettingsMonthId=nextId;
  return commitSlim(input.action||'Updated default settings month',{changes:[{path:'defaultSettingsMonthId',before,after:nextId}]},{defaultSettingsMonthId:nextId});
 }

 if(operation==='exgo-calendar'){
  const cal=input.calendar;
  if(!cal||!Number.isInteger(cal.year)||cal.year<2020||cal.year>2100||!Number.isInteger(cal.month)||cal.month<1||cal.month>12||Object.values(cal.overrides||{}).some((y:any)=>!Number.isInteger(y)||y<2020||y>2100))throw Error('Invalid EXGO year/month');
  const targets=new Set<string>(Array.isArray(input.targetMonths)?input.targetMonths:[]);
  if(!targets.size)throw Error('Select at least one month.');
  const updatedCalendars:Record<string,any>={};
  const changes:any[]=[];
  for(const m of data.months||[]){
   if(!targets.has(m.id))continue;
   const prev=m.exgoCalendar||{};
   const nextCal={year:cal.year,month:cal.month,overrides:m.id===input.activeMonthId?(cal.overrides||{}):{...(prev.overrides||{})}};
   changes.push({path:'months / '+m.name+'.exgoCalendar',before:prev,after:nextCal});
   m.exgoCalendar=nextCal;
   updatedCalendars[m.id]=nextCal;
  }
  return commitSlim('Updated EXGO calendar for selected months',{changes},{updatedCalendars});
 }

 if(operation==='reuse-rules'){
  if(!Array.isArray(input.reuse))throw Error('Invalid reuse criteria');
  const detail=auditChanges({reuse:data.reuse||[]},{reuse:input.reuse});
  data.reuse=input.reuse;
  return commitSlim('Saved reuse criteria',detail,{reuse:data.reuse});
 }

 if(operation==='information'){
  if(!Array.isArray(input.information))throw Error('Invalid general information');
  const detail=auditChanges({information:data.information||[]},{information:input.information});
  data.information=input.information;
  return commitSlim(input.action||'Updated general information',detail,{information:data.information});
 }

 if(operation==='balance-rule'){
  const detail=auditChanges({balanceReviewRule:data.balanceReviewRule,balanceReviewColumns:data.balanceReviewColumns},{balanceReviewRule:input.balanceReviewRule,balanceReviewColumns:input.balanceReviewColumns});
  data.balanceReviewRule=input.balanceReviewRule;
  data.balanceReviewColumns=input.balanceReviewColumns;
  return commitSlim('Updated balance review settings',detail,{balanceReviewRule:data.balanceReviewRule,balanceReviewColumns:data.balanceReviewColumns});
 }

 if(operation==='rename-workspace'){
  const name=String(input.name||'').trim();
  if(!name)throw Error('Enter a name');
  const before=data.name;
  data.name=name;
  return commitSlim('Renamed workspace',{changes:[{path:'name',before,after:name}]},{name});
 }

 if(operation==='po-month-notices'){
  const result=applyPoMonthNotices(data,input.changes);if(!result.changes.length)return timedJson({revision,notes:result.notes},t0);
  data.poMonthNotices=result.notes;
  return commitSlim('Updated PO month notices',{changes:result.changes},{notes:result.notes});
 }

 if(operation==='quantity-basis'){
  if(!Array.isArray(input.changes)||!input.changes.length||input.changes.length>data.items.length)throw Error('Invalid material settings changes');
  const ids=new Set<string>(),items=new Map<string,any>(data.items.map((m:any)=>[m.id,m])),changes:any[]=[],updatedIds=new Set<string>();
  for(const change of input.changes){
   if(typeof change.id!=='string'||ids.has(change.id))throw Error('Invalid or duplicate material setting');
   if(change.quantityBasis!==undefined&&!['pair','carton'].includes(change.quantityBasis))throw Error('Invalid calculation basis');
   if(change.imageMode!==undefined&&!['single','sku'].includes(change.imageMode))throw Error('Invalid image mode');
   if(change.perSkuImage!==undefined&&typeof change.perSkuImage!=='boolean')throw Error('Invalid SKU image setting');
   ids.add(change.id);const item=items.get(change.id);if(!item)throw Error('Save new No. or version with Save all before changing settings.');
   if(change.quantityBasis!==undefined&&item.quantityBasis!==change.quantityBasis){
    changes.push({path:'items / '+item.destination+' No.'+item.list_no+'.quantityBasis',before:item.quantityBasis,after:change.quantityBasis});
    item.quantityBasis=change.quantityBasis;
    updatedIds.add(item.id);
   }
   const hasSkuUpdate=change.perSkuImage!==undefined||change.imageMode!==undefined;
   if(hasSkuUpdate){
    const nextPerSku=typeof change.perSkuImage==='boolean'?change.perSkuImage:change.imageMode==='sku';
    const prevPerSku=!!item.perSkuImage||item.imageMode==='sku';
    const nextMode=nextPerSku?'sku':'single';
    if(prevPerSku!==nextPerSku||item.imageMode!==nextMode){
     changes.push({path:'items / '+item.destination+' No.'+item.list_no+'.perSkuImage',before:prevPerSku,after:nextPerSku});
     item.perSkuImage=nextPerSku;
     item.imageMode=nextMode;
     updatedIds.add(item.id);
     if(item.destination==='STANDARD'){
      for(const other of data.items){
       if(other.destination!=='STANDARD'&&other.list_no===item.list_no&&(other.standardId===item.id||other.item_code===item.item_code)){
        other.perSkuImage=nextPerSku;
        other.imageMode=nextMode;
        updatedIds.add(other.id);
       }
      }
     }
    }
   }
  }
  const basisPayload=[...new Set([...ids,...updatedIds])].map(id=>{const m=items.get(id);const perSku=!!m?.perSkuImage||m?.imageMode==='sku';return {id,quantityBasis:m?.quantityBasis,perSkuImage:perSku,imageMode:perSku?'sku':'single'};});
  if(!changes.length)return timedJson({revision,basis:basisPayload},t0);
  return commitSlim('Updated calculation basis & SKU image settings',{changes},{basis:basisPayload});
 }

 if(operation==='image-coverage'){
  const {itemId,versionId,imageId}=input;
  const months=Array.isArray(input.months)?[...new Set<string>(input.months.filter((x:any)=>typeof x==='string'))]:[];
  const targetPoIds=Array.isArray(input.poIds)?[...new Set<string>(input.poIds.filter((x:any)=>typeof x==='string'))]:[];
  const item=data.items.find((m:any)=>m.id===itemId);
  const version=item?.versions?.find((v:any)=>v.id===versionId);
  const targetImage=version?.images?.find((im:any)=>im.id===imageId);
  if(!targetImage)throw Error('Save the new No., version, or image first.');
  if(item.destination!=='STANDARD'&&standardImageVersion(data.items,version,undefined,item)){
   throw Error('This version inherits images from STANDARD. Edit image coverage in STANDARD instead.');
  }
  if(months.length>1)throw Error('Each image can only be applied to one month.');
  if(item.versions.length>1&&months.some((id:string)=>!version.months.includes(id)))throw Error('Image month is outside version coverage');
  const activeMonth=months[0]||'';
  const perSku=isPerSkuImage(data.items,item.destination,item.list_no,version.item_code,{description:version.description});
  if(perSku&&activeMonth&&targetPoIds.length>1){
   const monthObj=(data.months||[]).find((m:any)=>m.id===activeMonth);
   if(monthObj)validatePerSkuPoSelection(targetPoIds,monthObj);
  }
  const prevItem=structuredClone(item);
  for(const im of version.images){
   if(im.id===imageId){
    im.months=months;
    im.poIds=activeMonth?targetPoIds:[];
   }else if(activeMonth&&(im.months||[]).includes(activeMonth)){
    const otherPoIds=Array.isArray(im.poIds)?im.poIds:[];
    if(!targetPoIds.length){
     if(!otherPoIds.length){
      im.months=im.months.filter((id:string)=>id!==activeMonth);
      im.poIds=[];
     }
    }else if(otherPoIds.length){
     const remaining=otherPoIds.filter((id:string)=>!targetPoIds.includes(id));
     im.poIds=remaining;
     if(!remaining.length)im.months=im.months.filter((id:string)=>id!==activeMonth);
    }
   }
  }
  validateVersionImages(version.images);
  const prevMap=new Map<string,string>();
  const affectedBefore:any[]=[prevItem];
  prevMap.set(prevItem.id,JSON.stringify(prevItem));
  if(item.destination==='STANDARD'){
   for(const m of data.items){
    if(m.destination!=='STANDARD'&&(m.versions||[]).some((v:any)=>v.standardVersionId===version.id)){
     affectedBefore.push(structuredClone(m));
     prevMap.set(m.id,JSON.stringify(m));
    }
   }
  }
  const beforeForSync=data.items.map((m:any)=>m.id===prevItem.id?prevItem:m);
  validateImageMonthChanges(beforeForSync,data.items);
  data.items=syncStandard(beforeForSync,data.items);
  const changedItems=data.items.filter((m:any)=>prevMap.has(m.id)&&prevMap.get(m.id)!==JSON.stringify(m));
  const detail=auditChanges({items:affectedBefore.filter((m:any)=>changedItems.some((c:any)=>c.id===m.id))},{items:changedItems});
  return commitSlim(input.action||'Country saved',detail,{changedItems});
 }

 if(operation==='items'){
  if(!Array.isArray(input.items))throw Error('Invalid items');
  const beforeItems=data.items;
  const nextItems=validateItemsPayload(beforeItems,input.items);
  input.items=null;
  data.items=nextItems;
  const detail=diffChangedItems(beforeItems,nextItems);
  return commitSlim(input.action||'Country saved',detail,{items:nextItems});
 }

 if(operation==='reuse'){
  if(!Array.isArray(input.changes)||!input.changes.length)throw Error('Invalid reuse update');
  const itemMap=new Map<string,any>(data.items.map((m:any)=>[m.id,m]));
  const changes:any[]=[];
  for(const change of input.changes){
   const item=itemMap.get(change.itemId);
   const version=item?.versions?.find((v:any)=>v.id===change.versionId);
   const image=version?.images?.find((im:any)=>im.id===change.imageId);
   if(!image)throw Error('Image no longer exists');
   const nextConditions=Array.isArray(change.conditions)?change.conditions:[];
   const prevConditions=Array.isArray(image.conditions)?image.conditions:[];
   if(image.reuse!==change.reuse||JSON.stringify(prevConditions)!==JSON.stringify(nextConditions)){
    changes.push({
     path:`items / ${item.destination} No.${item.list_no} / ${version.item_code} / ${image.name}`,
     before:{reuse:image.reuse,conditions:prevConditions},
     after:{reuse:change.reuse,conditions:nextConditions}
    });
   }
   image.conditions=nextConditions;
   image.reuse=change.reuse;
   if(item.destination==='STANDARD'){
    for(const other of data.items){
     if(other.destination==='STANDARD')continue;
     for(const ov of other.versions||[]){
      for(const oim of ov.images||[]){
       if(oim.id===image.id){
        oim.conditions=[...nextConditions];
        oim.reuse=change.reuse;
       }
      }
     }
    }
   }
  }
  const nextItems=data.items;
  if(!changes.length)return timedJson({revision,items:nextItems},t0);
  return commitSlim('Image reuse updated',{changes},{items:nextItems});
 }

 const index=data.months.findIndex((m:any)=>m.id===monthId);if(index<0)throw Error('Month unavailable');
 const previous=data.months[index];let detail:any,action:string,result:any;
 if(operation==='visibility'){
  if(typeof input.show!=='boolean')throw Error('Invalid visibility');
  if(previous.show===input.show)return timedJson({revision,show:input.show},t0);
  data.months[index]={...previous,show:input.show};action='Month visibility changed';detail={changes:[{path:'months / '+previous.name+'.show',before:previous.show,after:input.show}]};result={show:input.show};
 }else if(operation==='month-update'){
  if(!input.changes||typeof input.changes!=='object')throw Error('Invalid month update');
  const nextChanges={...input.changes};
  if(Array.isArray(nextChanges.exgoSlots)){
   const slots=parseValidatedExgoSlots(previous.year,previous.month,nextChanges.exgoSlots);
   const meta=buildExgoMetadata(previous.year,previous.month,slots,nextChanges.prefix??'');
   if(data.months.some((m:any)=>m.id!==previous.id&&sameMonthSlotIdentity(m,previous.year,previous.month,slots,meta.prefix)))throw Error('Another month already uses the exact same EXGO date(s) and prefix.');
   Object.assign(nextChanges,meta);
  }
  let updated={...previous,...nextChanges};
  reconcileSummaryRows({months:[updated]});
  for(const p of updated.profiles||data.profiles)validateSizeProfile(p);
  if(updated.status==='Reroute'&&(updated.versions||[]).length<2)throw Error('Reroute requires two Excel versions');
  if(input.prepareSettings)updated=prepareMonthSettings(updated,data);
  if(Array.isArray(nextChanges.exgoSlots))data.months=sortMonths(data.months.map((m:any)=>m.id===previous.id?updated:m));
  else data.months[index]=updated;
  action=input.action||'Updated month';
  const lightAuditBefore:any={},lightAuditAfter:any={};
  for(const k of Object.keys(nextChanges)){
   if(k==='versions'){
    lightAuditBefore.versions=(previous.versions||[]).map((v:any)=>v.name);
    lightAuditAfter.versions=(updated.versions||[]).map((v:any)=>v.name);
   }else if(k==='latest'||k==='orders'){
    lightAuditBefore[k]=(previous[k]||[]).length+' POs';
    lightAuditAfter[k]=(updated[k]||[]).length+' POs';
   }else if(k!=='changes'&&k!=='cancelled'&&k!=='updatedCounts'){
    lightAuditBefore[k]=previous[k];
    lightAuditAfter[k]=updated[k];
   }
  }
  detail=auditChanges({['months / '+previous.name]:lightAuditBefore},{['months / '+updated.name]:lightAuditAfter});
  await slimWorkspaceForStorage(company,data);
  result={month:updated};
 }else{
  if(!Array.isArray(input.orders)||!input.orders.length||typeof input.file?.name!=='string'||typeof input.file?.id!=='string'||!input.file.id.startsWith(company+'/'))throw Error('Invalid PO import');
  if(!await storage.head(input.file.id))throw Error('Original import file unavailable');
  if(input.template){const t=input.template;if(t.company!==company||typeof t.id!=='string'||typeof t.signature!=='string'||!t.mapping)throw Error('Invalid import layout');data.importTemplates=[...(data.importTemplates||[]).filter((t:any)=>t.signature!==input.template.signature),input.template];}
  let month={...previous,orders:input.orders,controlCleared:false,importRevision:(previous.importRevision||0)+1};
  reconcileSummaryRows({months:[month]});data.months[index]=month;
  for(const p of month.profiles||data.profiles)validateSizeProfile(p);
  month=prepareMonthSettings(month,data);
  const importRecord={created:new Date().toISOString(),name:input.file.name,fileId:input.file.id,orderCount:month.orders.length,...(input.template?{importTemplateId:input.template.id}:{})};
  month.imports=[...(previous.imports||[]),importRecord];data.months[index]=month;
  action=`Imported ${month.orders.length} POs from ${input.file.name}`;
  detail={changes:[{path:'months / '+previous.name+'.imports',before:{count:(previous.imports||[]).length},after:{...importRecord,count:month.imports.length,POs:month.orders.map((o:any)=>o.factoryPo||o.onPo),pairs:month.orders.reduce((n:number,o:any)=>n+o.total,0)}}]};
  result={orders:month.orders,settings:month.settings,importRevision:month.importRevision,importRecord};
 }
 return commitSlim(action,detail,result);
}catch(e){lastErrorAt=Date.now();return fail(e);}}