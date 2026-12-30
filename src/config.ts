import type {
  AppearanceSetting,
  ArcusAreas,
  ArcusConfig,
  ArcusConfigInput,
  AtmosphereSetting,
  ChapterKey,
  ChaptersConfig,
  CustomVitalConfig,
  DensitySetting,
  EconomyConfig,
  EnergyApplianceConfig,
  EnergyConfig,
  EnergyEvConfig,
  HeatingConfig,
  LanguageSetting,
  NetworkConfig,
  OpeningOverrideConfig,
  PrayersConfig,
  PriceConfig,
  QuickActionConfig,
  RoomKind,
  RoomOverrideConfig,
  RoomsConfig,
  SecurityConfig,
  SolarConfig,
  TemperatureUnit,
  TextScaleSetting,
  UnitsConfig,
  VentilationConfig,
  VitalItemConfig,
  VitalPresetKey,
  WaterConfig,
} from "./types";

/**
 * The normalized default config. `normalizeConfig` never returns this object
 * itself, so consumers can safely treat their config as their own copy.
 */
export const DEFAULT_CONFIG: ArcusConfig = {
  type: "custom:arcus-card",
  title: "HJEM",
  subtitle: "ARCUS",
  language: "auto",
  appearance: "auto",
  atmosphere: "auto",
  density: "comfortable",
  text_scale: "normal",
  areas: { include: [], exclude: [], order: [] },
  quick_actions: [],
  rooms: {},
  chapters: {},
  show_weather_forecast: true,
};

const LANGUAGE_SETTINGS = ["auto", "da", "en"] as const;
const APPEARANCE_SETTINGS = ["auto", "dark", "light"] as const;
const ATMOSPHERE_SETTINGS = ["auto", "night", "dawn", "day", "dusk"] as const;
const DENSITY_SETTINGS = ["comfortable", "compact"] as const;
const TEXT_SCALE_SETTINGS = ["normal", "large", "xlarge"] as const;
const ROOM_KINDS: readonly RoomKind[] = ["indoor", "outdoor", "utility"];
const TEMPERATURE_UNITS: readonly TemperatureUnit[] = ["°C", "°F"];
const VITAL_PRESET_KEYS: readonly VitalPresetKey[] = [
  "indoor",
  "outdoor",
  "price",
  "battery",
  "solar",
  "power",
  "humidity",
  "co2",
  "water",
  "security",
  "lights",
];

const CHAPTER_KEYS: readonly ChapterKey[] = [
  "energi",
  "sol",
  "vand",
  "sikkerhed",
  "ventilation",
  "teknik",
  "oekonomi",
  "lys",
  "varme",
  "alarmer",
];

const PRICE_KEYS = [
  "current",
  "sell",
  "forecast",
  "spot",
  "lowest",
  "highest",
  "next",
  "previous",
  "tomorrow",
] as const;

const SOLAR_KEYS = [
  "power",
  "today",
  "forecastToday",
  "forecastTomorrow",
  "batterySoc",
  "load",
  "grid",
  "batteryPower",
  "pv1",
  "pv2",
  "pv3",
  "pv4",
  "totalProduction",
  "month",
  "year",
  "batteryTemperature",
  "batteryVoltage",
  "batteryCurrent",
  "batteryCharge",
  "batteryDischarge",
  "gridBuy",
  "gridSell",
  "houseLoad",
  "batteryMinSoc",
  "batteryMaxSoc",
  "inverterTemperature",
  "inverterFrequency",
  "inverterModel",
  "dataloggerVersion",
  "wifiSignal",
  "uptime",
  "gridL1",
  "gridL2",
  "gridL3",
  "pv1Voltage",
  "pv1Current",
  "pv2Voltage",
  "pv2Current",
  "pv3Voltage",
  "pv3Current",
  "pv4Voltage",
  "pv4Current",
  "forecastRemaining",
  "forecastNow",
  "forecastCurrentHour",
  "forecastNextHour",
  "forecastNext24h",
  "forecastD2",
  "forecastD3",
  "savingsTotal",
  "savingsSolar",
  "savingsBattery",
  "savingsRate",
  "investmentSolar",
  "investmentBattery",
  "installedAt",
  "paybackPercent",
] as const;

