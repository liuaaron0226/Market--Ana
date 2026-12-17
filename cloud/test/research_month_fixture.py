"""Read the isolated monthly test release; no network access or working-set restore."""
import json
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
MONTH_DIR = Path(os.getenv('RESEARCH_MONTH_DIR', ROOT/'.scratch/research-desk-v2/month-guard'))
DAILY = json.loads((MONTH_DIR/'daily.json').read_bytes())
MARKET = DAILY['market']
OVERVIEW = json.loads((MONTH_DIR/'market-pack.json').read_bytes())['overview']
DAY = DAILY['day']
if DAY != MARKET['day'] or DAY != OVERVIEW['analysis']['meta']['cutoff_date']:
    raise ValueError('研究台測試資料跨日')


def respond_month(route, path):
    if path=='/api/research-desk/daily':
        route.fulfill(json=DAILY)
    elif path=='/api/market/overview':
        route.fulfill(json=OVERVIEW)
    else:
        return False
    return True
