import { rowValue, type HistoryCache } from "../../../../data/history";
import { addDays, startOfDay } from "../../../../range";
import type { Language, SolarConfig, SolarModel } from "../../../../types";
import {
  isFiniteNumber,
  localDayKey,
  localeFor,
  rowTime,
  safeRaw,
  type DayBarDatum,
} from "./helpers";

export interface ConversionCounters {
  production: number | null;
  batteryCharge: number | null;
  batteryDischarge: number | null;
  gridBuy: number | null;
  gridSell: number | null;
  houseLoad: number | null;
}

export type LossPathKey =
  | "solarHouse"
  | "solarBattery"
  | "gridBattery"
  | "batteryHouse"
  | "batteryGrid";

const LOSS_PATHS: readonly LossPathKey[] = [
  "solarHouse",
  "solarBattery",
  "gridBattery",
  "batteryHouse",
  "batteryGrid",
];

export interface PathFlows {
  solarHouse: number;
  solarBattery: number;
  gridBattery: number;
  batteryHouse: number;
  batteryGrid: number;
}

export interface ConversionPath {
  key: LossPathKey;
  flow: number | null;
  loss: number | null;
  share: number | null;
}

export interface LossSummary {
  loss: number | null;
  efficiency: number | null;
  batteryLoss: number | null;
  batteryEfficiency: number | null;
}

export interface LossDay {
  key: string;
  date: Date;
  value: number | null;
}

const clampPercent = (value: number): number => {
  return Math.min(100, Math.max(0, value));
};

export const batteryLossSummary = (
  charge: number | null | undefined,
  discharge: number | null | undefined,
): { loss: number | null; efficiency: number | null } => {
  if (!isFiniteNumber(charge) || !isFiniteNumber(discharge)) {
    return { loss: null, efficiency: null };
  }
  const loss = Math.max(0, charge - discharge);
  const efficiency =
    charge > 0 ? clampPercent((discharge / charge) * 100) : null;
  return { loss, efficiency };
};

export const balanceLoss = (
  counters: ConversionCounters,
): { loss: number | null; efficiency: number | null } => {
  const {
    production,
    batteryCharge,
    batteryDischarge,
    gridBuy,
    gridSell,
    houseLoad,
  } = counters;
  if (
    !isFiniteNumber(production) ||
    !isFiniteNumber(batteryCharge) ||
    !isFiniteNumber(batteryDischarge) ||
    !isFiniteNumber(gridBuy) ||
    !isFiniteNumber(gridSell) ||
    !isFiniteNumber(houseLoad)
  ) {
    return { loss: null, efficiency: null };
  }
  const input = production + batteryDischarge + gridBuy;
  const output = houseLoad + batteryCharge + gridSell;
  const loss = Math.max(0, input - output);
  const efficiency = input > 0 ? clampPercent((output / input) * 100) : null;
  return { loss, efficiency };
};

export const lossSummary = (counters: ConversionCounters): LossSummary => {
  const battery = batteryLossSummary(
    counters.batteryCharge,
    counters.batteryDischarge,
  );
  const balance = balanceLoss(counters);
  return {
    loss: balance.loss ?? battery.loss,
    efficiency: balance.efficiency ?? battery.efficiency,
    batteryLoss: battery.loss,
    batteryEfficiency: battery.efficiency,
  };
};

export const liveCounters = (solar: SolarModel): ConversionCounters => {
  return {
    production: solar.today,
    batteryCharge: solar.batteryCharge ?? null,
    batteryDischarge: solar.batteryDischarge ?? null,
    gridBuy: solar.gridBuy ?? null,
    gridSell: solar.gridSell ?? null,
    houseLoad: solar.houseLoad ?? null,
  };
};

const emptyDays = (days: number): Array<number | null> => {
  return Array.from({ length: Math.max(0, days) }, () => null);
};