const PRAYERS_KEYS = [
  "fajr",
  "dhuhr",
  "asr",
  "maghrib",
  "isha",
  "sunrise",
] as const;
const WATER_KEYS = [
  "softenerName",
  "state",
  "flow",
  "day",
  "month",
  "year",
  "total",
  "cost",
  "salt",
  "saltDays",
  "capacity",
  "holiday",
] as const;
const NETWORK_KEYS = [
  "router",
  "routerState",
  "google",
  "cloudflare",
  "packetLoss",
  "packetLoss7d",
  "jitter",
  "wifiSignal",
  "uptime",
  "temperature",
  "frequency",
  "inverterModel",
  "dataloggerVersion",
] as const;
const ECONOMY_KEYS = ["bond", "change", "yield", "duration"] as const;
const VENTILATION_KEYS = [
  "name",
  "temperature",
  "humidity",
  "step",
  "filter",
  "filterAlarm",
  "climate",
  "outdoor",
  "inlet",
  "exhaust",
  "outlet",
  "efficiency",
  "daysSinceFilter",
  "daysToFilter",
  "inletFan",
  "exhaustFan",
  "aggregateType",
  "operationMode",
  "software",
  "userFunction",
  "userFunction2",
  "userTime",
  "userSpeed",
  "resetButton",
] as const;

const ROOM_ENTITY_KEYS = [
  "temp",
  "humidity",
  "co2",
  "pm25",
  "climate",
  "media",
  "leak",
  "battery",
  "lock",
] as const;

const isRecord = (value: unknown): value is Record<string, unknown> => {
  return typeof value === "object" && value !== null && !Array.isArray(value);
};

// Stays a declaration: TypeScript only applies never-return narrowing to
// function declarations, not to arrow consts.
function fail(message: string): never {
  throw new Error(`Arcus: ${message}`);
}

const readString = (
  value: unknown,
  field: string,
  fallback: string,
): string => {
  if (value === undefined || value === null) return fallback;
  if (typeof value !== "string") fail(`${field} must be a string.`);
  return value;
};

const readBoolean = (
  value: unknown,
  field: string,
  fallback: boolean,
): boolean => {
  if (value === undefined || value === null) return fallback;
  if (typeof value !== "boolean") fail(`${field} must be true or false.`);
  return value;
};

const readOptionalString = (
  value: unknown,
  field: string,
): string | undefined => {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "string") fail(`${field} must be a string.`);
  const trimmed = value.trim();
  return trimmed || undefined;
};

const readEnum = <T extends string>(
  value: unknown,
  field: string,
  allowed: readonly T[],
  fallback: T,
): T => {
  if (value === undefined || value === null) return fallback;
  if (typeof value !== "string" || !allowed.includes(value as T)) {
    fail(
      `${field} must be one of ${allowed.map((item) => `"${item}"`).join(", ")}.`,
    );
  }
  return value as T;
};

const readStringArray = (value: unknown, field: string): string[] => {
  if (!Array.isArray(value)) {
    fail(`${field} must be an array of strings.`);
  }
  const out: string[] = [];
  value.forEach((item, index) => {
    if (typeof item !== "string" || !item.trim()) {
      fail(`${field}[${index}] must be a non-empty string.`);
    }
    const trimmed = item.trim();
    if (!out.includes(trimmed)) out.push(trimmed);
  });
  return out;
};

const readEntityList = (
  value: unknown,
  field: string,
): string[] | undefined => {
  if (value === undefined || value === null) return undefined;
  if (typeof value === "string") {
    const single = readOptionalString(value, field);
    return single ? [single] : [];
  }
  return readStringArray(value, field);
};

