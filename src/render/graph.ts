import { formatNumber, formatTime } from "../format";
import { c } from "../ui/styles/classes";
import type { Language } from "../types";

/**
 * Hover readouts for the small charts.
 *
 * Charts carry their plotted series as compact `data-g*` attributes, so the
 * readout always matches what was drawn, survives re-renders, and needs no
 * registry shared between the card, the home view and the sheet layers.
 */
export type GraphMode = "line" | "bars" | "timed";

export interface GraphPoint {
  t: number;
  v: number | null;
}

export interface GraphSeriesInput {
  label?: string;
  color?: string;
  values: Array<number | null>;
  unit?: string;
  decimals?: number;
}

export interface GraphInput {
  mode?: GraphMode;
  /** Plot window for line/bar charts, epoch milliseconds. */
  start?: number;
  end?: number;
  /** Timed points for charts whose x axis is a clock/date axis. */
  points?: GraphPoint[];
  unit?: string;
  decimals?: number;
  series?: GraphSeriesInput[];
}

export interface ParsedSeries {
  label: string;
  color: string;
  values: Array<number | null>;
  unit: string;
  decimals: number;
}

export interface ParsedGraph {
  mode: GraphMode;
  series: ParsedSeries[];
  points: GraphPoint[] | null;
  start: number;
  end: number;
}

const GRAPH_ATTRS = ["graph", "gv", "gs", "gp", "gt0", "gt1", "gu", "gd"];

/** Raw attribute names, in the order used to sign a chart's dataset. */
const RAW_GRAPH_ATTRS = [
  "data-graph",
  "data-gv",
  "data-gs",
  "data-gp",
  "data-gt0",
  "data-gt1",
  "data-gu",
  "data-gd",
] as const;

/**
 * Parsed datasets by owning element. Charts re-apply the same attributes on
 * every commit and the readout re-parses on every pointermove, so keep the
 * result until one of the raw attributes actually changes.
 */
const parsedCache = new WeakMap<
  Element,
  { sig: string; value: ParsedGraph | null }
>();

const escapeAttr = (value: string): string => {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
};

const encodeValue = (value: number | null | undefined): string => {
  if (value === null || value === undefined) return "";
  if (!Number.isFinite(value)) return "";
  return String(Math.round(value * 10000) / 10000);
};

const encodeValues = (values: Array<number | null>): string => {
  return values.map(encodeValue).join(";");
};

const decodeValues = (raw: string | null): Array<number | null> => {
  if (!raw) return [];
  return raw.split(";").map((part) => {
    if (!part) return null;
    const value = Number(part);
    return Number.isFinite(value) ? value : null;
  });
};

const decodePoints = (raw: string | null): GraphPoint[] => {
  if (!raw) return [];
  const points: GraphPoint[] = [];
  for (const part of raw.split(";")) {
    const [time, value] = part.split(":");
    const t = Number(time);
    if (!Number.isFinite(t)) continue;
    const v = value === "" || value === undefined ? null : Number(value);
    points.push({ t, v: v !== null && Number.isFinite(v) ? v : null });
  }
  return points.sort((a, b) => a.t - b.t);
};

/** Attributes for a chart element. */
export const graphAttrs = (input: GraphInput): string => {
  const dataset = graphDataset(input);
  return Object.entries(dataset)
    .map(([key, value]) => `data-${key}="${escapeAttr(value)}"`)
    .join(" ");
};

/** Assign the attributes in place; used when the card redraws a spark. */
export const applyGraph = (
  element: Element,
  input: GraphInput | null,
): void => {
  const dataset = input ? graphDataset(input) : null;
  for (const name of GRAPH_ATTRS) {
    const attr = `data-${name}`;
    const next = dataset?.[name];
    const current = element.getAttribute(attr);
    if (next === undefined) {
      if (current !== null) element.removeAttribute(attr);
      continue;
    }
    if (current !== next) element.setAttribute(attr, next);
  }
};

