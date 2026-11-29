'use client';
import { useEffect, useState } from 'react';
import { Area, AreaChart, Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { fmtMoney } from '@/lib/format';

/** يقرأ ألوان الرسم من متغيرات CSS ويتبع الوضع الداكن */
function useChartColors() {
  const read = () => {
    if (typeof window === 'undefined') return { c1: '#00809a', c2: '#c2732a', grid: '#e6ebed', muted: '#5a6a6f', surface: '#fff' };
    const s = getComputedStyle(document.documentElement);
    const v = (k: string, d: string) => s.getPropertyValue(k).trim() || d;
    return { c1: v('--chart-1', '#00809a'), c2: v('--chart-2', '#c2732a'), grid: v('--chart-grid', '#e6ebed'), muted: v('--muted', '#5a6a6f'), surface: v('--surface', '#fff') };
  };
  const [c, setC] = useState(read);
  useEffect(() => {
    setC(read());
    const m = window.matchMedia('(prefers-color-scheme: dark)');
    const h = () => setC(read());
    m.addEventListener('change', h);
    return () => m.removeEventListener('change', h);
  }, []);
  return c;
}

const compact = (v: number) => {
  const a = Math.abs(v);
  if (a >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}M`;
  if (a >= 10_000) return `${Math.round(v / 1000)}K`;
  if (a >= 1000) return `${(v / 1000).toFixed(1)}K`;
  return String(Math.round(v));
};

interface Series { key: string; label: string }

function TipBox({ active, payload, label, labelFmt, series }: any) {
  if (!active || !payload?.length) return null;
  return (
    <div dir="rtl" className="rounded-lg border border-line bg-surface px-3 py-2 text-xs shadow-lg">
      <div className="mb-1 font-semibold">{labelFmt ? labelFmt(label) : label}</div>
      {payload.map((p: any) => (
        <div key={p.dataKey} className="flex items-center justify-between gap-4">
          <span className="flex items-center gap-1.5 text-muted">
            <span className="h-2 w-2 rounded-full" style={{ background: p.color }} />
            {series.find((s: Series) => s.key === p.dataKey)?.label ?? p.name}
          </span>
          <span className="num font-medium text-fg">{fmtMoney(p.value)} د.أ</span>
        </div>
      ))}
    </div>
  );
}

function LegendRow({ series, colors }: { series: Series[]; colors: string[] }) {
  return (
    <div dir="rtl" className="flex flex-wrap justify-center gap-4 pt-1 text-xs text-muted">
      {series.map((s, i) => (
        <span key={s.key} className="flex items-center gap-1.5">
          <span className="h-[3px] w-4 rounded" style={{ background: colors[i] }} />{s.label}
        </span>
      ))}
    </div>
  );
}

/** منحنى زمني: محور الزمن معكوس ليقرأ من اليمين إلى اليسار */
export function TrendChart({ data, x, series, xFmt, height = 280 }: { data: any[]; x: string; series: Series[]; xFmt?: (v: string) => string; height?: number }) {
  const c = useChartColors();
  const colors = [c.c1, c.c2];
  const rows = data.map((d) => ({ ...d, ...Object.fromEntries(series.map((s) => [s.key, Number(d[s.key] ?? 0)])) }));
  return (
    <div dir="ltr" style={{ width: '100%', height }} role="img" aria-label={`رسم بياني: ${series.map((s) => s.label).join('، ')}`}>
      <ResponsiveContainer>
        <AreaChart data={rows} margin={{ top: 8, right: 4, left: 4, bottom: 0 }}>
          <defs>
            {series.map((s, i) => (
              <linearGradient key={s.key} id={`g-${s.key}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={colors[i]} stopOpacity={i === 0 ? 0.22 : 0.12} />
                <stop offset="100%" stopColor={colors[i]} stopOpacity={0} />
              </linearGradient>
            ))}
          </defs>
          <CartesianGrid stroke={c.grid} vertical={false} />
          <XAxis dataKey={x} reversed tickFormatter={xFmt} tick={{ fill: c.muted, fontSize: 11 }} axisLine={{ stroke: c.grid }} tickLine={false} minTickGap={18} />
          <YAxis orientation="right" tickFormatter={compact} tick={{ fill: c.muted, fontSize: 11 }} axisLine={false} tickLine={false} width={44} />
          <Tooltip content={<TipBox labelFmt={xFmt} series={series} />} cursor={{ stroke: c.muted, strokeDasharray: '3 3' }} />
          {series.map((s, i) => (
            <Area key={s.key} type="monotone" dataKey={s.key} name={s.label} stroke={colors[i]} strokeWidth={2} fill={`url(#g-${s.key})`}
              dot={false} activeDot={{ r: 4, stroke: c.surface, strokeWidth: 2 }} isAnimationActive={false} />
          ))}
          <Legend content={() => <LegendRow series={series} colors={colors} />} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

