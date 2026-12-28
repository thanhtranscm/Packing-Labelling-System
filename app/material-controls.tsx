'use client';
import MaterialImage from './material-image';
import ImageNote from './image-note';
import {imageNameIssue,shortMonth,appliedImageLabels} from '@/lib/image-application';
import {sortMonths,sortImagesByAppliedMonth} from '@/lib/month-order';
import {useState,useEffect,useRef} from 'react';
import {Checkbox} from '@/components/ui/checkbox';
import {Popover,PopoverTrigger,PopoverContent} from '@/components/ui/popover';
import {reuseState,standardImageVersion,materialImageNote} from '@/lib/material-state';

const FILTER_STORAGE_KEY='pls-image-app-filter';

function loadSavedImageFilter(){
  try{
    const raw=sessionStorage.getItem(FILTER_STORAGE_KEY);
    if(!raw)return null;
    const parsed=JSON.parse(raw);
    return {
      allMonths:typeof parsed.allMonths==='boolean'?parsed.allMonths:true,
      chosenMonths:Array.isArray(parsed.chosenMonths)?parsed.chosenMonths:[],
      expandedGroups:Array.isArray(parsed.expandedGroups)?parsed.expandedGroups:[],
    };
  }catch{
    return null;
  }
}

export function ReuseChoices({image,rules,onChange,disabled,t}:any){
  const chosen=image.conditions||[];
  const status=reuseState(image,rules);
  const selectedRules=rules.filter((r:any)=>chosen.includes(r.id||r.text));
  const [expanded,setExpanded]=useState(false);

  const summaryText=selectedRules.length>0
    ? selectedRules.map((r:any)=>r.text).join(' • ')
    : '';

  return (
    <div className={'reuse-inline reuse-'+status.replaceAll(' ','-')} style={{width:'100%'}}>
      <Popover open={expanded&&!disabled} onOpenChange={setExpanded} modal={false}>
        <PopoverTrigger asChild>
          <button
            type="button"
            className="reuse-inline-trigger"
            disabled={disabled}
            title={summaryText||t(status)}
            style={{
              width:'100%',
              padding:'6px 10px',
              display:'flex',
              flexDirection:'column',
              alignItems:'flex-start',
              justifyContent:'center',
              gap:'3px',
              textAlign:'left',
              borderRadius:'6px',
              boxSizing:'border-box',
              height:'auto',
              minHeight:'fit-content',
              lineHeight:1.35,
            }}
          >
            <span
              style={{
                display:'flex',
                alignItems:'center',
                gap:'4px',
                fontSize:'11px',
                fontWeight:600,
                width:'100%',
                textAlign:'left',
                margin:0,
                padding:0,
              }}
            >
              <span>{t(status)}</span>
              {selectedRules.length>0&&(
                <span style={{fontSize:'10px',fontWeight:700,opacity:0.85,flexShrink:0}}>
                  ({selectedRules.length})
                </span>
              )}
            </span>

            {selectedRules.length>0&&(
              <span
                style={{
                  display:'block',
                  width:'100%',
                  fontSize:'10px',
                  fontWeight:400,
                  lineHeight:1.3,
                  color:'#991b1b',
                  whiteSpace:'normal',
                  wordBreak:'break-word',
                  textAlign:'left',
                  margin:0,
                  padding:0,
                }}
              >
                {summaryText}
              </span>
            )}
          </button>
        </PopoverTrigger>
        <PopoverContent
          align="start"
          sideOffset={4}
          style={{
            width:'240px',
            padding:'8px',
            display:'flex',
            flexDirection:'column',
            gap:'6px',
            zIndex:50,
          }}
        >
          <div style={{fontSize:'11px',fontWeight:700,color:'#334155',borderBottom:'1px solid #e2e8f0',paddingBottom:'4px'}}>
            {t('Reuse criteria')}
          </div>
          {rules.map((r:any,i:number)=>{
            const ruleKey=r.id||r.text;
            const isChecked=chosen.includes(ruleKey);
            return (
              <label
                className={'row reuse-rule '+(isChecked?r.blocks?'rule-blocked':'rule-conditional':'')}
                key={ruleKey}
                style={{fontSize:'11px',lineHeight:1.3,cursor:'pointer',alignItems:'flex-start',gap:'6px'}}
              >
                <Checkbox
                  disabled={disabled}
                  checked={isChecked}
                  onCheckedChange={b=>onChange({
                    ...image,
                    conditions:b?[...chosen,ruleKey]:chosen.filter((id:string)=>id!==ruleKey),
                    reuse:undefined
                  })}
                />
                <span>{i+1}. {r.text}</span>
              </label>
            );
          })}
        </PopoverContent>
      </Popover>
    </div>
  );
}