const graphDataset = (input: GraphInput): Record<string, string> => {
  const mode = input.mode ?? "line";
  const dataset: Record<string, string> = { graph: mode };
  const series = input.series ?? [];

  if (mode === "timed" && input.points?.length) {
    dataset.gp = input.points
      .map((point) => `${Math.round(point.t)}:${encodeValue(point.v)}`)
      .join(";");
    const first = input.points[0]?.t;
    const last = input.points[input.points.length - 1]?.t;
    if (Number.isFinite(input.start) || Number.isFinite(first)) {
      dataset.gt0 = String(Math.round(input.start ?? first ?? 0));
    }
    if (Number.isFinite(input.end) || Number.isFinite(last)) {
      dataset.gt1 = String(Math.round(input.end ?? last ?? 0));
    }
    dataset.gu = input.unit ?? "";
    dataset.gd = String(input.decimals ?? 0);
    return dataset;
  }

  if (series.length > 1) {
    dataset.gs = JSON.stringify(
      series.map((entry) => ({
        l: entry.label ?? "",
        c: entry.color ?? "",
        v: encodeValues(entry.values),
        u: entry.unit ?? input.unit ?? "",
        d: entry.decimals ?? input.decimals ?? 0,
      })),
    );
  } else if (series.length === 1) {
    dataset.gv = encodeValues(series[0].values);
    dataset.gu = series[0].unit ?? input.unit ?? "";
    dataset.gd = String(series[0].decimals ?? input.decimals ?? 0);
  }

  if (Number.isFinite(input.start)) {
    dataset.gt0 = String(Math.round(input.start as number));
  }
  if (Number.isFinite(input.end)) {
    dataset.gt1 = String(Math.round(input.end as number));
  }
  return dataset;
};

const graphSignature = (element: Element): string => {
  let sig = "";
  for (const name of RAW_GRAPH_ATTRS) {
    const raw = element.getAttribute(name);
    // Length-prefixed frames keep null, an empty string, embedded separators
    // and neighbouring values from ever producing the same signature.
    sig += raw === null ? "-" : `${raw.length}:${raw};`;
  }
  return sig;
};

/**
 * Read the attributes back when the pointer enters a chart.
 *
 * The returned object is shared with the cache: treat it as read-only.
 */
export const parseGraph = (element: Element): ParsedGraph | null => {
  const sig = graphSignature(element);
  const cached = parsedCache.get(element);
  if (cached && cached.sig === sig) return cached.value;
  const value = readGraph(element);
  parsedCache.set(element, { sig, value });
  return value;
};

interface GraphMeta {
  unit: string;
  decimals: number;
  start: number;
  end: number;
}

const readGraphMode = (element: Element): GraphMode | null => {
  const mode = element.getAttribute("data-graph");
  return mode === "line" || mode === "bars" || mode === "timed" ? mode : null;
};

const readGraphMeta = (element: Element): GraphMeta => {
  const decimals = Number(element.getAttribute("data-gd") ?? 0);
  const start = Number(element.getAttribute("data-gt0") ?? 0);
  const end = Number(element.getAttribute("data-gt1") ?? 0);
  return {
    unit: element.getAttribute("data-gu") ?? "",
    decimals: Number.isFinite(decimals) ? decimals : 0,
    start: Number.isFinite(start) ? start : 0,
    end: Number.isFinite(end) ? end : 0,
  };
};

const readTimedGraph = (
  element: Element,
  mode: GraphMode,
  meta: GraphMeta,
): ParsedGraph | null => {
  const points = decodePoints(element.getAttribute("data-gp"));
  if (!points.length) return null;
  return {
    mode,
    points,
    series: [
      {
        label: "",
        color: "",
        values: points.map((point) => point.v),
        unit: meta.unit,
        decimals: meta.decimals,
      },
    ],
    start: meta.start,
    end: meta.end,
  };
};

const readMultiSeriesGraph = (
  rawSeries: string,
  mode: GraphMode,
  meta: GraphMeta,
): ParsedGraph | null => {
  try {
    const parsed = JSON.parse(rawSeries) as Array<{
      l?: string;
      c?: string;
      v?: string;
      u?: string;
      d?: number;
    }>;
    const series = parsed
      .map((entry) => ({
        label: String(entry.l ?? ""),
        color: String(entry.c ?? ""),
        values: decodeValues(entry.v ?? ""),
        unit: String(entry.u ?? meta.unit),
        decimals: Number.isFinite(entry.d) ? Number(entry.d) : meta.decimals,
      }))
      .filter((entry) => entry.values.length > 0);
    if (!series.length) return null;
    return { mode, points: null, series, start: meta.start, end: meta.end };
  } catch {
    return null;
  }
};

const readSingleSeriesGraph = (
  element: Element,
  mode: GraphMode,
  meta: GraphMeta,
): ParsedGraph | null => {
  const values = decodeValues(element.getAttribute("data-gv"));
  if (!values.length) return null;
  return {
    mode,
    points: null,
    series: [
      {
        label: "",
        color: "",
        values,
        unit: meta.unit,
        decimals: meta.decimals,
      },
    ],
    start: meta.start,
    end: meta.end,
  };
};

