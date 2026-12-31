// Read-only comparison. Source rows must have passed the normal PO importer.
import {exgoPeriod,formatIsoDate,getMonthExgoSlots,monthIsoDate,parseIsoDate} from './month-order';
import {noticeKey} from './po-month-notices';
const key=(v:any)=>String(v??'').normalize('NFKC').trim().replace(/\s+/g,' ').toUpperCase();
const genderKey=(v:any)=>{const value=key(v);return ({UNISEX:'U',U:'U',WOMEN:'W',W:'W',MEN:'M',M:'M'} as Record<string,string>)[value]||value;};
const fields=[['factoryPo','Factory PO'],['onPo','ON PO'],['sku','SKU'],['country','Country'],['mos','MOS'],['exgo','EXGO'],['total','QTY'],['brand','Brand'],['season','Season'],['createDate','Create date'],['price','Price'],['type','Order type'],['category','PO category'],['color','Color'],['warehouse','Warehouse'],['model','Model'],['gender','Gender'],['originalPo','Original PO']] as const;
const monthShortNames=['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'];

const EXGO_MONTH_ONLY_RE=/^(?:([A-Z0-9][A-Z0-9 .\/'-]{0,39}?)\s+)?(JAN(?:UARY)?|FEB(?:RUARY)?|MAR(?:CH)?|APR(?:IL)?|MAY|JUN(?:E)?|JUL(?:Y)?|AUG(?:UST)?|SEP(?:T(?:EMBER)?)?|OCT(?:OBER)?|NOV(?:EMBER)?|DEC(?:EMBER)?)(?:[\s\-/.]+(20\d{2}|\d{2}))?$/i;

function isBlankToken(v:any):boolean{
 return ['BLANK','EMPTY','MISSING','NONE','NULL','-','—'].includes(key(v));
}

function prefixMatches(balancePrefix:string,configuredPrefix:string):boolean{
 const a=key(balancePrefix),b=key(configuredPrefix);
 if(!a||!b)return false;
 if(a===b)return true;
 return ['END','LATE'].includes(a)&&['END','LATE'].includes(b);
}

function parseMonthYearOnly(upper:string):{year:number;month:number;prefix:string}|null{
 const ym=/^(20\d{2})[-/.](\d{1,2})$/.exec(upper);
 if(ym){
  const month=+ym[2];
  if(month>=1&&month<=12)return {year:+ym[1],month,prefix:''};
 }
 const my=/^(\d{1,2})[-/.](20\d{2})$/.exec(upper);
 if(my){
  const month=+my[1];
  if(month>=1&&month<=12)return {year:+my[2],month,prefix:''};
 }
 const m=EXGO_MONTH_ONLY_RE.exec(upper);
 if(m){
  const month=monthShortNames.indexOf(m[2].slice(0,3))+1;
  const rawYear=m[3];
  const year=rawYear?(rawYear.length===2?2000+Number(rawYear):Number(rawYear)):0;
  const prefix=key(m[1]||'');
  return {year,month:month>=1&&month<=12?month:0,prefix};
 }
 return null;
}

function parseBalanceExgo(rawValue:any,inferredYear=0,calendar:any={}){
 if(rawValue instanceof Date&&!Number.isNaN(rawValue.getTime())){
  const iso=rawValue.toISOString().slice(0,10);
  return {raw:iso,iso,year:+iso.slice(0,4),month:+iso.slice(5,7),day:+iso.slice(8,10),prefix:''};
 }
 const raw=String(rawValue??'').trim();
 if(!raw)return {raw:'',iso:'',year:0,month:0,day:0,prefix:''};
 const upper=raw.toUpperCase();

 let iso='',matchedSpan='';
 const ymd=/\b(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/.exec(upper);
 if(ymd){
  iso=formatIsoDate(+ymd[1],+ymd[2],+ymd[3]);
  if(iso)matchedSpan=ymd[0];
 }
 if(!iso){
  const dmy=/\b(\d{1,2})[-/.](\d{1,2})[-/.](20\d{2})\b/.exec(upper);
  if(dmy){
   iso=formatIsoDate(+dmy[3],+dmy[2],+dmy[1]);
   if(iso)matchedSpan=dmy[0];
  }
 }
 if(!iso){
  const named=/\b(\d{1,2})\s+(JAN(?:UARY)?|FEB(?:RUARY)?|MAR(?:CH)?|APR(?:IL)?|MAY|JUN(?:E)?|JUL(?:Y)?|AUG(?:UST)?|SEP(?:T(?:EMBER)?)?|OCT(?:OBER)?|NOV(?:EMBER)?|DEC(?:EMBER)?)\s+(20\d{2})\b/.exec(upper);
  if(named){
   const m=monthShortNames.indexOf(named[2].slice(0,3))+1;
   iso=formatIsoDate(+named[3],m,+named[1]);
   if(iso)matchedSpan=named[0];
  }
 }
 if(iso){
  const leftover=upper.replace(matchedSpan,' ').replace(/[()[\]{}:,-]+/g,' ').replace(/\s+/g,' ').trim();
  return {raw,iso,year:+iso.slice(0,4),month:+iso.slice(5,7),day:+iso.slice(8,10),prefix:leftover};
 }

 const my=parseMonthYearOnly(upper);
 if(my){
  const p=exgoPeriod(raw,calendar);
  const year=inferredYear||my.year||(/\b20\d{2}\b/.test(raw)?p.year:0);
  return {raw,iso:'',year,month:my.month,day:0,prefix:my.prefix};
 }
 return {raw,iso:'',year:0,month:0,day:0,prefix:''};
}

function formatMonthExpectedExgo(month:any):string{
 const slots=getMonthExgoSlots(month);
 if(slots.length){
  return slots.map(s=>{
   const iso=formatIsoDate(month.year,month.month,s.day);
   return s.prefix?`${iso} (${s.prefix})`:iso;
  }).join(', ');
 }
 const legacyIso=monthIsoDate(month);
 if(legacyIso)return month.prefix?`${legacyIso} (${month.prefix})`:legacyIso;
 return String(month.name||'').trim();
}

function checkMonthExgoMatch(month:any,o:any,fresh:any,calendar:any):{ok:boolean;before:string;after:string;unverified?:boolean}{
 const slots=getMonthExgoSlots(month);
 const expected=formatMonthExpectedExgo(month)||parseIsoDate(o.exgo)||String(o.exgo??'').trim();
 const parsed=parseBalanceExgo(fresh.exgo,Number(month.year)||0,calendar);
 const afterDisplay=parsed.iso?(parsed.prefix?`${parsed.iso} (${parsed.prefix})`:parsed.iso):parsed.raw;

 if(!parsed.raw){
  return {ok:false,before:expected,after:'',unverified:true};
 }
 if(!parsed.iso&&!parsed.month){
  return {ok:key(expected)===key(parsed.raw),before:expected,after:parsed.raw};
 }

 if(slots.length){
  if(parsed.iso){
   const matchedSlot=slots.find(s=>formatIsoDate(month.year,month.month,s.day)===parsed.iso);
   if(!matchedSlot)return {ok:false,before:expected,after:afterDisplay};
   if(matchedSlot.prefix&&parsed.prefix&&!prefixMatches(parsed.prefix,matchedSlot.prefix)){
    const slotExpected=`${parsed.iso} (${matchedSlot.prefix})`;
    return {ok:false,before:slotExpected,after:afterDisplay};
   }
   return {ok:true,before:expected,after:afterDisplay};
  }

  if(parsed.year!==Number(month.year)||parsed.month!==Number(month.month)){
   return {ok:false,before:expected,after:afterDisplay};
  }
  const configuredPrefixes=slots.map(s=>s.prefix).filter(Boolean) as string[];
  if(configuredPrefixes.length){
   if(!parsed.prefix){
    return {ok:true,before:expected,after:afterDisplay};
   }
   if(!configuredPrefixes.some(p=>prefixMatches(parsed.prefix,p))){
    return {ok:false,before:expected,after:afterDisplay};
   }
   return {ok:true,before:expected,after:afterDisplay};
  }
  return {ok:true,before:expected,after:afterDisplay};
 }

 const legacyIso=monthIsoDate(month);
 if(legacyIso){
  if(parsed.iso){
   if(parsed.iso!==legacyIso)return {ok:false,before:expected,after:afterDisplay};
   if(month.prefix&&parsed.prefix&&!prefixMatches(parsed.prefix,month.prefix))return {ok:false,before:expected,after:afterDisplay};
   return {ok:true,before:expected,after:afterDisplay};
  }
  if(parsed.year===Number(month.year)&&parsed.month===Number(month.month)&&(!parsed.prefix||!month.prefix||prefixMatches(parsed.prefix,month.prefix))){
   return {ok:true,before:expected,after:afterDisplay};
  }
  return {ok:false,before:expected,after:afterDisplay};
 }

 const webExgoVal=parseIsoDate(o.exgo)||String(o.exgo??'').trim();
 return {ok:key(webExgoVal)===key(afterDisplay),before:webExgoVal,after:afterDisplay};
}

function buildNoticeOverrideMap(notices:any[]){
 const map=new Map<string,Record<string,string>>();
 for(const n of notices||[]){
  if(!n?.sourceMonthId||!n?.poId)continue;
  const k=noticeKey(n.sourceMonthId,n.poId);
  const cols:Record<string,string>={...(map.get(k)||{})};
  if(n.columnOverrides&&typeof n.columnOverrides==='object'){
   for(const [col,val] of Object.entries(n.columnOverrides)){
    if(String(val??'').trim())cols[key(col)]=String(val).trim();
   }
  }
  const rawMonth=String(n.newMonth||'').trim();
  if(rawMonth){
   const cleanMonth=rawMonth.replace(/\[([^\]:]+):\s*([^\]]+)\]/g,(_,col,val)=>{
    const c=key(col),v=String(val).trim();
    if(c&&v)cols[c]=v;
    return '';
   }).replace(/\s*·\s*/g,' ').trim();
   if(cleanMonth)cols['NEWMONTH']=cleanMonth;
  }
  if(Object.keys(cols).length)map.set(k,cols);
 }
 return map;
}

function buildNoticeExgoMonthMap(notices:any[],calendar:any={}){
 const byPeriod=new Map<string,Set<string>>();
 const byIso=new Map<string,Set<string>>();
 const add=(map:Map<string,Set<string>>,k:string,monthId:string)=>{
  if(!k||!monthId)return;
  const s=map.get(k)||new Set<string>();
  s.add(String(monthId));
  map.set(k,s);
 };
 for(const n of notices||[]){
  if(!n?.sourceMonthId)continue;
  const mId=String(n.sourceMonthId);
  const candidates:string[]=[];
  if(n.exgoDate)candidates.push(String(n.exgoDate));
  if(n.columnOverrides&&typeof n.columnOverrides==='object'){
   for(const [col,val] of Object.entries(n.columnOverrides)){
    if(key(col)==='EXGO'&&String(val??'').trim())candidates.push(String(val).trim());
   }
  }
  const rawMonth=String(n.newMonth||'').trim();
  if(rawMonth){
   const cleanMonth=rawMonth.replace(/\[([^\]:]+):\s*([^\]]+)\]/g,(_,col,val)=>{
    if(key(col)==='EXGO'&&String(val??'').trim())candidates.push(String(val).trim());
    return '';
   }).replace(/\s*·\s*/g,' ').trim();
   if(cleanMonth)candidates.push(cleanMonth);
  }
  for(const raw of candidates){
   const parsed=parseBalanceExgo(raw,0,calendar);
   if(parsed.iso)add(byIso,parsed.iso,mId);
   if(parsed.month>0){
    if(parsed.year>0){
     add(byPeriod,`${parsed.year}|${parsed.month}|${key(parsed.prefix)}`,mId);
    }
    if(parsed.prefix){
     add(byPeriod,`*|${parsed.month}|${key(parsed.prefix)}`,mId);
    }
   }
  }
 }
 return {byPeriod,byIso};
}

