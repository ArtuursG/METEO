// Verification of forecasts issued 1–3 days earlier. Both archives use UTC hours,
// including the two different instants that share a local hour when summer time ends.
const historyDay=86400000;
const historyDate=ms=>new Date(ms).toISOString().slice(0,10);
const historyLeads=[1,2,3];
const historyFresh=(end,now)=>end<=now&&now-end<3*historyDay;

function historyScores(archive,stationId,chunks,days,ids){
  const obs=archive.stations[stationId],start=Date.parse(archive.start);
  const end=start+archive.days*historyDay,from=end-days*historyDay;
  const samples=new Map();
  for(const {hourly} of chunks){
    hourly.time.forEach((time,i)=>{
      const stamp=Date.parse(time+'Z');
      if(!(stamp>=from&&stamp<end))return;
      const reading=obs[(stamp-start)/3600000];
      if(Number.isFinite(reading))samples.set(stamp,{hourly,i,temp:reading/10});
    });
  }
  const scores=historyLeads.map(day=>{
    const rows=[];
    for(const id of ids){
      const key='temperature_2m_previous_day'+day+'_'+id;
      let sum=0,abs=0,n=0;
      for(const {hourly,i,temp} of samples.values()){
        const value=hourly[key]?.[i];
        if(!Number.isFinite(value))continue;
        sum+=value-temp;abs+=Math.abs(value-temp);n++;
      }
      if(n>=days*12)rows.push({id,n,mae:abs/n,bias:sum/n});
    }
    return rows.sort((a,b)=>a.mae-b.mae);
  });
  return {scores,end,from,days};
}

// Each 24-hour band uses the corresponding lead. A minimum error of 0.5 °C
// prevents a near-perfect short sample from dominating the other models.
function weightedTemperatures(data,result,now=Date.now()){
  const ref=Object.values(data)[0];
  if(!ref||!result||!historyFresh(result.end,now))return [];
  const hour=Math.floor((now+(ref.utcOffset||0)*1000)/3600000);
  return ref.hourly.time.map((time,i)=>{
    const ahead=Date.parse(time+'Z')/3600000-hour;
    const rows=result.scores[Math.floor(ahead/24)];
    let sum=0,total=0,n=0;
    for(const {id,mae} of rows||[]){
      const model=data[id],temp=model?.hourly?.temperature_2m?.[i];
      if(!Number.isFinite(temp)||model.hourly.time[i]!==time||!Number.isFinite(mae))continue;
      if(Number.isFinite(model.at)&&now-model.at>=12*3600000)continue;
      const w=1/Math.max(0.5,mae);
      sum+=w*temp;total+=w;n++;
    }
    return n>=3?Math.round(sum/total*10)/10:null;
  });
}