const normalizeAreas = (value: unknown): ArcusAreas => {
  if (value === undefined || value === null) {
    return { include: [], exclude: [], order: [] };
  }
  if (Array.isArray(value)) {
    return {
      include: readStringArray(value, "areas"),
      exclude: [],
      order: [],
    };
  }
  if (!isRecord(value)) {
    fail(
      "areas must be an array of area IDs or an object with include, exclude, and order.",
    );
  }
  return {
    include: readStringArray(value.include ?? [], "areas.include"),
    exclude: readStringArray(value.exclude ?? [], "areas.exclude"),
    order: readStringArray(value.order ?? [], "areas.order"),
  };
};

const normalizeStringSection = <T extends object>(
  value: unknown,
  field: string,
  keys: readonly string[],
): T | undefined => {
  if (value === undefined || value === null) return undefined;
  if (!isRecord(value)) fail(`${field} must be an object.`);
  const out: Record<string, string> = {};
  for (const key of keys) {
    const item = readOptionalString(value[key], `${field}.${key}`);
    if (item !== undefined) out[key] = item;
  }
  return Object.keys(out).length ? (out as unknown as T) : undefined;
};

const normalizePrice = (value: unknown): PriceConfig | undefined => {
  return normalizeStringSection<PriceConfig>(value, "price", PRICE_KEYS);
};

const normalizeSolar = (value: unknown): SolarConfig | undefined => {
  return normalizeStringSection<SolarConfig>(value, "solar", SOLAR_KEYS);
};

const normalizePrayers = (value: unknown): PrayersConfig | undefined => {
  return normalizeStringSection<PrayersConfig>(value, "prayers", PRAYERS_KEYS);
};

const normalizeWater = (value: unknown): WaterConfig | undefined => {
  return normalizeStringSection<WaterConfig>(value, "water", WATER_KEYS);
};

const normalizeNetwork = (value: unknown): NetworkConfig | undefined => {
  return normalizeStringSection<NetworkConfig>(value, "network", NETWORK_KEYS);
};

const normalizeEconomy = (value: unknown): EconomyConfig | undefined => {
  return normalizeStringSection<EconomyConfig>(value, "economy", ECONOMY_KEYS);
};

const normalizeVentilation = (
  value: unknown,
): VentilationConfig | undefined => {
  return normalizeStringSection<VentilationConfig>(
    value,
    "ventilation",
    VENTILATION_KEYS,
  );
};

const normalizeSecurity = (value: unknown): SecurityConfig | undefined => {
  if (value === undefined || value === null) return undefined;
  if (!isRecord(value)) fail("security must be an object.");
  const out: SecurityConfig = {};
  const windowAlert = readOptionalString(
    value.windowAlert,
    "security.windowAlert",
  );
  const windows = readOptionalString(value.windows, "security.windows");
  const alarm = readOptionalString(value.alarm, "security.alarm");
  if (windowAlert !== undefined) out.windowAlert = windowAlert;
  if (windows !== undefined) out.windows = windows;
  if (alarm !== undefined) out.alarm = alarm;
  if (value.leaks !== undefined && value.leaks !== null) {
    out.leaks = readStringArray(value.leaks, "security.leaks");
  }
  if (value.batteries !== undefined && value.batteries !== null) {
    out.batteries = readStringArray(value.batteries, "security.batteries");
  }
  if (value.locks !== undefined && value.locks !== null) {
    out.locks = readStringArray(value.locks, "security.locks");
  }
  return Object.keys(out).length ? out : undefined;
};

const normalizeHeating = (value: unknown): HeatingConfig | undefined => {
  if (value === undefined || value === null) return undefined;
  if (!isRecord(value)) fail("heating must be an object.");
  const out: HeatingConfig = {};
  if (value.include !== undefined && value.include !== null) {
    out.include = readStringArray(value.include, "heating.include");
  }
  if (value.exclude !== undefined && value.exclude !== null) {
    out.exclude = readStringArray(value.exclude, "heating.exclude");
  }
  if (value.reserve !== undefined && value.reserve !== null) {
    out.reserve = readStringArray(value.reserve, "heating.reserve");
  }
  return Object.keys(out).length ? out : undefined;
};

