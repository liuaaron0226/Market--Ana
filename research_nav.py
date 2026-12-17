"""國內主動式股票 ETF：只讀已驗來源，含息淨值與市價分開。"""
import html
import math
import calendar
import hashlib
import json
import re
import unicodedata
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

HOME = 'https://www.sitca.org.tw/ROC/SITCA_ETF/etf_performance.aspx'
CLASSES = 'https://www.sitca.org.tw/ROC/Industry/IN2402.aspx'
FRAME = 'https://www.sitca.org.tw/ROC/SITCA_ETF/etf_performance_f.aspx'
PERIODS = ('1m', '3m', '6m', '1y', 'ytd')
CATEGORY = '股票型/投資國內/主動式交易所交易型'


def number(value):
    if value is None or str(value).strip() in ('', '-', '--'):
        return None
    result = float(str(value).replace(',', '').replace('%', '').strip())
    if not math.isfinite(result):
        raise ValueError('非有限數值')
    return result


def text_cells(row):
    return [html.unescape(re.sub(r'<[^>]+>', '', c)).replace('\xa0', '').strip()
            for c in re.findall(r'<t[dh][^>]*>(.*?)</t[dh]>', row, re.S)]


def require(ok, message):
    if not ok:
        raise ValueError(message)


def normalized(text):
    return re.sub(r'\s+', '', unicodedata.normalize('NFKC', text))


def rows(text):
    # split 避免外層排版 table 的 tr 吃掉第一列表頭。
    for fragment in re.split(r'<tr\b[^>]*>', text, flags=re.I)[1:]:
        yield text_cells(fragment.split('</tr>')[0])


def selected(text):
    return re.findall(r'<option\b[^>]*selected="selected"[^>]*value="([^"]+)"', text)


def boundary(day, period):
    if period == 'ytd':
        return date(day.year - 1, 12, 31)
    months = {'1m': 1, '3m': 3, '6m': 6, '1y': 12}[period]
    index = day.year * 12 + day.month - 1 - months
    year, month = divmod(index, 12)
    return date(year, month + 1, calendar.monthrange(year, month + 1)[1])


