import { useEffect, useMemo, type CSSProperties, type ReactNode } from "react";
import type { HistoryCache } from "../../../data/history";
import { resolveCurrency, resolveTempUnit } from "../../../format";
import { rangePeriodLabel, type ResolvedHistoryRange } from "../../../range";
import type {
  ArcusConfig,
  ArcusHass,
  Language,
  SolarModel,
  Translator,
} from "../../../types";
import type { ArcusActions } from "../../types";
import type { LayerBodyProps } from "../../pages/layerRegistry";
import { useHistoryFrame } from "../../hooks/useLayerFrame";
import { useRangeEnsure } from "../../hooks/useHistoryRange";
import { EmptyState } from "../../atoms/EmptyState";
import { Readout } from "../../molecules/Readout";
import { SegmentedTabs } from "../../molecules/SegmentedTabs";
import { SheetHeader } from "../../molecules/SheetHeader";
import { Stepper } from "../../molecules/Stepper";
import { BatteryRing } from "./solar/BatteryRing";
import { ConversionTab } from "./solar/ConversionTab";
import { DayBars } from "./solar/DayBars";
import { EnergyFlow } from "./solar/EnergyFlow";
import { SolarArc } from "./solar/SolarArc";
import { SolarChart, type SolarSeries } from "./solar/SolarChart";
import {
  DAY_MS,
  dailyProductionDays,
  dayWindow,
  endWindow,
  ensureHistory,
  entityKey,
  forecast48Values,
  fmt,
  historyDaySeries,
  historyIdsFor,
  historySeries,
  installedAtValue,
  isFiniteNumber,
  normalizeSub,
  pointsOnDate,
  productionWindow,
  solarHasData,
  solarNumber,
  sumDelta,
  todayForecastValues,
  windowKey,
} from "./solar/helpers";
import { c } from "../../styles/classes";

interface SolarContext {
  solar: SolarModel;
  config: ArcusConfig;
  hass: ArcusHass;
  history: HistoryCache;
  t: Translator;
  language: Language;
  now: Date;
  range: ResolvedHistoryRange;
  actions: ArcusActions;
  pv: SolarPvActive;
}

interface SolarPvActive {
  pv1: boolean;
  pv2: boolean;
  pv3: boolean;
  pv4: boolean;
}

/** A string is live when it is wired in config or the model reports a value. */
const isPvActive = (
  configured: string | undefined,
  value: number | null | undefined,
): boolean => {
  return Boolean(configured) || isFiniteNumber(value);
};

const MiniStat = ({
  label,
  value,
  unit,
  sub,
}: {
  label: string;
  value: string;
  unit: string;
  sub: string;
}) => {
  return (
    <div className={c("mini-stat")}>
      <div className={c("k")}>{label}</div>
      <div className={c("v")}>
        {value}
        {unit ? <small>{unit}</small> : null}
      </div>
      {sub ? <div className={c("row-sub")}>{sub}</div> : null}
    </div>
  );
};

const Legend = ({
  items,
}: {
  items: Array<{ color: string; label: string }>;
}) => {
  return (
    <div className={c("legend")}>
      {items.map((item) => (
        <span key={`${item.color}:${item.label}`}>
          <i style={{ "--c": item.color } as CSSProperties} />
          {item.label}
        </span>
      ))}
    </div>
  );
};

interface SolarReading {
  label: string;
  value: ReactNode;
  unit: string;
}

/** Build a readings grid from `[label, value, unit, digits]` rows. */
const solarReadings = (
  language: Language,
  rows: Array<[string, number | null, string, number]>,
): SolarReading[] => {
  return rows.map(([label, value, unit, digits]) => ({
    label,
    value: fmt(value, digits, language),
    unit,
  }));
};

/** A four-cell `.readings` grid for the production totals. */
const SolarTotals = ({ readings }: { readings: SolarReading[] }) => {
  return (
    <div className={c("readings")}>
      {readings.map((reading) => (
        <Readout
          key={reading.label}
          label={reading.label}
          value={reading.value}
          unit={reading.unit}
        />
      ))}
    </div>
  );
};