function findNoticedMonthId(order:any,noticeExgoMap:{byPeriod:Map<string,Set<string>>;byIso:Map<string,Set<string>>},period:any,calendar:any):string|null{
 const parsed=parseBalanceExgo(order.exgo,period?.year||0,calendar);
 const pickUnique=(set?:Set<string>)=>set&&set.size===1?[...set][0]:null;
 if(parsed.iso){
  const exactIso=pickUnique(noticeExgoMap.byIso.get(parsed.iso));
  if(exactIso)return exactIso;
 }
 if(parsed.month>0){
  const pref=key(parsed.prefix);
  if(parsed.year>0){
   const exact=pickUnique(noticeExgoMap.byPeriod.get(`${parsed.year}|${parsed.month}|${pref}`));
   if(exact)return exact;
  }
  if(pref){
   const byPrefix=pickUnique(noticeExgoMap.byPeriod.get(`*|${parsed.month}|${pref}`));
   if(byPrefix)return byPrefix;
  }
 }
 return null;
}

function matchesNoticeOverride(overrides:Record<string,string>|undefined,field:string,label:string,fresh:any,afterDisplay:string):boolean{
 if(!overrides)return false;
 const noticed=overrides[key(field)]??overrides[key(label)];
 if(!noticed)return false;
 const n=key(noticed);
 if(isBlankToken(n)&&!key(fresh[field])&&!key(afterDisplay))return true;
 if(n===key(afterDisplay)||n===key(fresh[field]))return true;
 if(field==='exgo'){
  const parsedFresh=parseBalanceExgo(fresh.exgo);
  const parsedNoticed=parseBalanceExgo(noticed);
  if(parsedFresh.iso&&parsedNoticed.iso&&parsedFresh.iso===parsedNoticed.iso)return true;
  if(!parsedFresh.iso&&!parsedNoticed.iso&&parsedFresh.month>0&&parsedFresh.month===parsedNoticed.month&&(!parsedNoticed.year||parsedFresh.year===parsedNoticed.year)&&prefixMatches(parsedFresh.prefix,parsedNoticed.prefix))return true;
 }
 return false;
}

