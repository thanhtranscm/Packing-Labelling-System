'use client';
import {copyMonthSettings} from '@/lib/copy-month-settings';
import BalanceReview from './balance-review';
import {noticeKey,visiblePoMonthNotices} from '@/lib/po-month-notices';
import {getStored,setStored} from '@/lib/browser-storage';
import MaterialBufferSettings from './material-buffer-settings';
import {versionMonthOwner,validateVersionMonths,validateImageMonths,validateVersionImages,shortMonth,appliedMonthLabels,appliedImageLabels,monthOrdersList,uploadImageMonths,imageNameIssue} from '@/lib/image-application';
import {useEffect,useState,useRef,useMemo,createContext,useContext,lazy,Suspense} from 'react';
import {Archive,Boxes,Database,LayoutDashboard,FileImage,ClipboardCheck,CalendarDays,Factory,FileText,Users,Search,Plus,Download,Upload,Trash2,Pencil,Shield,ChevronUp,ChevronDown,Check,Copy,Save,Globe,Star,AlertTriangle} from 'lucide-react';
import {Tabs,TabsList,TabsTrigger,TabsContent} from '@/components/ui/tabs';
import {Dialog,DialogContent,DialogTitle,DialogDescription} from '@/components/ui/dialog';
import {AlertDialog,AlertDialogContent,AlertDialogTitle,AlertDialogDescription,AlertDialogFooter,AlertDialogCancel,AlertDialogAction} from '@/components/ui/alert-dialog';
import {Checkbox} from '@/components/ui/checkbox';
import {Popover,PopoverTrigger,PopoverContent} from '@/components/ui/popover';
import {Table,TableHeader,TableBody,TableRow,TableCell,TableHead} from '@/components/ui/table';
import {SidebarProvider,Sidebar,SidebarContent,SidebarMenu,SidebarMenuItem,SidebarMenuButton} from '@/components/ui/sidebar';
import {Toaster,toast} from 'sonner';
import {calculate,defaultSettings,defaultSizes,norm,unresolvedMaterialVersions} from '@/lib/model';
import {download} from '@/lib/download';
import {shareUnchanged} from '@/lib/render-state';
import {exportSheetNames} from '@/lib/template-export';
import SourceBackup from './source-backup';
import FullscreenButton from './fullscreen-button';
import ColumnFilter from './column-filter';
import MaterialImage from './material-image';
import GeneralImageViewer from './general-image-viewer';
import {useAuthorizedUsers} from './use-authorized-users';
import ImportMapping from './import-mapping';
import {savedImportMapping,type OrderImportTemplate} from '@/lib/order-import';
import {ReuseChoices,ImageApplication} from './material-controls';
import {outputs,syncStandard,syncStandardImages,standardImageVersion,missingMaterialImages,countryMaterialTone,itemMaterialTone,isCartonLabel,isPerSkuImage} from '@/lib/material-state';
import {generateState,orderStatuses,controlOrders,clearControl,pendingCount,reconcilePoFilters,generatedQuantity,purchaseRunOrders} from '@/lib/po-state';
import {automaticMasterChanges,rebaseMasterDraft,restoreSavedReuse} from '@/lib/master-save';
import {validateStandardAdditions} from '@/lib/master-validation';
import PoInformation from './po-information';
import {CountryLabel,CountryToneProvider} from './country-tone';
import ProcessedPoPanel from './processed-po-panel';
import QuantityBasisSettings from './quantity-basis-settings';
import DescriptionField from './description-field';
import {detailResult} from '@/lib/po-details';
import {compareExgoMonths,sortMonths,sortImagesByAppliedMonth,exgoPeriod,exgoLabel,monthExgoCalendar,formatIsoDate,formatMonthName,getMonthExgoSlots,normalizeExgoSlots,monthPeriodSignature} from '@/lib/month-order';
import {productionExportOrders,productionFilename} from '@/lib/production-export';
import {activeProfile,alignOrders,linkedSettings,prepareMonthSettings,purchaseBufferSummary} from '@/lib/size-settings';
import {EMPTY_PP_WORKSPACE,type PPWorkspaceState} from '@/types/pp';
const PPPackingWorkspace=lazy(()=>import('@/components/PPPackingWorkspace'));
const vi:any={'Image':'Hình ảnh','Reuse':'Tái sử dụng','Conditions':'Điều kiện','Dashboard':'Tổng quan','Master Data':'Dữ liệu vật tư','PO & Balance':'Quản lý PO & Balance','Balance review':'Đối chiếu Balance','PO month notices':'Thông báo tháng PO','General Information':'Hướng dẫn chung','Production Materials':'Vật tư dùng sản xuất','PP & Packing List':'PP & Phiếu đóng gói','User access':'Quyền truy cập','Change history':'Lịch sử thay đổi','Monthly PO workspace':'Quản lý PO theo tháng','Months & files':'Tháng & file','PO Control':'Quản lý PO nhập vào','Create month':'Tạo tháng','Settings month':'Tháng thiết lập','Monthly settings':'Thiết lập theo tháng','Purchase buffer settings':'Buffer mua hàng','Carton / Box / Empty size groups':'Nhóm size thùng và hộp','Shoe size conversion table':'Bảng quy đổi size giày','Country Master Data':'Vật tư theo quốc gia','Save all':'Lưu tất cả','Select all shown':'Chọn tất cả đang hiện','Unselect all shown':'Bỏ chọn tất cả đang hiện','Generate Excel File':'Tạo Excel mua hàng','Export Production Material Usage':'Xuất Excel dùng sản xuất','Extra Labels & Cards':'Extra Label & Card','Import':'Nhập file','Clear Data':'Xóa PO đã nhập','Delete selected':'Xóa mục đã chọn','PO Information':'Thông tin PO','Show month':'Chọn tháng','Month status':'Trạng thái tháng','Edit prefix':'Sửa tiền tố','Edit date / prefix':'Sửa ngày / tiền tố','Delete month':'Xóa tháng','Missing Item Images':'Item thiếu hình','Latest generated-file changes':'Thay đổi lần xuất mới nhất','Unchanged':'Không đổi','New':'Mới','Updated':'Thay đổi','Cancelled':'Đã bỏ','Processed':'Đã xuất Excel','Not Run':'Chưa xuất Excel','Previous run only':'Chỉ có trong file cũ','Latest':'Mới nhất','Previous version':'Phiên bản trước','Download':'Tải xuống','Delete':'Xóa','Set as latest':'Đặt mới nhất','Upload new .xlsx version':'Thêm phiên bản .xlsx','Import PO file':'Nhập file PO','Title':'Tiêu đề','Choose image':'Chọn hình','Download PDF':'Tải PDF','Add country':'Thêm quốc gia','Delete country':'Xóa quốc gia','Add version':'Thêm phiên bản','Add Standard':'Thêm Standard','Choose months':'Chọn tháng áp dụng','Image months':'Tháng áp dụng hình','Apply to all months':'Áp dụng tất cả tháng','Upload image':'Thêm hình','Reusable':'Có thể dùng lại','Not reusable':'Không dùng lại','Conditional reuse':'Điều kiện dùng lại','Image application':'Hình theo tháng','Reuse criteria':'Điều kiện dùng lại','Add rule':'Thêm điều kiện','Add group':'Thêm nhóm','Size table':'Bảng size','New table':'Thêm bảng','Add size':'Thêm size','Restore standard 21 sizes':'Khôi phục 21 size','Description':'Mô tả','Item code':'Mã vật tư','Qty / Finish Good':'SL / đôi thành phẩm','Unit':'Đơn vị','Output':'Sheet xuất Excel','Country':'Quốc gia','Total POs':'Tổng PO','Selected POs':'PO đã chọn','Visible POs':'PO đang hiện','Active':'Hoạt động','Reroute':'Chuyển hướng','Show':'Hiện','Hide':'Ẩn','Cancel':'Hủy','Save':'Lưu','Confirm':'Xác nhận','Add user':'Thêm người dùng','Authorized users':'Người dùng được phép','Master Data transfer':'Chuyển dữ liệu vật tư','Copy current workspace':'Sao chép dữ liệu vật tư','Paste into':'Dán vào','Production Material Usage':'Vật tư sử dụng sản xuất','Search processed PO across all months':'Tìm PO đã chạy trong mọi tháng','No matching POs':'Không tìm thấy PO','Select at least one PO.':'Chọn ít nhất một PO.','Production usage':'Lượng sử dụng sản xuất','Purchase adjustment':'Điều chỉnh kế hoạch mua','Material decision':'Quyết định vật tư','Item Images':'Hình vật tư','Disabled':'Không sử dụng','Settings saved':'Đã lưu thiết lập','Website backup':'Sao lưu website','Country saved':'Đã lưu dữ liệu vật tư','Image note saved':'Đã lưu ghi chú'};
function resolveAppliedVersion(item:any,targetMonthId:string){
const activeVersions=(item?.versions||[]).filter((v:any)=>v?.item_code);
if(!activeVersions.length)return null;
if(activeVersions.length===1){
const only=activeVersions[0];
if(only.all||!Array.isArray(only.months)||!only.months.length||only.months.includes(targetMonthId))return only;
return null;
}
const matched=activeVersions.filter((v:any)=>Array.isArray(v.months)&&v.months.includes(targetMonthId));
return matched.length===1?matched[0]:null;
}
function collectExportedMaterials(result:any):{country:string;no:number;code:string;description:string;sheet:string}[]{
if(!result||typeof result!=='object')return [];
const found:Map<string,{country:string;no:number;code:string;description:string;sheet:string}>=new Map();
const scanRow=(row:any,sheetName:string)=>{
if(!row||typeof row!=='object')return;
const item=row.item||row;
const po=row.po||row;
const no=Number(item.list_no??item.listNo??item.no??item.NO);
const code=String(item.item_code??item.itemCode??item.code??'').trim();
const description=String(item.description??'').trim();
const country=String(po.country??item.destination??row.country??'STANDARD').trim().toUpperCase();
if(!Number.isFinite(no)||no<=0||!code)return;
const key=`${country}|${no}|${norm(code)}|${norm(description)}`;
if(!found.has(key))found.set(key,{country,no,code,description,sheet:sheetName});
};
for(const [key,val] of Object.entries(result)){
if(Array.isArray(val)){
for(const row of val)scanRow(row,key);
}else if(val&&typeof val==='object'){
for(const [subKey,subVal] of Object.entries(val as Record<string,any>)){
if(Array.isArray(subVal)){
for(const row of subVal)scanRow(row,`${key}.${subKey}`);
}
}
}
}
return [...found.values()];
}
function findVersionSyncMismatches(itemsList:any[],targetMonthId:string,result:any){
if(!targetMonthId||!Array.isArray(itemsList)||!result)return [];
const exported=collectExportedMaterials(result);
if(!exported.length)return [];
const mismatches:any[]=[];
const seen=new Set<string>();
for(const entry of exported){
const item=itemsList.find((m:any)=>norm(m.destination)===norm(entry.country)&&Number(m.list_no)===entry.no)
||itemsList.find((m:any)=>m.destination==='STANDARD'&&Number(m.list_no)===entry.no);
if(!item)continue;
const applied=resolveAppliedVersion(item,targetMonthId);
const expectedCode=String(applied?.item_code||item.item_code||'').trim();
const expectedDesc=String(applied?.description||item.description||'').trim();
if(!expectedCode)continue;
const codeMismatch=norm(expectedCode)!==norm(entry.code);
const descMismatch=entry.description&&expectedDesc&&norm(expectedDesc)!==norm(entry.description);
if(codeMismatch||descMismatch){
const dedupKey=`${item.destination}|${item.list_no}|${norm(entry.code)}|${norm(expectedCode)}|${norm(entry.description)}|${norm(expectedDesc)}`;
if(seen.has(dedupKey))continue;
seen.add(dedupKey);
mismatches.push({
country:item.destination,
no:item.list_no,
exportedCode:codeMismatch?entry.code:`${entry.code} (${entry.description})`,
expectedCode:codeMismatch?expectedCode:`${expectedCode} (${expectedDesc})`,
sheet:entry.sheet,
});
}
}
return mismatches.sort((a,b)=>a.country.localeCompare(b.country)||a.no-b.no);
}
function Picker({value,onChange,options,disabled=false}:{value:any,onChange:(value:string)=>void,options:any[],disabled?:boolean}){const [open,setOpen]=useState(false);const menu=useRef<HTMLDivElement>(null);const choices=options.map(o=>typeof o==='string'?{value:o,label:o}:o);const selected=choices.find(o=>String(o.value)===String(value));const months=choices.some(o=>o.detail);function keys(e:React.KeyboardEvent<HTMLDivElement>){const buttons=Array.from(menu.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)')||[]);const i=buttons.indexOf(document.activeElement as HTMLButtonElement);let target=-1;if(e.key==='ArrowDown')target=(i+1)%buttons.length;else if(e.key==='ArrowUp')target=(i-1+buttons.length)%buttons.length;else if(e.key==='Home')target=0;else if(e.key==='End')target=buttons.length-1;if(target>=0){e.preventDefault();buttons[target]?.focus({preventScroll:true});}else if(e.key.length===1&&!e.ctrlKey&&!e.metaKey){const next=buttons.find((button,j)=>j>i&&button.textContent?.trim().toLowerCase().startsWith(e.key.toLowerCase()))||buttons.find(button=>button.textContent?.trim().toLowerCase().startsWith(e.key.toLowerCase()));if(next){e.preventDefault();next.focus({preventScroll:true});}}}return <Popover open={open} onOpenChange={setOpen} modal={false}><PopoverTrigger asChild><button type="button" className={'picker '+(months?'month-picker ':'')+'market-tone-'+(selected?.tone||'standard')} disabled={disabled} aria-haspopup="listbox">{selected?.selectedLabel||selected?.label||'—'}<ChevronDown size={16}/></button></PopoverTrigger><PopoverContent align="start" className={months?'month-picker-menu':'stable-picker-menu'} onOpenAutoFocus={e=>{e.preventDefault();const buttons=menu.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)');const selectedButton=menu.current?.querySelector<HTMLButtonElement>('[aria-selected=true]');(selectedButton||buttons?.[0])?.focus({preventScroll:true});}}><div ref={menu} className="stable-picker-options" role="listbox" onKeyDown={keys}>{choices.map(o=><button type="button" key={o.value} disabled={o.disabled} role="option" aria-selected={String(o.value)===String(value)} className={'stable-picker-option market-tone-'+(o.tone||'standard')} style={{color:o.color}} onClick={()=>{onChange(String(o.value));setOpen(false);}}>{o.detail?<span className="month-option"><span>{o.label}</span><span className={'month-state state-'+o.status}>{o.detail.status}</span><span className={'month-state visibility-'+(o.show?'Show':'Hide')}>{o.detail.visibility}</span>{o.detail.bufferCells&&<span className="month-option-buffers" aria-label="Buffer" style={{gridTemplateColumns:o.detail.bufferWidths}}>{o.detail.bufferCells.map((c:any,i:number)=><span className="month-buffer-cell" key={i}>{c&&<span className="month-buffer-item">{c.label}: <strong>{c.value}%</strong></span>}</span>)}</span>}</span>:<span className="grow">{o.label}</span>}<span className="picker-check">{String(o.value)===String(value)&&<Check size={16}/>}</span></button>)}</div></PopoverContent></Popover>;}
const fileUrl=(id:string)=>'/api/files?id='+encodeURIComponent(id);
const uuid=()=>crypto.randomUUID();
const PanelContext=createContext<any>(null);
function Block({name,children}:any){const {open,setOpen,t}=useContext(PanelContext);const keys:Record<string,string>={'Monthly settings':'settings','Purchase buffer settings':'buffer','Carton / Box / Empty size groups':'groups','Shoe size conversion table':'sizes','Country Master Data':'country','Reuse criteria':'reuse','Image':'imageApplication','Reuse':'reuse','Master Data':'countryDetails','Image application':'imageApplication'};const key=keys[name]||name;return <section className="panel"><button className="section-title" onClick={()=>setOpen({...open,[key]:!open[key]})}>{open[key]?<ChevronDown size={16}/>:<ChevronUp size={16}/>} {t(name)}</button>{open[key]&&<div className="panel-body">{children}</div>}</section>;}
function initialCompany(){try{const c=getStored('pls-company');return ['WSV','CTC'].includes(c||'')?c!:'WSV';}catch{return 'WSV';}}
function initialUi(){const fallback={language:'EN',open:{settings:true,buffer:true,groups:true,sizes:false,country:true,countryDetails:true,imageApplication:false,reuse:false,'Wrapping Paper':true,'Stuffing Paper':true}};try{const raw=getStored('pls-ui');if(raw){const p=JSON.parse(raw);return {language:p.language||'EN',open:p.open||fallback.open};}}catch{}return fallback;}
const REUSE_FIX_CSS = `
.item-box {
border: 1.5px solid #cbd5e1 !important;
border-radius: 10px !important;
margin-bottom: 20px !important;
box-shadow: 0 1px 4px rgba(15, 23, 42, 0.05) !important;
}
/* Làm dịu các badge tháng / số PO bên tab Image (ImageApplication) */
.image-card .badge,
.panel .badge[style="background"] {
background: #eff6ff !important;
color: #1e3a8a !important;
border: 1px solid #bfdbfe !important;
font-weight: 600 !important;
}
`;
export default function Portal({signedIn}:any){const [company,setCompany]=useState<string>(initialCompany),[ws,setWs]=useState<any>(null),[revision,setRevision]=useState(0),[user,setUser]=useState<any>(null),[page,setPage]=useState('Dashboard'),[monthId,setMonthId]=useState('2026-11'),[tab,setTab]=useState('files'),[language,setLanguage]=useState<string>(()=>initialUi().language),[busy,setBusy]=useState(false),[reuseSaving,setReuseSaving]=useState(false),[monthSaving,setMonthSaving]=useState(''),[error,setError]=useState(''),[selected,setSelected]=useState<string[]>([]),[filter,setFilter]=useState<any>({}),[country,setCountry]=useState('STANDARD'),[sizeProfiles,setSizeProfiles]=useState<any[]>([]),[profileId,setProfileId]=useState('adult'),[query,setQuery]=useState(''),[results,setResults]=useState<any[]|null>(null),[dialog,setDialog]=useState<any>(null),[imageDialog,setImageDialog]=useState<any>(null),[confirm,setConfirm]=useState<any>(null),[tempOrders,setTempOrders]=useState<any[]>([]),[settings,setSettings]=useState<any>(null),[items,setItems]=useState<any[]>([]),[clipboard,setClipboard]=useState(''),[infoTitle,setInfoTitle]=useState('General information'),[open,setOpen]=useState<any>(()=>initialUi().open),[poHighlight,setPoHighlight]=useState<any>(null),[highlight,setHighlight]=useState(''),[viewCompany,setViewCompany]=useState(''),[loadedCompany,setLoadedCompany]=useState(''),[visitedPages,setVisitedPages]=useState<Record<string,boolean>>({Dashboard:true}),[loadStatus,setLoadStatus]=useState('');
const [ppWorkspace,setPpWorkspace]=useState<PPWorkspaceState>(EMPTY_PP_WORKSPACE);
useEffect(()=>{
if(!ws||loadedCompany!==company)return;
const serverPp=ws.ppWorkspace;
if(serverPp&&typeof serverPp==='object'){
const normalized:PPWorkspaceState={
...EMPTY_PP_WORKSPACE,
...serverPp,
masterRecords:Array.isArray(serverPp.masterRecords)?serverPp.masterRecords:[],
databaseRows:Array.isArray(serverPp.databaseRows)?serverPp.databaseRows:[],
cartonRowsByPo:serverPp.cartonRowsByPo&&typeof serverPp.cartonRowsByPo==='object'?serverPp.cartonRowsByPo:{},
};
setPpWorkspace(normalized);
try{setStored('pls-pp-'+company,JSON.stringify(normalized));}catch{}
return;
}
try{const savedPp=getStored('pls-pp-'+company);setPpWorkspace(savedPp?JSON.parse(savedPp):EMPTY_PP_WORKSPACE);}catch{setPpWorkspace(EMPTY_PP_WORKSPACE);}
},[company,loadedCompany,ws]);
const hasUnsyncedPp=useMemo(()=>{
if(!ws||loadedCompany!==company||ws.ppWorkspace!==undefined)return false;
const localCount=(ppWorkspace.masterRecords?.length||0)+(ppWorkspace.databaseRows?.length||0)+Object.keys(ppWorkspace.cartonRowsByPo||{}).length;
return localCount>0;
},[ws,loadedCompany,company,ppWorkspace]);
const handleSavePPWorkspace=async(nextState:PPWorkspaceState)=>{
setPpWorkspace(nextState);
try{setStored('pls-pp-'+company,JSON.stringify(nextState));}catch{}
if(ws&&loadedCompany===company){
const res=await patchWorkspace(
'pp-workspace',
{ppWorkspace:nextState},
'Updated PP & Packing List',
(cur:any,j:any)=>cur?{...cur,ppWorkspace:j.ppWorkspace}:cur
);
if(!res)throw Error(language==='VI'?'Không thể đồng bộ dữ liệu lên server.':'Failed to sync data to server.');
}
};
const ppMasterRows=useMemo(()=>{if(!ws?.months)return [];const list:Record<string,unknown>[]=[];for(const m of ws.months){const orders=(m.latest&&m.latest.length?m.latest:m.orders)||[];for(const o of orders){if(o.previousOnly)continue;list.push({c8:o.factoryPo||'',c9:o.onPo||'',c10:o.sku||'',c11:o.color||'',c12:o.country||'',c14:o.mos||'',c15:o.model||'',c22:Number(o.total??0),c23:Number(o.cartons??o.totalCartons??0)});}}return list;},[ws?.months]);
const [importSession,setImportSession]=useState<any>(null);
const [unresolvedVersions,setUnresolvedVersions]=useState<any[]>([]);
const [versionSyncErrors,setVersionSyncErrors]=useState<any[]>([]);
const [copySource,setCopySource]=useState('');
const [searchSuggestionsOpen,setSearchSuggestionsOpen]=useState(false);
const [serverStop,setServerStop]=useState<{startedAt:number;minReadyAt:number;stableStreak:number;reason:'1102'|'load'}|null>(null);
const [bootElapsed,setBootElapsed]=useState(0);
const {users,usersReady,usersLoading,usersError,refreshUsers}=useAuthorizedUsers(user,page);
useEffect(()=>{setImportSession(null);},[company,monthId,page]);
const t=(s:string)=>language==='VI'?vi[s]||s:s;
const admin=user&&user.role!=='user';const month=(ws?.months||[]).find((m:any)=>m.id===monthId)||ws?.months?.[0];const defaultSettingsMonth=ws?.defaultSettingsMonthId?(ws?.months||[]).find((m:any)=>m.id===ws.defaultSettingsMonthId)||null:null;const profile=sizeProfiles.find((p:any)=>p.id===profileId)||sizeProfiles[0];const monthCalendar=monthExgoCalendar(month,ws);
const cleanPoNotices=useMemo(()=>visiblePoMonthNotices(ws?.poMonthNotices||[],ws?.months||[]),[ws?.poMonthNotices,ws?.months]);
const cleanWs=useMemo(()=>ws?{...ws,poMonthNotices:cleanPoNotices}:ws,[ws,cleanPoNotices]);
const loadController=useRef<AbortController|null>(null);
const loadSequence=useRef(0),actionLock=useRef(false),saveRunning=useRef(false),reusePending=useRef(new Map<string,any>()),reuseRunning=useRef(false),reuseTimer=useRef<any>(null),revisionRef=useRef(0),saveTimestamps=useRef<number[]>([]),lastWriteAt=useRef(0),serverStopRef=useRef<any>(null),wsRef=useRef<any>(null);
revisionRef.current=revision;
serverStopRef.current=serverStop;
const isServerStopped=!!serverStop;
useEffect(()=>{
if(!isServerStopped)return;
let cancelled=false;
let inFlight=false;
let nextProbeAt=Date.now()+2000;
const tick=async()=>{
if(cancelled)return;
const cur=serverStopRef.current;
if(!cur)return;
const now=Date.now();
if(now<cur.minReadyAt||now<nextProbeAt||inFlight)return;
inFlight=true;
const pingStart=Date.now();
const ctrl=new AbortController();
const timeout=setTimeout(()=>ctrl.abort(),5000);
try{
const r=await fetch('/api/workspace?company='+encodeURIComponent(company)+'&ping=1',{cache:'no-store',signal:ctrl.signal});
const workerMs=Number(r.headers.get('X-Worker-Ms')||0);
const roundTripMs=Date.now()-pingStart;
const text=await r.text();
let j:any=null;
try{j=JSON.parse(text);}catch{}
if(cancelled)return;
const healthy=r.ok&&!!j?.ok&&!j?.cooling&&(workerMs>0?workerMs<600:roundTripMs<2000);
if(healthy){
const nextStreak=(serverStopRef.current?.stableStreak||0)+1;
if(nextStreak>=3){
saveTimestamps.current=[];
setServerStop(null);
}else{
setServerStop(prev=>prev?{...prev,stableStreak:nextStreak}:null);
nextProbeAt=Date.now()+2000;
}
}else{
setServerStop(prev=>prev?{...prev,stableStreak:0}:null);
nextProbeAt=Date.now()+2500;
}
}catch{
if(!cancelled){
setServerStop(prev=>prev?{...prev,stableStreak:0}:null);
nextProbeAt=Date.now()+3000;
}
}finally{
clearTimeout(timeout);
inFlight=false;
}
};
void tick();
const timer=setInterval(()=>{void tick();},300);
return()=>{cancelled=true;clearInterval(timer);};
},[isServerStopped,company]);
useEffect(()=>{
if(ws||!error||!/1102|CPU\/RAM/i.test(error)){setBootElapsed(0);return;}
const startedAt=Date.now();
const minReadyAt=startedAt+8000;
let cancelled=false;
let inFlight=false;
let nextProbeAt=minReadyAt;
let stableStreak=0;
setBootElapsed(1);
const timer=setInterval(async()=>{
if(cancelled)return;
const now=Date.now();
setBootElapsed(Math.max(1,Math.floor((now-startedAt)/1000)+1));
if(now<nextProbeAt||inFlight)return;
inFlight=true;
try{
const r=await fetch('/api/workspace?company='+encodeURIComponent(company)+'&ping=1',{cache:'no-store'});
const text=await r.text();
let j:any=null;
try{j=JSON.parse(text);}catch{}
if(cancelled)return;
if(r.ok&&j?.ok&&!j?.cooling){
stableStreak++;
if(stableStreak>=3){
clearInterval(timer);
void load(company);
return;
}
nextProbeAt=Date.now()+2000;
}else{
stableStreak=0;
nextProbeAt=Date.now()+2500;
}
}catch{
stableStreak=0;
nextProbeAt=Date.now()+3000;
}finally{
inFlight=false;
}
},300);
return()=>{cancelled=true;clearInterval(timer);};
},[ws,error,company]);
const triggerServerStop=(reason:'1102'|'load',minWaitMs:number)=>{
const now=Date.now();
setServerStop(prev=>({
startedAt:prev?.startedAt||now,
minReadyAt:Math.max(prev?.minReadyAt||0,now+minWaitMs),
stableStreak:0,
reason:reason==='1102'||prev?.reason==='1102'?'1102':'load',
}));
};
const recordServerHealth=(r:Response,reqStart:number,isWrite:boolean)=>{
const workerMs=Number(r.headers.get('X-Worker-Ms')||0);
const wsBytes=Number(r.headers.get('X-Workspace-Bytes')||0);
const elapsedMs=workerMs||(Date.now()-reqStart);
if(isWrite){
const now=Date.now();
lastWriteAt.current=now;
saveTimestamps.current=[...saveTimestamps.current.filter(ts=>now-ts<15000),now];
const recent=saveTimestamps.current.length;
const heavyPayload=wsBytes>=3*1048576&&recent>=3;
if(elapsedMs>=1500||recent>=4||heavyPayload){
triggerServerStop('load',elapsedMs>=2200||recent>=5?6000:4000);
}
}
};
const parseApiResponse=async(r:Response,reqStart=Date.now(),isWrite=false)=>{
recordServerHealth(r,reqStart,isWrite);
const text=await r.text();
let j:any=null;
try{j=JSON.parse(text);}catch{}
if(!j){
const is1102=r.status===502||r.status===503||/1102|exceeded|resource limits|cpu time/i.test(text);
if(is1102){
triggerServerStop('1102',10000);
throw Error(language==='VI'?'Máy chủ Cloudflare vừa chạm giới hạn CPU/RAM (Error 1102).':'Cloudflare Worker hit its CPU/RAM limit (Error 1102).');
}
const is1101=r.status>=500||/1101|worker threw exception/i.test(text);
if(is1101){
throw Error(language==='VI'?'Máy chủ Worker gặp lỗi thực thi (Error 1101). Hãy bấm Thử lại.':'Cloudflare Worker threw an exception (Error 1101). Please retry.');
}
throw Error(language==='VI'?'Phiên đăng nhập Cloudflare Access đã hết hạn hoặc bị gián đoạn. Hãy nhấn F5 tải lại trang để xác thực lại.':'Cloudflare Access session expired or interrupted. Press F5 to reload and sign in again.');
}
if(!r.ok)throw Error(j.error||'Request failed');
return j;
};
const request=async(url:string,options?:any)=>{
const method=String(options?.method||'GET').toUpperCase();
const isWrite=method!=='GET'&&!url.includes('/api/history');
if(isWrite&&serverStopRef.current){
throw Error('STOP');
}
if(isWrite&&lastWriteAt.current>0){
const gap=Date.now()-lastWriteAt.current;
if(gap<1200)await new Promise(resolve=>setTimeout(resolve,1200-gap));
}
const reqStart=Date.now();
const r=await fetch(url,options);
return parseApiResponse(r,reqStart,isWrite);
};
async function fetchWorkspaceOnce(c:string,timeoutMs:number,sequence:number){
loadController.current?.abort();
const controller=new AbortController();
loadController.current=controller;
const timer=setTimeout(()=>controller.abort(),timeoutMs);
const reqStart=Date.now();
try{
const r=await fetch('/api/workspace?company='+encodeURIComponent(c),{signal:controller.signal,cache:'no-store',priority:'high'} as any);
return await parseApiResponse(r,reqStart,false);
}finally{
clearTimeout(timer);
if(loadController.current===controller)loadController.current=null;
if(sequence!==loadSequence.current)return null;
}
}
async function load(c=company){const sequence=++loadSequence.current;setError('');setLoadStatus('');setBusy(true);try{let j:any;try{j=await fetchWorkspaceOnce(c,15000,sequence);}catch(e:any){if(sequence!==loadSequence.current)return;if(e.name==='AbortError'){setLoadStatus(language==='VI'?'Máy chủ khởi động chậm, đang tự động kết nối lại…':'Server is waking up, retrying automatically…');try{j=await fetchWorkspaceOnce(c,30000,sequence);}catch(e2:any){if(e2.name==='AbortError')throw Error(language==='VI'?'Tải dữ liệu quá lâu. Hãy bấm Thử lại hoặc chuyển workspace.':'Workspace loading timed out. Please retry or switch workspace.');throw e2;}}else throw e;}if(!j||sequence!==loadSequence.current)return;setLoadStatus('');setLoadedCompany(c);setFilter({});setWs(j.data);revisionRef.current=j.revision;setRevision(j.revision);setUser(j.user);const initialItems=j.data.items||[];setItems(initialItems);let target=monthId;try{target=JSON.parse(getStored('pls-view-'+c)||'{}').monthId||target;}catch{}const m=(j.data.months||[]).find((a:any)=>a.id===target)||j.data.months?.[0];setMonthId(m?.id||'');setSettings(m?.settings||defaultSettings);setSizeProfiles(m?.profiles||j.data.profiles||[]);setProfileId(m?.profileId||j.data.profiles?.[0]?.id||'adult');setSelected([]);setTempOrders([]);setResults(null);}catch(e:any){if(sequence===loadSequence.current){setLoadStatus('');setError(e.message);}}finally{if(sequence===loadSequence.current)setBusy(false);}}
async function refreshWorkspaceSilent(c=company){
if(serverStopRef.current||saveRunning.current||actionLock.current||!wsRef.current)return;
try{
const r=await fetch('/api/workspace?company='+encodeURIComponent(c)+'&ppOnly=1',{cache:'no-store'});
if(!r.ok)return;
const j=await r.json();
if(!j||!('ppWorkspace' in j))return;
setWs((cur:any)=>cur?{...cur,ppWorkspace:j.ppWorkspace}:cur);
}catch{}
}
useEffect(()=>{const boot=(window as any).__plsBoot;if(boot&&signedIn)boot.phase=ws?'ready':'loading';if(ws)window.dispatchEvent(new Event('pls-workspace-ready'));},[ws,signedIn]);
useEffect(()=>{if(signedIn)void load(company);return()=>loadController.current?.abort();},[company,signedIn]);
useEffect(()=>{setStored('pls-company',company);setStored('pls-ui',JSON.stringify({language,open}));},[language,open,company]);
useEffect(()=>{if(month){setSettings(month.settings);setSizeProfiles(month.profiles||ws?.profiles||[]);setProfileId(month.profileId||(month.profiles||ws?.profiles)?.[0]?.id||'adult');setSelected([]);}},[monthId,(ws?.months||[]).length]);
useEffect(()=>{if(page!=='General Information'||!admin||loadedCompany!==company)return;const handler=(e:ClipboardEvent)=>{const image=Array.from(e.clipboardData?.files||[]).find(f=>f.type.startsWith('image/'));if(!image)return;e.preventDefault();e.stopPropagation();act(async()=>{const im=await upload(image);const nextInfo=[...(wsRef.current?.information||[]),{...im,title:infoTitle}];await patchWorkspace('information',{information:nextInfo},'Added general information',(cur:any)=>({...cur,information:nextInfo}));})();};document.addEventListener('paste',handler,true);return()=>document.removeEventListener('paste',handler,true);},[page,admin,infoTitle,company,loadedCompany]);
useEffect(()=>{setVisitedPages(prev=>prev[page]?prev:{...prev,[page]:true});},[page]);
useEffect(()=>{wsRef.current=loadedCompany===company?ws:null},[ws,loadedCompany,company]);
useEffect(()=>{const context=(document as any).modelContext;if(!context?.registerTool)return;const lifecycle=new AbortController();Promise.resolve(context.registerTool({name:'search_published_pos',title:'Search published POs',description:'Read POs in the selected workspace, limited to the latest published output of each visible month.',inputSchema:{type:'object',properties:{query:{type:'string'}},required:['query'],additionalProperties:false},annotations:{readOnlyHint:true,untrustedContentHint:true},execute(input:any){if(typeof input?.query!=='string'||!input.query.trim())throw Error('A non-empty PO query is required');const data=wsRef.current;if(!data)throw Error('Workspace is not loaded');const q=norm(input.query);return {workspace:data.name,matches:(data.months||[]).flatMap((m:any)=>(m.latest||[]).filter((o:any)=>norm([o.factoryPo,o.onPo,o.sku,o.country,o.model,o.color,o.mos].join(' ')).includes(q)).map((o:any)=>({month:m.name,factoryPo:o.factoryPo,onPo:o.onPo,sku:o.sku,country:o.country,qty:o.total})))}}},{signal:lifecycle.signal})).catch(()=>{});return()=>lifecycle.abort();},[]);
useEffect(()=>{const saved=getStored('pls-view-'+company);if(saved){try{const p=JSON.parse(saved);const nextPage=p.page==='Change history'||p.page==='PO month notices'||p.page==='Balance review'?(p.page==='Change history'?'Dashboard':'PO & Balance'):p.page||'Dashboard';setCountry(p.country||'STANDARD');setTab(p.tab||'files');setPage(nextPage);setVisitedPages(prev=>prev[nextPage]?prev:{...prev,[nextPage]:true});}catch{}}else{setCountry('STANDARD');setTab('files');setPage('Dashboard');}setViewCompany(company);},[company]);
useEffect(()=>{if(ws&&viewCompany===company&&loadedCompany===company)setStored('pls-view-'+company,JSON.stringify({country,tab,page,monthId}));},[country,tab,page,ws,viewCompany,loadedCompany,monthId]);
const historyCache=useRef(new Map());
function navigate(name:string){if(serverStopRef.current)return;setPoHighlight(null);setVisitedPages(prev=>prev[name]?prev:{...prev,[name]:true});setPage(name);setResults(null);}
async function patchWorkspace(operation:string,payload:any,action:string,applyLocal:(current:any,res:any)=>any){
if(loadedCompany!==company){setError(language==='VI'?'Workspace chưa tải xong. Hãy tải lại trước khi lưu.':'Workspace not ready. Reload before saving.');return null;}
if(serverStopRef.current)return null;
if(saveRunning.current||reuseRunning.current){setError(language==='VI'?'Đang lưu thay đổi khác. Hãy đợi hoàn tất rồi thử lại.':'Another save is in progress. Wait for it to finish and retry.');return null;}
saveRunning.current=true;++loadSequence.current;setBusy(true);
try{
const j=await request('/api/workspace',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,revision:revisionRef.current,operation,action,...payload})});
setWs((current:any)=>applyLocal(current,j));
revisionRef.current=j.revision;setRevision(j.revision);
toast.success(t(action));
return j;
}catch(e:any){if(e.message!=='STOP')setError(e.message);return null;}
finally{saveRunning.current=false;setBusy(false);}
}
async function save(next:any,action:string,draftItems?:any[]){if(loadedCompany!==company||next.workspaceCompany&&next.workspaceCompany!==company){setError(language==='VI'?'Workspace chưa tải xong. Hãy tải lại trước khi lưu.':'Workspace not ready. Reload before saving.');return false;}if(serverStopRef.current)return false;if(saveRunning.current||reuseRunning.current){setError(language==='VI'?'Đang lưu thay đổi khác. Hãy đợi hoàn tất rồi thử lại.':'Another save is in progress. Wait for it to finish and retry.');return false;}saveRunning.current=true;const previousItems=ws.items;++loadSequence.current;setBusy(true);try{const j=await request('/api/workspace',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,data:next,revision:revisionRef.current,action})});const stored=shareUnchanged(ws,j.data||next);setWs(stored);revisionRef.current=j.revision;setRevision(j.revision);setItems(current=>shareUnchanged(current,draftItems?rebaseMasterDraft(previousItems,draftItems,stored.items):JSON.stringify(next.items)===JSON.stringify(previousItems)?rebaseMasterDraft(previousItems,current,stored.items):stored.items));if(!next.items.some((a:any)=>a.destination===country))setCountry('STANDARD');toast.success(t(action));return true;}catch(e:any){if(e.message!=='STOP')setError(e.message);return false;}finally{saveRunning.current=false;setBusy(false);}}
async function setMonthVisibility(show:boolean){
if(saveRunning.current||reuseRunning.current||actionLock.current||serverStopRef.current)return;saveRunning.current=true;setMonthSaving(month.id);setError('');const id=month.id,previous=month.show;
setWs((current:any)=>({...current,months:current.months.map((m:any)=>m.id===id?{...m,show}:m)}));
try{const j=await request('/api/workspace',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,revision:revisionRef.current,monthId:id,operation:'visibility',show})});revisionRef.current=j.revision;setRevision(j.revision);toast.success(t('Month visibility changed'));}
catch(e:any){setWs((current:any)=>({...current,months:current.months.map((m:any)=>m.id===id?{...m,show:previous}:m)}));if(e.message!=='STOP')setError(e.message);}
finally{saveRunning.current=false;setMonthSaving('');}
}
async function editMonth(changes:any,action:string,prepareSettings=false){
if(loadedCompany!==company){setError(language==='VI'?'Workspace chưa tải xong. Hãy tải lại trước khi lưu.':'Workspace not ready. Reload before saving.');return false;}
if(serverStopRef.current)return false;
if(saveRunning.current||reuseRunning.current){setError(language==='VI'?'Đang lưu thay đổi khác. Hãy đợi hoàn tất rồi thử lại.':'Another save is in progress. Wait for it to finish and retry.');return false;}
saveRunning.current=true;++loadSequence.current;setBusy(true);const id=month.id;
try{
const j=await request('/api/workspace',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,revision:revisionRef.current,monthId:id,operation:'month-update',changes,action,prepareSettings})});
const updated=j.month;
setWs((current:any)=>{
const mapped=current.months.map((m:any)=>m.id===id?shareUnchanged(m,updated):m);
return {...current,months:changes.exgoSlots?sortMonths(mapped):mapped};
});
revisionRef.current=j.revision;setRevision(j.revision);
if(changes.orders)setSelected(s=>s.filter(oid=>updated.orders.some((o:any)=>o.id===oid)));
if(changes.controlCleared){setSelected([]);setFilter({});setResults(null);if(dialog?.type==='po')setDialog(null);}
toast.success(t(action));
return updated;
}catch(e:any){if(e.message!=='STOP')setError(e.message);return false;}
finally{saveRunning.current=false;setBusy(false);}
}
async function handleCreateMonth(payload:any){
const j=await patchWorkspace(
'create-month',
payload,
'Created month',
(cur:any,res:any)=>({
...cur,
months:sortMonths([...(cur.months||[]),res.month]),
...(res.items?{items:res.items}:{}),
...(res.poMonthNotices?{poMonthNotices:res.poMonthNotices}:{}),
})
);
if(!j?.month)return false;
if(j.items)setItems(j.items);
setMonthId(j.month.id);
return true;
}
async function handleDeleteMonth(targetMonthId:string){
const j=await patchWorkspace(
'delete-month',
{targetMonthId},
'Deleted month',
(cur:any,res:any)=>({
...cur,
months:(cur.months||[]).filter((m:any)=>m.id!==res.deletedMonthId),
defaultSettingsMonthId:res.defaultSettingsMonthId,
...(res.items?{items:res.items}:{}),
...(res.poMonthNotices?{poMonthNotices:res.poMonthNotices}:{}),
})
);
if(!j)return false;
if(j.items)setItems(j.items);
if(targetMonthId===monthId){
const remaining=(wsRef.current?.months||[]).filter((m:any)=>m.id!==j.deletedMonthId);
setMonthId(remaining[0]?.id||'');
}
return true;
}
async function upload(file:File){const f=new FormData();f.set('file',file);f.set('company',company);return request('/api/files',{method:'POST',body:f});}
const act=(fn:()=>any)=>async()=>{if(loadedCompany!==company||actionLock.current||saveRunning.current||serverStopRef.current)return;actionLock.current=true;setBusy(true);try{await new Promise<void>(resolve=>requestAnimationFrame(()=>setTimeout(resolve,0)));await fn();}catch(e:any){if(e.message!=='STOP')setError(e.message);}finally{actionLock.current=false;setBusy(false);}};
const ask=(title:string,fn:()=>any)=>setConfirm({title,fn});
function switchMonth(id:string){if(serverStopRef.current)return;setPoHighlight(null);if(id===monthId)return;const apply=()=>{setMonthId(id);setSelected([]);setFilter({});};if(settingsDirty){ask(language==='VI'?'Bỏ thay đổi setting chưa lưu và chuyển tháng?':'Discard unsaved settings and switch month?',apply);}else apply();}
useEffect(()=>{if(!poHighlight)return;if(!norm(query)||page!=='Dashboard'||tab!=='files'||monthId!==poHighlight.monthId){setPoHighlight(null);return;}const timer=setTimeout(()=>setPoHighlight((current:any)=>current?.nonce===poHighlight.nonce?null:current),3100);return()=>clearTimeout(timer);},[poHighlight,query,page,tab,monthId]);
function openPoMonth(m:any,orders:any[],fromSearch=true){if(serverStopRef.current)return;const apply=()=>{setPage('Dashboard');setMonthId(m.id);setSelected([]);setFilter({});setTab('files');setResults(null);setDialog(null);setPoHighlight(fromSearch?{monthId:m.id,ids:orders.map(o=>o.id),nonce:Date.now()}:null);};if(m.id!==monthId&&settingsDirty)ask(language==='VI'?'Bỏ thay đổi setting chưa lưu và chuyển tháng?':'Discard unsaved settings and switch month?',apply);else apply();}
function switchCompany(c:string){if(c===company||busy||actionLock.current||saveRunning.current||reuseRunning.current||serverStopRef.current)return;const apply=()=>{setError('');setServerStop(null);setBusy(true);setSelected([]);setFilter({});setResults(null);setDialog(null);setImageDialog(null);setTempOrders([]);setCompany(c);};if(itemsDirty||settingsDirty||tempOrders.length){ask(language==='VI'?'Bỏ dữ liệu chưa lưu và chuyển workspace?':'Discard unsaved data and switch workspace?',apply);}else apply();}
const searchIndex=useMemo(()=>((ws?.months||[]).filter((m:any)=>admin||m.show).flatMap((m:any)=>(m.latest||[]).map((o:any)=>({o,m,text:norm([o.factoryPo,o.onPo,o.sku,o.country,o.model,o.color,o.mos].join(' '))})))),[ws?.months,admin]);
const searchMatches=useMemo(()=>{const q=norm(query);return q?searchIndex.filter((entry:any)=>entry.text.includes(q)):[];},[searchIndex,query]);
const searchCountryTones=useMemo(()=>{const map=new Map<string,string>();for(const {o} of searchIndex){const key=String(o.country||'').trim().toUpperCase();if(key&&!map.has(key))map.set(key,countryMaterialTone(ws?.items||[],key));}return map;},[searchIndex,ws?.items]);
function search(){setSearchSuggestionsOpen(false);setResults(searchMatches);if(searchMatches.length===1){setResults(null);poInfo([searchMatches[0].o],searchMatches[0].m,true);}}
const selectedIds=useMemo(()=>new Set(selected),[selected]);
const poStatuses=useMemo(()=>month?orderStatuses(month):new Map<string,string>(),[month]);
function poStatus(o:any){return page==='Production Materials'?'Not Run':o.previousOnly?o.status:poStatuses.get(o.id)||'Not Run';}
const pendingPoCount=useMemo(()=>month?pendingCount(month):0,[month]);
const itemsDirty=useMemo(()=>{
const base=ws?.items||[];
if(items===base)return false;
if(items.length!==base.length)return true;
for(let i=0;i<items.length;i++)if(items[i]!==base[i])return true;
return false;
},[items,ws?.items]);
const settingsDirty=useMemo(()=>{
if(!month||!settings)return false;
const baseProfiles=month.profiles||ws?.profiles||[];
const baseProfileId=month.profileId||ws?.profiles?.[0]?.id;
if(profileId!==baseProfileId)return true;
if(settings!==month.settings&&JSON.stringify(settings)!==JSON.stringify(month.settings))return true;
if(sizeProfiles!==baseProfiles&&JSON.stringify(sizeProfiles)!==JSON.stringify(baseProfiles))return true;
return false;
},[month,settings,sizeProfiles,profileId,ws?.profiles]);
const latestVersionSyncIssues=useMemo(()=>{
if(!ws||!month)return [];
const latestVer=(month.versions||[]).find((v:any)=>v.id===month.latestVersion);
if(!latestVer?.result)return [];
return findVersionSyncMismatches(itemsDirty?items:(ws.items||[]),month.id,latestVer.result);
},[ws,month,items,itemsDirty]);
const currentOrders=page==='Production Materials'?tempOrders:month?.orders||[];
const controls=useMemo(()=>page==='Production Materials'?tempOrders:month?controlOrders(month):[],[page,tempOrders,month]);
const columns=[['factoryPo',company+' PO'],['onPo',"ON'S PO#"],['sku','SKU'],['color','COLOR'],['type','TYPE'],['country',t('Country')],['mos','MOS'],['status','STATUS'],['exgo','EXGO MONTH'],['total','QTY']];
const visible=useMemo(()=>controls.filter((o:any)=>columns.every(([k])=>!filter[k]?.length||filter[k].includes(k==='status'?poStatus(o):k==='total'?String(o.total??0):String(o[k]||'—')))),[controls,filter,poStatuses,page]);
const runTotal=useMemo(()=>page==='Production Materials'||!month?{count:0,total:0}:generatedQuantity(month,visible),[month,visible,page]);
const filterOptions=useMemo(()=>Object.fromEntries(columns.map(([key])=>[key,[...new Set(controls.map((o:any)=>key==='status'?poStatus(o):key==='total'?String(o.total??0):String(o[key]||'—')))].sort((a:any,b:any)=>key==='total'?Number(a)-Number(b):key==='exgo'?compareExgoMonths(a,b,monthCalendar):a.localeCompare(b))])),[controls,poStatuses,page,monthCalendar]);
useEffect(()=>{setFilter((current:Record<string,string[]>)=>reconcilePoFilters(current,filterOptions));},[filterOptions]);
useEffect(()=>{const valid=new Set(controls.filter((o:any)=>!o.previousOnly).map((o:any)=>o.id));setSelected(current=>{const next=current.filter(id=>valid.has(id));return next.length===current.length?current:next;});},[controls]);
const missing=useMemo(()=>ws&&month?missingMaterialImages(month.versions,ws.items,month.id,month.latestVersion,month.latest||[]):[],[month,ws?.items]);
const missingGroups=useMemo(()=>{
const groups=new Map<string,any>();
for(const row of missing){
const key=norm(row.code);
let group=groups.get(key);
if(!group){group={code:row.code,newest:false,perSku:false,missingSkus:new Set<string>(),missingCount:0,rows:[]};groups.set(key,group);}
group.newest ||= row.newest;
group.perSku ||= !!row.perSku;
for(const s of row.missingSkus||[])group.missingSkus.add(s);
group.missingCount=group.missingSkus.size;
group.rows.push(row);
}
return [...groups.values()];
},[missing]);
function missingItemTone(group:any){
const standard=items.find((item:any)=>item.destination==='STANDARD'&&(item.versions||[]).some((version:any)=>norm(version.item_code)===norm(group.code)));
if(standard)return 'standard';
const tones=new Set<string>();
for(const row of group.rows){
const item=items.find((entry:any)=>norm(entry.destination)===norm(row.country)&&entry.list_no===row.no&&(entry.versions||[]).some((version:any)=>norm(version.item_code)===norm(group.code)));
if(item){const tone=itemMaterialTone(items,{...item,item_code:row.code});if(tone)tones.add(tone);}
}
return tones.has('extra')&&tones.has('replace')?'both':tones.has('extra')?'extra':tones.has('replace')?'replace':'standard';
}
const chosen:any[]=useMemo(()=>currentOrders.filter((o:any)=>selectedIds.has(o.id)),[currentOrders,selectedIds]);
async function persistImport(file:File,orders:any[],template?:OrderImportTemplate){
if(serverStopRef.current)return;
if(page==='Production Materials'){
if(template){const next={...ws,importTemplates:[...(ws.importTemplates||[]).filter((t:any)=>t.signature!==template.signature),template]};if(!await save(next,'Saved PO import layout'))throw Error('Import layout could not be saved. Retry after resolving the save error.');}
setTempOrders(orders);
}else{
if(saveRunning.current||reuseRunning.current)throw Error('Another save is in progress. Retry after it finishes.');saveRunning.current=true;++loadSequence.current;
try{const original=await upload(file);const j=await request('/api/workspace',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,revision:revisionRef.current,monthId:month.id,operation:'import',orders,file:original,...(template?{template}:{})})});
const normalized=shareUnchanged(orders,j.orders),id=month.id;
setWs((current:any)=>({...current,...(template?{importTemplates:[...(current.importTemplates||[]).filter((t:any)=>t.signature!==template.signature),template]}:{}),months:current.months.map((m:any)=>m.id===id?{...m,orders:normalized,settings:shareUnchanged(m.settings,j.settings),controlCleared:false,importRevision:j.importRevision,imports:[...(m.imports||[]),j.importRecord]}:m)}));revisionRef.current=j.revision;setRevision(j.revision);
}finally{saveRunning.current=false;}
}
setSelected([]);setFilter({});toast.success(`${orders.length} POs imported`);setImportSession(null);
}
async function importFile(file:File){
if(actionLock.current||saveRunning.current||serverStopRef.current)return;
actionLock.current=true;setBusy(true);
try{
let orders:any[],attemptedMapping:any;
try{const {importOrders}=await import('@/lib/excel');const saved=await savedImportMapping(file,company,ws.importTemplates||[]);attemptedMapping=saved?.mapping;orders=await importOrders(file,company,[activeProfile(month,ws)],saved?.mapping);}
catch(e:any){setImportSession({file,company,monthId:month.id,page,profile:structuredClone(activeProfile(month,ws)),mapping:attemptedMapping,error:e.message});return;}
await persistImport(file,orders);
}catch(e:any){if(e.message!=='STOP')setError(e.message);}finally{actionLock.current=false;setBusy(false);}
}
async function confirmMappedImport(orders:any[],template?:OrderImportTemplate){
if(!importSession||importSession.company!==company||importSession.monthId!==month.id||importSession.page!==page)throw Error('Import destination changed. Select the file again.');
if(actionLock.current||saveRunning.current)throw Error('Another action is in progress. Wait and retry.');
if(serverStopRef.current)return;
actionLock.current=true;setBusy(true);try{await persistImport(importSession.file,orders,template);}finally{actionLock.current=false;setBusy(false);}
}
function copySettingsFromMonth(){const source=(ws.months||[]).find((m:any)=>m.id===copySource&&m.id!==month.id);const apply=()=>{try{const draft=copyMonthSettings(source,month,ws);setSettings(draft.settings);setSizeProfiles(draft.profiles);setProfileId(draft.profileId);setError('');toast.success(language==='VI'?'Đã sao chép. Kiểm tra và bấm Lưu tất cả.':'Settings copied. Review and click Save all.');}catch(e:any){setError(e.message);}};if(settingsDirty)ask(language==='VI'?'Thay các chỉnh sửa chưa lưu bằng setting của tháng nguồn?':'Replace unsaved changes with the source month settings?',apply);else apply();}
async function saveMonthlySettings(){
const updated=await editMonth({settings,profiles:sizeProfiles,profileId,orders:month.orders,settingsConfirmed:true},'Settings saved',true);
if(updated){
setSettings(updated.settings);
setSizeProfiles(updated.profiles||ws?.profiles||sizeProfiles);
setProfileId(updated.profileId||ws?.profiles?.[0]?.id||profileId);
}
}
async function toggleDefaultSettingsMonth(){
if(!month||!admin||locked)return;
if(settingsDirty){
setError(language==='VI'?'Hãy bấm Save all để lưu thay đổi setting của tháng này trước khi đặt làm mặc định.':'Click Save all to save this month’s settings before setting it as default.');
return;
}
const isCurrentDefault=ws.defaultSettingsMonthId===month.id;
const nextDefaultId=isCurrentDefault?'':month.id;
const actionLabel=isCurrentDefault?(language==='VI'?'Đã bỏ setting mặc định':'Cleared default settings month'):(language==='VI'?`Đã đặt ${month.name} làm setting mặc định`:`Set ${month.name} as default settings`);
await patchWorkspace('default-settings-month',{defaultSettingsMonthId:nextDefaultId},actionLabel,(cur:any,res:any)=>({...cur,defaultSettingsMonthId:res.defaultSettingsMonthId}));
}
function BufferEditor(){return <><div className="buffer-grid">{[['size','Size Label'],['label','Other Label'],['card','Card'],['wrapping','Wrapping Paper'],['stuffing','Stuffing Paper'],['outer','Outer Carton'],['empty','Empty Box'],['inner','Inner Box']].map(([k,l])=><label className="buffer-box" key={k}>{l} buffer (%)<input type="number" min="0" disabled={!admin} value={settings?.buffer[k]??''} onChange={e=>setSettings({...settings,buffer:{...settings.buffer,[k]:e.target.value}})}/></label>)}</div><MaterialBufferSettings settings={settings} items={items} month={month} admin={admin} vi={language==='VI'} onChange={setSettings} renderCountryPicker={(props:any)=><Picker {...props}/>}/></>;}
async function generate(production=false){
if(itemsDirty){
throw Error(language==='VI'?'Master Data đang có thay đổi chưa lưu. Vui lòng vào Master Data bấm "Lưu tất cả" (Save all) trước khi xuất Excel để đảm bảo đồng bộ version.':'Master Data has unsaved changes. Please go to Master Data and click "Save all" before generating Excel so versions stay in sync.');
}
const candidateOrders=production?productionExportOrders(chosen,monthCalendar):purchaseRunOrders(month,selected,false,false);
const draftWs=itemsDirty?{...ws,items}:ws;
const draftMonth=settingsDirty?{...month,settings,profiles:sizeProfiles,profileId}:month;
const unresolved=unresolvedMaterialVersions(draftWs,draftMonth,candidateOrders);
if(unresolved.length){setUnresolvedVersions(unresolved);return;}
const orders=production?candidateOrders:purchaseRunOrders(month,selected,!!settingsDirty,itemsDirty);
const result=calculate(draftWs,draftMonth,orders,!production);
const syncMismatches=findVersionSyncMismatches(draftWs.items||[],draftMonth.id,result);
if(syncMismatches.length){
setVersionSyncErrors(syncMismatches);
return;
}
const name=production?productionFilename(result.orders,company,monthCalendar):`Sub_material_${company}_${month.id}_v${month.versions.length+1}.xlsx`;
const exportSheets=production?undefined:(draftMonth.settings.exportSheets||exportSheetNames);
if(exportSheets&&!exportSheets.length)throw Error(language==='VI'?'Chọn ít nhất một sheet Excel trong Monthly settings.':'Select at least one Excel sheet in Monthly settings.');
const {exportWorkbook}=await import('@/lib/excel');
const data=await exportWorkbook(result,company,production,undefined,exportSheets);
if(!production){
const blob=await upload(new File([data as any],name,{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
const version={...blob,id:uuid(),fileId:blob.id,name,created:new Date().toISOString(),actor:user.email,orders:structuredClone(result.orders),result,exportSheets:structuredClone(exportSheets),settings:linkedSettings(draftMonth.settings,activeProfile(draftMonth,draftWs)),items:structuredClone(draftWs.items)};
const state=generateState(month,version);
if(!await editMonth({latest:structuredClone(result.orders),versions:[...month.versions,version],latestVersion:version.id,...state},`Generated ${name}`))return;
setSelected([]);setTab('files');return;
}
download(data,name);await logDownload(name);
}
async function exportPoProduction(orders:any[],sourceMonth:any){
if(!orders.length)throw Error(language==='VI'?'Không có PO để xuất.':'No POs to export.');
if(itemsDirty){
throw Error(language==='VI'?'Master Data đang có thay đổi chưa lưu. Vui lòng vào Master Data bấm "Lưu tất cả" (Save all) trước khi xuất Excel.':'Master Data has unsaved changes. Please go to Master Data and click "Save all" before exporting Excel.');
}
const result=calculate(ws,sourceMonth,productionExportOrders(orders,monthExgoCalendar(sourceMonth,ws)),false);
const syncMismatches=findVersionSyncMismatches(ws.items||[],sourceMonth.id,result);
if(syncMismatches.length){
setVersionSyncErrors(syncMismatches);
return;
}
const name=productionFilename(result.orders,company,monthExgoCalendar(sourceMonth,ws));
const {exportWorkbook}=await import('@/lib/excel');
const data=await exportWorkbook(result,company,true);
download(data,name);await logDownload(name);
}
async function exportNoticesSubMaterial(entries:{month:any;order:any}[]){
if(!entries.length){
throw Error(language==='VI'?'Không có PO để xuất.':'No POs to export.');
}
if(itemsDirty){
throw Error(language==='VI'?'Master Data đang có thay đổi chưa lưu. Vui lòng vào Master Data bấm "Lưu tất cả" (Save all) trước khi xuất Excel.':'Master Data has unsaved changes. Please go to Master Data and click "Save all" before exporting Excel.');
}
const allOrders:any[]=[];
const seen=new Set<string>();
let baseMonth:any=null;
for(const {month:m,order:o} of entries){
if(!m||!o)continue;
if(!baseMonth)baseMonth=m;
const key=`${m.id}|${o.id}`;
if(seen.has(key))continue;
seen.add(key);
allOrders.push({...o,id:o.id||key});
}
if(!allOrders.length||!baseMonth){
throw Error(language==='VI'?'Không có PO hợp lệ để xuất.':'No valid POs to export.');
}
const result=calculate(ws,baseMonth,allOrders,true);
const syncMismatches=findVersionSyncMismatches(ws.items||[],baseMonth.id,result);
if(syncMismatches.length){
setVersionSyncErrors(syncMismatches);
return;
}
const exportSheets=baseMonth.settings?.exportSheets||exportSheetNames;
const name=`Sub_material_${company}_notices_${allOrders.length}POs.xlsx`;
const {exportWorkbook}=await import('@/lib/excel');
const data=await exportWorkbook(result,company,false,undefined,exportSheets);
download(data,name);
await logDownload(name);
}
async function logDownload(filename:string){try{await request('/api/history',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,filename})});historyCache.current.clear();}catch{}}
function poInfo(orders:any[],m=month,fromSearch=false){const v=m.versions.find((a:any)=>a.id===m.latestVersion);const published=v&&orders.every(o=>v.orders.some((a:any)=>a.id===o.id));const result=published&&v.result?v.result:calculate(ws,m,orders,true);setDialog({type:'po',fromSearch,orders,m,ws,result:detailResult(result,published?v.orders.filter((o:any)=>orders.some((a:any)=>a.id===o.id)):orders,m,ws),version:published?v:null,versionNumber:published?m.versions.indexOf(v)+1:0,isLatest:true,monthNotices:fromSearch?cleanPoNotices.filter((n:any)=>orders.some((o:any)=>noticeKey(n.sourceMonthId,n.poId)===noticeKey(m.id,o.id))):[]});}
function jumpMissing(m:any){setPage('Master Data');setCountry(m.country);setHighlight(m.country+'|'+m.no);setOpen({...open,country:true,countryDetails:true});setTimeout(()=>document.getElementById('item-'+m.country+'-'+m.no)?.scrollIntoView({behavior:'smooth',block:'center'}),100);setTimeout(()=>setHighlight(''),4000);}
function removeSize(index:number){const nextProfile={...profile,sizes:profile.sizes.filter((_:any,i:number)=>i!==index)};if(profile.id===(month.profileId||(month.profiles||ws.profiles)[0].id))alignOrders(month.orders||[],nextProfile);const nextSettings=linkedSettings(settings,nextProfile);setSizeProfiles(sizeProfiles.map((p:any)=>p.id===profile.id?nextProfile:p));setSettings(nextSettings);}
function setItem(id:string,key:string,value:any){setItems(current=>current.map((a:any)=>a.id===id?{...a,[key]:value,...(['description','item_code'].includes(key)?{versions:a.versions.map((v:any,i:number)=>(a.displayVersion?v.id===a.displayVersion:i===0)?{...v,[key]:value}:v)}:{})}:a));}
function setVersion(itemId:string,id:string,changes:any){setItems(current=>current.map((m:any)=>m.id===itemId?{...m,versions:m.versions.map((v:any)=>v.id===id?{...v,...changes}:v)}:m));}
async function savePoMonthNotices(changes:any[]){
if(loadedCompany!==company||actionLock.current||saveRunning.current||reuseRunning.current)throw Error(language==='VI'?'Đang xử lý thay đổi khác. Vui lòng thử lại.':'Another action is in progress. Please retry.');
if(serverStopRef.current)return;
saveRunning.current=true;++loadSequence.current;setBusy(true);
try{const j=await request('/api/workspace',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,revision:revisionRef.current,operation:'po-month-notices',changes})});setWs((current:any)=>({...current,poMonthNotices:j.notes}));revisionRef.current=j.revision;setRevision(j.revision);historyCache.current.clear();toast.success(language==='VI'?'Đã lưu thông báo tháng PO':'PO month notice saved');}
finally{saveRunning.current=false;setBusy(false);}
}
async function saveEmptyBoxCode(code:string){
if(loadedCompany!==company||actionLock.current||saveRunning.current||reuseRunning.current||serverStopRef.current)return;
saveRunning.current=true;++loadSequence.current;
try{
try{
const j=await request('/api/workspace',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,revision:revisionRef.current,operation:'extra-label-empty-box',emptyBoxCode:code})});
setWs((current:any)=>current?{...current,extraLabelEmptyBoxCode:j.emptyBoxCode??code}:current);
revisionRef.current=j.revision;setRevision(j.revision);
return;
}catch(patchErr:any){
if(!/unsupported|invalid|operation/i.test(String(patchErr?.message||'')))throw patchErr;
}
const next={...ws,extraLabelEmptyBoxCode:code};
const j=await request('/api/workspace',{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,data:next,revision:revisionRef.current,action:'Saved Empty Box Item Code'})});
setWs((current:any)=>current?{...current,extraLabelEmptyBoxCode:j.data?.extraLabelEmptyBoxCode??code}:current);
revisionRef.current=j.revision;setRevision(j.revision);
}finally{saveRunning.current=false;}
}
async function saveQuantityBasis(nextItems:any[]){
if(serverStopRef.current)return false;
if(saveRunning.current||reuseRunning.current)throw Error(language==='VI'?'Đang lưu thay đổi khác. Hãy thử lại sau.':'Another save is in progress. Retry after it finishes.');
const draft=new Map<string,any>(items.map(m=>[m.id,m]));
const changes=nextItems.filter(m=>{
const old=draft.get(m.id)||m;
return isCartonLabel(m)!==isCartonLabel(old)||!!m.perSkuImage!==!!old.perSkuImage;
}).map(m=>({id:m.id,quantityBasis:m.quantityBasis,perSkuImage:!!m.perSkuImage}));
if(!changes.length)return true;
if(changes.some(c=>!ws.items.some((m:any)=>m.id===c.id)))throw Error(language==='VI'?'Hãy Save all NO. mới trước khi đổi thiết lập.':'Save the new NO. with Save all before changing its settings.');
saveRunning.current=true;++loadSequence.current;setBusy(true);
try{
const j=await request('/api/workspace',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,revision:revisionRef.current,operation:'quantity-basis',changes})});
const saved=new Map<string,any>(j.basis.map((c:any)=>[c.id,c]));
const merge=(rows:any[])=>rows.map(m=>saved.has(m.id)?{...m,quantityBasis:saved.get(m.id).quantityBasis,perSkuImage:!!saved.get(m.id).perSkuImage}:m);
const nextWsItems=merge(ws.items);
setWs((current:any)=>({...current,items:nextWsItems}));setItems(current=>itemsDirty?merge(current):nextWsItems);revisionRef.current=j.revision;setRevision(j.revision);historyCache.current.clear();toast.success(language==='VI'?'Đã lưu cơ sở tính & hình SKU':'Saved calculation basis & SKU image settings');return true;
}finally{saveRunning.current=false;setBusy(false);}
}
async function saveImageCoverage(itemId:string,versionId:string,imageId:string,months:string[],poIds:string[],action='Country saved'){
if(loadedCompany!==company){setError(language==='VI'?'Workspace chưa tải xong. Hãy tải lại trước khi lưu.':'Workspace not ready. Reload before saving.');return false;}
if(serverStopRef.current)return false;
if(saveRunning.current||reuseRunning.current){setError(language==='VI'?'Đang lưu thay đổi khác. Hãy đợi hoàn tất rồi thử lại.':'Another save is in progress. Wait for it to finish and retry.');return false;}
saveRunning.current=true;++loadSequence.current;setBusy(true);
try{
const j=await request('/api/workspace',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,revision:revisionRef.current,operation:'image-coverage',itemId,versionId,imageId,months,poIds,action})});
const changedMap=new Map<string,any>((j.changedItems||[]).map((m:any)=>[m.id,m]));
const mergeItems=(rows:any[])=>rows.map((m:any)=>changedMap.has(m.id)?shareUnchanged(m,changedMap.get(m.id)):m);
const nextWsItems=mergeItems(ws.items);
setWs((current:any)=>({...current,items:nextWsItems}));
setItems(current=>itemsDirty?mergeItems(current):nextWsItems);
revisionRef.current=j.revision;setRevision(j.revision);
toast.success(t(action));
return true;
}catch(e:any){if(e.message!=='STOP')setError(e.message);return false;}
finally{saveRunning.current=false;setBusy(false);}
}
async function saveItemsPatch(nextItems:any[],action='Country saved',draftItems?:any[]){
if(loadedCompany!==company){setError(language==='VI'?'Workspace chưa tải xong. Hãy tải lại trước khi lưu.':'Workspace not ready. Reload before saving.');return false;}
if(serverStopRef.current)return false;
if(saveRunning.current||reuseRunning.current){setError(language==='VI'?'Đang lưu thay đổi khác. Hãy đợi hoàn tất rồi thử lại.':'Another save is in progress. Wait for it to finish and retry.');return false;}
saveRunning.current=true;const previousItems=ws.items;++loadSequence.current;setBusy(true);
try{
const j=await request('/api/workspace',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,revision:revisionRef.current,operation:'items',items:nextItems,action})});
const storedItems=shareUnchanged(previousItems,j.items);
setWs((current:any)=>({...current,items:storedItems}));
revisionRef.current=j.revision;setRevision(j.revision);
setItems(current=>draftItems?shareUnchanged(current,rebaseMasterDraft(previousItems,draftItems,storedItems)):storedItems);
if(!storedItems.some((a:any)=>a.destination===country))setCountry('STANDARD');
toast.success(t(action));
return true;
}catch(e:any){if(e.message!=='STOP')setError(e.message);return false;}
finally{saveRunning.current=false;setBusy(false);}
}
async function saveItems(nextItems=items){validateStandardAdditions(ws.items,nextItems);return saveItemsPatch(syncStandard(ws.items,nextItems),'Country saved');}
async function saveItemApplication(nextItems:any[],action='Country saved'){const savedItems=automaticMasterChanges(ws.items,items,nextItems);return saveItemsPatch(syncStandard(ws.items,savedItems),action,nextItems);}
function saveReuse(itemId:string,versionId:string,updated:any){if((actionLock.current||saveRunning.current)&&!reuseRunning.current)return;const savedItems=wsRef.current?.items||[];const parent=savedItems.find((a:any)=>a.id===itemId);const version=parent?.versions.find((v:any)=>v.id===versionId);const source=parent?.destination!=='STANDARD'&&version?standardImageVersion(savedItems,version):undefined;if(source){const standard=savedItems.find((a:any)=>a.destination==='STANDARD'&&a.versions.some((v:any)=>v.id===source.id));if(standard){itemId=standard.id;versionId=source.id;}}const stored=wsRef.current?.items.find((a:any)=>a.id===itemId)?.versions.find((v:any)=>v.id===versionId)?.images.find((im:any)=>im.id===updated.id);if(!stored){setError(language==='VI'?'Hãy Save all No. hoặc version mới trước khi chọn Reuse.':'Save the new No. or version before selecting Reuse.');return;}setItems(current=>syncStandardImages(current.map(a=>a.id===itemId?{...a,versions:a.versions.map((v:any)=>v.id===versionId?{...v,images:v.images.map((im:any)=>im.id===updated.id?{...im,conditions:updated.conditions,reuse:updated.reuse}:im)}:v)}:a)));reusePending.current.set(itemId+'|'+versionId+'|'+updated.id,{itemId,versionId,imageId:updated.id,conditions:updated.conditions,reuse:updated.reuse});clearTimeout(reuseTimer.current);reuseTimer.current=setTimeout(()=>{void flushReuse();},1500);}
async function flushReuse(){if(reuseRunning.current)return;if(serverStopRef.current){clearTimeout(reuseTimer.current);reuseTimer.current=setTimeout(()=>{void flushReuse();},2000);return;}reuseRunning.current=true;actionLock.current=true;setReuseSaving(true);try{while(reusePending.current.size){if(serverStopRef.current)break;const changes=[...reusePending.current.values()];reusePending.current.clear();const base=wsRef.current;++loadSequence.current;const j=await request('/api/workspace',{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,revision:revisionRef.current,operation:'reuse',changes})});const storedItems=shareUnchanged(base.items,j.items);const stored={...base,items:storedItems};wsRef.current=stored;revisionRef.current=j.revision;setWs((current:any)=>({...current,items:storedItems}));setRevision(j.revision);setItems(current=>shareUnchanged(current,rebaseMasterDraft(base.items,current,storedItems)));}}catch(e:any){reusePending.current.clear();setItems(current=>syncStandardImages(restoreSavedReuse(wsRef.current.items,current)));if(e.message!=='STOP')setError(e.message);}finally{reuseRunning.current=false;actionLock.current=false;setReuseSaving(false);}}
async function saveImageGroupNote(itemId:string,note:string){
if(actionLock.current||saveRunning.current||reuseRunning.current)throw Error(language==='VI'?'Đang lưu thay đổi khác. Hãy thử lại sau.':'Another save is in progress. Please retry.');
if(serverStopRef.current)return false;
const next=structuredClone(ws.items),item=next.find((m:any)=>m.id===itemId);
if(!item)throw Error('Save the new NO. first.');item.imageNote=note;
return saveItemsPatch(next,'Image note saved',items);
}
async function saveImageNote(itemId:string,versionId:string,imageId:string,note:string){
if(actionLock.current||saveRunning.current||reuseRunning.current)throw Error(language==='VI'?'Đang lưu thay đổi khác. Hãy thử lại sau.':'Another save is in progress. Please retry.');
if(serverStopRef.current)return false;
const item=ws.items.find((m:any)=>m.id===itemId),version=item?.versions.find((v:any)=>v.id===versionId);
const source=item?.destination!=='STANDARD'&&version?standardImageVersion(ws.items,version):undefined;
if(source){const parent=ws.items.find((m:any)=>m.destination==='STANDARD'&&m.versions.some((v:any)=>v.id===source.id));itemId=parent.id;versionId=source.id;}
const next=structuredClone(items),image=next.find((m:any)=>m.id===itemId)?.versions.find((v:any)=>v.id===versionId)?.images.find((im:any)=>im.id===imageId);
if(!image)throw Error(language==='VI'?'Không tìm thấy hình. Hãy tải lại dữ liệu.':'Image unavailable. Reload the workspace.');
image.note=note;return saveItemApplication(next,'Image note saved');
}
function chooseCoverage(item:any,version:any,image:any=null,defaultMonth=''){
const existingPoIds=Array.isArray(image?.poIds)?[...image.poIds]:[];
const perSku=image?isPerSkuImage(items,item.destination,item.list_no,version.item_code):false;
const initialMonths=image&&image.months?.length?[...image.months]:(image&&defaultMonth?[defaultMonth]:[...(image?image.months:version.months)]);
setDialog({
type:'coverage',
itemId:item.id,
versionId:version.id,
imageId:image?.id,
imageName:image?.name,
months:initialMonths,
poScope:existingPoIds.length||perSku?'specific':'all',
poIds:existingPoIds,
poSearch:'',
showAllCountries:false,
all:image?false:!!version.all&&(ws.months||[]).every((m:any)=>version.months.includes(m.id))
});
}
async function applyCoverage(){
const d={...dialog,months:dialog.all&&!dialog.imageId?(ws.months||[]).map((m:any)=>m.id):dialog.months};
const m=items.find((a:any)=>a.id===d.itemId),v=m.versions.find((a:any)=>a.id===d.versionId);
if(d.imageId){
validateImageMonths(d.months,language);
if(m.versions.length>1&&d.months.some((id:string)=>!v.months.includes(id)))throw Error(language==='VI'?'Hãy chọn tháng cho version trước.':'Select version months first');
const activeMonth=d.months[0]||'';
const perSku=isPerSkuImage(items,m.destination,m.list_no,v.item_code);
const scope=perSku?'specific':d.poScope;
const targetPoIds=activeMonth&&scope==='specific'?[...new Set<string>(d.poIds||[])]:[];
if(activeMonth&&scope==='specific'&&!targetPoIds.length)throw Error(language==='VI'?'Vui lòng chọn ít nhất một SKU / PO cho hình này.':'Select at least one SKU / PO for this image.');
if(await saveImageCoverage(d.itemId,d.versionId,d.imageId,d.months,targetPoIds))setDialog(null);
return;
}
const next=structuredClone(items);
const nm=next.find((a:any)=>a.id===d.itemId),nv=nm.versions.find((a:any)=>a.id===d.versionId);
validateVersionMonths(nm,nv.id,d.months,ws.months||[],language);
nv.months=d.months;
nv.all=!!d.all;
for(const im of nv.images)if(nm.versions.length>1){
im.months=im.months.filter((id:string)=>nv.months.includes(id));
if(!im.months.length)im.poIds=[];
}
if(await saveItemApplication(next))setDialog(null);
}
function Changes(){return <div className="change-strip">{t('Latest generated-file changes')}<div className="change-grid">{['Unchanged','New','Updated','Cancelled'].map(status=>{const rows=(status==='Cancelled'?month.cancelled:month.changes)?.filter((c:any)=>c.status===status)||[];return <Popover key={status}><PopoverTrigger asChild><button type="button" className={'change-trigger status-'+status}><span>{t(status)} <b className="change-count">{rows.length}</b></span><ChevronDown size={16}/></button></PopoverTrigger><PopoverContent className={'change-popover status-'+status} align="start" side="bottom" sideOffset={6} collisionPadding={12} onOpenAutoFocus={e=>e.preventDefault()}><div className="change-po-list">{rows.length?rows.map((c:any)=><div className="change-po" key={c.po.id}>{c.po.factoryPo||c.po.onPo}{c.updatedCount?' · '+c.updatedCount:''}<small><CountryLabel value={c.po.country}/></small></div>):<p className="change-empty">{language==='VI'?'Không có PO':'No POs'}</p>}</div></PopoverContent></Popover>})}</div></div>;}
function countryTone(c:string){return countryMaterialTone(items,c);}
function imageNameWarning(im:any){const issue=imageNameIssue(im,ws.months||[]);return issue==='format'?(language==='VI'?'Tên hình cần dạng YY_Mmm_… hoặc RR_YY_Mmm_… (ví dụ 26_Sep_STD_Label.png).':'Use YY_Mmm_… or RR_YY_Mmm_… (e.g. 26_Sep_STD_Label.png).'):issue==='month'?(language==='VI'?'Tháng/năm trong tên hình không khớp tháng áp dụng.':'Filename month/year does not match the applied months.'):'';}function POtable(){return <><div className="toolbar"><span>{t('Total POs')}: {controls.filter((o:any)=>!o.previousOnly).length} · {t('Selected POs')}: {selected.length} · {t('Visible POs')}: {visible.length}</span><div className="row"><button onClick={()=>setSelected(current=>[...new Set([...current,...visible.filter(o=>!o.previousOnly).map(o=>o.id)])])}>{t('Select all shown')}</button><button onClick={()=>setSelected(current=>current.filter(id=>!visible.some(o=>o.id===id)))}>{t('Unselect all shown')}</button><button onClick={()=>setFilter({})}>{t('Clear Data').replace('Data','Filter')}</button></div></div><div className="po-scroll full-po-list"><Table><colgroup>{[3,11,12,11,10,8,10,9,9,9,8].map((width,i)=><col key={i} style={{width:width+'%'}}/>)}</colgroup><TableHeader><TableRow><TableHead><div className="po-column-heading po-select-heading">✓</div><div className="po-filter-space" aria-hidden="true"/></TableHead>{columns.map(([key,label])=><TableHead key={key}><div className="po-column-heading">{label}</div><ColumnFilter label={label} values={filterOptions[key]} numeric={key==='total'} selected={filter[key]||[]} language={language} display={value=>key==='status'?t(value):key==='exgo'?exgoLabel(value,monthCalendar):key==='total'?Number(value).toLocaleString():value} renderValue={key==='country'?(value=><CountryLabel value={value}/>):undefined} onChange={values=>setFilter((current:any)=>({...current,[key]:values}))}/></TableHead>)}</TableRow></TableHeader><TableBody>{!visible.length&&<TableRow><TableCell colSpan={columns.length+1} className="po-empty-result">{language==='VI'?'Không có PO phù hợp với bộ lọc.':'No POs match the filters.'}</TableCell></TableRow>}{visible.map((o:any)=><TableRow key={o.id} className={o.previousOnly?'muted-row':'selectable-po-row'} data-selected={selectedIds.has(o.id)} onClick={e=>{if(o.previousOnly||(e.target as HTMLElement).closest('button,a,input,[role=checkbox]'))return;setSelected(current=>current.includes(o.id)?current.filter(id=>id!==o.id):[...current,o.id]);}}><TableCell><Checkbox aria-label={'Select '+o.onPo} checked={selectedIds.has(o.id)} disabled={o.previousOnly} onCheckedChange={c=>setSelected(current=>c?(current.includes(o.id)?current:[...current,o.id]):current.filter(a=>a!==o.id))}/></TableCell>{columns.map(([k])=><TableCell key={k}>{k==='total'?(o.total??0).toLocaleString():k==='status'?<span className={'badge status-'+poStatus(o)}>{t(poStatus(o))}{poStatus(o)==='Updated'?' '+(month.updatedCounts?.[o.id]||1):''}</span>:k==='onPo'?<b className="po-number">{o[k]}</b>:k==='country'?<CountryLabel value={o[k]}/>:k==='exgo'?exgoLabel(o[k]||'—',monthCalendar):o[k]||'—'}</TableCell>)}</TableRow>)}</TableBody>{runTotal.count>0&&<tfoot className="po-qty-footer"><TableRow><TableCell colSpan={columns.length}>TOTAL QTY <small>{language==='VI'?'(đã chạy Excel)':'(generated Excel)'}</small></TableCell><TableCell>{runTotal.total.toLocaleString()}</TableCell></TableRow></tfoot>}</Table></div></>;}
const countries=useMemo(()=>[...new Set(items.map(m=>m.destination))].sort((a,b)=>a==='STANDARD'?-1:b==='STANDARD'?1:a.localeCompare(b)),[items]);
const {monthBufferColumns,monthOptions}=useMemo(()=>{
if(!ws?.months)return {monthBufferColumns:[],monthOptions:[]};
const rows=sortMonths<any>(ws.months||[]).map((m:any)=>({month:m,groups:purchaseBufferSummary(m.settings,ws.items||[],m)}));
const cols:{key:string;label:string;custom:boolean}[]=[];
for(const key of ['size','label','card','wrapping','stuffing','outer','empty','inner']){
const all=rows.flatMap(r=>r.groups.filter(g=>g.key===key));
if(!all.length)continue;
cols.push({key,label:all[0].label,custom:false});
const custom=new Map<string,{country:string;no:number}>();
for(const group of all)for(const c of group.custom)custom.set(JSON.stringify([c.country,c.no]),{country:c.country,no:c.no});
for(const [id,c] of [...custom].sort((a,b)=>a[1].country.localeCompare(b[1].country)||a[1].no-b[1].no))cols.push({key:key+'|'+id,label:c.country+' · No.'+c.no,custom:true});
}
const opts=rows.map(({month:m,groups})=>{
const values=new Map<string,number>();
for(const g of groups){values.set(g.key,g.value);for(const c of g.custom)values.set(g.key+'|'+JSON.stringify([c.country,c.no]),c.value);}
const isDefault=ws.defaultSettingsMonthId===m.id;
const displayName=isDefault?`${m.name} ★`:m.name;
return {value:m.id,label:displayName,selectedLabel:displayName,status:m.status,show:m.show,detail:{status:m.status==='Cancelled'&&language==='VI'?'Đã hủy':t(m.status),visibility:t(m.show?'Show':'Hide'),bufferWidths:cols.map(c=>c.custom?'220px':'135px').join(' '),bufferCells:cols.map(c=>values.has(c.key)?{label:c.label,value:values.get(c.key)}:null)}};
});
return {monthBufferColumns:cols,monthOptions:opts};
},[ws?.months,ws?.items,ws?.defaultSettingsMonthId,language]);
const panelContextValue=useMemo(()=>({open,setOpen,t:(s:string)=>language==='VI'?vi[s]||s:s}),[open,language]);
if(!signedIn)return <div className="signin"><Boxes size={48}/><h1>Packing & Labelling</h1><p>WSV · CTC</p><a className="button primary" href="/cdn-cgi/access/logout" target="_top">Sign in with Google</a></div>;
if(!ws)return <div id="pls-workspace-loading" className="signin"><Boxes size={48}/><h1>Packing & Labelling</h1>{error?<>{bootElapsed>0?<div style={{padding:'10px 24px',borderRadius:'999px',background:'#fef2f2',border:'2px solid #ef4444',color:'#991b1b',fontWeight:800,fontSize:'16px',letterSpacing:'0.1em'}}>STOP</div>:<p className="error">{error}</p>}<button disabled={busy||bootElapsed>0} onClick={()=>load()}>{language==='VI'?'Thử lại':'Retry'}</button><button disabled={busy||bootElapsed>0} onClick={()=>setCompany(company==='WSV'?'CTC':'WSV')}>{language==='VI'?'Mở ':'Open '}{company==='WSV'?'CTC':'WSV'}</button><a href="/cdn-cgi/access/logout">Sign out</a></>:<><p>{loadStatus||(language==='VI'?'Đang tải dữ liệu…':'Loading workspace…')}</p><div id="pls-boot-recovery" hidden><p id="pls-boot-message"/><button type="button" data-pls-reload>{language==='VI'?'Tải lại trang':'Reload page'}</button></div></>}</div>;
let settingIssue='';if(page==='Master Data'&&month&&settings&&profile){try{prepareMonthSettings({...month,settings,profiles:sizeProfiles,profileId},ws);}catch(e:any){settingIssue=e.message;}}
const locked=busy||!!serverStop;
return <CountryToneProvider items={ws.items}><PanelContext.Provider value={panelContextValue}><SidebarProvider><style>{REUSE_FIX_CSS}</style><Toaster position="top-right" richColors/>{serverStop&&<div role="alert" aria-live="assertive" onClick={e=>{e.preventDefault();e.stopPropagation();}} onMouseDown={e=>{e.preventDefault();e.stopPropagation();}} onPointerDown={e=>{e.preventDefault();e.stopPropagation();}} style={{position:'fixed',inset:0,zIndex:99999,background:'rgba(15,23,42,0.35)',display:'flex',alignItems:'center',justifyContent:'center',cursor:'not-allowed',pointerEvents:'all'}}><div style={{padding:'10px 24px',borderRadius:'999px',background:'#fef2f2',border:'2px solid #ef4444',color:'#991b1b',fontWeight:800,fontSize:'16px',letterSpacing:'0.1em',boxShadow:'0 10px 25px rgba(15,23,42,0.2)'}}>STOP</div></div>}{loadedCompany!==company&&<div className="busy-bar" role={error?'alert':'status'} aria-live="polite">{error?<div className="processing-card workspace-switch-error"><p>{error}</p><div className="row wrap"><button disabled={busy} onClick={()=>load()}>{language==='VI'?'Thử lại':'Retry'}</button><button disabled={busy} onClick={()=>switchCompany(loadedCompany)}>{language==='VI'?'Quay lại ':'Back to '}{loadedCompany}</button></div></div>:<div className="processing-card"><span className="processing-spinner" aria-hidden="true"/>{loadStatus||(language==='VI'?'Đang xử lý…':'Processing…')}</div>}</div>}<FullscreenButton language={language}/>{importSession&&<ImportMapping key={importSession.company+'|'+importSession.monthId+'|'+importSession.page} file={importSession.file} company={company} profile={importSession.profile} language={language} admin={admin} initialError={importSession.error} initialMapping={importSession.mapping} onClose={()=>setImportSession(null)} onConfirm={confirmMappedImport}/>}<div className="portal" inert={loadedCompany!==company||!!serverStop}><header className="topbar"><div className="topbar-start"><div className="brand"><Boxes/><span>Packing & Labelling</span></div><div className="company-switch">{['WSV','CTC'].map(c=><button key={c} disabled={locked} aria-pressed={company===c} className={company===c?'chosen':''} onClick={()=>switchCompany(c)}>{c}</button>)}{admin&&<button aria-label="Rename workspace" disabled={locked||loadedCompany!==company} onClick={()=>setDialog({type:'rename',name:ws.name})}><Pencil size={15}/></button>}</div></div><form className="search" onSubmit={e=>{e.preventDefault();search();}} onBlur={e=>{if(!e.currentTarget.contains(e.relatedTarget as Node))setSearchSuggestionsOpen(false);}} onKeyDown={e=>{if(e.key==='Escape')setSearchSuggestionsOpen(false);}}><input placeholder={t('Search processed PO across all months')} value={query} onFocus={()=>setSearchSuggestionsOpen(true)} onChange={e=>{setQuery(e.target.value);setSearchSuggestionsOpen(true);}} aria-expanded={searchSuggestionsOpen&&!!norm(query)} aria-controls="global-po-suggestions" autoComplete="off"/><button type="submit" aria-label={language==='VI'?'Tìm kiếm':'Search'}><Search size={19}/></button>{searchSuggestionsOpen&&!!norm(query)&&<div className="global-po-suggestions" id="global-po-suggestions"><div className="global-po-suggestions-heading">{language==='VI'?'PO phù hợp':'Matching POs'} · {searchMatches.length}</div>{!searchMatches.length?<div className="global-po-suggestions-empty">{t('No matching POs')}</div>:<div className="global-po-suggestions-list">{searchMatches.slice(0,100).map(({o,m}:any)=><button type="button" className="global-po-suggestion" key={m.id+'|'+o.id} onClick={()=>{setSearchSuggestionsOpen(false);poInfo([o],m,true);}}><span className="global-po-suggestion-primary">{o.factoryPo||o.onPo}<span>{o.onPo&&o.onPo!==o.factoryPo?o.onPo:'—'}</span></span><span className={"global-po-suggestion-country market-tone-"+(searchCountryTones.get(String(o.country||'').trim().toUpperCase())||'')} title={({replace:language==='VI'?'Thay thế':'Replace',extra:language==='VI'?'Bổ sung':'Extra',both:language==='VI'?'Thay thế và bổ sung':'Replace and extra'} as Record<string,string>)[searchCountryTones.get(String(o.country||'').trim().toUpperCase())||'']||'Standard'}>{o.country||'—'}</span><span className="global-po-suggestion-month">{m.name}{cleanPoNotices.filter((n:any)=>noticeKey(n.sourceMonthId,n.poId)===noticeKey(m.id,o.id)).map((n:any)=><strong key={n.poId}>{language==='VI'?'EXGO mới: ':'New EXGO: '}{n.newMonth}</strong>)}</span></button>)}</div>}{searchMatches.length>100&&<button type="submit" className="global-po-suggestions-more">{language==='VI'?'Xem tất cả kết quả':'View all results'} ({searchMatches.length})</button>}</div>}</form><div className="topbar-account"><button className="language" onClick={()=>setLanguage(language==='EN'?'VI':'EN')}><Globe size={16}/>{language}</button><div className="account">{user?.displayName}<small>{user?.email}</small></div><a href="/cdn-cgi/access/logout" title="Sign out">↪</a></div></header><Sidebar className="side"><SidebarContent><SidebarMenu>{[['Dashboard',LayoutDashboard],['Master Data',Database],['PO & Balance',ClipboardCheck],['General Information',FileImage],['Production Materials',Factory],['PP & Packing List',FileText],['User access',Users],...(user?.role==='owner'?[['Website backup',Archive]]:[])].filter(([name])=>admin||name!=='User access').map(([name,Icon]:any)=><SidebarMenuItem key={name} className="min-w-0"><SidebarMenuButton isActive={page===name} onClick={()=>navigate(name)} className="w-full min-w-0 overflow-hidden"><Icon size={18} className="shrink-0"/><span className="min-w-0 flex-1 truncate text-left">{t(name)}</span></SidebarMenuButton></SidebarMenuItem>)}</SidebarMenu><div className="role"><Shield size={18}/>{user?.role==='owner'?'Administrator':user?.role==='admin'?'Admin':'User'}</div></SidebarContent></Sidebar><main className="workspace"><div className="mobile-nav"><Picker value={page} onChange={navigate} options={['Dashboard','Master Data','PO & Balance','General Information','Production Materials','PP & Packing List',...(admin?['User access']:[]),...(user?.role==='owner'?['Website backup']:[])].map(v=>({value:v,label:t(v)}))}/></div>{page!=='PP & Packing List'&&<div className="page-heading" style={page==='PO & Balance'?{marginBottom:'8px'}:undefined}><div><h1>{t(page==='Dashboard'?'Monthly PO workspace':page==='Master Data'?'Master Data':page==='Production Materials'?'Production Material Usage':page)}</h1>{page!=='PO & Balance'&&<span className="company-badge">{ws.name}</span>}</div>{page==='Dashboard'&&admin&&<button className="primary" disabled={locked} onClick={()=>setDialog({type:'create',year:2026,month:11,slots:[{day:'',prefix:''}],exgoYear:monthCalendar.year,exgoMonth:monthCalendar.month})}><Plus size={16}/>{t('Create month')}</button>}</div>}{(reuseSaving||monthSaving)&&<div className="reuse-saving-status" role="status">{monthSaving?(language==='VI'?'Đang lưu Show/Hide…':'Saving month visibility…'):(language==='VI'?'Đang lưu Reuse…':'Saving Reuse…')}</div>}{busy&&loadedCompany===company&&<div className="busy-bar" role="status" aria-live="polite"><div className="processing-card"><span className="processing-spinner" aria-hidden="true"/>{language==='VI'?'Đang xử lý…':'Processing…'}</div></div>}
{page==='Dashboard'&&<>{!month?<div className="empty">{language==='VI'?'Tạo tháng để bắt đầu.':'Create a month to begin.'}</div>:<Tabs value={tab} onValueChange={setTab}><TabsList className="workspace-tabs"><TabsTrigger value="files">{t('Months & files')}</TabsTrigger><TabsTrigger value="control">{t('PO Control')}</TabsTrigger></TabsList><TabsContent value="files"><section className="panel month-card"><div className="panel-body"><div className="month-overview"><div><label>{t('Show month')}</label><div className="month-select-row"><Picker value={month.id} onChange={switchMonth} options={monthOptions}/>{admin&&<button className="danger" disabled={locked} onClick={()=>ask(t('Delete month'),()=>handleDeleteMonth(month.id))}>{t('Delete month')}</button>}</div><div className="row wrap mt"><label>{t('Month status')}</label>{admin?<Picker value={month.status} disabled={!admin||locked} onChange={v=>editMonth({status:v},'Month status updated')} options={['Active','Reroute','Cancelled'].map(v=>({value:v,label:v==='Cancelled'?(language==='VI'?'Đã hủy':'Cancelled'):t(v),tone:'month-'+v.toLowerCase(),disabled:v==='Reroute'&&month.versions.length<2}))}/>:<span className={'month-state state-'+month.status}>{t(month.status)}</span>}{admin&&<><button disabled={locked} onClick={()=>{const existing=getMonthExgoSlots(month).filter((s:any)=>Number.isInteger(Number(s.day))&&Number(s.day)>=1);setDialog({type:'prefix',slots:existing.length?existing.map((s:any)=>({day:s.day,prefix:s.prefix||''})):[{day:'',prefix:month.prefix||''}]});}}><Pencil size={14}/>{t('Edit date / prefix')}</button></>}</div></div><div className="metric"><small>POs available</small>{month.latest.length}</div><div className="metric"><small>Files published</small>{month.versions.length}</div><div className="metric"><small>Pending POs</small>{pendingPoCount}</div>{admin&&<Picker value={month.show?'Show':'Hide'} disabled={locked||!!monthSaving} onChange={v=>setMonthVisibility(v==='Show')} options={['Show','Hide'].map(v=>({value:v,label:t(v),tone:'visibility-'+v.toLowerCase()}))}/>}</div><BufferSummary settings={month.settings} items={ws.items} month={month}/></div>{latestVersionSyncIssues.length>0&&<div role="alert" style={{margin:'0 16px 16px',padding:'12px 14px',borderRadius:'10px',background:'#fef2f2',border:'1px solid #fca5a5',color:'#991b1b',display:'flex',flexDirection:'column',gap:'8px'}}><div className="row wrap" style={{gap:'8px',alignItems:'center'}}><AlertTriangle size={18}/>{language==='VI'?`Cảnh báo lệch version giữa Master Data và file Excel mới nhất (${latestVersionSyncIssues.length} mục)`:`Version mismatch between Master Data and latest Excel file (${latestVersionSyncIssues.length} item(s))`}</div><small style={{color:'#7f1d1d'}}>{language==='VI'?'Version áp dụng cho tháng này trong Master Data đang khác với mã vật tư đã xuất ra file Excel mới nhất. Hãy kiểm tra hoặc xuất lại file Excel để đồng bộ:':'The version applied to this month in Master Data differs from the item code exported in the latest Excel file. Review or regenerate the Excel file to sync:'}</small><div className="row wrap" style={{gap:'8px'}}>{latestVersionSyncIssues.map((issue:any)=><button type="button" key={`${issue.country}|${issue.no}|${issue.exportedCode}`} onClick={()=>jumpMissing({country:issue.country,no:issue.no})} style={{fontSize:'12px',padding:'5px 10px',borderRadius:'8px',background:'#ffffff',border:'1px solid #f87171',color:'#991b1b',fontWeight:600,cursor:'pointer'}}>{issue.country} · No.{issue.no}: Excel {issue.exportedCode} ≠ Master {issue.expectedCode}</button>)}</div></div>}{missing.length>0&&<div className="missing"><div className="row spread wrap missing-heading"><h3>{t('Missing Item Images')} ({missingGroups.length})</h3><div className="missing-legend"><span><i className="latest-dot"/>{language==='VI'?'File mới nhất':'Latest file'}</span><span><i className="previous-dot"/>{language==='VI'?'File trước đó':'Previous files'}</span></div></div><div className="row wrap">{missingGroups.map(group=>(group.rows.length===1||items.some(s=>s.destination==='STANDARD'&&s.versions.some((v:any)=>norm(v.item_code)===norm(group.code))))?<button key={norm(group.code)} title={group.rows[0].country+' · No.'+group.rows[0].no+(group.perSku&&group.missingCount>0?` (${group.missingCount} SKU)`:'')} className={'missing-code missing-type-'+missingItemTone(group)} onClick={()=>jumpMissing((()=>{const s=items.find(s=>s.destination==='STANDARD'&&s.versions.some((v:any)=>norm(v.item_code)===norm(group.code)));return s?{country:'STANDARD',no:s.list_no}:group.rows[0];})())}><i className={group.newest?'latest-dot':'previous-dot'} aria-hidden="true"/>{group.code}{group.perSku&&group.missingCount>0?` (${group.missingCount})`:''}</button>:<Popover key={norm(group.code)} modal={false}><PopoverTrigger asChild><button className={'missing-code missing-type-'+missingItemTone(group)} title={group.rows.map((m:any)=>m.country+' · No.'+m.no+(group.perSku&&group.missingCount>0?` (${group.missingCount})`:'')).join(', ')}><i className={group.newest?'latest-dot':'previous-dot'} aria-hidden="true"/>{group.code}{group.perSku&&group.missingCount>0?` (${group.missingCount})`:''}</button></PopoverTrigger><PopoverContent className="missing-country-menu" align="start">{group.code}<small>{language==='VI'?'Chọn quốc gia cần bổ sung hình':'Choose the country to add an image'}</small>{group.rows.map((m:any)=><button key={m.country+'|'+m.no} className={'missing-country-choice '+(m.newest?'newest-missing':'old-missing')} onClick={()=>jumpMissing(m)}>{m.country} · No.{m.no}{group.perSku&&group.missingCount>0?` (${group.missingCount})`:''}<span>{m.newest?t('Latest'):t('Previous version')}</span></button>)}</PopoverContent></Popover>)}</div></div>}<ProcessedPoPanel onExportProduction={exportPoProduction} key={company+'|'+month.id+'|'+month.latestVersion} month={month} ws={cleanWs} company={company} language={language} highlight={poHighlight} ppWorkspace={ppWorkspace} onImage={(im:any)=>setImageDialog({type:'image',image:im})}/></section>{Changes()}<section className="panel"><div className="version-list">{[...month.versions].reverse().map((v:any)=><div className="file-row" key={v.id}><Star size={21} fill={v.id===month.latestVersion?'#dce9ff':'none'}/><div className="file-title">{v.name}<span className="badge">{t(v.id===month.latestVersion?'Latest':'Previous version')}</span><small>{new Date(v.created).toLocaleString()} · {v.actor}</small>{v.historicalWarning&&<small className="error">{language==='VI'?(v.historicalWarning.includes('subtotal')?'File này có dòng tổng Excel bị nhập nhầm thành PO. Hãy nhập lại file PO gốc và xuất phiên bản mới trước khi sử dụng.':'File nhập ngoài không có snapshot lịch sử hình/version.'):v.historicalWarning}</small>}</div><a className="button" href={fileUrl(v.fileId)+'&download=1'} download={v.name} onClick={()=>{void logDownload(v.name);}}><Download size={15}/>{t('Download')}</a>{admin&&<>{v.id!==month.latestVersion&&<button disabled={locked} onClick={()=>editMonth({latestVersion:v.id,latest:v.orders,},'Latest version changed')}>{t('Set as latest')}</button>}<button className="danger" disabled={locked} onClick={()=>ask(t('Delete'),()=>{const vs=month.versions.filter((a:any)=>a.id!==v.id),last=v.id===month.latestVersion?vs.at(-1):vs.find((a:any)=>a.id===month.latestVersion);return editMonth({versions:vs,latestVersion:last?.id||'',latest:last?.orders||[],...(vs.length===0&&month.controlCleared?clearControl({...month,versions:[]}):{}),status:vs.length<2&&month.status==='Reroute'?'Active':month.status},'Deleted file version');})}><Trash2 size={15}/></button></>}</div>)}{!month.versions.length&&<div className="empty">No generated files yet. Select POs in PO Control and Generate Excel File.</div>}</div>{admin&&<div className="panel-body"><label className="upload-zone">{t('Upload new .xlsx version')}<input type="file" accept=".xlsx" disabled={locked} onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)act(async()=>{const {readExportVersion}=await import('@/lib/read-export');const v=await readExportVersion(f,company,ws,month);const blob=await upload(f);v.fileId=blob.id;v.name=f.name;v.created=new Date().toISOString();v.actor=user.email;await editMonth({versions:[...month.versions,v],latestVersion:v.id,latest:v.orders},'Uploaded Excel version');})();}}/></label></div>}</section></TabsContent><TabsContent value="control"><section className="panel"><div className="panel-body"><div className="row wrap"><Picker value={month.id} onChange={switchMonth} options={monthOptions}/>{admin&&<><label className="button primary"><Upload size={16}/>{t('Import')} {company}<input type="file" accept=".xlsx" disabled={locked} onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)void importFile(file);}}/></label><button className="danger" disabled={!selected.length||locked} onClick={()=>ask(t('Delete selected'),()=>editMonth({orders:month.orders.filter((o:any)=>!selectedIds.has(o.id))},'Deleted selected pending POs'))}>{t('Delete selected')}</button><button className="danger" disabled={locked} onClick={()=>ask(t('Clear Data'),()=>editMonth(clearControl(month),'Cleared pending PO data'))}>{t('Clear Data')}</button><button className="exgo-settings-button" disabled={locked} onClick={()=>setDialog({type:'exgo-calendar',year:monthCalendar.year||2026,month:monthCalendar.month||9,overrides:{...monthCalendar.overrides},targetMonths:[month.id]})}>{language==='VI'?'Chỉnh năm EXGO':'EXGO year settings'}</button><button className="orange" disabled={!chosen.length||locked} onClick={act(()=>generate())}>{t('Generate Excel File')}</button></>}<button className="export-usage" disabled={!chosen.length||locked} onClick={act(()=>generate(true))}><Download size={16}/>{t('Export Production Material Usage')}</button></div></div>{Changes()}{POtable()}</section></TabsContent></Tabs>}</>}
{(page==='PP & Packing List'||visitedPages['PP & Packing List'])&&<div hidden={page!=='PP & Packing List'}><Suspense fallback={<div className="empty">{language==='VI'?'Đang tải PP & Packing List…':'Loading PP & Packing List…'}</div>}><PPPackingWorkspace key={company} ppWorkspace={ppWorkspace} masterRows={ppMasterRows} onSavePPWorkspace={handleSavePPWorkspace} onRefreshWorkspace={()=>refreshWorkspaceSilent(company)} isAdmin={!!admin} language={language==='VI'?'VI':'EN'} hasUnsyncedLocalData={!!admin&&hasUnsyncedPp}/></Suspense></div>}
{(page==='PO & Balance'||visitedPages['PO & Balance'])&&<div hidden={page!=='PO & Balance'}><BalanceReview key={company+'|'+user.email} ws={ws} ppWorkspace={ppWorkspace} company={company} language={language} revision={revision} userEmail={user.email} admin={!!admin} onSaveRule={async(rule:any,columns:any)=>!!await patchWorkspace('balance-rule',{balanceReviewRule:rule,balanceReviewColumns:columns},'Updated balance review settings',(cur:any)=>({...cur,balanceReviewRule:rule,balanceReviewColumns:columns}))} onSaveNotice={savePoMonthNotices} onSaveEmptyBoxCode={saveEmptyBoxCode} onLogDownload={logDownload} onExportSubMaterial={exportNoticesSubMaterial}/></div>}
{page==='Production Materials'&&month&&<section className="panel"><div className="panel-body"><div className="row wrap production-actions"><div><label>{t('Settings month')}</label><Picker value={month?.id} onChange={switchMonth} options={monthOptions}/></div><label className="button"><Upload size={16}/>{t('Import PO file')}<input type="file" accept=".xlsx" disabled={locked} onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)void importFile(file);}}/></label><button className="export-usage" disabled={!chosen.length||locked} onClick={act(()=>generate(true))}><Download size={16}/>{t('Export Production Material Usage')}</button></div></div>{tempOrders.length?<><div className="panel-body row"><button disabled={!selected.length} onClick={()=>ask(t('Delete selected'),()=>{setTempOrders(tempOrders.filter(o=>!selectedIds.has(o.id)));setSelected([]);})}>{t('Delete selected')}</button></div>{POtable()}</>:<div className="empty">{language==='VI'?'Nhập file PO Excel để xem và chọn PO.':'Import a PO Excel file to review and select POs.'}</div>}</section>}
{page==='Master Data'&&month&&<><Block name="Monthly settings"><div className="row right wrap monthly-settings-toolbar"><Picker value={month?.id} onChange={switchMonth} options={monthOptions}/>{admin&&<><button type="button" disabled={locked} onClick={act(toggleDefaultSettingsMonth)} style={ws.defaultSettingsMonthId===month.id?{background:'#fef9c3',borderColor:'#eab308',color:'#854d0e',fontWeight:600}:undefined}><Star size={15} fill={ws.defaultSettingsMonthId===month.id?'#eab308':'none'}/>{ws.defaultSettingsMonthId===month.id?(language==='VI'?'Đang làm setting mặc định':'Default settings month'):(language==='VI'?'Đặt làm setting mặc định':'Set as default settings')}</button><select aria-label={language==='VI'?'Sao chép setting từ tháng':'Copy settings from month'} value={copySource===month.id?'':copySource} onChange={e=>setCopySource(e.target.value)}><option value="">{language==='VI'?'Sao chép từ tháng...':'Copy settings from...'}</option>{sortMonths<any>(ws.months||[]).filter((m:any)=>m.id!==month.id).map((m:any)=><option value={m.id} key={m.id}>{m.name}</option>)}</select><button type="button" disabled={!copySource||copySource===month.id||locked} onClick={copySettingsFromMonth}>{language==='VI'?'Sao chép setting':'Copy settings'}</button></>}{admin&&<button className="primary" disabled={!settingsDirty||locked} onClick={act(saveMonthlySettings)}><Save size={16}/>{t('Save all')}</button>}</div>{settingIssue&&<p className="error setting-issue" role="status">{settingIssue}</p>}<div className="excel-sheet-settings">{language==='VI'?'Sheet xuất Excel':'Excel output sheets'}<div className="row wrap">{exportSheetNames.map(name=><label className="row" key={name}><Checkbox disabled={!admin} checked={(settings.exportSheets||exportSheetNames).includes(name)} onCheckedChange={checked=>setSettings({...settings,exportSheets:checked?[...new Set([...(settings.exportSheets||exportSheetNames),name])]:(settings.exportSheets||exportSheetNames).filter((sheet:string)=>sheet!==name)})}/>{name}</label>)}</div></div><Block name="Purchase buffer settings">{BufferEditor()}</Block><Block name="Carton / Box / Empty size groups">{settings.groups.map((g:any,i:number)=><div className="group-box" key={i}><div className="row spread"><h3>Group {i+1}</h3>{admin&&<button className="danger" onClick={()=>setSettings({...settings,groups:settings.groups.filter((_:any,j:number)=>j!==i)})}><Trash2 size={14}/>{t('Delete')}</button>}</div><div className="group-grid">{[['from','From size'],['to','To size'],['outer','Outer carton code'],['outerDimension','Outer carton dimension'],['empty','Empty box code'],['emptyDimension','Empty box dimension'],['inner','Inner box code'],['innerDimension','Inner box dimension']].map(([k,l])=><label key={k}>{language==='VI'?({from:'Từ size',to:'Đến size',outer:'Mã thùng ngoài',outerDimension:'Kích thước thùng ngoài',empty:'Mã hộp rỗng',emptyDimension:'Kích thước hộp rỗng',inner:'Mã hộp trong',innerDimension:'Kích thước hộp trong'} as Record<string,string>)[k]:l}{k==='from'||k==='to'?<Picker disabled={!admin} value={g[k]} options={profile.sizes.map((s:any)=>({value:s.uk,label:'UK '+s.uk}))} onChange={value=>setSettings({...settings,groups:settings.groups.map((a:any,j:number)=>j===i?{...a,[k]:value}:a)})}/>:<input disabled={!admin} value={g[k]} onChange={e=>setSettings({...settings,groups:settings.groups.map((a:any,j:number)=>j===i?{...a,[k]:e.target.value}:a)})}/> }</label>)}</div></div>)}{admin&&<button onClick={()=>setSettings({...settings,groups:[...settings.groups,{from:'',to:'',outer:'',outerDimension:'',empty:'',emptyDimension:'',inner:'',innerDimension:''}]})}><Plus size={16}/>{t('Add group')}</button>}</Block><Block name="Shoe size conversion table"><div className="row spread"><Picker value={profileId} onChange={setProfileId} options={sizeProfiles.map((p:any)=>({value:p.id,label:p.name}))}/>{admin&&<div className="row"><button onClick={()=>setDialog({type:'profile',name:''})}>{t('New table')}</button><button onClick={()=>ask(t('Restore standard 21 sizes'),()=>setSizeProfiles(sizeProfiles.map((p:any)=>p.id===profile.id?{...p,sizes:structuredClone(defaultSizes)}:p)))}>{t('Restore standard 21 sizes')}</button></div>}</div><div className="row mt">{admin&&<button disabled={profile.sizes.length>=50} onClick={()=>setSizeProfiles(sizeProfiles.map((p:any)=>p.id===profile.id?{...p,sizes:[{eu:'',us:'',uk:'',jp:'',br:'',cn:''},...p.sizes]}:p))}>{language==='VI'?'Thêm size nhỏ hơn':'Add smaller size'}</button>}</div><div className="po-scroll full-size-table"><Table><TableHeader><TableRow><TableHead>No.</TableHead>{['EU','US','UK','JP','BR','CN'].map(a=><TableHead key={a}>{a}</TableHead>)}<TableHead/></TableRow></TableHeader><TableBody>{profile.sizes.map((s:any,i:number)=><TableRow key={i}><TableCell>{i+1}</TableCell>{['eu','us','uk','jp','br','cn'].map(k=><TableCell key={k}><input disabled={!admin} value={s[k]} onChange={e=>setSizeProfiles(sizeProfiles.map((p:any)=>p.id===profile.id?{...p,sizes:p.sizes.map((a:any,j:number)=>j===i?{...a,[k]:e.target.value}:a)}:p))}/></TableCell>)}<TableCell>{admin&&<button className="danger" onClick={()=>ask('Remove size: '+Object.values(s).join(' / '),()=>removeSize(i))}><Trash2 size={14}/></button>}</TableCell></TableRow>)}</TableBody></Table></div>{admin&&<div className="row mt">{admin&&<button disabled={profile.sizes.length>=50} onClick={()=>setSizeProfiles(sizeProfiles.map((p:any)=>p.id===profile.id?{...p,sizes:[...p.sizes,{eu:'',us:'',uk:'',jp:'',br:'',cn:''}]}:p))}>{t('Add size')}</button>}</div>}</Block><div className="paper-sections">{['wrapping','stuffing'].map(kind=><Block key={kind} name={kind==='wrapping'?'Wrapping Paper':'Stuffing Paper'}><div className="paper-settings">{settings[kind].map((g:any,i:number)=><div className="row" key={i}>{['from','to','code','qty'].map(k=><label key={k}>{({from:language==='VI'?'Từ size':'From',to:language==='VI'?'Đến size':'To',code:language==='VI'?'Mã':'Code',qty:language==='VI'?'Số lượng':'QTY'} as Record<string,string>)[k]}{k==='from'||k==='to'?<Picker disabled={!admin} value={g[k]} options={profile.sizes.map((s:any)=>({value:s.uk,label:'UK '+s.uk}))} onChange={value=>setSettings({...settings,[kind]:settings[kind].map((a:any,j:number)=>j===i?{...a,[k]:value}:a)})}/>:<input disabled={!admin} value={g[k]} onChange={e=>setSettings({...settings,[kind]:settings[kind].map((a:any,j:number)=>j===i?{...a,[k]:e.target.value}:a)})}/> }</label>)}</div>)}</div></Block>)}</div></Block>
<Block name="Country Master Data"><Block name="Master Data"><div className="row right wrap country-master-toolbar"><button disabled={locked} onClick={()=>setDialog({type:'quantity-basis'})}>{language==='VI'?'Cơ sở tính & Hình SKU':'Basis & SKU images'}</button><button onClick={async()=>{try{const {exportMaster}=await import('@/lib/master-export');await exportMaster(ws.items,company);void logDownload('Master_Data'+company+'.xlsx');}catch(e:any){toast.error(e.message);}}}><Download size={16}/>{language==='VI'?'Xuất Master Data Excel':'Export Master Data Excel'}</button><Picker value={country} onChange={setCountry} options={countries.map((c,i)=>({value:c,label:c==='STANDARD'?c:`${i}. ${c}`,tone:countryTone(c)||'standard'}))}/>{admin&&<div className="row wrap"><button disabled={locked} onClick={()=>setDialog({type:'country',name:''})}><Plus size={16}/>{t('Add country')}</button><button className="danger" disabled={country==='STANDARD'||locked} onClick={()=>ask(t('Delete country'),()=>saveItems(items.filter(a=>a.destination!==country)))}>{t('Delete country')}</button><button className="primary" disabled={!itemsDirty||locked} onClick={act(()=>saveItems())}><Save size={16}/>{t('Save all')}</button></div>}</div>{items.filter(m=>m.destination===country&&(m.output_type!=='disabled'||m.item_code||m.versions.some((v:any)=>v.item_code))).sort((a,b)=>a.list_no-b.list_no).map(m=><div id={'item-'+m.destination+'-'+m.list_no} className={'item-box item-tone-'+itemMaterialTone(items,m)+' '+(highlight===m.destination+'|'+m.list_no?'highlight':'')} key={m.id}><div className="item-fields">{m.list_no}<label>{t('Description')}<DescriptionField disabled={!admin} value={m.description} onChange={value=>setItem(m.id,'description',value)}/></label><label>{t('Item code')}<DescriptionField disabled={!admin} value={m.item_code} onChange={value=>setItem(m.id,'item_code',value.replace(/\r?\n/g,' '))}/></label><label>{isCartonLabel(m)?(language==='VI'?'SL / Thùng':'QTY / Carton'):t('Qty / Finish Good')}<input type="number" min="0" disabled={!admin} value={m.qty_per_finish} onChange={e=>setItem(m.id,'qty_per_finish',e.target.value)}/></label><label>{t('Unit')}<input disabled={!admin} value={m.unit} onChange={e=>setItem(m.id,'unit',e.target.value)}/></label><div className="sheet-options"><label>{t('Output')}</label>{['label','special','card'].map(sheet=><label className="row" key={sheet}><Checkbox disabled={!admin} checked={outputs(m).includes(sheet)} onCheckedChange={b=>setItem(m.id,'outputs',b?[...outputs(m),sheet]:outputs(m).filter(s=>s!==sheet))}/>{sheet==='special'?'Special':sheet==='label'?'Label':'Card'}</label>)}</div></div>{admin&&<div className="row right mt"><button onClick={()=>setDialog({type:'version',itemId:m.id,code:'',description:''})}>{t('Add version')}</button>{country!=='STANDARD'&&<button className="primary" onClick={act(()=>{const std=items.find(a=>a.destination==='STANDARD'&&a.list_no===m.list_no&&a.item_code&&outputs(a).length);if(!std)throw Error('Standard does not have this No.');if(m.versions.some((v:any)=>norm(v.item_code)===norm(std.item_code)))throw Error('Standard already exists');const vs=[...m.versions,{...structuredClone(std.versions[0]),id:uuid(),standardVersionId:std.versions[0].id,months:[],all:false}];setItem(m.id,'versions',vs);})}>{t('Add Standard')}</button>}<button className="danger" onClick={()=>ask(t('Delete'),()=>setItems(current=>current.filter(a=>a.id!==m.id)))}><Trash2 size={14}/></button></div>}{m.versions.filter((v:any)=>v.item_code).map((v:any,i:number)=>(
<div
    className="version-box"
    key={v.id}
    style={{
      display: 'flex',
      flexDirection: 'column',
      gap: '12px',
      width: '100%',
      padding: '14px',
    }}
  >
    <div
      className="version-desc"
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: '10px',
        width: '100%',
      }}
    >
      <div className="row spread wrap" style={{ gap: '8px', alignItems: 'center' }}>
        <div className="version-heading" style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
          <span className="badge">Version {i+1}</span>
          {admin && m.versions.filter((x:any)=>x.item_code).length > 1 && (
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: '4px' }}>
              <button
                type="button"
                title={language==='VI'?'Đẩy lên':'Move up'}
                disabled={locked || i === 0}
                onClick={()=>setItems(current=>current.map(a=>{
                  if(a.id!==m.id)return a;
                  const active=a.versions.filter((x:any)=>x.item_code);
                  const empty=a.versions.filter((x:any)=>!x.item_code);
                  if(i<=0)return a;
                  const next=[...active];
                  [next[i-1],next[i]]=[next[i],next[i-1]];
                  return {...a,versions:[...next,...empty]};
                }))}
                style={{padding:'3px 6px',display:'inline-flex',alignItems:'center'}}
              >
                <ChevronUp size={14}/>
              </button>
              <button
                type="button"
                title={language==='VI'?'Đẩy xuống':'Move down'}
                disabled={locked || i === m.versions.filter((x:any)=>x.item_code).length - 1}
                onClick={()=>setItems(current=>current.map(a=>{
                  if(a.id!==m.id)return a;
                  const active=a.versions.filter((x:any)=>x.item_code);
                  const empty=a.versions.filter((x:any)=>!x.item_code);
                  if(i>=active.length-1)return a;
                  const next=[...active];
                  [next[i+1],next[i]]=[next[i],next[i+1]];
                  return {...a,versions:[...next,...empty]};
                }))}
                style={{padding:'3px 6px',display:'inline-flex',alignItems:'center'}}
              >
                <ChevronDown size={14}/>
              </button>
            </div>
          )}
          {isPerSkuImage(items,m.destination,m.list_no,v.item_code) && (
            <span className="badge" style={{background:'#f0fdf4',color:'#15803d',border:'1px solid #86efac'}}>
              {language==='VI'?'Hình theo SKU':'Per-SKU image'}
            </span>
          )}
          {admin && (
            <button onClick={()=>setItems(current=>current.map(a=>a.id===m.id?{...a,displayVersion:v.id,item_code:v.item_code,description:v.description}:a))}>
              {m.displayVersion===v.id?"✓ ":""}{language==='VI'?'Hiển thị ở No.':'Show in No.'}
            </button>
          )}
        </div>
        {m.versions.length>1 && (
          <div className="row wrap" style={{ gap: '8px', alignItems: 'center' }}>
            <button disabled={!admin||locked} onClick={()=>chooseCoverage(m,v)}>{t('Choose months')}</button>
            <span className="badge version-applied-months">{appliedMonthLabels(v.months,ws.months||[])||'—'}</span>
            {admin && (
              <button className="danger" onClick={()=>ask(t('Delete'),()=>setItems(current=>current.map(a=>a.id===m.id?{...a,versions:a.versions.filter((b:any)=>b.id!==v.id)}:a)))}>
                <Trash2 size={14}/>
              </button>
            )}
          </div>
        )}
      </div>

      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'minmax(0, 1fr) 260px',
          gap: '12px',
          alignItems: 'start',
          width: '100%',
        }}
      >
        <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', minWidth: 0 }}>
          <span style={{ fontSize: '12px', fontWeight: 600, color: '#475569' }}>{t('Description')}</span>
          <DescriptionField
            disabled={!admin}
            value={v.description}
            onChange={value=>setVersion(m.id,v.id,{description:value})}
          />
        </label>
        <label style={{ display: 'flex', flexDirection: 'column', gap: '4px', minWidth: 0 }}>
          <span style={{ fontSize: '12px', fontWeight: 600, color: '#475569' }}>{t('Item code')}</span>
          <DescriptionField
            disabled={!admin}
            value={v.item_code}
            onChange={value=>setVersion(m.id,v.id,{item_code:value.replace(/\r?\n/g,' ')})}
          />
        </label>
      </div>
    </div>

    {m.destination!=='STANDARD' && standardImageVersion(items,v) && (
      <div>
        <button onClick={()=>{
          const source=standardImageVersion(items,v);
          const parent=items.find(a=>a.destination==='STANDARD'&&a.versions.some((b:any)=>b.id===source.id));
          if(parent)jumpMissing({country:'STANDARD',no:parent.list_no});
        }}>
          {language==='VI'?'Cập nhật hình tại Standard':'Update images in Standard'}
        </button>
      </div>
    )}

    <VersionImageGrid
      m={m} v={v} ws={ws} items={items} month={month} monthId={monthId}
      admin={admin} locked={locked} language={language} t={t}
      fileUrl={fileUrl} imageNameWarning={imageNameWarning}
      standardImageVersion={standardImageVersion} isPerSkuImage={isPerSkuImage}
      uploadImageMonths={uploadImageMonths} chooseCoverage={chooseCoverage}
      saveImageCoverage={saveImageCoverage} saveReuse={saveReuse}
      saveItemApplication={saveItemApplication} upload={upload} act={act} ask={ask}
      setImageDialog={setImageDialog} setDialog={setDialog}
    />
