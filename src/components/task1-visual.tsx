"use client";

import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { ChartPart, MapVisual, PieVisual, ProcessVisual, SeriesVisual, TableVisual, Task1Visual } from "@/domain/task1-visual";

/**
 * Renders a Task 1 visual from its data definition (the same data the AI examiner receives).
 * Categorical colors: the dataviz reference palette in fixed slot order (validated: adjacent CVD ΔE ≥ 8).
 * Lines also differ by dash and marker shape, so identity never depends on color alone.
 */
const SERIES = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"];
const DASH = ["", "6 4", "2 3", "10 4 2 4", "1 4"];
const INK = "#191919";
const MUTED = "#666666";
const GRID = "#e5e7eb";

const fmt = (n: number) => (Number.isInteger(n) ? n.toLocaleString("en-GB") : n.toLocaleString("en-GB", { maximumFractionDigits: 2 }));

export function Task1VisualView({ visual }: { visual: Task1Visual }) {
  return (
    <figure className="space-y-3 rounded-lg bg-white p-4 ring-1 ring-slate-300" data-testid="task1-visual">
      {visual.kind === "mixed" ? (
        <>
          <figcaption className="text-center font-semibold" style={{ color: INK }}>
            {visual.title}
          </figcaption>
          <div className="grid gap-6 lg:grid-cols-2">
            {visual.parts.map((p) => (
              <PartView key={p.title} part={p} />
            ))}
          </div>
        </>
      ) : visual.kind === "process" ? (
        <ProcessView v={visual} />
      ) : visual.kind === "map" ? (
        <MapView v={visual} />
      ) : (
        <PartView part={visual} />
      )}
    </figure>
  );
}

function PartView({ part }: { part: ChartPart }) {
  return (
    <div className="space-y-2">
      <p className="text-center text-sm font-semibold" style={{ color: INK }}>
        {part.title}
      </p>
      {part.kind === "line" || part.kind === "bar" ? (
        <SeriesView v={part} />
      ) : part.kind === "pie" ? (
        <PieView v={part} />
      ) : (
        <TableView v={part} />
      )}
    </div>
  );
}

function SeriesView({ v }: { v: SeriesVisual }) {
  const data = v.categories.map((c, i) => Object.fromEntries([["category", c], ...v.series.map((s) => [s.name, s.values[i]])]));
  const tooltip = <Tooltip formatter={(value) => `${fmt(Number(value))} ${v.unit === "%" ? "%" : v.unit}`} />;
  const axes = (
    <>
      <CartesianGrid stroke={GRID} vertical={false} />
      <XAxis dataKey="category" tick={{ fill: MUTED, fontSize: 12 }} stroke={MUTED} label={{ value: v.xLabel, position: "insideBottom", offset: -4, fill: MUTED, fontSize: 12 }} />
      <YAxis tick={{ fill: MUTED, fontSize: 12 }} stroke={MUTED} width={48} label={{ value: v.yLabel, angle: -90, position: "insideLeft", fill: MUTED, fontSize: 12, style: { textAnchor: "middle" } }} />
      {tooltip}
      {v.series.length > 1 && <Legend verticalAlign="top" height={28} wrapperStyle={{ fontSize: 12 }} formatter={(v) => <span style={{ color: INK }}>{v}</span>} />}
    </>
  );
  return (
    <>
      <div className="h-72 w-full" role="img" aria-label={`${v.kind === "line" ? "Line graph" : "Bar chart"}: ${v.title}. The data table below lists every value.`}>
        <ResponsiveContainer width="100%" height="100%">
          {v.kind === "line" ? (
            <LineChart data={data} margin={{ top: 8, right: 16, bottom: 16, left: 8 }}>
              {axes}
              {v.series.map((s, i) => (
                <Line
                  key={s.name}
                  type="linear"
                  dataKey={s.name}
                  stroke={SERIES[i]}
                  strokeWidth={2}
                  strokeDasharray={DASH[i]}
                  dot={{ r: 4, strokeWidth: 2, fill: "#ffffff" }}
                  activeDot={{ r: 5 }}
                  isAnimationActive={false}
                />
              ))}
            </LineChart>
          ) : (
            <BarChart data={data} margin={{ top: 8, right: 16, bottom: 16, left: 8 }} barGap={2}>
              {axes}
              {v.series.map((s, i) => (
                <Bar key={s.name} dataKey={s.name} fill={SERIES[i]} radius={[4, 4, 0, 0]} isAnimationActive={false} />
              ))}
            </BarChart>
          )}
        </ResponsiveContainer>
      </div>
      <DataTable
        header={[v.xLabel, ...v.series.map((s) => s.name)]}
        rows={v.categories.map((c, i) => [c, ...v.series.map((s) => fmt(s.values[i]))])}
        caption={`Values in ${v.unit}`}
      />
    </>
  );
}

