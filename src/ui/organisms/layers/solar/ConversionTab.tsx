import type { HistoryCache } from "../../../../data/history";
import { startOfDay } from "../../../../range";
import type {
  ArcusConfig,
  Language,
  SolarModel,
  Translator,
} from "../../../../types";
import { Readout } from "../../../molecules/Readout";
import { c } from "../../../styles/classes";
import { DayBars } from "./DayBars";
import { SolarChart } from "./SolarChart";
import { fmt, isFiniteNumber } from "./helpers";
import {
  conversionPaths,
  dailyLossBars,
  liveCounters,
  lossDays,
  lossSummary,
  lossWindow,
  pathFlowEnergy,
  periodCounters,
  type ConversionCounters,
  type ConversionPath,
  type LossPathKey,
} from "./loss";

const PATH_LABEL_KEYS: Record<LossPathKey, string> = {
  solarHouse: "solar.pathSolarHouse",
  solarBattery: "solar.pathSolarBattery",
  gridBattery: "solar.pathGridBattery",
  batteryHouse: "solar.pathBatteryHouse",
  batteryGrid: "solar.pathBatteryGrid",
};

interface ConversionTabProps {
  solar: SolarModel;
  config: ArcusConfig;
  history: HistoryCache;
  t: Translator;
  language: Language;
  now: Date;
}

const BatteryPeriod = ({
  label,
  counters,
  language,
  t,
}: {
  label: string;
  counters: ConversionCounters;
  language: Language;
  t: Translator;
}) => {
  const summary = lossSummary(counters);
  return (
    <div className={c("block")}>
      <div className={c("block-label")}>
        {t("solar.pathBatteryHouse")} · {label}
      </div>
      <div className={c("readings")}>
        <Readout
          label={t("solar.charge")}
          value={fmt(counters.batteryCharge, 1, language)}
          unit={t("energy.kwh")}
        />
        <Readout
          label={t("solar.discharge")}
          value={fmt(counters.batteryDischarge, 1, language)}
          unit={t("energy.kwh")}
        />
        <Readout
          label={t("solar.conversionLoss")}
          value={fmt(summary.batteryLoss, 2, language)}
          unit={t("energy.kwh")}
        />
        <Readout
          label={t("solar.conversionEfficiency")}
          value={fmt(summary.batteryEfficiency, 0, language)}
          unit="%"
        />
      </div>
    </div>
  );
};

const PathRow = ({
  path,
  language,
  t,
}: {
  path: ConversionPath;
  language: Language;
  t: Translator;
}) => {
  const flow = isFiniteNumber(path.flow) ? fmt(path.flow, 2, language) : "–";
  const share = isFiniteNumber(path.share) ? fmt(path.share, 0, language) : "–";
  return (
    <div className={c("row")}>
      <span className={c("row-main")}>
        <div className={c("row-name")}>{t(PATH_LABEL_KEYS[path.key])}</div>
        <div className={c("row-sub")}>
          {t("solar.conversionPathNote", { flow, share })}
        </div>
      </span>
      <span className={c("row-val")}>
        {fmt(path.loss, 2, language)}
        <small>{t("energy.kwh")}</small>
      </span>
    </div>
  );
};

const PathRows = ({
  paths,
  language,
  t,
}: {
  paths: ConversionPath[];
  language: Language;
  t: Translator;
}) => {
  return (
    <div className={c("block")}>
      <div className={c("block-label")}>{t("solar.conversionPaths")}</div>
      {paths.map((path) => (
        <PathRow key={path.key} path={path} language={language} t={t} />
      ))}
    </div>
  );
};

export const ConversionTab = ({
  solar,
  config,
  history,
  t,
  language,
  now,
}: ConversionTabProps) => {
  const today = liveCounters(solar);
  const summary = lossSummary(today);
  const flows = pathFlowEnergy(
    history,
    config.solar,
    startOfDay(now),
    now.getTime(),
  );
  const paths = conversionPaths(summary.loss, flows);
  const week = lossWindow(now, 7);
  const month = lossWindow(now, 30);
  const bars = dailyLossBars(history, solar, config.solar, 7, now, language);
  const monthValues = lossDays(history, solar, config.solar, 30, now).map(
    (day) => day.value,
  );
  const weekCounters = periodCounters(history, solar, config.solar, 7, now);
  const monthCounters = periodCounters(history, solar, config.solar, 30, now);

  return (
    <>
      <div className={c("block")}>
        <div className={c("block-label")}>{t("solar.conversionToday")}</div>
        <div className={c("big-read")}>
          {fmt(summary.loss, 2, language)}
          <small>{t("energy.kwh")}</small>
        </div>
        <div className={c("block-note")}>
          {t("solar.conversionTodayNote", {
            efficiency: fmt(summary.efficiency, 0, language),
          })}
        </div>
      </div>
      <BatteryPeriod
        label={t("range.today")}
        counters={today}
        language={language}
        t={t}
      />
      <BatteryPeriod
        label={t("range.days7")}
        counters={weekCounters}
        language={language}
        t={t}
      />
      <BatteryPeriod
        label={t("range.days30")}
        counters={monthCounters}
        language={language}
        t={t}
      />
      <PathRows paths={paths} language={language} t={t} />
      <div className={c("block")}>
        <div className={c("block-label")}>{t("solar.conversionDaily7")}</div>
        <DayBars
          days={bars}
          empty={t("empty.dataYet")}
          language={language}
          start={week.start}
          end={week.end}
        />
      </div>
      <div className={c("block")}>
        <div className={c("block-label")}>{t("solar.conversion30")}</div>
        <SolarChart
          chart="solar-conversion-30d"
          height={110}
          now={now}
          empty={t("empty.chart")}
          unit={t("energy.kwh")}
          decimals={2}
          start={month.start}
          end={month.end}
          series={[
            {
              key: "conversionLoss30",
              values: monthValues,
              color: "var(--coral)",
            },
          ]}
        />
      </div>
      <div className={c("note")}>{t("solar.conversionFooter")}</div>
    </>
  );
};
