const test=require('node:test');
const assert=require('node:assert/strict');
const {lvgmcHistory,lvgmcUTC,parseStationTime}=require('../js/map-utils.js');
const {stationHourly,forecastSummary}=require('../js/forecast-summary.js');
const {skillObs}=require('../js/model-skill.js');
const {marineGrid,marineUsable}=require('../js/marine.js');
const {createDataCache}=require('../js/data-cache.js');
const {modelFreshness}=require('../js/forecast-sync.js');
const {alertEvents,alertSettings}=require('../js/outlook.js');
const now=Date.parse('2026-12-21T07:00Z'),hour=3600000;

test('LVĢMC unmarked UTC values stay absolute and align with the local chart and verification',()=>{
  const history=lvgmcHistory([{time:'2026-12-21T06:00:00',airTemp:1},{time:'2026-12-21T09:00:00+02:00',airTemp:3}]);
  assert.equal(parseStationTime(history[0].time),now-hour);
  assert.equal(parseStationTime(history[1].time),now);
  assert.equal(lvgmcUTC(history[0].time),history[0].time);
  const station=stationHourly([{lat:57,lon:24,history}],57,24,{nowMs:now,offsetSec:7200});
  assert.equal(station.values.get('2026-12-21T08:00'),1);
  assert.equal(station.values.get('2026-12-21T09:00'),3);
  assert.deepEqual(skillObs(history),{'2026-12-21T08':1,'2026-12-21T09':3});
  assert.deepEqual(skillObs(lvgmcHistory([{airTemp:12,time:'2026-07-01 05:00:00'}])),{'2026-07-01T08':12});
});

test('marine fallback rejects expired, empty or wrong-unit forecasts, accepts zero and keeps gaps',()=>{
  assert.equal(marineUsable({points:[{series:[[new Date(now-hour).toISOString(),1]]}]},now),false);
  const raw={saved:now-hour,data:[{latitude:57,longitude:24,hourly_units:{wave_height:'m',ocean_current_velocity:'km/h'},
    hourly:{time:[now/1000,(now+hour)/1000],wave_height:[0,null],ocean_current_velocity:[2,3]}}]};
  assert.equal(marineUsable(marineGrid(raw,'current'),now),false);
  assert.equal(marineUsable(marineGrid(raw,'temperature'),now),false);
  const grid=marineGrid(raw,'wave');
  assert.ok(marineUsable(grid,now));
  assert.equal(grid.points[0].series[1][1],null);
  assert.equal(Date.parse(grid.fetchedAt),now-hour);
});

test('concurrent cache consumers can read the original successful fetch time',async()=>{
  let t=now,calls=0;
  const load=createDataCache({now:()=>t,fetcher:async()=>{calls++;return {ok:true,json:async()=>[2]};}});
  const [plain,timed]=await Promise.all([load('a','/',hour),load('a','/',hour,true)]);
  t+=60000;
  assert.deepEqual(plain,[2]);
  assert.deepEqual(timed,{saved:now,data:[2]});
  assert.deepEqual(await load('a','/',hour,true),timed);
  assert.equal(calls,1);
});

test('freshness distinguishes new, pending, downloaded, missing and stale model data',()=>{
  const check=(age,runAge,checkedAt=now)=>modelFreshness(age==null?null:{at:now-age},'a',
    {models:{a:runAge==null?null:(now-runAge)/1000},checkedAt},now);
  assert.equal(check(0,hour),'current');
  assert.equal(check(hour,hour/2),'newer');
  assert.equal(check(hour,60000),'pending');
  assert.equal(check(0,null),'downloaded');
  assert.equal(check(hour,hour*2,now-hour),'unchecked');
  assert.equal(check(null,hour),'missing');
  assert.equal(check(13*hour,hour),'old');
});

test('personal alerts use selected limits, align accumulated precipitation, and flag missing inputs',()=>{
  const time=Array.from({length:38},(_,i)=>new Date(now+i*hour).toISOString().slice(0,16));
  const hourly={time,temperature_2m:time.map(()=>-2),snowfall:time.map(()=>0),
    precipitation:time.map((_,i)=>i===4?1:0),wind_gusts_10m:time.map(()=>15),weather_code:time.map((_,i)=>i===6?95:3)};
  const s=forecastSummary({a:{hourly}},{nowMs:now});
  const prefs=alertSettings({frost:true,cold:-5,wind:true,storm:true,ice:true,gust:999});
  assert.equal(prefs.gust,15);
  const {events,incomplete}=alertEvents(s.near,prefs);
  assert.equal(incomplete,false);
  assert.deepEqual(events.map(e=>[e.key,e.slot.time]),[['wind',time[0]],['storm',time[5]],['ice',time[3]]]);
  assert.equal(s.windows[0].from,time[3]);
  assert.equal(s.windows[0].to,time[4]);
  assert.equal(alertEvents([],prefs,{level:'ice'}).events[0].key,'road');
  assert.equal(alertEvents([],prefs).incomplete,true);
  assert.deepEqual(alertEvents([],alertSettings(),{level:'ice'}).events,[]);
});

test('climate normals use the same calendar day across leap years and summer time',()=>{
  const {climateDay}=require('../js/pure.js');
  assert.equal(climateDay('2024-02-29'),60);
  assert.equal(climateDay('2025-03-01'),61);
  assert.equal(climateDay('2024-08-01'),climateDay('2025-08-01'));
  assert.equal(climateDay('2025-12-31'),366);
});