/** MPPT power and voltage readings for every connected string. */
const MpptReadings = ({
  solar,
  t,
  language,
  pv,
}: {
  solar: SolarModel;
  t: Translator;
  language: Language;
  pv: SolarPvActive;
}) => {
  const show12 = pv.pv1 || pv.pv2;
  const show34 = !show12 || pv.pv3 || pv.pv4;

  return (
    <>
      {show12 ? (
        <div className={c("readings")}>
          <Readout
            label={t("solar.mppt1")}
            value={fmt(solar.pv1, 0, language)}
            unit={t("energy.w")}
          />
          <Readout
            label={t("solar.mppt2")}
            value={fmt(solar.pv2, 0, language)}
            unit={t("energy.w")}
          />
          <Readout
            label={t("solar.voltage1")}
            value={fmt(solar.pv1Voltage, 1, language)}
            unit="V"
          />
          <Readout
            label={t("solar.voltage2")}
            value={fmt(solar.pv2Voltage, 1, language)}
            unit="V"
          />
        </div>
      ) : null}
      {show34 ? (
        <div
          className={c("readings")}
          style={show12 ? { marginTop: 10 } : undefined}
        >
          <Readout
            label={t("solar.mppt3")}
            value={fmt(solar.pv3, 0, language)}
            unit={t("energy.w")}
          />
          <Readout
            label={t("solar.mppt4")}
            value={fmt(solar.pv4, 0, language)}
            unit={t("energy.w")}
          />
          <Readout
            label={t("solar.voltage3")}
            value={fmt(solar.pv3Voltage, 1, language)}
            unit="V"
          />
          <Readout
            label={t("solar.voltage4")}
            value={fmt(solar.pv4Voltage, 1, language)}
            unit="V"
          />
        </div>
      ) : null}
      {show12 ? null : (
        <div className={c("block-note")}>
          {t("solar.mpptNote", {
            i3: fmt(solar.pv3Current, 1, language),
            i4: fmt(solar.pv4Current, 1, language),
          })}
        </div>
      )}
    </>
  );
};

/** The active string series for a chart, oldest MPPT pair first. */
const stringChartSeries = (
  config: ArcusConfig,
  pv: SolarPvActive,
  t: Translator,
  values: (entityId: string | undefined) => Array<number | null>,
): SolarSeries[] => {
  const show12 = pv.pv1 || pv.pv2;
  const show34 = !show12 || pv.pv3 || pv.pv4;
  const series: SolarSeries[] = [];

  if (show12) {
    series.push(
      {
        key: windowKey(config.solar?.pv1),
        values: values(config.solar?.pv1),
        color: "var(--amber)",
        label: t("solar.mppt1"),
      },
      {
        key: windowKey(config.solar?.pv2),
        values: values(config.solar?.pv2),
        color: "var(--sage)",
        label: t("solar.mppt2"),
      },
    );
  }

  if (show34) {
    series.push(
      {
        key: windowKey(config.solar?.pv3),
        values: values(config.solar?.pv3),
        color: "var(--brass)",
        label: t("solar.mppt3"),
      },
      {
        key: windowKey(config.solar?.pv4),
        values: values(config.solar?.pv4),
        color: "var(--sky)",
        label: t("solar.mppt4"),
      },
    );
  }

  return series;
};

const seriesLegend = (
  series: SolarSeries[],
): Array<{ color: string; label: string }> => {
  return series.map((item) => ({
    color: item.color,
    label: item.label ?? "",
  }));
};

const entityBounds = (
  hass: ArcusHass,
  entityId: string | undefined,
  fallbackMin: number,
  fallbackMax: number,
): { min: number; max: number } => {
  const attributes = entityId ? hass.states?.[entityId]?.attributes : undefined;
  const min = Number(attributes?.min);
  const max = Number(attributes?.max);
  return {
    min: Number.isFinite(min) ? min : fallbackMin,
    max: Number.isFinite(max) ? max : fallbackMax,
  };
};

interface ControlRowProps {
  label: string;
  entityId?: string;
  step: number;
  value: number | null;
  min: number;
  max: number;
  digits: number;
  language: Language;
  t: Translator;
  onChange: (value: number) => void;
}

const ControlRow = ({
  label,
  entityId,
  step,
  value,
  min,
  max,
  digits,
  language,
  t,
  onChange,
}: ControlRowProps) => {
  if (!entityId || value === null) {
    return (
      <div className={c("row")}>
        <span className={c("row-main")}>
          <div className={c("row-name")}>{label}</div>
        </span>
        <span className={c("row-val")}>{fmt(value, digits, language)}</span>
      </div>
    );
  }

  return (
    <div className={c("row")}>
      <span className={c("row-main")}>
        <div className={c("row-name")}>{label}</div>
      </span>
      <Stepper
        value={value}
        min={min}
        max={max}
        step={step}
        label={label}
        t={t}
        formatValue={(next) => fmt(next, digits, language)}
        onChange={onChange}
      />
    </div>
  );
};

const gridSeriesFor = (
  config: ArcusConfig,
  history: HistoryCache,
  range: ResolvedHistoryRange,
  now: Date,
): SolarSeries[] => {
  const onePhase =
    Boolean(config.solar?.gridL1) &&
    !config.solar?.gridL2 &&
    !config.solar?.gridL3;
  const series: SolarSeries[] = [
    {
      key: windowKey(config.solar?.gridL1),
      values: historyDaySeries(history, config.solar?.gridL1, range, now),
      color: "var(--sky)",
      label: "L1",
    },
  ];
  if (onePhase) return series;
  return [
    ...series,
    {
      key: windowKey(config.solar?.gridL2),
      values: historyDaySeries(history, config.solar?.gridL2, range, now),
      color: "var(--brass)",
      label: "L2",
    },
    {
      key: windowKey(config.solar?.gridL3),
      values: historyDaySeries(history, config.solar?.gridL3, range, now),
      color: "var(--plum)",
      label: "L3",
    },
  ];
};

