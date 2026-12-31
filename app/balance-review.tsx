'use client';
import {CountryLabel} from './country-tone';
import {useEffect,useMemo,useState} from 'react';
import {Star,Upload} from 'lucide-react';
import ImportMapping from './import-mapping';
import PoMonthNotices from './po-month-notices';
import {importOrders,savedImportMapping,balanceReviewColumns} from '@/lib/order-import';
import {splitBalanceOrders} from '@/lib/balance-separation';
import {sortMonths} from '@/lib/month-order';
import {reviewBalance,reclassifySavedBalance} from '@/lib/balance-review';
import {balanceStatusTotals,balanceExgoGroups} from '@/lib/balance-summary';

function monthBackground(rows:any[]){
 const statuses=new Set(rows.map((row:any)=>row.status));
 const colors=[statuses.has('same')&&'#e5f5ea',statuses.has('new')&&'#e6f0ff',statuses.has('changed')&&'#fff2d9',statuses.has('missing')&&'#ffebed',(statuses.has('unverified')||statuses.has('ambiguous'))&&'#eeeaff'].filter(Boolean) as string[];
 if(!colors.length)return undefined;
 if(colors.length===1)return colors[0];
 return 'linear-gradient(to right, '+colors.map((color,i)=>`${color} ${i*100/colors.length}% ${(i+1)*100/colors.length}%`).join(', ')+')';
}

function normalizePoText(val:any):string{
 return String(val??'').normalize('NFKC').replace(/[\r\n\t]+/g,' ').replace(/\s+/g,' ').trim().toUpperCase();
}

function extractOnPoFromFileName(sourceFile:string,wsvPo:string):string{
 const base=String(sourceFile||'').replace(/\.(xlsx|xls)$/i,'').trim();
 if(!base)return '';
 const tokens=base.split(/[_\s]+/).filter(Boolean).map(t=>normalizePoText(t));
 const onToken=tokens.find(t=>/^\d+ON[A-Z0-9]+$/.test(t));
 if(onToken)return onToken;
 const cleanW=normalizePoText(wsvPo);
 if(cleanW){
  const idx=tokens.indexOf(cleanW);
  if(idx>=0&&idx+1<tokens.length){
   const nextTok=tokens[idx+1];
   if(nextTok&&!/^\d+CTNS?$/.test(nextTok))return nextTok;
  }
 }
 return '';
}

const statBadgeStyle={
 display:'inline-flex',
 alignItems:'center',
 justifyContent:'center',
 gap:'4px',
 minWidth:'118px',
 height:'30px',
 padding:'0 12px',
 boxSizing:'border-box' as const,
 whiteSpace:'nowrap' as const,
 fontSize:'12.5px',
 lineHeight:'1'
};

const tabBarStyle={
 display:'inline-flex',
 alignItems:'center',
 gap:'6px',
 padding:'6px',
 backgroundColor:'#ffffff',
 borderRadius:'10px',
 border:'1px solid #cbd5e1',
 boxShadow:'0 1px 2px rgba(15,23,42,0.04)',
 marginBottom:'12px'
};

const tabBtnStyle=(active:boolean)=>({
 height:'42px',
 minWidth:'164px',
 padding:'0 22px',
 display:'inline-flex',
 alignItems:'center',
 justifyContent:'center',
 border:'none',
 borderRadius:'8px',
 fontSize:'13.5px',
 fontWeight:600,
 cursor:'pointer',
 backgroundColor:active?'#12315f':'transparent',
 color:active?'#ffffff':'#1e293b',
 boxShadow:active?'0 1px 2px rgba(15,23,42,0.12)':'none',
 transition:'all 0.15s ease',
 whiteSpace:'nowrap' as const
});