def monthly(read, cutoff):
    home = read(HOME)
    choices = selected(home)
    require(bool(choices) and re.fullmatch(r'\d{6}', choices[0]), '缺來源資料月份')
    class_index = read(CLASSES)
    class_choices = selected(class_index)
    require(len(class_choices) >= 2, '缺分類資料月份')
    class_ym = f'{int(class_choices[0]):04d}{int(class_choices[1]):02d}'
    # 各入口公布月跨月不同步時，只讀共同已公布月，不以今天推算應有資料。
    ym = min(choices[0], class_ym)
    require(f'value="{ym}"' in home, '兩來源無共同公布月份')
    year, month = int(ym[:4]), int(ym[4:])
    day = date(year, month, calendar.monthrange(year, month)[1])
    require(day <= date.fromisoformat(cutoff), '來源月份在未來')
    require('公會委外評比資料' in home, '績效來源標示改變，須重核口徑')

    def classification(target):
        url = f'{CLASSES}?txtYEAR={target.year}&txtMONTH={target.month}&strchkList=FCS_FRMBLD,'
        text = read(url)
        require(selected(text)[:2] == [str(target.year), str(target.month)], '分類與績效不是同一月份')
        require('自成立日以來' in text, '來源未提供成立以來績效')
        result = {}
        for cells in rows(text):
            if len(cells) >= 2 and cells[1] == CATEGORY:
                require(len(cells) == 11, '分類報酬欄結構改變')
                name = normalized(cells[0])
                require(name not in result, '同月分類基金重複')
                result[name] = cells
        require(bool(result), '缺完整國內主動股票基金分類')
        return result

    universe = classification(day)
    previous = classification(boundary(day, '1m'))
    url = f'{FRAME}?txtYM={ym}&txtR1=1&txtR2=3&txtfund=all&txtother=33'
    performance = read(url)
    expected_headers = ['序號', '會員代碼', '經理公司', '證券代號', '證券簡稱', '基金名稱',
                        '三個月', '六個月', '一年', '二年', '三年', '五年', '自今年以來', '十年', '基金成立日']
    table = list(rows(performance))
    require(any([normalized(c).replace('↓', '') for c in r] == expected_headers for r in table),
            '績效表頭改變，禁止猜欄位')
    funds, found, codes = [], set(), set()
    exclusions = []
    columns = {'3m': 6, '6m': 7, '1y': 8, 'ytd': 12}
    for cells in table:
        if len(cells) != 15 or not re.fullmatch(r'\d{5}[AD]', cells[3]):
            continue
        name = normalized(cells[5])
        if name not in universe:
            exclusions.append({'code': cells[3], 'name': cells[4], 'reason': '不在同月國內主動式股票分類'})
            continue
        require(name not in found and cells[3] not in codes, '績效基金名稱或代碼重複')
        found.add(name)
        codes.add(cells[3])
        inception = datetime.strptime(cells[14], '%Y%m%d').date()
        require(inception <= day, '基金成立日在比較日之後')
        returns = dict.fromkeys(PERIODS)
        missing = {'1m': '來源未提供一個月績效'}
        for period, column in columns.items():
            value = number(cells[column])
            comparison = number(universe[name][column - 4])
            require(value == comparison, f'{cells[3]} {period} 兩張公會表數值不一致')
            eligible = inception <= boundary(day, period)
            require(eligible or value is None, f'{cells[3]} 未滿期卻有 {period} 數值')
            if value is None:
                missing[period] = '未滿評估期間' if not eligible else '來源缺值，整個期間不排名'
            returns[period] = value
        derived = None
        if inception > boundary(day, '1m'):
            missing['1m'] = '未滿評估期間'
        else:
            current_total = number(universe[name][10])
            previous_total = number(previous[name][10]) if name in previous else None
            if current_total is None or previous_total is None:
                missing['1m'] = '缺同基期累計含息報酬，整個期間不排名'
            else:
                require(previous_total > -99.995 and current_total >= -100, '累計報酬無有效比值基期')
                value = ((100 + current_total) / (100 + previous_total) - 1) * 100
                # 欄位雖印4位，股票基金常只到2位有效小數，保守採±0.005百分點。
                lower = ((100 + current_total - 0.005) / (100 + previous_total + 0.005) - 1) * 100
                upper = ((100 + current_total + 0.005) / (100 + previous_total - 0.005) - 1) * 100
                returns['1m'] = round(value, 4)
                missing.pop('1m', None)
                derived = {'method': '(100+本月底成立以來含息報酬)/(100+上月底成立以來含息報酬)-1',
                           'previousDay': boundary(day, '1m').isoformat(),
                           'previousSinceInception': previous_total, 'currentSinceInception': current_total,
                           'roundingErrorPp': round(max(value - lower, upper - value), 6)}
        funds.append({'code': cells[3], 'name': cells[4], 'fullName': cells[5], 'returns': returns,
                      'inceptionDay': inception.isoformat(), 'missing': missing, 'derived1m': derived})
    require(found == set(universe), '同月母體有基金缺績效列／證券代號，禁止部分母體排名')
    ranks = {}
    for period in PERIODS:
        eligible = [f for f in funds if date.fromisoformat(f['inceptionDay']) <= boundary(day, period)]
        if not eligible or any(f['returns'][period] is None for f in eligible):
            ranks[period] = None
        else:
            ranks[period] = [f['code'] for f in sorted(eligible, key=lambda f: (-f['returns'][period], f['code']))[:5]]
    require(ranks['3m'] is not None, '近三月含息績效不完整，保留既有快照')
    return dict(day=day.isoformat(), frequency="monthly", ranks=ranks, funds=funds)