interface OverviewReadingsProps {
  solar: SolarModel;
  language: Language;
  t: Translator;
}

const OverviewReadings = ({ solar, language, t }: OverviewReadingsProps) => {
  return (
    <div className={c("readings")}>
      <Readout
        label={t("solar.battery")}
        value={fmt(solar.batterySoc, 0, language)}
        unit="%"
      />
      <Readout
        label={t("solar.today")}
        value={fmt(solar.today, 1, language)}
        unit={t("energy.kwh")}
      />
      <Readout
        label={t("solar.productionNow")}
        value={fmt(solar.power, 0, language)}
        unit={t("energy.w")}
      />
      <Readout
        label={t("solar.load")}
        value={fmt(solar.load, 0, language)}
        unit={t("energy.w")}
      />
    </div>
  );
};

interface OverviewPowerChartProps {
  ctx: SolarContext;
}

const OverviewPowerChart = ({ ctx }: OverviewPowerChartProps) => {
  const { solar, config, history, t, language, now, range } = ctx;
  const title = t("chart.period", {
    label: t("solar.power"),
    period: rangePeriodLabel(range, t, language, now),
  });
  // The forecast curve is a single day's shape; it only lines up with a
  // one-day live axis.
  const showForecast = range.live && range.days === 1;
  const forecast: SolarSeries[] = showForecast
    ? [
        {
          key: "solarForecast",
          values: todayForecastValues(solar, now),
          color: "var(--amber)",
          label: t("solar.legendSolar"),
        },
      ]
    : [];
  return (
    <div className={c("block")}>
      <div className={c("block-head")}>
        <div className={c("block-label")}>{title}</div>
        <Legend
          items={[
            ...(range.live
              ? [{ color: "var(--amber)", label: t("solar.legendSolar") }]
              : []),
            { color: "var(--sky)", label: t("solar.legendHouse") },
            { color: "var(--sage)", label: t("solar.legendBattery") },
            { color: "var(--muted)", label: t("solar.legendGrid") },
          ]}
        />
      </div>
      <SolarChart
        chart="solar-24h"
        height={150}
        now={now}
        empty={t("empty.chart")}
        shared
        start={range.start}
        end={range.end}
        series={[
          ...forecast,
          {
            key: windowKey(config.solar?.load),
            values: historyDaySeries(history, config.solar?.load, range, now),
            color: "var(--sky)",
            label: t("solar.legendHouse"),
          },
          {
            key: windowKey(config.solar?.batteryPower),
            values: historyDaySeries(
              history,
              config.solar?.batteryPower,
              range,
              now,
            ),
            color: "var(--sage)",
            label: t("solar.legendBattery"),
          },
          {
            key: windowKey(config.solar?.grid),
            values: historyDaySeries(history, config.solar?.grid, range, now),
            color: "var(--muted)",
            label: t("solar.legendGrid"),
          },
        ]}
      />
    </div>
  );
};

const OverviewGrid = ({ ctx }: { ctx: SolarContext }) => {
  const { solar, config, history, t, language, now, range } = ctx;
  const grid = solar.grid;
  const gridLabel =
    grid !== null && grid < 0 ? t("solar.gridBuy") : t("solar.gridSell");
  const title = t("chart.period", {
    label: t("solar.gridPhases"),
    period: rangePeriodLabel(range, t, language, now),
  });
  return (
    <div className={c("block")}>
      <div className={c("block-label")}>{title}</div>
      <div className={c("readings")}>
        <Readout label="L1" value={fmt(solar.gridL1, 1, language)} unit="A" />
        <Readout label="L2" value={fmt(solar.gridL2, 1, language)} unit="A" />
        <Readout label="L3" value={fmt(solar.gridL3, 1, language)} unit="A" />
        <Readout
          label={gridLabel}
          value={fmt(grid === null ? null : Math.abs(grid), 0, language)}
          unit={t("energy.w")}
        />
      </div>
      <SolarChart
        chart="solar-grid-24h"
        height={110}
        now={now}
        empty={t("empty.chart")}
        shared
        unit="A"
        decimals={1}
        start={range.start}
        end={range.end}
        series={gridSeriesFor(config, history, range, now)}
      />
    </div>
  );
};

const OverviewButtons = ({ ctx }: { ctx: SolarContext }) => {
  const { t, actions } = ctx;
  return (
    <div className={c("btn-row")}>
      <button
        type="button"
        className={c("btn small")}
        data-nav="sol/produktion"
        onClick={() => actions.navigate("sol/produktion")}
      >
        {t("sheet.tabProduction")}
      </button>
      <button
        type="button"
        className={c("btn small")}
        data-nav="sol/batteri"
        onClick={() => actions.navigate("sol/batteri")}
      >
        {t("sheet.tabBattery")}
      </button>
      <button
        type="button"
        className={c("btn small")}
        data-nav="sol/konvertering"
        onClick={() => actions.navigate("sol/konvertering")}
      >
        {t("sheet.tabConversion")}
      </button>
      <button
        type="button"
        className={c("btn small")}
        data-nav="sol/prognose"
        onClick={() => actions.navigate("sol/prognose")}
      >
        {t("sheet.tabForecast")}
      </button>
      <button
        type="button"
        className={c("btn small")}
        data-nav="sol/afkast"
        onClick={() => actions.navigate("sol/afkast")}
      >
        {t("sheet.tabPayback")}
      </button>
    </div>
  );
};

