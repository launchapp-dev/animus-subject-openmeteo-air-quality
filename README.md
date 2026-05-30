# animus-subject-openmeteo-air-quality

Animus subject backend for Open-Meteo air quality forecasts.

The plugin queries the Open-Meteo Air Quality API, maps hourly pollutant and US AQI records into Animus subjects, and supports local filtering by status, assignee, labels, update time, minimum US AQI, and text query.

## Configuration

All settings are optional.

| Environment variable | Description |
| --- | --- |
| `OPENMETEO_AIR_QUALITY_LATITUDE` | WGS84 latitude. Defaults to `40.7128`. |
| `OPENMETEO_AIR_QUALITY_LONGITUDE` | WGS84 longitude. Defaults to `-74.006`. |
| `OPENMETEO_AIR_QUALITY_LOCATION_NAME` | Display name for the configured coordinate. Defaults to `New York City`. |
| `OPENMETEO_AIR_QUALITY_TIMEZONE` | Open-Meteo timezone. Defaults to `UTC`. |
| `OPENMETEO_AIR_QUALITY_HOURLY` | Comma-separated hourly variables. |
| `OPENMETEO_AIR_QUALITY_FORECAST_DAYS` | Forecast days, 1-7. Defaults to `1`. |
| `OPENMETEO_AIR_QUALITY_MIN_US_AQI` | Local minimum US AQI filter after fetch. |
| `OPENMETEO_AIR_QUALITY_API_URL` | API base URL. Defaults to `https://air-quality-api.open-meteo.com/v1`. |
| `OPENMETEO_AIR_QUALITY_LOCAL_QUERY` | Local text query applied after fetch. |
| `OPENMETEO_AIR_QUALITY_LIMIT` | Maximum hourly records to fetch, 1-168. Defaults to `24`. |

## Development

```bash
npm ci
npm run typecheck
npm test
npm run build
npm run manifest
```

## Install

```bash
animus plugin install launchapp-dev/animus-subject-openmeteo-air-quality
```
