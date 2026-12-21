// ─── PURE HELPERS ──────────────────────────────────────────────────────────
// No DOM, no i18n, no globals. Loaded early in the browser; also require()-able
// from Node for unit tests (see test/pure.test.js).

// Temperature -> CSS colour class
function tempCls(v){
  if(v==null)return '';
  if(v>=28)return 'tc-hot';
  if(v>=18)return 'tc-warm';
  if(v>=8) return 'tc-cool';
  return 'tc-cold';
}

// WMO weather interpretation code -> icon/text key
function wKey(c){
  if(c==null)return null;
  if(c<=1)return 'clear';
  if(c<=3)return 'partly';
  if(c<=9)return 'fog';
  if(c<=19)return 'rain';
  if(c<=29)return 'snow';
  if(c<=49)return 'fog';
  if(c<=59)return 'drizzle';
  if(c<=69)return 'rain';
  if(c<=79)return 'snow';
  if(c<=82)return 'rain';
  if(c<=99)return 'thunder';
  return 'thunder';
}

// 16-point compass index (0 = N, clockwise) for a bearing in degrees
function compassIndex(deg){
  return ((Math.round(deg/22.5)%16)+16)%16;
}

// Great-circle distance in km between two WGS84 points
function haversineKm(lat1,lon1,lat2,lon2){
  const R=6371,toRad=d=>d*Math.PI/180;
  const dLat=toRad(lat2-lat1),dLon=toRad(lon2-lon1);
  const a=Math.sin(dLat/2)**2+Math.cos(toRad(lat1))*Math.cos(toRad(lat2))*Math.sin(dLon/2)**2;
  return R*2*Math.atan2(Math.sqrt(a),Math.sqrt(1-a));
}

// Fraction through the lunar synodic cycle (0 = new, 0.5 = full) at epoch ms
function moonPhaseFrac(nowMs){
  const ref=Date.parse('2000-01-06T18:14:00Z'), cycle=29.53058867;
  const days=(((nowMs-ref)/86400000)%cycle+cycle)%cycle;
  return days/cycle;
}

// Warming-stripes colour: z = (year mean - baseline) / sd, mapped blue->white->red.
// Diverging: interpolate from the neutral mid toward the cold or warm endpoint.
function stripeColor(z){
  const tt=Math.max(-1,Math.min(1,z/3));
  const mid=[245,245,245], cold=[8,48,107], warm=[103,0,13];
  const end=tt<0?cold:warm;
  const f=Math.abs(tt);
  return `rgb(${Math.round(mid[0]+(end[0]-mid[0])*f)},${Math.round(mid[1]+(end[1]-mid[1])*f)},${Math.round(mid[2]+(end[2]-mid[2])*f)})`;
}

const _avg=a=>a.reduce((s,v)=>s+v,0)/a.length;

// Use a single leap-year calendar so 1 March is always day 61, including
// years with no 29 February. UTC avoids a fractional day during summer time.
const climateDay=date=>(Date.parse('2000-'+date.slice(5,10)+'T00:00Z')-Date.UTC(2000,0,0))/864e5;

// Reduce daily-mean temperature series to {annual, doyClim, centre, sd} for the Climate tab
function processClimate(time,mean){
  const byYear={}, doySum=new Array(367).fill(0), doyCnt=new Array(367).fill(0);
  // A year counts as complete only once its 31 December is in: the archive runs about
  // a week behind, and a year missing its last weeks of December reads too warm
  const ended=new Set();
  for(let i=0;i<time.length;i++){
    const v=mean[i]; if(v==null)continue;
    const s=time[i], y=+s.slice(0,4);
    (byYear[y]=byYear[y]||[]).push(v);
    if(s.slice(5,10)==='12-31')ended.add(y);
    if(y>=1991&&y<=2020){
      const doy=climateDay(s);
      doySum[doy]+=v; doyCnt[doy]++;
    }
  }
  const thisYear=new Date().getFullYear();
  const annual=Object.keys(byYear).map(Number).sort((a,b)=>a-b).map(y=>({
    year:y, mean:_avg(byYear[y]), full:ended.has(y)&&byYear[y].length>=350
  })).filter(a=>a.full||a.year>=thisYear-1); // last year stays, as partial, until its December is in
  const doyClim=new Array(367).fill(null);
  for(let d=1;d<=366;d++){
    let s=0,c=0;
    for(let k=-7;k<=7;k++){const dd=((d+k-1)%366+366)%366+1; if(doyCnt[dd]){s+=doySum[dd]/doyCnt[dd];c++;}}
    if(c)doyClim[d]=s/c;
  }
  const base=annual.filter(a=>a.year>=1961&&a.year<=1990&&a.full);
  const centre=base.length?_avg(base.map(a=>a.mean)):_avg(annual.map(a=>a.mean));
  const mn=_avg(annual.map(a=>a.mean));
  const sd=Math.sqrt(_avg(annual.map(a=>(a.mean-mn)**2)))||1;
  return {annual,doyClim,centre,sd};
}

