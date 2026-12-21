// Precipitation timing and local opt-in alerts use the same hour slots as Today.
const alertChoices={cold:[0,-2,-5,-10,-15,-20,-25],gust:[10,15,20,25,30]};
const alertTypes=['frost','wind','storm','ice'];
function alertSettings(input){
  const settings={};
  for(const key of alertTypes)settings[key]=input?.[key]===true;
  for(const [key,values] of Object.entries(alertChoices))
    settings[key]=values.includes(input?.[key])?input[key]:key==='cold'?0:15;
  return settings;
}
function alertEvents(slots,prefs,road){
  const hours=slots.slice(0,24),events=[];
  const triggers={
    frost:s=>s.t==null?null:s.t<=prefs.cold,
    wind:s=>s.gust==null?null:s.gust>=prefs.gust,
    storm:s=>s.thunder==null?null:s.thunder>=1/3,
    ice:s=>s.p==null||s.t==null?null:s.kind==='freezing',
  };
  if(prefs.ice&&road?.level==='ice')events.push({key:'road'});
  let incomplete=false;
  for(const key of alertTypes.filter(k=>prefs[k])){
    const matches=triggers[key],slot=hours.find(matches);
    if(slot)events.push({key,slot});
    else if(hours.length<24||hours.some(s=>matches(s)==null))incomplete=true;
  }
  return {events,incomplete};
}
let outlookSummary=null,personalPrefs=alertSettings();
function initPersonalAlerts(){
  try{personalPrefs=alertSettings(JSON.parse(localStorage.getItem('meteo_alerts')));}catch{}
  const controls=$('alertPrefs');
  for(const field of controls.querySelectorAll('[name]')){
    const key=field.name;
    if(field.type==='checkbox')field.checked=personalPrefs[key];
    else{
      for(const value of alertChoices[key])field.add(new Option(value+(key==='cold'?' °C':' m/s'),value));
      field.value=personalPrefs[key];
    }
    field.onchange=()=>{
      personalPrefs[key]=field.type==='checkbox'?field.checked:Number(field.value);
      try{localStorage.setItem('meteo_alerts',JSON.stringify(personalPrefs));}catch{}
      renderPersonalAlerts();
    };
  }
}
function outlookTime(value){
  const [day,clock]=chartTimeLabel(value,LOCALE);
  return (day===chartTimeLabel(outlookSummary.near[0].time,LOCALE)[0]?'':day+' ')+clock+utcMark();
}
function renderPersonalAlerts(){
  const box=$('personalAlerts'),s=outlookSummary;
  box.hidden=!alertTypes.some(k=>personalPrefs[k]);
  if(box.hidden)return;
  box.replaceChildren();
  if(!s?.ok){box.textContent=t('alert.missing');return;}
  if(!outlookFresh()){box.textContent=t('alert.old');return;}
  const road=nearLatvia()?roadIceSummary(_lvcStations,S.lat,S.lon):null;
  const {events,incomplete}=alertEvents(s.near,personalPrefs,road);
  for(const {key,slot} of events){
    const value=key==='wind'?fmtNum(slot.gust,1)+' m/s':key==='frost'?fmtTemp(slot.t,1):'';
    const when=slot?(slot===s.near[0]?t('today.now'):outlookTime(slot.time)):'';
    box.append(envNode('div',[t('alert.'+key),value,when].filter(Boolean).join(' · '),'alert-hit'));
  }
  if(incomplete)box.append(envNode('div',t('alert.missing')));
  else if(!events.length)box.textContent=t('alert.none');
}
function outlookFresh(){
  return Object.values(S.data).some(d=>Date.now()-d.at<FS_MODEL_MAX_AGE);
}
function renderOutlook(s){
  outlookSummary=s;
  renderPersonalAlerts();
  const el=$('rainOutlook');
  el.hidden=!s?.ok||!outlookFresh();
  if(el.hidden)return;
  const w=s.windows[0];
  if(!w){
    el.textContent=t(s.near.length===36&&s.near.every(h=>h.pn>0)?'out.dry':'out.missing');
    return;
  }
  const from=w.start===0?t('today.now'):outlookTime(w.from);
  const to=s.near[w.end]?.pn?outlookTime(w.to):t('out.later');
  el.replaceChildren(envNode('strong',t(w.likely?'out.wet':'out.maybe')+' · '+from+' – '+to),
    envNode('span',t('out.agree',{n:Math.round(w.share*100)})));
}
if(typeof module!=='undefined')module.exports={alertEvents,alertSettings};
else initPersonalAlerts();