const ENERGY_EV_KEYS = [
  "name",
  "plugged",
  "power",
  "session",
  "total",
  "soc",
] as const;

const assignIfDefined = <T extends object>(
  target: T,
  key: keyof T,
  value: unknown,
): void => {
  if (value === undefined || value === null) return;
  (target as Record<keyof T, unknown>)[key] = value;
};

const normalizeEv = (value: unknown): EnergyEvConfig | undefined => {
  if (!isRecord(value)) fail("energy.ev must be an object.");
  const ev: EnergyEvConfig = {};
  for (const key of ENERGY_EV_KEYS) {
    assignIfDefined(
      ev,
      key,
      readOptionalString(value[key], `energy.ev.${key}`),
    );
  }
  return Object.keys(ev).length ? ev : undefined;
};

const normalizeAppliance = (
  item: unknown,
  index: number,
): EnergyApplianceConfig => {
  const field = `energy.appliances[${index}]`;
  if (!isRecord(item)) fail(`${field} must be an object.`);
  const name = readOptionalString(item.name, `${field}.name`);
  const entity = readOptionalString(item.entity, `${field}.entity`);
  if (!name) fail(`${field}.name is required.`);
  if (!entity) fail(`${field}.entity is required.`);
  const appliance: EnergyApplianceConfig = { name, entity };
  assignIfDefined(
    appliance,
    "icon",
    readOptionalString(item.icon, `${field}.icon`),
  );
  return appliance;
};

const normalizeAppliances = (
  value: unknown,
): EnergyApplianceConfig[] | undefined => {
  if (!Array.isArray(value)) fail("energy.appliances must be an array.");
  const appliances = value.map(normalizeAppliance);
  return appliances.length ? appliances : undefined;
};

const normalizeEnergy = (value: unknown): EnergyConfig | undefined => {
  if (value === undefined || value === null) return undefined;
  if (!isRecord(value)) fail("energy must be an object.");
  const out: EnergyConfig = {};
  assignIfDefined(
    out,
    "standby",
    readOptionalString(value.standby, "energy.standby"),
  );
  if (value.ev !== undefined && value.ev !== null) {
    out.ev = normalizeEv(value.ev);
  }
  if (value.appliances !== undefined && value.appliances !== null) {
    out.appliances = normalizeAppliances(value.appliances);
  }
  return Object.keys(out).length ? out : undefined;
};

const normalizeUnits = (value: unknown): UnitsConfig | undefined => {
  if (value === undefined || value === null) return undefined;
  if (!isRecord(value)) fail("units must be an object.");
  const out: UnitsConfig = {};
  const currency = readOptionalString(value.currency, "units.currency");
  const priceUnit = readOptionalString(value.price_unit, "units.price_unit");
  const water = readOptionalString(value.water, "units.water");
  if (currency !== undefined) out.currency = currency;
  if (priceUnit !== undefined) out.price_unit = priceUnit;
  if (water !== undefined) out.water = water;
  if (value.temperature !== undefined && value.temperature !== null) {
    out.temperature = readEnum<TemperatureUnit>(
      value.temperature,
      "units.temperature",
      TEMPERATURE_UNITS,
      "°C",
    );
  }
  return Object.keys(out).length ? out : undefined;
};

const VITAL_STRING_KEYS = [
  "label",
  "entity",
  "unit",
  "route",
  "color",
] as const;

const normalizeVitalDecimals = (
  value: unknown,
  field: string,
): number | undefined => {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== "number" || !Number.isFinite(value)) {
    fail(`${field}.decimals must be a number.`);
  }
  return Math.max(0, Math.trunc(value));
};

