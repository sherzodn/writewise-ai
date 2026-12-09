import { z } from "zod";

/**
 * Task 1 visuals are DEFINED AS DATA first. The chart the student sees and the data the AI
 * examiner receives are both derived from the same object, so the AI never has to read
 * (or invent) values from an image.
 */

const Num = z.number().finite();
const Label = z.string().min(1).max(60);

const SeriesChart = z.object({
  title: z.string().min(5),
  unit: z.string().min(1).max(30), // e.g. "%", "millions", "tonnes"
  xLabel: z.string().min(1),
  yLabel: z.string().min(1),
  categories: z.array(Label).min(2).max(12),
  series: z.array(z.object({ name: Label, values: z.array(Num) })).min(1).max(5),
});

export const LineVisualSchema = SeriesChart.extend({ kind: z.literal("line") });
export const BarVisualSchema = SeriesChart.extend({ kind: z.literal("bar") });

export const PieVisualSchema = z.object({
  kind: z.literal("pie"),
  title: z.string().min(5),
  unit: z.literal("%"),
  charts: z
    .array(z.object({ label: Label, slices: z.array(z.object({ name: Label, value: Num.min(0) })).min(2).max(8) }))
    .min(1)
    .max(3),
});

export const TableVisualSchema = z.object({
  kind: z.literal("table"),
  title: z.string().min(5),
  unit: z.string().min(1).max(30),
  rowHeader: Label,
  columns: z.array(Label).min(2).max(8),
  rows: z.array(z.object({ label: Label, values: z.array(Num) })).min(2).max(10),
});

export const ProcessVisualSchema = z.object({
  kind: z.literal("process"),
  title: z.string().min(5),
  /** Natural cycles (e.g. water cycle) loop back to the first stage. */
  cycle: z.boolean(),
  steps: z.array(z.object({ label: Label, detail: z.string().min(3).max(120) })).min(4).max(12),
});

const MapFeature = z.object({
  name: Label,
  type: z.enum(["building", "road", "green", "water", "facility"]),
  /** Position on a 100 × 100 plan: top-left corner, width, height. */
  x: Num.min(0).max(100),
  y: Num.min(0).max(100),
  w: Num.min(1).max(100),
  h: Num.min(1).max(100),
});

export const MapVisualSchema = z.object({
  kind: z.literal("map"),
  title: z.string().min(5),
  maps: z.array(z.object({ label: Label, features: z.array(MapFeature).min(2).max(14) })).length(2),
  compass: z.boolean().default(true),
});

const Part = z.discriminatedUnion("kind", [LineVisualSchema, BarVisualSchema, PieVisualSchema, TableVisualSchema]);

export const MixedVisualSchema = z.object({
  kind: z.literal("mixed"),
  title: z.string().min(5),
  parts: z.array(Part).length(2),
});

export const Task1VisualSchema = z
  .discriminatedUnion("kind", [
    LineVisualSchema,
    BarVisualSchema,
    PieVisualSchema,
    TableVisualSchema,
    ProcessVisualSchema,
    MapVisualSchema,
    MixedVisualSchema,
  ])
  .superRefine((v, ctx) => {
    for (const issue of visualConsistencyIssues(v)) ctx.addIssue({ code: "custom", message: issue });
  });

export type Task1Visual = z.infer<typeof Task1VisualSchema>;
export type SeriesVisual = z.infer<typeof LineVisualSchema> | z.infer<typeof BarVisualSchema>;
export type PieVisual = z.infer<typeof PieVisualSchema>;
export type TableVisual = z.infer<typeof TableVisualSchema>;
export type ProcessVisual = z.infer<typeof ProcessVisualSchema>;
export type MapVisual = z.infer<typeof MapVisualSchema>;
export type ChartPart = z.infer<typeof Part>;

export const VISUAL_KIND_LABEL: Record<Task1Visual["kind"], string> = {
  line: "Line graph",
  bar: "Bar chart",
  pie: "Pie chart",
  table: "Table",
  process: "Process diagram",
  map: "Maps",
  mixed: "Mixed charts",
};

/** Internal consistency checks: chart data must be complete and believable before it is published. */
export function visualConsistencyIssues(v: Task1Visual | ChartPart): string[] {
  const issues: string[] = [];
  switch (v.kind) {
    case "line":
    case "bar": {
      for (const s of v.series) {
        if (s.values.length !== v.categories.length) issues.push(`series "${s.name}" has ${s.values.length} values for ${v.categories.length} categories`);
      }
      if (new Set(v.series.map((s) => s.name)).size !== v.series.length) issues.push("duplicate series names");
      if (new Set(v.categories).size !== v.categories.length) issues.push("duplicate categories");
      if (v.unit === "%" && v.series.some((s) => s.values.some((x) => x < 0 || x > 100))) issues.push("percentage outside 0–100");
      break;
    }
    case "pie":
      for (const c of v.charts) {
        const total = c.slices.reduce((a, s) => a + s.value, 0);
        if (Math.abs(total - 100) > 0.5) issues.push(`pie "${c.label}" sums to ${total}, not 100`);
      }
      if (v.charts.length > 1) {
        const names = (c: (typeof v.charts)[number]) => c.slices.map((s) => s.name).join("|");
        if (v.charts.some((c) => names(c) !== names(v.charts[0]))) issues.push("pies must share the same slices in the same order");
      }
      break;
    case "table":
      for (const r of v.rows) {
        if (r.values.length !== v.columns.length) issues.push(`row "${r.label}" has ${r.values.length} values for ${v.columns.length} columns`);
      }
      if (new Set(v.rows.map((r) => r.label)).size !== v.rows.length) issues.push("duplicate row labels");
      break;
    case "process":
      if (new Set(v.steps.map((s) => s.label)).size !== v.steps.length) issues.push("duplicate step labels");
      break;
    case "map":
      for (const m of v.maps) {
        for (const f of m.features) {
          if (f.x + f.w > 100.001 || f.y + f.h > 100.001) issues.push(`feature "${f.name}" in "${m.label}" is outside the plan`);
        }
        if (new Set(m.features.map((f) => f.name)).size !== m.features.length) issues.push(`duplicate feature names in "${m.label}"`);
      }
      if (v.maps[0].label === v.maps[1].label) issues.push("the two maps need different labels");
      break;
    case "mixed":
      for (const p of v.parts) issues.push(...visualConsistencyIssues(p).map((i) => `${p.title}: ${i}`));
      break;
  }
  return issues;
}