export const counterDays = (
  history: HistoryCache,
  id: string | undefined,
  days: number,
  now: Date,
  liveValue?: number | null,
): Array<number | null> => {
  if (!id || days <= 0) return emptyDays(days);
  const start = startOfDay(addDays(now, -(days - 1)));
  const end = startOfDay(addDays(now, 1));
  const byDay = new Map<string, number>();
  for (const row of safeRaw(history, id)) {
    const time = rowTime(row);
    const value = rowValue(row);
    if (!time || !isFiniteNumber(value) || time < start || time >= end) {
      continue;
    }
    const key = localDayKey(new Date(time));
    const previous = byDay.get(key);
    byDay.set(key, previous === undefined ? value : Math.max(previous, value));
  }
  const todayKey = localDayKey(now);
  return Array.from({ length: days }, (_, index) => {
    const date = addDays(now, -(days - 1 - index));
    const key = localDayKey(date);
    if (key === todayKey && isFiniteNumber(liveValue)) return liveValue;
    return byDay.get(key) ?? null;
  });
};

export const sumCounterDays = (
  history: HistoryCache,
  id: string | undefined,
  days: number,
  now: Date,
  liveValue?: number | null,
): number | null => {
  const values = counterDays(history, id, days, now, liveValue).filter(
    isFiniteNumber,
  );
  if (!values.length) return null;
  return values.reduce((sum, value) => sum + value, 0);
};

export const periodCounters = (
  history: HistoryCache,
  solar: SolarModel,
  config: SolarConfig | undefined,
  days: number,
  now: Date,
): ConversionCounters => {
  const live = liveCounters(solar);
  if (days <= 1) return live;
  const total = (
    key: keyof ConversionCounters,
    id: string | undefined,
  ): number | null => {
    return sumCounterDays(history, id, days, now, live[key]);
  };
  return {
    production: total("production", config?.today),
    batteryCharge: total("batteryCharge", config?.batteryCharge),
    batteryDischarge: total("batteryDischarge", config?.batteryDischarge),
    gridBuy: total("gridBuy", config?.gridBuy),
    gridSell: total("gridSell", config?.gridSell),
    houseLoad: total("houseLoad", config?.houseLoad),
  };
};

export const lossDays = (
  history: HistoryCache,
  solar: SolarModel,
  config: SolarConfig | undefined,
  days: number,
  now: Date,
): LossDay[] => {
  const live = liveCounters(solar);
  const production = counterDays(
    history,
    config?.today,
    days,
    now,
    live.production,
  );
  const batteryCharge = counterDays(
    history,
    config?.batteryCharge,
    days,
    now,
    live.batteryCharge,
  );
  const batteryDischarge = counterDays(
    history,
    config?.batteryDischarge,
    days,
    now,
    live.batteryDischarge,
  );
  const gridBuy = counterDays(
    history,
    config?.gridBuy,
    days,
    now,
    live.gridBuy,
  );
  const gridSell = counterDays(
    history,
    config?.gridSell,
    days,
    now,
    live.gridSell,
  );
  const houseLoad = counterDays(
    history,
    config?.houseLoad,
    days,
    now,
    live.houseLoad,
  );
  return Array.from({ length: Math.max(0, days) }, (_, index) => {
    const date = addDays(now, -(days - 1 - index));
    const counters: ConversionCounters = {
      production: production[index] ?? null,
      batteryCharge: batteryCharge[index] ?? null,
      batteryDischarge: batteryDischarge[index] ?? null,
      gridBuy: gridBuy[index] ?? null,
      gridSell: gridSell[index] ?? null,
      houseLoad: houseLoad[index] ?? null,
    };
    return {
      key: localDayKey(date),
      date,
      value: lossSummary(counters).loss,
    };
  });
};

export const dailyLossBars = (
  history: HistoryCache,
  solar: SolarModel,
  config: SolarConfig | undefined,
  days: number,
  now: Date,
  language: Language,
): DayBarDatum[] => {
  const weekday = new Intl.DateTimeFormat(localeFor(language), {
    weekday: "short",
  });
  const todayKey = localDayKey(now);
  const bars: DayBarDatum[] = [];
  for (const day of lossDays(history, solar, config, days, now)) {
    if (!isFiniteNumber(day.value)) continue;
    bars.push({
      key: day.key,
      label: weekday.format(day.date).replace(/\.$/, ""),
      value: day.value,
      today: day.key === todayKey,
    });
  }
  return bars;
};

