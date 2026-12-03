import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Activity, Layers, Loader2, RefreshCw } from "lucide-react";
import { useTheme } from "next-themes";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { KEY_LEVEL_META } from "@/lib/indicators";
import { getMarketChartData } from "@/lib/server-fns";
import { INSTRUMENTS } from "@/lib/risk";
import { cn } from "@/lib/utils";

const TIMEFRAMES = [
  { value: "1m", label: "1m" },
  { value: "3m", label: "3m" },
  { value: "5m", label: "5m" },
  { value: "15m", label: "15m" },
  { value: "1h", label: "1h" },
  { value: "4h", label: "4h" },
  { value: "1d", label: "1D" },
];

const LEVEL_GROUPS = [
  { key: "daily", label: "Daily & Prev Day", color: "#38bdf8" },
  { key: "weekly", label: "Prev Week", color: "#fde68a" },
  { key: "4h", label: "4H & Prev 4H", color: "#fb923c" },
  { key: "asia", label: "Asia Session", color: "#3b82f6" },
  { key: "london", label: "London Session", color: "#6366f1" },
  { key: "ny", label: "New York Session", color: "#10b981" },
];

const DEFAULT_INDICATORS = {
  keyLevels: true,
  volume: true,
  ema: true,
  vwap: false,
  bollinger: false,
  signals: true,
  positions: true,
};

const DEFAULT_GROUPS = {
  daily: true,
  weekly: true,
  "4h": true,
  asia: true,
  london: true,
  ny: true,
};

function toChartTime(ms) {
  return Math.floor(ms / 1000);
}

