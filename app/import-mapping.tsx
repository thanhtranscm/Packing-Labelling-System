'use client';
import {CountryLabel} from './country-tone';
import {useEffect,useRef,useState} from 'react';
import {Dialog,DialogContent,DialogTitle,DialogDescription} from '@/components/ui/dialog';
import {Checkbox} from '@/components/ui/checkbox';
import {importFields,importLayout,importOrders,inspectOrderFile,type FormatDiff,type OrderImportMapping,type OrderImportTemplate} from '@/lib/order-import';

const letter=(n:number)=>{let result='';for(;n;n=Math.floor((n-1)/26))result=String.fromCharCode(65+(n-1)%26)+result;return result;};

export default function ImportMapping({file,company,profile,language,admin,initialError,initialMapping,templates=[],onClose,onConfirm,review=false}:any){
 const vi=language==='VI',tr=(en:string,vn:string)=>vi?vn:en;
 const [sheets,setSheets]=useState<any[]>([]),[sheet,setSheet]=useState(''),[header,setHeader]=useState(1),[mapping,setMapping]=useState<OrderImportMapping|null>(null),[layout,setLayout]=useState<any>(null),[orders,setOrders]=useState<any[]|null>(null),[error,setError]=useState(''),[loading,setLoading]=useState(true),[checking,setChecking]=useState(false),[saving,setSaving]=useState(false),[remember,setRemember]=useState(!!admin),[formatDiff,setFormatDiff]=useState<FormatDiff|null>(null);
 const generation=useRef(0),mounted=useRef(true),operation=useRef(false);

 useEffect(()=>{mounted.current=true;let cancelled=false;inspectOrderFile(file,company).then(rows=>{if(cancelled)return;setSheets(rows);const first=rows.find(s=>s.name===initialMapping?.sheet)||[...rows].sort((a,b)=>b.score-a.score)[0];if(first){setSheet(first.name);setHeader(initialMapping?.sheet===first.name?initialMapping.header:first.header);}else{setError(tr('No worksheets found.','File không có sheet.'));setLoading(false);}}).catch(e=>{if(!cancelled){setError(e.message);setLoading(false);}});return()=>{cancelled=true;mounted.current=false;};},[file,company]);

 useEffect(()=>{if(!sheet)return;let cancelled=false;generation.current++;setLoading(true);setOrders(null);setMapping(null);setFormatDiff(null);setError('');importLayout(file,company,sheet,header,profile,templates).then(next=>{if(!cancelled){setLayout(next);setFormatDiff(next.formatDiff||null);setMapping(initialMapping?.sheet===sheet&&initialMapping.header===header?{...next.mapping,dataStart:initialMapping.dataStart,fields:{...initialMapping.fields},sizes:next.mapping.sizes.map((s:any)=>({...s,column:initialMapping.sizes.find((z:any)=>z.uk===s.uk)?.column||s.column}))}:next.mapping);}}).catch(e=>{if(!cancelled)setError(e.message);}).finally(()=>{if(!cancelled)setLoading(false);});return()=>{cancelled=true;};},[file,company,sheet,header,profile,JSON.stringify(templates)]);

 function change(next:OrderImportMapping){generation.current++;setOrders(null);setError('');setMapping(next);}

 async function preview(){
  if(!mapping||operation.current)return;
  operation.current=true;
  const current=generation.current;
  setChecking(true);
  setOrders(null);
  setError('');
  try{
   const result=await importOrders(file,company,[profile],mapping,review);
   if(mounted.current && current===generation.current)setOrders(result);
  }catch(e:any){
   if(mounted.current && current===generation.current)setError(e.message);
  }finally{
   operation.current=false;
   if(mounted.current)setChecking(false);
  }
 }

 async function confirm(){
  if(!orders||!mapping||operation.current)return;
  operation.current=true;
  setSaving(true);
  setError('');
  try{
   const template:OrderImportTemplate|undefined=remember&&admin?{id:crypto.randomUUID(),company,name:file.name,signature:layout.signature,mapping:structuredClone(mapping),created:new Date().toISOString()}:undefined;
   await onConfirm(orders,template);
  }catch(e:any){
   if(mounted.current)setError(e.message);
  }finally{
   operation.current=false;
   if(mounted.current)setSaving(false);
  }
 }

 const required=new Set(['factoryPo','onPo','sku','country','mos','total']);
 const select=(value:number,onChange:(n:number)=>void,label:string)=><select aria-label={label} disabled={loading||checking||saving} value={value||0} onChange={e=>onChange(+e.target.value)}><option value={0}>{tr('Select column','Chọn cột')}</option>{layout?.columns.map((c:any)=><option value={c.column} key={c.column}>{letter(c.column)} · {c.label||tr('(no header)','(không có tiêu đề)')}{c.examples.filter(Boolean).length?' · '+c.examples.filter(Boolean).at(-1).slice(0,45):''}</option>)}</select>;
 const field=(key:string,label:string)=><label key={key}>{label}{required.has(key)?' *':''}{select(mapping?.fields[key]||0,n=>mapping&&change({...mapping,fields:{...mapping.fields,[key]:n}}),label)}</label>;

 return <Dialog open onOpenChange={open=>{if(!open&&!saving&&!checking)onClose();}}><DialogContent className="import-mapping-dialog" onEscapeKeyDown={e=>{if(saving||checking)e.preventDefault();}} onInteractOutside={e=>{if(saving||checking)e.preventDefault();}}><DialogTitle>{review?tr('Review balance columns','Kiểm tra cột Balance'):tr('Review PO import columns','Kiểm tra cột nhập PO')} · {company}</DialogTitle><DialogDescription>{file.name} · {review?tr('Choose columns and validate; comparison never changes website data.','Chọn cột và kiểm tra; đối chiếu không thay đổi dữ liệu website.'):tr('Choose columns, check the preview, then confirm. Existing PO data stays unchanged until confirmation.','Chọn cột, kiểm tra dữ liệu xem trước rồi xác nhận. Dữ liệu PO hiện tại giữ nguyên đến khi xác nhận.')}</DialogDescription>
 {initialError&&<div className="import-source-warning">{initialError}</div>}
 {formatDiff&&<div className="import-source-warning" role="status">
   <b>{tr('Format change detected vs. saved layout','Phát hiện thay đổi format so với layout đã lưu')} ({formatDiff.templateName}):</b>
   <ul style={{margin:'6px 0 0',paddingLeft:'18px',fontSize:'12.5px'}}>
     {formatDiff.added.length>0&&<li>{tr('Added columns: ','Cột mới thêm: ')}{formatDiff.added.map(c=>`${letter(c.column)} (${c.label})`).join(', ')}</li>}
     {formatDiff.removed.length>0&&<li>{tr('Removed columns: ','Cột đã bỏ: ')}{formatDiff.removed.map(c=>`${letter(c.column)} (${c.label})`).join(', ')}</li>}
     {formatDiff.moved.length>0&&<li>{tr('Moved columns: ','Cột dịch vị trí: ')}{formatDiff.moved.map(c=>`${c.label}: ${letter(c.from)} → ${letter(c.to)}`).join(', ')}</li>}
   </ul>
 </div>}
 <div className="import-layout-controls"><label>{tr('Sheet','Sheet')}<select disabled={checking||saving} value={sheet} onChange={e=>{const chosen=sheets.find(s=>s.name===e.target.value);setSheet(e.target.value);setHeader(chosen?.header||1);}}>{sheets.map(s=><option key={s.name}>{s.name}</option>)}</select></label><label>{tr('Header row','Dòng tiêu đề')}<input type="number" min={1} max={sheets.find(s=>s.name===sheet)?.rowCount||1} disabled={checking||saving} value={header} onChange={e=>setHeader(+e.target.value)}/></label><label>{tr('First PO row','Dòng PO đầu tiên')}<input type="number" min={header+1} disabled={!mapping||checking||saving} value={mapping?.dataStart||header+1} onChange={e=>mapping&&change({...mapping,dataStart:+e.target.value})}/></label></div>
 {loading?<div role="status" className="import-status">{tr('Reading file…','Đang đọc file…')}</div>:mapping&&<>
 <div className="import-field-grid">{importFields.filter(([key])=>required.has(key)).map(([key,label])=>field(key,label))}</div>
 <details className="import-optional"><summary>{tr('Other PO information','Thông tin PO khác')}</summary><div className="import-field-grid">{importFields.filter(([key])=>!required.has(key)).map(([key,label])=>field(key,label))}</div></details>
 <b>{tr('Size quantity columns — saved month size table','Cột số lượng theo size — size table đã lưu của tháng')}</b><div className="import-size-grid">{mapping.sizes.map((s,i)=><label key={s.uk}>UK {s.uk} · {s.us}{s.w?' / '+s.w:''}{select(s.column,n=>change({...mapping,sizes:mapping.sizes.map((v,j)=>j===i?{...v,column:n}:v)}),'UK '+s.uk)}</label>)}</div>
 </>}
 {error&&<div role="alert" className="import-validation-error">{error}</div>}
 <div className="row wrap"><button className="primary" disabled={!mapping||loading||checking||saving} onClick={preview}>{checking?tr('Checking…','Đang kiểm tra…'):tr('Validate & preview','Kiểm tra và xem trước')}</button>{orders&&<b>{orders.length} PO · {orders.reduce((sum,o)=>sum+o.total,0).toLocaleString()} {tr('pairs','đôi')}</b>}</div>
 {orders&&<>{orders.some(o=>o.onPo.toUpperCase()==='TBA'||['N/A','TBA'].includes(o.country.toUpperCase()))&&<div className="import-source-warning">{orders.filter(o=>o.onPo.toUpperCase()==='TBA'||['N/A','TBA'].includes(o.country.toUpperCase())).length} {tr('POs have TBA / N/A in the source. These values will remain unchanged.','PO có TBA / N/A trong file gốc. Các giá trị này được giữ nguyên.')}</div>}<div className="import-preview-table"><table><thead><tr>{['Factory PO','ON PO','SKU','Country','MOS','EXGO','Warehouse','Model','Color','Total',...profile.sizes.map((s:any)=>'UK '+s.uk)].map(h=><th key={h}>{h}</th>)}</tr></thead><tbody>{orders.slice(0,8).map(o=><tr key={o.id}><td>{o.factoryPo||'—'}</td><td>{o.onPo}</td><td>{o.sku}</td><td><CountryLabel value={o.country}/></td><td>{o.mos}</td><td>{o.exgo||'—'}</td><td>{o.warehouse||'—'}</td><td>{o.model||'—'}</td><td>{o.color||'—'}</td><td>{o.total}</td>{o.qty.map((q:number,i:number)=><td key={i}>{q}</td>)}</tr>)}</tbody></table></div><small>{review?tr('Showing the first 8 POs; every PO has been validated for comparison.','Hiện 8 PO đầu; tất cả PO đã được kiểm tra để đối chiếu.'):tr('Showing the first 8 POs; every PO has been validated. These are the values used by the website after import.','Hiện 8 PO đầu; tất cả PO đã được kiểm tra. Đây là dữ liệu website sử dụng sau khi nhập.')}</small>{admin&&<label className="row"><Checkbox checked={remember} disabled={saving} onCheckedChange={v=>setRemember(v===true)}/>{tr('Remember this layout for '+company,'Lưu cách nhận diện này cho '+company)}</label>}</>}
 <div className="row right"><button disabled={saving||checking} onClick={onClose}>{tr('Cancel','Hủy')}</button><button className="primary" disabled={!orders||saving||checking||loading} onClick={confirm}>{saving?(review?tr('Comparing…','Đang đối chiếu…'):tr('Importing…','Đang nhập…')):review?tr('Compare','Đối chiếu'):tr('Confirm import','Xác nhận nhập')}</button></div>
 </DialogContent></Dialog>;
}