const SolarOverview = ({ ctx }: { ctx: SolarContext }) => {
  const { solar, t, language } = ctx;
  return (
    <>
      <OverviewReadings solar={solar} language={language} t={t} />
      <div className={c("block")}>
        <div className={c("block-label")}>{t("solar.flow")}</div>
        <EnergyFlow solar={solar} language={language} t={t} />
      </div>
      <OverviewPowerChart ctx={ctx} />
      <OverviewGrid ctx={ctx} />
      <div className={c("block")}>
        <div className={c("block-label")}>{t("solar.mppt")}</div>
        <MpptReadings solar={solar} t={t} language={language} pv={ctx.pv} />
      </div>
      <OverviewButtons ctx={ctx} />
    </>
  );
};

const SolarProduction = ({ ctx }: { ctx: SolarContext }) => {
  const { solar, config, history, t, language, now, pv, range } = ctx;
  const days = dailyProductionDays(
    history,
    config.solar?.today,
    range.end,
    language,
    now,
  );
  const week = productionWindow(range.end);
  const period = rangePeriodLabel(range, t, language, now);
  const strings = stringChartSeries(config, pv, t, (id) =>
    historyDaySeries(history, id, range, now, 0),
  );
  const productionStrings = pv.pv1 || pv.pv2 ? strings : [];
  const showForecast = range.live && range.days === 1;
  const forecast: SolarSeries[] = showForecast
    ? [
        {
          key: "solarForecast",
          values: todayForecastValues(solar, now),
          color: "var(--amber)",
          label: t("solar.forecastToday"),
        },
      ]
    : [];

  return (
    <>
      <SolarTotals
        readings={solarReadings(language, [
          [t("solar.forecastToday"), solar.forecastToday, t("energy.kwh"), 1],
          [t("solar.actualToday"), solar.today, t("energy.kwh"), 1],
          [t("solar.thisMonth"), solar.month, t("energy.kwh"), 1],
          [t("solar.thisYear"), solar.year, t("energy.kwh"), 1],
        ])}
      />
      <div className={c("block")}>
        <div className={c("block-head")}>
          <div className={c("block-label")}>
            {t("chart.period", {
              label: t("solar.productionVsForecast"),
              period,
            })}
          </div>
        </div>
        <SolarChart
          chart="solar-production-forecast"
          height={150}
          now={now}
          empty={t("empty.chart")}
          shared
          start={range.start}
          end={range.end}
          series={[
            ...forecast,
            {
              key: windowKey(config.solar?.power),
              values: historyDaySeries(
                history,
                config.solar?.power,
                range,
                now,
                0,
              ),
              color: "var(--text)",
              label: t("solar.actual"),
            },
            ...productionStrings,
          ]}
        />
        <Legend
          items={[
            ...(showForecast
              ? [{ color: "var(--amber)", label: t("solar.forecastToday") }]
              : []),
            { color: "var(--text)", label: t("solar.actual") },
            ...seriesLegend(productionStrings),
          ]}
        />
      </div>
      <div className={c("block")}>
        <div className={c("block-label")}>{t("solar.strings")}</div>
        <MpptReadings solar={solar} t={t} language={language} pv={pv} />
      </div>
      <div className={c("block")}>
        <div className={c("block-label")}>
          {t("chart.period", { label: t("solar.strings"), period })}
        </div>
        <SolarChart
          chart="solar-strings-24h"
          height={110}
          now={now}
          empty={t("empty.chart")}
          shared
          start={range.start}
          end={range.end}
          series={strings}
        />
        <Legend items={seriesLegend(strings)} />
      </div>
      <div className={c("block")}>
        <div className={c("block-label")}>{t("solar.total")}</div>
        <SolarTotals
          readings={solarReadings(language, [
            [
              t("solar.totalProduced"),
              solar.totalProduction,
              t("energy.kwh"),
              0,
            ],
            [t("solar.thisMonth"), solar.month, t("energy.kwh"), 1],
            [t("solar.thisYear"), solar.year, t("energy.kwh"), 1],
            [t("solar.actualToday"), solar.today, t("energy.kwh"), 1],
          ])}
        />
      </div>
      <div className={c("block")}>
        <div className={c("block-label")}>{t("solar.dailyEnergy7")}</div>
        <DayBars
          days={days}
          empty={t("empty.dataYet")}
          language={language}
          start={week.start}
          end={week.end}
        />
      </div>
    </>
  );
};