const readGraph = (element: Element): ParsedGraph | null => {
  const mode = readGraphMode(element);
  if (!mode) return null;
  const meta = readGraphMeta(element);
  if (mode === "timed") return readTimedGraph(element, mode, meta);
  const rawSeries = element.getAttribute("data-gs");
  if (rawSeries) return readMultiSeriesGraph(rawSeries, mode, meta);
  return readSingleSeriesGraph(element, mode, meta);
};

const indexAt = (fraction: number, length: number, mode: GraphMode): number => {
  if (length <= 0) return 0;
  if (mode === "bars") {
    return Math.min(length - 1, Math.max(0, Math.floor(fraction * length)));
  }
  return Math.min(length - 1, Math.max(0, Math.round(fraction * (length - 1))));
};

const valueText = (
  value: number | null,
  decimals: number,
  unit: string,
  language: Language | string,
): string => {
  const formatted = formatNumber(value, decimals, language);
  return unit ? `${formatted} ${unit}` : formatted;
};

const graphTime = (
  timestamp: number,
  span: number,
  language: Language | string,
): string => {
  if (!Number.isFinite(timestamp)) return "";
  if (span <= 50 * 60 * 60 * 1000) return formatTime(timestamp, language);
  const locale = String(language ?? "da")
    .toLowerCase()
    .startsWith("da")
    ? "da-DK"
    : "en-GB";
  const date = new Date(timestamp);
  if (span <= 10 * 24 * 60 * 60 * 1000) {
    return new Intl.DateTimeFormat(locale, { weekday: "short" })
      .format(date)
      .replace(/\.$/, "");
  }
  return new Intl.DateTimeFormat(locale, { day: "numeric", month: "short" })
    .format(date)
    .replace(/\.$/, "");
};

interface TipElements {
  tip: HTMLElement;
  cursor: HTMLElement;
}

interface PlotPoint {
  x: number;
  y: number;
}

interface PlotGeometry {
  rect: DOMRect;
  width: number;
  height: number;
}

/** Hover tolerance around a drawn line, in CSS pixels. */
const HOVER_DISTANCE = 16;

/**
 * The rendered plot box and viewBox of a chart's SVG. Charts stretch their
 * SVG (`preserveAspectRatio="none"`), so a viewBox coordinate maps linearly
 * onto the element's client rect.
 */
const plotGeometry = (chart: HTMLElement): PlotGeometry | null => {
  const svg = chart.querySelector("svg");
  if (!svg || svg.getAttribute("preserveAspectRatio") !== "none") return null;
  const box = (svg.getAttribute("viewBox") ?? "").split(/[\s,]+/).map(Number);
  if (box.length !== 4 || !(box[2] > 0) || !(box[3] > 0)) return null;
  const rect = svg.getBoundingClientRect();
  if (!rect.width || !rect.height) return null;
  return { rect, width: box[2], height: box[3] };
};

const pathCache = new WeakMap<
  Element,
  { d: string; lines: Array<Array<PlotPoint>> }
>();