function sizes(o:any){const map=new Map<string,number>();const list=o.source?.sizes,qty=o.source?.qty;if(Array.isArray(list)&&Array.isArray(qty)&&list.length===qty.length){list.forEach((s:any,i:number)=>map.set(String(+s.uk),+qty[i]));}else (o.sizes||[]).forEach((s:any,i:number)=>map.set(String(+s.uk),+(o.qty?.[i]||0)));return map;}

export function reviewBalance(months:any[],orders:any[],company:string,calendar:any={},notices:any[]=[]){
 const noticeMap=buildNoticeOverrideMap(notices);
 const byFactory=new Map<string,number[]>(),byOn=new Map<string,number[]>();
 const add=(map:Map<string,number[]>,k:string,i:number)=>{if(k)map.set(k,[...(map.get(k)||[]),i]);};
 orders.forEach((o,i)=>{add(byFactory,key(o.factoryPo),i);add(byOn,key(o.onPo),i);});
 const used=new Set<number>(),uncertain=new Set<number>();
 const reports=months.map(month=>{
  const current=month.controlCleared?[]:month.orders||[], seen=new Set(current.map((o:any)=>key(o.id)));
  const rows=[...current.map((o:any)=>({o,origin:'control'})),...(month.latest||[]).filter((o:any)=>!seen.has(key(o.id))).map((o:any)=>({o,origin:'published'}))].map(({o,origin}:any)=>{
   const candidates=company==='WSV'?byFactory.get(key(o.factoryPo))||[]:byOn.get(key(o.onPo))||[];
   let matches=candidates;
   if(company==='CTC'&&candidates.length>1)matches=candidates.filter(i=>key(orders[i].mos)===key(o.mos));
   if(matches.length!==1){if(candidates.length)for(const i of candidates)uncertain.add(i);return {old:o,origin,status:candidates.length?'ambiguous':'missing',changes:[]};}
   const idx=matches[0],fresh=orders[idx];used.add(idx);const changes:any[]=[];
   const overrides=noticeMap.get(noticeKey(month.id,o.id));
   for(const [field,label] of fields){
    if(field==='exgo'){
     const check=checkMonthExgoMatch(month,o,fresh,calendar);
     if(!check.ok&&!matchesNoticeOverride(overrides,'exgo',label,fresh,check.after)){
      changes.push({label,before:check.before,after:check.after,unverified:!!check.unverified});
     }
     continue;
    }
    const compare=field==='gender'?genderKey:key;
    if(compare(o[field])!==compare(fresh[field])&&!matchesNoticeOverride(overrides,field,label,fresh,String(fresh[field]??''))){
     changes.push({label,before:String(o[field]??''),after:String(fresh[field]??''),unverified:!['factoryPo','onPo','sku','country','mos','total'].includes(field)&&!key(fresh[field])});
    }
   }
   const oldSizes=sizes(o),newSizes=sizes(fresh);for(const size of new Set([...oldSizes.keys(),...newSizes.keys()])){const a=oldSizes.get(size)||0,b=newSizes.get(size)||0;if(a!==b)changes.push({label:'UK '+size,before:String(a),after:String(b)});}
   return {old:o,fresh,origin,status:changes.some(c=>!c.unverified)?'changed':changes.length?'unverified':'same',changes};
  });return {month,rows};
 });
 return assignNewOrders({reports,unassigned:orders.filter((_,i)=>!used.has(i)&&!uncertain.has(i)),ambiguous:orders.filter((_,i)=>!used.has(i)&&uncertain.has(i))},months,calendar,notices);
}

