import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createChart, ISeriesApi, UTCTimestamp, CrosshairMode } from 'lightweight-charts'

type Candle = { time: number; open: number; high: number; low: number; close: number }

const ONE_DAY = 24 * 60 * 60 * 1000
const FOUR_H = 4 * 60 * 60 * 1000

async function fetchCandlesPage(q: { start?: number; end?: number; limit?: number; sort?: number }) {
  const url = `/api/candles?${new URLSearchParams(
    Object.fromEntries(Object.entries(q).filter(([, v]) => v !== undefined).map(([k, v]) => [k, String(v)])),
  ).toString()}`
  const r = await fetch(url, { cache: 'no-store' })
  if (!r.ok) throw new Error(`fetch ${r.status}`)
  const raw: any[] = await r.json()
  return raw.map((r) => ({ time: Math.floor(r[0] / 1000), open: +r[1], close: +r[2], high: +r[3], low: +r[4] })) as Candle[]
}

async function fetchEarliestMs() {
  const arr = await fetchCandlesPage({ start: 0, limit: 1, sort: 1 })
  return arr.length ? arr[0].time * 1000 : Math.floor(Date.now() - 10 * 365 * ONE_DAY)
}

function floor4h(ms: number) { return Math.floor(ms / FOUR_H) * FOUR_H }

function pad2(n: number) { return String(n).padStart(2, '0') }
function fmtDatetimeLocal(ms: number) {
  const d = new Date(ms)
  return `${d.getFullYear()}-${pad2(d.getMonth()+1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}`
}

function useResizeObserver(target: React.RefObject<HTMLElement>, cb: () => void) {
  useEffect(() => {
    if (!target.current) return
    const ro = new ResizeObserver(() => cb())
    ro.observe(target.current)
    return () => ro.disconnect()
  }, [target, cb])
}

type Trend = { type: 'trend'; p1: { time: number; price: number }; p2: { time: number; price: number } }

