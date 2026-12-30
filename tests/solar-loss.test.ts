import { describe, expect, test } from "vitest";
import type { HistoryCache, HistoryRow } from "../src/data/history";
import type { SolarConfig, SolarModel } from "../src/types";
import {
  balanceLoss,
  batteryLossSummary,
  conversionPaths,
  counterDays,
  dailyLossBars,
  liveCounters,
  lossDays,
  lossSummary,
  pathFlowEnergy,
  periodCounters,
  sumCounterDays,
  type ConversionCounters,
} from "../src/ui/organisms/layers/solar/loss";

(globalThis as { process?: { env: Record<string, string> } }).process!.env.TZ =
  "Europe/Copenhagen";

const NOW = new Date("2026-11-13T12:00:00+01:00");

const cache = (rowsById: Record<string, HistoryRow[]>): HistoryCache => {
  return {
    raw: (id: string) => rowsById[id] ?? [],
  } as unknown as HistoryCache;
};

const row = (time: Date, value: number): HistoryRow => {
  return { s: String(value), lu: time.getTime() / 1000 };
};

const solarModel = (overrides: Partial<SolarModel> = {}): SolarModel => {
  return {
    power: 0,
    today: 15.27,
    forecastToday: null,
    forecastTomorrow: null,
    batterySoc: 27,
    load: 0,
    grid: 0,
    batteryPower: 0,
    pv3: null,
    pv4: null,
    totalProduction: null,
    month: null,
    year: null,
    batteryCharge: 4.2,
    batteryDischarge: 3.1,
    gridBuy: 0.3,
    gridSell: 0.3,
    houseLoad: 13.27,
    ...overrides,
  };
};

const fullCounters = (): ConversionCounters => {
  return {
    production: 15.27,
    batteryCharge: 4.2,
    batteryDischarge: 3.1,
    gridBuy: 0.3,
    gridSell: 0.3,
    houseLoad: 13.27,
  };
};

describe("conversion loss summary", () => {
  test("computes battery loss and round-trip efficiency", () => {
    const summary = batteryLossSummary(4.2, 3.1);
    expect(summary.loss).toBeCloseTo(1.1);
    expect(summary.efficiency).toBeCloseTo(73.81, 1);
    expect(batteryLossSummary(null, 3)).toEqual({
      loss: null,
      efficiency: null,
    });
    expect(batteryLossSummary(0, 2)).toEqual({ loss: 0, efficiency: null });
  });

  test("computes the measured energy balance", () => {
    const balance = balanceLoss(fullCounters());
    expect(balance.loss).toBeCloseTo(0.9);
    expect(balance.efficiency).toBeCloseTo(95.18, 1);
    expect(balanceLoss({ ...fullCounters(), gridBuy: null })).toEqual({
      loss: null,
      efficiency: null,
    });
    expect(balanceLoss({ ...fullCounters(), houseLoad: 20 }).loss).toBe(0);
  });

  test("falls back to battery loss when the balance is incomplete", () => {
    const summary = lossSummary({ ...fullCounters(), gridSell: null });
    expect(summary.loss).toBeCloseTo(1.1);
    expect(summary.efficiency).toBeCloseTo(73.81, 1);
    expect(summary.batteryLoss).toBeCloseTo(1.1);
  });

  test("maps live solar fields to counter inputs", () => {
    expect(liveCounters(solarModel())).toEqual(fullCounters());
  });
});