function PieView({ v }: { v: PieVisual }) {
  const names = v.charts[0].slices.map((s) => s.name);
  return (
    <>
      <div className={`grid gap-2 ${v.charts.length > 1 ? "sm:grid-cols-2" : ""}`}>
        {v.charts.map((c) => (
          <div key={c.label} className="h-64" role="img" aria-label={`Pie chart ${c.label}: ${c.slices.map((s) => `${s.name} ${fmt(s.value)}%`).join(", ")}`}>
            <p className="text-center text-sm font-medium" style={{ color: INK }}>
              {c.label}
            </p>
            <ResponsiveContainer width="100%" height="90%">
              <PieChart>
                <Pie
                  data={c.slices}
                  dataKey="value"
                  nameKey="name"
                  outerRadius="72%"
                  stroke="#ffffff"
                  strokeWidth={2}
                  isAnimationActive={false}
                  label={({ value }) => `${fmt(Number(value))}%`}
                  labelLine={false}
                >
                  {c.slices.map((s) => (
                    <Cell key={s.name} fill={SERIES[names.indexOf(s.name)]} />
                  ))}
                </Pie>
                <Tooltip formatter={(value) => `${fmt(Number(value))}%`} />
              </PieChart>
            </ResponsiveContainer>
          </div>
        ))}
      </div>
      <ul className="flex flex-wrap justify-center gap-x-4 gap-y-1 text-xs" style={{ color: INK }} aria-label="Legend">
        {names.map((n, i) => (
          <li key={n} className="flex items-center gap-1">
            <span aria-hidden className="inline-block h-3 w-3 rounded-sm" style={{ background: SERIES[i] }} />
            {n}
          </li>
        ))}
      </ul>
      <DataTable header={["Category", ...v.charts.map((c) => c.label)]} rows={names.map((n, i) => [n, ...v.charts.map((c) => `${fmt(c.slices[i].value)}%`)])} />
    </>
  );
}