/** Split a path's `d` into polylines, one per `M` subpath. */
const parsePath = (d: string): Array<Array<PlotPoint>> => {
  const lines: Array<Array<PlotPoint>> = [];
  let current: Array<PlotPoint> | null = null;
  for (const match of d.matchAll(
    /([ML])(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/g,
  )) {
    const point = { x: Number(match[2]), y: Number(match[3]) };
    if (match[1] === "M") {
      current = [point];
      lines.push(current);
    } else {
      current?.push(point);
    }
  }
  return lines;
};

const drawnLines = (chart: HTMLElement): Array<Array<PlotPoint>> => {
  const lines: Array<Array<PlotPoint>> = [];
  for (const path of chart.querySelectorAll("path[data-chart-line]")) {
    const d = path.getAttribute("d") ?? "";
    let cached = pathCache.get(path);
    if (!cached || cached.d !== d) {
      cached = { d, lines: parsePath(d) };
      pathCache.set(path, cached);
    }
    lines.push(...cached.lines);
  }
  return lines;
};

const segmentDistance = (
  x: number,
  y: number,
  a: PlotPoint,
  b: PlotPoint,
): number => {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const length = dx * dx + dy * dy;
  const t = length
    ? Math.max(0, Math.min(1, ((x - a.x) * dx + (y - a.y) * dy) / length))
    : 0;
  return Math.hypot(x - (a.x + t * dx), y - (a.y + t * dy));
};

/**
 * Whether the pointer is close to a line that was actually drawn. Returns
 * `null` when the chart exposes no drawable geometry, so callers keep the
 * legacy nearest-point behavior instead of hiding every readout.
 */
const nearDrawnLine = (
  chart: HTMLElement,
  clientX: number,
  clientY: number,
): boolean | null => {
  const geometry = plotGeometry(chart);
  if (!geometry) return null;
  const lines = drawnLines(chart);
  if (!lines.length) return null;

  const toClient = (point: PlotPoint): PlotPoint => ({
    x: geometry.rect.left + (point.x / geometry.width) * geometry.rect.width,
    y: geometry.rect.top + (point.y / geometry.height) * geometry.rect.height,
  });

  for (const line of lines) {
    for (let i = 1; i < line.length; i++) {
      const distance = segmentDistance(
        clientX,
        clientY,
        toClient(line[i - 1]),
        toClient(line[i]),
      );
      if (distance <= HOVER_DISTANCE) return true;
    }
  }
  return false;
};

const tipElements = (root: ShadowRoot): TipElements | null => {
  let tip = root.querySelector<HTMLElement>("[data-graph-tip]");
  let cursor = root.querySelector<HTMLElement>("[data-graph-cursor]");
  if (!tip) {
    tip = document.createElement("div");
    tip.className = c("graph-tip");
    tip.setAttribute("data-graph-tip", "");
    tip.setAttribute("aria-hidden", "true");
    const app = root.querySelector(".app") ?? root;
    app.appendChild(tip);
  }
  if (!cursor) {
    cursor = document.createElement("div");
    cursor.className = c("graph-cursor");
    cursor.setAttribute("data-graph-cursor", "");
    cursor.setAttribute("aria-hidden", "true");
    const app = root.querySelector(".app") ?? root;
    app.appendChild(cursor);
  }
  return { tip, cursor };
};

/** One labelled row in the multi-series tooltip. */
const seriesTipRow = (
  entry: ParsedSeries,
  index: number,
  language: Language | string,
): HTMLElement => {
  const row = document.createElement("span");
  row.className = "gt-row";
  const dot = document.createElement("i");
  dot.className = "gt-dot";
  if (entry.color) dot.style.setProperty("--c", entry.color);
  row.append(dot);
  if (entry.label) {
    const label = document.createElement("span");
    label.className = "gt-l";
    label.textContent = entry.label;
    row.append(label);
  }
  const value = document.createElement("b");
  value.className = "gt-v";
  value.textContent = valueText(
    entry.values[index] ?? null,
    entry.decimals,
    entry.unit,
    language,
  );
  row.append(value);
  return row;
};

const singleTipValue = (
  entry: ParsedSeries | undefined,
  index: number,
  language: Language | string,
): HTMLElement => {
  const value = document.createElement("b");
  value.textContent = valueText(
    entry?.values[index] ?? null,
    entry?.decimals ?? 0,
    entry?.unit ?? "",
    language,
  );
  return value;
};

const fillTip = (
  tip: HTMLElement,
  graph: ParsedGraph,
  index: number,
  fraction: number,
  timestamp: number,
  language: Language | string,
): void => {
  const fragment = document.createDocumentFragment();
  if (graph.series.length > 1) {
    // Bars floor the hovered bucket while lines round to the nearest point.
    // Every row must use the cursor's bucket so values, x and time agree.
    const mode: GraphMode = graph.mode === "bars" ? "bars" : "line";
    for (const entry of graph.series) {
      const rowIndex = indexAt(fraction, entry.values.length, mode);
      fragment.append(seriesTipRow(entry, rowIndex, language));
    }
  } else {
    fragment.append(singleTipValue(graph.series[0], index, language));
  }

  const span = graph.end - graph.start;
  const time =
    span > 0 && Number.isFinite(timestamp)
      ? graphTime(timestamp, span, language)
      : "";
  if (time) {
    const clock = document.createElement("span");
    clock.className = "gt-t";
    clock.textContent = time;
    fragment.append(clock);
  }

  tip.replaceChildren(fragment);
};

export interface TipFrame {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface ChartBoxRect {
  top: number;
  bottom: number;
  height: number;
}

export interface TipPlacement {
  left: number;
  top: number;
  cursorLeft: number;
  cursorTop: number;
  cursorHeight: number;
}

/**
 * Place the floating readout and the cursor line inside the card frame. The
 * card is a size container, so `position: fixed` would resolve against the
 * card instead of the viewport; every coordinate is therefore expressed
 * relative to the frame returned by `frameOf`.
 */
export const placeTip = (
  x: number,
  chart: ChartBoxRect,
  tip: { width: number; height: number },
  frame: TipFrame,
): TipPlacement => {
  const localX = x - frame.left;
  let left = localX + 14;
  if (left + tip.width > frame.width - 8) left = localX - tip.width - 14;
  if (left < 8) left = 8;

  let top = chart.top - frame.top - tip.height - 10;
  if (top < 8) top = chart.bottom - frame.top + 10;
  if (top + tip.height > frame.height - 8) {
    top = frame.height - tip.height - 8;
  }

  return {
    left,
    top,
    cursorLeft: localX,
    cursorTop: chart.top - frame.top,
    cursorHeight: chart.height,
  };
};

const frameOf = (tip: HTMLElement): TipFrame => {
  const parent = tip.offsetParent as HTMLElement | null;
  const rect = parent?.getBoundingClientRect();
  if (!rect) {
    return {
      left: 0,
      top: 0,
      width: window.innerWidth,
      height: window.innerHeight,
    };
  }
  return {
    left: rect.left,
    top: rect.top,
    width: rect.width,
    height: rect.height,
  };
};

/** Bind one hover/touch readout for every chart inside `root`. */
export const mountGraphTips = (
  root: ShadowRoot,
  language: () => Language | string,
): { destroy(): void } => {
  let active = false;
  let touchChart: HTMLElement | null = null;
  let hideTimer: ReturnType<typeof setTimeout> | null = null;
  let suppressClick = false;

  const hideNow = (): void => {
    if (!active) return;
    active = false;
    const tip = root.querySelector<HTMLElement>("[data-graph-tip]");
    const cursor = root.querySelector<HTMLElement>("[data-graph-cursor]");
    tip?.classList.remove("show");
    cursor?.classList.remove("show");
  };

  const clearHide = (): void => {
    if (hideTimer) clearTimeout(hideTimer);
    hideTimer = null;
  };

  const scheduleHide = (): void => {
    clearHide();
    hideTimer = setTimeout(() => {
      hideTimer = null;
      hideNow();
    }, 2500);
  };

  const showAt = (
    chart: HTMLElement,
    clientX: number,
    clientY: number,
  ): boolean => {
    const graph = parseGraph(chart);
    if (!graph) return false;
    const rect = chart.getBoundingClientRect();
    if (rect.width < 4 || rect.height < 2) return false;

    const elements = tipElements(root);
    if (!elements) return false;
    clearHide();

    // The SVG is inset by the chart box padding; measure against it so the
    // hovered index matches the drawn line.
    const svgRect = chart.querySelector("svg")?.getBoundingClientRect();
    const plot = svgRect && svgRect.width > 0 ? svgRect : rect;
    const fraction = Math.min(
      1,
      Math.max(0, (clientX - plot.left) / plot.width),
    );
    const primary = graph.series[0];
    let index: number;
    let x: number;
    let timestamp: number;

    if (graph.mode === "timed" && graph.points) {
      const points = graph.points;
      const span = Math.max(1, graph.end - graph.start);
      const at = graph.start + fraction * span;
      let nearest = 0;
      for (let i = 1; i < points.length; i++) {
        if (Math.abs(points[i].t - at) < Math.abs(points[nearest].t - at)) {
          nearest = i;
        }
      }
      index = nearest;
      timestamp = points[nearest].t;
      x = plot.left + ((points[nearest].t - graph.start) / span) * plot.width;
    } else if (graph.mode === "bars") {
      index = indexAt(fraction, primary.values.length, "bars");
      const span = Math.max(1, graph.end - graph.start);
      timestamp = graph.start + (index / primary.values.length) * span;
      x = plot.left + ((index + 0.5) / primary.values.length) * plot.width;
    } else {
      index = indexAt(fraction, primary.values.length, "line");
      const span = graph.end - graph.start;
      timestamp =
        primary.values.length > 1
          ? graph.start + (index / (primary.values.length - 1)) * span
          : graph.start;
      x =
        plot.left +
        (primary.values.length > 1
          ? (index / (primary.values.length - 1)) * plot.width
          : plot.width / 2);
    }

    // Do not report a point with no value: empty history buckets and
    // isolated samples have no drawn line to point at.
    const mode: GraphMode = graph.mode === "bars" ? "bars" : "line";
    const hasValue = graph.series.some(
      (entry) =>
        entry.values[indexAt(fraction, entry.values.length, mode)] != null,
    );
    if (!hasValue) {
      hideNow();
      return false;
    }

    // And do not report a value when the pointer is nowhere near a segment
    // that was actually drawn (a gap, or far above/below the line).
    if (graph.mode !== "bars") {
      const near = nearDrawnLine(chart, clientX, clientY);
      if (near === false) {
        hideNow();
        return false;
      }
    }

    fillTip(elements.tip, graph, index, fraction, timestamp, language());
    elements.tip.classList.add("show");
    const frame = frameOf(elements.tip);
    const placement = placeTip(
      x,
      rect,
      { width: elements.tip.offsetWidth, height: elements.tip.offsetHeight },
      frame,
    );
    elements.tip.style.left = `${Math.round(placement.left)}px`;
    elements.tip.style.top = `${Math.round(placement.top)}px`;

    elements.cursor.style.left = `${Math.round(placement.cursorLeft)}px`;
    elements.cursor.style.top = `${Math.round(placement.cursorTop)}px`;
    elements.cursor.style.height = `${Math.round(placement.cursorHeight)}px`;
    elements.cursor.classList.add("show");
    active = true;
    return true;
  };

  const onMove = (event: Event): void => {
    const pointer = event as PointerEvent;
    if (pointer.pointerType && pointer.pointerType !== "mouse") {
      if (touchChart) showAt(touchChart, pointer.clientX, pointer.clientY);
      return;
    }
    const target = event.target as Element | null;
    const chart = target?.closest?.("[data-graph]") as HTMLElement | null;
    if (!chart) {
      hideNow();
      return;
    }
    showAt(chart, pointer.clientX, pointer.clientY);
  };

  const onPointerDown = (event: Event): void => {
    const pointer = event as PointerEvent;
    const target = event.target as Element | null;

    if (pointer.pointerType && pointer.pointerType !== "mouse") {
      const chart = target?.closest?.("[data-graph]") as HTMLElement | null;
      if (!chart) {
        touchChart = null;
        suppressClick = false;
        hideNow();
        return;
      }
      touchChart = chart;
      suppressClick = true;
      if (showAt(chart, pointer.clientX, pointer.clientY))
        event.preventDefault();
      return;
    }

    // A mouse click hides the hover readout, as before.
    suppressClick = false;
    hideNow();
  };

  const endTouch = (): void => {
    if (!touchChart) return;
    touchChart = null;
    scheduleHide();
  };

  const cancelTouch = (): void => {
    touchChart = null;
    suppressClick = false;
    scheduleHide();
  };

  const onClickCapture = (event: Event): void => {
    if (!suppressClick) return;
    suppressClick = false;
    // The tap was used to reveal the chart readout; do not also activate the
    // card/button that contains the chart.
    event.preventDefault();
    event.stopPropagation();
  };

  const onHostLeave = (): void => {
    // Touch taps release the finger and then emit pointerleave. Keep the
    // readout visible for the short touch-hide window instead of clearing it
    // the moment the tap lands.
    if (touchChart || hideTimer) return;
    hideNow();
  };

  const onScroll = (): void => {
    touchChart = null;
    suppressClick = false;
    hideNow();
  };

  root.addEventListener("pointermove", onMove, { passive: false });
  root.addEventListener("pointerdown", onPointerDown);
  root.addEventListener("pointerup", endTouch);
  root.addEventListener("pointercancel", cancelTouch);
  window.addEventListener("pointerup", endTouch, true);
  window.addEventListener("pointercancel", cancelTouch, true);
  root.addEventListener("click", onClickCapture, true);
  root.host.addEventListener("pointerleave", onHostLeave);
  window.addEventListener("scroll", onScroll, true);

  return {
    destroy(): void {
      clearHide();
      root.removeEventListener("pointermove", onMove);
      root.removeEventListener("pointerdown", onPointerDown);
      root.removeEventListener("pointerup", endTouch);
      root.removeEventListener("pointercancel", cancelTouch);
      window.removeEventListener("pointerup", endTouch, true);
      window.removeEventListener("pointercancel", cancelTouch, true);
      root.removeEventListener("click", onClickCapture, true);
      root.host.removeEventListener("pointerleave", onHostLeave);
      window.removeEventListener("scroll", onScroll, true);
      hideNow();
    },
  };
};