</div>
))}</div>)}{admin&&<button onClick={()=>{let no=1;while(items.some(a=>a.destination===country&&a.list_no===no&&a.item_code))no++;const remaining=items.filter(a=>a.destination!==country||a.list_no!==no);setItems([...remaining,{id:uuid(),destination:country,list_no:no,item_code:'',description:'',qty_per_finish:1,unit:'PCS',output_type:'label',versions:[{id:uuid(),item_code:'',description:'',months:[],all:true,images:[]}]}]);}}><Plus size={16}/>Add No.</button>}</Block><Block name="Image"><ImageApplication items={items} months={ws.months||[]} rules={ws.reuse} admin={admin&&!locked} language={language} t={t} onError={setError} onReuse={saveReuse} onNote={saveImageNote} onGroupNote={saveImageGroupNote} onChange={(value:any,automatic=false)=>{if(automatic)act(()=>saveItemApplication(value))();else setItems(value);}} onNavigate={(m:any)=>jumpMissing({country:m.destination,no:m.list_no})} onOpen={(im:any)=>setImageDialog({type:'image',image:im,parent:dialog})}/></Block>
<Block name="Reuse">{(ws.reuse||[]).map((r:any,i:number)=><div className="row mt" key={i}><b>{i+1}</b>{admin&&<><button disabled={i===0} onClick={()=>{const a=[...ws.reuse];[a[i-1],a[i]]=[a[i],a[i-1]];setWs({...ws,reuse:a});}}><ChevronUp size={14}/></button><button disabled={i===ws.reuse.length-1} onClick={()=>{const a=[...ws.reuse];[a[i+1],a[i]]=[a[i],a[i+1]];setWs({...ws,reuse:a});}}><ChevronDown size={14}/></button></>}<input disabled={!admin} value={r.text} onChange={e=>setWs({...ws,reuse:ws.reuse.map((a:any,j:number)=>j===i?{...a,text:e.target.value}:a)})}/><Checkbox checked={r.blocks} disabled={!admin} onCheckedChange={b=>setWs({...ws,reuse:ws.reuse.map((a:any,j:number)=>j===i?{...a,blocks:b}:a)})}/>{language==='VI'?'Không thể dùng lại':'Not reusable'} {admin&&<button className="danger" onClick={()=>setWs({...ws,reuse:ws.reuse.filter((_:any,j:number)=>j!==i)})}><Trash2 size={14}/></button>}</div>)}{admin&&<div className="row mt"><button onClick={()=>setWs({...ws,reuse:[...ws.reuse,{id:uuid(),text:'',blocks:false}]})}>{t('Add rule')}</button><button className="primary" disabled={locked} onClick={()=>patchWorkspace('reuse-rules',{reuse:ws.reuse},'Saved reuse criteria',(cur:any,res:any)=>({...cur,reuse:res.reuse}))}>{t('Save')}</button></div>}</Block></Block></>}
{(page==='General Information'||visitedPages['General Information'])&&(
  <div className="general-information" hidden={page!=='General Information'}>
    {admin&&(
      <section className="panel">
        <div className="panel-body row">
          <label className="grow">{t('Title')}<input value={infoTitle} onChange={e=>setInfoTitle(e.target.value)}/></label>
          <label className="upload-zone grow" onPaste={e=>{const f=Array.from(e.clipboardData.files).find(f=>f.type.startsWith('image/'));if(f)act(async()=>{const im=await upload(f);const nextInfo=[...(wsRef.current?.information||[]),{...im,title:infoTitle}];await patchWorkspace('information',{information:nextInfo},'Added general information',(cur:any)=>({...cur,information:nextInfo}));})();}} tabIndex={0}>
            Paste an image here
            <label className="button">
              <Upload size={16}/>{t('Choose image')}
              <input type="file" accept="image/*" disabled={locked} onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)act(async()=>{const im=await upload(f);const nextInfo=[...(wsRef.current?.information||[]),{...im,title:infoTitle}];await patchWorkspace('information',{information:nextInfo},'Added general information',(cur:any)=>({...cur,information:nextInfo}));})();}}/>
            </label>
          </label>
        </div>
      </section>
    )}
    {!(ws.information||[]).length&&(
      <div className="empty">{language==='VI'?'Chưa có hình. Bạn có thể thêm hình sau.':'No images yet. Add your reference images when ready.'}</div>
    )}
    <div style={{display:'grid',gridTemplateColumns:'repeat(auto-fill, minmax(360px, 1fr))',gap:'14px',alignItems:'stretch'}}>
      {(ws.information||[]).map((im:any,i:number)=>(
        <section className="panel" key={im.id} style={{display:'flex',flexDirection:'column',margin:0,overflow:'hidden'}}>
          <div className="panel-body row" style={{gap:'6px',padding:'10px 12px',flexWrap:'wrap'}}>
            <input
              disabled={!admin}
              className="grow"
              style={{minWidth:'140px'}}
              value={im.title}
              onChange={e=>setWs((current:any)=>{const next={...current,information:current.information.map((a:any)=>a.id===im.id?{...a,title:e.target.value}:a)};wsRef.current=next;return next;})}
            />
            <button
              title={t('Download PDF')}
              onClick={act(async()=>{const {jsPDF}=await import('jspdf');const r=await fetch(fileUrl(im.id));const blob=await r.blob();const url=await new Promise<string>((resolve)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result as string);reader.readAsDataURL(blob);});const img=new Image();img.src=url;await img.decode();const landscape=img.width>img.height;const pdf=new jsPDF({orientation:landscape?'landscape':'portrait'});const w=pdf.internal.pageSize.getWidth()-20,h=pdf.internal.pageSize.getHeight()-20,scale=Math.min(w/img.width,h/img.height);pdf.addImage(url,blob.type.includes('png')?'PNG':'JPEG',10,10,img.width*scale,img.height*scale);pdf.save(im.title+'.pdf');})}
            >
              <Download size={15}/>
            </button>
            {admin&&(
              <>
                <button disabled={locked} title="Move up" onClick={()=>{const next=[...(wsRef.current?.information||ws.information||[])];if(i>0)[next[i-1],next[i]]=[next[i],next[i-1]];void patchWorkspace('information',{information:next},'Reordered information',(cur:any)=>({...cur,information:next}));}}><ChevronUp size={15}/></button>
                <button disabled={locked} title="Move down" onClick={()=>{const next=[...(wsRef.current?.information||ws.information||[])];if(i<next.length-1)[next[i+1],next[i]]=[next[i],next[i+1]];void patchWorkspace('information',{information:next},'Reordered information',(cur:any)=>({...cur,information:next}));}}><ChevronDown size={15}/></button>
                <button disabled={locked} title={t('Save')} onClick={()=>void patchWorkspace('information',{information:wsRef.current?.information||ws.information||[]},'Updated information title',(cur:any)=>cur)}><Save size={15}/></button>
                <button className="danger" disabled={locked} title={t('Delete')} onClick={()=>ask(t('Delete'),()=>{const nextInfo=(wsRef.current?.information||ws.information||[]).filter((a:any)=>a.id!==im.id);return patchWorkspace('information',{information:nextInfo},'Deleted information',(cur:any)=>({...cur,information:nextInfo}));})}><Trash2 size={15}/></button>
              </>
            )}
          </div>
          <div
            onClick={()=>setImageDialog({type:'image',image:im,general:true})}
            title={language==='VI'?'Bấm để xem phóng to':'Click to view full size'}
            style={{
              height:'220px',
              background:'#f8fafc',
              borderTop:'1px solid #e2e8f0',
              display:'flex',
              alignItems:'center',
              justifyContent:'center',
              padding:'8px',
              cursor:'zoom-in',
              overflow:'hidden',
            }}
          >
            <MaterialImage
              language={language}
              className="general-image"
              src={fileUrl(im.id)}
              alt={im.title}
              style={{
                maxWidth:'100%',
                maxHeight:'100%',
                width:'auto',
                height:'auto',
                objectFit:'contain',
                margin:'0 auto',
                display:'block',
              }}
            />
          </div>
        </section>
      ))}
    </div>
  </div>
)}
{page==='User access'&&<div className="access-grid"><section className="panel"><div className="panel-body"><div className="row spread"><h2>{t('Authorized users')}</h2>{user.role==='owner'&&<button className="primary" onClick={()=>setDialog({type:'user',email:'',name:'',role:'user',active:true})}><Plus size={16}/>{t('Add user')}</button>}</div><div className="user-row"><div className="avatar">TH</div><div className="grow"><b>{user.displayName}</b><small>{user.email}</small></div><span className="badge">Owner</span></div>{!usersReady&&!usersError&&<div className="users-load-placeholder" role="status">{language==='VI'?'Đang tải danh sách người dùng…':'Loading users…'}</div>}{usersError&&<div className="users-load-placeholder error">{usersError}<button onClick={()=>void refreshUsers()}>{language==='VI'?'Thử lại':'Retry'}</button></div>}{usersReady&&usersLoading&&<small role="status">{language==='VI'?'Đang cập nhật danh sách…':'Updating users…'}</small>}{users.map(u=><div className="user-row" key={u.email}><div className="avatar">{u.name.slice(0,2).toUpperCase()}</div><div className="grow"><b>{u.name}</b><small>{u.email}</small></div><span className="badge">{u.role}</span><span className="badge">{u.active?t('Active'):t('Disabled')}</span>{user.role==='owner'&&<><button onClick={()=>setDialog({type:'user',...u,active:!!u.active})}><Pencil size={14}/></button><button className="danger" disabled={locked} onClick={()=>ask(t('Delete'),async()=>{await request('/api/users',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...u,remove:true})});await refreshUsers();historyCache.current.clear();})}><Trash2 size={14}/></button></>}</div>)}</div></section><section className="panel"><div className="panel-body"><h2>{t('Master Data transfer')}</h2><button className="full" onClick={act(async()=>{const payload={format:'PLS_MASTER_DATA',version:1,sourceCompany:company,masterItems:ws.items.map(({id,versions,standardId,displayVersion,...m}:any)=>m),itemCatalog:ws.catalog,versions:ws.items.map((m:any)=>({country:m.destination,no:m.list_no,versions:m.versions.map(({images,months,all,id,standardVersionId,...v}:any)=>v)}))};await navigator.clipboard.writeText(JSON.stringify(payload,null,2));toast.success('Copied Master Data and versions.');})}><Copy size={16}/>{t('Copy current workspace')}</button><textarea className="clipboard mt" placeholder="Paste Master Data here" value={clipboard} onChange={e=>setClipboard(e.target.value)}/><button className="primary full" disabled={!clipboard||locked} onClick={act(async()=>{const d=JSON.parse(clipboard);if(d.format!=='PLS_MASTER_DATA'||!Array.isArray(d.masterItems))throw Error('Invalid Master Data format');const keys=new Set();for(const m of d.masterItems){const key=norm(m.destination)+'|'+m.list_no;if(keys.has(key))throw Error('Duplicate country / No. in clipboard');keys.add(key);}const next=structuredClone(ws);for(const m of d.masterItems){let old=next.items.find((a:any)=>a.destination===m.destination&&a.list_no===m.list_no);if(old)Object.assign(old,m);else{old={...m,id:uuid(),versions:[]};next.items.push(old);}const source=d.versions?.find((a:any)=>a.country===m.destination&&a.no===m.list_no)?.versions||[{description:m.description,item_code:m.item_code}];for(const v of source){const existed=old.versions.find((a:any)=>norm(a.item_code)===norm(v.item_code));if(existed)Object.assign(existed,{description:v.description});else old.versions.push({id:uuid(),...v,months:[],all:old.versions.length===0,images:[]});}}next.catalog=d.itemCatalog||next.catalog;await save(next,'Pasted Master Data');})}>{t('Paste into')} {ws.name}</button></div></section></div>}
{!month&&['Master Data','Production Materials'].includes(page)&&<div className="empty">{language==='VI'?'Tạo một tháng trong Dashboard trước khi sử dụng chức năng này.':'Create a month in Dashboard before using this feature.'}</div>}
{user?.role==='owner'&&(page==='Website backup'||visitedPages['Website backup'])&&<div hidden={page!=='Website backup'}><SourceBackup key={user.email+'-source'} language={language} active={page==='Website backup'}/></div>}
</main></div>
<Dialog open={!!dialog} onOpenChange={b=>!b&&!imageDialog&&!serverStop&&setDialog(null)}><DialogContent onInteractOutside={e=>{if(imageDialog||serverStop)e.preventDefault();}} onEscapeKeyDown={e=>{if(imageDialog||serverStop)e.preventDefault();}} className={'modal '+(dialog?.type==='quantity-basis'?'quantity-basis-modal':dialog?.type==='exgo-calendar'?'exgo-calendar-modal':dialog?.type==='po'?'po-modal':dialog?.type==='image'?'wide':dialog?.type==='coverage'?'coverage-modal':'')}><DialogTitle>{dialog?.type==='quantity-basis'?(language==='VI'?'Cơ sở tính & Hình theo SKU':'Calculation basis & SKU images'):dialog?.type==='exgo-calendar'?(language==='VI'?'Năm EXGO · ':'EXGO year · ')+(month?.name||''):dialog?.type==='image'?dialog.image.name:dialog?.type==='po'?t('PO Information'):dialog?.type==='coverage'?(dialog.imageId?(language==='VI'?'Áp dụng hình cho tháng / SKU / PO':'Apply image to month / SKU / POs'):t('Choose months')):dialog?.type==='create'?t('Create month'):dialog?.type==='version'?t('Add version'):dialog?.type==='prefix'?t('Edit date / prefix'):dialog?.type==='country'?t('Add country'):dialog?.type==='user'?t('Add user'):t('Save')}</DialogTitle><DialogDescription className="sr-only">Workspace action</DialogDescription>
{dialog?.type==='quantity-basis'&&<QuantityBasisSettings items={items} admin={admin&&!locked} vi={language==='VI'} renderCountryPicker={(props:any)=><Picker {...props}/>} onSave={async(next:any[])=>{const ok=await saveQuantityBasis(next);if(ok)setDialog(null);return ok;}}/>}
{dialog?.type==='po'&&<PoInformation onExportProduction={exportPoProduction} detail={dialog} company={company} language={language} onImage={(im:any)=>setImageDialog({type:'image',image:im,parent:dialog})} onMonth={()=>openPoMonth(dialog.m,dialog.orders,dialog.fromSearch)}/>}
{dialog?.type==='coverage'&&(()=>{
 const targetItem=items.find((a:any)=>a.id===dialog.itemId);
 const targetVersion=targetItem?.versions.find((v:any)=>v.id===dialog.versionId);
 const itemPerSku=dialog.imageId&&targetItem&&targetVersion?isPerSkuImage(items,targetItem.destination,targetItem.list_no,targetVersion.item_code):false;
 const activeMonthId=dialog.imageId&&dialog.months.length===1?dialog.months[0]:'';
 const activeMonthObj=activeMonthId?(ws.months||[]).find((m:any)=>m.id===activeMonthId):null;
 const allMonthPos=activeMonthObj?monthOrdersList(activeMonthObj):[];
 const filteredCountryPos=targetItem&&targetItem.destination!=='STANDARD'&&!dialog.showAllCountries?allMonthPos.filter((o:any)=>norm(o.country)===norm(targetItem.destination)):allMonthPos;
 const poQuery=norm(dialog.poSearch||'');
 const visibleMonthPos=poQuery?filteredCountryPos.filter((o:any)=>norm([o.factoryPo,o.onPo,o.sku,o.country,o.model].join(' ')).includes(poQuery)):filteredCountryPos;
 const skuGroupsMap=new Map<string,{sku:string;pos:any[]}>();
 for(const o of filteredCountryPos){
  const sku=String(o.sku||'—').trim().toUpperCase();
  const entry=skuGroupsMap.get(sku)||{sku,pos:[]};
  entry.pos.push(o);
  skuGroupsMap.set(sku,entry);
 }
 const skuGroups=[...skuGroupsMap.values()].sort((a,b)=>a.sku.localeCompare(b.sku));
 const otherAssignedPo=new Map<string,string>();
 if(activeMonthId&&targetVersion){
  for(const im of targetVersion.images||[]){
   if(im.id!==dialog.imageId&&(im.months||[]).includes(activeMonthId)&&Array.isArray(im.poIds)){
    for(const pid of im.poIds)otherAssignedPo.set(pid,im.name);
   }
  }
 }
 const effectiveScope=itemPerSku?'specific':dialog.poScope;
 return <>{dialog.imageName&&<p className="coverage-image-name">{dialog.imageName}</p>}{!dialog.imageId&&<label className="row"><Checkbox checked={dialog.all} disabled={!!dialog.imageId||(ws.months||[]).some((m:any)=>versionMonthOwner(targetItem,dialog.versionId,m.id))} onCheckedChange={b=>setDialog({...dialog,all:!!b,months:b?(ws.months||[]).map((m:any)=>m.id):dialog.months})}/>{t('Apply to all months')}</label>}<div className="row coverage-actions">{!dialog.imageId&&<button onClick={()=>setDialog({...dialog,all:false,months:(ws.months||[]).filter((m:any)=>!versionMonthOwner(targetItem,dialog.versionId,m.id)).map((m:any)=>m.id)})}>{language==='VI'?'Chọn tất cả':'Select all'}</button>}<button onClick={()=>setDialog({...dialog,all:false,months:[],poIds:[]})}>{language==='VI'?'Bỏ chọn':'Clear'}</button></div><div className="coverage-month-grid">{sortMonths<any>(ws.months||[]).map((m:any)=><label className={'row coverage-month '+(dialog.months.includes(m.id)?'selected':'')} key={m.id}><Checkbox checked={dialog.months.includes(m.id)} disabled={dialog.imageId?targetItem?.versions.length>1&&!targetVersion?.months.includes(m.id):!!versionMonthOwner(targetItem,dialog.versionId,m.id)} onCheckedChange={b=>{if(dialog.imageId){setDialog({...dialog,all:false,months:b?[m.id]:[],poIds:[]});}else{setDialog({...dialog,all:false,months:b?[...dialog.months,m.id]:dialog.months.filter((id:string)=>id!==m.id)});}}}/>{shortMonth(m)}</label>)}</div>
 {dialog.imageId&&activeMonthId&&<div style={{marginTop:'12px',paddingTop:'12px',borderTop:'1px solid #e2e8f0'}}>
  <b style={{display:'block',marginBottom:'8px'}}>{language==='VI'?`Phạm vi áp dụng trong ${shortMonth(activeMonthObj)}`:`PO / SKU scope in ${shortMonth(activeMonthObj)}`}</b>
  {itemPerSku?<p style={{fontSize:'12px',color:'#15803d',background:'#f0fdf4',border:'1px solid #86efac',borderRadius:'6px',padding:'6px 10px',marginBottom:'10px'}}>{language==='VI'?'Vật tư này đang bật chế độ Hình theo từng SKU. Chọn SKU (hoặc từng PO) bên dưới để áp dụng hình này.':'Per-SKU image mode is enabled for this material. Select the SKU (or POs) below for this image.'}</p>:<div className="row wrap" style={{gap:'14px',marginBottom:'10px'}}>
   <label className="row" style={{cursor:'pointer'}}><input type="radio" name="po-scope" checked={effectiveScope!=='specific'} onChange={()=>setDialog({...dialog,poScope:'all',poIds:[]})}/><span>{language==='VI'?'Tất cả PO trong tháng (Mặc định)':'All POs in this month (Default)'}</span></label>
   <label className="row" style={{cursor:'pointer'}}><input type="radio" name="po-scope" checked={effectiveScope==='specific'} onChange={()=>setDialog({...dialog,poScope:'specific'})}/><span>{language==='VI'?'Chỉ áp dụng cho các SKU / PO được chọn':'Specific SKUs / POs only'}</span></label>
  </div>}
  {effectiveScope==='specific'&&<div style={{border:'1px solid #cbd5e1',borderRadius:'8px',padding:'10px',background:'#f8fafc'}}>
   {skuGroups.length>0&&<div style={{marginBottom:'10px'}}>
    <small style={{display:'block',fontWeight:600,color:'#334155',marginBottom:'6px'}}>{language==='VI'?`Chọn nhanh theo SKU (${skuGroups.length} SKU):`:`Quick select by SKU (${skuGroups.length} SKUs):`}</small>
    <div className="row wrap" style={{gap:'6px'}}>
     {skuGroups.map(g=>{
      const allChecked=g.pos.length>0&&g.pos.every(o=>(dialog.poIds||[]).includes(o.id));
      const allCoveredOther=g.pos.length>0&&g.pos.every(o=>otherAssignedPo.has(o.id));
      return <button type="button" key={g.sku} onClick={()=>{
       const groupIds=g.pos.map(o=>o.id);
       const nextPoIds=allChecked?(dialog.poIds||[]).filter((id:string)=>!groupIds.includes(id)):[...new Set([...(dialog.poIds||[]),...groupIds])];
       setDialog({...dialog,poIds:nextPoIds});
      }} style={{fontSize:'12px',padding:'4px 9px',borderRadius:'999px',border:'1px solid '+(allChecked?'#2563eb':allCoveredOther?'#fcd34d':'#cbd5e1'),background:allChecked?'#dbeafe':allCoveredOther?'#fefce8':'#ffffff',color:allChecked?'#1d4ed8':allCoveredOther?'#92400e':'#0f172a',fontWeight:600,cursor:'pointer'}}>
       {allChecked?'✓ ':''}{g.sku} ({g.pos.length} PO){allCoveredOther&&!allChecked?(language==='VI'?' · Đã có hình':' · Has image'):''}
      </button>;
     })}
    </div>
   </div>}
   <div className="row wrap" style={{gap:'8px',marginBottom:'8px'}}>
    <input className="grow" placeholder={language==='VI'?'Tìm theo số PO, SKU, quốc gia...':'Filter by PO, SKU, country...'} value={dialog.poSearch||''} onChange={e=>setDialog({...dialog,poSearch:e.target.value})}/>
    <button type="button" onClick={()=>setDialog({...dialog,poIds:[...new Set([...(dialog.poIds||[]),...visibleMonthPos.map((o:any)=>o.id)])]})}>{language==='VI'?'Chọn tất cả':'Select all'}</button>
    <button type="button" onClick={()=>setDialog({...dialog,poIds:[]})}>{language==='VI'?'Bỏ chọn':'Clear'}</button>
   </div>
   {targetItem&&targetItem.destination!=='STANDARD'&&allMonthPos.length!==filteredCountryPos.length&&<label className="row" style={{marginBottom:'8px',fontSize:'12px'}}><Checkbox checked={!!dialog.showAllCountries} onCheckedChange={b=>setDialog({...dialog,showAllCountries:!!b})}/><span>{language==='VI'?`Hiển thị PO của tất cả quốc gia (${allMonthPos.length})`:`Show POs from all countries (${allMonthPos.length})`}</span></label>}
   <div style={{maxHeight:'220px',overflowY:'auto',display:'flex',flexDirection:'column',gap:'6px'}}>
    {!visibleMonthPos.length?<small style={{color:'#64748b'}}>{language==='VI'?'Không có PO nào trong tháng này.':'No POs available in this month.'}</small>:visibleMonthPos.map((o:any)=>{
     const checked=(dialog.poIds||[]).includes(o.id);
     const otherImg=otherAssignedPo.get(o.id);
     return <label key={o.id} className="row" style={{padding:'6px 8px',borderRadius:'6px',background:checked?'#eff6ff':'#ffffff',border:'1px solid '+(checked?'#93c5fd':'#e2e8f0'),cursor:'pointer',justifyContent:'space-between'}}>
      <span className="row" style={{gap:'8px'}}>
       <Checkbox checked={checked} onCheckedChange={b=>setDialog({...dialog,poIds:b?[...(dialog.poIds||[]),o.id]:(dialog.poIds||[]).filter((id:string)=>id!==o.id)})}/>
       <span><b>{o.factoryPo||o.onPo}</b>{o.onPo&&o.onPo!==o.factoryPo?` · ${o.onPo}`:''} · <span style={{color:'#0369a1',fontWeight:600}}>SKU: {o.sku||'—'}</span> · {o.country} ({(o.total??0).toLocaleString()})</span>
      </span>
      {otherImg&&<small style={{color:'#b45309',fontSize:'11px'}}>{language==='VI'?'Đang dùng: ':'Using: '}{otherImg}</small>}
     </label>;
    })}
   </div>
   <small style={{display:'block',marginTop:'6px',color:'#475569'}}>{language==='VI'?`Đã chọn ${(dialog.poIds||[]).length} PO`:`${(dialog.poIds||[]).length} PO(s) selected`}</small>
  </div>}
 </div>}
 <div className="row right coverage-footer"><button className="primary" disabled={locked} onClick={act(applyCoverage)}>{dialog.imageId?(language==='VI'?'Áp dụng hình':'Apply image'):(language==='VI'?'Áp dụng tháng':'Apply months')}</button></div></>;
})()}
{['country','profile','rename'].includes(dialog?.type)&&<><input placeholder={dialog.type==='country'?'Country name':'Name'} value={dialog.name} onChange={e=>setDialog({...dialog,name:e.target.value})}/><button className="primary" disabled={locked} onClick={act(async()=>{const name=dialog.name.trim();if(!name)throw Error('Enter a name');if(dialog.type==='rename'){if(!await patchWorkspace('rename-workspace',{name},'Renamed workspace',(cur:any,res:any)=>({...cur,name:res.name})))return;}if(dialog.type==='profile'){const id=uuid();setSizeProfiles([...sizeProfiles,{id,name,sizes:structuredClone(defaultSizes)}]);setProfileId(id);}if(dialog.type==='country'){const c=norm(name);if(countries.includes(c))throw Error('Country already exists');if(!items.some(a=>a.destination==='STANDARD'))throw Error('Add Standard materials before creating a country');const rows=items.filter(a=>a.destination==='STANDARD').map(a=>({...structuredClone(a),id:uuid(),destination:c,versions:a.versions.map((v:any)=>({...v,id:uuid(),months:[],all:!!v.all,images:[]}))}));if(!await saveItems([...items,...rows]))return;setCountry(c);}setDialog(null);})}>{t('Save')}</button></>}
{dialog?.type==='version'&&<><label>{t('Item code')}<input value={dialog.code} onChange={e=>setDialog({...dialog,code:e.target.value})}/></label><label>{t('Description')}<textarea value={dialog.description} onChange={e=>setDialog({...dialog,description:e.target.value})}/></label><button className="primary" onClick={act(async()=>{if(!dialog.code.trim())throw Error('Enter item code');const next=structuredClone(items),m=next.find(a=>a.id===dialog.itemId);if(m.versions.some((v:any)=>norm(v.item_code)===norm(dialog.code)&&norm(v.description)===norm(dialog.description)))throw Error(language==='VI'?'Item code và description đã tồn tại trong một version.':'This item code and description already exist in a version.');m.versions.push({id:uuid(),item_code:dialog.code,description:dialog.description,months:[],all:false,images:[]});setItems(next);setDialog(null);})}>{t('Save')}</button></>}
{dialog?.type==='exgo-calendar'&&<><div className="exgo-target-months"><b>{language==='VI'?'Áp dụng cho các tháng':'Apply to months'}</b><div className="exgo-target-groups">{Array.from(new Set<number>(sortMonths<any>(ws.months||[]).map((m:any)=>Number(monthExgoCalendar(m,ws).year)))).sort((a,b)=>a-b).map((year,idx)=><section className={'exgo-year-group exgo-year-color-'+(idx%4)} key={year}><div className="exgo-year-heading">{language==='VI'?'Năm bắt đầu':'Start year'} {year}</div><div className="exgo-target-list">{sortMonths<any>(ws.months||[]).filter((m:any)=>Number(monthExgoCalendar(m,ws).year)===year).map((m:any)=>{const selected=(dialog.targetMonths||[]).includes(m.id),cal=monthExgoCalendar(m,ws);return <label className={'exgo-target-option'+(selected?' selected':'')} key={m.id}><input type="checkbox" checked={selected} onChange={e=>setDialog({...dialog,targetMonths:e.target.checked?[...(dialog.targetMonths||[]),m.id]:(dialog.targetMonths||[]).filter((id:string)=>id!==m.id)})}/><span className="exgo-target-label"><b>{m.name}</b><small>{language==='VI'?'Bắt đầu':'Start'} {String(cal.month).padStart(2,'0')}/{cal.year}</small></span></label>})}</div></section>)}</div></div><div className="row"><label>{language==='VI'?'Năm bắt đầu':'Start year'}<input type="number" min="2020" max="2100" value={dialog.year} onChange={e=>setDialog({...dialog,year:e.target.value===''?'':+e.target.value})}/></label><label>{language==='VI'?'Tháng bắt đầu':'Start month'}<input type="number" min="1" max="12" value={dialog.month} onChange={e=>setDialog({...dialog,month:e.target.value===''?'':+e.target.value})}/></label></div><div className="exgo-year-list">{[...new Set<string>(controls.map((o:any)=>String(o.exgo||'')).filter(Boolean))].sort((a,b)=>compareExgoMonths(a,b,dialog)).map(value=><label className="row" key={value}><span className="grow">{exgoLabel(value,dialog)}</span><input aria-label={'Year for '+value} type="number" disabled={/\b20\d{2}\b/.test(value)} min="2020" max="2100" placeholder={String(exgoPeriod(value,dialog).year)} value={dialog.overrides[value.trim().toUpperCase()]||''} onChange={e=>{const overrides={...dialog.overrides};if(e.target.value)overrides[value.trim().toUpperCase()]=+e.target.value;else delete overrides[value.trim().toUpperCase()];setDialog({...dialog,overrides});}}/></label>)}</div><button className="primary" disabled={locked} onClick={act(async()=>{const calendar={year:dialog.year,month:dialog.month,overrides:dialog.overrides};if(!Number.isInteger(calendar.year)||calendar.year<2020||calendar.year>2100||!Number.isInteger(calendar.month)||calendar.month<1||calendar.month>12||Object.values(calendar.overrides).some((year:any)=>!Number.isInteger(year)||year<2020||year>2100))throw Error('Invalid EXGO year/month');const targets=dialog.targetMonths||[];if(!targets.length)throw Error(language==='VI'?'Chọn ít nhất một tháng.':'Select at least one month.');const j=await patchWorkspace('exgo-calendar',{calendar,targetMonths:targets,activeMonthId:month.id},'Updated EXGO calendar for selected months',(cur:any,res:any)=>({...cur,months:(cur.months||[]).map((m:any)=>res.updatedCalendars[m.id]?{...m,exgoCalendar:res.updatedCalendars[m.id]}:m)}));if(j){setFilter({...filter,exgo:[]});setDialog(null);}})}>{t('Save')}</button></>}
{['create','prefix'].includes(dialog?.type)&&(()=>{
const previewYear=dialog.type==='create'?Number(dialog.year):Number(month?.year);
const previewMonth=dialog.type==='create'?Number(dialog.month):Number(month?.month);
const validYm=Number.isInteger(previewYear)&&previewYear>=2020&&previewYear<=2100&&Number.isInteger(previewMonth)&&previewMonth>=1&&previewMonth<=12;
const maxDay=validYm?new Date(Date.UTC(previewYear,previewMonth,0)).getUTCDate():31;
const rawSlots=Array.isArray(dialog.slots)&&dialog.slots.length?dialog.slots:[{day:'',prefix:''}];
let slotError='';
const seenDays=new Set<number>();
const slotsWithDay:any[]=[];
const daylessPrefixes:string[]=[];
for(let i=0;i<rawSlots.length;i++){
const s=rawSlots[i];
const hasDay=s.day!==''&&s.day!==undefined&&s.day!==null;
const trimmedPrefix=String(s.prefix??'').trim();
if(hasDay){
const d=Number(s.day);
if(!Number.isInteger(d)||d<1||d>maxDay){slotError=language==='VI'?`Ngày EXGO của mốc #${i+1} không hợp lệ (1–${maxDay}).`:`Invalid EXGO day for slot #${i+1} (1–${maxDay}).`;break;}
if(seenDays.has(d)){slotError=language==='VI'?`Trùng ngày EXGO ${d}.`:`Duplicate EXGO day ${d}.`;break;}
seenDays.add(d);
slotsWithDay.push({day:d,prefix:trimmedPrefix});
}else if(trimmedPrefix){
daylessPrefixes.push(trimmedPrefix);
}
}
const normalizedSlots=!slotError&&validYm&&slotsWithDay.length?normalizeExgoSlots(previewYear,previewMonth,slotsWithDay):[];
const allPrefixes=[...new Set([...normalizedSlots.map((s:any)=>String(s.prefix||'').trim()).filter(Boolean),...daylessPrefixes])];
const previewIsos=normalizedSlots.map((s:any)=>formatIsoDate(previewYear,previewMonth,s.day));
const previewName=(()=>{
if(slotError||!validYm)return '';
const baseName=formatMonthName(previewYear,previewMonth,normalizedSlots);
if(!daylessPrefixes.length)return baseName;
const uniqueDayless=[...new Set(daylessPrefixes)];
if(!normalizedSlots.length)return `${uniqueDayless.join(' / ')} ${baseName}`;
const existingSet=new Set(normalizedSlots.map((s:any)=>String(s.prefix||'').trim()).filter(Boolean));
const extra=uniqueDayless.filter(p=>!existingSet.has(p));
return extra.length?`${extra.join(' / ')} ${baseName}`:baseName;
})();
return <>{dialog.type==='create'&&<div className="row"><label>Year<input type="number" min="2020" max="2100" value={dialog.year} onChange={e=>setDialog({...dialog,year:e.target.value===''?'':+e.target.value})}/></label><label>Month<input type="number" min="1" max="12" value={dialog.month} onChange={e=>setDialog({...dialog,month:e.target.value===''?'':+e.target.value})}/></label></div>}{dialog.type==='create'&&<div className="row"><label>{language==='VI'?'Năm EXGO bắt đầu':'EXGO start year'}<input type="number" min="2020" max="2100" value={dialog.exgoYear} onChange={e=>setDialog({...dialog,exgoYear:e.target.value===''?'':+e.target.value})}/></label><label>{language==='VI'?'Tháng EXGO bắt đầu':'EXGO start month'}<input type="number" min="1" max="12" value={dialog.exgoMonth} onChange={e=>setDialog({...dialog,exgoMonth:e.target.value===''?'':+e.target.value})}/></label></div>}
<div style={{display:'flex',flexDirection:'column',gap:'8px',marginTop:'4px'}}>
  <div className="row spread"><b>{language==='VI'?'Danh sách ngày EXGO & tiền tố':'EXGO dates & prefixes'}</b><button type="button" onClick={()=>setDialog({...dialog,slots:[...rawSlots,{day:'',prefix:''}]})}><Plus size={14}/>{language==='VI'?'Thêm ngày EXGO':'Add EXGO date'}</button></div>
  {rawSlots.map((slot:any,idx:number)=><div className="row" key={idx} style={{alignItems:'flex-end',gap:'8px'}}>
   <label style={{width:'155px'}}>{language==='VI'?`Ngày EXGO #${idx+1} (tùy chọn)`:`EXGO day #${idx+1} (optional)`}<input type="number" min="1" max={maxDay} placeholder={language==='VI'?`1–${maxDay}`:`1–${maxDay}`} value={slot.day??''} onChange={e=>{const val=e.target.value===''?'':+e.target.value;setDialog({...dialog,slots:rawSlots.map((item:any,j:number)=>j===idx?{...item,day:val}:item)});}}/></label>
   <label className="grow">{language==='VI'?`Tiền tố #${idx+1} (tùy chọn)`:`Prefix #${idx+1} (optional)`}<input placeholder="Mid / End" value={slot.prefix??''} onChange={e=>{const val=e.target.value;setDialog({...dialog,slots:rawSlots.map((item:any,j:number)=>j===idx?{...item,prefix:val}:item)});}}/></label>
   {rawSlots.length>1&&<button type="button" className="danger" aria-label={t('Delete')} onClick={()=>setDialog({...dialog,slots:rawSlots.filter((_:any,j:number)=>j!==idx)})}><Trash2 size={14}/></button>}
  </div>)}
 </div>
 {slotError&&<small className="error">{slotError}</small>}
 {previewName&&<small style={{color:'#0369a1',fontWeight:600}}>{language==='VI'?'Hiển thị: ':'Preview: '}{previewName}{previewIsos.length?` (${previewIsos.join(', ')})`:''}</small>}
 {dialog.type==='create'&&<small style={{color:'#475569'}}>{defaultSettingsMonth?(language==='VI'?`Setting sẽ lấy theo tháng mặc định: ${defaultSettingsMonth.name}`:`Settings will follow default month: ${defaultSettingsMonth.name}`):(language==='VI'?`Chưa đặt tháng mặc định (đang lấy theo ${month?.name||'mặc định hệ thống'})`:`No default month set (using ${month?.name||'system defaults'})`)}</small>}
 <button className="primary" disabled={locked||!!slotError||!validYm} onClick={act(async()=>{
  if(slotError||!validYm)throw Error(slotError||'Invalid month or EXGO date.');
  const prefixStr=allPrefixes.join(' / ');
  if(dialog.type==='prefix'){
   const sig=monthPeriodSignature({year:month.year,month:month.month,exgoSlots:normalizedSlots});
   if((ws.months||[]).some((m:any)=>m.id!==month.id&&monthPeriodSignature(m)===sig&&norm(m.prefix||'')===norm(prefixStr)))throw Error(language==='VI'?'Đã tồn tại tháng có cùng ngày EXGO và tiền tố này.':'A month with the same EXGO date(s) and prefix already exists.');
   const exgoDates=normalizedSlots.map((s:any)=>formatIsoDate(month.year,month.month,s.day));
   const name=previewName||formatMonthName(month.year,month.month,normalizedSlots);
   if(await editMonth({exgoSlots:normalizedSlots,day:normalizedSlots[0]?.day??null,exgoDate:exgoDates[0]||'',exgoDates,prefix:prefixStr,name},'Edited month date / prefix'))setDialog(null);
  }else{
   if(!Number.isInteger(dialog.exgoYear)||dialog.exgoYear<2020||dialog.exgoYear>2100||!Number.isInteger(dialog.exgoMonth)||dialog.exgoMonth<1||dialog.exgoMonth>12)throw Error(language==='VI'?'Năm hoặc tháng EXGO bắt đầu không hợp lệ.':'Invalid EXGO start year or month.');
   if(await handleCreateMonth({year:dialog.year,month:dialog.month,exgoSlots:normalizedSlots,prefix:prefixStr,exgoYear:dialog.exgoYear,exgoMonth:dialog.exgoMonth,fallbackMonthId:month?.id||''}))setDialog(null);
  }
 })}>{t('Save')}</button></>;
})()}
{dialog?.type==='user'&&<><label>Email<input type="email" value={dialog.email} onChange={e=>setDialog({...dialog,email:e.target.value})}/></label><label>Name<input value={dialog.name} onChange={e=>setDialog({...dialog,name:e.target.value})}/></label><Picker value={dialog.role} onChange={role=>setDialog({...dialog,role})} options={['admin','user']}/><label className="row"><Checkbox checked={dialog.active} onCheckedChange={b=>setDialog({...dialog,active:b})}/>{t('Active')}</label><button className="primary" disabled={locked} onClick={act(async()=>{await request('/api/users',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(dialog)});await refreshUsers();historyCache.current.clear();setDialog(null);})}>{t('Save')}</button></>}
</DialogContent></Dialog>
<Dialog open={!!imageDialog} onOpenChange={b=>!b&&!serverStop&&setImageDialog(null)}><DialogContent className={"modal wide image-viewer-modal"+(imageDialog?.general?" general-image-viewer-modal":"")}><DialogTitle>{imageDialog?.image.name}</DialogTitle><DialogDescription className="sr-only">{language==='VI'?'Xem hình vật tư':'Material image preview'}</DialogDescription>{imageDialog?.type==='image'&&<>{imageDialog.general?<GeneralImageViewer key={imageDialog.image.id} language={language} src={fileUrl(imageDialog.image.id)} alt={imageDialog.image.name}/>:(<MaterialImage instant loading="eager" language={language} className="full-image" src={fileUrl(imageDialog.image.id)} alt={imageDialog.image.name}/>)}{imageDialog.image.groupNote&&<p className="image-note-text">{imageDialog.image.groupNote}</p>}{imageDialog.image.note&&<p className="image-note-text">{imageDialog.image.note}</p>}{!imageDialog.general&&<><p className="red-legend">{language==='VI'?'Ô đỏ: thông tin cố định, phải giống hình.':'Red: fixed information, must match the image.'}</p><p className="green-legend">{language==='VI'?'Ô xanh lá: thay đổi theo PO, SKU và size.':'Green: changes by PO, SKU and shoe size.'}</p></>}</>}</DialogContent></Dialog>
<Dialog open={results!==null} onOpenChange={b=>!b&&setResults(null)}>
  <DialogContent className="modal wide po-search-modal">
    <DialogTitle>{language==='VI'?'Tìm kiếm PO':'PO Search'}</DialogTitle>
    <DialogDescription className="sr-only">{t('Search processed PO across all months')}</DialogDescription>
    {!results?.length ? (
      <p>{t('No matching POs')}</p>
    ) : (
      <div style={{maxHeight:'68vh',overflowY:'auto',paddingRight:'4px'}}>
        {results.map(({o,m}:any)=>(
          <div
            className="search-result"
            key={m.id+o.id}
            style={{
              display:'grid',
              gridTemplateColumns:'140px 135px 125px minmax(190px, 1fr) auto auto',
              alignItems:'center',
              gap:'12px',
              padding:'10px 4px',
              borderBottom:'1px solid #e2e8f0'
            }}
          >
            <b style={{whiteSpace:'nowrap'}}>{o.factoryPo||o.onPo}</b>
            <span style={{whiteSpace:'nowrap'}}>{o.onPo||'—'}</span>
            <div><CountryLabel value={o.country}/></div>
            <span style={{display:'flex',flexDirection:'column',gap:'2px',lineHeight:1.35}}>
              <span>{m.name}</span>
              {cleanPoNotices
                .filter((n:any)=>noticeKey(n.sourceMonthId,n.poId)===noticeKey(m.id,o.id))
                .map((n:any)=>(
                  <strong className="po-month-search-notice" key={n.poId}>
                    {language==='VI'?'EXGO mới: ':'New EXGO: '}{n.newMonth}
                  </strong>
                ))}
            </span>
            <button style={{whiteSpace:'nowrap'}} onClick={()=>{setResults(null);poInfo([o],m,true);}}>
              {t('PO Information')}
            </button>
            <button style={{whiteSpace:'nowrap'}} onClick={()=>openPoMonth(m,[o])}>
              {language==='VI'?'Mở tháng':'Open month'}
            </button>
          </div>
        ))}
      </div>
    )}
  </DialogContent>