export function ImageApplication({items,months,rules,admin,onChange,onNavigate,onOpen,onError,onReuse,onNote,onGroupNote,t,language}:any){
  const [chosenMonths,setChosenMonths]=useState<string[]>(()=>loadSavedImageFilter()?.chosenMonths||[]);
  const [allMonths,setAllMonths]=useState<boolean>(()=>loadSavedImageFilter()?.allMonths??true);
  const [expandedGroups,setExpandedGroups]=useState<Set<string>>(()=>new Set(loadSavedImageFilter()?.expandedGroups||[]));
  const resultsRef=useRef<HTMLDivElement>(null);

  useEffect(()=>{
    try{
      sessionStorage.setItem(
        FILTER_STORAGE_KEY,
        JSON.stringify({
          allMonths,
          chosenMonths,
          expandedGroups:[...expandedGroups],
        })
      );
    }catch{}
  },[allMonths,chosenMonths,expandedGroups]);

  const visibleImage=(im:any)=>allMonths||im.months.some((id:string)=>months.some((m:any)=>m.id===id)&&chosenMonths.includes(id));
  const key=(m:any,v:any,im:any)=>m.id+'|'+v.id+'|'+im.id;
  const groups=items
    .filter((m:any)=>m.versions.some((v:any)=>v.images.length)&&!(m.destination!=='STANDARD'&&items.some((s:any)=>s.destination==='STANDARD'&&s.list_no===m.list_no&&s.item_code===m.item_code)))
    .sort((a:any,b:any)=>a.destination===b.destination?a.list_no-b.list_no:a.destination==='STANDARD'?-1:b.destination==='STANDARD'?1:a.destination.localeCompare(b.destination));

  return (
    <div className="image-application">
      <div className="row wrap image-month-filter">
        <label className="row">
          <Checkbox
            checked={allMonths}
            onCheckedChange={b=>{
              setAllMonths(b===true);
              setChosenMonths([]);
            }}
          />
          {language==='VI'?'Toàn bộ tháng':'All months'}
        </label>
        {sortMonths<any>(months).map((m:any)=>(
          <label className="row" key={m.id}>
            <Checkbox
              checked={!allMonths&&chosenMonths.includes(m.id)}
              onCheckedChange={b=>{
                setAllMonths(false);
                setChosenMonths(current=>{
                  const next=b?[...new Set([...current,m.id])]:current.filter(id=>id!==m.id);
                  if(!next.length)setAllMonths(true);
                  return next;
                });
              }}
            />
            {shortMonth(m)}
          </label>
        ))}
      </div>

      <div className="image-filter-results" ref={resultsRef}>
        {!groups.some((m:any)=>m.versions.some((v:any)=>v.images.some(visibleImage)))&&(
          <div className="empty">
            {language==='VI'?'Không có hình áp dụng cho tháng đã chọn.':'No images applied to the selected months.'}
          </div>
        )}

        {groups.map((m:any)=>(
          <section className="group-box image-material-group" key={m.id} hidden={!m.versions.some((v:any)=>v.images.some(visibleImage))}>
            <div className="image-group-header">
              <button
                type="button"
                className="image-group-toggle"
                aria-expanded={expandedGroups.has(m.id)}
                aria-controls={'image-group-'+m.id}
                onClick={()=>setExpandedGroups(current=>{
                  const next=new Set(current);
                  if(next.has(m.id))next.delete(m.id);else next.add(m.id);
                  return next;
                })}
              >
                <span aria-hidden="true">{expandedGroups.has(m.id)?'−':'+'}</span>
                <span className="image-group-title">{m.destination} · No.{m.list_no}</span>
              </button>
              <ImageNote group image={{id:m.id,note:m.imageNote||''}} admin={admin} vi={language==='VI'} onSave={(note:string)=>onGroupNote(m.id,note)}/>
              <span className="badge">
                {m.versions.reduce((a:number,v:any)=>a+v.images.filter(visibleImage).length,0)} {language==='VI'?'hình':'images'}
              </span>
            </div>

            <div className="image-group-body" id={'image-group-'+m.id} hidden={!expandedGroups.has(m.id)}>
              <div className="row right image-group-actions">
                <button onClick={()=>onNavigate(m)}>
                  {language==='VI'?'Mở Master Data':'Open Master Data'}
                </button>
              </div>
              <div
                className="image-grid"
                style={{
                  display:'grid',
                  gridTemplateColumns:'repeat(auto-fill, minmax(175px, 1fr))',
                  gap:'8px',
                  alignItems:'stretch',
                }}
              >
                {sortImagesByAppliedMonth(
                  m.versions.flatMap((v:any)=>v.images.filter(visibleImage).map((im:any)=>({v,im}))),
                  months,
                  (entry:any)=>entry.im.months||[]
                ).map(({v,im}:any)=>(
                  <div
                    className="image-card"
                    key={key(m,v,im)}
                    style={{
                      padding:'7px',
                      gap:'5px',
                      display:'flex',
                      flexDirection:'column',
                      justifyContent:'space-between',
                      boxSizing:'border-box',
                      minWidth:0,
                    }}
                  >
                    <div style={{display:'flex',flexDirection:'column',gap:'4px',minWidth:0}}>
                      <b style={{fontSize:'11px',color:'#0f172a'}}>{v.item_code}</b>
                      <div
                        style={{
                          width:'100%',
                          height:'120px',
                          display:'flex',
                          alignItems:'center',
                          justifyContent:'center',
                          overflow:'hidden',
                          background:'#fff',
                          border:'1px solid #e2e8f0',
                          borderRadius:'6px',
                          padding:'4px',
                          boxSizing:'border-box',
                        }}
                      >
                        <MaterialImage
                          language={language}
                          onClick={()=>onOpen({...im,groupNote:materialImageNote(items,m,v)})}
                          src={'/api/files?id='+encodeURIComponent(im.id)}
                          alt={im.name}
                          style={{
                            maxWidth:'100%',
                            maxHeight:'100%',
                            width:'auto',
                            height:'auto',
                            objectFit:'contain',
                            display:'block',
                            margin:'auto',
                          }}
                        />
                      </div>
                      <small
                        className={imageNameIssue(im,months)?'invalid-name':''}
                        title={im.name}
                        style={{
                          fontSize:'10px',
                          lineHeight:1.25,
                          whiteSpace:'nowrap',
                          overflow:'hidden',
                          textOverflow:'ellipsis',
                        }}
                      >
                        {im.name}
                      </small>
                      {materialImageNote(items,m,v)&&<p className="image-note-text">{materialImageNote(items,m,v)}</p>}
                      <ImageNote image={im} admin={admin} vi={language==='VI'} onSave={(note:string)=>onNote(m.id,v.id,im.id,note)}/>
                    </div>

                    <div style={{display:'flex',flexDirection:'column',gap:'4px',marginTop:'2px'}}>
                      <div className="row wrap" style={{gap:'3px'}}>
                        {im.months.length>0&&(
                          <span
                            className="badge applied-month"
                            style={{
                              fontSize:'11px',
                              fontWeight:700,
                              padding:'3px 7px',
                              background:'#1d4ed8',
                              color:'#ffffff',
                              borderRadius:'5px',
                              lineHeight:1.25,
                            }}
                          >
                            {appliedImageLabels(im,months)}
                          </span>
                        )}
                      </div>
                      <ReuseChoices
                        image={im}
                        rules={rules}
                        disabled={!admin}
                        t={t}
                        onChange={(updated:any)=>onReuse(m.id,v.id,updated)}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </section>
        ))}
      </div>
    </div>
  );
}