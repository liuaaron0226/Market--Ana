/* 可拖曳／縮放的K線圖（原生Canvas，無外部套件）。
   互動：滑鼠拖曳或單指左右平移；滾輪、雙指捏合或＋／−按鈕縮放；鍵盤左右鍵平移、+/- 縮放；點擊或移動顯示十字線（再點一次同一根取消），
   並把那一天的開高低收標在右側價格欄、日期標在時間軸（本人 11-15；不再有浮窗）。
   十字線另有一條水平虛線（本人 11-24）：對準選到那一天的收盤價（本人同日更正：原本跟著游標高度，改成直接對準收盤）；
   游標在副圖裡時，那個副圖也畫一條對準那一天數值的橫線（this.cross 記游標在哪一塊畫布；副圖由 chart-studies.js 讀它）。
   有畫線時：點線選取、拖已選取的線移動（拖端點把手只動那一端）、Delete 刪除、Esc 取消選取或放下工具；
   文字標註再點一下（或 Enter）打開輸入框修改內容。
   資料：candles=[{t,label,open,high,low,close,amount}] 由舊到新。overlays 可放判斷線；
   線模式（setData 的 mode:'line'，基金淨值這種只有收盤的資料）：不畫 K 棒、畫一條收盤線，只要 close 就算有價；
   十字線只標那一天的收盤，名稱用 closeLabel（預設「收盤」，基金寫「淨值」）。均線、布林、畫線照常。
   軸上價籤模式（overlayLabels:'tags'）下，判斷線帶 tag:false 就只畫線、右側價格欄不掛它的價籤。
   首頁大盤（本人 2026-11-17「右手邊只顯示數字即可，幾日線顯示在上方……放大的時候 k 線盡量往上或往下置中」）另外三個選項：
   numbersOnly：右側價籤只寫數字（判斷線與收盤都不寫名稱），欄位窄一點；選取那一天的開高低收照樣寫名稱，往左借位置。
   legend:false：畫布左上角不寫均線與布林的名稱，由頁面寫在圖上方（chart.legendItems() 給名稱與顏色）。
   fitCandles：上下範圍只看畫面上的 K 棒與布林通道，判斷線不把範圍撐開；範圍外的判斷線不畫線，價籤貼在上下緣、數字前加 ▲／▼。
   券商看盤版面（本人 2026-11-17「左右可以多一點空間可以放股票的k線，不是被特殊標記的價格所佔用，另外你應該是給我完整的趨勢線
   不是只給一個價格說這是半年線」）：
   inlineAxis：左右都不留價格欄，K 棒畫滿整個寬度；刻度數字小小地寫在圖裡左邊，判斷線不掛價籤；
   收盤只畫虛線不掛數字（現價在頁面的報價上）；畫面上最高與最低的那一根旁邊標價；選了某一天的開高低收寫在十字線的另一邊；
   範圍外的判斷線不畫線，在圖的上緣或下緣右邊留一個同色的小三角形。
   判斷線帶 ma: 期數（名稱是均線的，例如「半年線」）就畫成整條均線，不是一條水平線。
   legendItems() 給名稱、顏色與目前的數值和方向（選了某一天就是那一天的），由頁面寫在圖上方；onDraw 每畫一次通知頁面。
   自己設定的均線（本人 11-17「不要有上限」）：setMaPeriods(天數, 顏色) 條數與天數都不設上限，顏色由頁面給（ma-lines.js 的 8 色）；
   判斷線帶 ma 而且自設清單裡已經有同一期數（「合成一條」）：不另外畫，那條均線的圖例多一枚小字（role，例如「轉強」）。
   legendItems() 裡自設均線帶 kind:'ma'（頁面拿來判斷哪些名稱可以點開設定）。
   畫線（選用）：頁面先載入 chart-drawings.js 並傳 opts.drawings={onChange,onTool,onSelect}，
   再用 setTool／setDrawings／setUnsavedDrawings／deleteSelectedDrawing／cancelDrawing 操作。 */