def daily(monthly, read, cutoff):
    catalog = json.loads(read('https://openapi.twse.com.tw/v1/opendata/t187ap47_L'))
    current = [r for r in catalog if r.get('基金類型') == '國內成分證券主動式交易所交易基金(股票)']
    expected = {f['code']: f for f in monthly['funds']}
    require(len(current) == len(expected) and {r['基金代號'] for r in current} == set(expected),
            '現行母體與公會完整名稱映射不一致，先保留月榜')
    dates, funds = set(), []
    headers = ['項目(單位:%)', '一日', '一週', '一個月', '三個月', '六個月', '一年', '三年', '五年', '十年', '成立日']
    for entry in current:
        code = entry['基金代號']
        quote = read(f'https://www.moneydj.com/ETF/X/Basic/Basic0003.xdjhtm?etfid={code}.TW')
        performance = read(f'https://www.moneydj.com/ETF/X/Basic/Basic0008.xdjhtm?etfid={code}.TW')
        require(re.search(r'<title>[^<]*' + re.escape(code), quote, re.I) and re.search(r'<title>[^<]*' + re.escape(code), performance, re.I) is not None,
                f'{code} 每日來源未確認代碼')
        require('績效計算為原幣別報酬，且皆有考慮配息情況' in performance, '每日來源缺含息方法註記')
        quote_dates = [r[0] for r in rows(quote) if r and re.fullmatch(r'淨值\(\d{4}/\d{2}/\d{2}\)', r[0])]
        require(len(quote_dates) == 1, f'{code} 缺唯一完整淨值日期')
        day = datetime.strptime(quote_dates[0][3:-1], '%Y/%m/%d').date()
        require(date.fromisoformat(monthly['day']) < day == date.fromisoformat(cutoff), '每日來源未比已核月榜更新')
        dates.add(day)
        require(len(dates) == 1, '每日基金不是同一淨值日，禁止混日排名')
        table = list(rows(performance))
        require(any([normalized(c) for c in r] == headers for r in table), '每日績效表頭不符')
        nav = [r for r in table if len(r) == 11 and re.fullmatch(r'淨值\(\d{2}/\d{2}\)', r[0])]
        require(len(nav) == 1 and nav[0][0] == f'淨值({day:%m/%d})', '每日報酬與完整日期不是同一淨值日')
        source_fund = expected[code]
        inception = date.fromisoformat(source_fund['inceptionDay'])
        roc = entry.get('成立日期', '')
        require(len(roc) == 7 and f'{int(roc[:3])+1911:04d}-{roc[3:5]}-{roc[5:]}' == inception.isoformat(),
                f'{code} 每日與公會成立日不一致')
        returns = dict.fromkeys(PERIODS)
        missing = {'ytd': '每日來源未提供今年以來，不混用月末值'}
        for period, column in {'1m': 3, '3m': 4, '6m': 5, '1y': 6}.items():
            # 日頻用同月日的日曆月回溯，月底不足該日則落月底。
            target_month = boundary(day, period)
            start = target_month.replace(day=min(day.day, target_month.day))
            value = None if nav[0][column] == 'N/A' else number(nav[0][column])
            if inception > start:
                missing[period] = '未滿評估期間'
            else:
                returns[period] = value
                if value is None:
                    missing[period] = '來源缺值，整個期間不排名'
        funds.append({'code': code, 'name': source_fund['name'], 'fullName': source_fund['fullName'],
                      'inceptionDay': inception.isoformat(), 'returns': returns, 'missing': missing})
    require(len(funds) == len(expected), '每日母體未完整取得，禁止截斷排名')
    day = dates.pop()
    ranks = {}
    for period in PERIODS:
        if period == 'ytd':
            ranks[period] = None
            continue
        month_end = boundary(day, period)
        start = month_end.replace(day=min(day.day, month_end.day))
        eligible = [f for f in funds if date.fromisoformat(f['inceptionDay']) <= start]
        ranks[period] = None if not eligible or any(f['returns'][period] is None for f in eligible) else [
            f['code'] for f in sorted(eligible, key=lambda f: (-f['returns'][period], f['code']))[:5]]
    require(ranks['3m'] is not None, '每日近三月合資格母體資料不完整')
    return dict(day=day.isoformat(), frequency='daily', ranks=ranks, funds=funds)