const normalizeVital = (item: unknown, index: number): VitalItemConfig => {
  const field = `vitals[${index}]`;
  if (typeof item === "string") {
    return readEnum<VitalPresetKey>(item, field, VITAL_PRESET_KEYS, "indoor");
  }
  if (!isRecord(item)) {
    fail(`${field} must be a preset key or a custom vital object.`);
  }

  const vital: CustomVitalConfig = {};
  if (item.key !== undefined && item.key !== null) {
    vital.key = readEnum<VitalPresetKey>(
      item.key,
      `${field}.key`,
      VITAL_PRESET_KEYS,
      "indoor",
    );
  }
  for (const key of VITAL_STRING_KEYS) {
    assignIfDefined(
      vital,
      key,
      readOptionalString(item[key], `${field}.${key}`),
    );
  }
  assignIfDefined(
    vital,
    "decimals",
    normalizeVitalDecimals(item.decimals, field),
  );

  if (!vital.key && !vital.entity) {
    fail(`${field} requires either a preset key or an entity.`);
  }
  return vital;
};

const normalizeVitals = (value: unknown): VitalItemConfig[] | undefined => {
  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value)) fail("vitals must be an array.");
  return value.map(normalizeVital);
};

const normalizeChapterOrder = (value: unknown): ChapterKey[] | undefined => {
  if (value === undefined || value === null) return undefined;
  if (!Array.isArray(value)) fail("chapter_order must be an array.");
  const out: ChapterKey[] = [];
  value.forEach((item, index) => {
    const key = readEnum<ChapterKey>(
      item,
      `chapter_order[${index}]`,
      CHAPTER_KEYS,
      "energi",
    );
    if (!out.includes(key)) out.push(key);
  });
  return out;
};

const normalizeQuickActions = (value: unknown): QuickActionConfig[] => {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) fail("quick_actions must be an array.");
  return value.map((item, index) => {
    const field = `quick_actions[${index}]`;
    if (!isRecord(item)) fail(`${field} must be an object.`);
    if (typeof item.label !== "string" || !item.label.trim()) {
      fail(`${field}.label is required.`);
    }
    if (!isRecord(item.action)) {
      fail(`${field}.action is required and must be an action object.`);
    }
    const action = item.action;
    const out: QuickActionConfig = {
      label: item.label.trim(),
      action: { ...action },
    };
    const icon = readOptionalString(item.icon, `${field}.icon`);
    const entity = readOptionalString(item.entity, `${field}.entity`);
    if (icon !== undefined) out.icon = icon;
    if (entity !== undefined) out.entity = entity;
    return out;
  });
};

const normalizeOpenings = (
  value: unknown,
  field: string,
): OpeningOverrideConfig[] => {
  if (!Array.isArray(value)) {
    fail(`${field} must be an array of entity IDs or opening objects.`);
  }
  return value.map((item, index) => {
    if (typeof item === "string") {
      const id = readOptionalString(item, `${field}[${index}]`);
      if (!id) fail(`${field}[${index}] must be a non-empty entity ID.`);
      return { id };
    }
    if (!isRecord(item)) {
      fail(`${field}[${index}] must be an entity ID or an opening object.`);
    }
    const id = readOptionalString(item.id, `${field}[${index}].id`);
    if (!id) fail(`${field}[${index}].id is required.`);
    const opening: OpeningOverrideConfig = { id };
    const name = readOptionalString(item.name, `${field}[${index}].name`);
    const kind = readOptionalString(item.kind, `${field}[${index}].kind`);
    if (name !== undefined) opening.name = name;
    if (kind !== undefined) opening.kind = kind;
    return opening;
  });
};

const assignRoomEntities = (
  room: RoomOverrideConfig,
  rawRoom: Record<string, unknown>,
  field: string,
): void => {
  for (const key of ROOM_ENTITY_KEYS) {
    assignIfDefined(
      room,
      key,
      readOptionalString(rawRoom[key], `${field}.${key}`),
    );
  }
};