</Dialog>
<Dialog open={unresolvedVersions.length>0} onOpenChange={open=>{if(!open)setUnresolvedVersions([])}}><DialogContent className="modal unresolved-versions-modal"><DialogTitle>{language==='VI'?'Cần chọn version cho tháng':'Select item versions for this month'}</DialogTitle><DialogDescription>{language==='VI'?'Các item sau chưa có đúng một version áp dụng cho '+(month?.name||'')+'. Chọn từng item để mở Master Data và chỉnh Choose months.':'The following items need exactly one version for '+(month?.name||'')+'. Open each item in Master Data and update Choose months.'}</DialogDescription><div className="unresolved-version-list">{unresolvedVersions.map((row:any)=><div className={'unresolved-version-row item-tone-'+itemMaterialTone(items,items.find((item:any)=>norm(item.destination)===norm(row.country)&&item.list_no===row.no)||{})} key={row.country+'|'+row.no}><div><strong>{row.country} · No. {row.no}</strong><div className="unresolved-version-codes">{row.codes.join(' / ')||'—'}</div><small>{row.conflict?(language==='VI'?'Có nhiều version cùng áp dụng':'Multiple versions apply'):(language==='VI'?'Chưa chọn version':'No version selected')}</small></div><button type="button" onClick={()=>{setUnresolvedVersions([]);jumpMissing(row)}}>{language==='VI'?'Mở item':'Open item'}</button></div>)}</div><div className="row right"><button type="button" onClick={()=>setUnresolvedVersions([])}>{language==='VI'?'Đóng':'Close'}</button></div></DialogContent></Dialog>
<Dialog open={versionSyncErrors.length>0} onOpenChange={open=>{if(!open)setVersionSyncErrors([])}}><DialogContent className="modal unresolved-versions-modal"><DialogTitle>{language==='VI'?'Lỗi không đồng bộ version vật tư':'Material version sync mismatch'}</DialogTitle><DialogDescription>{language==='VI'?'Dữ liệu xuất Excel của tháng '+(month?.name||'')+' không khớp với version đang áp dụng trong Master Data. Kiểm tra lại các mục bên dưới:':'The Excel export data for '+(month?.name||'')+' does not match the version applied in Master Data. Review the items below:'}</DialogDescription><div className="unresolved-version-list">{versionSyncErrors.map((row:any)=><div className="unresolved-version-row" key={`${row.country}|${row.no}|${row.exportedCode}`}><div><strong>{row.country} · No. {row.no}</strong><div className="unresolved-version-codes">{language==='VI'?'Excel xuất ra: ':'Exported: '}<b>{row.exportedCode}</b> · {language==='VI'?'Master Data: ':'Master Data: '}<b>{row.expectedCode}</b></div><small>{language==='VI'?'Hãy kiểm tra lại version áp dụng cho tháng trong Master Data.':'Check the version applied to this month in Master Data.'}</small></div><button type="button" onClick={()=>{setVersionSyncErrors([]);jumpMissing(row)}}>{language==='VI'?'Mở item':'Open item'}</button></div>)}</div><div className="row right"><button type="button" onClick={()=>setVersionSyncErrors([])}>{language==='VI'?'Đóng':'Close'}</button></div></DialogContent></Dialog>
<AlertDialog open={!!error} onOpenChange={b=>!b&&setError('')}><AlertDialogContent><AlertDialogTitle>{language==='VI'?'Không thể thực hiện':'Action could not complete'}</AlertDialogTitle><AlertDialogDescription>{error}</AlertDialogDescription><AlertDialogFooter><AlertDialogAction onClick={()=>setError('')}>OK</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
<AlertDialog open={!!confirm} onOpenChange={b=>!b&&setConfirm(null)}><AlertDialogContent><AlertDialogTitle>{confirm?.title}</AlertDialogTitle><AlertDialogDescription>{language==='VI'?'Xác nhận thay đổi này trong workspace hiện tại.':'Confirm this change in the current workspace.'}</AlertDialogDescription><AlertDialogFooter><AlertDialogCancel>{t('Cancel')}</AlertDialogCancel><AlertDialogAction onClick={act(async()=>{await confirm.fn();setConfirm(null);})}>{t('Confirm')}</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
</SidebarProvider></PanelContext.Provider></CountryToneProvider>;
}
function BufferSummary({settings,items,month}:any){
const groups=purchaseBufferSummary(settings,items,month);
return groups.length?<div className="row wrap mt buffer-summary">Buffer{groups.map(g=><div className="buffer-summary-group" key={g.key}><span className="badge">{g.label}: <strong>{g.value}%</strong></span>{g.custom.map(r=><span className="badge buffer-summary-custom" key={r.country+'|'+r.no}>{r.country} · NO. {r.no}: <strong>{r.value}%</strong></span>)}</div>)}</div>:null;
}
function VersionImageGrid({
m,
v,
ws,
items,
month,
monthId,
admin,
locked,
language,
t,
fileUrl,
imageNameWarning,
standardImageVersion,
isPerSkuImage,
uploadImageMonths,
chooseCoverage,
saveImageCoverage,
saveReuse,
saveItemApplication,
upload,
act,
ask,
setImageDialog,
setDialog,
}: any) {
const [collapsedMonths, setCollapsedMonths] = useState<Record<string, boolean>>({});
const toggleMonth = (id: string) =>
setCollapsedMonths((prev) => ({ ...prev, [id]: !prev[id] }));
const sortedImages = useMemo(
() => sortImagesByAppliedMonth(v.images || [], ws.months || []),
[v.images, ws.months]
);
const groups = useMemo(() => {
const map = new Map<string, { id: string; label: string; images: any[]; order: number }>();
const orderedMonths = sortMonths<any>(ws.months || []);
const monthMetaMap = new Map<string, { label: string; order: number }>(
orderedMonths.map((mo: any, idx: number) => [mo.id, { label: shortMonth(mo), order: idx }])
);
    for (const im of sortedImages) {
      const mIds: string[] = Array.isArray(im.months) ? im.months : [];
      const key = mIds.length > 0 ? mIds[0] : 'UNASSIGNED';
      const meta = monthMetaMap.get(key);
      const label =
        key === 'UNASSIGNED'
          ? language === 'VI'
            ? 'Chưa gán'
            : 'Unassigned'
          : meta?.label || key;
      const order = key === 'UNASSIGNED' ? 999999 : (meta?.order ?? 99999);

      if (!map.has(key)) map.set(key, { id: key, label, images: [], order });
      map.get(key)!.images.push(im);
    }

    return [...map.values()].sort((a, b) =>
      a.order !== b.order ? a.order - b.order : a.id.localeCompare(b.id)
    );
}, [sortedImages, ws.months, language]);
const rows = useMemo(() => {
const result: Array<{ id: string; label: string; images: any[]; colorIdx: number }[]> = [];
let currentRow: Array<{ id: string; label: string; images: any[]; colorIdx: number }> = [];
let currentCount = 0;
    groups.forEach((g, idx) => {
      const count = g.images.length;
      if (currentRow.length > 0 && currentCount + count > 5) {
        result.push(currentRow);
        currentRow = [];
        currentCount = 0;
      }
      currentRow.push({ id: g.id, label: g.label, images: g.images, colorIdx: idx });
      currentCount += count;
    });

    if (currentRow.length > 0) result.push(currentRow);
    return result;
}, [groups]);
const isLinkedStandard =
m.destination !== 'STANDARD' && !!standardImageVersion(items, v);
const monthColors = [
{ bg: '#dbeafe', border: '#93c5fd', text: '#1e3a8a', sub: '#334155' },
{ bg: '#dcfce7', border: '#86efac', text: '#14532d', sub: '#334155' },
{ bg: '#fef3c7', border: '#fcd34d', text: '#78350f', sub: '#475569' },
{ bg: '#ede9fe', border: '#c4b5fd', text: '#4c1d95', sub: '#334155' },
{ bg: '#e2e8f0', border: '#94a3b8', text: '#0f172a', sub: '#334155' },
];
const MAX_COLS = 5;
return (
<div style={{ display: 'flex', flexDirection: 'column', gap: '10px', width: '100%' }}>
<div
className="row spread wrap"
style={{
gap: '8px',
alignItems: 'center',
paddingBottom: '6px',
borderBottom: '1px solid #e2e8f0',
}}
>
<span style={{ color: '#334155', fontSize: '13px', fontWeight: 600 }}>
{language === 'VI'
? `Tổng cộng ${sortedImages.length} hình · ${groups.length} tháng`
: `${sortedImages.length} image(s) · ${groups.length} month(s)`}
</span>
        {admin && !isLinkedStandard && (
          <label
            className="upload-zone"
            style={{
              padding: '6px 14px',
              minHeight: 'auto',
              fontSize: '13px',
              display: 'inline-flex',
              alignItems: 'center',
              gap: '6px',
              margin: 0,
              cursor: 'pointer',
            }}
          >
            <Upload size={15} />
            {t('Upload image')}
            <input
              type="file"
              accept="image/*"
              disabled={locked}
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f)
                  act(async () => {
                    const perSku = isPerSkuImage(
                      items,
                      m.destination,
                      m.list_no,
                      v.item_code
                    );
                    const months = uploadImageMonths(m, v, monthId, perSku);
                    const im = await upload(f);
                    const next = structuredClone(items);
                    next
                      .find((a: any) => a.id === m.id)
                      .versions.find((a: any) => a.id === v.id)
                      .images.push({
                        ...im,
                        months,
                        poIds: [],
                        conditions: [],
                        reuse: 'Reusable',
                      });
                    if ((await saveItemApplication(next)) && !months.length)
                      setDialog({
                        type: 'coverage',
                        itemId: m.id,
                        versionId: v.id,
                        imageId: im.id,
                        imageName: im.name,
                        months: monthId ? [monthId] : [],
                        poScope: 'specific',
                        poIds: [],
                        poSearch: '',
                        showAllCountries: false,
                        all: false,
                      });
                  })();
              }}
            />
          </label>
        )}
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', width: '100%' }}>
        {rows.map((rowGroups, rowIdx) => (
          <div
            key={rowIdx}
            style={{
              display: 'grid',
              gridTemplateColumns: `repeat(${MAX_COLS}, minmax(0, 1fr))`,
              gap: '10px',
              width: '100%',
              alignItems: 'stretch',
              boxSizing: 'border-box',
            }}
          >
            {rowGroups.map((g) => {
              const isUnassigned = g.id === 'UNASSIGNED';
              const palette = isUnassigned
                ? { bg: '#e2e8f0', border: '#94a3b8', text: '#1e293b', sub: '#475569' }
                : monthColors[g.colorIdx % monthColors.length];
              const isCollapsed = !!collapsedMonths[g.id];
              const spanCols = Math.min(g.images.length, MAX_COLS);

              return (
                <div
                  key={g.id}
                  style={{
                    gridColumn: `span ${spanCols}`,
                    display: 'flex',
                    flexDirection: 'column',
                    height: isCollapsed ? 'auto' : '100%',
                    border: `1.5px solid ${palette.border}`,
                    borderRadius: '8px',
                    background: '#ffffff',
                    overflow: 'hidden',
                    minWidth: 0,
                    boxSizing: 'border-box',
                  }}
                >
                  <button
                    type="button"
                    onClick={() => toggleMonth(g.id)}
                    title={
                      isCollapsed
                        ? `${g.label} (${language === 'VI' ? 'Mở rộng' : 'Expand'})`
                        : `${g.label} (${language === 'VI' ? 'Thu gọn' : 'Collapse'})`
                    }
                    style={{
                      width: '100%',
                      height: isCollapsed ? 'auto' : '58px',
                      background: palette.bg,
                      padding: '8px 10px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '8px',
                      border: 'none',
                      borderBottom: isCollapsed ? 'none' : `1px solid ${palette.border}`,
                      borderRadius: 0,
                      cursor: 'pointer',
                      boxSizing: 'border-box',
                      minWidth: 0,
                      textAlign: 'left',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        minWidth: 0,
                        flex: 1,
                        gap: '2px',
                      }}
                    >
                      <span
                        title={g.label}
                        style={{
                          fontSize: '12.5px',
                          fontWeight: 700,
                          color: palette.text,
                          lineHeight: 1.3,
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        {g.label}
                      </span>
                      <span style={{ fontSize: '11.5px', fontWeight: 500, color: palette.sub }}>
                        {g.images.length} {language === 'VI' ? 'hình' : 'img'}
                      </span>
                    </div>
                    <span
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                        marginTop: '1px',
                        width: '22px',
                        height: '22px',
                        borderRadius: '5px',
                        background: '#ffffff',
                        border: `1px solid ${palette.border}`,
                        color: palette.text,
                      }}
                    >
                      {isCollapsed ? (
                        <ChevronDown size={14} color={palette.text} />
                      ) : (
                        <ChevronUp size={14} color={palette.text} />
                      )}
                    </span>
                  </button>

                  {!isCollapsed && (
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: `repeat(${spanCols}, minmax(0, 1fr))`,
                        gap: '8px',
                        padding: '8px',
                        alignItems: 'stretch',
                        flex: 1,
                        width: '100%',
                        boxSizing: 'border-box',
                      }}
                    >
                      {g.images.map((im: any) => (
                        <div
                          className="image-card"
                          key={im.id}
                          style={{
                            width: '100%',
                            height: '100%',
                            minWidth: 0,
                            padding: '8px',
                            gap: '8px',
                            background: '#f8fafc',
                            borderRadius: '8px',
                            border: '1px solid #e2e8f0',
                            display: 'flex',
                            flexDirection: 'column',
                            boxSizing: 'border-box',
                            overflow: 'hidden',
                          }}
                        >
                          <div
                            style={{
                              display: 'flex',
                              flexDirection: 'column',
                              gap: '6px',
                              minWidth: 0,
                              width: '100%',
                            }}
                          >
                            <div
                              style={{
                                width: '100%',
                                height: '136px',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                overflow: 'hidden',
                                background: '#ffffff',
                                borderRadius: '6px',
                                border: '1px solid #e2e8f0',
                                padding: '6px',
                                boxSizing: 'border-box',
                              }}
                            >
                              <MaterialImage
                                loading="lazy"
                                language={language}
                                onClick={() => setImageDialog({ type: 'image', image: im })}
                                src={fileUrl(im.id)}
                                alt={im.name}
                                style={{
                                  maxWidth: '100%',
                                  maxHeight: '100%',
                                  width: 'auto',
                                  height: 'auto',
                                  objectFit: 'contain',
                                  display: 'block',
                                  margin: 'auto',
                                }}
                              />
                            </div>

                            <div
                              className={imageNameWarning(im) ? 'invalid-name' : ''}
                              title={imageNameWarning(im) || im.name}
                              style={{
                                fontSize: '12px',
                                fontWeight: 600,
                                lineHeight: 1.35,
                                height: '33px',
                                display: '-webkit-box',
                                WebkitLineClamp: 2,
                                WebkitBoxOrient: 'vertical',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                overflowWrap: 'anywhere',
                                wordBreak: 'break-word',
                                color: imageNameWarning(im) ? '#dc2626' : '#0f172a',
                                width: '100%',
                              }}
                            >
                              {im.name}
                            </div>

                            {(() => {
                              const fullLabel = appliedImageLabels(im, ws.months || []) || '';
                              const poOnly = fullLabel.includes('·')
                                ? fullLabel.split('·').slice(1).join('·').trim()
                                : '';
                              if (!poOnly) return null;
                              return (
                                <span
                                  className="badge"
                                  title={fullLabel}
                                  style={{
                                    fontSize: '11px',
                                    padding: '3px 8px',
                                    lineHeight: 1.3,
                                    whiteSpace: 'nowrap',
                                    overflow: 'hidden',
                                    textOverflow: 'ellipsis',
                                    alignSelf: 'flex-start',
                                    maxWidth: '100%',
                                    boxSizing: 'border-box',
                                  }}
                                >
                                  {poOnly}
                                </span>
                              );
                            })()}
                          </div>

                          <div
                            style={{
                              display: 'flex',
                              flexDirection: 'column',
                              gap: '6px',
                              minWidth: 0,
                              width: '100%',
                              marginTop: 'auto',
                            }}
                          >
                            <div style={{ display: 'flex', gap: '6px', alignItems: 'center' }}>
                              <button
                                type="button"
                                style={{ flex: 1, fontSize: '12px', padding: '5px 8px' }}
                                disabled={!admin || locked || isLinkedStandard}
                                onClick={() => chooseCoverage(m, v, im)}
                              >
                                {t('Image months')}
                              </button>
                              {admin && !isLinkedStandard && (
                                <button
                                  type="button"
                                  className="danger"
                                  title={language === 'VI' ? 'Xóa hình' : 'Delete image'}
                                  style={{ padding: '5px 8px', flexShrink: 0 }}
                                  disabled={locked}
                                  onClick={() =>
                                    ask(t('Delete'), () =>
                                      saveItemApplication(
                                        items.map((a: any) =>
                                          a.id === m.id
                                            ? {
                                                ...a,
                                                versions: a.versions.map((b: any) =>
                                                  b.id === v.id
                                                    ? {
                                                        ...b,
                                                        images: b.images.filter(
                                                          (x: any) => x.id !== im.id
                                                        ),
                                                      }
                                                    : b
                                                ),
                                              }
                                            : a
                                        )
                                      )
                                    )
                                  }
                                >
                                  <Trash2 size={14} />
                                </button>
                              )}
                            </div>

                            {admin &&
                              !im.months.length &&
                              month &&
                              (!v.images.some((a: any) => a.months.includes(monthId)) ||
                                isPerSkuImage(
                                  items,
                                  m.destination,
                                  m.list_no,
                                  v.item_code
                                )) &&
                              !isLinkedStandard && (
                                <button
                                  type="button"
                                  className="primary"
                                  style={{ fontSize: '12px', padding: '5px 8px' }}
                                  disabled={locked}
                                  onClick={() => {
                                    if (
                                      isPerSkuImage(
                                        items,
                                        m.destination,
                                        m.list_no,
                                        v.item_code
                                      )
                                    ) {
                                      chooseCoverage(m, v, im, monthId);
                                      return;
                                    }
                                    act(async () => {
                                      if (
                                        m.versions.length > 1 &&
                                        !v.months.includes(monthId)
                                      )
                                        throw Error('Select version months first');
                                      await saveImageCoverage(
                                        m.id,
                                        v.id,
                                        im.id,
                                        [monthId],
                                        []
                                      );
                                    })();
                                  }}
                                >
                                  {language === 'VI' ? 'Áp dụng ' : 'Apply '}
                                  {shortMonth(month)}
                                </button>
                              )}

                            <div
                              className="reuse-fix-wrap"
                              style={{
                                width: '100%',
                                minWidth: 0,
                                paddingBottom: '4px',
                                overflow: 'visible',
                              }}
                            >
                              <ReuseChoices
                                image={im}
                                rules={ws.reuse}
                                disabled={!admin || locked}
                                t={t}
                                onChange={(updated: any) => saveReuse(m.id, v.id, updated)}
                              />
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        ))}
      </div>
    </div>
);
}