import { definePlugin, PluginKind, type Subject, type SubjectBackend, type SubjectListParams, type SubjectStatus } from "@launchapp-dev/animus-plugin-sdk";

const NAME = "animus-subject-openmeteo-air-quality";
const VERSION = "0.1.0";
const SUBJECT_KIND = "openmeteo.air_quality";
const DEFAULT_API_URL = "https://air-quality-api.open-meteo.com/v1";
const DEFAULT_LATITUDE = 40.7128;
const DEFAULT_LONGITUDE = -74.006;
const DEFAULT_LOCATION_NAME = "New York City";
const DEFAULT_TIMEZONE = "UTC";
const DEFAULT_HOURLY = "pm10,pm2_5,carbon_monoxide,nitrogen_dioxide,ozone,us_aqi";

interface Config {
  apiUrl: string;
  latitude: number;
  longitude: number;
  locationName: string;
  timezone: string;
  hourly: string;
  forecastDays: number;
  localQuery?: string;
  minUsAqi?: number;
  limit: number;
}

interface OpenMeteoAirQualityResponse {
  latitude?: number;
  longitude?: number;
  elevation?: number;
  timezone?: string;
  timezone_abbreviation?: string;
  utc_offset_seconds?: number;
  hourly_units?: Record<string, string>;
  hourly?: {
    time?: string[];
    pm10?: number[];
    pm2_5?: number[];
    carbon_monoxide?: number[];
    nitrogen_dioxide?: number[];
    ozone?: number[];
    us_aqi?: number[];
  };
}

interface AirQualityRecord {
  time: string;
  latitude: number;
  longitude: number;
  elevation?: number;
  timezone?: string;
  timezone_abbreviation?: string;
  pm10?: number;
  pm2_5?: number;
  carbon_monoxide?: number;
  nitrogen_dioxide?: number;
  ozone?: number;
  us_aqi?: number;
  units: Record<string, string>;
}

function optionalEnv(name: string): string | undefined {
  const raw = process.env[name]?.trim();
  return raw === "" ? undefined : raw;
}

function readNumber(raw: string | undefined, fallback: number): number {
  if (!raw) return fallback;
  const value = Number.parseFloat(raw);
  return Number.isFinite(value) ? value : fallback;
}

function normalizeBaseUrl(raw: string | undefined, fallback: string): string {
  return (raw ?? fallback).replace(/\/+$/, "");
}

function readPositiveInt(raw: string | undefined, fallback: number, max: number): number {
  if (!raw) return fallback;
  const value = Number.parseInt(raw, 10);
  if (!Number.isFinite(value) || value < 1) return fallback;
  return Math.min(value, max);
}

function listLimit(params: SubjectListParams, fallback: number): number {
  const value = params.limit;
  if (!Number.isFinite(value) || value === undefined || value < 1) return fallback;
  return Math.min(Math.trunc(value), fallback);
}

function readConfig(): Config {
  return {
    apiUrl: normalizeBaseUrl(optionalEnv("OPENMETEO_AIR_QUALITY_API_URL"), DEFAULT_API_URL),
    latitude: readNumber(optionalEnv("OPENMETEO_AIR_QUALITY_LATITUDE"), DEFAULT_LATITUDE),
    longitude: readNumber(optionalEnv("OPENMETEO_AIR_QUALITY_LONGITUDE"), DEFAULT_LONGITUDE),
    locationName: optionalEnv("OPENMETEO_AIR_QUALITY_LOCATION_NAME") ?? DEFAULT_LOCATION_NAME,
    timezone: optionalEnv("OPENMETEO_AIR_QUALITY_TIMEZONE") ?? DEFAULT_TIMEZONE,
    hourly: optionalEnv("OPENMETEO_AIR_QUALITY_HOURLY") ?? DEFAULT_HOURLY,
    forecastDays: readPositiveInt(optionalEnv("OPENMETEO_AIR_QUALITY_FORECAST_DAYS"), 1, 7),
    localQuery: optionalEnv("OPENMETEO_AIR_QUALITY_LOCAL_QUERY"),
    minUsAqi: optionalEnv("OPENMETEO_AIR_QUALITY_MIN_US_AQI") ? readNumber(optionalEnv("OPENMETEO_AIR_QUALITY_MIN_US_AQI"), 0) : undefined,
    limit: readPositiveInt(optionalEnv("OPENMETEO_AIR_QUALITY_LIMIT"), 24, 168),
  };
}

function encodePart(value: string): string {
  return encodeURIComponent(value);
}