/** أعمدة أفقية للفئات (مندوب، منطقة، عميل) — قيمة واحدة لكل عمود ومحور واحد */
export function HBarChart({ data, labelKey, series, height }: { data: any[]; labelKey: string; series: Series[]; height?: number }) {
  const c = useChartColors();
  const colors = [c.c1, c.c2];
  const rows = data.map((d) => ({ ...d, ...Object.fromEntries(series.map((s) => [s.key, Number(d[s.key] ?? 0)])) }));
  const h = height ?? Math.max(160, rows.length * (series.length * 14 + 18) + 40);
  return (
    <div dir="ltr" style={{ width: '100%', height: h }} role="img" aria-label="رسم بياني بالأعمدة">
      <ResponsiveContainer>
        <BarChart data={rows} layout="vertical" margin={{ top: 4, right: 4, left: 4, bottom: 0 }} barGap={2} barCategoryGap={8}>
          <CartesianGrid stroke={c.grid} horizontal={false} />
          <XAxis type="number" reversed tickFormatter={compact} tick={{ fill: c.muted, fontSize: 11 }} axisLine={false} tickLine={false} />
          <YAxis type="category" dataKey={labelKey} orientation="right" width={120} tick={{ fill: c.muted, fontSize: 11 }} axisLine={false} tickLine={false} interval={0} />
          <Tooltip content={<TipBox series={series} />} cursor={{ fill: c.grid, opacity: 0.5 }} />
          {series.map((s, i) => (
            <Bar key={s.key} dataKey={s.key} name={s.label} fill={colors[i]} radius={[4, 0, 0, 4]} maxBarSize={14} isAnimationActive={false} />
          ))}
          {series.length > 1 && <Legend content={() => <LegendRow series={series} colors={colors} />} />}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** أعمدة عمودية لسلسلة زمنية */
export function VBarChart({ data, x, series, xFmt, height = 280 }: { data: any[]; x: string; series: Series[]; xFmt?: (v: string) => string; height?: number }) {
  const c = useChartColors();
  const colors = [c.c1, c.c2];
  const rows = data.map((d) => ({ ...d, ...Object.fromEntries(series.map((s) => [s.key, Number(d[s.key] ?? 0)])) }));
  return (
    <div dir="ltr" style={{ width: '100%', height }} role="img" aria-label="رسم بياني بالأعمدة">
      <ResponsiveContainer>
        <BarChart data={rows} margin={{ top: 8, right: 4, left: 4, bottom: 0 }} barGap={2}>
          <CartesianGrid stroke={c.grid} vertical={false} />
          <XAxis dataKey={x} reversed tickFormatter={xFmt} tick={{ fill: c.muted, fontSize: 11 }} axisLine={{ stroke: c.grid }} tickLine={false} minTickGap={12} />
          <YAxis orientation="right" tickFormatter={compact} tick={{ fill: c.muted, fontSize: 11 }} axisLine={false} tickLine={false} width={44} />
          <Tooltip content={<TipBox labelFmt={xFmt} series={series} />} cursor={{ fill: c.grid, opacity: 0.5 }} />
          {series.map((s, i) => (
            <Bar key={s.key} dataKey={s.key} name={s.label} fill={colors[i]} radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false} />
          ))}
          {series.length > 1 && <Legend content={() => <LegendRow series={series} colors={colors} />} />}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
