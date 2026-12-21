'use client';
import {CountryLabel} from './country-tone';
import {useState,useMemo,useEffect,useRef} from 'react';
import {Trash2} from 'lucide-react';
import {Checkbox} from '@/components/ui/checkbox';
import PoInformation from './po-information';
import {detailResult} from '@/lib/po-details';
import {calculate,norm} from '@/lib/model';
import {existingSelection} from '@/lib/render-state';
import {noticeKey} from '@/lib/po-month-notices';
const emptyOrders:any[]=[];
export default function ProcessedPoPanel({month,ws,company,language,onImage,highlight,onExportProduction}:any){
 const [selection,setSelected]=useState<string[]>([]),[query,setQuery]=useState(''),[shownIds,setShown]=useState<string[]>([]);
 const listRef=useRef<HTMLDivElement>(null);
 useEffect(()=>{
  if(highlight?.monthId!==month.id)return;
  setQuery('');
  const frame=requestAnimationFrame(()=>{
   const row=listRef.current?.querySelector<HTMLElement>('[data-po-highlight=true]');
   if(row&&listRef.current)listRef.current.scrollTop=Math.max(0,row.offsetTop-(listRef.current.clientHeight-row.clientHeight)/2);
  });
  return()=>cancelAnimationFrame(frame);
 },[highlight?.nonce,month.id]);

 const vi=language==='VI';
 const orders=month.latest||emptyOrders;
 const noticeMap=useMemo(()=>new Map((ws.poMonthNotices||[]).filter((n:any)=>n.sourceMonthId===month.id).map((n:any)=>[noticeKey(n.sourceMonthId,n.poId),n.newMonth])),[ws.poMonthNotices,month.id]);
 const orderIds=useMemo(()=>new Set<string>(orders.map((o:any)=>o.id)),[orders]);
 const selected=useMemo(()=>existingSelection(selection,orderIds),[selection,orderIds]);
 const shown=useMemo(()=>existingSelection(shownIds,orderIds),[shownIds,orderIds]);
 const selectedIds=useMemo(()=>new Set(selected),[selected]);
 useEffect(()=>{setSelected(current=>existingSelection(current,orderIds));setShown(current=>existingSelection(current,orderIds));},[orderIds]);

 const searchable=useMemo(()=>orders.map((o:any)=>({o,text:norm([o.factoryPo,o.onPo,o.sku,o.color,o.country,o.mos,String(o.total??0)].join(' '))})),[orders]);
 const visible=useMemo(()=>{const q=norm(query);return searchable.filter((row:any)=>row.text.includes(q)).map((row:any)=>row.o);},[searchable,query]);
 const visibleIds=useMemo(()=>new Set<string>(visible.map((o:any)=>o.id)),[visible]);
 const totalQty=useMemo(()=>visible.reduce((sum:number,o:any)=>sum+(o.total||0),0),[visible]);

 const details=useMemo(()=>{
  if(!shown.length)return [];
  const latestVersions=(month.versions||[]).filter((v:any)=>v.id===month.latestVersion);
  const shownSet=new Set(shown);
  return latestVersions.flatMap((version:any)=>{
   const matching=(version.orders||[]).filter((o:any)=>shownSet.has(o.id));
   if(!matching.length)return [];
   const baseResult=version.result||calculate(ws,month,matching,true);
   return [{
    type:'po',
    orders:matching,
    m:month,
    ws,
    result:detailResult(baseResult,matching,month,ws),
    version,
    versionNumber:(month.versions||[]).indexOf(version)+1,
    isLatest:true
   }];
  });
 },[month,ws,shown]);

 const rowGridStyle={gridTemplateColumns:'28px 1.1fr 1.1fr 1fr 1.4fr 1fr 0.7fr 0.7fr'};

 return <div className="processed-po-panel"><div className="panel-body"><div className="row spread wrap"><h3>{vi?'Chọn PO đã xử lý':'Select processed POs'}</h3><div className="row wrap"><button className="danger" disabled={!shown.length} onClick={()=>setShown([])}><Trash2 size={16}/>{vi?'Xóa chi tiết':'Clear detail'}</button><button disabled={!visible.length} onClick={()=>setSelected(current=>[...new Set([...current,...visibleIds])])}>{vi?'Chọn tất cả đang hiện':'Select all shown'}</button><button disabled={!selected.length} onClick={()=>setSelected(current=>current.filter(id=>!visibleIds.has(id)))}>{vi?'Bỏ chọn tất cả đang hiện':'Unselect all shown'}</button><button className="primary" disabled={!selected.length} onClick={()=>setShown([...selected])}>{vi?'Xem thông tin PO':'PO Information'} ({selected.length})</button></div></div>{noticeMap.size>0&&<div className="processed-notice-legend"><span aria-hidden="true"/> {vi?'PO có thay đổi EXGO':'PO with an EXGO change'}</div>}<input className="processed-po-filter" aria-label="Filter processed POs" placeholder={vi?'Tìm theo PO, SKU, màu, quốc gia, MOS hoặc QTY':'Filter by '+company+' PO, ON PO, SKU, color, country, MOS or QTY'} value={query} onChange={e=>setQuery(e.target.value)}/><div className="processed-po-list processed-po-six-columns" ref={listRef}><div className="processed-po-row processed-po-heading" style={rowGridStyle}><span aria-hidden="true"/><b>{company} PO</b><b>ON PO</b><b>SKU</b><b>COLOR</b><b>{vi?'QUỐC GIA':'COUNTRY'}</b><b>{vi?'VẬN CHUYỂN':'MOS'}</b><b className="processed-qty">QTY</b></div>{visible.map((o:any)=><div data-po-highlight={highlight?.monthId===month.id&&highlight.ids.includes(o.id)} className={"processed-po-row "+(noticeMap.has(noticeKey(month.id,o.id))?"processed-exgo-changed ":"")+(highlight?.monthId===month.id&&highlight.ids.includes(o.id)?"po-search-highlight":"")} style={rowGridStyle} key={o.id+(highlight?.nonce||0)} onClick={e=>{if((e.target as HTMLElement).closest('[role=checkbox]'))return;setSelected(current=>current.includes(o.id)?current.filter(id=>id!==o.id):[...current,o.id]);}}><Checkbox aria-label={'Select '+(o.factoryPo||o.onPo)} checked={selectedIds.has(o.id)} onCheckedChange={v=>setSelected(current=>v?[...new Set([...current,o.id])]:current.filter(id=>id!==o.id))}/><b>{o.factoryPo||'—'}{noticeMap.has(noticeKey(month.id,o.id))&&<small className="processed-exgo-label">{vi?'EXGO mới: ':'New EXGO: '}{String(noticeMap.get(noticeKey(month.id,o.id)))}</small>}</b><span>{o.onPo}</span><span>{o.sku||'—'}</span><span style={{whiteSpace:'nowrap',overflow:'hidden',textOverflow:'ellipsis'}} title={o.color||''}>{o.color||'—'}</span><CountryLabel value={o.country}/><span>{o.mos||'—'}</span><span className="processed-qty">{(o.total??0).toLocaleString()}</span></div>)}{!visible.length&&<p className="empty">{vi?'Không có PO phù hợp.':'No matching POs.'}</p>}{visible.length>0&&<div className="processed-po-total"><b>{vi?'TỔNG SỐ LƯỢNG':'TOTAL QTY'}</b><strong className="processed-qty">{totalQty.toLocaleString()}</strong></div>}</div></div>{details.map((detail:any)=><div className="processed-version" key={detail.version.id}><PoInformation onExportProduction={onExportProduction} detail={detail} company={company} language={language} showSummary={false} onImage={(im:any)=>onImage(im,detail)}/></div>)}</div>;
}