function decodePart(value: string): string {
  return decodeURIComponent(value);
}

function coordinateKey(latitude: number, longitude: number): string {
  return `${latitude.toFixed(4)},${longitude.toFixed(4)}`;
}

function openMeteoAirQualitySubjectId(record: AirQualityRecord): string {
  return `${SUBJECT_KIND}:${encodePart(coordinateKey(record.latitude, record.longitude))}:${encodePart(record.time)}`;
}

function parseOpenMeteoAirQualitySubjectId(id: string): { coordinate: string; time: string } {
  const raw = id.startsWith(`${SUBJECT_KIND}:`) ? id.slice(`${SUBJECT_KIND}:`.length) : id;
  const [coordinatePart, timePart] = raw.split(":");
  const coordinate = decodePart(coordinatePart ?? "").trim();
  const time = decodePart(timePart ?? "").trim();
  if (!coordinate || !time) throw new Error(`expected id '${SUBJECT_KIND}:<latitude,longitude>:<time>', got '${id}'`);
  return { coordinate, time };
}

function normalized(value: string | undefined): string | undefined {
  const trimmed = value?.trim();
  if (!trimmed) return undefined;
  return trimmed.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

function nativeStatus(record: AirQualityRecord): string {
  const aqi = record.us_aqi;
  if (aqi === undefined) return "unknown";
  if (aqi <= 50) return "good";
  if (aqi <= 100) return "moderate";
  if (aqi <= 150) return "unhealthy-sensitive";
  if (aqi <= 200) return "unhealthy";
  if (aqi <= 300) return "very-unhealthy";
  return "hazardous";
}

function statusFromRecord(record: AirQualityRecord): SubjectStatus {
  const status = nativeStatus(record);
  if (status === "unhealthy" || status === "very-unhealthy" || status === "hazardous") return "blocked";
  if (status === "unhealthy-sensitive" || status === "moderate") return "in-progress";
  return "ready";
}

function priorityFromRecord(record: AirQualityRecord): number {
  const status = nativeStatus(record);
  if (status === "hazardous" || status === "very-unhealthy" || status === "unhealthy") return 1;
  if (status === "unhealthy-sensitive" || status === "moderate") return 2;
  return 3;
}

function labelsFromRecord(config: Config, record: AirQualityRecord): string[] {
  const labels = new Set<string>(["open-meteo", "air-quality", `location:${normalized(config.locationName) ?? "unknown"}`, `timezone:${normalized(config.timezone) ?? "utc"}`, nativeStatus(record)]);
  labels.add(`us_aqi:${record.us_aqi ?? "unknown"}`);
  labels.add(`coordinate:${coordinateKey(record.latitude, record.longitude)}`);
  labels.add(`date:${record.time.slice(0, 10)}`);
  return [...labels];
}

function subjectFromRecord(config: Config, record: AirQualityRecord, fetchedAt = new Date().toISOString()): Subject {
  const aqi = record.us_aqi ?? 0;
  const timestamp = record.time.length === 16 ? `${record.time}:00.000Z` : fetchedAt;
  return {
    id: openMeteoAirQualitySubjectId(record),
    kind: SUBJECT_KIND,
    title: `${config.locationName} air quality ${record.time}`,
    description: `US AQI ${aqi}; PM2.5 ${record.pm2_5 ?? "n/a"}; PM10 ${record.pm10 ?? "n/a"}`,
    status: statusFromRecord(record),
    created_at: timestamp,
    updated_at: fetchedAt,
    labels: labelsFromRecord(config, record),
    assignee: config.locationName,
    url: "https://open-meteo.com/en/docs/air-quality-api",
    native_status: nativeStatus(record),
    priority: priorityFromRecord(record),
    custom: {
      time: record.time,
      location_name: config.locationName,
      latitude: record.latitude,
      longitude: record.longitude,
      elevation: record.elevation,
      timezone: record.timezone,
      timezone_abbreviation: record.timezone_abbreviation,
      pm10: record.pm10,
      pm2_5: record.pm2_5,
      carbon_monoxide: record.carbon_monoxide,
      nitrogen_dioxide: record.nitrogen_dioxide,
      ozone: record.ozone,
      us_aqi: record.us_aqi,
      units: record.units,
      raw: record,
    },
  };
}

function recordsFromResponse(response: OpenMeteoAirQualityResponse): AirQualityRecord[] {
  const times = response.hourly?.time ?? [];
  return times.map((time, index) => ({
    time,
    latitude: response.latitude ?? 0,
    longitude: response.longitude ?? 0,
    elevation: response.elevation,
    timezone: response.timezone,
    timezone_abbreviation: response.timezone_abbreviation,
    pm10: response.hourly?.pm10?.[index],
    pm2_5: response.hourly?.pm2_5?.[index],
    carbon_monoxide: response.hourly?.carbon_monoxide?.[index],
    nitrogen_dioxide: response.hourly?.nitrogen_dioxide?.[index],
    ozone: response.hourly?.ozone?.[index],
    us_aqi: response.hourly?.us_aqi?.[index],
    units: response.hourly_units ?? {},
  }));
}

function matchesConfiguredFilters(config: Config, record: AirQualityRecord): boolean {
  if (!record.time) return false;
  if (config.minUsAqi !== undefined && (record.us_aqi ?? 0) < config.minUsAqi) return false;
  if (!config.localQuery) return true;
  const needle = config.localQuery.toLowerCase();
  const haystack = [config.locationName, record.time, record.timezone, record.timezone_abbreviation, nativeStatus(record), record.us_aqi, record.pm10, record.pm2_5].filter((value) => value !== undefined).join(" ").toLowerCase();
  return haystack.includes(needle);
}

function matchesFilters(config: Config, record: AirQualityRecord, params: SubjectListParams): boolean {
  if (!matchesConfiguredFilters(config, record)) return false;
  const subject = subjectFromRecord(config, record);
  if (params.status && params.status.length > 0 && !params.status.includes(subject.status)) return false;
  if (params.assignee && params.assignee.length > 0 && (!subject.assignee || !params.assignee.includes(subject.assignee))) return false;
  const labels = new Set(subject.labels ?? []);
  if (params.labels_all && !params.labels_all.every((labelName) => labels.has(labelName))) return false;
  if (params.labels_any && params.labels_any.length > 0 && !params.labels_any.some((labelName) => labels.has(labelName))) return false;
  if (params.updated_since && new Date(subject.updated_at) < new Date(params.updated_since)) return false;
  return true;
}

class OpenMeteoAirQualityClient {
  constructor(private readonly config: Config) {}

  async requestJson<T>(path: string, query: Record<string, string | number | undefined> = {}): Promise<T> {
    const url = new URL(`${this.config.apiUrl}${path}`);
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined) url.searchParams.set(key, String(value));
    }
    const response = await fetch(url, {
      headers: {
        Accept: "application/json",
        "User-Agent": `${NAME}/${VERSION} (https://github.com/launchapp-dev/${NAME}; mailto:opensource@launchapp.dev)`,
      },
    });
    const text = await response.text();
    if (!response.ok) throw new Error(`Open-Meteo Air Quality API ${response.status} ${response.statusText}: ${text.slice(0, 500)}`);
    return JSON.parse(text) as T;
  }

  async list(): Promise<AirQualityRecord[]> {
    const response = await this.requestJson<OpenMeteoAirQualityResponse>("/air-quality", {
      latitude: this.config.latitude,
      longitude: this.config.longitude,
      hourly: this.config.hourly,
      timezone: this.config.timezone,
      forecast_days: this.config.forecastDays,
    });
    return recordsFromResponse(response).slice(0, this.config.limit);
  }

  async get(time: string): Promise<AirQualityRecord> {
    const date = time.slice(0, 10);
    const response = await this.requestJson<OpenMeteoAirQualityResponse>("/air-quality", {
      latitude: this.config.latitude,
      longitude: this.config.longitude,
      hourly: this.config.hourly,
      timezone: this.config.timezone,
      start_date: date,
      end_date: date,
    });
    const record = recordsFromResponse(response).find((candidate) => candidate.time === time);
    if (!record) throw new Error(`Open-Meteo air quality record not found: ${time}`);
    return record;
  }
}