// Are two {lat,lon} within ~2 km of each other
const sameLoc=(a,b)=>Math.abs(a.lat-b.lat)<0.02&&Math.abs(a.lon-b.lon)<0.02;

// Median of the finite numbers in a list; null when there are none
function median(values){
  const v=(values||[]).filter(x=>x!=null&&Number.isFinite(+x)).map(Number).sort((a,b)=>a-b);
  if(!v.length)return null;
  const m=v.length>>1;
  return v.length%2?v[m]:(v[m-1]+v[m])/2;
}

// Background colour for a temperature pill or bar (dark text stays readable on it in both themes).
// Linear interpolation between fixed stops, clamped at both ends.
const TEMP_STOPS=[[-20,'#8ea9f5'],[-10,'#a3bdf7'],[0,'#b8d8ef'],[5,'#b6e2cf'],[10,'#d3e59c'],[15,'#efd27d'],[20,'#f2b36b'],[25,'#ee9064'],[30,'#e2716d']];
function tempColor(v){
  if(v==null||!Number.isFinite(+v))return null;
  v=+v;
  if(v<=TEMP_STOPS[0][0])return TEMP_STOPS[0][1];
  for(let i=1;i<TEMP_STOPS.length;i++){
    const [t1,c1]=TEMP_STOPS[i];
    if(v>t1)continue;
    const [t0,c0]=TEMP_STOPS[i-1],f=(v-t0)/(t1-t0);
    const ch=(c,k)=>parseInt(c.slice(1+k*2,3+k*2),16);
    return '#'+[0,1,2].map(k=>Math.round(ch(c0,k)+(ch(c1,k)-ch(c0,k))*f).toString(16).padStart(2,'0')).join('');
  }
  return TEMP_STOPS[TEMP_STOPS.length-1][1];
}

// Synoptic temperature extremes as in SYNOP reports for Europe (WMO Region VI): the day
// maximum covers 06-18 UTC, the night minimum 18-06 UTC. The period shown is the one running
// now or, if it is not running, the one that ended last. Times in ms; to is now while running.
const SYN_HOUR=3600000;
function synopticPeriods(nowMs){
  const d=new Date(nowMs),day0=Date.UTC(d.getUTCFullYear(),d.getUTCMonth(),d.getUTCDate());
  const h=(nowMs-day0)/SYN_HOUR;
  const nightFrom=h>=18?day0+18*SYN_HOUR:day0-6*SYN_HOUR;
  const dayFrom=h>=6?day0+6*SYN_HOUR:day0-18*SYN_HOUR;
  const period=from=>({from,to:Math.min(nowMs,from+12*SYN_HOUR),running:nowMs<from+12*SYN_HOUR});
  return {night:period(nightFrom),day:period(dayFrom)};
}
// Lowest (kind 'min') or highest value of timed samples [{t, lo, hi}] in a period, with its time.
// A sample counts for the period when from < t <= to: an hourly extreme stamped at t covers the
// hour ending at t, so the hours of the period are covered exactly.
function periodExtreme(samples,period,kind){
  let best=null;
  for(const s of samples||[]){
    if(!period||!(s.t>period.from&&s.t<=period.to))continue;
    const v=kind==='min'?s.lo:s.hi;
    if(v==null||!Number.isFinite(v))continue;
    if(!best||(kind==='min'?v<best.v:v>best.v))best={v,t:s.t};
  }
  return best;
}
// The extreme of the period or, while it has no samples yet (a night just begun, a source a few
// hours behind), of the same kind of period a day earlier, marked prev
function latestExtreme(samples,period,kind){
  const x=periodExtreme(samples,period,kind);
  if(x||!period)return x&&{...x,prev:false};
  const day=24*SYN_HOUR,y=periodExtreme(samples,{from:period.from-day,to:period.from-day/2},kind);
  return y&&{...y,prev:true};
}

// The browser's own position, rounded to about 1 km (0.01°). That is finer than any model
// grid, and it is what goes to the data services, into the address bar and into shared links:
// a link then names the neighbourhood, not the house.
const coarseCoord=v=>Math.round(v*100)/100;

