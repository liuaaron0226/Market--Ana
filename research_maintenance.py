"""Gemini 維護的純資料邊界。無傳輸、資料庫或核准操作。"""
import hashlib
import json
import math
import re
from datetime import date

from ai_digest import _validate_text
from fundamentals_history import _monthly_available_on, _quarter_available_on

UNITS = {'revenue': 'TWD_thousand', 'margin': 'pct', 'cash': 'TWD_thousand', 'eps': 'TWD'}
FIELDS = ('id', 'code', 'source', 'metric', 'period', 'available_on', 'old', 'new', 'unit')
DECISION = {'status', 'summary', 'support', 'counter'}
IDENTITY = {'fingerprint', 'code', 'version', 'cutoff', 'hypothesis', 'checkpoint'}


def _date(value):
    parsed = date.fromisoformat(value)
    if parsed.isoformat() != value:
        raise ValueError('日期格式不符')
    return parsed


def _period_end(row):
    period = row['period']
    if row['metric'] == 'revenue':
        _date(period+'-01')
        return _monthly_available_on(period)[0]
    if not re.fullmatch(r'\d{4}-Q[1-4]', period):
        raise ValueError('季度格式不符')
    return _quarter_available_on(period)[0]


def prepare(base, evidence, cutoff, *, seen=()):
    """從已核底稿與站內已驗的公開數值差異組出最小輸入；seen 由作業帳本提供。"""
    if not isinstance(base, dict) or base.get('approved') is not True or not isinstance(evidence, list):
        return None
    try:
        if (_date(base['as_of']) > _date(cutoff) or not re.fullmatch(r'[0-9]{4}', base['code'])
                or not re.fullmatch(r'[a-zA-Z0-9_.-]{1,64}', base['version'])
                or base['hypothesis'] not in UNITS or base['checkpoint'] not in UNITS):
            return None
        rows, ids, periods = [], set(), set()
        for source in evidence:
            row = {key: source[key] for key in FIELDS}
            key = row['metric'], row['period']
            if (row['source'] != 'mops' or row['code'] != base['code'] or UNITS[row['metric']] != row['unit']
                    or not re.fullmatch(r'[a-zA-Z0-9_.-]{1,64}', row['id']) or row['id'] in ids or key in periods
                    or not _date(_period_end(row)) <= _date(row['available_on']) <= _date(cutoff)
                    or any(type(n) not in (int, float) or not math.isfinite(n) for n in (row['old'], row['new']))):
                return None
            ids.add(row['id'])
            periods.add(key)
            if row['old'] != row['new']:
                rows.append(row)
        if not rows:
            return None
        payload = {key: base[key] for key in ('code', 'version', 'hypothesis', 'checkpoint', 'as_of')}
        payload.update(schema='research-maintenance/v1', cutoff=cutoff, evidence=sorted(rows, key=lambda r: r['id']))
        digest = hashlib.sha256(json.dumps(payload, sort_keys=True, allow_nan=False).encode()).hexdigest()
        return None if digest in seen else dict(payload, fingerprint=digest)
    except (KeyError, TypeError, ValueError, OverflowError):
        return None


def candidate(job, answer, current):
    """比對當前底稿，僅回傳待人工審閱的候選；絕不把文字當數值或指令。"""
    if not job or not isinstance(answer, dict) or set(answer) != IDENTITY | DECISION:
        return None
    if not isinstance(job, dict) or prepare(current, job.get('evidence'), job.get('cutoff')) != job:
        return None
    if any(answer[key] != job[key] for key in IDENTITY):
        return None
    text = answer['summary']
    if (answer['status'] not in ('不變', '更新', '證據不足', '需人工') or _validate_text(text)
            or len(text) > 80 or re.search(r'[\r\n<>:：。！？!?]|買入|買進|賣出|加碼|減碼|下單|停損|保證|目標價', text)):
        return None
    allowed = {r['id'] for r in job['evidence']}
    cited = set()
    for key in ('support', 'counter'):
        refs = answer[key]
        if not isinstance(refs, list) or not 1 <= len(refs) <= 3:
            return None
        for ref in refs:
            if not isinstance(ref, str) or ref not in allowed or ref in cited:
                return None
            cited.add(ref)
    return {'state': 'review', 'fingerprint': job['fingerprint'], 'proposal': json.loads(json.dumps(answer))}
