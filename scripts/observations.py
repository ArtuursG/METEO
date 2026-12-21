"""Pack the last 90 complete UTC days of LVĢMC hourly temperatures for Pages."""
import json
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import Request, urlopen

RESOURCE = '339f73e4-20cf-4cea-be65-dcfd4b3b742c'
API = 'https://data.gov.lv/dati/api/3/action/datastore_search_sql?'
DEST = Path(__file__).resolve().parents[1] / 'data' / 'observations.json'
DAYS = 90


def readings(start, end):
    query = f"""SELECT "STATION_ID","DATETIME","VALUE" FROM "{RESOURCE}" WHERE "ABBREVIATION"='TDRY' AND "DATETIME">='{start.date()}' AND "DATETIME"<'{end.date()}' ORDER BY "DATETIME" LIMIT 20000"""
    req = Request(API + urlencode({'sql': query}), headers={'User-Agent': 'METEO (+https://github.com/ArtuursG/METEO)'})
    for attempt in range(3):
        try:
            with urlopen(req, timeout=40) as response:
                rows = json.load(response)['result']['records']
            if not 0 < len(rows) < 20000:
                raise ValueError('Missing or truncated observations')
            return rows
        except (OSError, KeyError, ValueError):
            if attempt == 2:
                raise
            time.sleep(2 ** (attempt + 1))


def snapshot(end):
    start = end - timedelta(days=DAYS)
    stations = {}
    counts = [0] * DAYS
    for day in range(0, DAYS, 10):
        first = start + timedelta(days=day)
        for row in readings(first, min(first + timedelta(days=10), end)):
            stamp = datetime.fromisoformat(row['DATETIME'])
            if stamp.tzinfo is None:
                stamp = stamp.replace(tzinfo=timezone.utc)
            hour = int((stamp - start).total_seconds() // 3600)
            if not 0 <= hour < DAYS * 24 or stamp.minute or stamp.second or row['VALUE'] is None:
                continue
            value = float(row['VALUE'])
            if not -60 <= value <= 60:
                continue
            key = row['STATION_ID']
            if key not in stations:
                stations[key] = [None] * (24 * DAYS)
            if stations[key][hour] is None:
                counts[hour // 24] += 1
            stations[key][hour] = round(10 * value)
        print(first.date(), len(stations), 'stations', flush=True)
    if min(counts) < 240:
        raise ValueError('Insufficient coverage in LVĢMC archive')
    return {'start': start.date().isoformat(), 'days': DAYS, 'stations': stations}


if __name__ == '__main__':
    data = snapshot(datetime.now(timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0))
    DEST.parent.mkdir(exist_ok=True)
    tmp = DEST.with_suffix('.tmp')
    tmp.write_text(json.dumps(data, separators=(',', ':'), sort_keys=True) + '\n')
    tmp.replace(DEST)
