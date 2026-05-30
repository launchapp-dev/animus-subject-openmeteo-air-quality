import { describe, expect, it } from "vitest";
import {
  coordinateKey,
  labelsFromRecord,
  listLimit,
  matchesConfiguredFilters,
  matchesFilters,
  nativeStatus,
  openMeteoAirQualitySubjectId,
  parseOpenMeteoAirQualitySubjectId,
  priorityFromRecord,
  recordsFromResponse,
  subjectFromRecord,
} from "./index";

const config = {
  apiUrl: "https://air-quality-api.open-meteo.com/v1",
  latitude: 40.7128,
  longitude: -74.006,
  locationName: "New York City",
  timezone: "UTC",
  hourly: "pm10,pm2_5,carbon_monoxide,nitrogen_dioxide,ozone,us_aqi",
  forecastDays: 1,
  limit: 24,
};

const record = {
  time: "2026-05-30T00:00",
  latitude: 40.7,
  longitude: -74,
  elevation: 32,
  timezone: "GMT",
  timezone_abbreviation: "GMT",
  pm10: 7,
  pm2_5: 6.7,
  carbon_monoxide: 163,
  nitrogen_dioxide: 27,
  ozone: 66,
  us_aqi: 45,
  units: { us_aqi: "USAQI", pm2_5: "ug/m3" },
};

describe("Open-Meteo air quality helpers", () => {
  it("builds ids and records from API responses", () => {
    expect(coordinateKey(40.7, -74)).toBe("40.7000,-74.0000");
    expect(openMeteoAirQualitySubjectId(record)).toBe("openmeteo.air_quality:40.7000%2C-74.0000:2026-05-30T00%3A00");
    expect(parseOpenMeteoAirQualitySubjectId("openmeteo.air_quality:40.7000%2C-74.0000:2026-05-30T00%3A00")).toEqual({ coordinate: "40.7000,-74.0000", time: "2026-05-30T00:00" });
    expect(recordsFromResponse({ latitude: 40.7, longitude: -74, hourly_units: { us_aqi: "USAQI" }, hourly: { time: ["2026-05-30T00:00"], us_aqi: [45] } })).toEqual([
      expect.objectContaining({ time: "2026-05-30T00:00", us_aqi: 45 }),
    ]);
  });

  it("maps records to subjects", () => {
    const subject = subjectFromRecord(config, record, "2026-05-30T00:00:00.000Z");
    expect(subject.id).toBe("openmeteo.air_quality:40.7000%2C-74.0000:2026-05-30T00%3A00");
    expect(subject.kind).toBe("openmeteo.air_quality");
    expect(subject.title).toBe("New York City air quality 2026-05-30T00:00");
    expect(subject.status).toBe("ready");
    expect(subject.native_status).toBe("good");
    expect(subject.priority).toBe(3);
    expect(subject.custom?.us_aqi).toBe(45);
  });

  it("maps AQI status and priority", () => {
    expect(nativeStatus(record)).toBe("good");
    expect(nativeStatus({ ...record, us_aqi: 75 })).toBe("moderate");
    expect(nativeStatus({ ...record, us_aqi: 125 })).toBe("unhealthy-sensitive");
    expect(nativeStatus({ ...record, us_aqi: 175 })).toBe("unhealthy");
    expect(priorityFromRecord({ ...record, us_aqi: 175 })).toBe(1);
  });

  it("labels and filters records", () => {
    expect(labelsFromRecord(config, record)).toContain("location:new-york-city");
    expect(matchesConfiguredFilters({ ...config, minUsAqi: 40, localQuery: "good" }, record)).toBe(true);
    expect(matchesConfiguredFilters({ ...config, minUsAqi: 50 }, record)).toBe(false);
    expect(matchesFilters(config, record, { labels_all: ["open-meteo", "air-quality", "good"] })).toBe(true);
    expect(matchesFilters(config, record, { assignee: ["Other"] })).toBe(false);
    expect(listLimit({ limit: 2 }, 24)).toBe(2);
    expect(listLimit({ limit: 500 }, 24)).toBe(24);
  });
});