const SolarBattery = ({ ctx }: { ctx: SolarContext }) => {
  const { solar, config, hass, history, t, language, now, range, actions } =
    ctx;
  const tempUnit = resolveTempUnit(hass, config);
  const minSoc = solarNumber(
    solar,
    hass,
    "batteryMinSoc",
    config.solar?.batteryMinSoc,
  );
  const maxSoc = solarNumber(
    solar,
    hass,
    "batteryMaxSoc",
    config.solar?.batteryMaxSoc,
  );
  const minEntity = config.solar?.batteryMinSoc;
  const maxEntity = config.solar?.batteryMaxSoc;
  const minBounds = entityBounds(hass, minEntity, 0, 100);
  const maxBounds = entityBounds(hass, maxEntity, 0, 100);
  // The battery charts keep their seven-day length and end on the anchor day.
  // While live they stop at now so `fill: "hold"` cannot paint the future.
  const weekEnd = range.live ? now.getTime() : range.end;
  const week = endWindow(weekEnd, 7);

  const setNumber = (entityId: string | undefined, value: number): void => {
    if (!entityId) return;
    actions.callService(
      "number",
      "set_value",
      { value },
      { entity_id: entityId },
    );
  };

  return (
    <>
      <BatteryRing
        value={solar.batterySoc}
        label={t("solar.battery")}
        note={t("solar.batteryNote")}
        language={language}
      />
      <div className={c("readings")}>
        <Readout
          label={t("solar.temperature")}
          value={fmt(solar.batteryTemperature, 1, language)}
          unit={tempUnit}
        />
        <Readout
          label={t("solar.voltage")}
          value={fmt(solar.batteryVoltage, 1, language)}
          unit="V"
        />
        <Readout
          label={t("solar.current")}
          value={fmt(solar.batteryCurrent, 1, language)}
          unit="A"
        />
        <Readout
          label={t("solar.inverter")}
          value={fmt(solar.inverterTemperature, 1, language)}
          unit={tempUnit}
        />
      </div>
      <div className={c("readings")}>
        <Readout
          label={t("solar.charge")}
          value={fmt(solar.batteryCharge, 1, language)}
          unit={t("energy.kwh")}
        />
        <Readout
          label={t("solar.discharge")}
          value={fmt(solar.batteryDischarge, 1, language)}
          unit={t("energy.kwh")}
        />
        <Readout
          label={t("solar.power")}
          value={fmt(solar.batteryPower, 0, language)}
          unit={t("energy.w")}
        />
        <Readout
          label={t("solar.soc")}
          value={fmt(solar.batterySoc, 0, language)}
          unit="%"
        />
      </div>
      <div className={c("block")}>
        <div className={c("block-label")}>{t("solar.charge7")}</div>
        <SolarChart
          chart="solar-soc-7d"
          height={120}
          now={now}
          empty={t("empty.chart")}
          unit="%"
          decimals={0}
          start={week.start}
          end={week.end}
          series={[
            {
              key: entityKey(config.solar?.batterySoc),
              values: historySeries(
                history,
                config.solar?.batterySoc,
                7,
                "hold",
                weekEnd,
              ),
              color: "var(--sage)",
            },
          ]}
        />
      </div>
      <div className={c("block")}>
        <div className={c("block-label")}>{t("solar.chargeDischarge7")}</div>
        <SolarChart
          chart="solar-charge-7d"
          height={110}
          now={now}
          empty={t("empty.chart")}
          shared
          start={week.start}
          end={week.end}
          series={[
            {
              key: entityKey(config.solar?.batteryCharge),
              values: historySeries(
                history,
                config.solar?.batteryCharge,
                7,
                "hold",
                weekEnd,
              ),
              color: "var(--sky)",
              label: t("solar.charge"),
            },
            {
              key: entityKey(config.solar?.batteryDischarge),
              values: historySeries(
                history,
                config.solar?.batteryDischarge,
                7,
                "hold",
                weekEnd,
              ),
              color: "var(--brass)",
              label: t("solar.discharge"),
            },
          ]}
        />
        <Legend
          items={[
            { color: "var(--sky)", label: t("solar.charge") },
            { color: "var(--brass)", label: t("solar.discharge") },
          ]}
        />
      </div>
      <div className={c("block")}>
        <div className={c("block-label")}>{t("solar.limits")}</div>
        <ControlRow
          label={t("solar.minSoc")}
          entityId={minEntity}
          step={1}
          value={minSoc}
          min={minBounds.min}
          max={minBounds.max}
          digits={0}
          language={language}
          t={t}
          onChange={(value) => setNumber(minEntity, value)}
        />
        <ControlRow
          label={t("solar.maxSoc")}
          entityId={maxEntity}
          step={1}
          value={maxSoc}
          min={maxBounds.min}
          max={maxBounds.max}
          digits={0}
          language={language}
          t={t}
          onChange={(value) => setNumber(maxEntity, value)}
        />
      </div>
      <div className={c("note")}>{t("solar.batteryFooter")}</div>
    </>
  );
};

