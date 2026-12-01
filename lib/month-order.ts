const names=['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'];
const fullNames=['January','February','March','April','May','June','July','August','September','October','November','December'];

function isValidCalendarDate(year:number,month:number,day:number){
  if(!Number.isInteger(year)||!Number.isInteger(month)||!Number.isInteger(day))return false;
  if(year<2020||year>2100||month<1||month>12||day<1||day>31)return false;
  const d=new Date(Date.UTC(year,month-1,day));
  return d.getUTCFullYear()===year&&d.getUTCMonth()===month-1&&d.getUTCDate()===day;
}

export function formatIsoDate(year?:number,month?:number,day?:number):string{
  const y=Number(year),m=Number(month),d=Number(day);
  if(!isValidCalendarDate(y,m,d))return '';
  return `${y}-${String(m).padStart(2,'0')}-${String(d).padStart(2,'0')}`;
}

export function parseIsoDate(value:any):string{
  if(value instanceof Date&&!Number.isNaN(value.getTime()))return value.toISOString().slice(0,10);
  const text=String(value??'').trim().toUpperCase();
  if(!text)return '';
  const ymd=/^(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(text);
  if(ymd)return formatIsoDate(+ymd[1],+ymd[2],+ymd[3]);
  const dmy=/^(\d{1,2})[-/.](\d{1,2})[-/.](20\d{2})$/.exec(text);
  if(dmy)return formatIsoDate(+dmy[3],+dmy[2],+dmy[1]);
  const named=/(?:^|\s)(\d{1,2})\s+(JAN(?:UARY)?|FEB(?:RUARY)?|MAR(?:CH)?|APR(?:IL)?|MAY|JUN(?:E)?|JUL(?:Y)?|AUG(?:UST)?|SEP(?:T(?:EMBER)?)?|OCT(?:OBER)?|NOV(?:EMBER)?|DEC(?:EMBER)?)\s+(20\d{2})(?:\s|$)/.exec(text);
  if(named){
    const m=names.indexOf(named[2].slice(0,3))+1;
    return formatIsoDate(+named[3],m,+named[1]);
  }
  return '';
}

export function monthIsoDate(month:any):string{
  if(!month)return '';
  return parseIsoDate(month.exgoDate)||formatIsoDate(month.year,month.month,month.day)||parseIsoDate(month.name);
}

export function formatMonthName(year:number,month:number,day?:number,prefix?:string):string{
  const mName=fullNames[(Number(month)||1)-1]||'';
  const p=String(prefix||'').trim();
  const d=Number(day)||0;
  const base=d>0?`${d} ${mName} ${year}`:`${mName} ${year}`;
  return p?`${p} ${base}`:base;
}

export function makeMonthId(year:number,month:number,day?:number,prefix?:string):string{
  const slug=String(prefix||'').trim().toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
  const iso=formatIsoDate(year,month,day);
  const base=iso||`${year}-${String(month).padStart(2,'0')}`;
  return slug?`${base}-${slug}`:base;
}

function period(value:any){
  const text=String(value??'').trim().toUpperCase();
  const iso=/\b(20\d{2})[-/.](\d{1,2})(?:[-/.](\d{1,2}))?\b/.exec(text);
  const year=iso?iso:/\b(20\d{2})\b/.exec(text);
  const match=/(JAN(?:UARY)?|FEB(?:RUARY)?|MAR(?:CH)?|APR(?:IL)?|MAY|JUN(?:E)?|JUL(?:Y)?|AUG(?:UST)?|SEP(?:T(?:EMBER)?)?|OCT(?:OBER)?|NOV(?:EMBER)?|DEC(?:EMBER)?)/.exec(text);
  const numeric=/\b(?:THÁNG|MONTH)\s*(\d{1,2})\b/.exec(text);
  const leadingDay=match?/(?:^|\s)(\d{1,2})\s+(?:JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)/.exec(text):null;
  const month=iso?+iso[2]:match?names.indexOf(match[1].slice(0,3))+1:numeric?+numeric[1]:0;
  const day=iso?.[3]?+iso[3]:leadingDay?+leadingDay[1]:0;
  const phase=/\b(?:END|LATE)\b/.test(text)?2:/\bMID\b/.test(text)?1:day?(day<=15?1:2):0;
  return {year:year?+year[1]:0,month:month>=1&&month<=12?month:99,day,phase,text};
}

export function exgoPeriod(value:string,setting:any={}){
 const parsed=period(value);if(parsed.year||parsed.month===99)return parsed;
 const baseYear=setting.year||2026,baseMonth=setting.month||9;
 const override=setting.overrides?.[parsed.text];
 return {...parsed,year:override||baseYear+(parsed.month<baseMonth?1:0)};
}
export function monthExgoCalendar(month:any,workspace:any={}){return month?.exgoCalendar||workspace?.exgoCalendar||{year:2026,month:9,overrides:{}};}
export function exgoLabel(value:string,setting:any={}){const p=exgoPeriod(value,setting);return p.month===99||period(value).year?value:String(value)+' '+p.year;}
export function compareExgoMonths(a:string,b:string,setting?:any){
  const x=setting?exgoPeriod(a,setting):period(a),y=setting?exgoPeriod(b,setting):period(b);
  return x.year-y.year||x.month-y.month||x.day-y.day||x.phase-y.phase||x.text.localeCompare(y.text);
}
export function sortMonths<T extends {year?:number;month?:number;day?:number;exgoDate?:string;name?:string;prefix?:string;id:string}>(months:T[]):T[]{
  return [...months].sort((a,b)=>{
    const x=period(a.name),y=period(b.name);
    const dayA=Number(a.day)||x.day||0,dayB=Number(b.day)||y.day||0;
    const dayOrPhase=(dayA&&dayB)?dayA-dayB:(dayA||dayB)?(dayA?-1:1):period(a.prefix||a.name).phase-period(b.prefix||b.name).phase;
    return (a.year||x.year)-(b.year||y.year)||(a.month||x.month)-(b.month||y.month)||dayOrPhase||a.id.localeCompare(b.id);
  });
}

// Display ordering only: leave the saved upload order untouched.
export function sortImagesByAppliedMonth<T>(images:T[],months:any[],getMonths:(image:T)=>string[]=(image:any)=>image.months||[]):T[]{
  const order=new Map(sortMonths(months).map((month,index)=>[month.id,index]));
  return images.map((image,index)=>({image,index,rank:Math.min(Infinity,...getMonths(image).map(id=>order.get(id)??Infinity))}))
    .sort((a,b)=>a.rank-b.rank||a.index-b.index).map(entry=>entry.image);
}