const assignRoomIdentity = (
  room: RoomOverrideConfig,
  rawRoom: Record<string, unknown>,
  field: string,
): void => {
  assignIfDefined(
    room,
    "name",
    readOptionalString(rawRoom.name, `${field}.name`),
  );
  assignIfDefined(
    room,
    "tint",
    readOptionalString(rawRoom.tint, `${field}.tint`),
  );
  assignIfDefined(
    room,
    "icon",
    readOptionalString(rawRoom.icon, `${field}.icon`),
  );
  if (rawRoom.kind !== undefined && rawRoom.kind !== null) {
    room.kind = readEnum<RoomKind>(
      rawRoom.kind,
      `${field}.kind`,
      ROOM_KINDS,
      "indoor",
    );
  }
  if (rawRoom.wide !== undefined && rawRoom.wide !== null) {
    room.wide = readBoolean(rawRoom.wide, `${field}.wide`, false);
  }
};

const assignRoomLists = (
  room: RoomOverrideConfig,
  rawRoom: Record<string, unknown>,
  field: string,
): void => {
  if (rawRoom.lights !== undefined && rawRoom.lights !== null) {
    room.lights = readEntityList(rawRoom.lights, `${field}.lights`) ?? [];
  }
  if (rawRoom.covers !== undefined && rawRoom.covers !== null) {
    room.covers = readEntityList(rawRoom.covers, `${field}.covers`) ?? [];
  }
  if (rawRoom.openings !== undefined && rawRoom.openings !== null) {
    room.openings = normalizeOpenings(rawRoom.openings, `${field}.openings`);
  }
};

const normalizeRoomOverride = (
  rawRoom: Record<string, unknown>,
  field: string,
): RoomOverrideConfig => {
  const room: RoomOverrideConfig = {};
  assignRoomEntities(room, rawRoom, field);
  assignRoomIdentity(room, rawRoom, field);
  assignRoomLists(room, rawRoom, field);
  return room;
};

const normalizeRooms = (value: unknown): RoomsConfig => {
  if (value === undefined || value === null) return {};
  if (!isRecord(value)) fail("rooms must be an object keyed by area ID.");
  const out: RoomsConfig = {};
  for (const [areaId, rawRoom] of Object.entries(value)) {
    if (!areaId.trim()) fail("rooms keys must be area IDs.");
    const field = `rooms.${areaId}`;
    if (!isRecord(rawRoom)) fail(`${field} must be an object.`);
    out[areaId] = normalizeRoomOverride(rawRoom, field);
  }
  return out;
};

const normalizeChapters = (value: unknown): ChaptersConfig => {
  if (value === undefined || value === null) return {};
  if (!isRecord(value))
    fail("chapters must be an object keyed by chapter name.");
  const out: ChaptersConfig = {};
  for (const [key, enabled] of Object.entries(value)) {
    if (!CHAPTER_KEYS.includes(key as ChapterKey)) {
      fail(
        `chapters.${key} is not a known chapter (${CHAPTER_KEYS.join(", ")}).`,
      );
    }
    if (typeof enabled !== "boolean") {
      fail(`chapters.${key} must be true or false.`);
    }
    out[key as ChapterKey] = enabled;
  }
  return out;
};

/**
 * Validate and normalize a YAML/card config.
 *
 * Throws an `Error` whose message starts with `Arcus:` when a field has the
 * wrong shape. Unknown top-level keys are ignored so the config can grow
 * without breaking older builds.
 */