export default function MarketChart({ initialInstrument = "NQ", initialTimeframe = "15m" }) {
  const { resolvedTheme } = useTheme();
  const isLight = resolvedTheme === "light";
  const [instrument, setInstrument] = useState(initialInstrument);
  const [timeframe, setTimeframe] = useState(initialTimeframe);
  const [indicators, setIndicators] = useState(DEFAULT_INDICATORS);
  const [levelGroups, setLevelGroups] = useState(DEFAULT_GROUPS);
  const [chartData, setChartData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  const containerRef = useRef(null);
  const fetchChart = useServerFn(getMarketChartData);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchChart({ data: { instrument, timeframe, fastEma: 9, slowEma: 21 } });
      setChartData(res);
    } catch (err) {
      setError(err?.message ?? "Could not load market chart");
    } finally {
      setLoading(false);
    }
  }, [fetchChart, instrument, timeframe]);

  useEffect(() => {
    load();
  }, [load]);

  const activeLevels = useMemo(() => {
    if (!indicators.keyLevels || !chartData?.keyLevels) return [];
    return KEY_LEVEL_META.filter(
      (meta) => levelGroups[meta.group] && typeof chartData.keyLevels[meta.key] === "number",
    ).map((meta) => ({
      ...meta,
      price: chartData.keyLevels[meta.key],
    }));
  }, [indicators.keyLevels, levelGroups, chartData?.keyLevels]);

  const latestBar = chartData?.bars?.length ? chartData.bars[chartData.bars.length - 1] : null;
  const prevBar = chartData?.bars?.length > 1 ? chartData.bars[chartData.bars.length - 2] : null;
  const priceDelta = latestBar && prevBar ? latestBar.close - prevBar.close : 0;

  useEffect(() => {
    const el = containerRef.current;
    if (!el || !chartData?.bars?.length) return undefined;

    let disposed = false;
    let chart = null;
    let resizeObserver = null;

    import("lightweight-charts").then((lw) => {
      if (disposed || !el) return;
      const { createChart, CandlestickSeries, HistogramSeries, LineSeries, createSeriesMarkers, ColorType, LineStyle } = lw;

      chart = createChart(el, {
        width: el.clientWidth,
        height: 410,
        layout: {
          background: { type: ColorType.Solid, color: "transparent" },
          textColor: isLight ? "#5c574d" : "#9a958b",
          fontFamily: '"JetBrains Mono", ui-monospace, monospace',
          fontSize: 11,
        },
        grid: {
          vertLines: { color: isLight ? "rgba(0, 0, 0, 0.05)" : "rgba(255, 255, 255, 0.04)" },
          horzLines: { color: isLight ? "rgba(0, 0, 0, 0.05)" : "rgba(255, 255, 255, 0.04)" },
        },
        crosshair: {
          vertLine: { color: "rgba(218, 165, 75, 0.4)", width: 1, style: LineStyle.Dashed },
          horzLine: { color: "rgba(218, 165, 75, 0.4)", width: 1, style: LineStyle.Dashed },
        },
        rightPriceScale: {
          borderColor: isLight ? "rgba(0, 0, 0, 0.1)" : "rgba(255, 255, 255, 0.08)",
          scaleMargins: { top: 0.08, bottom: indicators.volume ? 0.24 : 0.08 },
        },
        timeScale: {
          borderColor: isLight ? "rgba(0, 0, 0, 0.1)" : "rgba(255, 255, 255, 0.08)",
          timeVisible: timeframe !== "1d",
          secondsVisible: false,
        },
      });

      // Deduplicate timestamps cleanly (lightweight-charts requires strictly ascending times)
      const uniqueBars = [];
      let lastTime = -1;
      for (const b of chartData.bars) {
        const time = toChartTime(b.t);
        if (time <= lastTime) continue;
        lastTime = time;
        uniqueBars.push({ ...b, time });
      }

      const candleSeries = chart.addSeries(CandlestickSeries, {
        upColor: "#48a870",
        downColor: "#d9534f",
        borderUpColor: "#48a870",
        borderDownColor: "#d9534f",
        wickUpColor: "#48a870",
        wickDownColor: "#d9534f",
      });

      candleSeries.setData(
        uniqueBars.map((b) => ({
          time: b.time,
          open: b.open,
          high: b.high,
          low: b.low,
          close: b.close,
        })),
      );

      // Volume Histogram (bottom pane overlay)
      if (indicators.volume) {
        const volumeSeries = chart.addSeries(HistogramSeries, {
          priceFormat: { type: "volume" },
          priceScaleId: "volume",
        });
        chart.priceScale("volume").applyOptions({
          scaleMargins: { top: 0.8, bottom: 0 },
        });
        volumeSeries.setData(
          uniqueBars.map((b) => ({
            time: b.time,
            value: b.volume || 0,
            color: b.close >= b.open ? "rgba(72, 168, 112, 0.42)" : "rgba(217, 83, 79, 0.42)",
          })),
        );
      }

      // Fast / Slow EMA overlays
      if (indicators.ema) {
        const fastLine = chart.addSeries(LineSeries, {
          color: "#eab308",
          lineWidth: 1.5,
          priceLineVisible: false,
          lastValueVisible: false,
        });
        fastLine.setData(uniqueBars.map((b) => ({ time: b.time, value: b.fastEma })));

        const slowLine = chart.addSeries(LineSeries, {
          color: "#60a5fa",
          lineWidth: 1.5,
          priceLineVisible: false,
          lastValueVisible: false,
        });
        slowLine.setData(uniqueBars.map((b) => ({ time: b.time, value: b.slowEma })));
      }

      // Intraday VWAP overlay
      if (indicators.vwap) {
        const vwapLine = chart.addSeries(LineSeries, {
          color: "#c084fc",
          lineWidth: 1.5,
          lineStyle: LineStyle.Dashed,
          priceLineVisible: false,
          lastValueVisible: false,
        });
        vwapLine.setData(uniqueBars.map((b) => ({ time: b.time, value: b.vwap })));
      }

      // Bollinger Bands overlay
      if (indicators.bollinger) {
        const bbUpper = chart.addSeries(LineSeries, {
          color: "rgba(148, 163, 184, 0.55)",
          lineWidth: 1,
          priceLineVisible: false,
          lastValueVisible: false,
        });
        const bbLower = chart.addSeries(LineSeries, {
          color: "rgba(148, 163, 184, 0.55)",
          lineWidth: 1,
          priceLineVisible: false,
          lastValueVisible: false,
        });
        bbUpper.setData(uniqueBars.map((b) => ({ time: b.time, value: b.bbUpper })));
        bbLower.setData(uniqueBars.map((b) => ({ time: b.time, value: b.bbLower })));
      }

      // SpacemanBTC Key Levels price lines
      const styleMap = {
        solid: LineStyle.Solid,
        dashed: LineStyle.Dashed,
        dotted: LineStyle.Dotted,
      };
      for (const lvl of activeLevels) {
        candleSeries.createPriceLine({
          price: lvl.price,
          color: lvl.color,
          lineWidth: 1,
          lineStyle: styleMap[lvl.style] ?? LineStyle.Solid,
          axisLabelVisible: true,
          title: lvl.label,
        });
      }

      // Open Position Entry / Stop / Target lines
      if (indicators.positions && chartData.openTrades?.length) {
        for (const trade of chartData.openTrades) {
          if (Number.isFinite(Number(trade.entry_price))) {
            candleSeries.createPriceLine({
              price: Number(trade.entry_price),
              color: "#38bdf8",
              lineWidth: 2,
              lineStyle: LineStyle.Solid,
              axisLabelVisible: true,
              title: `${trade.side.toUpperCase()} ${trade.qty} Entry`,
            });
          }
          if (Number.isFinite(Number(trade.stop_price))) {
            candleSeries.createPriceLine({
              price: Number(trade.stop_price),
              color: "#ef4444",
              lineWidth: 1,
              lineStyle: LineStyle.Dashed,
              axisLabelVisible: true,
              title: "Stop",
            });
          }
          if (Number.isFinite(Number(trade.target_price))) {
            candleSeries.createPriceLine({
              price: Number(trade.target_price),
              color: "#22c55e",
              lineWidth: 1,
              lineStyle: LineStyle.Dashed,
              axisLabelVisible: true,
              title: "Target",
            });
          }
        }
      }

      // Signal markers snapped to nearest candle time
      if (indicators.signals && chartData.signals?.length && uniqueBars.length) {
        const minT = uniqueBars[0].time;
        const maxT = uniqueBars[uniqueBars.length - 1].time;
        const markers = [];
        for (const sig of chartData.signals) {
          const ts = sig.created_date ? toChartTime(Date.parse(sig.created_date)) : 0;
          if (!ts || ts < minT || ts > maxT) continue;
          // Find closest candle bar
          let best = uniqueBars[0];
          let bestDiff = Math.abs(best.time - ts);
          for (const b of uniqueBars) {
            const diff = Math.abs(b.time - ts);
            if (diff < bestDiff) {
              best = b;
              bestDiff = diff;
            }
          }
          markers.push({
            time: best.time,
            position: sig.side === "long" ? "belowBar" : "aboveBar",
            color: sig.side === "long" ? "#48a870" : "#d9534f",
            shape: sig.side === "long" ? "arrowUp" : "arrowDown",
            text: `${sig.side === "long" ? "L" : "S"}`,
          });
        }
        markers.sort((a, b) => a.time - b.time);
        if (markers.length) {
          createSeriesMarkers(candleSeries, markers);
        }
      }

      chart.timeScale().fitContent();

      resizeObserver = new ResizeObserver((entries) => {
        const rect = entries[0]?.contentRect;
        if (rect && chart && rect.width > 0) {
          chart.applyOptions({ width: Math.floor(rect.width) });
        }
      });
      resizeObserver.observe(el);
    });

    return () => {
      disposed = true;
      if (resizeObserver) resizeObserver.disconnect();
      if (chart) chart.remove();
    };
  }, [chartData, indicators, activeLevels, isLight, timeframe]);

  const toggleInd = (key) => setIndicators((cur) => ({ ...cur, [key]: !cur[key] }));
  const toggleGroup = (key) => setLevelGroups((cur) => ({ ...cur, [key]: !cur[key] }));

  return (
    <section className="overflow-hidden rounded-xl border border-border bg-card/60">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <Select value={instrument} onValueChange={setInstrument}>
            <SelectTrigger className="h-8 w-[84px] font-mono text-[12px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {INSTRUMENTS.map((sym) => (
                <SelectItem key={sym} value={sym} className="font-mono text-[12px]">
                  {sym}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <div className="flex items-center rounded-md border border-border bg-secondary/40 p-0.5">
            {TIMEFRAMES.map((tf) => (
              <button
                key={tf.value}
                type="button"
                onClick={() => setTimeframe(tf.value)}
                className={cn(
                  "rounded px-2 py-1 font-mono text-[10px] tracking-[0.06em] transition-colors",
                  timeframe === tf.value ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
                )}
              >
                {tf.label}
              </button>
            ))}
          </div>

          {latestBar ? (
            <div className="hidden items-center gap-2 pl-1 font-mono text-[11px] tnum sm:flex">
              <span className="text-foreground">{latestBar.close.toFixed(2)}</span>
              <span className={priceDelta >= 0 ? "text-profit" : "text-loss"}>
                {priceDelta >= 0 ? "+" : ""}
                {priceDelta.toFixed(2)}
              </span>
              <span className="text-[10px] text-muted-foreground">ATR {latestBar.atr.toFixed(2)}</span>
              <span className="text-[10px] text-muted-foreground">RSI {latestBar.rsi.toFixed(0)}</span>
            </div>
          ) : null}
        </div>

        <div className="flex items-center gap-1.5">
          {chartData ? (
            <span
              className={cn(
                "hidden rounded-full border px-2 py-0.5 font-mono text-[9px] uppercase tracking-[0.12em] md:inline-flex",
                chartData.source === "market feed"
                  ? "border-profit/30 text-profit"
                  : "border-amber-500/40 text-amber-400",
              )}
            >
              {chartData.source}
            </span>
          ) : null}

          <Popover>
            <PopoverTrigger asChild>
              <Button size="sm" variant="secondary" className="h-8 gap-1.5 px-2.5 text-[11px]">
                <Layers className="h-3.5 w-3.5" />
                Indicators
              </Button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-72 space-y-3 p-3">
              <div>
                <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">Overlays &amp; Studies</p>
                <div className="mt-2 grid grid-cols-2 gap-1.5">
                  {[
                    { key: "keyLevels", label: "Key Levels" },
                    { key: "volume", label: "Volume" },
                    { key: "ema", label: "EMA 9 / 21" },
                    { key: "vwap", label: "VWAP" },
                    { key: "bollinger", label: "Bollinger" },
                    { key: "signals", label: "Bot Signals" },
                    { key: "positions", label: "Open Trade" },
                  ].map((item) => (
                    <label
                      key={item.key}
                      className="flex cursor-pointer items-center gap-2 rounded border border-border px-2 py-1.5 text-[11px] hover:border-muted-foreground/40"
                    >
                      <input
                        type="checkbox"
                        checked={indicators[item.key]}
                        onChange={() => toggleInd(item.key)}
                        className="h-3 w-3 accent-[hsl(var(--primary))]"
                      />
                      <span>{item.label}</span>
                    </label>
                  ))}
                </div>
              </div>

              {indicators.keyLevels ? (
                <div className="border-t border-border pt-2.5">
                  <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
                    SpacemanBTC Key Levels
                  </p>
                  <div className="mt-2 space-y-1">
                    {LEVEL_GROUPS.map((grp) => (
                      <label
                        key={grp.key}
                        className="flex cursor-pointer items-center justify-between rounded px-1.5 py-1 text-[11px] hover:bg-secondary/50"
                      >
                        <span className="flex items-center gap-2">
                          <span className="h-2 w-2 rounded-full" style={{ backgroundColor: grp.color }} />
                          {grp.label}
                        </span>
                        <input
                          type="checkbox"
                          checked={levelGroups[grp.key]}
                          onChange={() => toggleGroup(grp.key)}
                          className="h-3 w-3 accent-[hsl(var(--primary))]"
                        />
                      </label>
                    ))}
                  </div>
                </div>
              ) : null}
            </PopoverContent>
          </Popover>

          <Button size="sm" variant="ghost" className="h-8 w-8 p-0" onClick={load} disabled={loading} aria-label="Refresh chart">
            {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
          </Button>
        </div>
      </div>

      <div className="relative min-h-[410px] px-1 py-1">
        {loading && !chartData ? (
          <div className="flex h-[410px] items-center justify-center gap-2 text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" />
            <span className="font-mono text-[11px] uppercase tracking-[0.16em]">Loading {instrument} chart</span>
          </div>
        ) : error ? (
          <div className="flex h-[410px] flex-col items-center justify-center gap-2 text-center text-muted-foreground">
            <Activity className="h-5 w-5" />
            <p className="text-[12px]">{error}</p>
            <Button size="sm" variant="secondary" onClick={load}>
              Retry
            </Button>
          </div>
        ) : (
          <div ref={containerRef} className="h-[410px] w-full" />
        )}
      </div>

      {activeLevels.length ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border bg-secondary/20 px-4 py-2 font-mono text-[10px] tnum">
          {activeLevels.slice(0, 10).map((lvl) => (
            <span key={lvl.key} className="flex items-center gap-1.5 text-muted-foreground">
              <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: lvl.color }} />
              <span>{lvl.label}</span>
              <span className="text-foreground">{lvl.price.toFixed(2)}</span>
            </span>
          ))}
        </div>
      ) : null}
    </section>
  );
}
