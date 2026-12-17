"""Extract only the pinned, non-account research tables. Never upload or write to dist."""
from hashlib import sha256
import json
from pathlib import Path
import re
import sys

APPROVED = 'a31d5f930334899709be21dfdd1685ca3ea4dba0b20f9e5969d692c92628dcc4'
TABLES = 'CHAIN FLOWS BOOK VISUAL INDEX_DAYS INDEX_LINES TRAIL PACK LEVELS EXCHANGE DAILY FOCUS LONG'.split()
ROOT = Path(__file__).resolve().parents[1]


def extract(source):
    raw = source.read_bytes()
    if sha256(raw).hexdigest() != APPROVED:
        raise ValueError('設計基準不符，停止產生回放資料')
    text = raw.decode('utf-8')
    payload = {'schema': 'research-replay/v1'}
    for key in TABLES:
        match = re.findall(rf'^const {key} *= *(.+);\r?$', text, re.MULTILINE)
        if len(match) != 1:
            raise ValueError(f'{key} 不是唯一資料段')
        payload[key] = json.loads(match[0])
    if payload['FLOWS']['months'][-1] != '2026-10' or payload['FOCUS']['close']['day'] != '2026-12-14':
        raise ValueError('資料日期與基準不符')
    return json.dumps(payload, sort_keys=True, ensure_ascii=False, separators=(',', ':'), allow_nan=False).encode('utf-8')


if __name__ == '__main__':
    data = extract(Path(sys.argv[1]))
    digest = sha256(data).hexdigest()
    key = f'research-desk/replay/{digest}.json'
    out = ROOT / '.scratch' / 'research-desk-v2' / 'objects' / key
    out.parent.mkdir(exist_ok=True, parents=True)
    if out.exists():
        if out.read_bytes() != data:
            raise ValueError('已有不同內容，不覆蓋')
    else:
        with out.open('xb') as target:
            target.write(data)
    print('STATE object (local only):', key, len(data))