export const normalizeConfig = (input: unknown): ArcusConfig => {
  const raw: unknown = input === undefined || input === null ? {} : input;
  if (!isRecord(raw)) fail("configuration must be an object.");

  const config: ArcusConfig = {
    type: readString(raw.type, "type", DEFAULT_CONFIG.type),
    title: readString(raw.title, "title", DEFAULT_CONFIG.title),
    subtitle: readString(raw.subtitle, "subtitle", DEFAULT_CONFIG.subtitle),
    language: readEnum<LanguageSetting>(
      raw.language,
      "language",
      LANGUAGE_SETTINGS,
      DEFAULT_CONFIG.language,
    ),
    appearance: readEnum<AppearanceSetting>(
      raw.appearance,
      "appearance",
      APPEARANCE_SETTINGS,
      DEFAULT_CONFIG.appearance,
    ),
    atmosphere: readEnum<AtmosphereSetting>(
      raw.atmosphere,
      "atmosphere",
      ATMOSPHERE_SETTINGS,
      DEFAULT_CONFIG.atmosphere,
    ),
    density: readEnum<DensitySetting>(
      raw.density,
      "density",
      DENSITY_SETTINGS,
      DEFAULT_CONFIG.density,
    ),
    text_scale: readEnum<TextScaleSetting>(
      raw.text_scale,
      "text_scale",
      TEXT_SCALE_SETTINGS,
      DEFAULT_CONFIG.text_scale,
    ),
    areas: normalizeAreas(raw.areas),
    quick_actions: normalizeQuickActions(raw.quick_actions),
    rooms: normalizeRooms(raw.rooms),
    chapters: normalizeChapters(raw.chapters),
    show_weather_forecast: readBoolean(
      raw.show_weather_forecast,
      "show_weather_forecast",
      DEFAULT_CONFIG.show_weather_forecast,
    ),
  };

  const optional: Array<
    [
      keyof Pick<
        ArcusConfig,
        | "auto_discover"
        | "group_by_floor"
        | "person"
        | "units"
        | "vitals"
        | "chapter_order"
        | "weather"
        | "price"
        | "energy"
        | "solar"
        | "prayers"
        | "water"
        | "network"
        | "economy"
        | "ventilation"
        | "heating"
        | "security"
      >,
      unknown,
      (value: unknown) => unknown,
    ]
  > = [
    [
      "auto_discover",
      raw.auto_discover,
      (value) =>
        value === undefined || value === null
          ? undefined
          : readBoolean(value, "auto_discover", true),
    ],
    [
      "group_by_floor",
      raw.group_by_floor,
      (value) =>
        value === undefined || value === null
          ? undefined
          : readBoolean(value, "group_by_floor", false),
    ],
    ["person", raw.person, (value) => readOptionalString(value, "person")],
    ["units", raw.units, normalizeUnits],
    ["vitals", raw.vitals, normalizeVitals],
    ["chapter_order", raw.chapter_order, normalizeChapterOrder],
    ["weather", raw.weather, (value) => readOptionalString(value, "weather")],
    ["price", raw.price, normalizePrice],
    ["energy", raw.energy, normalizeEnergy],
    ["solar", raw.solar, normalizeSolar],
    ["prayers", raw.prayers, normalizePrayers],
    ["water", raw.water, normalizeWater],
    ["network", raw.network, normalizeNetwork],
    ["economy", raw.economy, normalizeEconomy],
    ["ventilation", raw.ventilation, normalizeVentilation],
    ["heating", raw.heating, normalizeHeating],
    ["security", raw.security, normalizeSecurity],
  ];

  for (const [key, value, normalize] of optional) {
    const normalized = normalize(value);
    if (normalized !== undefined) {
      (config as unknown as Record<string, unknown>)[key] = normalized;
    }
  }

  return config;
};

/**
 * Assert that a value is a structurally valid Arcus config. Stays a
 * declaration: assertion signatures cannot be attached to arrow functions
 * (TS2775).
 */
export function validateConfig(
  input: unknown,
): asserts input is ArcusConfigInput {
  normalizeConfig(input);
}

const stableValue = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(stableValue);
  if (isRecord(value)) {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value).sort()) {
      if (value[key] !== undefined) out[key] = stableValue(value[key]);
    }
    return out;
  }
  return value;
};

/**
 * A deterministic signature of the normalized config. Used by the card to
 * decide whether a `hass` update requires a full rebuild.
 */
export const configSignature = (config: ArcusConfig): string => {
  return JSON.stringify(stableValue(config));
};