METHOD = 'https://sitc.sinopac.com/upload/sinopac/sitcReport/upload/file/C/E5.pdf'
METHOD_SHA = '27311706a5ebb2892c8a5bf44de102ad949ef5c2b4228ad33fd3d2086c196158'
TAIPEI = timezone(timedelta(hours=8))


def collect(root, cutoff, fetch, clock):
    """僅把完整通過同批驗證的來源寫成清單；日榜失敗不污染月榜。"""
    require(clock().astimezone(TAIPEI).date().isoformat() == cutoff, '不以今日資料回填歷史發行')
    root.mkdir(parents=True, exist_ok=True)
    sources = []

    def save(url):
        body = fetch(url)
        stamp = clock()
        require(stamp.astimezone(TAIPEI).date().isoformat() == cutoff, '跨日中止')
        require(0 < len(body) <= 8*1024*1024, '來源大小異常')
        digest = hashlib.sha256(body).hexdigest()
        path = root / (digest+'.raw')
        if not path.exists():
            with path.open('xb') as out:
                out.write(body)
        sources.append(dict(url=url, file=path.name, sha256=digest, fetchedAt=stamp.isoformat()))
        return _verified(root, path.name, digest)

    def read(url):
        return save(url).decode('utf-8-sig')

    def record(prefix, result, **extra):
        doc = dict(day=result['day'], sources=sources, fundCount=len(result['funds']), **extra)
        text = json.dumps(doc, ensure_ascii=False, sort_keys=True)
        digest = hashlib.sha256(text.encode()).hexdigest()
        path = root / f'{prefix}-{digest[:12]}.json'
        if not path.exists():
            with path.open('x', encoding='utf-8') as out:
                out.write(text)
        sources.clear()

    save(METHOD)
    method = sources.pop()
    require(method['sha256'] == METHOD_SHA, '含息方法待核')
    baseline = monthly(read, cutoff)
    record('manifest-'+baseline['day'][:7].replace('-', ''), baseline, scope=CATEGORY,
           method=dict(url=METHOD, localOriginal=method['file'], sha256=METHOD_SHA, fetchedAt=method['fetchedAt']))
    try:
        result = daily(baseline, read, cutoff)
    except (OSError, KeyError, ValueError, IndexError, TypeError):
        return 'monthly'
    record('daily-manifest-'+cutoff, result)
    return 'daily'


def refresh(root, cutoff):
    import time
    import urllib.request

    deadline = time.monotonic()+180

    def fetch(url):
        time.sleep(1)
        if time.monotonic() >= deadline:
            raise TimeoutError('來源逾時')
        with urllib.request.urlopen(url, timeout=10) as response:
            require(response.status == 200 and response.url == url, '未核可的回應')
            return response.read(8*1024*1024+1)

    return collect(root, cutoff, fetch, lambda: datetime.now(timezone.utc))


def _verified(root, filename, digest):
    path = root / filename
    require(re.fullmatch(r'[a-zA-Z0-9_.-]+', filename) and path.resolve().parent == root.resolve(), '原件位置不符')
    require(path.stat().st_size <= 8*1024*1024, '原件過大')
    body = path.read_bytes()
    require(hashlib.sha256(body).hexdigest() == digest, '原件雜湊不符')
    return body


def _batches(root, pattern, cutoff):
    for path in root.glob(pattern):
        text = path.read_text(encoding='utf-8')
        digest = hashlib.sha256(text.encode()).hexdigest()
        require(path.stem.endswith('-'+digest[:12]), '清單雜湊不符')
        manifest = json.loads(text)
        if manifest['day'] > cutoff:
            continue
        dates = [datetime.fromisoformat(r['fetchedAt']) for r in manifest['sources']]
        require(dates and all(t.tzinfo for t in dates), '原件缺擷取時間')
        local = [t.astimezone(timezone(timedelta(hours=8))).date().isoformat() for t in dates]
        if max(local) <= cutoff and min(local) >= manifest['day']:
            yield manifest['day'], max(dates), digest, manifest