export default function App() {
  const wrapRef = useRef<HTMLDivElement>(null)
  const chartRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [progress, setProgress] = useState<string>('未加载...')
  const [progressPct, setProgressPct] = useState(0)
  const [playing, setPlaying] = useState(true)
  const [speed, setSpeed] = useState(1)
  const [startStr, setStartStr] = useState('')
  const [endStr, setEndStr] = useState('')
  const [drawing, setDrawing] = useState(false)

  const chartApi = useRef<ReturnType<typeof createChart> | null>(null)
  const seriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null)
  const dataRef = useRef<Candle[]>([])
  const idxRef = useRef(0)
  const timerRef = useRef<number | null>(null)
  const drawingsRef = useRef<Trend[]>([])
  const draftRef = useRef<null | { p1: { time: number; price: number }; p2: { time: number; price: number } }>(null)
  const dpr = useMemo(() => window.devicePixelRatio || 1, [])

  const setPctLabel = useCallback((loaded: number, total: number, label = '加载中') => {
    const pct = total > 0 ? Math.min(100, Math.floor((loaded / total) * 100)) : 0
    setProgress(`${label}：${loaded}/${total} (${pct}%)`)
    setProgressPct(pct)
  }, [])

  const redrawOverlay = useCallback(() => {
    const canvas = canvasRef.current; const chart = chartApi.current; const series = seriesRef.current
    if (!canvas || !chart || !series) return
    const ctx = canvas.getContext('2d')!
    const w = canvas.width / dpr, h = canvas.height / dpr
    ctx.save(); ctx.setTransform(1,0,0,1,0,0); ctx.clearRect(0,0,canvas.width, canvas.height); ctx.setTransform(dpr,0,0,dpr,0,0)

    const priceToY = (p: number) => series.priceToCoordinate(p)
    const timeToX = (t: number) => chart.timeScale().timeToCoordinate(t as UTCTimestamp)
    const drawLine = (x1: number, y1: number, x2: number, y2: number, color = '#eab308', width = 1.6, dash: number[] = []) => {
      if ([x1,y1,x2,y2].some(v => typeof v !== 'number' || isNaN(v))) return
      ctx.beginPath(); ctx.setLineDash(dash); ctx.lineWidth = width; ctx.strokeStyle = color; ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke()
    }

    for (const d of drawingsRef.current) {
      const x1 = timeToX(d.p1.time), y1 = priceToY(d.p1.price)
      const x2 = timeToX(d.p2.time), y2 = priceToY(d.p2.price)
      if (x1!=null && y1!=null && x2!=null && y2!=null) drawLine(x1, y1, x2, y2)
    }
    const draft = draftRef.current
    if (draft?.p1) {
      const x1 = timeToX(draft.p1.time), y1 = priceToY(draft.p1.price)
      const x2 = draft.p2 ? timeToX(draft.p2.time) : x1
      const y2 = draft.p2 ? priceToY(draft.p2.price) : y1
      if (x1!=null && y1!=null && x2!=null && y2!=null) drawLine(x1,y1,x2,y2,'#60a5fa',1.4,[6,4])
    }
    ctx.restore()
  }, [dpr])

  const resizeCanvas = useCallback(() => {
    const el = chartRef.current; const canvas = canvasRef.current
    if (!el || !canvas) return
    const rect = el.getBoundingClientRect()
    const chart = chartApi.current as any
    const psw = chart && chart.priceScale ? (chart.priceScale('right')?.width?.() ?? 0) : 0
    const tsh = chart && chart.timeScale ? (chart.timeScale()?.height?.() ?? 0) : 0
    const wCss = Math.max(0, rect.width - psw)
    const hCss = Math.max(0, rect.height - tsh)
    canvas.width = Math.max(1, Math.floor(wCss * dpr))
    canvas.height = Math.max(1, Math.floor(hCss * dpr))
    canvas.style.width = wCss + 'px'
    canvas.style.height = hCss + 'px'
    canvas.style.left = '0px'
    canvas.style.top = '0px'
    redrawOverlay()
  }, [dpr, redrawOverlay])

  useResizeObserver(chartRef, resizeCanvas)

  useEffect(() => {
    if (!chartRef.current) return
    const chart = createChart(chartRef.current, {
      autoSize: true,
      layout: { background: { color: '#151a21' } as any, textColor: '#e6edf3' },
      grid: { vertLines: { color: '#1f2630' }, horzLines: { color: '#1f2630' } },
      crosshair: { mode: CrosshairMode.Normal },
      rightPriceScale: { borderColor: '#1f2630', scaleMargins: { top: 0.2, bottom: 0.2 } },
      timeScale: { borderColor: '#1f2630' },
    })
    const series = chart.addCandlestickSeries({
      priceFormat: { type: 'price', precision: 2, minMove: 0.01 },
      upColor: '#16a34a', borderUpColor: '#16a34a', wickUpColor: '#16a34a',
      downColor: '#e11d48', borderDownColor: '#e11d48', wickDownColor: '#e11d48',
    })
    chartApi.current = chart; seriesRef.current = series
    chart.timeScale().subscribeVisibleTimeRangeChange(() => { resizeCanvas(); redrawOverlay() })
    resizeCanvas()
    return () => { chart.remove(); chartApi.current = null; seriesRef.current = null }
  }, [redrawOverlay, resizeCanvas])

  const startTimer = useCallback(() => {
    if (timerRef.current) window.clearInterval(timerRef.current)
    const interval = Math.max(20, 400 / speed)
    timerRef.current = window.setInterval(() => {
      if (!playing) return
      const data = dataRef.current; let i = idxRef.current
      const series = seriesRef.current
      if (!series || !data.length) return
      if (i >= data.length) { setPlaying(false); window.clearInterval(timerRef.current!); return }
      if (i === 0) series.setData([data[0] as any])
      else series.update(data[i] as any)
      i += 1; idxRef.current = i
      const d = data[Math.min(i, data.length-1)]
      const dt = new Date(d.time * 1000)
      setProgress(`进度：${i}/${data.length} (${dt.getFullYear()}-${pad2(dt.getMonth()+1)}-${pad2(dt.getDate())} ${pad2(dt.getHours())}:00)`)      
      chartApi.current?.timeScale().scrollToRealTime()
      redrawOverlay()
    }, interval) as unknown as number
  }, [playing, speed, redrawOverlay])

  useEffect(() => { startTimer(); return () => { if (timerRef.current) window.clearInterval(timerRef.current) } }, [startTimer])

  const chunkRanges = (startMs: number, endMs: number, chunkDays: number) => {
    const chunk = chunkDays * ONE_DAY; const out: { s: number; e: number }[] = []
    for (let s = startMs; s < endMs; s += chunk) { const e = Math.min(s + chunk - 1, endMs); out.push({ s, e }) }
    return out
  }

  const loadPeriod = useCallback(async (startMs: number, endMs: number) => {
    const now = Date.now()
    let end = Math.min(floor4h(endMs || now), now)
    let start = floor4h(startMs || (end - 365 * ONE_DAY))
    if (start > end) { const t = start; start = end; end = t }

    setProgress('准备中...'); setProgressPct(0)
    const earliestMs = await fetchEarliestMs()
    const expectedPre = start > earliestMs ? Math.floor((start - earliestMs) / FOUR_H) : 0
    const expectedWithin = end > start ? Math.floor((end - start) / FOUR_H) + 1 : 0
    const totalExpected = Math.max(1, expectedPre + expectedWithin)
    let loaded = 0; setPctLabel(0, totalExpected)

    const fetchRange = async ({ s, e }: { s: number, e: number }) => {
      const page = await fetchCandlesPage({ start: s, end: e, limit: 5000, sort: 1 })
      loaded += page.length; setPctLabel(loaded, totalExpected)
      return page
    }

    const preRanges = start > earliestMs ? chunkRanges(earliestMs, start, 360) : []
    const withinRanges = end > start ? chunkRanges(start, end + 1, 360) : []

    const [prePages, withinPages] = await Promise.all([
      preRanges.length ? Promise.all(preRanges.map(fetchRange)) : Promise.resolve([]),
      withinRanges.length ? Promise.all(withinRanges.map(fetchRange)) : Promise.resolve([]),
    ])
    const pre = (prePages.flat() as Candle[]).sort((a,b)=>a.time-b.time)
    const within = (withinPages.flat() as Candle[]).sort((a,b)=>a.time-b.time)

    const chart = chartApi.current; const series = seriesRef.current
    if (!chart || !series) return
    setPlaying(false)
    series.setData(pre as any)
    dataRef.current = [...pre, ...within]
    idxRef.current = pre.length
    const d0 = dataRef.current[0]
    if (d0) chart.timeScale().setVisibleLogicalRange({from: -10, to: dataRef.current.length + 10})
    setProgress('加载完成')
    setProgressPct(100)
    setPlaying(true)
  }, [setPctLabel])

  const onLoad = useCallback(() => {
    const s = startStr ? new Date(startStr).getTime() : Date.now() - 365*ONE_DAY
    const e = endStr ? new Date(endStr).getTime() : Date.now()
    loadPeriod(s, e)
  }, [startStr, endStr, loadPeriod])

  useEffect(() => {
    const now = Date.now(); const defaultEnd = floor4h(now); const defaultStart = floor4h(defaultEnd - 365*ONE_DAY)
    setStartStr(fmtDatetimeLocal(defaultStart)); setEndStr(fmtDatetimeLocal(defaultEnd))
  }, [])

  useEffect(() => { // initial load
    if (!startStr || !endStr) return
    onLoad()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startStr, endStr])

  const onDrawToggle = useCallback(() => setDrawing(v => !v), [])
  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    canvas.style.pointerEvents = drawing ? 'auto' : 'none'
    canvas.style.cursor = drawing ? 'crosshair' : 'default'
  }, [drawing])

  const xyToTimePrice = useCallback((clientX: number, clientY: number) => {
    const canvas = canvasRef.current; const series = seriesRef.current; const chart = chartApi.current
    if (!canvas || !series || !chart) return { time: null as number|null, price: null as number|null }
    const rect = canvas.getBoundingClientRect()
    const x = clientX - rect.left; const y = clientY - rect.top
    const time = chart.timeScale().coordinateToTime(x) as number | undefined
    const price = series.coordinateToPrice(y) as number | undefined
    return { time: time ?? null, price: typeof price === 'number' ? price : null }
  }, [])

  const onMouseDown = useCallback((e: React.MouseEvent) => {
    if (!drawing) return
    const { time, price } = xyToTimePrice(e.clientX, e.clientY)
    if (time == null || price == null) return
    if (!draftRef.current) {
      draftRef.current = { p1: { time, price }, p2: { time, price } }
    } else {
      draftRef.current.p2 = { time, price }
      drawingsRef.current.push({ type: 'trend', p1: draftRef.current.p1, p2: draftRef.current.p2 } as Trend)
      draftRef.current = null
      // Auto-stop drawing after one line is completed
      setDrawing(false)
    }
    redrawOverlay()
  }, [drawing, xyToTimePrice, redrawOverlay])

  const onMouseMove = useCallback((e: React.MouseEvent) => {
    if (!draftRef.current) return
    const { time, price } = xyToTimePrice(e.clientX, e.clientY)
    if (time == null || price == null) return
    draftRef.current.p2 = { time, price }
    redrawOverlay()
  }, [xyToTimePrice, redrawOverlay])

  const onUndo = useCallback(() => { drawingsRef.current.pop(); redrawOverlay() }, [redrawOverlay])
  const onClear = useCallback(() => { drawingsRef.current = []; draftRef.current = null; redrawOverlay() }, [redrawOverlay])

  // Zoom utilities (programmatic)
  const zoomAt = useCallback((xCss: number, factor: number) => {
    const chart = chartApi.current
    if (!chart) return
    const ts = chart.timeScale()
    const r = ts.getVisibleLogicalRange()
    if (!r) return
    const canvas = canvasRef.current
    const widthCss = canvas ? canvas.clientWidth : 0
    const w = Math.max(1, r.to - r.from)
    const pivot = r.from + (widthCss > 0 ? (xCss / widthCss) * w : w / 2)
    const newW = Math.min(50000, Math.max(5, w * factor))
    const leftFrac = (pivot - r.from) / w
    const newFrom = pivot - leftFrac * newW
    const newTo = newFrom + newW
    ts.setVisibleLogicalRange({ from: newFrom, to: newTo })
  }, [])

  const zoomIn = useCallback(() => {
    const canvas = canvasRef.current
    const center = canvas ? canvas.clientWidth / 2 : 0
    zoomAt(center, 0.8)
  }, [zoomAt])

  const zoomOut = useCallback(() => {
    const canvas = canvasRef.current
    const center = canvas ? canvas.clientWidth / 2 : 0
    zoomAt(center, 1.25)
  }, [zoomAt])

  const fitContent = useCallback(() => { chartApi.current?.timeScale().fitContent() }, [])

  const onWheel = useCallback((e: React.WheelEvent) => {
    if (!drawing) return
    e.preventDefault(); e.stopPropagation()
    const dir = e.deltaY < 0 ? 'in' : 'out'
    const rect = (e.currentTarget as HTMLCanvasElement).getBoundingClientRect()
    const x = e.clientX - rect.left
    zoomAt(x, dir === 'in' ? 0.8 : 1.25)
  }, [drawing, zoomAt])

  return (
    <>
      <div className="topbar">
        <div className="tb-left">
          <span className="brand">cryptotester</span>
          <span className="progress">{progress}</span>
          <div className="progressbar"><div className="inner" style={{width: `${progressPct}%`}}/></div>
        </div>
        <div className="tb-right">
          <button className="btn" onClick={onDrawToggle}>{drawing ? '🛑 停止画线' : '✏️ 趋势线'}</button>
          <button className="btn" onClick={zoomIn}>＋ 放大</button>
          <button className="btn" onClick={zoomOut}>－ 缩小</button>
          <button className="btn" onClick={fitContent}>⤢ 复位</button>
          <button className="btn" onClick={onUndo}>撤销</button>
          <button className="btn" onClick={onClear}>清空</button>
          <label className="control">开始 <input type="datetime-local" step={3600} value={startStr} onChange={e=>setStartStr(e.target.value)} /></label>
          <label className="control">结束 <input type="datetime-local" step={3600} value={endStr} onChange={e=>setEndStr(e.target.value)} /></label>
          <button className="btn" onClick={onLoad}>加载</button>
          <button className="btn" onClick={()=>setPlaying(p=>!p)}>{playing ? '⏸ 暂停' : '▶ 播放'}</button>
          <button className="btn" onClick={()=>{ setPlaying(false); idxRef.current=0; seriesRef.current?.setData([] as any); setProgress('重开'); setPlaying(true); }}>⟲ 重开</button>
          <label className="control">速度
            <select value={String(speed)} onChange={e=>setSpeed(parseFloat(e.target.value))}>
              <option value="0.5">0.5x</option>
              <option value="1">1x</option>
              <option value="2">2x</option>
              <option value="4">4x</option>
              <option value="8">8x</option>
            </select>
          </label>
        </div>
      </div>
      <div className="wrap" ref={wrapRef}>
        <div className="chart" ref={chartRef} />
        <canvas className="draw" ref={canvasRef} onMouseDown={onMouseDown} onMouseMove={onMouseMove} onWheel={onWheel} />
      </div>
    </>
  )
}