function buildBackend(): SubjectBackend {
  let cached: { client: OpenMeteoAirQualityClient; config: Config } | null = null;
  const runtime = (): { client: OpenMeteoAirQualityClient; config: Config } => {
    if (!cached) {
      const config = readConfig();
      cached = { client: new OpenMeteoAirQualityClient(config), config };
    }
    return cached;
  };
  return {
    async list(params) {
      const { client, config } = runtime();
      const records = await client.list();
      return {
        subjects: records
          .filter((record) => matchesFilters(config, record, params))
          .map((record) => subjectFromRecord(config, record))
          .slice(0, listLimit(params, config.limit)),
        next_cursor: null,
        fetched_at: new Date().toISOString(),
      };
    },
    async get(params) {
      const { client, config } = runtime();
      const parsed = parseOpenMeteoAirQualitySubjectId(params.id);
      return subjectFromRecord(config, await client.get(parsed.time));
    },
    schema() {
      return {
        kinds: [SUBJECT_KIND],
        status_values: ["ready", "in-progress", "blocked", "done", "cancelled"],
        supports_watch: false,
        supports_create: false,
        supports_pagination: false,
        native_status_values: ["good", "moderate", "unhealthy-sensitive", "unhealthy", "very-unhealthy", "hazardous", "unknown"],
        status_dispatch_hints: [
          { native_status: "good", status: "ready" },
          { native_status: "moderate", status: "in-progress" },
          { native_status: "unhealthy-sensitive", status: "in-progress" },
          { native_status: "unhealthy", status: "blocked" },
          { native_status: "very-unhealthy", status: "blocked" },
          { native_status: "hazardous", status: "blocked" },
        ],
        custom_fields: ["time", "location_name", "latitude", "longitude", "elevation", "timezone", "timezone_abbreviation", "pm10", "pm2_5", "carbon_monoxide", "nitrogen_dioxide", "ozone", "us_aqi", "units", "raw"],
      };
    },
    async health() {
      try {
        const { client } = runtime();
        await client.list();
        return { status: "healthy", uptime_ms: null, memory_usage_bytes: null, last_error: null };
      } catch (err) {
        return { status: "unhealthy", uptime_ms: null, memory_usage_bytes: null, last_error: String(err) };
      }
    },
  };
}

