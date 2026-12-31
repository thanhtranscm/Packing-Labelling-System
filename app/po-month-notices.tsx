'use client';
import {CountryLabel} from './country-tone';
import {useEffect,useMemo,useState} from 'react';
import {Download,Save,Search} from 'lucide-react';
import {toast} from 'sonner';
import {noticeKey} from '@/lib/po-month-notices';
import {sortMonths,formatIsoDate,formatMonthName} from '@/lib/month-order';
import ColumnFilter from './column-filter';

const filterFields=['factoryPo','onPo','country','sku','month','newMonth'] as const;
const MONTH_NAMES=['January','February','March','April','May','June','July','August','September','October','November','December'];
const NOTICE_COLUMNS=[
 {value:'EXGO',label:'EXGO / EXGO Month'},
 {value:'MOS',label:'MOS'},
 {value:'Warehouse',label:'Warehouse'},
 {value:'Order type',label:'Order type'},
 {value:'PO category',label:'PO category'},
 {value:'Price',label:'Price'},
 {value:'Color',label:'Color'},
 {value:'Model',label:'Model'},
 {value:'Gender',label:'Gender'},
 {value:'Original PO',label:'Original PO'},
];
const showValue=(v:string)=>v;
const fieldStackStyle={display:'flex',flexDirection:'column' as const,gap:'5px',margin:0,fontSize:'12.5px',fontWeight:600,color:'#475569'};
const labelTextStyle={whiteSpace:'nowrap' as const,lineHeight:'18px'};
const controlBoxStyle={width:'100%',height:'38px',boxSizing:'border-box' as const,border:'1px solid #cbd5e1',borderRadius:'8px',backgroundColor:'#ffffff',color:'#0f172a',padding:'0 10px',fontSize:'13.5px'};
const actionBtnStyle={height:'38px',padding:'0 14px',whiteSpace:'nowrap' as const,display:'inline-flex',alignItems:'center',justifyContent:'center',boxSizing:'border-box' as const};
const cardBoxStyle={backgroundColor:'#f8fafc',border:'1px solid #e2e8f0',borderRadius:'10px',padding:'12px',display:'flex',flexDirection:'column' as const,justifyContent:'space-between',gap:'8px'};

function parseNoticeParts(raw:string){
 const text=String(raw||'').trim();
 const overrides:Record<string,string>={};
 const remainder=text.replace(/\[([^\]:]+):\s*([^\]]+)\]/g,(_,col,val)=>{
  overrides[String(col).trim()]=String(val).trim();
  return '';
 }).replace(/\s*·\s*/g,' ').trim();
 return {newMonth:remainder,overrides};
}

function buildNoticeString(newMonth:string,overrides:Record<string,string>){
 const parts:string[]=[];
 if(newMonth.trim())parts.push(newMonth.trim());
 for(const [col,val] of Object.entries(overrides)){
  if(String(val||'').trim())parts.push(`[${col}: ${String(val).trim()}]`);
 }
 return parts.join(' · ');
}