// ───────────── Deterministic description (for the AI examiner and screen readers) ─────────────

const fmt = (n: number) => (Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100));
const withUnit = (n: number, unit: string) => (unit === "%" ? `${fmt(n)}%` : `${fmt(n)} ${unit}`);

/** Key facts computed from the data, so the examiner can check accuracy without estimating from a picture. */
export function seriesFacts(v: SeriesVisual): string[] {
  return v.series.map((s) => {
    const first = s.values[0];
    const last = s.values[s.values.length - 1];
    let maxI = 0;
    let minI = 0;
    s.values.forEach((x, i) => {
      if (x > s.values[maxI]) maxI = i;
      if (x < s.values[minI]) minI = i;
    });
    const change = last - first;
    const pct = first !== 0 ? ` (${change >= 0 ? "+" : ""}${fmt((change / Math.abs(first)) * 100)}%)` : "";
    return `${s.name}: ${withUnit(first, v.unit)} in ${v.categories[0]} → ${withUnit(last, v.unit)} in ${v.categories[v.categories.length - 1]}${pct}; highest ${withUnit(s.values[maxI], v.unit)} (${v.categories[maxI]}); lowest ${withUnit(s.values[minI], v.unit)} (${v.categories[minI]}).`;
  });
}

function describePart(v: ChartPart | ProcessVisual | MapVisual): string[] {
  switch (v.kind) {
    case "line":
    case "bar": {
      const header = `| ${v.xLabel} | ${v.series.map((s) => s.name).join(" | ")} |`;
      const rows = v.categories.map((c, i) => `| ${c} | ${v.series.map((s) => fmt(s.values[i])).join(" | ")} |`);
      return [
        `${v.kind === "line" ? "Line graph" : "Bar chart"}: ${v.title}`,
        `Values in ${v.unit} (${v.yLabel}).`,
        header,
        ...rows,
        "Computed facts:",
        ...seriesFacts(v).map((f) => `- ${f}`),
      ];
    }
    case "pie":
      return [
        `Pie chart(s): ${v.title}`,
        ...v.charts.map((c) => `${c.label}: ${c.slices.map((s) => `${s.name} ${fmt(s.value)}%`).join(", ")}`),
        ...(v.charts.length > 1
          ? [
              "Computed changes:",
              ...v.charts[0].slices.map((s, i) => {
                const vals = v.charts.map((c) => c.slices[i].value);
                return `- ${s.name}: ${vals.map((x) => `${fmt(x)}%`).join(" → ")}`;
              }),
            ]
          : []),
      ];
    case "table":
      return [
        `Table: ${v.title}`,
        `Values in ${v.unit}.`,
        `| ${v.rowHeader} | ${v.columns.join(" | ")} |`,
        ...v.rows.map((r) => `| ${r.label} | ${r.values.map(fmt).join(" | ")} |`),
      ];
    case "process":
      return [
        `Process diagram: ${v.title} (${v.steps.length} stages${v.cycle ? ", a cycle that returns to stage 1" : ", linear"})`,
        ...v.steps.map((s, i) => `${i + 1}. ${s.label}: ${s.detail}`),
      ];
    case "map": {
      const [a, b] = v.maps;
      const namesA = new Set(a.features.map((f) => f.name));
      const namesB = new Set(b.features.map((f) => f.name));
      const where = (f: z.infer<typeof MapFeature>) => {
        const cx = f.x + f.w / 2;
        const cy = f.y + f.h / 2;
        const ns = cy < 34 ? "north" : cy > 66 ? "south" : "";
        const ew = cx < 34 ? "west" : cx > 66 ? "east" : "";
        return ns || ew ? `${ns}${ns && ew ? "-" : ""}${ew}` : "centre";
      };
      const list = (m: typeof a) =>
        m.features.map((f) => `- ${f.name} (${f.type}, ${where(f)}, about ${Math.round((f.w * f.h) / 100)}% of the area)`);
      return [
        `Two maps: ${v.title}. North is at the top.`,
        `${a.label}:`,
        ...list(a),
        `${b.label}:`,
        ...list(b),
        "Computed changes:",
        `- Removed: ${[...namesA].filter((n) => !namesB.has(n)).join(", ") || "none"}`,
        `- Added: ${[...namesB].filter((n) => !namesA.has(n)).join(", ") || "none"}`,
        `- Kept: ${[...namesA].filter((n) => namesB.has(n)).join(", ") || "none"}`,
      ];
    }
  }
}

/** Plain-text rendering of exactly the data behind the visual. */
export function describeVisual(v: Task1Visual): string {
  if (v.kind === "mixed") return [`Mixed visual: ${v.title}`, ...v.parts.flatMap((p) => ["", ...describePart(p)])].join("\n");
  return describePart(v).join("\n");
}