def _parse(root, batch, cutoff, baseline=None):
    day, fetched, digest, manifest = batch
    sources = {r['url']: r for r in manifest['sources']}
    require(len(sources) == len(manifest['sources']), '清單來源重複')

    def read(url):
        row = sources.pop(url)
        return _verified(root, row['file'], row['sha256']).decode('utf-8-sig')

    if baseline is None:
        require(manifest['scope'] == CATEGORY, '分類不符')
        method = manifest['method']
        require(method['sha256'] == METHOD_SHA and method['url'] == METHOD, '含息方法待核')
        _verified(root, method['localOriginal'], method['sha256'])
        result = monthly(read, cutoff)
    else:
        result = daily(baseline, read, cutoff)
    require(not sources and result['day'] == day and len(result['funds']) == manifest['fundCount'], '清單與結果不符')
    result.update(fetched_at=fetched.isoformat(), manifest_sha256=digest)
    return result


def archive_files(root: Path):
    """只封存清單及其核對過的原件，不帶目錄中的其他檔案。"""
    selected = set()
    for pattern in ('manifest-*.json', 'daily-manifest-*.json'):
        for path in root.glob(pattern):
            require(path.is_file() and not path.is_symlink(), '清單位置不符')
            text = path.read_text(encoding='utf8')
            digest = hashlib.sha256(text.encode()).hexdigest()
            require(path.stem.endswith('-'+digest[:12]), '清單雜湊不符')
            doc = json.loads(text)
            refs = [(row['file'],row['sha256']) for row in doc['sources']]
            if pattern.startswith('manifest'):
                method = doc['method']
                require(method['url']==METHOD and method['sha256']==METHOD_SHA, '含息方法待核')
                refs.append((method['localOriginal'], METHOD_SHA))
            for filename, sha in refs:
                require(not (root/filename).is_symlink(), '原件位置不符')
                _verified(root, filename, sha)
                selected.add(root/filename)
            selected.add(path)
    return sorted(selected)


def available_at(nav: dict, cutoff: str) -> bool:
    """以台北收件日判斷可知性；本月重抓更早月份的舊榜不算新月報。"""
    try:
        day = date.fromisoformat(cutoff)
        period = date.fromisoformat(nav['day'])
        fetched = datetime.fromisoformat(nav['fetched_at'])
        if not fetched.tzinfo or period.isoformat() != nav['day'] or day.isoformat() != cutoff:
            return False
        received = fetched.astimezone(TAIPEI).date()
    except (KeyError, TypeError, ValueError, OverflowError):
        return False
    if not period <= received <= day or received < day.replace(day=1):
        return False
    if nav.get('frequency') == 'daily':
        return period == day
    prior_end = day.replace(day=1) - timedelta(days=1)
    return (nav.get('frequency') == 'monthly' and period >= prior_end
            and period.day == calendar.monthrange(period.year, period.month)[1])


def from_archive(root: Path, cutoff: str):
    batch = max(_batches(root, 'manifest-*.json', cutoff), default=None)
    if not batch:
        return None
    result = _parse(root, batch, cutoff)
    status = 'missing'
    try:
        newer = max(_batches(root, f'daily-manifest-{cutoff}-*.json', cutoff), default=None)
        if newer:
            result = _parse(root, newer, cutoff, result)
            status = 'verified'
    except (KeyError, TypeError, ValueError, IndexError, OSError):
        status = 'invalid'
    if not available_at(result, cutoff):
        return None
    funds = {r['code']: r for r in result.pop('funds')}
    ranks = {}
    for key, codes in result['ranks'].items():
        ranks[key] = [dict(code=c, name=funds[c]['name'], pct=funds[c]['returns'][key]) for c in codes] if codes else None
    return {**result, 'ranks': ranks, 'count': len(funds), 'daily_status': status}