const SolarForecast = ({ ctx }: { ctx: SolarContext }) => {
  const { solar, t, language, now } = ctx;
  const day = dayWindow(now);
  const diff =
    solar.forecastToday !== null &&
    solar.forecastToday > 0 &&
    solar.today !== null
      ? (solar.today / solar.forecastToday) * 100
      : null;

  return (
    <>
      <div className={c("readings")}>
        <Readout
          label={t("solar.today")}
          value={fmt(solar.forecastToday, 1, language)}
          unit={t("energy.kwh")}
        />
        <Readout
          label={t("solar.forecastRemaining")}
          value={fmt(solar.forecastRemaining, 1, language)}
          unit={t("energy.kwh")}
        />
        <Readout
          label={t("solar.forecastNow")}
          value={fmt(solar.forecastNow, 0, language)}
          unit={t("energy.w")}
        />
        <Readout
          label={t("solar.forecastNextHour")}
          value={fmt(solar.forecastNextHour, 2, language)}
          unit={t("energy.kwh")}
        />
      </div>
      <div className={c("mini-grid")}>
        <MiniStat
          label={t("solar.actualToday")}
          value={fmt(solar.today, 1, language)}
          unit={t("energy.kwh")}
          sub={`${t("solar.forecastToday")} ${fmt(
            solar.forecastToday,
            1,
            language,
          )}`}
        />
        <MiniStat
          label={t("solar.forecastVsActual")}
          value={fmt(diff, 0, language)}
          unit="%"
          sub={t("solar.forecastOfToday")}
        />
      </div>
      <div className={c("block")}>
        <div className={c("block-label")}>{t("solar.forecastToday")}</div>
        <SolarArc
          points={pointsOnDate(solar.forecastSeries, now)}
          now={now}
          empty={t("empty.chart")}
        />
      </div>
      <div className={c("block")}>
        <div className={c("block-label")}>{t("solar.forecast48")}</div>
        <SolarChart
          chart="solar-48h"
          height={150}
          now={now}
          empty={t("empty.chart")}
          start={day.start}
          end={day.start + 48 * 3_600_000}
          series={[
            {
              key: "solar48",
              values: forecast48Values(solar, now),
              color: "var(--amber)",
            },
          ]}
        />
        <div className={c("block-note")}>
          {t("solar.forecastTodayNote", {
            hour: fmt(solar.forecastCurrentHour, 1, language),
            next: fmt(solar.forecastNext24h, 0, language),
          })}
        </div>
      </div>
      <div className={c("block")}>
        <div className={c("block-label")}>{t("solar.comingDays")}</div>
        <div className={c("readings")}>
          <Readout
            label={t("common.tomorrow")}
            value={fmt(solar.forecastTomorrow, 1, language)}
            unit={t("energy.kwh")}
          />
          <Readout
            label={t("solar.in2Days")}
            value={fmt(solar.forecastD2, 1, language)}
            unit={t("energy.kwh")}
          />
          <Readout
            label={t("solar.in3Days")}
            value={fmt(solar.forecastD3, 1, language)}
            unit={t("energy.kwh")}
          />
          <Readout
            label={t("common.today")}
            value={fmt(solar.forecastToday, 1, language)}
            unit={t("energy.kwh")}
          />
        </div>
      </div>
    </>
  );
};