(function () {
  'use strict';
  const DPR = () => Math.max(1, Math.min(3, window.devicePixelRatio || 1));
  // 按下到放開之間移動超過幾像素才不算「點一下」。手指點一下難免晃幾像素（滑鼠不會），所以手指放寬；
  // 手指在超過之前也先不平移，點一下時圖表不會跟著晃。
  // 和 chart-drawings.js 的 DRAG_START_PX 同值：按住線拖與拖圖平移，開始的門檻一樣。
  const TAP_SLOP = { mouse: 3, touch: 8 };
  // K 棒落影往右下偏多少（CSS 像素）；滾輪縮放停下來多久算「縮放結束」、補畫落影。
  const RELIEF = { x: 1.5, y: 2 };
  const RELIEF_SETTLE_MS = 160;
  function css(name) { return getComputedStyle(document.documentElement).getPropertyValue(name).trim(); }
  // 價籤用：千元以上取整；以下保留到台股升降單位（最多兩位小數，去掉尾端 0）。
  const priceTagFormat = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
  const fixedFormats = [0, 1, 2].map(digits => new Intl.NumberFormat('en-US', {
    minimumFractionDigits: digits, maximumFractionDigits: digits
  }));
  function fmtTag(n) { return !Number.isFinite(n) ? '缺值' : n >= 1000 ? fmt(n, 0) : priceTagFormat.format(n); }
  function fmt(n, d = 2) { return Number.isFinite(n) ? fixedFormats[d].format(n) : '缺值'; }
  const hasPrice = candle => ['open', 'high', 'low', 'close'].every(key => Number.isFinite(candle[key]));

  // 數值籤（選取那一天的開高低收、指標數值；chart-studies.js 也用這一組）。
  const TAG_NAME_FONT = '500 11px "Noto Sans TC","Microsoft JhengHei",sans-serif', TAG_VALUE_FONT = '500 11.5px "JetBrains Mono",Consolas,monospace';
  // 依位置由上到下排好；擠在一起時上下推開，彼此至少隔 gap，而且不超出上下界。沒有數值的不排。
  function placeTags(items, top, bottom, gap) {
    const placed = items.filter(item => Number.isFinite(item.y)).sort((a, b) => a.y - b.y);
    placed.forEach((item, i) => { item.slot = Math.max(item.y, i ? placed[i - 1].slot + gap : top); });
    for (let i = placed.length - 1; i >= 0; i--) {
      const limit = i === placed.length - 1 ? bottom : placed[i + 1].slot - gap;
      if (placed[i].slot > limit) placed[i].slot = limit;
    }
    return placed;
  }
  // 畫一組數值籤：左邊短名、右邊數值。
  // namesOptional：欄位太窄、有任何一枚放不下兩者時，整組都只留數值——只給底色各不相同的指標籤用（顏色仍分得出是哪一條線）；
  // 開高低收三枚同底色，短名不能省。
  function drawTags(x, left, width, height, items, namesOptional = false) {
    const wide = item => { x.font = TAG_VALUE_FONT; const value = x.measureText(item.text).width; x.font = TAG_NAME_FONT; return x.measureText(item.name).width + value + 14; };
    const named = !namesOptional || items.every(item => !item.name || wide(item) <= width);
    items.forEach(item => {
      x.fillStyle = item.bg; x.strokeStyle = item.edge || item.bg; x.lineWidth = 1; x.beginPath();
      const top = Math.round(item.slot - height / 2) + .5;
      x.roundRect ? x.roundRect(left + .5, top, width - 1, height - 1, 4) : x.rect(left + .5, top, width - 1, height - 1);
      x.fill(); x.stroke();
      x.fillStyle = item.fg; x.textBaseline = 'middle';
      if (named && item.name) { x.font = TAG_NAME_FONT; x.textAlign = 'left'; x.fillText(item.name, left + 6, item.slot + .5); }
      x.font = TAG_VALUE_FONT; x.textAlign = 'right'; x.fillText(item.text, left + width - 6, item.slot + .5);
    });
    x.textAlign = 'left'; x.textBaseline = 'alphabetic';
  }

  function ema(values, n) { const k = 2 / (n + 1); let prev = null; return values.map(v => (prev = prev === null ? v : v * k + prev * (1 - k))); }
  function sma(values, n) {
    let sum = 0, count = 0;
    return values.map((v, i) => {
      if (!Number.isFinite(v)) { sum = 0; count = 0; return null; }
      sum += v; count++;
      if (count > n) sum -= values[i - n];
      return count >= n ? sum / n : null;
    });
  }
  // 布林通道：中線＝n 期收盤均價，上下軌＝中線 ± k 個母體標準差。缺值會中斷累積，之後重新湊滿 n 期才有值。
  function bollinger(values, n = 20, k = 2) {
    let run = 0;
    return values.map((v, i) => {
      run = Number.isFinite(v) ? run + 1 : 0;
      if (run < n) return null;
      let sum = 0;
      for (let j = i - n + 1; j <= i; j++) sum += values[j];
      const mid = sum / n;
      let squares = 0;
      for (let j = i - n + 1; j <= i; j++) squares += (values[j] - mid) ** 2;
      const width = k * Math.sqrt(squares / n);
      return { mid, upper: mid + width, lower: mid - width };
    });
  }
  // 均線天數：2 以上的整數、不重複；條數與天數都不設上限（本人 11-17；原本最多四條、240 日）
  function normalizePeriods(values) {
    const periods = [];
    for (const value of values || []) {
      const numeric = Math.round(Number(value) || 0);
      if (numeric >= 2 && !periods.includes(numeric)) periods.push(numeric);
    }
    return periods.length ? periods : [18, 45];
  }
  function macd(closes) {
    let fast = null, slow = null, signal = null, count = 0;
    return closes.map(close => {
      if (!Number.isFinite(close)) {
        fast = slow = signal = null; count = 0;
        return { dif: null, dea: null, hist: null, ready: false };
      }
      fast = fast === null ? close : fast + (close - fast) * 2 / 13;
      slow = slow === null ? close : slow + (close - slow) * 2 / 27;
      const dif = fast - slow;
      signal = signal === null ? dif : signal + (dif - signal) * 2 / 10;
      return { dif, dea: signal, hist: dif - signal, ready: ++count >= 34 };
    });
  }

  class KChart {
    constructor(host, opts) {
      this.host = host; this.opts = opts || {};
      this.canvas = document.createElement('canvas');
      this.canvas.tabIndex = 0;
      this.canvas.setAttribute('role', 'img');
      this.canvas.style.cssText = 'display:block;width:100%;touch-action:none;cursor:grab;border-radius:10px';
      host.append(this.canvas);
      this.candles = []; this.view = { end: 0, count: 60 }; this.hover = -1; this.selection = -1; this.overlays = [];
      this.line = false; this.priced = hasPrice; this.closeLabel = '收盤';
      this.showMacd = this.opts.macd !== false;
      this.maPeriods = normalizePeriods(this.opts.maPeriods || [18, 45]);
      this.maColorList = this.opts.maColors || null;   // 均線的顏色（CSS 變數名稱或顏色值；沒給就照八色輪）
      this.drawings = this.opts.drawings && window.ChartDrawings ? new window.ChartDrawings(this, this.opts.drawings) : null;
      this.bindCanvas(this.canvas);
      this.studies = this.opts.studyHost ? new window.ChartStudies(this, this.opts.studyHost, { volumeKind: this.opts.volumeKind || 'amount', studies: this.opts.studies }) : null;
      if (this.studies) document.addEventListener('pointerdown', event => {
        if (![this.host, this.opts.studyHost, ...(this.opts.selectionRoots || [])].some(root => root.contains(event.target)) && this.hover >= 0) {
          this.clearSelection();
        }
      });
      new ResizeObserver(() => this.draw()).observe(host);
    }
    setData(candles, opts = {}) {
      this.unit = opts.unit || '日';
      this.line = opts.mode === 'line';
      this.priced = this.line ? candle => Number.isFinite(candle.close) : hasPrice;
      this.closeLabel = opts.closeLabel || '收盤';
      this.sourceMacd = opts.macd || null;
      this.macdNotice = opts.macdNotice || '';
      this.compute(candles);
      const count = Math.min(candles.length, opts.count || this.view.count || 60);
      this.view = { end: candles.length, count };
      this.hover = -1; this.selection = -1; this.cross = null;
      this.overlays = opts.overlays || [];
      if (this.drawings) this.drawings.dataChanged();
      this.draw(); this.emit();
    }
    // 畫線：目前要用的工具（'trend'、'hline'、'ray'、'rect'、'fib'、'text'；null＝一般模式），
    // 以及這張圖上的整組畫線（[{id,kind,anchors:[{date,price}]}]，文字標註另有 text）。
    setTool(kind) { if (this.drawings) { this.drawings.setTool(kind); this.draw(); } }
    setDrawings(list) { if (this.drawings) { this.drawings.load(list); this.draw(); } }
    // 哪幾條線還沒存上去（識別碼）：畫得比較淡。
    setUnsavedDrawings(ids) { if (this.drawings) { this.drawings.markUnsaved(ids); this.draw(); } }
    // 刪除目前選取的那一條，回傳有沒有刪（沒有選取就不做事）；放下工具並取消選取（Esc 做的事）。
    deleteSelectedDrawing() {
      const removed = Boolean(this.drawings && this.drawings.remove());
      if (removed) this.draw();
      return removed;
    }
    cancelDrawing() { if (this.drawings) { this.drawings.cancel(); this.draw(); } }
    // 選取的那一條到價提醒打開或關掉（選取的不是提醒線就不做事），回傳有沒有改。
    setSelectedAlert(on) {
      const changed = Boolean(this.drawings && this.drawings.setAlert(on));
      if (changed) this.draw();
      return changed;
    }
    compute(candles) {
      this.candles = candles; this.shownLength = candles.length;
      const closes = candles.map(c => this.priced(c) ? c.close : null);
      this.closes = closes; this.extraMa = {};
      this.ma = Object.fromEntries(this.maPeriods.map(period => [period, sma(closes, period)]));
      this.boll = bollinger(closes);
      const supplied = this.sourceMacd && new Map(this.sourceMacd.map(row => [row.date, row]));
      this.macd = supplied ? candles.map(c => {
        const row = supplied.get(c.t);
        return row && row.ready && ['dif', 'dea', 'hist'].every(k => Number.isFinite(row[k]))
          ? row : { dif: null, dea: null, hist: null, ready: false };
      }) : macd(closes);
      if (candles.length) this.canvas.setAttribute('aria-label', `加權指數${this.unit}K，共${candles.length}根，${candles[0].label}至${candles[candles.length - 1].label}。可拖曳平移、滾輪縮放。`);
    }
    update(candles, overlays) {
      const atEnd = this.view.end >= this.shownLength;
      this.compute(candles);
      if (overlays) this.overlays = overlays;
      if (atEnd) this.view.end = candles.length;
      this.clamp(); this.draw(); this.emit();
    }
    // 均線的顏色：頁面給的（setMaPeriods 的第二個參數，ma-lines.js 使用者挑的）；沒給就照橘、金、藍、灰、紫、青、褐、玫瑰輪。
    // 給的是 CSS 變數名稱（'--accent'）就在畫的時候才取值：換深淺色主題不用重設
    maColors(readColor = css) {
      const fallback = ['--accent', '--gold', '--study-dif', '--dim', '--ma-purple', '--ma-teal', '--ma-brown', '--ma-rose'];
      const resolve = value => (String(value).startsWith('--') ? readColor(value) : value);
      const palette = this.opts.deskInk?.colors;
      return this.maPeriods.map((p, index) => palette?.ma[p] || resolve((this.maColorList && this.maColorList[index]) || fallback[index % fallback.length]) || readColor('--dim'));
    }
    // 判斷線帶 ma、而且自設清單裡已經有同一期數、那條均線也算得出來：合成一條（不另外畫、圖例併到那條均線）。
    // 算不出來（載入的 K 棒不夠）就不合成，照 curveOf 的規則退回畫預測給的那一個價，預測線不會整條不見
    mergedMa(o) {
      const series = o.ma && this.maPeriods.includes(o.ma) && this.ma[o.ma];
      return Boolean(series) && Number.isFinite(series[series.length - 1]);
    }
    // 某個期數的均線（每一根一個值）：使用者自選的那幾條直接拿，判斷線要的（例如半年線 120）另外算一次存起來
    maSeries(period) {
      if (this.ma[period]) return this.ma[period];
      if (!this.extraMa[period]) this.extraMa[period] = sma(this.closes, period);
      return this.extraMa[period];
    }
    // 這條判斷線要不要畫成整條均線：帶 ma，而且載入的 K 棒夠算出最後一根的均線。
    // 不夠（例如年線 240 日、只載入 80 根）就退回畫預測給的那一個價（水平線），圖上方也寫那一個價，線不會整條不見
    curveOf(o) {
      if (!o.ma || !this.candles.length || this.mergedMa(o)) return null;
      const series = this.maSeries(o.ma);
      return Number.isFinite(series[series.length - 1]) ? series : null;
    }
    // 圖例：均線、布林通道、判斷線的名稱與顏色（legend:false 時頁面拿這個寫在圖上方）。alpha 是布林那樣半透明的淡度。
    // value／dir：目前的數值與方向（和前一根比，'up'／'down'）；選了某一天就是那一天的，沒選就是畫面最右一根。
    // 帶 ma 的判斷線數值跟著那條均線走；其他判斷線就是那一個價；布林只寫名稱。mark：判斷線（頁面在名稱前畫一小段線）
    legendItems() {
      const colors = this.maColors(), n = this.candles.length;
      const at = this.hover >= 0 && this.hover < n ? this.hover : Math.min(n, this.view.end) - 1;
      const read = series => {
        const value = series && series[at], prev = series && series[at - 1];
        if (!Number.isFinite(value)) return {};
        return { value, dir: Number.isFinite(prev) ? (value > prev ? 'up' : value < prev ? 'down' : '') : '' };
      };
      // 合成一條的判斷線：在那條均線的圖例加一枚小字（例如「轉強」，判斷線的顏色）
      const tagsOf = period => this.overlays.filter(o => o.ma === period && this.mergedMa(o))
        .map(o => ({ text: o.role, color: o.color }));
      return [
        ...this.maPeriods.map((period, index) => {
          const tags = tagsOf(period);
          return { name: `MA${period}`, kind: 'ma', color: colors[index], alpha: 1, ...read(this.ma[period]), ...(tags.length ? { tags } : {}) };
        }),
        { name: '布林20', color: css('--dim'), alpha: .55 },
        // 沒合成的判斷線：名稱（均線類是 MA 寫法）＋角色小字（例如 MA10 後面「轉弱」；名稱本身就是角色的不重複寫）
        ...this.overlays.filter(o => o.tag !== false && !this.mergedMa(o)).map(o => ({ name: o.short || o.label, color: o.color, alpha: 1, mark: true,
          ...(o.role && o.role !== o.short ? { tags: [{ text: o.role, color: o.color }] } : {}),
          ...(this.curveOf(o) ? read(this.curveOf(o)) : { value: o.value }) })),
      ];
    }
    setMaPeriods(periods, colors) {
      this.maPeriods = normalizePeriods(periods);
      if (colors !== undefined) this.maColorList = colors;
      this.compute(this.candles);
      this.draw();
    }
    clamp() {
      const n = this.candles.length;
      const requestedMin = Number(this.opts.minViewCount);
      const minCount = Math.min(Number.isFinite(requestedMin) ? Math.max(1, Math.round(requestedMin)) : 15, n);
      this.view.count = Math.max(minCount, Math.min(n, Math.round(this.view.count)));
      this.view.end = Math.max(this.view.count, Math.min(n, this.view.end));
    }
    zoom(factor, anchorRatio = 1) {
      const before = this.view.count, start = this.view.end - before;
      const anchor = start + before * anchorRatio;
      this.view.count = before * factor; this.clamp();
      this.view.end = Math.round(anchor + this.view.count * (1 - anchorRatio)); this.clamp();
      this.draw(); this.emit();
    }
    pan(delta) { this.view.end += delta; this.clamp(); this.draw(); this.emit(); }
    reset() { this.view.end = this.candles.length; this.view.count = Math.min(this.candles.length, 60); this.draw(); this.emit(); }
    emit() { if (this.opts.onView) { const s = this.view.end - this.view.count; this.opts.onView(this.candles[s], this.candles[this.view.end - 1], this.view.end === this.candles.length); } }
    clearSelection() {
      this.hover = -1; this.selection = -1; this.cross = null;
      if (this.opts.onClear) this.opts.onClear();
      this.draw();
    }
    // 主圖與指標區的畫布都綁同一組手勢（本人 11-15）：單指左右拖平移歷史、兩指捏合縮放、點一下選取那一天。
    // 手指用放寬的「點一下」門檻（只有帶畫線層的圖，也就是個股頁；首頁大盤的手勢維持原樣）。
    fingerSlop(pointerType) { return Boolean(this.drawings) && pointerType !== 'mouse'; }
    bindCanvas(c) {
      let drag = null; const pts = new Map();
      const pinchDistance = () => {
        const [a, b] = pts.values();
        const dx = a.x - b.x;
        return Math.max(20, this.opts?.twoAxisPinch ? Math.hypot(dx, a.y - b.y) : Math.abs(dx));
      };
      const geo = () => this.geo;
      c.addEventListener('pointerdown', e => {
        c.setPointerCapture(e.pointerId); pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
        const rect = c.getBoundingClientRect();
        if (pts.size === 1) {
          const px = e.clientX - rect.left, py = e.clientY - rect.top;
          // 起點落在已選取的畫線上：這次拖曳是移動那條線，圖表不平移。
          drag = c === this.canvas && this.drawings && this.drawings.grab(px, py, e.pointerType)
            ? { kind: 'drawing', moved: false, hadPinch: false }
            // 選了量測或區間成交量分布、還沒點第一下：按住拖過去就是從這裡量到放開的地方，圖表不平移（沒拖就放開仍是點第一下）。
            : c === this.canvas && this.drawings && this.drawings.canDragCreate(px, py)
              ? { kind: 'create', x: px, y: py, started: false, moved: false, wandered: false, hadPinch: false, slop: e.pointerType === 'mouse' ? TAP_SLOP.mouse : TAP_SLOP.touch }
              : { kind: 'single', x: e.clientX, y: e.clientY, end: this.view.end, moved: false, wandered: false, touch: this.fingerSlop(e.pointerType), hadPinch: false };
        }
        // 拖線途中放上第二指：線回原位，改成雙指縮放。
        if (pts.size === 2 && drag?.kind === 'drawing') { this.drawings.drop(false); this.draw(); }
        // 兩指縮放以兩指中點為中心（本人 11-19：原本固定右端，感覺是從右邊放大）：
        // 按下時記住中點底下是第幾根（含小數），之後每次移動都讓那一根留在兩指中點底下。
        if (pts.size === 2 && this.geo) {
          const xs = [...pts.values()].map(point => point.x), g = this.geo;
          const anchor = g.start + ((xs[0] + xs[1]) / 2 - rect.left - g.l) / g.step;
          drag = { kind: 'pinch', pinch: pinchDistance(), count: this.view.count, anchor, hadPinch: true };
        }
        // 兩點畫線點了第一下之後：手指一按下去，預覽線就跟到手指的位置（手機沒有游標可以先移過去）。
        if (c === this.canvas && this.drawings && this.drawings.trackPointer(e.clientX - rect.left, e.clientY - rect.top)) this.draw();
        c.style.cursor = 'grabbing';
      });
      c.addEventListener('pointermove', e => {
        const g = geo(); if (!g) return;
        if (pts.has(e.pointerId)) pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
        const rect = c.getBoundingClientRect(); const x = e.clientX - rect.left;
        // moved 一旦成立就不收回：拖到一半線被換掉或按了 Esc，放開時也不會被當成一次點擊。
        if (drag?.kind === 'drawing') { drag.moved = this.drawings.dragTo(x, e.clientY - rect.top) || drag.moved; this.draw(); return; }
        // 按住拖著畫（量測、區間成交量分布）：超過「點一下」的門檻才算開始，起點是按下的位置，預覽跟著手走。
        if (drag?.kind === 'create' && pts.size === 1) {
          const y = e.clientY - rect.top;
          if (!drag.moved && Math.hypot(x - drag.x, y - drag.y) > drag.slop) { drag.moved = drag.wandered = true; drag.started = this.drawings.beginAt(drag.x, drag.y); }
          this.drawings.trackPointer(x, y); this.draw(); return;
        }
        if (c === this.canvas && this.drawings) this.drawings.trackPointer(x, e.clientY - rect.top); // 預覽線跟著游標或手指
        if (drag?.kind === 'pinch' && pts.size === 2) {
          const xs = [...pts.values()].map(point => point.x); const d = pinchDistance();
          const ratio = ((xs[0] + xs[1]) / 2 - rect.left - g.l) / g.pw;
          this.busy = true; this.view.count = drag.count * drag.pinch / d; this.clamp();
          // 錨點那一根要落在中點：start＋count×ratio＝anchor，所以 end＝anchor＋count×(1−ratio)。
          this.view.end = Math.round(drag.anchor + this.view.count * (1 - ratio)); this.clamp();
          this.draw(); this.emit(); return;
        }
        if (drag?.kind === 'single' && pts.size === 1) {
          const dx = e.clientX - drag.x, slop = drag.touch ? TAP_SLOP.touch : TAP_SLOP.mouse;
          // 往任何方向移超過門檻（包括上下滑）就算「動了」：手指在圖上往下滑想捲頁面，放開時不會被當成點選那一天；
          // 選了畫線工具時這一下也不拿來定位（由畫線層決定）。手指在超過門檻之前先不平移，點一下時圖表不晃。
          if (Math.hypot(dx, e.clientY - drag.y) > slop) drag.moved = drag.wandered = true;
          // 手指要左右移超過門檻才開始平移（上下滑是在捲頁面，圖表不跟著橫移）；滑鼠照舊一按住就跟著拖。
          if (Math.abs(dx) > slop) drag.panning = true;
          if (drag.panning || !drag.touch) { this.view.end = Math.round(drag.end - dx / g.step); this.clamp(); if (drag.moved) this.busy = true; }
        }
        this.hover = x >= g.l && x <= g.l + g.pw ? g.start + Math.floor((x - g.l) / g.step) : -1;
        // 十字線的橫線（本人 11-24）：跟著游標或手指的高度走（不貼收盤），記下是在哪一塊畫布上——主圖或某個副圖。
        this.cross = this.hover >= 0 ? { canvas: c, y: e.clientY - rect.top } : null;
        if (!drag && c === this.canvas && this.drawings) c.style.cursor = this.drawings.cursorAt(x, e.clientY - rect.top);
        this.draw(); if (drag && drag.moved) this.emit();
      });
      const up = e => {
        // 這一下是不是給畫線用掉了（拖線、拖著畫、定位、選線）：首頁自己另外在放開時選 K 棒，看這個旗子就不會跟著選（minimal.js）
        this.drawingTap = c === this.canvas && (drag?.kind === 'drawing' || (drag?.kind === 'create' && drag.started));
        // 放開正在拖的畫線：正常放開就定在新位置，手勢被系統取消則回原位。
        if (drag?.kind === 'drawing') { this.drawings.drop(e.type === 'pointerup'); this.draw(); }
        // 按住拖著畫的放開：放開的位置就是第二下（太近不成形就留著起點，再點一下也能畫完）；手勢被取消則起點不留。
        if (drag?.kind === 'create' && drag.started) {
          const rect = c.getBoundingClientRect();
          if (e.type === 'pointerup') this.drawings.tap(e.clientX - rect.left, e.clientY - rect.top, e.pointerType, false);
          else this.drawings.cancelPending();
          if (e.pointerType !== 'mouse') { this.hover = this.selection; this.cross = null; }
          this.draw();
        }
        // 按在已選取的線上但沒有拖就放開，也是一次點擊（附近有更近的線時會改選那一條）。
        if (e.type === 'pointerup' && (drag?.kind === 'single' || drag?.kind === 'drawing' || drag?.kind === 'create') && !drag.moved && !drag.hadPinch && this.geo) {
          const g = this.geo, rect = c.getBoundingClientRect(), px = e.clientX - rect.left;
          // 主圖上的這一下先給畫線：選了工具就定位，沒選工具而點到線就選取那條線；都不是才選 K 棒。
          const drew = c === this.canvas && this.drawings && this.drawings.tap(px, e.clientY - rect.top, e.pointerType, Boolean(drag.wandered));
          // 手指這一下是給畫線的（定位、選線）：十字線不留在手指晃過的那一根，回到原本選的那一天（沒有選就收掉）
          if (drew && e.pointerType !== 'mouse') { this.hover = this.selection; this.cross = null; }
          if (drew) this.drawingTap = true;
          if (!drew) {
            const picked = px >= g.l && px <= g.l + g.pw
              ? Math.min(this.view.end - 1, g.start + Math.floor((px - g.l) / g.step)) : -1;
            // 再點一次同一根就取消選取（本人 11-15：畫面上不再有「取消選取」鍵）；點到圖區以外（例如右側數值欄）也是取消。
            // 取消一律走 clearSelection，頁面才收得到通知（首頁要跟著收掉「這一天的詳情」）。
            if (picked < 0 || picked === this.selection) this.clearSelection();
            else {
              this.hover = this.selection = picked;
              this.cross = { canvas: c, y: e.clientY - rect.top };   // 橫線留在點的那個高度
              if (c !== this.canvas && this.opts.onSelect) this.opts.onSelect(picked, c);
            }
          }
          this.draw();
        } else if (e.pointerType !== 'mouse' && drag?.kind === 'single' && drag.moved && (this.hover !== this.selection || this.cross)) {
          // 觸控拖完：十字線與右側數值回到選取的那一天（沒有選取就收掉），不要停在手指經過的那一天；橫線跟著手指，手指離開就收
          this.hover = this.selection; this.cross = null;
          this.draw();
        }
        pts.delete(e.pointerId);
        if (pts.size === 1 && drag?.kind === 'pinch') {
          const point = pts.values().next().value;
          drag = { kind: 'single', x: point.x, y: point.y, end: this.view.end, moved: false, wandered: false, touch: this.fingerSlop(e.pointerType), hadPinch: true };
        } else if (pts.size === 0) {
          drag = null; c.style.cursor = c === this.canvas && this.drawings ? this.drawings.idleCursor() : 'grab';
          if (this.busy) { this.busy = false; this.draw(); }   // 拖完、縮放完：補畫落影
        }
      };
      c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up);
      c.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse' && !drag) { this.hover = this.selection; this.cross = null; this.draw(); } });
      c.addEventListener('wheel', e => {
        const g = geo(); if (!g) return; e.preventDefault();
        const rect = c.getBoundingClientRect(); const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left - g.l) / g.pw));
        // 滾輪是一連串的小縮放：轉動期間不畫落影，停下來一下再補畫
        this.busy = true; clearTimeout(this.settle);
        this.settle = setTimeout(() => { if (!pts.size) { this.busy = false; this.draw(); } }, RELIEF_SETTLE_MS);   // 停下來時手指還按著：等放開再補
        this.zoom(e.deltaY > 0 ? 1.15 : 1 / 1.15, ratio);
      }, { passive: false });
      c.addEventListener('keydown', e => {
        const step = Math.max(1, Math.round(this.view.count / 10));
        if (e.key === 'ArrowLeft') { e.preventDefault(); this.pan(-step); }
        else if (e.key === 'ArrowRight') { e.preventDefault(); this.pan(step); }
        else if (e.key === '+' || e.key === '=') { e.preventDefault(); this.zoom(1 / 1.25); }
        else if (e.key === '-') { e.preventDefault(); this.zoom(1.25); }
        else if (e.key === 'Home') { e.preventDefault(); this.view.end = this.view.count; this.clamp(); this.draw(); this.emit(); }
        else if (e.key === 'End') { e.preventDefault(); this.reset(); }
        else if (e.key === 'Escape') { e.preventDefault(); if (this.drawings) this.drawings.cancel(); this.clearSelection(); }
        // Mac 與 iPad 鍵盤上標著 delete 的那一顆送出的是 Backspace。
        else if ((e.key === 'Delete' || e.key === 'Backspace') && this.deleteSelectedDrawing()) e.preventDefault();
        // 選取的是文字標註：Enter 打開輸入框修改內容（按住不放的重複鍵不算：確定用的那一下還按著時不會又打開）。
        else if (e.key === 'Enter' && c === this.canvas && !e.repeat && this.drawings && this.drawings.edit()) { e.preventDefault(); this.draw(); }
        else if (e.key === 'Enter' && c !== this.canvas) {
          e.preventDefault(); this.hover = this.selection = this.view.end - 1;
          if (this.opts.onSelect) this.opts.onSelect(this.hover, c);
          this.draw();
        }
      });
    }
    draw() {
      const c = this.canvas, n = this.candles.length;
      if (!n) {
        c.getContext('2d').clearRect(0, 0, c.width, c.height);
        c.setAttribute('aria-label', '尚無K線資料');
        this.geo = null;
        if (this.studies) this.studies.draw();
        if (this.opts.onDraw) this.opts.onDraw();   // 圖上方那一行也要清掉上一個週期的數值
        return;
      }
      const style = getComputedStyle(document.documentElement);
      const colors = new Map();
      const css = name => {
        if (!colors.has(name)) colors.set(name, style.getPropertyValue(name).trim());
        return colors.get(name);
      };
      const pen = !this.line && this.opts.deskInk, palette = pen ? pen.colors : null;
      const W = this.host.clientWidth || 600, H = this.opts.height ? this.opts.height(W) : Math.max(300, Math.min(460, W * .56));
      const dpr = DPR(); c.width = W * dpr; c.height = H * dpr; c.style.height = H + 'px';
      const x = c.getContext('2d'); x.setTransform(dpr, 0, 0, dpr, 0, 0); x.clearRect(0, 0, W, H);
      const stacked = !this.opts.inlineAxis && this.opts.overlayLabels === 'stacked';
      const compactStacked = stacked && W < 520;
      const compactRail = Math.min(102, Math.max(92, Math.round(W * .33)));
      const requestedLeft = typeof this.opts.leftRail === 'function' ? this.opts.leftRail(W) : this.opts.leftRail;
      const l = Math.max(4, Number.isFinite(Number(requestedLeft)) ? Math.round(Number(requestedLeft)) : 4);
      const inline = Boolean(this.opts.inlineAxis);
      const tags = !inline && this.opts.overlayLabels === 'tags';
      // 右側要掛價籤的判斷線（本人 11-17：右側只放簡單的數字；帶 tag:false 的只畫線，名稱與數字由頁面另外標）。
      const tagged = this.overlays.filter(o => o.tag !== false);
      // 價籤寬度：五位數或帶兩位小數（例如 128.5、28.35）都要加寬，避免文字擠到短名上。
      const tagWide = tags && tagged.concat(this.candles.slice(-1)).some(o => {
        const v = o.value ?? o.close; return v >= 10000 || (v < 1000 && fmtTag(v).length >= 5);
      });
      // 短名有三個字（預測帳本的「五日線」「缺口上」）而且數字是五位數：手機寬度再加寬一點，數字的第一位才不會被短名蓋住
      const tagLong = tagWide && W < 520 && tagged.some(o => (o.short || '').length >= 3);
      const numbersOnly = tags && this.opts.numbersOnly;
      const strip = pen && this.opts.volumeStrip;
      const rail = pen ? Math.max(52, 10 + fmtTag(this.candles[n-1].close).length * 7.5) : 2;
      const r = inline ? rail : tags ? (numbersOnly ? (W < 520 ? 52 : 60) + (tagWide ? 10 : 0) : (W < 520 ? (tagWide ? 84 : 66) : (tagWide ? 100 : 78)) + (tagLong ? 12 : 0)) : stacked ? (compactStacked ? compactRail : 176) : 64, t = strip ? 4 : 10, b = strip ? 76 : 22, macdH = this.showMacd ? Math.round(H * .24) : 0, gapH = this.showMacd ? 10 : 0;
      const pw = W - l - r, ph = H - t - b - macdH - gapH;
      const start = this.view.end - this.view.count, end = this.view.end, step = pw / this.view.count;
      this.geo = { l, pw, step, start, inline };
      if (this.selection >= 0 && (this.selection < start || this.selection >= end)) {
        this.selection = -1; this.hover = -1;
        if (this.opts.onClear) this.opts.onClear();
      }
      const vis = this.candles.slice(start, end);
      const prices = vis.filter(this.priced);
      if (!prices.length) {
        x.fillStyle = css('--dim'); x.font = '13px "Noto Sans TC","Microsoft JhengHei",sans-serif';
        x.fillText('此區間OHLC資料不足', 12, 32);
        if (this.studies) this.studies.draw();
        return;
      }
      let lo = Math.min(...prices.map(c => this.line ? c.close : c.low)), hi = Math.max(...prices.map(c => this.line ? c.close : c.high));
      if (!this.opts.fitCandles) this.overlays.forEach(o => { if (o.inView !== false) { lo = Math.min(lo, o.value); hi = Math.max(hi, o.value); } });
      // 布林通道常比 K 棒寬，價格座標要把可見範圍內的上下軌算進去，通道才不會畫到圖外。
      const bands = this.opts.hideBands ? [] : this.boll;
      for (let i = start; i < end; i++) { const band = bands[i]; if (band) { lo = Math.min(lo, band.lower); hi = Math.max(hi, band.upper); } }
      const topPrice = hi, pad = (hi - lo) * .07 || 10;
      lo -= pad; hi += strip ? pad * 2.5 : pad;
      Object.assign(this.geo, { t, ph, lo, hi });
      const y = v => t + (hi - v) / (hi - lo) * ph;
      const zone = this.opts.densityBand?.(this.candles, start, end);
      if (zone && zone.high >= lo && zone.low <= hi) {
        const top = y(Math.min(hi, zone.high)), bottom = y(Math.max(lo, zone.low));
        x.save();
        x.fillStyle = pen ? 'rgba(176,136,78,.09)' : 'rgba(217, 150, 36, .25)';
        x.fillRect(l, top, pw, Math.max(2, bottom - top));
        x.fillStyle = '#a46a10';
        if (!pen) x.fillRect(l, top, 3, Math.max(2, bottom - top));
        x.restore();
      }
      // fitCandles：範圍外的判斷線（'up' 在上面、'down' 在下面）不畫線，價籤貼在上下緣
      const outside = v => (v > hi ? 'up' : v < lo ? 'down' : '');
      const line = css('--line'), dim = css('--faint'), ink = css('--ink'), up = palette ? palette.up : css('--up'), dn = palette ? palette.down : css('--down');
      x.font = '11.5px "JetBrains Mono",Consolas,monospace'; x.textBaseline = 'middle';
      // 範例（unslop 11-09）：價位標籤釘在價格軸上；先算位置，刻度文字再避開。
      const tagH = 18, tagGap = 20, tagX = l + pw + 4, tagW = r - 6;
      const tagSlots = [];
      if (tags) {
        // 收盤也當成一枚價籤一起排序：先由上往下確保間距，再由下往上收回界內，順序永遠跟價位一致。
        const lc = this.view.end === n && this.priced(this.candles[n - 1]) ? this.candles[n - 1].close : null;
        const items = tagged.map(o => ({ o, value: o.value, out: outside(o.value) }));
        if (lc !== null) items.push({ o: null, value: lc, close: true });
        items.sort((a2, b2) => b2.value - a2.value);
        const top0 = t + tagH / 2, bot = t + ph - tagH / 2;
        items.forEach((it, i) => {
          it.yy = it.out === 'up' ? top0 : it.out === 'down' ? bot : y(it.value);
          it.slot = Math.max(it.yy, i ? items[i - 1].slot + tagGap : top0);
        });
        for (let i = items.length - 1; i >= 0; i--) {
          const lim = i === items.length - 1 ? bot : items[i + 1].slot - tagGap;
          if (items[i].slot > lim) items[i].slot = lim;
        }
        tagSlots.push(...items);
      }
      // 圖裡面的小字（inlineAxis 的刻度、最高最低價）：外面先描一圈底色，壓在 K 棒或格線上也讀得出來
      const inlineText = (text, tx, ty, align, color = dim) => {
        x.save(); x.font = '500 10.5px "JetBrains Mono",Consolas,monospace'; x.textAlign = align; x.textBaseline = 'middle';
        x.lineJoin = 'round'; x.lineWidth = 3; x.strokeStyle = css('--bg'); x.globalAlpha = .9; if (x.strokeText) x.strokeText(text, tx, ty);
        x.globalAlpha = 1; x.fillStyle = color; x.fillText(text, tx, ty); x.restore();
      };
      // 價格刻度
      const axisBoxes = [], inlineTicks = [];
      let outsideMarks = [];
      const raw = (hi - lo) / 5, mag = Math.pow(10, Math.floor(Math.log10(raw))), tick = [1, 2, 2.5, 5, 10].map(m => m * mag).find(s => s >= raw);
      // 現價標籤（最右一根在畫面內才畫）所占的高度區間：與它重疊的刻度只略過文字、保留格線（本人 11-07：現價不可壓字）。
      const lastClose = this.view.end === n && this.priced(this.candles[n - 1]) ? this.candles[n - 1].close : null;
      const tagTop = lastClose === null ? null : y(lastClose) - 9, tagBottom = tagTop === null ? null : tagTop + 18;
      for (let v = Math.ceil(lo / tick) * tick; v <= hi; v += tick) {
        if (strip && v > topPrice) continue;
        if (pen) { x.save(); x.globalAlpha = .33; x.setLineDash([2,4]); }
        x.strokeStyle = pen ? palette.grid : line; x.lineWidth = pen ? .7 : 1;
        x.beginPath(); x.moveTo(l, Math.round(y(v)) + .5); x.lineTo(l + pw, Math.round(y(v)) + .5); x.stroke();
        if (pen) x.restore();
        const boxTop = y(v) - 7;
        if (tagTop !== null && boxTop < tagBottom + 1 && tagTop - 1 < boxTop + 14) continue;
        if (boxTop < 0 || boxTop + 14 > H) continue; // 最上／最下貼邊會被裁切的刻度不寫
        // 手機個股圖把有限的右側空間留給有語意的關鍵價位；格線仍保留刻度感。
        if (compactStacked) continue;
        if (tags && tagSlots.some(g => Math.abs(g.slot - y(v)) < tagH)) continue;
        if (pen && inline) {
          if (lastClose !== null && Math.abs(y(v)-y(lastClose)) < 16) continue;
          x.save(); x.font = '500 11px system-ui'; x.fillStyle = palette.muted; x.textAlign = 'right';
          x.fillText(fmtTag(v), W-4, y(v), r-6); x.restore(); continue;
        }
        if (inline) { inlineTicks.push(v); axisBoxes.push({ y: boxTop, h: 14, v }); continue; }   // 均線、K 棒畫完才寫，不被線壓過
        x.fillStyle = dim; x.fillText(fmt(v, 0), l + pw + 8, y(v));
        axisBoxes.push({ y: boxTop, h: 14, v });
      }
      // 時間刻度
      x.textBaseline = 'alphabetic'; let lastKey = '';
      const bySecond = this.unit.endsWith('秒');
      const every = Math.max(1, Math.ceil((bySecond ? 84 : 70) / step));
      if (pen && !bySecond && !this.unit.endsWith('分')) {
        const count = Math.min(vis.length, Math.max(2, Math.floor(pw / 68)));
        x.save(); x.fillStyle = palette.muted; x.font = '500 10.5px system-ui';
        for (let k = 0; k < count; k++) {
          const j = Math.round((vis.length - 1) * k / Math.max(1,count - 1)), date = vis[j].t;
          x.textAlign = !k ? 'left' : k === count-1 ? 'right' : 'center';
          const tx = !k ? l : k === count-1 ? l+pw : l+step*(j+.5);
          x.fillText((this.unit === '月' || vis[0].t.slice(0,4) !== vis.at(-1).t.slice(0,4) ? date.slice(2,7) : date.slice(5,10)).replace('-', '/'), tx, H-10);
        }
        x.restore();
      } else vis.forEach((c, i) => {
        const intraday = bySecond || this.unit !== '60分' && this.unit.endsWith('分');
        if (intraday) { if (i % every === 0) { x.fillStyle = dim; x.fillText(c.t.slice(11, bySecond ? 19 : 16), l + step * i, H - macdH - gapH - 6); } return; }
        const key = this.unit === '月' ? c.t.slice(0, 4) : this.unit === '週' ? c.t.slice(0, 7) : this.unit === '60分' ? c.t.slice(0, 10) : c.t.slice(0, 7);
        if (key !== lastKey && i % every === 0) {
          lastKey = key;
          const label = this.unit === '月' ? key : this.unit === '60分' ? c.t.slice(5, 10) : c.t.slice(2, 7).replace('-', '/');
          const left = this.opts.periodStudies ? Math.min(l + step * i, l + pw - x.measureText(label).width - 2) : l + step * i;
          x.fillStyle = dim; x.fillText(label, left, H - macdH - gapH - 6);
        }
      });
      // 判斷線
      const sortedOv = [...this.overlays].sort((a, b2) => b2.value - a.value);
      if (inline) {
        // 不是均線的判斷線（前高、缺口、收復線…）：整條淡細實線＋右端一小段實色；範圍外的不畫（數值在圖上方的圖例）
        const flat = this.overlays.filter(o => !this.curveOf(o) && !this.mergedMa(o));
        flat.filter(o => !outside(o.value)).forEach(o => {
          const yy = Math.round(y(o.value)) + .5;
          x.strokeStyle = o.color || css('--gold'); x.lineWidth = o.strong ? 2 : 1; x.globalAlpha = o.strong ? .9 : .45;
          x.beginPath(); x.moveTo(l, yy); x.lineTo(l + pw, yy); x.stroke();
          x.globalAlpha = 1; x.lineWidth = 2; x.beginPath(); x.moveTo(l + pw - 20, yy); x.lineTo(l + pw, yy); x.stroke();
        });
        // 範圍外的：上緣或下緣右邊一個同色小三角形（尖端朝線所在的方向），同一邊有好幾條就往左排
        const sides = { up: 0, down: 0 };
        outsideMarks = flat.filter(o => outside(o.value)).sort((a, b2) => b2.value - a.value).map(o => {
          const side = outside(o.value), k = sides[side]++, mx = l + pw - 8 - k * 12, my = side === 'up' ? t + 4 : t + ph - 4;
          x.fillStyle = o.color || css('--gold'); x.beginPath();
          if (side === 'up') { x.moveTo(mx - 5, my + 5); x.lineTo(mx + 5, my + 5); x.lineTo(mx, my - 2); }
          else { x.moveTo(mx - 5, my - 5); x.lineTo(mx + 5, my - 5); x.lineTo(mx, my + 2); }
          x.closePath(); x.fill();
          return { side, y: my, label: o.label };
        });
        window.__kchartLabelBoxes = [];
      } else if (tags) {
        const boxes = [];
        // 整條淡細實線＋右端一小段實色錨點；掛不掛價籤都一樣畫。
        // strong：要特別看出來的那一條（例如自選股關注「已到」的觸發線）畫成較粗的實線。
        const drawLine = (o, yy) => {
          x.strokeStyle = o.color || css('--gold'); x.lineWidth = o.strong ? 2 : 1; x.globalAlpha = o.strong ? .9 : .38;
          x.beginPath(); x.moveTo(l, Math.round(yy) + .5); x.lineTo(l + pw, Math.round(yy) + .5); x.stroke();
          x.globalAlpha = 1; x.lineWidth = 2;
          x.beginPath(); x.moveTo(l + pw - 20, Math.round(yy) + .5); x.lineTo(l + pw, Math.round(yy) + .5); x.stroke();
        };
        this.overlays.filter(o => o.tag === false && !outside(o.value)).forEach(o => drawLine(o, y(o.value)));
        tagSlots.filter(g => !g.close).forEach(({ o, yy, slot, out }) => {
          const col = o.color || css('--gold');
          if (!out) drawLine(o, yy);
          // 標籤被擠開時，才畫一小段折線接回
          if (!out && Math.abs(slot - yy) > 1) {
            x.lineWidth = 1; x.beginPath(); x.moveTo(l + pw, yy); x.lineTo(l + pw + 2, yy); x.lineTo(tagX, slot); x.stroke();
          }
          x.fillStyle = col;
          x.beginPath(); x.roundRect ? x.roundRect(tagX, slot - tagH / 2, tagW, tagH, 4) : x.rect(tagX, slot - tagH / 2, tagW, tagH); x.fill();
          x.fillStyle = css('--bg'); x.textBaseline = 'middle'; x.textAlign = 'left';
          x.font = '500 11px "Noto Sans TC","Microsoft JhengHei",sans-serif';
          if (!numbersOnly) x.fillText(o.short || '', tagX + 6, slot + .5);
          // 範圍外的：數字前面加箭頭，字小一號才放得下
          x.font = `500 ${out ? 10.5 : 11.5}px "JetBrains Mono",Consolas,monospace`; x.textAlign = 'right';
          x.fillText(`${out === 'up' ? '▲' : out === 'down' ? '▼' : ''}${fmtTag(o.value)}`, tagX + tagW - (numbersOnly ? 5 : 6), slot + .5);
          x.textAlign = 'left'; x.textBaseline = 'alphabetic';
          boxes.push({ y: slot - tagH / 2, h: tagH, label: o.label });
        });
        window.__kchartLabelBoxes = boxes;
        x.font = '11.5px "JetBrains Mono",Consolas,monospace';
      } else if (stacked) {
        // 個股頁用：標籤放右側價格欄外，依價位由上而下排；彼此至少隔 gap，且避開最新價框，用短引線連回實際價位。
        const gap = 19, top0 = t + 8, bottom = t + ph - 8;
        // 手機共用同一條價位欄，標籤中心須避開最新價框；桌面仍維持雙欄。
        const blocked = compactStacked && tagTop !== null ? { min: tagTop - 9, max: tagBottom + 9 } : null;
        const avoidPrice = (slot, direction) => !blocked || slot < blocked.min || slot > blocked.max
          ? slot : direction > 0 ? blocked.max : blocked.min;
        const slots = [];
        sortedOv.forEach(o => {
          let s = Math.max(y(o.value), slots.length ? slots[slots.length - 1] + gap : top0);
          s = avoidPrice(s, 1);
          slots.push(s);
        });
        // 超出底部就整串往上推（保持間距並再次避開最新價框）。
        for (let i = slots.length - 1; i >= 0; i--) {
          const limit = i === slots.length - 1 ? bottom : slots[i + 1] - gap;
          if (slots[i] > limit) slots[i] = avoidPrice(limit, -1);
        }
        for (let i = 1; i < slots.length; i++) {
          const limit = slots[i - 1] + gap;
          if (slots[i] < limit) slots[i] = avoidPrice(limit, 1);
        }
        const boxes = [];
        sortedOv.forEach((o, k) => {
          const yy = y(o.value), ly = slots[k];
          x.strokeStyle = o.color || css('--gold'); x.setLineDash([5, 4]); x.lineWidth = 1.2;
          x.beginPath(); x.moveTo(l, yy); x.lineTo(l + pw, yy); x.stroke(); x.setLineDash([]);
          const lx = l + pw + (compactStacked ? 3 : 52);
          x.lineWidth = 1; x.beginPath(); x.moveTo(l + pw, yy); x.lineTo(lx, ly); x.stroke();
          x.font = '600 11.5px "JetBrains Mono",Consolas,monospace';
          const w = x.measureText(o.label).width + 10;
          x.fillStyle = css('--panel') || '#fff'; x.fillRect(lx, ly - 8, w, 16);
          x.strokeStyle = o.color || css('--gold'); x.strokeRect(lx + .5, ly - 7.5, w - 1, 15);
          x.fillStyle = o.color || css('--gold'); x.textBaseline = 'middle'; x.textAlign = 'left';
          x.fillText(o.label, lx + 5, ly + .5);
          boxes.push({ y: ly - 8, h: 16, label: o.label });
          x.font = '11.5px "JetBrains Mono",Consolas,monospace'; x.textBaseline = 'alphabetic';
        });
        window.__kchartLabelBoxes = boxes; // 驗收用：標籤框位置（判斷是否重疊）
      } else sortedOv.forEach((o, k) => {
        x.strokeStyle = o.color || css('--gold'); x.setLineDash([5, 4]); x.lineWidth = 1.2;
        x.beginPath(); x.moveTo(l, y(o.value)); x.lineTo(l + pw, y(o.value)); x.stroke(); x.setLineDash([]);
        x.fillStyle = o.color || css('--gold'); x.textAlign = 'left';
        const above = o.pos ? o.pos === 'above' : k === 0; x.textBaseline = above ? 'bottom' : 'top';
        if (o.align === 'right') { x.textAlign = 'right'; x.fillText(o.label, l + pw - 6, y(o.value) + (above ? -3 : 3)); x.textAlign = 'left'; }
        else x.fillText(o.label, l + 6, y(o.value) + (above ? -3 : 3));
        x.textBaseline = 'alphabetic';
      });
      if (this.drawings) this.drawings.drawLines(x, this.geo);
      // 布林通道 20：畫在 K 棒後面，淡色帶加上下軌細線。連續有值的每一段各自成帶，缺值處斷開。
      const bandColor = css('--dim');
      for (let i = start; i < end;) {
        if (!bands[i]) { i++; continue; }
        let stop = i;
        while (stop < end && bands[stop]) stop++;
        const px = index => l + step * (index - start + .5);
        if (stop - i > 1) {
          x.fillStyle = bandColor; x.globalAlpha = .08; x.beginPath();
          x.moveTo(px(i), y(bands[i].upper));
          for (let j = i + 1; j < stop; j++) x.lineTo(px(j), y(bands[j].upper));
          for (let j = stop - 1; j >= i; j--) x.lineTo(px(j), y(bands[j].lower));
          x.fill(); x.globalAlpha = 1;
        }
        for (const edge of ['upper', 'lower']) {
          x.strokeStyle = bandColor; x.globalAlpha = .55; x.lineWidth = 1; x.beginPath();
          x.moveTo(px(i), y(bands[i][edge]));
          for (let j = i + 1; j < stop; j++) x.lineTo(px(j), y(bands[j][edge]));
          x.stroke(); x.globalAlpha = 1;
        }
        i = stop;
      }
      // K棒
      const bw = Math.max(1, Math.min(14, step * .66));
      // 每根蠟燭本體的位置只算一次：落影、亮邊、本體都用同一份，影子不會和本體對不上。
      // 一字鎖（開高低收同一價，本人 2026-11-24「一字鎖的股票我是看不出來的」，台玻當天鎖漲停 63.9）：
      // 原本本體只有 1px、沒有影線，盤中那一根又是半透明，幾乎看不到。一字的本體改成 3px 高的實心橫條。
      // 顏色：開盤＝收盤時看不出漲跌，改用和前一根收盤比（鎖漲停是紅、鎖跌停是綠）；其他 K 棒照舊用開盤比。
      const LOCK_PX = 3;
      const bodies = this.line ? [] : vis.map((c, i) => {
        if (!hasPrice(c)) return false;
        const prev = this.candles[start + i - 1];
        const rise = c.close !== c.open ? c.close > c.open : !(prev && hasPrice(prev) && c.close < prev.close);
        const locked = c.high === c.low;
        const h = locked ? LOCK_PX : Math.max(1, Math.abs(y(c.open) - y(c.close)));
        return { c, cx: l + step * (i + .5), top: locked ? y(c.close) - LOCK_PX / 2 : y(Math.max(c.open, c.close)), h, rise, locked,
          live: Boolean(this.opts.liveLast) && start + i === n - 1 };
      });
      // 浮雕落影（立體重設計 C 包）：本體底下先畫一塊往右下偏的影子，蠟燭本身照舊畫在上面，位置、寬度、顏色不變。
      // 顏色由主題的 --candle-shadow 給（沒有就不畫）；深色的底上影子看不出來，主題另給 --candle-rim 時，
      // 本體上緣外面多一條 1px 的亮邊（和板的上緣亮邊同一個道理）。拖曳、縮放進行中不畫（this.busy），放開之後補畫。
      // 盤中最後一根是半透明加外框的，底下的影子會透出來，那一根不畫。
      if (!pen && !this.busy && bw >= 2) {
        const passes = [
          { fill: css('--candle-shadow'), dx: RELIEF.x, dy: RELIEF.y, height: body => body.h },
          { fill: css('--candle-rim'), dx: 0, dy: -1, height: () => 1 },
        ];
        for (const pass of passes) {
          if (!pass.fill || pass.fill === 'transparent') continue;
          x.fillStyle = pass.fill;
          for (const body of bodies) if (body && !body.live) x.fillRect(body.cx - bw / 2 + pass.dx, body.top + pass.dy, bw, pass.height(body));
        }
      }
      for (const body of bodies) {
        if (!body) continue;
        const { c, cx, top, h } = body, col = body.rise ? up : dn;
        if (pen && !body.live) {
          const { width, hollow, stroke } = pen.candle(step,c.open,c.close,body.locked,h);
          const left = cx - width/2;
          x.strokeStyle = col; x.fillStyle = col; x.lineWidth = 1.1;
          x.beginPath(); x.moveTo(cx,y(c.high)); x.lineTo(cx,y(c.low)); x.stroke();
          x.beginPath();
          x.roundRect(left+stroke/2, top+stroke/2, width-stroke, h-stroke, hollow ? .8 : .6);
          if (hollow) {
            x.fillStyle = palette.paper || css('--tone-base') || css('--bg'); x.fill();
            x.lineWidth = stroke; x.stroke();
          } else x.fill();
          continue;
        }
        x.strokeStyle = col; x.fillStyle = col; x.lineWidth = 1;
        x.beginPath(); x.moveTo(cx, y(c.high)); x.lineTo(cx, y(c.low)); x.stroke();
        if (body.live && body.locked) {
          // 盤中一字：實心橫條，外框照盤中那一根的樣子（半透明的 3px 會看不到）
          x.fillRect(cx - bw / 2, top, bw, h);
          x.lineWidth = 1.4; x.strokeRect(cx - bw / 2 - 1.5, top - 1.5, bw + 3, h + 3);
        } else if (body.live) {
          x.globalAlpha = .45; x.fillRect(cx - bw / 2, top, bw, h); x.globalAlpha = 1;
          x.lineWidth = 1.4; x.strokeRect(cx - bw / 2 - 1.5, top - 1.5, bw + 3, h + 3);
        } else x.fillRect(cx - bw / 2, top, bw, h);
      }
      // 線模式：收盤（淨值）連成一條墨色線，缺值處斷開（本人 11-18 選樣品 B）。
      if (this.line) {
        x.strokeStyle = ink; x.lineWidth = 1.6; x.lineJoin = 'round'; x.beginPath(); let on = false;
        vis.forEach((c, i) => {
          if (!this.priced(c)) { on = false; return; }
          const px = l + step * (i + .5);
          on ? x.lineTo(px, y(c.close)) : x.moveTo(px, y(c.close)); on = true;
        });
        x.stroke(); x.lineWidth = 1;
      }
      // 使用者自訂均線（不設上限，預設 MA18／MA45；本人 11-17）。
      // 四條線四種看得出差別的顏色：橘、金、藍、灰（布林通道是更淡的灰帶）
      const maColors = this.maColors(css);
      // 上下範圍只看 K 棒（fitCandles）時，天數長的均線（例如 MA240）可能在範圍外：裁在 K 線區裡，不畫到日期上
      x.save(); x.beginPath(); x.rect(l, t, pw, ph); x.clip();
      this.maPeriods.forEach((p, index) => {
        x.strokeStyle = maColors[index]; x.lineWidth = index < 2 ? 1.8 : 1.2;
        if (pen) {
          x.lineWidth = p === 5 ? 1.6 : p === 20 ? 1.35 : 1.1;
          x.globalAlpha = p === 5 ? .9 : p === 20 ? .85 : .67;
          x.setLineDash(p === 60 ? [4,4] : []); x.lineJoin = 'round';
        }
        x.beginPath(); let on = false;
        for (let i = start; i < end; i++) { const v = this.ma[p][i]; if (v == null) { on = false; continue; } const px = l + step * (i - start + .5); on ? x.lineTo(px, y(v)) : x.moveTo(px, y(v)); on = true; }
        x.stroke();
      });
      x.restore();
      // 帶 ma 的判斷線（例如轉強線是半年線）：整條均線，虛線、判斷線的顏色；超出畫面上下的部分裁掉
      const trendLines = inline ? this.overlays.filter(o => this.curveOf(o)) : [];
      if (trendLines.length) {
        x.save(); x.beginPath(); x.rect(l, t, pw, ph); x.clip();
        trendLines.forEach(o => {
          const series = this.curveOf(o);
          x.strokeStyle = o.color || css('--gold'); x.lineWidth = 1.6; x.setLineDash([6, 4]); x.beginPath(); let on = false;
          for (let i = start; i < end; i++) { const v = series[i]; if (v == null) { on = false; continue; } const px = l + step * (i - start + .5); on ? x.lineTo(px, y(v)) : x.moveTo(px, y(v)); on = true; }
          x.stroke(); x.setLineDash([]);
        });
        x.restore();
      }
      // 均線與布林通道的名稱寫在圖的左上角，字的顏色就是線的顏色（本人 11-15：有顏色但看不出哪個顏色是哪一條）。
      x.font = TAG_NAME_FONT; x.textBaseline = 'top'; x.textAlign = 'left';
      let nameX = l + 6;
      // legend:false：名稱由頁面寫在圖上方，畫布這裡不寫
      (this.opts.legend === false ? [] : [...this.maPeriods.map((p, index) => [`MA${p}`, maColors[index]]), ['布林20', bandColor]]).forEach(([name, color]) => {
        // 布林通道的線是半透明的，名稱也用同樣的淡度，和同色系的第三條均線才分得出來
        x.globalAlpha = color === bandColor ? .55 : 1;
        x.fillStyle = color; x.fillText(name, nameX, t - 5); nameX += x.measureText(name).width + 10;
      });
      x.globalAlpha = 1;
      x.font = '11.5px "JetBrains Mono",Consolas,monospace'; x.textBaseline = 'alphabetic';
      // 最新價標籤
      const last = this.candles[n - 1];
      if (tags && end === n && this.priced(last)) {
        const real = y(last.close), cs = tagSlots.find(g => g.close), py = cs ? cs.slot : real;
        x.strokeStyle = ink; x.lineWidth = 1; x.setLineDash([2, 3]);
        x.beginPath(); x.moveTo(l, Math.round(real) + .5); x.lineTo(l + pw, Math.round(real) + .5); x.stroke(); x.setLineDash([]);
        if (Math.abs(py - real) > 1) { x.beginPath(); x.moveTo(l + pw, real); x.lineTo(l + pw + 2, real); x.lineTo(tagX, py); x.stroke(); }
        x.fillStyle = ink; x.beginPath(); x.roundRect ? x.roundRect(tagX, py - tagH / 2, tagW, tagH, 4) : x.rect(tagX, py - tagH / 2, tagW, tagH); x.fill();
        x.fillStyle = css('--bg'); x.textBaseline = 'middle';
        x.font = '500 11px "Noto Sans TC","Microsoft JhengHei",sans-serif'; x.textAlign = 'left'; if (!numbersOnly) x.fillText(this.closeLabel, tagX + 6, py + .5);
        x.font = '600 11.5px "JetBrains Mono",Consolas,monospace'; x.textAlign = 'right'; x.fillText(fmtTag(last.close), tagX + tagW - (numbersOnly ? 5 : 6), py + .5);
        x.textAlign = 'left'; x.font = '11.5px "JetBrains Mono",Consolas,monospace';
      } else if (inline) {
        inlineTicks.forEach(v => inlineText(fmtTag(v), l + 4, y(v) - 7, 'left'));
        if (pen && lastClose !== null) {
          const cy = Math.max(10,Math.min(H-10,y(lastClose)));
          x.save(); x.fillStyle = palette.badge; x.beginPath();
          x.roundRect(W-r+5,cy-10,r-6,20,5); x.fill();
          x.textAlign = 'center'; x.textBaseline = 'middle'; x.font = '650 12px system-ui';
          x.fillStyle = palette.badgeText; x.fillText(fmtTag(lastClose), W-r/2+2,cy,r-10); x.restore();
        }
        if (end === n && this.priced(last)) {
          const real = Math.round(y(last.close)) + .5;
          x.strokeStyle = pen ? palette.grid : ink; x.lineWidth = 1; x.setLineDash(pen ? [3,4] : [2,3]); x.beginPath(); x.moveTo(l, real); x.lineTo(l + pw, real); x.stroke(); x.setLineDash([]);
        }
        // 畫面上最高、最低的那一根：旁邊一小段線接價格，往圖中間的方向寫（不會跑出圖外）。線模式（基金淨值）只看收盤。
        const hiKey = this.line ? 'close' : 'high', loKey = this.line ? 'close' : 'low';
        let hiAt = -1, loAt = -1;
        vis.forEach((c, i) => { if (!this.priced(c)) return; if (hiAt < 0 || c[hiKey] > vis[hiAt][hiKey]) hiAt = i; if (loAt < 0 || c[loKey] < vis[loAt][loKey]) loAt = i; });
        [[hiAt, hiKey], [loAt, loKey]].forEach(([i, key]) => {
          if (i < 0) return;
          const cx = l + step * (i + .5), py = y(vis[i][key]), right = cx < l + pw / 2;
          x.strokeStyle = dim; x.lineWidth = 1; x.beginPath(); x.moveTo(cx + (right ? 3 : -3), py); x.lineTo(cx + (right ? 12 : -12), py); x.stroke();
          inlineText(fmtTag(vis[i][key]), cx + (right ? 14 : -14), py, right ? 'left' : 'right', css('--dim'));
        });
        x.font = '11.5px "JetBrains Mono",Consolas,monospace'; x.textBaseline = 'alphabetic'; x.textAlign = 'left';
      } else if (end === n && this.priced(last)) { const pw2 = stacked ? 46 : r - 4; x.fillStyle = ink; x.textBaseline = 'middle'; x.fillRect(l + pw + 2, y(last.close) - 9, pw2, 18); x.fillStyle = css('--bg'); x.fillText(fmt(last.close, 0), l + pw + 7, y(last.close)); }
      // 畫線的價位標示與選取把手最後才畫：壓在 K 棒與現價虛線上面，才看得到。
      if (this.drawings) this.drawings.drawOnTop(x, this.geo);
      // 驗收用：右側刻度文字框與現價框的位置。
      this.debugBoxes = { axis: axisBoxes, price: end === n && this.priced(last) ? { y: y(last.close) - 9, h: 18 } : null, height: H, outside: outsideMarks };
      // MACD
      if (this.showMacd) {
        const top = H - macdH, mv = this.macd.slice(start, end).filter(m => m.ready);
        const amp = Math.max(1, ...mv.map(m => Math.max(Math.abs(m.dif), Math.abs(m.dea), Math.abs(m.hist)))) * 1.1;
        const my = v => top + macdH / 2 - v / amp * (macdH / 2 - 4);
        x.strokeStyle = line; x.beginPath(); x.moveTo(l, my(0)); x.lineTo(l + pw, my(0)); x.stroke();
        x.fillStyle = dim; x.textBaseline = 'top'; x.fillText('MACD(12,26,9)', l + 4, top + 2);
        for (let i = start; i < end; i++) { const m = this.macd[i]; if (!m.ready) continue; const px = l + step * (i - start + .5); x.fillStyle = m.hist >= 0 ? up : dn; x.globalAlpha = .7; x.fillRect(px - bw / 2, Math.min(my(0), my(m.hist)), bw, Math.abs(my(m.hist) - my(0)) || 1); x.globalAlpha = 1; }
        [['dif', ink], ['dea', css('--gold')]].forEach(([k, col]) => { x.strokeStyle = col; x.lineWidth = 1.2; x.beginPath(); let on = false; for (let i = start; i < end; i++) { const m = this.macd[i]; if (!m.ready) { on = false; continue; } const px = l + step * (i - start + .5); on ? x.lineTo(px, my(m[k])) : x.moveTo(px, my(m[k])); on = true; } x.stroke(); });
        const picked = this.hover >= start && this.hover < end ? this.macd[this.hover] : null;
        if (picked && picked.ready) {
          const paper = css('--bg');
          const hx = l + step * (this.hover - start + .5), macdX = inline ? (hx > l + pw / 2 ? l + 4 : l + pw - 88) : tagX;
          drawTags(x, macdX, inline ? 84 : tagW, tagH, placeTags([{ name: 'DIF', text: fmt(picked.dif, 1), y: my(picked.dif), bg: ink, fg: paper }, { name: 'DEA', text: fmt(picked.dea, 1), y: my(picked.dea), bg: css('--gold'), fg: paper },
            { name: '柱', text: `${picked.hist < 0 ? '−' : '+'}${fmt(Math.abs(picked.hist), 1)}`, y: my(picked.hist), bg: picked.hist >= 0 ? up : dn, fg: paper }],
          top + tagH / 2 + (inline ? 14 : 0), H - tagH / 2, tagGap), true);   // 圖裡面時讓開左上角的「MACD(12,26,9)」
          x.font = '11.5px "JetBrains Mono",Consolas,monospace';
        }
      }
      // 十字線；選取那一天的開高低收標在右側價格欄，日期標在時間軸上、十字線的正下方。
      this.debugBoxes.picked = null; this.debugBoxes.cross = null;
      if (this.hover >= start && this.hover < end) {
        const i = this.hover, c = this.candles[i], cx = l + step * (i - start + .5);
        x.strokeStyle = dim; x.setLineDash([3, 3]); x.beginPath(); x.moveTo(cx, t); x.lineTo(cx, H - 4); x.stroke(); x.setLineDash([]);
        const before = this.candles[i - 1];   // 開盤＝收盤（一字、十字）時和前一根收盤比，和 K 棒同一個顏色規則
        const rising = c.close !== c.open ? c.close > c.open : !(before && hasPrice(before) && c.close < before.close);
        const paper = css('--bg'), tone = rising ? up : dn;
        const prices = this.line ? (this.priced(c) ? [{ name: this.closeLabel, text: fmtTag(c.close), y: y(c.close), bg: ink, fg: paper, edge: ink }] : [])
          : hasPrice(c) ? [['開', c.open], ['高', c.high], ['低', c.low], ['收', c.close]].map(([name, value]) => (
            { name, text: fmtTag(value), y: y(value), bg: name === '收' ? tone : paper, fg: name === '收' ? paper : ink, edge: tone })) : [];
        // 十字線的橫線：對準選到那一天的收盤價（本人 11-24「十字線水平虛線是要直接對準我點到那天的收盤價」；
        // 原本跟著游標／手指的高度）。那個價位已經由開高低收裡的「收」標出來，橫線不另外再標一個價位籤。
        // 副圖裡的橫線由 chart-studies.js 對準那一天那個指標的數值。
        const closeY = (this.line ? this.priced(c) : hasPrice(c)) ? y(c.close) : null;
        const crossY = closeY !== null && closeY >= t && closeY <= t + ph ? closeY : null;
        const crossW = 0;
        const pickW = inline ? 84 : numbersOnly ? Math.max(tagW, 84) : tagW;   // 只寫數字的窄欄：開高低收往左借位置，名稱照寫
        // 圖裡面：十字線的另一邊；那一邊剛好是右邊、又有橫線的價位籤時，往左讓出價位籤的寬度，兩者不重疊
        const pickX = inline ? (cx > l + pw / 2 ? l + 4 : l + pw - pickW - 4 - (crossW ? crossW + 2 : 0)) : tagX + tagW - pickW;
        drawTags(x, pickX, pickW, tagH, placeTags(prices, t + tagH / 2, t + ph - tagH / 2, tagGap));
        x.font = TAG_VALUE_FONT;
        const dateWidth = x.measureText(c.label).width + 12;
        drawTags(x, Math.max(l, Math.min(l + pw - dateWidth, cx - dateWidth / 2)), dateWidth, tagH, [{ name: '', text: c.label, slot: strip ? H-12 : t + ph + b / 2 + 1, bg: ink, fg: paper }]);
        // 驗收用：這一天實際標出來的日期與四個價位。
        this.debugBoxes.picked = { date: c.label, tags: prices.map(({ name, text: value }) => ({ name, text: value })) };
        if (crossY !== null) {
          const lineY = Math.round(crossY) + .5;
          x.strokeStyle = dim; x.lineWidth = 1; x.setLineDash([3, 3]); x.beginPath(); x.moveTo(l, lineY); x.lineTo(l + pw, lineY); x.stroke(); x.setLineDash([]);
          // 驗收用：橫線的高度與它對準的價位（那一天的收盤）。
          this.debugBoxes.cross = { y: lineY, value: c.close, text: fmtTag(c.close) };
        }
      }
      if (this.studies) this.studies.draw();
      if (this.opts.onDraw) this.opts.onDraw();
    }
  }
  window.KChart = KChart;
  window.KChartTags = { place: placeTags, draw: drawTags };
  // 5 年歷史日線（欄位式：d 為 YYYYMMDD 整數）裡，比 bars 第一根更早的 K 棒。
  // 歷史必須涵蓋 bars 的第一根且收盤一致才接：還原係數不同步或資料不是同一檔時回空陣列，圖維持原樣。
  // 基金的長日線只有 d 與 c（淨值）：接出來的每一天只有日期與收盤。
  function olderBars(bars, history) {
    if (!Array.isArray(bars) || !bars.length || !history || history.schema !== 'stock-history/v1') return [];
    const closeOnly = ['o', 'h', 'l', 'v'].every(key => !(key in history));
    const columns = (closeOnly ? ['d', 'c'] : ['d', 'o', 'h', 'l', 'c', 'v']).map(key => history[key]);
    if (columns.some(column => !Array.isArray(column) || column.length !== history.d.length)) return [];
    const first = bars[0];
    const join = history.d.indexOf(Number(String(first.date).replaceAll('-', '')));
    if (join < 0 || Math.abs(history.c[join] - first.close) > 0.011) return [];
    return history.d.slice(0, join).map((day, i) => {
      const text = String(day);
      const date = `${text.slice(0, 4)}-${text.slice(4, 6)}-${text.slice(6, 8)}`;
      if (closeOnly) return { date, close: history.c[i] };
      return { date, open: history.o[i], high: history.h[i],
        low: history.l[i], close: history.c[i], volume: history.v[i] };
    });
  }

  window.KChartMath = { sma, ema, macd, bollinger, normalizePeriods, olderBars };
})();
