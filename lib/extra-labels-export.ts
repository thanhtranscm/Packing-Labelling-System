import ExcelJS from 'exceljs';
import {calculate,unresolvedMaterialVersions} from './model';
import {itemMaterialTone} from './material-state';
import {productionExportOrders} from './production-export';
import {compareExgoMonths,exgoLabel,monthExgoCalendar} from './month-order';
import {download} from './download';

const thin={style:'thin',color:{argb:'FF000000'}} as const;
const border={top:thin,bottom:thin,left:thin,right:thin};

const HEADERS=[
  'Fty PO#',
  'Customer P.O. #',
  'PTS#',
  'Booking No.',
  'Model Name',
  'Article',
  'Gender',
  'Old Destination/ Warehouse',
  'New Destination/Warehouse',
  'Order Quanity',
  'RR Request Date',
  'ExFD date',
  'RR Request Date vs CxFD',
  'New ExFD date',
  'Repacking cost',
  'Packaging Items',
  'Unit',
  'CBD Price (USD)',
  'Total Cost (USD)',
  'Date of Approve',
  'Remark',
  'Email',
  'Comments',
  "Fty's comment",
  'Payment Status',
  'DN#/ Invoice No.',
  'Reason Code'
];

const WIDTHS=[
  14,17,13,14,22,13,10,22,18,13,15,14,17,18,13,42,11,15,14,17,36,11,15,18,18,20,16
];