// Pressure tendency as in synoptic reports: the change over the 3 hours before a reading.
// samples: [{t:ms,p:hPa|null}] in any order; atMs: the time of the reading. The earlier value
// is the one closest to 3 h before, at most 30 min off. Words follow the usual marine
// forecast steps: under 0.1 hPa steady, to 1.5 slowly, to 3.5 plain, to 6 quickly, above
// that very rapidly. Returns {p,change,key} or null when either end is missing.
function pressureTendency(samples,atMs){
  if(!Array.isArray(samples)||!Number.isFinite(atMs))return null;
  const ok=s=>s&&Number.isFinite(s.t)&&Number.isFinite(s.p);
  const cur=samples.find(s=>ok(s)&&s.t===atMs);
  if(!cur)return null;
  const want=atMs-3*3600000;
  let old=null;
  for(const s of samples){
    if(!ok(s)||Math.abs(s.t-want)>30*60000)continue;
    if(!old||Math.abs(s.t-want)<Math.abs(old.t-want))old=s;
  }
  if(!old)return null;
  const change=Math.round((cur.p-old.p)*10)/10||0,size=Math.abs(change);
  const step=size<0.1?'':size<=1.5?'_slow':size<=3.5?'':size<=6?'_quick':'_rapid';
  return {p:cur.p,change,key:size<0.1?'steady':(change>0?'rise':'fall')+step};
}

// ─── ROAD CONDITION (LVC, DATEX II weatherRelatedRoadConditionType) ──────────
// Every value of the DATEX II 3.x list plus the ones LVC adds (frost, iceOrSnowOnRoad,
// wetAndDirty): [i18n key 'road.<key>', tone for the tag (dry|wet|bad), severity for
// sorting (0 dry .. 5 worst), slippery for drivers (counts in the Today road line)].
// A value not in the list shows as "Cits"/"Other", never as the raw English code.
const ROAD_COND={
  dry:['dry','dry',0,0],
  moist:['moist','wet',1,0],
  notDry:['notdry','wet',1,0],
  wet:['wet','wet',2,0],
  roadSurfaceMelting:['melting','wet',2,0],
  wetAndDirty:['wetdirty','wet',3,0],
  surfaceWater:['water','wet',3,0],
  streamingWater:['streaming','wet',3,0],
  normalWinterConditionsForPedestrians:['winterped','wet',1,0],
  snowOnPavement:['snowped','bad',3,0],
  freezingPavements:['freezeped','bad',3,0],
  wetIcyPavement:['icyped','bad',3,0],
  slushOnRoad:['slush','bad',4,1],
  slushStrings:['slushruts','bad',4,1],
  frost:['frost','bad',4,1],
  rime:['rime','bad',4,1],
  slippery:['slippery','bad',4,1],
  freezingOfWetRoads:['freezewet','bad',4,1],
  snow:['snow','bad',4,1],
  freshSnow:['freshsnow','bad',4,1],
  snowOnTheRoad:['snowroad','bad',4,1],
  looseSnow:['loosesnow','bad',4,1],
  packedSnow:['packedsnow','bad',4,1],
  iceOrSnowOnRoad:['ice','bad',5,1],
  ice:['iceonly','bad',5,1],
  glaze:['glaze','bad',5,1],
  icyPatches:['icypatches','bad',5,1],
  iceWithWheelBarTracks:['iceruts','bad',5,1],
  wetAndIcyRoad:['weticy','bad',5,1],
  iceBuildUp:['icebuild','bad',5,1],
  blackIce:['blackice','bad',5,1],
  freezingRain:['freezerain','bad',5,1],
  deepSnow:['deepsnow','bad',5,1],
  snowDrifts:['drifts','bad',5,1],
  other:['other','dry',0.5,0],
};
function roadCond(c){
  const r=c==null||c===''?null:(Object.prototype.hasOwnProperty.call(ROAD_COND,c)?ROAD_COND[c]:ROAD_COND.other);
  return r&&{key:'road.'+r[0],tone:r[1],severity:r[2],slippery:!!r[3]};
}

if(typeof module!=='undefined'&&module.exports){
  module.exports={tempCls,wKey,compassIndex,haversineKm,moonPhaseFrac,stripeColor,climateDay,processClimate,sameLoc,_avg,median,tempColor,synopticPeriods,periodExtreme,latestExtreme,pressureTendency,coarseCoord,ROAD_COND,roadCond};
}