const SolarPayback = ({ ctx }: { ctx: SolarContext }) => {
  const { solar, config, hass, history, t, language, now, range, actions } =
    ctx;
  const currency = resolveCurrency(hass, config, language);
  const withCurrency = (text: string): string =>
    text.replaceAll(t("energy.kr"), currency);
  const investmentSolar = solarNumber(
    solar,
    hass,
    "investmentSolar",
    config.solar?.investmentSolar,
  );
  const investmentBattery = solarNumber(
    solar,
    hass,
    "investmentBattery",
    config.solar?.investmentBattery,
  );
  const investment =
    investmentSolar !== null || investmentBattery !== null
      ? (investmentSolar ?? 0) + (investmentBattery ?? 0)
      : null;
  const total = solar.savingsTotal;
  const left =
    investment !== null && typeof total === "number"
      ? Math.max(0, investment - total)
      : null;
  const rate = solar.savingsRate;
  const today = sumDelta(history, config.solar?.savingsTotal, 1, now);
  const month = sumDelta(history, config.solar?.savingsTotal, 30, now);
  const year = sumDelta(history, config.solar?.savingsTotal, 365, now);
  const date =
    left !== null && typeof rate === "number" && rate > 0
      ? new Date(now.getTime() + (left / (rate * 24)) * DAY_MS)
      : null;
  const dateLabel = date
    ? new Intl.DateTimeFormat(language === "da" ? "da-DK" : "en-GB", {
        month: "long",
        year: "numeric",
      }).format(date)
    : "–";

  const solarEntity = config.solar?.investmentSolar;
  const batteryEntity = config.solar?.investmentBattery;
  const solarBounds = entityBounds(hass, solarEntity, 0, 500_000);
  const batteryBounds = entityBounds(hass, batteryEntity, 0, 500_000);
  // Savings charts keep their own length and end on the anchor day. While
  // live they stop at now, matching the held series instead of painting a
  // flat future.
  const savingsEnd = range.live ? now.getTime() : range.end;
  const monthWindow = endWindow(savingsEnd, 30);
  const yearWindow = endWindow(savingsEnd, 365);

  const setInvestment = (entityId: string | undefined, value: number): void => {
    if (!entityId) return;
    actions.callService(
      "input_number",
      "set_value",
      { value },
      { entity_id: entityId },
    );
  };

  return (
    <>
      <div className={c("block")}>
        <div className={c("big-read")}>
          {fmt(solar.paybackPercent, 1, language)}
          <small>{t("solar.paybackPercent", { value: "" }).trim()}</small>
        </div>
        <div className={c("block-note")}>
          {withCurrency(
            t("solar.paybackTotalNote", {
              total: fmt(total, 0, language),
              rate: fmt(rate, 2, language),
            }),
          )}
        </div>
      </div>
      <div className={c("readings")}>
        <Readout
          label={t("common.today")}
          value={fmt(today, 0, language)}
          unit={currency}
        />
        <Readout
          label={t("solar.thisMonth")}
          value={fmt(month, 0, language)}
          unit={currency}
        />
        <Readout
          label={t("solar.thisYear")}
          value={fmt(year, 0, language)}
          unit={currency}
        />
        <Readout
          label={t("solar.paybackLeft")}
          value={fmt(left, 0, language)}
          unit={currency}
        />
      </div>
      <div className={c("mini-grid")}>
        <MiniStat
          label={t("sheet.titleSolar")}
          value={fmt(solar.savingsSolar, 0, language)}
          unit={currency}
          sub={t("solar.paybackSavedTotal")}
        />
        <MiniStat
          label={t("solar.battery")}
          value={fmt(solar.savingsBattery, 0, language)}
          unit={currency}
          sub={t("solar.paybackSavedTotal")}
        />
      </div>
      <div className={c("block")}>
        <div className={c("block-label")}>{t("solar.paybackWhen")}</div>
        <div className={c("big-read")} style={{ fontSize: "2.5rem" }}>
          {dateLabel}
        </div>
        <div className={c("block-note")}>
          {withCurrency(
            t("solar.paybackNote", {
              rate: fmt(rate, 2, language),
              investment: fmt(investment, 0, language),
            }),
          )}
        </div>
      </div>
      <div className={c("block")}>
        <div className={c("block-label")}>{t("solar.savings30")}</div>
        <SolarChart
          chart="solar-savings-30d"
          height={110}
          now={now}
          empty={t("empty.chart")}
          unit={currency}
          decimals={0}
          start={monthWindow.start}
          end={monthWindow.end}
          series={[
            {
              key: "savings30",
              values: historySeries(
                history,
                config.solar?.savingsTotal,
                30,
                "hold",
                savingsEnd,
              ),
              color: "var(--sage)",
            },
          ]}
        />
      </div>
      <div className={c("block")}>
        <div className={c("block-label")}>{t("solar.savingsYear")}</div>
        <SolarChart
          chart="solar-savings-365d"
          height={110}
          now={now}
          empty={t("empty.chart")}
          unit={currency}
          decimals={0}
          start={yearWindow.start}
          end={yearWindow.end}
          series={[
            {
              key: "savings365",
              values: historySeries(
                history,
                config.solar?.savingsTotal,
                365,
                "hold",
                savingsEnd,
              ),
              color: "var(--brass)",
            },
          ]}
        />
      </div>
      <div className={c("block")}>
        <div className={c("block-label")}>{t("solar.settings")}</div>
        <ControlRow
          label={t("solar.investmentSolar")}
          entityId={solarEntity}
          step={1000}
          value={investmentSolar}
          min={solarBounds.min}
          max={solarBounds.max}
          digits={0}
          language={language}
          t={t}
          onChange={(value) => setInvestment(solarEntity, value)}
        />
        <ControlRow
          label={t("solar.investmentBattery")}
          entityId={batteryEntity}
          step={1000}
          value={investmentBattery}
          min={batteryBounds.min}
          max={batteryBounds.max}
          digits={0}
          language={language}
          t={t}
          onChange={(value) => setInvestment(batteryEntity, value)}
        />
        <div className={c("row")}>
          <span className={c("row-main")}>
            <div className={c("row-name")}>{t("solar.installed")}</div>
          </span>
          <span className={c("row-val")} style={{ fontSize: "0.8125rem" }}>
            {installedAtValue(solar, hass, config, language)}
          </span>
        </div>
      </div>
      <div className={c("note")}>{t("solar.paybackFooter")}</div>
    </>
  );
};

const SolarTabBody = ({
  active,
  ctx,
}: {
  active: ReturnType<typeof normalizeSub>;
  ctx: SolarContext;
}): ReactNode => {
  if (active === "produktion") return <SolarProduction ctx={ctx} />;
  if (active === "batteri") return <SolarBattery ctx={ctx} />;
  if (active === "konvertering") {
    return (
      <ConversionTab
        solar={ctx.solar}
        config={ctx.config}
        history={ctx.history}
        t={ctx.t}
        language={ctx.language}
        now={ctx.now}
      />
    );
  }
  if (active === "prognose") return <SolarForecast ctx={ctx} />;
  if (active === "afkast") return <SolarPayback ctx={ctx} />;
  return <SolarOverview ctx={ctx} />;
};