function safeName(value:string){
  return value.replace(/[<>:"/\\|?*\u0000-\u001f]/g,'-').replace(/\s+/g,'_').replace(/[. ]+$/g,'');
}

function extraLabelsFilename(entries:{order:any;calendar:any}[],company:string){
  const seen=new Set<string>();
  const periods:{label:string;calendar:any}[]=[];
  for(const {order,calendar} of entries){
    const label=exgoLabel(String(order.exgo||'').trim(),calendar);
    if(label&&!seen.has(label)){
      seen.add(label);
      periods.push({label,calendar});
    }
  }
  periods.sort((a,b)=>compareExgoMonths(a.label,b.label,a.calendar));
  return `Extra Labels Cost_${safeName(company||'WSV')}_${periods.length?periods.map(p=>safeName(p.label)).join('__'):'No_EXGO'}.xlsx`;
}

export async function exportExtraLabels(
  ws:any,
  selections:{month:any;order:any}[],
  company='WSV',
  options?:{emptyBoxCode?:string}
):Promise<string>{
  if(!selections.length){
    throw Error('Select at least one PO.');
  }

  const outputRows:any[]=[];
  const exportedEntries:{order:any;calendar:any}[]=[];
  const customEmptyCode=String(options?.emptyBoxCode||'').trim();

  // Duyệt qua từng PO đã chọn (có thể thuộc nhiều tháng khác nhau) theo đúng thứ tự
  for(const {month,order} of selections){
    const latestOrder=(month.latest||[]).find((o:any)=>o.id===order.id)||order;
    const calendar=monthExgoCalendar(month,ws);
    const [normalizedOrder]=productionExportOrders([latestOrder],calendar);
    if(!normalizedOrder)continue;

    const unresolved=unresolvedMaterialVersions(ws,month,[normalizedOrder]);
    if(unresolved.length){
      const detail=unresolved.map((u:any)=>`${u.country} No.${u.no}`).join(', ');
      throw Error(`Unresolved material version in ${month.name}: ${detail}.`);
    }

    exportedEntries.push({order:normalizedOrder,calendar});

    // buffer = false -> chỉ lấy số lượng thực tế tương ứng với đơn hàng, không cộng buffer
    const result=calculate(ws,month,[normalizedOrder],false);
    const o=result.orders[0];
    if(!o)continue;

    const matchPo=(r:any)=>(o.id&&r.po?.id?r.po.id===o.id:r.po===o);

    // 1. Lấy các mục thuộc label & special chỉ khi là 'extra' (bỏ 'replace' và hàng STANDARD thường)
    const extraItems=[...result.label,...result.special].filter(
      (r:any)=>matchPo(r)&&itemMaterialTone(ws.items,r.item)==='extra'
    );

    // 2. Lấy thêm các mục thuộc card (bỏ nếu là 'replace')
    const cardItems=result.card.filter(
      (r:any)=>matchPo(r)&&itemMaterialTone(ws.items,r.item)!=='replace'
    );

    // Gộp, chống trùng lặp nếu 1 mã vừa tick label vừa tick card, và xếp theo list_no từ trên xuống
    const uniqueByMaterial=new Map<string,any>();
    for(const r of [...extraItems,...cardItems]){
      const key=`${r.item.list_no}|${String(r.item.item_code||'').trim().toUpperCase()}`;
      if(!uniqueByMaterial.has(key))uniqueByMaterial.set(key,r);
    }

    const poItems=[...uniqueByMaterial.values()].sort(
      (a:any,b:any)=>(Number(a.item.list_no)||0)-(Number(b.item.list_no)||0)
    );

    for(const r of poItems){
      const itemCode=String(r.item.item_code||r.item.description||'').trim();
      const rawPrice=r.item.unit_price??r.item.price;
      const unitPrice=rawPrice!==''&&rawPrice!=null&&!Number.isNaN(Number(rawPrice))?Number(rawPrice):null;

      outputRows.push({
        ftyPo:o.factoryPo||o.onPo||'',
        customerPo:o.onPo||'',
        pts:o.pts??'',
        booking:o.booking??'',
        model:o.model||'',
        article:o.sku||'',
        gender:o.gender||'',
        oldDest:o.country||'',
        orderQty:Number(r.requiredTotal??r.total??0),
        packagingItem:itemCode,
        unitPrice
      });
    }

    // 3. Hàng cuối cùng của mỗi đơn: số lượng & item code của Empty Box
    const packEntry=result.pack.find((p:any)=>matchPo(p));
    const emptyGroups=(packEntry?.groups||[]).filter((g:any)=>(Number(g.empty)||0)>0);
    const emptyBoxQty=emptyGroups.reduce((sum:number,g:any)=>sum+(Number(g.empty)||0),0);
    const defaultEmptyCode=String(
      emptyGroups.find((g:any)=>String(g.emptyCode||'').trim())?.emptyCode||
      (packEntry?.groups||[]).find((g:any)=>String(g.emptyCode||'').trim())?.emptyCode||
      (month.settings?.groups||[]).find((g:any)=>String(g.empty||'').trim())?.empty||
      ''
    ).trim();
    const finalEmptyCode=customEmptyCode||defaultEmptyCode;

    if(emptyBoxQty>0&&finalEmptyCode){
      const matchedEmptyItem=(ws.items||[]).find(
        (m:any)=>String(m.item_code||'').trim().toUpperCase()===finalEmptyCode.toUpperCase()
      );
      const rawEmptyPrice=matchedEmptyItem?.unit_price??matchedEmptyItem?.price;
      const emptyUnitPrice=rawEmptyPrice!==''&&rawEmptyPrice!=null&&!Number.isNaN(Number(rawEmptyPrice))?Number(rawEmptyPrice):null;

      outputRows.push({
        ftyPo:o.factoryPo||o.onPo||'',
        customerPo:o.onPo||'',
        pts:o.pts??'',
        booking:o.booking??'',
        model:o.model||'',
        article:o.sku||'',
        gender:o.gender||'',
        oldDest:o.country||'',
        orderQty:emptyBoxQty,
        packagingItem:finalEmptyCode,
        unitPrice:emptyUnitPrice
      });
    }
  }

  if(!outputRows.length){
    throw Error('No extra labels, cards, or empty boxes found for the selected POs.');
  }

  const book=new ExcelJS.Workbook();
  book.creator='Packing & Labelling Portal';
  const sh=book.addWorksheet('Extra Labels cost',{
    views:[{state:'frozen',xSplit:0,ySplit:2}]
  });

  WIDTHS.forEach((w,i)=>{sh.getColumn(i+1).width=w;});

  const lastDataRow=outputRows.length+2;

  // Row 1: Tổng SUBTOTAL & tên người duyệt giống file mẫu
  const r1=sh.getRow(1);
  r1.height=15.75;
  r1.getCell('O').value={formula:`SUBTOTAL(9,$O$3:$O$${lastDataRow})`};
  r1.getCell('S').value={formula:`SUBTOTAL(9,$S$3:$S$${lastDataRow})`};
  r1.getCell('S').numFmt='#,##0.00';
  r1.getCell('T').value='Lily';
  r1.getCell('U').value='Lily';
  for(const col of ['O','S','T','U']){
    r1.getCell(col).font={name:'Calibri',size:11,bold:true};
    r1.getCell(col).alignment={vertical:'middle',horizontal:'center'};
  }

  // Row 2: Header 27 cột
  const r2=sh.getRow(2);
  r2.height=49.5;
  HEADERS.forEach((title,idx)=>{
    const col=idx+1;
    const cell=r2.getCell(col);
    cell.value=title;
    cell.border=border;
    cell.font={name:'Calibri',size:11,bold:col!==27,color:{argb:'FF000000'}};
    cell.alignment={
      vertical:'middle',
      horizontal:[1,2,3,4,5,6,7,16,20,21].includes(col)?'left':'center',
      wrapText:true
    };
    if(col<=19){
      cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FFD2F1DA'}};
    }else if(col===20||col===21){
      cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF00FF00'}};
    }else if(col>=22&&col<=24){
      cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF00B0F0'}};
    }else if(col===25||col===26){
      cell.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FFFFFF00'}};
    }
  });

  // Row 3+: Dữ liệu từng dòng
  outputRows.forEach((item,idx)=>{
    const rowIdx=idx+3;
    const row=sh.getRow(rowIdx);
    row.height=20.25;

    row.getCell(1).value=item.ftyPo;
    row.getCell(2).value=item.customerPo;
    row.getCell(3).value=item.pts;
    row.getCell(4).value=item.booking;
    row.getCell(5).value=item.model;
    row.getCell(6).value=item.article;
    row.getCell(7).value=item.gender;
    row.getCell(8).value=item.oldDest;
    row.getCell(10).value=item.orderQty;
    row.getCell(16).value=item.packagingItem;
    row.getCell(17).value=item.unitPrice;
    row.getCell(19).value={formula:`J${rowIdx}*Q${rowIdx}`};

    for(let c=1;c<=27;c++){
      const cell=row.getCell(c);
      cell.border=border;
      cell.font={name:'Calibri',size:11,color:{argb:'FF000000'}};
      cell.alignment={
        vertical:'middle',
        horizontal:[1,2,3,4,5,6,7,8,16,20,21].includes(c)?'left':c===18?'right':'center',
        wrapText:c===16||c===21
      };
    }

    row.getCell(3).numFmt='0';
    row.getCell(4).numFmt='0';
    row.getCell(10).numFmt='#,##0';
    row.getCell(17).numFmt='_("$"* #,##0.0000_);_("$"* \\(#,##0.0000\\);_("$"* "-"??_);_(@_)';
    row.getCell(18).numFmt='_("$"* #,##0.0000_);_("$"* \\(#,##0.0000\\);_("$"* "-"??_);_(@_)';
    row.getCell(19).numFmt='#,##0.00';
    row.getCell(20).numFmt='dd"-"mmm"-"yyyy';
  });

  sh.autoFilter={from:{row:2,column:1},to:{row:lastDataRow,column:27}};
  sh.pageSetup={orientation:'landscape',paperSize:9,fitToPage:true,fitToWidth:1,fitToHeight:0};

  const filename=extraLabelsFilename(exportedEntries,company||ws.name||'WSV');
  download(await book.xlsx.writeBuffer(),filename);
  return filename;
}