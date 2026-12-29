'use client';
import {CountryLabel} from './country-tone';
import MaterialImage from './material-image';
import {uiText} from '@/lib/ui-text';
import {useState,useMemo,useEffect,useRef} from 'react';
import {Download,Maximize2} from 'lucide-react';
import {Tabs,TabsList,TabsTrigger,TabsContent} from '@/components/ui/tabs';
import {Table,TableHeader,TableBody,TableRow,TableCell,TableHead} from '@/components/ui/table';
import {sectionTable,poSections,detailResult} from '@/lib/po-details';
import {pdfPoImages,poPrintGroups} from '@/lib/po-image-pdf';
import {pdfPoDetails} from '@/lib/excel';

const snapshotCache=new Map<string,any>();

export default function PoInformation({detail,company,language,onImage,onMonth,onExportProduction,showSummary=true}:any){
 const [section,setSection]=useState('label'),[expanded,setExpanded]=useState(false),[exporting,setExporting]=useState(false),[pdfError,setPdfError]=useState(''),[productionExporting,setProductionExporting]=useState(false),[printIds,setPrintIds]=useState<string[]>(()=>detail.orders.map((o:any)=>o.id)),[paper,setPaper]=useState<'a3'|'a4'>('a3');
 const [snapshotEntry,setSnapshotEntry]=useState<{key:string;data:any}|null>(null);
 const [snapshotLoading,setSnapshotLoading]=useState(false);

 const detailRef=useRef(detail);
 detailRef.current=detail;

 const orderKey=detail.orders.map((o:any)=>o.id).join('|');
 const monthId=detail.m?.id||'';
 const snapshotKey=detail.version?.snapshotKey&&!detail.version?.result?String(detail.version.snapshotKey):'';

 useEffect(()=>{
  setPrintIds(detailRef.current.orders.map((o:any)=>o.id));
  setPdfError('');
 },[monthId,orderKey]);

 useEffect(()=>{
  if(!snapshotKey){
   setSnapshotEntry(null);
   setSnapshotLoading(false);
   return;
  }
  const cacheId=company+'|'+snapshotKey;
  if(snapshotCache.has(cacheId)){
   setSnapshotEntry({key:cacheId,data:snapshotCache.get(cacheId)});
   setSnapshotLoading(false);
   return;
  }
  let cancelled=false;
  setSnapshotLoading(true);
  fetch('/api/workspace?company='+encodeURIComponent(company)+'&snapshotKey='+encodeURIComponent(snapshotKey),{cache:'no-store'})
   .then(r=>r.ok?r.json():null)
   .then(snap=>{
    if(cancelled)return;
    if(snap){
     snapshotCache.set(cacheId,snap);
     setSnapshotEntry({key:cacheId,data:snap});
    }else{
     setSnapshotEntry(null);
    }
   })
   .catch(()=>{if(!cancelled)setSnapshotEntry(null);})
   .finally(()=>{if(!cancelled)setSnapshotLoading(false);});
  return()=>{cancelled=true;};
 },[snapshotKey,company]);

 const effectiveResult=useMemo(()=>{
  const snap=snapshotEntry?.key===company+'|'+snapshotKey?snapshotEntry.data:null;
  if(!snap?.result)return detail.result;
  const orderSet=new Set(detail.orders.map((o:any)=>o.id));
  const versionOrders=(detail.version?.orders||[]).filter((o:any)=>orderSet.has(o.id));
  const targetOrders=versionOrders.length?versionOrders:detail.orders;
  return detailResult(snap.result,targetOrders,detail.m,detail.ws||{items:snap.items||[]});
 },[snapshotEntry,company,snapshotKey,detail.result,detail.orders,detail.version,detail.m,detail.ws]);

 const effectiveDetail=useMemo(()=>effectiveResult===detail.result?detail:{...detail,result:effectiveResult},[detail,effectiveResult]);
 const table=useMemo(()=>sectionTable(effectiveResult,section,company),[effectiveResult,section,company]);
 const imageGroups=useMemo(()=>{
  const ids=effectiveDetail.orders.map((o:any)=>o.id);
  return poPrintGroups(effectiveDetail,ids,[section]).filter((g:any)=>g.images.length||g.missing.length);
 },[effectiveDetail,section]);

 const vi=language==='VI';
 const tone=detail.isLatest===false?'previous':'latest';
 async function exportProduction(){setProductionExporting(true);setPdfError('');try{await onExportProduction(detail.orders,detail.m);}catch(e:any){setPdfError(e.message);}finally{setProductionExporting(false);}}
 async function printImages(){setExporting(true);setPdfError('');try{await pdfPoImages(effectiveDetail,printIds,paper);}catch(e:any){setPdfError(e.message);}finally{setExporting(false);}}
 async function exportPdf(){setExporting(true);setPdfError('');try{await pdfPoDetails(effectiveDetail,company,section);}catch(e:any){setPdfError(e.message);}finally{setExporting(false);}}

 return (
  <div className={'po-information '+(expanded?'po-expanded':'')}>
   {(detail.monthNotices||[]).length>0&&(
    <div className="po-month-alert" role="status">
     {detail.monthNotices.map((n:any)=>(
      <div key={n.sourceMonthId+'|'+n.poId}>
       {vi?'EXGO MỚI':'NEW EXGO'}: <strong>{n.newMonth}</strong> · {detail.orders.find((o:any)=>o.id===n.poId)?.factoryPo||detail.orders.find((o:any)=>o.id===n.poId)?.onPo||n.poId}
      </div>
     ))}
    </div>
   )}

   <div className="po-image-print">
    <div className="po-action-toolbar">
     <label>
      {vi?'Khổ giấy':'Paper size'}{' '}
      <select value={paper} disabled={exporting} onChange={e=>setPaper(e.target.value as 'a3'|'a4')}>
       <option value="a4">A4</option>
       <option value="a3">A3</option>
      </select>
     </label>
     <button className="primary" disabled={exporting||!printIds.length||snapshotLoading} onClick={()=>void printImages()}>
      <Download size={15}/>
      {exporting?(vi?'Đang tạo PDF…':'Creating PDF…'):(vi?'Xuất PDF hình tem':'Export image PDF')}
     </button>
     {onExportProduction&&(
      <button className="export-usage" type="button" disabled={productionExporting||!detail.orders.length} onClick={()=>void exportProduction()}>
       <Download size={15}/>
       {productionExporting?(vi?'Đang xuất…':'Exporting…'):(vi?'Xuất Excel dùng sản xuất':'Export Production Use Excel')}
      </button>
     )}
     <button className="export-detail-pdf" disabled={exporting||snapshotLoading} onClick={exportPdf}>
      <Download size={15}/>
      {exporting?(vi?'Đang tạo PDF…':'Exporting…'):(vi?'Tải chi tiết PO (PDF)':'Export PO details PDF')}
     </button>
     <button onClick={()=>setExpanded(!expanded)}>
      <Maximize2 size={15}/>
      {expanded?(vi?'Thu gọn':'Collapse'):(vi?'Mở rộng bảng':'Expand table')}
     </button>
     {onMonth&&<button onClick={onMonth}>{vi?'Mở tháng này':'Open this month'}</button>}
    </div>
    <span className="badge">{printIds.length} PO · {vi?'Tối đa 3 PO mỗi trang':'Up to 3 POs per page'}</span>
    <div className="po-print-choices">
     {detail.orders.map((o:any)=>(
      <label key={o.id}>
       <input
        type="checkbox"
        disabled={exporting}
        checked={printIds.includes(o.id)}
        onChange={e=>setPrintIds(ids=>e.target.checked?([...ids,o.id]):ids.filter(id=>id!==o.id))}
       />
       <span>{o.factoryPo||o.onPo} · {o.country} · {o.sku}</span>
      </label>
     ))}
    </div>
   </div>

   {showSummary&&<PoSummary orders={detail.orders} month={detail.m} company={company} version={detail.version} language={language}/>}

   <Tabs value={section} onValueChange={setSection}>
    <div className="row spread wrap">
     <TabsList className="po-detail-tabs">
      {poSections.map(([key,label])=>(
       <TabsTrigger key={key} value={key}>{uiText(label,language)}</TabsTrigger>
      ))}
     </TabsList>
    </div>

    {snapshotLoading&&<p style={{fontSize:'12px',color:'#0369a1',margin:'6px 0'}}>{vi?'Đang tải dữ liệu phiên bản đã lưu…':'Loading saved version snapshot…'}</p>}
    {pdfError&&<p className="error">{pdfError}</p>}

    {poSections.map(([key])=>(
     <TabsContent key={key} value={key}>
      <section className={'po-detail-section version-tone-'+tone}>
       <div className="po-version-heading">
        <div>
         <h3>
          {detail.version?(vi?'Phiên bản ':'Version ')+(detail.versionNumber||1):uiText(table.title,language)}{' '}
          <span className="badge">{detail.version?(tone==='latest'?(vi?'Mới nhất':'Latest data'):(vi?'Bản trước':'Previous data')):(vi?'Dữ liệu chưa xuất':'Unpublished data')}</span>
         </h3>
         <small>{detail.version?.name||detail.m.name}{detail.version?.created?' · '+new Date(detail.version.created).toLocaleString():''}</small>
        </div>
       </div>

       {detail.version?.historicalWarning&&<p className="error">{detail.version.historicalWarning}</p>}

       {/* 1. BẢNG PO INFORMATION ĐƯA LÊN TRÊN */}
       <div className={'po-detail-table purchase-table purchase-table-'+section}>
        <Table>
         <TableHeader>
          <TableRow>
           {table.head.map((h:string,i:number)=><TableHead key={i}>{uiText(h,language)}</TableHead>)}
          </TableRow>
         </TableHeader>
         <TableBody>
          {table.rows.map((row:any[],i:number)=>(
           <TableRow key={i}>
            {row.map((cell:any,j:number)=>(
             <TableCell key={j}>{table.head[j]==='COUNTRY'?<CountryLabel value={cell}/>:cell??'—'}</TableCell>
            ))}
           </TableRow>
          ))}
          {table.rows.length>0&&(
           <TableRow className="po-total">
            {table.total.map((cell:any,i:number)=><TableCell key={i}>{cell}</TableCell>)}
           </TableRow>
          )}
         </TableBody>
        </Table>

        {table.sizeTable&&(
         <Table>
          <TableHeader>
           <TableRow>
            {table.sizeTable.head.map((h:string,i:number)=><TableHead key={i}>{uiText(h,language)}</TableHead>)}
           </TableRow>
          </TableHeader>
          <TableBody>
           {table.sizeTable.rows.map((row:any[],i:number)=>(
            <TableRow key={i}>
             {row.map((cell:any,j:number)=><TableCell key={j}>{cell??'—'}</TableCell>)}
            </TableRow>
           ))}
          </TableBody>
         </Table>
        )}

        {!table.rows.length&&<p className="empty">{vi?'Không có vật tư ở sheet này.':'No materials in this sheet.'}</p>}
       </div>

       {/* 2. HÌNH CỦA TỪNG PO ĐƯA XUỐNG DƯỚI & CHIA 2 PO / HÀNG */}
       {imageGroups.length>0&&(
        <div
         className="po-image-groups"
         style={{
          display:'grid',
          gridTemplateColumns:'repeat(auto-fit, minmax(460px, 1fr))',
          gap:'12px',
          alignItems:'stretch',
          width:'100%',
          marginTop:'14px',
         }}
        >
         {imageGroups.map((group:any)=>{
          const po=effectiveDetail.orders.find((o:any)=>o.id===group.po.id)||group.po;
          const sku=String(group.po.sku||po.sku||'').trim();
          const color=String(group.po.color||po.color||'').trim();
          return (
           <section
            className="po-image-group"
            key={group.po.id}
            style={{
             display:'flex',
             flexDirection:'column',
             minWidth:0,
             margin:0,
             height:'100%',
             boxSizing:'border-box',
            }}
           >
            <h4>{[`PO - ${group.po.factoryPo||group.po.onPo}`,group.po.country,sku,color].filter(Boolean).join(' - ')}</h4>
            <div
             className="po-reference-grid"
             style={{
              display:'grid',
              gridTemplateColumns:'repeat(auto-fill, minmax(135px, 1fr))',
              gap:'8px',
              alignItems:'stretch',
             }}
            >
             {group.images.map((im:any,imageIndex:number)=>(
              <div className="po-reference" key={im.id+'|'+imageIndex} style={{minWidth:0}}>
               <div className="po-reference-image">
                <button onClick={()=>onImage(im)}>
                 <MaterialImage
                  instant
                  language={language}
                  loading={imageIndex<4?'eager':'lazy'}
                  src={'/api/files?id='+encodeURIComponent(im.id)}
                  alt={im.code}
                 />
                 <span className="reference-view">{vi?'Xem':'View'}</span>
                </button>
                {im.groupNote&&<p className="image-note-text">{im.groupNote}</p>}
                {im.note&&<p className="image-note-text">{im.note}</p>}
               </div>
               <small className="reference-code">{im.code}</small>
              </div>
             ))}
             {group.missing.map((code:string,i:number)=>(
              <p className="error" key={code+i}>{vi?'Thiếu hình':'Missing item image'}: {code}</p>
             ))}
            </div>
           </section>
          );
         })}
        </div>
       )}
      </section>
     </TabsContent>
    ))}
   </Tabs>
  </div>
 );
}

export function PoSummary({orders,month,company,version,language='EN'}:any){
 return (
  <div className="po-summary-list">
   {orders.map((o:any)=>(
    <div className="po-summary" key={o.id}>
     {[[company+' PO',o.factoryPo],['ON PO',o.onPo],['Month',month.name],['Country',o.country],['SKU',o.sku],['Model',o.model],['Color',o.color],['Order type',o.type],['Gender',o.gender],['EXGO month',o.exgo],['MOS',o.mos],['Total quantity',o.total],['Brand',o.brand],['Season',o.season],['Create date',o.createDate],['Price',o.price],['PO category',o.category],['Warehouse',o.warehouse],['Original PO',o.originalPo],['Published file',version?.name||'—']].map(([label,value])=>(
      <div key={label}>
       <small>{uiText(String(label),language)}</small>
       <b>{label==='Country'?<CountryLabel value={value}/>:value??'—'}</b>
      </div>
     ))}
    </div>
   ))}
  </div>
 );
}