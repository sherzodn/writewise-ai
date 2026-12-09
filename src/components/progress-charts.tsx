"use client";

import { Bar, BarChart, CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { ProgressSeries } from "@/server/services/reports";

/**
 * Progress charts (Phase 4). Same reference palette and conventions as the Task 1 visuals:
 * fixed slot order, 2px lines with markers and dashes (identity never by color alone), one y-axis
 * per chart, a legend plus end labels for the multi-series chart, and a data table for every chart.
 */
const SERIES = ["#257de0", "#f47230", "#00b894", "#f2a600"];
const DASH = ["", "6 4", "2 3", "10 4 2 4"];
const INK = "#191919";
const MUTED = "#666666";
const GRID = "#e5e7eb";

const CRITERIA = [
  { key: "task", label: "Task Achievement / Response" },
  { key: "coherence", label: "Coherence & Cohesion" },
  { key: "lexical", label: "Lexical Resource" },
  { key: "grammar", label: "Grammar Range & Accuracy" },
] as const;

function ChartFrame({ title, note, children, table }: { title: string; note?: string; children: React.ReactNode; table: React.ReactNode }) {
  return (
    <figure className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-slate-200">
      <figcaption className="mb-2">
        <span className="font-medium">{title}</span>
        {note && <span className="block text-xs text-slate-500">{note}</span>}
      </figcaption>
      {children}
      <details className="mt-2 text-sm">
        <summary className="cursor-pointer text-brand-700">Show the data as a table</summary>
        <div className="mt-2 overflow-x-auto">{table}</div>
      </details>
    </figure>
  );
}

function DataTable({ head, rows }: { head: string[]; rows: (string | number)[][] }) {
  return (
    <table className="w-full text-xs">
      <thead className="text-left text-slate-600">
        <tr>
          {head.map((h) => (
            <th key={h} scope="col" className="px-2 py-1 font-medium">
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={i} className="border-t border-slate-100">
            {r.map((c, j) => (
              <td key={j} className="px-2 py-1 tabular-nums">
                {c}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

const axis = { stroke: MUTED, fontSize: 12, tick: { fill: MUTED } };

export function BandTrendChart({ data }: { data: ProgressSeries["evaluations"] }) {
  const rows = data.map((d) => ({ ...d, label: `#${d.n} ${d.taskType === "TASK1" ? "T1" : "T2"}` }));
  const all = data.flatMap((d) => [d.task, d.coherence, d.lexical, d.grammar]);
  const min = Math.max(0, Math.floor(Math.min(...all)) - 1);
  const last = rows.length - 1;
  // End labels: criteria whose last values are within a quarter band are stacked 12px apart, so labels never overlap.
  const lastRow = data[last];
  const order = CRITERIA.map((c, i) => ({ i, v: lastRow ? lastRow[c.key] : 0 })).sort((a, b) => b.v - a.v || a.i - b.i);
  const offset = new Map<number, number>();
  for (let k = 0; k < order.length; ) {
    let j = k;
    while (j + 1 < order.length && order[k].v - order[j + 1].v <= 0.25) j++;
    const size = j - k + 1;
    for (let m = k; m <= j; m++) offset.set(order[m].i, (m - k - (size - 1) / 2) * 12);
    k = j + 1;
  }
  return (
    <ChartFrame
      title="Estimated criterion bands per evaluated text"
      note="AI estimates from single texts (Task 1 and Task 2 together), not official results. Look at the direction over several texts."
      table={
        <DataTable
          head={["#", "Date", "Task", "Type", ...CRITERIA.map((c) => c.label), "Overall"]}
          rows={data.map((d) => [d.n, d.day, d.taskType === "TASK1" ? "Task 1" : "Task 2", d.context.toLowerCase(), d.task, d.coherence, d.lexical, d.grammar, d.overall])}
        />
      }
    >
      <div className="h-72" data-testid="band-chart">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={rows} margin={{ top: 8, right: 120, bottom: 4, left: 0 }}>
            <CartesianGrid stroke={GRID} vertical={false} />
            <XAxis dataKey="label" {...axis} />
            <YAxis domain={[min, 9]} ticks={Array.from({ length: 9 - min + 1 }, (_, i) => min + i)} {...axis} width={32} />
            <Tooltip />
            <Legend verticalAlign="top" height={28} itemSorter={null} wrapperStyle={{ fontSize: 12 }} formatter={(v) => <span style={{ color: INK }}>{v}</span>} />
            {CRITERIA.map((c, i) => (
              <Line
                key={c.key}
                type="linear"
                dataKey={c.key}
                name={c.label}
                stroke={SERIES[i]}
                strokeWidth={2}
                strokeDasharray={DASH[i]}
                dot={{ r: 4, strokeWidth: 2, fill: "#ffffff" }}
                activeDot={{ r: 5 }}
                isAnimationActive={false}
                label={(p: { index?: number; x?: number | string; y?: number | string }) =>
                  p.index === last ? (
                    <text key={c.key} x={Number(p.x) + 8} y={Number(p.y) + 4 + (offset.get(i) ?? 0)} fontSize={11} fill={INK}>
                      {c.label.split(" ")[0]}
                    </text>
                  ) : (
                    <g key={`${c.key}-${p.index}`} />
                  )
                }
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
    </ChartFrame>
  );
}

export function WeeklyMinutesChart({ data }: { data: ProgressSeries["weeks"] }) {
  return (
    <ChartFrame
      title="Minutes completed per programme week"
      table={<DataTable head={["Week", "Completed (min)", "Planned (min)"]} rows={data.map((w) => [w.label, w.doneMinutes, w.plannedMinutes])} />}
    >
      <div className="h-56">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 8, right: 8, bottom: 4, left: 0 }}>
            <CartesianGrid stroke={GRID} vertical={false} />
            <XAxis dataKey="label" {...axis} />
            <YAxis {...axis} width={40} />
            <Tooltip formatter={(v) => `${v} min`} />
            <Bar dataKey="doneMinutes" name="Completed" fill={SERIES[0]} radius={[4, 4, 0, 0]} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </ChartFrame>
  );
}

export function WeeklyAccuracyChart({ data }: { data: ProgressSeries["weeks"] }) {
  const rows = data.map((w) => ({ ...w, accuracy: w.closedAccuracy === null ? null : Math.round(w.closedAccuracy * 100) }));
  return (
    <ChartFrame
      title="Closed-practice accuracy per week (%)"
      note="Share of grammar, collocation and sentence questions answered correctly. Not an IELTS band."
      table={
        <DataTable head={["Week", "Accuracy", "Questions"]} rows={rows.map((w) => [w.label, w.accuracy === null ? "—" : `${w.accuracy}%`, w.closedAttempts])} />
      }
    >
      <div className="h-56">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={rows} margin={{ top: 8, right: 8, bottom: 4, left: 0 }}>
            <CartesianGrid stroke={GRID} vertical={false} />
            <XAxis dataKey="label" {...axis} />
            <YAxis domain={[0, 100]} {...axis} width={40} />
            <Tooltip formatter={(v) => `${v}%`} />
            <Line type="linear" dataKey="accuracy" name="Accuracy" stroke={SERIES[0]} strokeWidth={2} dot={{ r: 4, strokeWidth: 2, fill: "#ffffff" }} connectNulls isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </ChartFrame>
  );
}

export function WeeklyMistakesChart({ data }: { data: ProgressSeries["weeks"] }) {
  return (
    <ChartFrame
      title="Mistakes recorded per week"
      note="Every wrong answer and every verified error in your writing. Fewer repeats of the same pattern is the goal."
      table={<DataTable head={["Week", "Mistakes"]} rows={data.map((w) => [w.label, w.mistakes])} />}
    >
      <div className="h-56">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 8, right: 8, bottom: 4, left: 0 }}>
            <CartesianGrid stroke={GRID} vertical={false} />
            <XAxis dataKey="label" {...axis} />
            <YAxis allowDecimals={false} {...axis} width={40} />
            <Tooltip />
            <Bar dataKey="mistakes" name="Mistakes" fill={SERIES[0]} radius={[4, 4, 0, 0]} isAnimationActive={false} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </ChartFrame>
  );
}
