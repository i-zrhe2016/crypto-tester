// cryptotester — BTCUSD 4h 复盘
// 数据来源：Bitfinex 公共 API

(function () {
  const API_URL = '/api/candles';
  const ONE_DAY = 24 * 60 * 60 * 1000;

  // DOM
  const chartEl = document.getElementById('chart');
  const playBtn = document.getElementById('playBtn');
  const restartBtn = document.getElementById('restartBtn');
  const speedSelect = document.getElementById('speedSelect');
  const progressText = document.getElementById('progressText');
  const startTimeInput = document.getElementById('startTime');
  const endTimeInput = document.getElementById('endTime');
  const loadBtn = document.getElementById('loadBtn');
  const chartWrap = document.querySelector('.chart-wrap');
  const loadBar = document.getElementById('loadBar');
  const loadBarInner = document.getElementById('loadBarInner');
  const drawBtn = document.getElementById('drawBtn');
  const undoBtn = document.getElementById('undoBtn');
  const clearBtn = document.getElementById('clearBtn');
  const drawLayer = document.getElementById('drawLayer');

  // State
  let chart = null;
  let candleSeries = null;
  let data = [];
  let i = 0;
  let timer = null;
  let playing = false;
  let baseIntervalMs = 400; // 1x = 400ms/根
  const FOUR_H = 4 * 60 * 60 * 1000;
  let drawings = [];
  let draft = null;
  let ctx = null;
  let dpr = window.devicePixelRatio || 1;
  let drawingEnabled = false;

  // Fetch one page of candles with params
  async function fetchCandlesPage({ start, end, limit = 5000, sort = 1 }) {
    const q = new URLSearchParams();
    if (typeof start === 'number') q.set('start', String(start));
    if (typeof end === 'number') q.set('end', String(end));
    if (typeof limit === 'number') q.set('limit', String(limit));
    if (typeof sort === 'number') q.set('sort', String(sort));
    const url = `${API_URL}?${q.toString()}`;
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) {
      throw new Error(`获取数据失败: ${res.status} ${res.statusText}`);
    }
    const raw = await res.json();
    // Bitfinex: [ MTS, OPEN, CLOSE, HIGH, LOW, VOLUME ]
    const mapped = raw.map((r) => ({
      time: Math.floor(r[0] / 1000),
      open: Number(r[1]),
      close: Number(r[2]),
      high: Number(r[3]),
      low: Number(r[4]),
    }));
    return mapped;
  }

  async function fetchAllBefore(startMs, maxCandles = 100000) {
    const pageSize = 5000;
    let endCursor = startMs - 1;
    let acc = [];
    while (endCursor > 0 && acc.length < maxCandles) {
      const page = await fetchCandlesPage({ end: endCursor, limit: pageSize, sort: -1 });
      if (!page.length) break;
      acc.push(...page);
      const oldest = page[page.length - 1]; // sort=-1 => newest..oldest
      const oldestMs = oldest.time * 1000;
      const nextEnd = oldestMs - 1;
      if (nextEnd >= endCursor) break; // safety
      endCursor = nextEnd;
      if (page.length < pageSize) break; // no more
    }
    // Now acc is newest..oldest; reverse to ascending
    acc.reverse();
    // Filter to <= startMs - 1 strictly
    const res = acc.filter(c => (c.time * 1000) < startMs);
    return res;
  }

  async function fetchAscPaged(startMs, endMs, maxCandles = 100000) {
    const pageSize = 5000;
    let startCursor = startMs;
    let out = [];
    while (startCursor <= endMs && out.length < maxCandles) {
      const page = await fetchCandlesPage({ start: startCursor, end: endMs, limit: pageSize, sort: 1 });
      if (!page.length) break;
      out.push(...page);
      const last = page[page.length - 1]; // ascending
      const nextStart = last.time * 1000 + 1;
      if (nextStart <= startCursor) break; // safety
      startCursor = nextStart;
      if (page.length < pageSize) break;
    }
    return out;
  }

  function parseDatetimeLocalValueToMs(value) {
    // value like "2025-10-06T00:00"
    if (!value) return Date.now();
    // Treat as local time; convert to ms
    const dt = new Date(value);
    const ms = dt.getTime();
    if (isNaN(ms)) return Date.now();
    return ms;
  }

  function formatDatetimeLocalFromMs(ms) {
    const d = new Date(ms);
    const pad = (n) => String(n).padStart(2, '0');
    const y = d.getFullYear();
    const m = pad(d.getMonth() + 1);
    const day = pad(d.getDate());
    const hh = pad(d.getHours());
    const mm = pad(d.getMinutes());
    return `${y}-${m}-${day}T${hh}:${mm}`;
  }

  function floorTo4h(ms) {
    return Math.floor(ms / FOUR_H) * FOUR_H;
  }

  function setLoadingBarVisible(v) {
    if (!loadBar) return;
    loadBar.style.display = v ? 'inline-block' : 'none';
  }

  function updateLoadingBar(loaded, total, label) {
    if (!loadBarInner) return;
    const pct = total > 0 ? Math.min(100, Math.floor((loaded / total) * 100)) : 0;
    loadBarInner.style.width = pct + '%';
    if (progressText) {
      const lbl = label || '加载中';
      progressText.textContent = `${lbl}：${loaded}/${total} (${pct}%)`;
    }
  }

  function chunkRanges(startMs, endMs, chunkDays) {
    const chunk = chunkDays * ONE_DAY;
    const out = [];
    for (let s = startMs; s < endMs; s += chunk) {
      const e = Math.min(s + chunk - 1, endMs);
      out.push({ s, e });
    }
    return out;
  }

  async function mapLimit(items, limit, fn) {
    const ret = new Array(items.length);
    let i = 0;
    let active = 0;
    return await new Promise((resolve, reject) => {
      const next = () => {
        if (i >= items.length && active === 0) return resolve(ret);
        while (active < limit && i < items.length) {
          const cur = i++;
          active++;
          Promise.resolve(fn(items[cur], cur))
            .then((res) => { ret[cur] = res; active--; next(); })
            .catch((err) => reject(err));
        }
      };
      next();
    });
  }

  async function fetchEarliestMs() {
    const earliest = await fetchCandlesPage({ start: 0, limit: 1, sort: 1 });
    if (earliest && earliest.length) return earliest[0].time * 1000;
    return floorTo4h(Date.now() - 10 * 365 * ONE_DAY); // fallback
  }

  async function loadPeriod(startMs, endMs) {
    try {
      const now = Date.now();
      let end = Math.min(floorTo4h(endMs || now), now);
      let start = floorTo4h(startMs || (end - 365 * ONE_DAY));
      if (start > end) { const t = start; start = end; end = t; }

      setLoadingBarVisible(true);
      updateLoadingBar(0, 1, '准备中');

      const earliestMs = await fetchEarliestMs();
      const expectedPre = start > earliestMs ? Math.floor((start - earliestMs) / FOUR_H) : 0;
      const expectedWithin = end > start ? Math.floor((end - start) / FOUR_H) + 1 : 0;
      const totalExpected = Math.max(1, expectedPre + expectedWithin);
      let loadedCount = 0;
      updateLoadingBar(0, totalExpected, '加载中');

      const preRanges = start > earliestMs ? chunkRanges(earliestMs, start, 360) : [];
      const withinRanges = end > start ? chunkRanges(start, end + 1, 360) : [];

      const fetchRange = async ({ s, e }) => {
        const page = await fetchCandlesPage({ start: s, end: e, limit: 5000, sort: 1 });
        loadedCount += page.length;
        updateLoadingBar(loadedCount, totalExpected, '加载中');
        return page;
      };

      const prePromise = (async () => {
        if (!preRanges.length) return [];
        const pages = await mapLimit(preRanges, 4, fetchRange);
        return pages.flat().sort((a, b) => a.time - b.time);
      })();

      const withinPromise = (async () => {
        if (!withinRanges.length) return [];
        const pages = await mapLimit(withinRanges, 4, fetchRange);
        return pages.flat().sort((a, b) => a.time - b.time);
      })();

      const pre = await prePromise;
      if (!pre.length && !withinRanges.length) {
        if (progressText) progressText.textContent = '未获取到任何K线数据';
        setLoadingBarVisible(false);
        return;
      }

      pause();
      candleSeries.setData(pre);
      const within = await withinPromise;
      data = [...pre, ...within];
      i = pre.length;
      updateProgress(i);
      setLoadingBarVisible(false);
      play();
    } catch (err) {
      console.error(err);
      if (progressText) progressText.textContent = '加载失败，打开控制台查看错误详情';
      setLoadingBarVisible(false);
    }
  }

  function initChart() {
    if (chart) return chart;
    chart = LightweightCharts.createChart(chartEl, {
      autoSize: true,
      layout: {
        background: { type: 'solid', color: getCss('--panel') },
        textColor: getCss('--text'),
      },
      grid: {
        vertLines: { color: '#1f2630' },
        horzLines: { color: '#1f2630' },
      },
      crosshair: { mode: 0 },
      rightPriceScale: { borderColor: '#1f2630', scaleMargins: { top: 0.2, bottom: 0.2 } },
      timeScale: { borderColor: '#1f2630' },
    });
    candleSeries = chart.addCandlestickSeries({
      priceFormat: { type: 'price', precision: 2, minMove: 0.01 },
      upColor: '#16a34a', borderUpColor: '#16a34a', wickUpColor: '#16a34a',
      downColor: '#e11d48', borderDownColor: '#e11d48', wickDownColor: '#e11d48',
    });
    // Resize observer for container
    const ro = new ResizeObserver(() => { chart.timeScale().fitContent(); resizeOverlayCanvas(); });
    ro.observe(chartEl);
    chart.timeScale().subscribeVisibleTimeRangeChange(() => redrawOverlay());
    setupOverlay();
    return chart;
  }

  function getCss(varName) {
    return getComputedStyle(document.documentElement).getPropertyValue(varName).trim();
  }

  function setupOverlay() {
    if (!drawLayer) return;
    ctx = drawLayer.getContext('2d');
    resizeOverlayCanvas();
    updateDrawingMode();
    drawLayer.addEventListener('mousedown', onPointerDown);
    drawLayer.addEventListener('mousemove', onPointerMove);
    window.addEventListener('mouseup', onPointerUp);
  }

  function resizeOverlayCanvas() {
    if (!drawLayer) return;
    const rect = chartEl.getBoundingClientRect();
    dpr = window.devicePixelRatio || 1;
    drawLayer.width = Math.max(1, Math.floor(rect.width * dpr));
    drawLayer.height = Math.max(1, Math.floor(rect.height * dpr));
    drawLayer.style.width = rect.width + 'px';
    drawLayer.style.height = rect.height + 'px';
    if (ctx) ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    redrawOverlay();
  }

  function updateDrawingMode() {
    if (!drawLayer) return;
    drawLayer.style.pointerEvents = drawingEnabled ? 'auto' : 'none';
    drawLayer.style.cursor = drawingEnabled ? 'crosshair' : 'default';
    updateDrawButton();
  }

  function toggleDrawingMode() {
    drawingEnabled = !drawingEnabled;
    draft = null;
    updateDrawingMode();
  }

  function updateDrawButton() {
    if (!drawBtn) return;
    drawBtn.textContent = drawingEnabled ? '🛑 停止画线' : '✏️ 趋势线';
    drawBtn.title = drawingEnabled ? '点击停止画线' : '点击开始画线';
  }

  function priceToY(price) {
    if (!candleSeries) return null;
    const y = candleSeries.priceToCoordinate(price);
    return typeof y === 'number' ? y : null;
  }
  function timeToX(timeSec) {
    const x = chart.timeScale().timeToCoordinate(timeSec);
    return typeof x === 'number' ? x : null;
  }
  function xyToPriceTime(x, y) {
    const time = chart.timeScale().coordinateToTime(x);
    const price = candleSeries.coordinateToPrice(y);
    // Validate numeric outputs; coordinateToTime may return undefined
    if (time == null || typeof price !== 'number' || isNaN(price)) return { time: null, price: null };
    return { time, price };
  }

  function onPointerDown(e) {
    if (!drawingEnabled) return;
    const rect = drawLayer.getBoundingClientRect();
    const x = (e.clientX - rect.left);
    const y = (e.clientY - rect.top);
    const { time, price } = xyToPriceTime(x, y);
    if (time == null || price == null) return;
    if (!draft) {
      draft = { type: 'trend', p1: { time, price }, p2: null };
    } else if (draft && draft.type === 'trend' && draft.p1 && !draft.p2) {
      draft.p2 = { time, price };
      commitDraft();
    }
  }

  function onPointerMove(e) {
    if (!draft) return;
    const rect = drawLayer.getBoundingClientRect();
    const x = (e.clientX - rect.left);
    const y = (e.clientY - rect.top);
    const { time, price } = xyToPriceTime(x, y);
    if (time == null || price == null) return;
    if (draft.type === 'trend') {
      draft.p2 = { time, price };
      redrawOverlay();
    }
  }
  function onPointerUp() {
    // no-op
  }

  function commitDraft() {
    if (!draft) return;
    if (draft.type === 'trend' && draft.p1 && draft.p2) {
      drawings.push({ type: 'trend', p1: draft.p1, p2: draft.p2 });
    }
    draft = null;
    redrawOverlay();
  }

  function redrawOverlay() {
    if (!ctx || !drawLayer) return;
    const w = drawLayer.width / dpr;
    const h = drawLayer.height / dpr;
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, drawLayer.width, drawLayer.height);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const drawLine = (x1, y1, x2, y2, color = '#e6edf3', width = 1.4, dash = []) => {
      if ([x1, y1, x2, y2].some(v => typeof v !== 'number' || isNaN(v))) return;
      ctx.beginPath();
      ctx.setLineDash(dash);
      ctx.lineWidth = width;
      ctx.strokeStyle = color;
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
      ctx.stroke();
    };

    for (const d of drawings) {
      if (d.type === 'trend') {
        const x1 = timeToX(d.p1.time), y1 = priceToY(d.p1.price);
        const x2 = timeToX(d.p2.time), y2 = priceToY(d.p2.price);
        if (x1 != null && y1 != null && x2 != null && y2 != null) drawLine(x1, y1, x2, y2, '#eab308', 1.6);
      }
    }

    if (draft && draft.type === 'trend' && draft.p1) {
      const x1 = timeToX(draft.p1.time), y1 = priceToY(draft.p1.price);
      const x2 = draft.p2 ? timeToX(draft.p2.time) : null;
      const y2 = draft.p2 ? priceToY(draft.p2.price) : null;
      const rx2 = x2 != null ? x2 : x1;
      const ry2 = y2 != null ? y2 : y1;
      if (x1 != null && y1 != null && rx2 != null && ry2 != null) drawLine(x1, y1, rx2, ry2, '#60a5fa', 1.4, [6, 4]);
    }

    ctx.restore();
  }

  function updateProgress(idx) {
    if (!data.length) {
      if (progressText) progressText.textContent = '无数据';
      return;
    }
    const d = data[Math.min(idx, data.length - 1)];
    const dt = new Date(d.time * 1000);
    const y = dt.getFullYear();
    const m = String(dt.getMonth() + 1).padStart(2, '0');
    const day = String(dt.getDate()).padStart(2, '0');
    const hh = String(dt.getHours()).padStart(2, '0');
    if (progressText) progressText.textContent = `进度：${idx}/${data.length}  (${y}-${m}-${day} ${hh}:00)`;
  }

  function setPlaying(v) {
    playing = v;
    playBtn.textContent = playing ? '⏸ 暂停' : '▶ 播放';
  }

  function currentIntervalMs() {
    const speed = parseFloat((speedSelect && speedSelect.value) || '1');
    return Math.max(20, baseIntervalMs / speed);
  }

  function clearTimer() {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
  }

  function startTimer() {
    clearTimer();
    timer = setInterval(tick, currentIntervalMs());
  }

  function tick() {
    if (!playing) return;
    if (i >= data.length) {
      clearTimer();
      setPlaying(false);
      updateProgress(i);
      return;
    }
    if (i === 0) {
      candleSeries.setData([data[0]]);
    } else {
      candleSeries.update(data[i]);
    }
    i += 1;
    updateProgress(i);
    // 当接近右边缘时保持滚动
    const ts = chart.timeScale();
    ts.scrollToRealTime();
    redrawOverlay();
  }

  function play() {
    if (!data.length) return;
    setPlaying(true);
    startTimer();
  }

  function pause() {
    setPlaying(false);
    clearTimer();
  }

  function restart() {
    pause();
    i = 0;
    candleSeries.setData([]);
    updateProgress(0);
    play();
  }

  function bindControls() {
    if (playBtn) {
      playBtn.addEventListener('click', () => {
        if (!data.length) return;
        if (playing) pause(); else play();
      });
    }
    if (restartBtn) {
      restartBtn.addEventListener('click', () => restart());
    }
    if (speedSelect) {
      speedSelect.addEventListener('change', () => {
        if (playing) startTimer(); // 动态调整速度
      });
    }
    if (loadBtn) {
      loadBtn.addEventListener('click', () => {
        const startMs = parseDatetimeLocalValueToMs(startTimeInput && startTimeInput.value);
        const endMs = parseDatetimeLocalValueToMs(endTimeInput && endTimeInput.value);
        loadPeriod(startMs, endMs);
      });
    }
    if (drawBtn) drawBtn.addEventListener('click', toggleDrawingMode);
    if (undoBtn) undoBtn.addEventListener('click', () => { drawings.pop(); redrawOverlay(); });
    if (clearBtn) clearBtn.addEventListener('click', () => { drawings = []; draft = null; redrawOverlay(); });
  }

  async function boot() {
    try {
      initChart();
      bindControls();
      // Default: end=now floored to 4h, start=end-365d
      const now = Date.now();
      const defaultEnd = floorTo4h(now);
      const defaultStart = floorTo4h(defaultEnd - 365 * ONE_DAY);
      if (startTimeInput && !startTimeInput.value) {
        startTimeInput.value = formatDatetimeLocalFromMs(defaultStart);
      }
      if (endTimeInput && !endTimeInput.value) {
        endTimeInput.value = formatDatetimeLocalFromMs(defaultEnd);
      }
      await loadPeriod(defaultStart, defaultEnd);
    } catch (err) {
      console.error(err);
      if (progressText) progressText.textContent = '加载失败，打开控制台查看错误详情';
    }
  }

  boot();
})();