function monthMatchesIso(monthObj:any,day:number,sourcePrefix:string):boolean{
 const slots=getMonthExgoSlots(monthObj);
 if(slots.length){
  const matchedSlot=slots.find(s=>s.day===day);
  if(!matchedSlot)return false;
  if(matchedSlot.prefix&&sourcePrefix&&!prefixMatches(sourcePrefix,matchedSlot.prefix))return false;
  return true;
 }
 return false;
}

function monthMatchesPrefix(monthObj:any,sourcePrefix:string):boolean{
 const slots=getMonthExgoSlots(monthObj);
 const slotPrefixes=slots.map(s=>s.prefix).filter(Boolean) as string[];
 if(slotPrefixes.length){
  return !!sourcePrefix&&slotPrefixes.some(p=>prefixMatches(sourcePrefix,p));
 }
 const legacyPrefix=String(monthObj.prefix||'').trim();
 if(legacyPrefix){
  return !!sourcePrefix&&prefixMatches(sourcePrefix,legacyPrefix);
 }
 return false;
}

function assignNewOrders(result:any,months:any[],calendar:any,notices:any[]=[]){
 const noticeExgoMap=buildNoticeExgoMonthMap(notices,calendar);
 const reports=(result.reports||[]).map((r:any)=>({...r,rows:[...(r.rows||[])]})),unassigned:any[]=[];
 const source=[...(result.unassigned||[]),...(result.ambiguous||[]),...reports.flatMap((r:any)=>r.rows.map((row:any)=>row.fresh).filter(Boolean))];
 const anchors=new Map<any,Set<number>>();
 for(const report of reports)for(const row of report.rows||[]){
  if(!row.fresh||!Number.isInteger(report.month?.year))continue;
  const parsed=parseBalanceExgo(row.fresh.exgo,0,calendar);
  if(!parsed.month&&!parsed.iso)continue;
  if(parsed.month!==Number(report.month.month))continue;
  const ys=anchors.get(row.fresh)||new Set<number>();ys.add(report.month.year);anchors.set(row.fresh,ys);
 }
 const orderedGroups=new Map<string,any[]>();
 for(const o of new Set<any>(source)){const src=o.source;if(typeof src?.sheet!=='string'||!Number.isSafeInteger(src.row)||src.row<1||!parseMonthYearOnly(String(o.exgo||'').trim().toUpperCase()))continue;const g=orderedGroups.get(src.sheet)||[];g.push(o);orderedGroups.set(src.sheet,g);}
 const inferred=new Map<any,number>(),uncertainYears=new Set<any>();
 for(const group of orderedGroups.values()){
  group.sort((a,b)=>a.source.row-b.source.row);let previous=0,offset=0,invalid=false;const offsets=new Map<any,number>(),bases=new Set<number>();
  for(const o of group){const text=String(o.exgo||'').trim(),p=exgoPeriod(text,calendar);if(previous&&p.month<previous){if(previous>=9&&p.month<=3)offset++;else invalid=true;}previous=p.month;offsets.set(o,offset);const explicit=/\b(20\d{2})\b/.exec(text);if(explicit)bases.add(Number(explicit[1])-offset);for(const y of anchors.get(o)||[])bases.add(y-offset);}
  if((invalid&&bases.size)||bases.size>1){for(const o of group)if(!/\b20\d{2}\b/.test(String(o.exgo||'')))uncertainYears.add(o);continue;}
  if(bases.size===1){const base=[...bases][0];for(const o of group){const y=base+(offsets.get(o)||0);if(y>=2020&&y<=2100)inferred.set(o,y);}}
 }
 const periodFor=(o:any)=>{const p=exgoPeriod(String(o.exgo||''),calendar),year=inferred.get(o)||o.reviewExgoYear;return year?{...p,year}:p;};
 const midPeriods=new Set<string>();for(const order of source){const text=String(order.exgo||'').trim().toUpperCase(),my=parseMonthYearOnly(text);if(!my)continue;const period=periodFor(order);if(my.prefix==='MID')midPeriods.add(period.year+'|'+period.month);}
 const sourceGroups=new Map<string,{mid:number[],end:number[]}>();
 const groupKey=(o:any,p:any)=>{const src=o.source;if(!src||typeof src.fileName!=='string'||typeof src.sheet!=='string'||!Number.isSafeInteger(src.row)||src.row<1)return '';return JSON.stringify([src.fileName,src.sheet,p.year,p.month]);};
 for(const o of source){const my=parseMonthYearOnly(String(o.exgo||'').trim().toUpperCase());if(!my)continue;const p=periodFor(o),k=groupKey(o,p),prefix=my.prefix;if(!k||!['MID','END','LATE'].includes(prefix))continue;const g=sourceGroups.get(k)||{mid:[],end:[]};(prefix==='MID'?g.mid:g.end).push(o.source.row);sourceGroups.set(k,g);}
 for(const order of result.unassigned||[]){
  if(key(order.deliveryForm)==='UPPER'){unassigned.push({...order,exgo:'_',reviewReason:'unrecognized_exgo'});continue;}
  const parsed=parseBalanceExgo(order.exgo,0,calendar);
  if(parsed.iso){
   const {year,month,day,prefix:sourcePrefix}=parsed;
   const sameMonth=months.filter(m=>+m.year===year&&+m.month===month);
   let matches=sameMonth;
   if(day>0){
    const withSlots=sameMonth.filter(m=>getMonthExgoSlots(m).length>0);
    if(withSlots.length){
     matches=withSlots.filter(m=>monthMatchesIso(m,day,sourcePrefix));
    }else if(sameMonth.length>1){
     const target=day<=15?'MID':'END';
     matches=sameMonth.filter(m=>{const prefix=String(m.prefix||'').trim().toUpperCase();return target==='MID'?prefix==='MID':['END','LATE'].includes(prefix);});
    }
   }
   let report=matches.length===1?reports.find((r:any)=>r.month.id===matches[0].id):undefined;
   let origin='balance';
   if(!report){
    const noticedMonthId=findNoticedMonthId(order,noticeExgoMap,{year,month},calendar);
    if(noticedMonthId){
     report=reports.find((r:any)=>String(r.month.id)===noticedMonthId);
     if(report)origin='balance-notice';
    }
   }
   if(!report){unassigned.push({...order,reviewReason:!sameMonth.length?'no_month':matches.length>1?'multiple_months':'period_mismatch'});continue;}
   report.rows.push({old:order,fresh:order,origin,status:'new',changes:[]});
   continue;
  }
  const text=parsed.raw;
  if(!parsed.month){unassigned.push({...order,reviewReason:text?'unrecognized_exgo':'missing_exgo'});continue;}
  const p={...periodFor(order),month:parsed.month,...(parsed.year?{year:parsed.year}:{})};
  const sameMonth=months.filter(m=>+m.year===p.year&&+m.month===p.month);
  const sourcePrefix=parsed.prefix;
  const possibleYears=new Set<number>(months.filter(m=>+m.month===p.month&&Number.isInteger(m.year)).map(m=>m.year));
  if(!parsed.year&&!/\b20\d{2}\b/.test(text)&&(uncertainYears.has(order)||(!inferred.has(order)&&!order.reviewExgoYear&&possibleYears.size>1))){unassigned.push({...order,reviewReason:'ambiguous_year'});continue;}
  let matches=sameMonth.filter(m=>monthMatchesPrefix(m,sourcePrefix));
  if(!matches.length&&!sourcePrefix&&sameMonth.length===1){
   matches=sameMonth;
  }
  if(!matches.length&&sourcePrefix&&!['MID','END','LATE'].includes(sourcePrefix)){
   const group=sourceGroups.get(groupKey(order,p)),row=order.source?.row;
   if(group?.mid.length&&group.end.length){
    const firstMid=group.mid.reduce((a,b)=>Math.min(a,b),Infinity),lastMid=group.mid.reduce((a,b)=>Math.max(a,b),-Infinity),firstEnd=group.end.reduce((a,b)=>Math.min(a,b),Infinity);
    const target=lastMid<firstEnd?(row<firstMid?'MID':row>lastMid?'END':''):'';
    if(target)matches=sameMonth.filter(m=>monthMatchesPrefix(m,target));
   }
  }
  if(!matches.length&&sameMonth.length===1){
   const onlyMonth=sameMonth[0];
   const hasAnyPrefix=getMonthExgoSlots(onlyMonth).some(s=>!!s.prefix)||!!String(onlyMonth.prefix||'').trim();
   if(!hasAnyPrefix&&(!sourcePrefix||['MID','END','LATE'].includes(sourcePrefix))){
    matches=sameMonth;
   }
  }
  if(!matches.length&&['END','LATE'].includes(sourcePrefix)&&!midPeriods.has(p.year+'|'+p.month)&&sameMonth.length===1&&!String(sameMonth[0].prefix||'').trim()&&!getMonthExgoSlots(sameMonth[0]).some(s=>!!s.prefix))matches=sameMonth;
  let report=matches.length===1?reports.find((r:any)=>r.month.id===matches[0].id):undefined;
  let origin='balance';
  if(!report){
   const noticedMonthId=findNoticedMonthId(order,noticeExgoMap,p,calendar);
   if(noticedMonthId){
    report=reports.find((r:any)=>String(r.month.id)===noticedMonthId);
    if(report)origin='balance-notice';
   }
  }
  if(!report){unassigned.push({...order,...(inferred.has(order)?{reviewExgoYear:inferred.get(order)}:{}),reviewReason:!sameMonth.length?'no_month':matches.length>1?'multiple_months':sourcePrefix&&!['MID','END','LATE'].includes(sourcePrefix)?'special_exgo':'period_mismatch'});continue;}
  report.rows.push({old:order,fresh:order,origin,status:'new',changes:[]});
 }
 return {...result,reports,unassigned};
}

// Refresh only the display result saved in this browser session; never modify POs.
export function reclassifySavedBalance(result:any,months:any[]=[],calendar:any={},notices:any[]=[]){
 const noticeMap=buildNoticeOverrideMap(notices);
 const normalized={...result,reports:(result.reports||[]).map((report:any)=>({...report,rows:(report.rows||[]).map((row:any)=>{
  if(!['same','changed','unverified'].includes(row.status))return row;
  const overrides=row.old?.id&&report.month?.id?noticeMap.get(noticeKey(report.month.id,row.old.id)):undefined;
  const changes=(row.changes||[]).filter((c:any)=>{
   if(c.label==='Gender'&&genderKey(c.before)===genderKey(c.after))return false;
   const fieldEntry=fields.find(([,lbl])=>lbl===c.label);
   if(fieldEntry&&row.fresh&&matchesNoticeOverride(overrides,fieldEntry[0],c.label,row.fresh,c.after))return false;
   return true;
  });
  return {...row,changes,status:changes.some((c:any)=>!c.unverified)?'changed':changes.length?'unverified':'same'};
 })}))};
 return months.length?assignNewOrders(normalized,months,calendar,notices):normalized;
}