describe("daily counter series", () => {
  const rows = [
    row(new Date("2026-11-11T08:00:00+01:00"), 2),
    row(new Date("2026-11-11T20:00:00+01:00"), 4.2),
    row(new Date("2026-11-12T09:00:00+01:00"), 1.5),
    row(new Date("2026-11-12T18:00:00+01:00"), 3.1),
    row(new Date("2026-11-13T06:00:00+01:00"), 2.5),
  ];

  test("takes each local day's maximum and uses the live value for today", () => {
    const history = cache({ "sensor.charge": rows });
    expect(counterDays(history, "sensor.charge", 3, NOW, 4.2)).toEqual([
      4.2, 3.1, 4.2,
    ]);
    expect(counterDays(history, "sensor.charge", 3, NOW)).toEqual([
      4.2, 3.1, 2.5,
    ]);
    expect(sumCounterDays(history, "sensor.charge", 3, NOW, 4.2)).toBeCloseTo(
      11.5,
    );
  });

  test("returns nulls and a null sum when history is absent", () => {
    const history = cache({});
    expect(counterDays(history, "sensor.charge", 3, NOW)).toEqual([
      null,
      null,
      null,
    ]);
    expect(counterDays(history, undefined, 3, NOW)).toEqual([null, null, null]);
    expect(sumCounterDays(history, "sensor.charge", 3, NOW)).toBeNull();
  });

  test("sums the counters across the selected period", () => {
    const history = cache({
      "sensor.today": [
        row(new Date("2026-11-12T12:00:00+01:00"), 10),
        row(new Date("2026-11-13T06:00:00+01:00"), 2),
      ],
      "sensor.charge": rows,
      "sensor.discharge": [
        row(new Date("2026-11-12T12:00:00+01:00"), 3),
        row(new Date("2026-11-13T06:00:00+01:00"), 1),
      ],
    });
    const config: SolarConfig = {
      today: "sensor.today",
      batteryCharge: "sensor.charge",
      batteryDischarge: "sensor.discharge",
    };
    const counters = periodCounters(history, solarModel(), config, 2, NOW);
    expect(counters.production).toBeCloseTo(25.27);
    expect(counters.batteryCharge).toBeCloseTo(3.1 + 4.2);
    expect(counters.batteryDischarge).toBeCloseTo(3 + 3.1);
    expect(counters.gridBuy).toBeNull();
  });

  test("builds daily loss bars from live values and history", () => {
    const history = cache({
      "sensor.charge": rows,
      "sensor.discharge": [
        row(new Date("2026-11-11T18:00:00+01:00"), 2.5),
        row(new Date("2026-11-12T12:00:00+01:00"), 2.5),
      ],
    });
    const config: SolarConfig = {
      batteryCharge: "sensor.charge",
      batteryDischarge: "sensor.discharge",
    };
    const bars = dailyLossBars(
      history,
      solarModel({
        gridBuy: null,
        gridSell: null,
        houseLoad: null,
      }),
      config,
      3,
      NOW,
      "da",
    );
    expect(bars).toHaveLength(3);
    expect(bars[0].value).toBeCloseTo(1.7);
    expect(bars[1].value).toBeCloseTo(0.6);
    expect(bars[2].value).toBeCloseTo(1.1);
    expect(bars[2].today).toBe(true);
  });

  test("daily loss days fall back to battery loss per day", () => {
    const history = cache({
      "sensor.charge": rows,
    });
    const config: SolarConfig = {
      batteryCharge: "sensor.charge",
      batteryDischarge: "sensor.missing",
    };
    const days = lossDays(history, solarModel(), config, 3, NOW);
    expect(days).toHaveLength(3);
    expect(days[0].value).toBeNull();
  });
});

describe("conversion path flows", () => {
  const start = new Date("2026-11-13T10:00:00+01:00").getTime();
  const end = start + 3_600_000;
  const config: SolarConfig = {
    power: "sensor.power",
    load: "sensor.load",
    grid: "sensor.grid",
    batteryPower: "sensor.battery",
  };

  const flowsFor = (
    power: number,
    load: number,
    grid: number,
    battery: number,
  ) => {
    const history = cache({
      "sensor.power": [row(new Date(start), power)],
      "sensor.load": [row(new Date(start), load)],
      "sensor.grid": [row(new Date(start), grid)],
      "sensor.battery": [row(new Date(start), battery)],
    });
    return pathFlowEnergy(history, config, start, end);
  };

  test("attributes solar direct use, battery charging, and export", () => {
    const flows = flowsFor(4000, 1000, 2000, -1000);
    expect(flows?.solarHouse).toBeCloseTo(1);
    expect(flows?.solarBattery).toBeCloseTo(1);
    expect(flows?.gridBattery).toBeCloseTo(0);
    expect(flows?.batteryHouse).toBeCloseTo(0);
    expect(flows?.batteryGrid).toBeCloseTo(0);
  });

  test("attributes battery discharge to the home and the grid", () => {
    const flows = flowsFor(0, 500, 500, 1000);
    expect(flows?.batteryHouse).toBeCloseTo(0.5);
    expect(flows?.batteryGrid).toBeCloseTo(0.5);
  });

  test("attributes grid charging to the grid-to-battery path", () => {
    const flows = flowsFor(0, 0, -1000, -1000);
    expect(flows?.gridBattery).toBeCloseTo(1);
  });

  test("returns null when the power sensors or history are missing", () => {
    expect(
      pathFlowEnergy(
        cache({}),
        { ...config, batteryPower: undefined },
        start,
        end,
      ),
    ).toBeNull();
    expect(pathFlowEnergy(cache({}), config, start, end)).toBeNull();
    expect(pathFlowEnergy(cache({}), config, end, start)).toBeNull();
  });

  test("allocates measured loss across the five paths", () => {
    const paths = conversionPaths(2, {
      solarHouse: 5,
      solarBattery: 2,
      gridBattery: 1,
      batteryHouse: 1,
      batteryGrid: 1,
    });
    expect(paths.map((path) => path.key)).toEqual([
      "solarHouse",
      "solarBattery",
      "gridBattery",
      "batteryHouse",
      "batteryGrid",
    ]);
    expect(paths.map((path) => path.loss)).toEqual([1, 0.4, 0.2, 0.2, 0.2]);
    expect(paths.map((path) => path.share)).toEqual([50, 20, 10, 10, 10]);
  });

  test("returns empty paths without flow history", () => {
    const paths = conversionPaths(1, null);
    expect(paths.every((path) => path.loss === null)).toBe(true);
    const zero = conversionPaths(0, {
      solarHouse: 0,
      solarBattery: 0,
      gridBattery: 0,
      batteryHouse: 0,
      batteryGrid: 0,
    });
    expect(zero.every((path) => path.loss === 0 && path.share === null)).toBe(
      true,
    );
  });
});