export {
  OpenMeteoAirQualityClient,
  coordinateKey,
  labelsFromRecord,
  listLimit,
  matchesConfiguredFilters,
  matchesFilters,
  nativeStatus,
  normalized,
  openMeteoAirQualitySubjectId,
  parseOpenMeteoAirQualitySubjectId,
  priorityFromRecord,
  recordsFromResponse,
  statusFromRecord,
  subjectFromRecord,
};

const plugin = definePlugin({
  kind: PluginKind.SubjectBackend,
  name: NAME,
  version: VERSION,
  description: "Open-Meteo air quality subject backend plugin for Animus",
  subject_kinds: [SUBJECT_KIND],
  env_required: [
    { name: "OPENMETEO_AIR_QUALITY_LATITUDE", description: `Optional WGS84 latitude. Defaults to ${DEFAULT_LATITUDE}.`, required: false },
    { name: "OPENMETEO_AIR_QUALITY_LONGITUDE", description: `Optional WGS84 longitude. Defaults to ${DEFAULT_LONGITUDE}.`, required: false },
    { name: "OPENMETEO_AIR_QUALITY_LOCATION_NAME", description: `Optional display name for the configured coordinate. Defaults to ${DEFAULT_LOCATION_NAME}.`, required: false },
    { name: "OPENMETEO_AIR_QUALITY_TIMEZONE", description: `Optional Open-Meteo timezone. Defaults to ${DEFAULT_TIMEZONE}.`, required: false },
    { name: "OPENMETEO_AIR_QUALITY_HOURLY", description: "Optional comma-separated hourly variables. Defaults to PM, gases, ozone, and US AQI.", required: false },
    { name: "OPENMETEO_AIR_QUALITY_FORECAST_DAYS", description: "Optional forecast days from 1 to 7. Defaults to 1.", required: false },
    { name: "OPENMETEO_AIR_QUALITY_MIN_US_AQI", description: "Optional local minimum US AQI filter after fetch.", required: false },
    { name: "OPENMETEO_AIR_QUALITY_API_URL", description: `Optional API base URL. Defaults to ${DEFAULT_API_URL}.`, required: false },
    { name: "OPENMETEO_AIR_QUALITY_LOCAL_QUERY", description: "Optional local text query applied to hourly records after fetch.", required: false },
    { name: "OPENMETEO_AIR_QUALITY_LIMIT", description: "Optional maximum hourly record count from 1 to 168. Defaults to 24.", required: false },
  ],
  impl: buildBackend(),
});

function isDirectRun(): boolean {
  const entry = process.argv[1] ?? "";
  return entry.endsWith("index.cjs") || entry.endsWith("index.js") || entry.endsWith(NAME);
}

if (isDirectRun()) {
  plugin.run().catch((err) => {
    process.stderr.write(`[${NAME}] fatal: ${String(err)}\n`);
    process.exit(1);
  });
}