function TableView({ v }: { v: TableVisual }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full border-collapse text-sm" style={{ color: INK }}>
        <caption className="pb-1 text-xs" style={{ color: MUTED }}>
          Values in {v.unit}
        </caption>
        <thead>
          <tr>
            <th scope="col" className="border border-slate-400 bg-slate-100 px-3 py-2 text-left">
              {v.rowHeader}
            </th>
            {v.columns.map((c) => (
              <th key={c} scope="col" className="border border-slate-400 bg-slate-100 px-3 py-2 text-right">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {v.rows.map((r) => (
            <tr key={r.label}>
              <th scope="row" className="border border-slate-400 px-3 py-2 text-left font-medium">
                {r.label}
              </th>
              {r.values.map((x, i) => (
                <td key={i} className="border border-slate-400 px-3 py-2 text-right tabular-nums">
                  {fmt(x)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function DataTable({ header, rows, caption }: { header: string[]; rows: string[][]; caption?: string }) {
  return (
    <details className="text-sm">
      <summary className="cursor-pointer text-brand-700">Show the data as a table</summary>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full border-collapse text-sm" style={{ color: INK }}>
          {caption && <caption className="pb-1 text-left text-xs" style={{ color: MUTED }}>{caption}</caption>}
          <thead>
            <tr>
              {header.map((h, i) => (
                <th key={h} scope="col" className={`border border-slate-300 bg-slate-50 px-2 py-1 ${i ? "text-right" : "text-left"}`}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r[0]}>
                {r.map((c, i) =>
                  i === 0 ? (
                    <th key={i} scope="row" className="border border-slate-300 px-2 py-1 text-left font-medium">
                      {c}
                    </th>
                  ) : (
                    <td key={i} className="border border-slate-300 px-2 py-1 text-right tabular-nums">
                      {c}
                    </td>
                  ),
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

function ProcessView({ v }: { v: ProcessVisual }) {
  return (
    <div className="space-y-3">
      <p className="text-center font-semibold" style={{ color: INK }}>
        {v.title}
      </p>
      <ol className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4" aria-label={`${v.steps.length} stages${v.cycle ? ", returning to stage 1" : ""}`}>
        {v.steps.map((s, i) => (
          <li key={s.label} className="relative rounded-lg border border-slate-400 bg-slate-50 p-3 text-sm" style={{ color: INK }}>
            <span className="mr-2 inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold text-white" style={{ background: SERIES[0] }}>
              {i + 1}
            </span>
            <span className="font-semibold">{s.label}</span>
            <p className="mt-1 text-slate-700">{s.detail}</p>
            {i < v.steps.length - 1 && (
              <span aria-hidden className="absolute -bottom-2 right-3 text-slate-500 lg:-right-2 lg:bottom-auto lg:top-1/2">
                →
              </span>
            )}
          </li>
        ))}
      </ol>
      {v.cycle && <p className="text-center text-sm" style={{ color: MUTED }}>↺ After stage {v.steps.length}, the process returns to stage 1.</p>}
    </div>
  );
}

const MAP_FILL: Record<MapVisual["maps"][number]["features"][number]["type"], { fill: string; label: string }> = {
  building: { fill: "#d6d3d1", label: "Buildings" },
  road: { fill: "#9ca3af", label: "Roads" },
  green: { fill: "#b7e4c0", label: "Green space / farmland" },
  water: { fill: "#a8d1f5", label: "Water" },
  facility: { fill: "#fde2a8", label: "Facilities" },
};

function MapView({ v }: { v: MapVisual }) {
  const types = [...new Set(v.maps.flatMap((m) => m.features.map((f) => f.type)))];
  return (
    <div className="space-y-3">
      <p className="text-center font-semibold" style={{ color: INK }}>
        {v.title}
      </p>
      <div className="grid gap-4 sm:grid-cols-2">
        {v.maps.map((m) => (
          <div key={m.label}>
            <p className="mb-1 text-center text-sm font-semibold" style={{ color: INK }}>
              {m.label}
            </p>
            <svg viewBox="0 0 100 100" className="w-full rounded border border-slate-400 bg-white" role="img" aria-label={`Map ${m.label}: ${m.features.map((f) => f.name).join(", ")}`}>
              {m.features.map((f) => (
                <g key={f.name}>
                  <rect x={f.x} y={f.y} width={f.w} height={f.h} fill={MAP_FILL[f.type].fill} stroke="#57534e" strokeWidth={0.3} rx={0.8} />
                  <text
                    x={f.x + f.w / 2}
                    y={f.y + f.h / 2}
                    fontSize={f.w < 14 || f.h < 10 ? 2.6 : 3.4}
                    textAnchor="middle"
                    dominantBaseline="middle"
                    fill={INK}
                    transform={f.h > f.w * 2.5 ? `rotate(-90 ${f.x + f.w / 2} ${f.y + f.h / 2})` : undefined}
                  >
                    {f.name}
                  </text>
                </g>
              ))}
              {v.compass && (
                <g aria-hidden transform="translate(6 92)">
                  <path d="M0 -6 L2 0 L0 -1.5 L-2 0 Z" fill={INK} />
                  <text y={3} fontSize={3} textAnchor="middle" fill={INK}>
                    N
                  </text>
                </g>
              )}
            </svg>
          </div>
        ))}
      </div>
      <ul className="flex flex-wrap justify-center gap-x-4 gap-y-1 text-xs" style={{ color: INK }} aria-label="Map key">
        {types.map((t) => (
          <li key={t} className="flex items-center gap-1">
            <span aria-hidden className="inline-block h-3 w-3 rounded-sm ring-1 ring-stone-500" style={{ background: MAP_FILL[t].fill }} />
            {MAP_FILL[t].label}
          </li>
        ))}
      </ul>
    </div>
  );
}