// Keep only the current station's weekly responses in memory. All periods end
// on the same UTC day, so a change of period can reuse previously loaded weeks.
let historyState={},historyJob=null;
const historyCache=new Map();
function historyUrl(station,from,end,ids){
  return 'https://previous-runs-api.open-meteo.com/v1/forecast?latitude='+station.lat+'&longitude='+station.lon+
    '&start_date='+historyDate(from)+'&end_date='+historyDate(end-historyDay)+
    '&hourly='+historyLeads.map(day=>'temperature_2m_previous_day'+day).join(',')+'&models='+ids.join(',');
}
function resetHistory(){
  historyJob?.abort();
  historyJob=null;
  historyState={place:skillPlace()};
  $('historyWeight').checked=false;
  historyCache.clear();
  renderHistory();
}
function syncHistory(){
  if(historyState.place!==skillPlace())resetHistory();
  else renderHistory();
}
async function runHistory(){
  if(historyJob){resetHistory();return;}
  const place=skillPlace(),days=Number($('historyDays').value),job=new AbortController();
  historyJob=job;
  historyState={place,days,progress:0};
  $('historyWeight').checked=false;
  renderHistory();rebuildTempChart();
  async function get(url){
    const timer=setTimeout(()=>job.abort(),45000);
    try{
      const response=await fetch(url,{signal:job.signal,cache:'no-cache'});
      if(!response.ok)throw new Error('HTTP '+response.status);
      return await response.json();
    }finally{clearTimeout(timer);}
  }
  try{
    await ensureLvgmcStations();
    if(historyJob!==job||place!==skillPlace())return;
    const pick=pickSkillStation(_lvgmcStations,S.lat,S.lon);
    if(!pick){historyState.error='history.none';return;}
    const {station,dist}=pick;
    const archive=await get('data/observations.json');
    if(historyJob!==job||place!==skillPlace())return;
    if(!archive.stations?.[station.id]||archive.days<days){historyState.error='history.none';return;}
    const ids=MODELS.map(m=>m.id),chunks=[];
    const last=Date.parse(archive.start)+archive.days*historyDay;
    if(!Number.isFinite(last)||last>Date.now())throw new Error('Invalid observation period');
    for(let n=0;n<days;n+=7){
      const end=last-n*historyDay,from=Math.max(last-archive.days*historyDay,end-7*historyDay);
      const url=historyUrl(station,from,end,ids);
      if(!historyCache.has(url)){
        const part=await get(url);
        if(historyJob!==job||place!==skillPlace())return;
        if(!part.hourly?.time?.length||part.utc_offset_seconds!==0)throw new Error('Invalid previous runs');
        if(historyCache.size>=13)historyCache.delete(historyCache.keys().next().value);
        historyCache.set(url,part);
      }
      chunks.push(historyCache.get(url));
      historyState.progress=Math.min(n+7,days);
      renderHistory();
    }
    historyState={place,station,dist,...historyScores(archive,station.id,chunks,days,ids)};
  }catch(e){
    if(historyJob===job)historyState.error='history.error';
  }finally{
    if(historyJob===job){
      historyJob=null;
      if(place!==skillPlace())resetHistory();
      else renderHistory();
    }
  }
}
function renderHistory(){
  const state=historyState,region=skillInArea(S.lat,S.lon);
  const lead=Number($('historyLead').value),rows=state.scores?.[lead-1];
  const ready=!!state.scores&&state.place===skillPlace(),fresh=ready&&historyFresh(state.end,Date.now());
  $('historyDays').disabled=!!historyJob;
  $('historyRun').disabled=!region;
  $('historyRun').textContent=t(historyJob?'history.stop':'history.run');
  $('historyTable').hidden=!ready||!rows.length;
  $('historyWeights').hidden=!fresh||!state.scores.some(r=>r.length>=3);
  const body=$('historyBody'),info=$('historyStatus');
  body.replaceChildren();
  if(!region||state.error){info.textContent=t(state.error||'history.none');return;}
  if(historyJob){info.textContent=t('history.progress',{n:state.progress,total:state.days});return;}
  if(!ready){info.textContent='';return;}
  info.textContent=[state.station.name,fmtNum(state.dist,1)+' km',historyDate(state.from)+' – '+historyDate(state.end-historyDay)+' UTC',
    fresh?'':t('history.stale'),rows.length?'':t('history.few')].filter(Boolean).join(' · ');
  for(const row of rows){
    const tr=envNode('tr');
    for(const value of [MODELS.find(m=>m.id===row.id).name,fmtNum(row.mae,2)+' °C',fmtNum(row.bias,2)+' °C',row.n])
      tr.append(envNode('td',value));
    body.append(tr);
  }
}
function weightedLine(data){
  const note=$('tempWeighted'),state=historyState;
  note.hidden=true;
  if(!$('historyWeight').checked||state.place!==skillPlace())return [];
  const values=weightedTemperatures(data,state);
  if(!values.some(Number.isFinite))return [];
  const label=t('history.line',{days:state.days,station:state.station.name});
  note.textContent=label;note.hidden=false;
  return [{label,data:values,borderColor:cssVar('--acc'),borderWidth:3,borderDash:[7,3],pointRadius:0,order:-1}];
}
if(typeof module!=='undefined')module.exports={historyScores,weightedTemperatures,historyUrl,historyFresh};
else{
  $('historyDays').onchange=()=>{
    historyState={place:skillPlace()};
    $('historyWeight').checked=false;
    renderHistory();rebuildTempChart();
  };
  $('historyLead').onchange=renderHistory;
  $('historyWeight').onchange=()=>rebuildTempChart();
  $('historyRun').onclick=runHistory;
  $('historyChart').onclick=()=>openTab('temp');
}
