const test=require('node:test');
const assert=require('node:assert/strict');
const {historyScores,weightedTemperatures,historyUrl}=require('../js/history.js');

const day=86400000,hour=3600000,start=Date.parse('2026-10-24');
const times=Array.from({length:48},(_,i)=>new Date(start+i*hour).toISOString().slice(0,16));

test('UTC matches across the clock change, excludes holes, duplicates and inadequate coverage',()=>{
  const obs=times.map((_,i)=>10*i);
  obs[25]=null;
  const archive={stations:{R:obs},days:2,start:'2026-10-24'};
  const hourly={time:times,temperature_2m_previous_day1_a:times.map((_,i)=>i-2),
    temperature_2m_previous_day1_b:times.map((_,i)=>i===24?null:i+1),
    temperature_2m_previous_day2_a:times.map((_,i)=>i<26?8:null)};
  const result=historyScores(archive,'R',[{hourly},{hourly}],1,['a','b']);
  assert.deepEqual(result.scores[0],[{id:'b',n:22,mae:1,bias:1},{id:'a',n:23,mae:2,bias:-2}]);
  assert.deepEqual(result.scores.slice(1),[[],[]]);
  assert.equal(result.from,start+day);
  assert.equal(result.end,start+2*day);
});

test('previous runs use station coordinates, inclusive dates and three leads',()=>{
  const q=new URL(historyUrl({lat:57,lon:24},start,start+7*day,['a','b'])).searchParams;
  assert.equal(q.get('end_date'),'2026-10-30');
  assert.equal(q.get('latitude'),'57');
  assert.equal(q.get('models'),'a,b');
  assert.equal(q.get('hourly').split(',').length,3);
});

test('weights vary by forecast day and require three available, recent models',()=>{
  const now=start+day;
  const model=t=>({utcOffset:7200,hourly:{time:Array.from({length:75},(_,i)=>new Date(now+i*hour).toISOString().slice(0,16)),temperature_2m:Array(75).fill(t)}});
  const data={a:model(0),b:model(10),c:model(20)};
  const result={end:now,scores:[[0,1,1],[1,1,0],[1,1,1]].map(row=>row.map((mae,i)=>({mae,id:'abc'[i]})))};
  data.b.hourly.temperature_2m[4]=null;
  const v=weightedTemperatures(data,result,now);
  assert.deepEqual([v[0],v[2],v[4],v[25],v[26],v[50],v[74]],[null,7.5,null,7.5,12.5,10,null]);
  data.c.at=now-day;
  assert.ok(weightedTemperatures(data,result,now).every(x=>x===null));
  assert.deepEqual(weightedTemperatures(data,result,now+4*day),[]);
});

test('bundled archive is a continuous UTC axis with realistic tenths of degrees and explicit gaps',()=>{
  const archive=require('../data/observations.json');
  assert.ok(Number.isFinite(Date.parse(archive.start)));
  assert.equal(archive.days,90);
  assert.ok(Object.keys(archive.stations).length>=10);
  for(const rows of Object.values(archive.stations)){
    assert.equal(rows.length,2160);
    assert.ok(rows.every(v=>v===null||(Number.isInteger(v)&&Math.abs(v)<=600)));
  }
});