const activePv = (
  config: ArcusConfig,
  solar: SolarModel | undefined,
): SolarPvActive => {
  return {
    pv1: isPvActive(config.solar?.pv1, solar?.pv1),
    pv2: isPvActive(config.solar?.pv2, solar?.pv2),
    pv3: isPvActive(config.solar?.pv3, solar?.pv3),
    pv4: isPvActive(config.solar?.pv4, solar?.pv4),
  };
};

const hasSolarBattery = (
  config: ArcusConfig,
  solar: SolarModel | undefined,
): boolean => {
  if (!solar) return false;
  return (
    solar.batterySoc !== null ||
    solar.batteryPower !== null ||
    Boolean(config.solar?.batterySoc || config.solar?.batteryPower)
  );
};

const solarHeaderSummary = (
  solar: SolarModel | undefined,
  hasData: boolean,
  hasBattery: boolean,
  language: Language,
  t: Translator,
): string => {
  if (!hasData || !solar) return t("solar.empty");
  if (hasBattery) {
    return t("solar.summary", {
      soc: fmt(solar.batterySoc, 0, language),
      today: fmt(solar.today, 1, language),
      power: fmt(solar.power, 0, language),
    });
  }
  const today = t("common.today").toLowerCase();
  const nowLabel = t("common.now").toLowerCase();
  return `${fmt(solar.today, 1, language)} kWh ${today} · ${fmt(
    solar.power,
    0,
    language,
  )} W ${nowLabel}`;
};

/**
 * The solar sheet, ported from `views/layers/solar.ts`.
 *
 * Every tab body keeps the legacy class names and chart keys (`data-chart`,
 * `data-chart-line`, `data-graph`, `data-bars`) so the card's history redraw
 * and the hover readout keep working while the sheet runs on React.
 */
export const SolarBody = ({ route }: LayerBodyProps) => {
  const {
    hass,
    model,
    config,
    t,
    history,
    range,
    now: getNow,
    actions,
  } = useHistoryFrame();
  const now = getNow();
  const language = model.language;
  const solar = model.solar;
  const hasData = solarHasData(solar);
  const active = normalizeSub(route.sub);

  useEffect(() => {
    // The broad preload always ends now; a past anchor is covered by the
    // range-aware request below instead.
    if (!hasData || !range.live) return;
    ensureHistory(history, config.solar, active);
  }, [history, config.solar, active, hasData, range.live]);

  // Fixed-purpose charts need the part of their own lookback that the
  // selected window does not already cover: 7-day battery/production, 365-day
  // savings. One day of padding keeps the arrows instant.
  const chartDays =
    active === "afkast"
      ? 365
      : active === "konvertering"
        ? 30
        : active === "batteri" || active === "produktion"
          ? 7
          : 1;
  useRangeEnsure(
    historyIdsFor(config.solar, active),
    Math.max(1, chartDays - range.days) * DAY_MS,
  );

  const pv = activePv(config, solar);
  const hasBattery = hasSolarBattery(config, solar);
  const summary = solarHeaderSummary(solar, hasData, hasBattery, language, t);

  const tabs = useMemo(
    () => [
      { key: "overblik", label: t("sheet.tabOverview") },
      { key: "produktion", label: t("sheet.tabProduction") },
      { key: "batteri", label: t("sheet.tabBattery") },
      { key: "konvertering", label: t("sheet.tabConversion") },
      { key: "prognose", label: t("sheet.tabForecast") },
      { key: "afkast", label: t("sheet.tabPayback") },
    ],
    [t],
  );

  const changeTab = (key: string): void => {
    actions.navigate(key === "overblik" ? "sol" : `sol/${key}`);
  };

  return (
    <div
      data-react-layer
      style={{
        display: "flex",
        flexDirection: "column",
        flex: "1 1 auto",
        minHeight: 0,
      }}
    >
      <SheetHeader
        kicker={t("sheet.kickerSolar")}
        title={t("sheet.titleSolar")}
        sum={summary}
        closeLabel={t("sheet.close")}
        onClose={actions.closeSheet}
      />
      {hasData ? (
        <SegmentedTabs
          tabs={tabs}
          active={active}
          onChange={changeTab}
          label={t("sheet.tabs")}
        />
      ) : null}
      <div className={c("sheet-scroll")}>
        {hasData && solar ? (
          <SolarTabBody
            active={active}
            ctx={{
              solar,
              config,
              hass,
              history,
              t,
              language,
              now,
              range,
              actions,
              pv,
            }}
          />
        ) : (
          <EmptyState
            icon="solar"
            title={t("solar.empty")}
            hint={t("empty.dataYet")}
          />
        )}
      </div>
    </div>
  );
};