export default function PoMonthNotices({workspace,language,company,admin=false,onSave,onSaveEmptyBoxCode,onLogDownload,onExportSubMaterial}:any){
 const vi=language==='VI',tr=(en:string,vn:string)=>vi?vn:en;
 const sortedMonths=useMemo(()=>sortMonths<any>((workspace.months||[]).filter((m:any)=>admin||m.show)),[workspace.months,admin]);
 const latestMonth=sortedMonths[sortedMonths.length-1];
 const storageKey='pls-po-notices-filter:'+String(company||'');
 const emptyCodeStorageKey='pls-empty-box-code:'+String(company||'');
 const serverEmptyCode=String(workspace?.extraLabelEmptyBoxCode??'').trim();

 const [query,setQuery]=useState(''),[selected,setSelected]=useState<string[]>([]),[hoveredKey,setHoveredKey]=useState<string|null>(null),[targetYear,setTargetYear]=useState<number|''>(latestMonth?.year||2026),[targetMonth,setTargetMonth]=useState<number>(latestMonth?.month||1),[targetDay,setTargetDay]=useState<number|''>(''),[noticeCol,setNoticeCol]=useState('EXGO'),[noticeColVal,setNoticeColVal]=useState(''),[emptyBoxCode,setEmptyBoxCode]=useState(''),[persistedEmptyCode,setPersistedEmptyCode]=useState(''),[savingEmptyCode,setSavingEmptyCode]=useState(false),[saving,setSaving]=useState(false),[exporting,setExporting]=useState(false),[exportingSub,setExportingSub]=useState(false),[error,setError]=useState(''),[limit,setLimit]=useState(100),[showSelected,setShowSelected]=useState(false),[filters,setFilters]=useState<Record<string,string[]>>({}),[filterReady,setFilterReady]=useState(false);

 useEffect(()=>{
  try{
   const raw=sessionStorage.getItem(storageKey);
   if(raw){
    const saved=JSON.parse(raw);
    if(typeof saved?.query==='string')setQuery(saved.query);
    if(saved?.filters&&typeof saved.filters==='object')setFilters(saved.filters);
   }
  }catch{}
  setFilterReady(true);
 },[storageKey]);

 useEffect(()=>{
  if(!filterReady)return;
  try{sessionStorage.setItem(storageKey,JSON.stringify({query,filters}));}catch{}
 },[storageKey,query,filters,filterReady]);

 useEffect(()=>{
  let localCode='';
  try{localCode=String(localStorage.getItem(emptyCodeStorageKey)||'').trim();}catch{}
  const resolved=serverEmptyCode||localCode;
  setEmptyBoxCode(resolved);
  setPersistedEmptyCode(resolved);
 },[emptyCodeStorageKey,serverEmptyCode]);

 const noticeObjMap=useMemo(()=>new Map((workspace.poMonthNotices||[]).map((n:any)=>[noticeKey(n.sourceMonthId,n.poId),n])),[workspace.poMonthNotices]);
 const notes=useMemo(()=>new Map((workspace.poMonthNotices||[]).map((n:any)=>[noticeKey(n.sourceMonthId,n.poId),String(n.newMonth||'').trim()])),[workspace.poMonthNotices]);
 const rows=useMemo(()=>sortedMonths.flatMap((m:any)=>{const current=m.controlCleared?[]:m.orders||[],ids=new Set(current.map((o:any)=>o.id));return [...current,...(m.latest||[]).filter((o:any)=>!ids.has(o.id))].map((o:any)=>({month:m,order:o,key:noticeKey(m.id,o.id)}));}),[sortedMonths]);
 const filterValue=(r:any,k:string)=>String((k==='month'?r.month.name:k==='newMonth'?notes.get(r.key):r.order[k])||'—');

 const normalizedQuery=query.trim().toUpperCase();
 const matchesQuery=(r:any)=>!normalizedQuery||[r.month.name,r.order.factoryPo,r.order.onPo,r.order.country,r.order.sku,notes.get(r.key)].some(v=>String(v||'').toUpperCase().includes(normalizedQuery));

 const shown=useMemo(()=>rows.filter((r:any)=>matchesQuery(r)&&filterFields.every(k=>!filters[k]?.length||filters[k].includes(filterValue(r,k)))),[rows,normalizedQuery,notes,filters]);

 const monthOrder=useMemo(()=>new Map(sortedMonths.map((m:any,idx:number)=>[String(m.name||'—'),idx])),[sortedMonths]);
 const options=useMemo(()=>Object.fromEntries(filterFields.map(k=>{
  const matchingOtherFilters=rows.filter((r:any)=>matchesQuery(r)&&filterFields.every(other=>other===k||!filters[other]?.length||filters[other].includes(filterValue(r,other))));
  const values=new Set<string>(matchingOtherFilters.map((r:any)=>filterValue(r,k)));
  for(const activeVal of filters[k]||[])values.add(activeVal);
  const list=[...values];
  if(k==='month')list.sort((a,b)=>(monthOrder.get(a)??9999)-(monthOrder.get(b)??9999));
  else list.sort((a,b)=>a==='—'?1:b==='—'?-1:a.localeCompare(b));
  return [k,list];
 })),[rows,normalizedQuery,notes,filters,monthOrder]);

 const hasActiveFilters=!!normalizedQuery||filterFields.some(k=>(filters[k]?.length||0)>0);
 const selectedSet=new Set(selected),selectedRows=rows.filter((r:any)=>selectedSet.has(r.key)),visibleRows=showSelected?selectedRows:shown;

 const yearNum=Number(targetYear);
 const validYear=Number.isInteger(yearNum)&&yearNum>=2020&&yearNum<=2100;
 const validMonth=Number.isInteger(targetMonth)&&targetMonth>=1&&targetMonth<=12;
 const maxDay=validYear&&validMonth?new Date(Date.UTC(yearNum,targetMonth,0)).getUTCDate():31;
 const hasDay=targetDay!==''&&targetDay!==null&&targetDay!==undefined;
 const dayNum=hasDay?Number(targetDay):0;
 const validDay=!hasDay||(Number.isInteger(dayNum)&&dayNum>=1&&dayNum<=maxDay);
 const dateError=!validYear?tr('Enter a valid year (2020–2100).','Nhập năm hợp lệ (2020–2100).'):!validDay?tr(`Invalid day for ${String(targetMonth).padStart(2,'0')}/${yearNum} (1–${maxDay}).`,`Ngày không hợp lệ cho tháng ${String(targetMonth).padStart(2,'0')}/${yearNum} (1–${maxDay}).`):'';
 const previewLabel=validYear&&validMonth&&validDay?formatMonthName(yearNum,targetMonth,hasDay?dayNum:undefined):'';
 const previewIso=validYear&&validMonth&&validDay&&hasDay?formatIsoDate(yearNum,targetMonth,dayNum):'';

 async function save(value:string,exgoDate=''){
  if(!admin||!selectedRows.length)return;
  setSaving(true);setError('');
  try{
   await onSave(selectedRows.map((r:any)=>{
    if(!value)return {sourceMonthId:r.month.id,poId:r.order.id,newMonth:''};
    const existing=noticeObjMap.get(r.key);
    const parsed=parseNoticeParts(existing?.newMonth||'');
    const combined=buildNoticeString(value,parsed.overrides);
    return {
     sourceMonthId:r.month.id,
     poId:r.order.id,
     newMonth:combined,
     ...(exgoDate?{exgoDate}:{})
    };
   }));
   setSelected([]);
   toast.success(value?tr('Saved new EXGO notice.','Đã lưu thông báo EXGO mới.'):tr('Cleared notice.','Đã xóa thông báo.'));
  }catch(e:any){setError(e.message);}finally{setSaving(false);}
 }

 async function saveColumnNotice(overrideVal?:string){
  const val=String(overrideVal??noticeColVal).trim();
  if(!admin||!selectedRows.length||!val)return;
  setSaving(true);setError('');
  try{
   await onSave(selectedRows.map((r:any)=>{
    const existing=noticeObjMap.get(r.key);
    const parsed=parseNoticeParts(existing?.newMonth||'');
    const nextOverrides={...parsed.overrides,[noticeCol]:val};
    const combined=buildNoticeString(parsed.newMonth,nextOverrides);
    return {
     sourceMonthId:r.month.id,
     poId:r.order.id,
     newMonth:combined,
     ...(existing?.exgoDate?{exgoDate:existing.exgoDate}:{})
    };
   }));
   setNoticeColVal('');
   setSelected([]);
   toast.success(tr('Saved column notice for Balance review.','Đã lưu thông tin cột cho Balance review.'));
  }catch(e:any){setError(e.message);}finally{setSaving(false);}
 }

 async function handleSaveEmptyBoxCode(){
  if(!admin||savingEmptyCode)return;
  const trimmed=emptyBoxCode.trim();
  setSavingEmptyCode(true);setError('');
  try{
   try{localStorage.setItem(emptyCodeStorageKey,trimmed);}catch{}
   if(onSaveEmptyBoxCode)await onSaveEmptyBoxCode(trimmed);
   setEmptyBoxCode(trimmed);
   setPersistedEmptyCode(trimmed);
   toast.success(tr('Saved Empty Box Item Code.','Đã lưu mã Empty Box.'));
  }catch(e:any){setError(e.message);}finally{setSavingEmptyCode(false);}
 }

 async function handleExportExtraLabels(){
  if(!selectedRows.length||exporting)return;
  setExporting(true);setError('');
  try{
   const {exportExtraLabels}=await import('@/lib/excel');
   const name=await exportExtraLabels(
    workspace,
    selectedRows.map((r:any)=>({month:r.month,order:r.order})),
    company,
    {emptyBoxCode:(admin?emptyBoxCode:persistedEmptyCode).trim()}
   );
   await onLogDownload?.(name);
   toast.success(tr('Exported Extra Labels & Cards.','Đã xuất file Extra Label & Card.'));
  }catch(e:any){setError(e.message);}finally{setExporting(false);}
 }

 async function handleExportSubMaterial(){
  if(!selectedRows.length||exportingSub||!onExportSubMaterial)return;
  setExportingSub(true);setError('');
  try{
   await onExportSubMaterial(selectedRows.map((r:any)=>({month:r.month,order:r.order})));
   toast.success(tr('Exported Sub Material.','Đã xuất file Sub Material.'));
  }catch(e:any){setError(e.message);}finally{setExportingSub(false);}
 }

 return <section className="panel po-month-notices"><div className="panel-body">
  {admin&&<div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit, minmax(480px, 1fr))',gap:'12px',marginBottom:'12px'}}>
   <div style={cardBoxStyle}>
    <div style={{display:'grid',gridTemplateColumns:'96px 136px 96px auto auto',gap:'8px',alignItems:'end'}}>
     <label style={fieldStackStyle}><span style={labelTextStyle}>{tr('New EXGO year','Năm EXGO')}</span><input type="number" min="2020" max="2100" style={controlBoxStyle} value={targetYear} onChange={e=>setTargetYear(e.target.value===''?'':+e.target.value)}/></label>
     <label style={fieldStackStyle}><span style={labelTextStyle}>{tr('New EXGO month','Tháng EXGO')}</span><select style={{...controlBoxStyle,cursor:'pointer'}} value={targetMonth} onChange={e=>setTargetMonth(+e.target.value)}>{MONTH_NAMES.map((name,i)=><option key={i+1} value={i+1}>{String(i+1).padStart(2,'0')} - {name}</option>)}</select></label>
     <label style={fieldStackStyle}><span style={labelTextStyle}>{tr('Day (opt.)','Ngày (tùy chọn)')}</span><input type="number" min="1" max={maxDay} style={controlBoxStyle} placeholder={`1–${maxDay}`} value={targetDay} onChange={e=>setTargetDay(e.target.value===''?'':+e.target.value)}/></label>
     <button className="primary" style={actionBtnStyle} disabled={saving||!selectedRows.length||!previewLabel} onClick={()=>void save(previewLabel,previewIso)}>{saving?tr('Saving…','Đang lưu…'):tr('Save new EXGO','Lưu EXGO mới')}</button>
     <button style={actionBtnStyle} disabled={saving||!selectedRows.length} onClick={()=>void save('')}>{tr('Clear notice','Xóa thông báo')}</button>
    </div>
    <div style={{fontSize:'12px',color:dateError?'#dc2626':'#0369a1',fontWeight:600,minHeight:'18px',lineHeight:'18px'}}>
     {dateError?dateError:previewLabel?`${tr('Preview: ','Xem trước: ')}${previewLabel}${previewIso?` (${previewIso})`:''}`:''}
    </div>
   </div>

   <div style={cardBoxStyle}>
    <div style={{display:'grid',gridTemplateColumns:'168px minmax(150px, 1fr) auto auto',gap:'8px',alignItems:'end'}}>
     <label style={fieldStackStyle}>
      <span style={labelTextStyle}>{tr('Balance column','Cột trên Balance')}</span>
      <select style={{...controlBoxStyle,cursor:'pointer'}} value={noticeCol} onChange={e=>setNoticeCol(e.target.value)}>
       {NOTICE_COLUMNS.map(c=><option key={c.value} value={c.value}>{c.label}</option>)}
      </select>
     </label>
     <label style={fieldStackStyle}>
      <span style={labelTextStyle}>{tr('New value in Balance','Giá trị mới trên Balance')}</span>
      <input style={controlBoxStyle} placeholder={tr('e.g. MID NOV, END MAR, BLANK…','VD: MID NOV, END MAR, BLANK…')} value={noticeColVal} onChange={e=>setNoticeColVal(e.target.value)}/>
     </label>
     <button type="button" style={actionBtnStyle} disabled={saving||!selectedRows.length} onClick={()=>void saveColumnNotice('BLANK')}>{tr('Mark Blank','Note trống')}</button>
     <button type="button" className="primary" style={actionBtnStyle} disabled={saving||!selectedRows.length||!noticeColVal.trim()} onClick={()=>void saveColumnNotice()}>{saving?tr('Saving…','Đang lưu…'):tr('Save column notice','Lưu thông tin cột')}</button>
    </div>
    <div style={{minHeight:'18px',lineHeight:'18px'}}/>
   </div>
  </div>}

  {error&&<p className="error" role="alert">{error}</p>}

  <div className="row wrap" style={{justifyContent:'flex-start',alignItems:'center',gap:'8px',marginBottom:'10px'}}>
   <button disabled={saving||showSelected||!shown.length} onClick={()=>setSelected(prev=>Array.from(new Set([...prev,...shown.map((r:any)=>r.key)])))}>{tr('Select filtered','Chọn tất cả đang lọc')}</button>
   <button disabled={saving||!selected.length} onClick={()=>setSelected([])}>{tr('Clear selection','Bỏ chọn')}</button>
   <button disabled={!hasActiveFilters} onClick={()=>{setQuery('');setFilters({});setShowSelected(false);setLimit(100);}}>{tr('Clear filter','Xóa bộ lọc')}</button>
   <button disabled={!selectedRows.length&&!showSelected} onClick={()=>{setShowSelected(!showSelected);setLimit(100);}}>{showSelected?tr('Show search results','Hiện kết quả tìm kiếm'):tr('View selected','Xem PO đã chọn')}</button>
   <button className="export-usage" disabled={saving||exporting||!selectedRows.length} onClick={()=>void handleExportExtraLabels()}><Download size={16}/>{exporting?tr('Exporting…','Đang xuất…'):tr('Extra Labels & Cards','Extra Label & Card')}</button>
   <button type="button" className="orange" disabled={saving||exporting||exportingSub||!selectedRows.length||!onExportSubMaterial} onClick={()=>void handleExportSubMaterial()} style={{display:'inline-flex',alignItems:'center',gap:'6px'}}><Download size={16}/>{exportingSub?tr('Exporting…','Đang xuất…'):tr('Export Sub Material','Xuất Sub Material')}</button>
   {admin&&<div style={{display:'inline-flex',alignItems:'center',gap:'6px'}}>
    <label style={{display:'inline-flex',alignItems:'center',gap:'6px',fontSize:'13px',fontWeight:600}}>
     <span style={{whiteSpace:'nowrap'}}>{tr('Empty Box Item Code','Mã Empty Box')}:</span>
     <input style={{...controlBoxStyle,height:'34px',width:'340px',padding:'0 10px',fontSize:'13px',fontWeight:500}} placeholder={tr('Enter Empty Box code','Nhập mã Empty Box')} value={emptyBoxCode} onChange={e=>setEmptyBoxCode(e.target.value)}/>
    </label>
    <button type="button" className="primary" style={{height:'34px',padding:'0 12px',display:'inline-flex',alignItems:'center',gap:'5px',whiteSpace:'nowrap'}} disabled={savingEmptyCode||emptyBoxCode.trim()===persistedEmptyCode} onClick={()=>void handleSaveEmptyBoxCode()}><Save size={14}/>{savingEmptyCode?tr('Saving…','Đang lưu…'):tr('Save','Lưu')}</button>
   </div>}
   <span style={{fontSize:'13px',color:'#334155',marginLeft:'4px'}}><b>{selectedRows.length} {tr('selected','đã chọn')}</b> · {visibleRows.length} PO</span>
  </div>

  <div style={{display:'flex',alignItems:'center',gap:'8px',marginBottom:'8px',backgroundColor:'#f1f5f9',padding:'8px 10px',borderRadius:'8px',border:'1px solid #e2e8f0'}}>
   <Search size={16} style={{color:'#64748b',flexShrink:0}}/>
   <input style={{...controlBoxStyle,height:'36px',border:'1px solid #cbd5e1'}} placeholder={tr('Search WSV PO, ON PO, country, SKU, month or notice…','Tìm nhanh WSV PO, ON PO, quốc gia, SKU, tháng hoặc ghi chú…')} value={query} onChange={e=>{setQuery(e.target.value);setShowSelected(false);setLimit(100);}}/>
  </div>

  <div className="po-month-notices-table" onScroll={e=>{const el=e.currentTarget;if(el.scrollTop+el.clientHeight>=el.scrollHeight-120)setLimit(current=>Math.min(current+100,visibleRows.length));}}>
   <table>
    <thead><tr><th style={{verticalAlign:'bottom'}}>{tr('Select','Chọn')}</th>{filterFields.map(k=>{const label=k==='factoryPo'?company+' PO':k==='onPo'?'ON PO':k==='country'?tr('Country','Quốc gia'):k==='sku'?'SKU':k==='month'?tr('Current month','Tháng hiện tại'):tr('New EXGO','EXGO mới');return <th key={k} style={{verticalAlign:'bottom'}}><div className="notice-filter-heading" style={{display:'flex',flexDirection:'column',gap:'4px'}}><span style={{whiteSpace:'nowrap'}}>{label}</span><ColumnFilter label={label} values={options[k]||[]} selected={filters[k]||[]} onChange={values=>{setFilters(prev=>({...prev,[k]:values}));setShowSelected(false);setLimit(100);}} display={showValue} renderValue={k==='country'?(value=><CountryLabel value={value}/>):undefined} language={language}/></div></th>})}</tr></thead>
    <tbody>{visibleRows.slice(0,limit).map(({month,order,key}:any,idx:number)=>{const isSelected=selectedSet.has(key);const isHovered=hoveredKey===key;const rowBg=isSelected?(isHovered?'#dbeafe':'#eff6ff'):isHovered?'#f1f5f9':idx%2===1?'#f8fafc':'#ffffff';return <tr key={key} className="selectable-po-row" data-selected={isSelected} onMouseEnter={()=>setHoveredKey(key)} onMouseLeave={()=>setHoveredKey(cur=>cur===key?null:cur)} onClick={e=>{if(saving||(e.target as HTMLElement).closest('button,a,input,[role=checkbox]'))return;setSelected(prev=>prev.includes(key)?prev.filter(x=>x!==key):[...prev,key]);}} style={{cursor:saving?'default':'pointer',backgroundColor:rowBg,transition:'background-color 0.15s ease'}}><td><input type="checkbox" checked={isSelected} disabled={saving} aria-label={tr('Select PO ','Chọn PO ')+(order.factoryPo||order.onPo)} onChange={e=>setSelected(prev=>prev.includes(key)?prev.filter(x=>x!==key):[...prev,key])}/></td><td><b>{order.factoryPo||'—'}</b></td><td>{order.onPo||'—'}</td><td><CountryLabel value={order.country}/></td><td>{order.sku||'—'}</td><td>{month.name}</td><td className="po-month-notice-value">{String(notes.get(key)||'—')}</td></tr>;})}</tbody>
   </table>
  </div>
 </div></section>;
}