export const lossWindow = (
  now: Date,
  days: number,
): { start: number; end: number } => {
  return {
    start: startOfDay(addDays(now, -(days - 1))),
    end: startOfDay(addDays(now, 1)),
  };
};

const instantFlows = (
  power: number,
  load: number,
  grid: number,
  battery: number,
): PathFlows => {
  const pv = Math.max(0, power);
  const loadW = Math.max(0, load);
  const gridImport = Math.max(0, -grid);
  const gridExport = Math.max(0, grid);
  const charge = Math.max(0, -battery);
  const discharge = Math.max(0, battery);
  const solarHouse = Math.min(pv, loadW);
  const surplus = pv - solarHouse;
  const solarBattery = Math.min(surplus, charge);
  const gridBattery = Math.min(Math.max(0, charge - solarBattery), gridImport);
  const remainingLoad = Math.max(0, loadW - solarHouse);
  const batteryHouse = Math.min(discharge, remainingLoad);
  const batteryGrid = Math.min(
    Math.max(0, discharge - batteryHouse),
    gridExport,
  );
  return { solarHouse, solarBattery, gridBattery, batteryHouse, batteryGrid };
};

export const pathFlowEnergy = (
  history: HistoryCache,
  config: SolarConfig | undefined,
  start: number,
  end: number,
): PathFlows | null => {
  const ids = [config?.power, config?.load, config?.grid, config?.batteryPower];
  if (ids.some((id) => !id) || end <= start) return null;
  const events: Array<{ time: number; index: number; value: number }> = [];
  ids.forEach((id, index) => {
    for (const row of safeRaw(history, id)) {
      const time = rowTime(row);
      const value = rowValue(row);
      if (!time || !isFiniteNumber(value) || time > end) continue;
      events.push({ time, index, value });
    }
  });
  events.sort((a, b) => a.time - b.time || a.index - b.index);
  const flows: PathFlows = {
    solarHouse: 0,
    solarBattery: 0,
    gridBattery: 0,
    batteryHouse: 0,
    batteryGrid: 0,
  };
  const current: Array<number | null> = [null, null, null, null];
  let cursor = start;
  let covered = 0;
  const addInterval = (from: number, to: number): void => {
    if (to <= from) return;
    const [power, load, grid, battery] = current;
    if (
      !isFiniteNumber(power) ||
      !isFiniteNumber(load) ||
      !isFiniteNumber(grid) ||
      !isFiniteNumber(battery)
    ) {
      return;
    }
    const watts = instantFlows(power, load, grid, battery);
    const factor = (to - from) / 3_600_000_000;
    flows.solarHouse += watts.solarHouse * factor;
    flows.solarBattery += watts.solarBattery * factor;
    flows.gridBattery += watts.gridBattery * factor;
    flows.batteryHouse += watts.batteryHouse * factor;
    flows.batteryGrid += watts.batteryGrid * factor;
    covered += to - from;
  };
  let index = 0;
  while (index < events.length) {
    const time = events[index].time;
    if (time > end) break;
    if (time > start) {
      addInterval(cursor, time);
      cursor = time;
    }
    while (index < events.length && events[index].time === time) {
      current[events[index].index] = events[index].value;
      index++;
    }
  }
  addInterval(cursor, end);
  return covered > 0 ? flows : null;
};

export const conversionPaths = (
  totalLoss: number | null,
  flows: PathFlows | null,
): ConversionPath[] => {
  if (!flows) {
    return LOSS_PATHS.map((key) => ({
      key,
      flow: null,
      loss: null,
      share: null,
    }));
  }
  const totalFlow = LOSS_PATHS.reduce((sum, key) => sum + flows[key], 0);
  return LOSS_PATHS.map((key) => {
    const flow = flows[key];
    if (!(totalFlow > 0)) {
      return {
        key,
        flow,
        loss: isFiniteNumber(totalLoss) ? 0 : null,
        share: null,
      };
    }
    const fraction = flow / totalFlow;
    return {
      key,
      flow,
      loss: isFiniteNumber(totalLoss) ? fraction * totalLoss : null,
      share: fraction * 100,
    };
  });
};