export default function BalanceReview({
 ws,
 ppWorkspace,
 company,
 language,
 revision,
 userEmail,
 admin=false,
 onSaveRule,
 onSaveTemplate,
 onSaveNotice,
 onSaveEmptyBoxCode,
 onLogDownload,
 onExportSubMaterial
}:any){
 const vi=language==='VI', tr=(en:string,vn:string)=>vi?vn:en;
 const tabKey='pls-po-balance-tab:'+String(userEmail||'').toLowerCase()+':'+company;
 const [activeTab,setActiveTab]=useState<'review'|'notices'>('notices');
 useEffect(()=>{
  try{
   const saved=localStorage.getItem(tabKey);
   if(saved==='review'||saved==='notices')setActiveTab(saved);
  }catch{}
 },[tabKey]);
 const selectTab=(tab:'review'|'notices')=>{
  setActiveTab(tab);
  try{localStorage.setItem(tabKey,tab);}catch{}
 };

 const [result,setResult]=useState<any>(null),[name,setName]=useState(''),[error,setError]=useState(''),[loading,setLoading]=useState(false),[groupLimits,setGroupLimits]=useState<Record<string,number>>({}),[monthLimits,setMonthLimits]=useState<Record<string,number>>({}),[mapping,setMapping]=useState<any>(null),[savedRevision,setSavedRevision]=useState<number|null>(null),[storageWarning,setStorageWarning]=useState(false);
 const [customColumns,setCustomColumns]=useState<string[]>([]),[newColumn,setNewColumn]=useState('');
 const [rules,setRules]=useState<{column:string;value:string}[]>([]),[rawRows,setRawRows]=useState<any[]>([]),[fileColumns,setFileColumns]=useState<{name:string;column:number}[]>([]),[ruleSaving,setRuleSaving]=useState(false);

 const reviewMonths=useMemo(
  ()=>(Array.isArray(ws?.allMonths)&&ws.allMonths.length?ws.allMonths:(ws?.months||[])),
  [ws?.allMonths,ws?.months]
 );

 const reviewNotices=useMemo(
  ()=>(Array.isArray(ws?.allPoMonthNotices)?ws.allPoMonthNotices:(ws?.poMonthNotices||[])),
  [ws?.allPoMonthNotices,ws?.poMonthNotices]
 );

 const activePpWs=ppWorkspace||ws?.ppWorkspace;
 const secondaryLabel=String(activePpWs?.secondaryProductLabel||'').trim()||'Tango';

 const findStandaloneMatch=useMemo(()=>{
  const rows:any[]=Array.isArray(activePpWs?.standaloneDatabaseRows)?activePpWs.standaloneDatabaseRows:[];
  const byExactKey=new Map<string,any>();
  const byFallbackKey=new Map<string,any>();
  const byWsvOnly=new Map<string,any[]>();

  for(const d of rows){
   const w=normalizePoText(d?.wsvPo);
   if(!w)continue;
   const f=normalizePoText(d?.factoryPo);
   byExactKey.set(`${w}__${f}`,d);
   const effOn=f||extractOnPoFromFileName(d?.sourceFile,w);
   if(effOn)byFallbackKey.set(`${w}__${effOn}`,d);
   const list=byWsvOnly.get(w)||[];
   list.push(d);
   byWsvOnly.set(w,list);
  }

  return (o:any)=>{
   const w=normalizePoText(o?.factoryPo||o?.wsvPo);
   const f=normalizePoText(o?.onPo);
   if(!w)return null;
   const exact=byExactKey.get(`${w}__${f}`);
   if(exact)return exact;
   if(f){
    const fb=byFallbackKey.get(`${w}__${f}`);
    if(fb)return fb;
   }
   const sameWsv=byWsvOnly.get(w)||[];
   if(sameWsv.length===1)return sameWsv[0];
   return null;
  };
 },[activePpWs?.standaloneDatabaseRows]);

 const unassignedTangoMatchedCount=useMemo(()=>{
  if(!result?.unassigned?.length)return 0;
  return result.unassigned.reduce((acc:number,o:any)=>acc+(findStandaloneMatch(o)?1:0),0);
 },[result?.unassigned,findStandaloneMatch]);

 const notedMonthIds=useMemo(()=>{
  const ids=new Set<string>();
  for(const n of reviewNotices){
   const hasContent=String(n?.newMonth??'').trim()||String(n?.exgoDate??'').trim()||(n?.columnOverrides&&Object.values(n.columnOverrides).some((v:any)=>String(v??'').trim()));
   if(n?.sourceMonthId&&hasContent)ids.add(String(n.sourceMonthId));
  }
  return ids;
 },[reviewNotices]);

 useEffect(()=>{const saved=ws.balanceReviewRule;const list=Array.isArray(saved)?saved:saved?[saved]:[];const grouped:{column:string;value:string}[]=[];for(const r of list){const existing=grouped.find(item=>item.column===r.column);if(existing)existing.value+='\n'+r.value;else grouped.push({column:r.column,value:r.value});}setRules(grouped);},[company,JSON.stringify(ws.balanceReviewRule)]);
 useEffect(()=>{setCustomColumns(ws.balanceReviewColumns?.custom||[]);},[company,JSON.stringify(ws.balanceReviewColumns)]);

 const sessionKey='pls-balance-review:'+String(userEmail||'').toLowerCase()+':'+company;
 useEffect(()=>{try{const raw=sessionStorage.getItem(sessionKey);if(raw){const saved=JSON.parse(raw);if(saved?.result&&saved?.name){setResult(reclassifySavedBalance(saved.result,reviewMonths,ws.exgoCalendar||{},reviewNotices));setName(saved.name);setSavedRevision(saved.revision??null);setRawRows(saved.rawRows||[]);setFileColumns(saved.columns||[]);}}}catch{setStorageWarning(true);}},[sessionKey,JSON.stringify(reviewNotices),reviewMonths.length]);

 function classify(fileName:string,parsed:any[],columns:any[],rule:any){
  const split=splitBalanceOrders(parsed,columns,rule);
  const review=reviewBalance(sortMonths(reviewMonths),split.ordinary,company,ws.exgoCalendar||{},reviewNotices);
  const norm=(v:any)=>String(v??'').normalize('NFKC').trim().toUpperCase();
  const separatedKeys=new Set(split.separate.map(o=>company==='WSV'?norm(o.factoryPo):norm(o.onPo)+'|'+norm(o.mos)));
  const reports=review.reports.map(({month,rows}:any)=>({month:{id:month.id,name:month.name,year:month.year,month:month.month,day:month.day,exgoDate:month.exgoDate,exgoSlots:month.exgoSlots,prefix:month.prefix},rows:rows.filter((r:any)=>!separatedKeys.has(company==='WSV'?norm(r.old.factoryPo):norm(r.old.onPo)+'|'+norm(r.old.mos)))}));
  const next={...review,reports,separate:split.separate,fileCount:parsed.length,needsCalendarCheck:split.ordinary.some((o:any)=>String(o.exgo||'').trim()&&!/\b20\d{2}\b|[-/.]\s*\d{2}\b/.test(String(o.exgo)))&&!(ws.exgoCalendar?.year&&ws.exgoCalendar?.month)};
  setResult(next);setName(fileName);setSavedRevision(revision);setStorageWarning(false);try{sessionStorage.setItem(sessionKey,JSON.stringify({result:next,name:fileName,revision,rawRows:parsed,columns}));}catch{setStorageWarning(true);}setGroupLimits({});setMonthLimits({});setMapping(null);
 }
 async function finish(file:File,parsed:any[]){const {columns,rows}=await balanceReviewColumns(file,parsed);classify(file.name,rows,columns,ws.balanceReviewRule);setRawRows(rows);setFileColumns(columns);}
 async function saveRule(){if(!admin||!onSaveRule)return;const rule=rules.flatMap(r=>{const values=r.value.split(/\r?\n/).map(v=>v.trim()).filter(Boolean);return (values.length?values:['']).map(value=>({column:r.column.trim(),value}));});if(rule.some(r=>!r.column||!r.value)){setError(tr('Choose a column and enter a value for every rule.','Chọn cột và nhập nội dung cho từng điều kiện.'));return;}try{if(rawRows.length)splitBalanceOrders(rawRows,fileColumns,rule);setRuleSaving(true);if(await onSaveRule(rule,{hidden:ws.balanceReviewColumns?.hidden||[],custom:customColumns})){setError(!rawRows.length&&name?tr('Setting saved. Choose the balance file again to update the results.','Đã lưu cài đặt. Chọn lại file Balance để cập nhật kết quả.'):'');if(rawRows.length)classify(name,rawRows,fileColumns,rule);}}catch(e:any){setError(e.message);}finally{setRuleSaving(false);}}

 async function read(file:File){setError('');setLoading(true);try{
  const profiles=[...(ws.profiles||[]),...reviewMonths.flatMap((m:any)=>m.profiles||[])].filter((p:any)=>p?.sizes?.length).sort((a:any,b:any)=>b.sizes.length-a.sizes.length);
  const unique=profiles.filter((p:any,i:number)=>profiles.findIndex((q:any)=>JSON.stringify(q.sizes)===JSON.stringify(p.sizes))===i);
  if(!unique.length)throw Error(tr('No saved size table is available.','Không có size table đã lưu để kiểm tra file.'));
  const saved=await savedImportMapping(file,company,ws.importTemplates||[]);let parsed:any[]=[],lastError:any;
  for(const p of unique){try{parsed=await importOrders(file,company,[p],saved?.mapping,true);break;}catch(e:any){lastError=e;}}
  if(!parsed.length){setMapping({file,profile:unique[0],error:lastError?.message||'No PO rows found.',mapping:saved?.mapping});return;}
  await finish(file,parsed);
 }catch(e:any){setError(e.message);}finally{setLoading(false);}}

 function keepMonthPosition(e:any){const summary=e.currentTarget as HTMLElement,details=summary.parentElement as HTMLDetailsElement;if(!details?.open)return;const top=summary.getBoundingClientRect().top;requestAnimationFrame(()=>{if(!summary.isConnected)return;const shift=summary.getBoundingClientRect().top-top;if(Math.abs(shift)>1)window.scrollBy({top:shift,behavior:'instant'});});}
 const po=(o:any)=>o.factoryPo||o.onPo||'—';
 const statusLabel=(status:string)=>({same:tr('Match','Khớp'),new:tr('New PO','PO mới'),changed:tr('Changed','Thay đổi'),missing:tr('Not found','Không tìm thấy'),unverified:tr('Check','Cần kiểm tra'),ambiguous:tr('Multiple matches','Nhiều kết quả')} as Record<string,string>)[status]||status;
 const formatQty=(n:number)=>n.toLocaleString();
 const defaultColumns=['ORDER TYPE','PO Category','MOS','WAREHOUSE','EXGO MONTH','Remark','Priority','Final destination','Shipment status','Delivery form','Received from','Category','Season','Status','Progress'];
 const availableColumns=[...new Set([...(fileColumns.length?fileColumns.map(c=>c.name):defaultColumns),...customColumns,...rules.map(r=>r.column)].filter(Boolean))];
 const reasonLabel=(reason:string)=>({ambiguous_year:tr('Year is ambiguous; check the source file','Chưa rõ năm; kiểm tra file gốc'),missing_exgo:tr('EXGO is blank','Thiếu EXGO'),unrecognized_exgo:tr('EXGO format not recognized','Chưa nhận diện được EXGO'),no_month:tr('No matching month on website','Chưa có tháng tương ứng trên web'),multiple_months:tr('Multiple matching months','Có nhiều tháng phù hợp'),special_exgo:tr('Special EXGO needs review','EXGO đặc biệt cần kiểm tra'),period_mismatch:tr('No matching month period','Chưa khớp kỳ tháng')} as Record<string,string>)[reason]||tr('Please verify month','Cần kiểm tra tháng');

 return <>
  <div style={tabBarStyle}>
   <button type="button" style={tabBtnStyle(activeTab==='notices')} onClick={()=>selectTab('notices')}>
    {tr('PO month notices','Thông báo tháng PO')}
   </button>
   <button type="button" style={tabBtnStyle(activeTab==='review')} onClick={()=>selectTab('review')}>
    {tr('Balance review','Đối chiếu Balance')}
   </button>
  </div>

  {/* Giữ mount cả 2 tab bằng hidden để không mất trạng thái đang mở và các dấu tích khi chuyển qua lại */}
  <div hidden={activeTab!=='notices'}>
   <PoMonthNotices
    workspace={ws}
    language={language}
    company={company}
    admin={admin}
    onSave={onSaveNotice}
    onSaveEmptyBoxCode={onSaveEmptyBoxCode}
    onLogDownload={onLogDownload}
    onExportSubMaterial={onExportSubMaterial}
   />
  </div>

  <div hidden={activeTab!=='review'}>
   <section className="panel balance-review"><div className="panel-body">
    {admin&&<details className="balance-rule-settings">
     <summary>{tr('Separate PO settings','Điều kiện tách PO riêng')} <span className="balance-rule-count">{rules.length} {tr('rules','điều kiện')}</span></summary>
     <div className="balance-rule-content">
      {rules.map((rule,i)=>{
       const options=availableColumns.includes(rule.column)||!rule.column?availableColumns:[rule.column,...availableColumns];
       return <div className="row wrap balance-rule-row" key={i}>
        <label>{tr('Column name','Tên cột')}
         <select value={rule.column} onChange={e=>setRules(current=>current.map((r,j)=>j===i?{...r,column:e.target.value}:r))}>
          <option value="">{tr('Choose column','Chọn cột')}</option>
          {options.map((column,j)=><option key={j} value={column}>{column}</option>)}
         </select>
        </label>
        <label>{tr('Exact values (one per line)','Giá trị cần khớp (mỗi dòng một giá trị)')}
         <textarea rows={2} value={rule.value} onChange={e=>setRules(current=>current.map((r,j)=>j===i?{...r,value:e.target.value}:r))} placeholder={tr('Enter one value per line','Nhập mỗi giá trị trên một dòng')}/>
        </label>
        <button type="button" onClick={()=>setRules(current=>current.filter((_,j)=>j!==i))}>{tr('Remove','Xóa')}</button>
       </div>;
      })}
      <div className="row wrap" style={{gap:'8px',alignItems:'center'}}>
       <input style={{maxWidth:'240px'}} aria-label={tr('Custom column name','Tên cột tùy chỉnh')} value={newColumn} onChange={e=>setNewColumn(e.target.value)} placeholder={tr('Add custom column name…','Thêm tên cột mới nếu thiếu…')}/>
       <button type="button" disabled={!newColumn.trim()} onClick={()=>{const value=newColumn.trim();if(value){setCustomColumns(current=>[...new Set([...current,value])]);setNewColumn('');}}}>{tr('Add column','Thêm cột')}</button>
      </div>
      <div className="row wrap balance-rule-actions">
       <button type="button" onClick={()=>setRules(current=>[...current,{column:'',value:''}])}>{tr('Add condition','Thêm điều kiện')}</button>
       <button type="button" className="primary" disabled={ruleSaving} onClick={()=>void saveRule()}>{ruleSaving?tr('Saving…','Đang lưu…'):tr('Save settings','Lưu cài đặt')}</button>
      </div>
     </div>
    </details>}

    <div className="row wrap balance-toolbar"><label className="button primary"><Upload size={16}/>{loading?tr('Checking…','Đang kiểm tra…'):tr('Choose Total Balance','Chọn file Total Balance')}<input disabled={loading} type="file" accept=".xlsx" onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void read(f);}}/></label>{result&&<button onClick={()=>{setResult(null);setName('');setError('');setSavedRevision(null);setStorageWarning(false);try{sessionStorage.removeItem(sessionKey);}catch{}}}>{tr('Clear result','Xóa kết quả')}</button>}{name&&<span className="balance-filename"><span>{tr('Selected file','File đã chọn')}</span><b>{name}</b></span>}</div>

    {loading&&<p role="status">{tr('Reading and validating file…','Đang đọc và kiểm tra file…')}</p>}{error&&<p className="error" role="alert">{tr('Cannot compare this file: ','Không thể đối chiếu file này: ')}{error}</p>}
    {result&&<>{result.needsCalendarCheck&&<p className="balance-stale" role="status">{tr('Some EXGO values have no year. Check the EXGO year setting before relying on the month results.','Một số EXGO không ghi năm. Hãy kiểm tra thiết lập năm EXGO trước khi sử dụng kết quả theo tháng.')}</p>}{savedRevision!==null&&savedRevision!==revision&&<p className="balance-stale" role="status">{tr('Website data has changed since this review. Upload the balance again to refresh the comparison.','Dữ liệu website đã thay đổi sau lần đối chiếu này. Chọn lại file balance để cập nhật kết quả.')}</p>}{storageWarning&&<p className="balance-stale">{tr('This result remains while navigating, but may be lost if you refresh the page.','Kết quả được giữ khi chuyển trang, nhưng có thể mất khi tải lại trang.')}</p>}<div className="balance-overview"><div><span>{tr('POs in file','PO trong file')}</span><strong>{result.fileCount}</strong></div><div><span>{tr('No matching month','Chưa khớp tháng')}</span><strong>{result.unassigned.length}</strong></div><div><span>{tr('Needs verification','Cần kiểm tra thêm')}</span><strong>{result.ambiguous.length}</strong></div></div><div className="balance-section-heading"><h3>{tr('Monthly results','Kết quả theo tháng')}</h3></div>
    {result.reports.map(({month,rows}:any)=>{const count=(s:string)=>rows.filter((r:any)=>r.status===s).length;const checkCount=count('ambiguous')+count('unverified');const hasNotice=notedMonthIds.has(String(month.id));return <details className="group-box balance-month" key={month.id}><summary className="balance-month-summary" onClick={keepMonthPosition} style={{background:monthBackground(rows),display:'flex',alignItems:'center',gap:'12px'}}><span className="balance-month-name" style={{display:'grid',gridTemplateColumns:'minmax(260px, 340px) 64px',alignItems:'center',columnGap:'16px',flex:'1 1 auto',minWidth:0,width:'auto',maxWidth:'none'}}><span className="balance-month-trigger" style={{display:'inline-flex',alignItems:'center',gap:'6px',whiteSpace:'nowrap',minWidth:0,overflow:'hidden'}}>{hasNotice&&<Star size={14} fill="#f59e0b" color="#f59e0b" style={{flexShrink:0}} aria-label={tr('Has PO month notice','Có thông báo PO')}/>}<b className="balance-month-label" style={{whiteSpace:'nowrap',overflow:'hidden',textOverflow:'ellipsis',minWidth:0}}>{String(month.name||'').replace(/\s+20\d{2}$/,'')}</b><b className="balance-month-year" style={{whiteSpace:'nowrap',flexShrink:0}}>{String(month.name||'').match(/(20\d{2})$/)?.[1]||month.year||''}</b></span><small style={{whiteSpace:'nowrap',flexShrink:0,textAlign:'left',fontVariantNumeric:'tabular-nums'}}>{rows.length} PO</small></span><span className="balance-month-metrics" style={{display:'flex',flexWrap:'nowrap',alignItems:'center',justifyContent:'flex-end',gap:'8px',marginLeft:'auto',flexShrink:0}}>{checkCount>0&&<span className="balance-stat balance-stat-check" style={statBadgeStyle}>{tr('Check','Cần kiểm tra')}: <b>{checkCount}</b></span>}<span className="balance-stat balance-stat-same" style={statBadgeStyle}>{tr('Match','Khớp')}: <b>{count('same')}</b></span><span className="balance-stat balance-stat-new" style={statBadgeStyle}>{tr('New','Mới')}: <b>{count('new')}</b></span><span className="balance-stat balance-stat-change" style={statBadgeStyle}>{tr('Changed','Thay đổi')}: <b>{count('changed')}</b></span><span className="balance-stat balance-stat-missing" style={statBadgeStyle}>{tr('Not found','Không tìm thấy')}: <b>{count('missing')}</b></span></span></summary>{!rows.length?<p>{tr('No current or published POs.','Không có PO hiện tại hoặc PO đã xuất.')}</p> :<div className="balance-table-wrap"><table className="balance-data-table"><thead><tr><th>{company} PO</th><th>ON PO</th><th>{tr('Country','Quốc gia')}</th><th>SKU</th><th>QTY</th><th>{tr('Status','Trạng thái')}</th><th>{tr('Changes: website → balance','Thay đổi: web → balance')}</th></tr></thead><tbody>{rows.slice(0,monthLimits[month.id]||100).map((r:any,i:number)=><tr key={i} className={'balance-row balance-'+r.status}><td><b>{po(r.old)}</b>{r.origin==='published'&&<small>{tr('Published','Đã xuất')}</small>}{r.origin==='balance-notice'&&<small>{tr('Via Notice · ','Theo Notice · ')}{r.old.exgo}</small>}</td><td>{r.old.onPo||'—'}</td><td><CountryLabel value={r.old.country}/></td><td>{r.old.sku||'—'}</td><td className="balance-qty">{r.old.total??'—'}</td><td><span className={'balance-row-status balance-status-'+r.status}>{statusLabel(r.status)}</span></td><td>{r.changes.length?<div className="balance-changes">{r.changes.map((c:any,j:number)=><span key={j}><b>{c.label}:</b> {c.before||'—'} <span aria-hidden="true">→</span> {c.unverified?tr('blank / missing','trống / thiếu cột'):(c.after||'—')}</span>)}</div>:'—'}</td></tr>)}</tbody><tfoot>{balanceStatusTotals(rows).map(total=><tr key={total.status} className="balance-total-row"><td colSpan={4}>{tr('TOTAL','TỔNG')} · {statusLabel(total.status)} ({total.count} PO)</td><td className="balance-qty">{formatQty(total.total)}</td><td colSpan={2}/></tr>)}</tfoot></table>{rows.length>(monthLimits[month.id]||100)&&<button className="balance-more" onClick={()=>setMonthLimits(current=>({...current,[month.id]:(current[month.id]||100)+100}))}>{tr('Show more','Xem thêm')}</button>}</div>}</details>})}
    {(result.separate||[]).length>0&&<details className="group-box balance-unassigned"><summary onClick={keepMonthPosition}><span><b>{tr('Separate POs','PO riêng')}</b> · {result.separate.length}</span></summary><div className="balance-table-wrap balance-unassigned-table"><table className="balance-data-table"><thead><tr><th>{company} PO</th><th>ON PO</th><th>{tr('Country','Quốc gia')}</th><th>SKU</th><th>MOS</th><th>EXGO</th><th>QTY</th></tr></thead><tbody>{result.separate.map((o:any,i:number)=><tr key={i}><td><b>{po(o)}</b></td><td>{o.onPo||'—'}</td><td><CountryLabel value={o.country}/></td><td>{o.sku||'—'}</td><td>{o.mos||'—'}</td><td>{o.exgo||'—'}</td><td className="balance-qty">{o.total??'—'}</td></tr>)}</tbody><tfoot><tr className="balance-total-row"><td colSpan={6}>{tr('TOTAL','TỔNG')} · {result.separate.length} PO</td><td className="balance-qty">{formatQty(result.separate.reduce((n:number,o:any)=>n+(Number(o.total)||0),0))}</td></tr></tfoot></table></div></details>}
    <details className="group-box balance-unassigned"><summary onClick={keepMonthPosition}><span><b>{tr('POs without a matching month','PO chưa xác định được tháng')}</b> · {result.unassigned.length}{unassignedTangoMatchedCount>0&&<span style={{marginLeft:'10px',display:'inline-flex',alignItems:'center',padding:'2px 9px',borderRadius:'999px',background:'#dcfce7',color:'#166534',border:'1px solid #86efac',fontSize:'12px',fontWeight:600}}>{secondaryLabel} PL: {unassignedTangoMatchedCount}</span>}</span></summary>{balanceExgoGroups(result.unassigned,ws.exgoCalendar||{}).map(group=>{const groupTangoCount=group.rows.reduce((acc:number,o:any)=>acc+(findStandaloneMatch(o)?1:0),0);return <section className="balance-exgo-group" key={group.key||'__no_exgo'}><div className="balance-exgo-heading"><b>{group.label||tr('No EXGO','Không có EXGO')}</b><span>{group.rows.length} PO{groupTangoCount>0&&<span style={{marginLeft:'8px',display:'inline-flex',alignItems:'center',padding:'1px 8px',borderRadius:'999px',background:'#dcfce7',color:'#166534',border:'1px solid #86efac',fontSize:'11.5px',fontWeight:600}}>{tr(`In ${secondaryLabel} PL: ${groupTangoCount}`,`Đã có PL ${secondaryLabel}: ${groupTangoCount}`)}</span>}</span></div><div className="balance-table-wrap balance-unassigned-table"><table className="balance-data-table"><thead><tr><th>{company} PO</th><th>ON PO</th><th>{tr('Country','Quốc gia')}</th><th>SKU</th><th>MOS</th><th>EXGO</th><th>QTY</th><th>{tr('Reason','Lý do')}</th></tr></thead><tbody>{group.rows.slice(0,groupLimits[group.key]||100).map((o:any,i:number)=>{const tangoMatch=findStandaloneMatch(o);const tangoPairs=tangoMatch?(Number(tangoMatch.masterPairs||0)>0?Number(tangoMatch.masterPairs):Number(tangoMatch.totalPairs||0)):0;const balQty=Number(o.total||0);const qtyMismatch=Boolean(tangoMatch&&tangoPairs>0&&balQty>0&&tangoPairs!==balQty);const rowBg=tangoMatch?(qtyMismatch?'#fffbeb':'#ecfdf5'):undefined;return <tr key={i} style={rowBg?{backgroundColor:rowBg}:undefined}><td><b>{po(o)}</b></td><td>{o.onPo||'—'}</td><td><CountryLabel value={o.country}/></td><td>{o.sku||'—'}</td><td>{o.mos||'—'}</td><td>{o.exgo||'—'}</td><td className="balance-qty">{o.total??'—'}</td><td><div style={{display:'flex',flexWrap:'wrap',alignItems:'center',gap:'6px'}}><span>{reasonLabel(o.reviewReason)}</span>{tangoMatch&&<span title={tangoMatch.sourceFile||''} style={{display:'inline-flex',alignItems:'center',padding:'2px 8px',borderRadius:'999px',background:qtyMismatch?'#fef3c7':'#dcfce7',color:qtyMismatch?'#92400e':'#166534',border:`1px solid ${qtyMismatch?'#fcd34d':'#86efac'}`,fontSize:'11px',fontWeight:600,whiteSpace:'nowrap'}}>{qtyMismatch?tr(`In ${secondaryLabel} PL · QTY ${tangoPairs.toLocaleString()} ≠ ${balQty.toLocaleString()}`,`Đã có PL ${secondaryLabel} · Lệch SL ${tangoPairs.toLocaleString()} ≠ ${balQty.toLocaleString()}`):tr(`In ${secondaryLabel} Packing List`,`Đã có PL ${secondaryLabel}`)}</span>}</div></td></tr>;})}</tbody><tfoot><tr className="balance-total-row"><td colSpan={6}>{tr('TOTAL','TỔNG')} · {group.label||tr('No EXGO','Không có EXGO')} ({group.rows.length} PO)</td><td className="balance-qty">{formatQty(group.total)}</td><td/></tr></tfoot></table>{group.rows.length>(groupLimits[group.key]||100)&&<button className="balance-more" onClick={()=>setGroupLimits(current=>({...current,[group.key]:(current[group.key]||100)+100}))}>{tr('Show more','Xem thêm')}</button>}</div></section>;})}</details>
    {result.ambiguous.length>0&&<details className="group-box"><summary>{tr('Multiple possible matches — verify','Có nhiều dòng có thể trùng — cần kiểm tra')} · {result.ambiguous.length}</summary>{result.ambiguous.slice(0,100).map((o:any,i:number)=><div key={i}>{po(o)} · {o.onPo} · {o.mos} · {o.country}</div>)}</details>}</>}
   </div></section>
  </div>
  {mapping&&<ImportMapping review file={mapping.file} company={company} profile={mapping.profile} language={language} admin={!!admin&&!!onSaveTemplate} templates={ws.importTemplates||[]} initialError={mapping.error} initialMapping={mapping.mapping} onClose={()=>setMapping(null)} onConfirm={async(orders:any[],template?:any)=>{if(template&&onSaveTemplate)await onSaveTemplate(template);await finish(mapping.file,orders);}}/>}
 </>;
}
