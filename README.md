# Tide Monitor

Tide Monitor tracks water levels, tide predictions, and local flooding. Its Water Log pairs field observations with gauge readings so you can see where the water was when you took a photo or wrote a note.

[![Tide Monitor in Portland, Maine. Overview charts observed and predicted water levels, Spacial View shows the Earth, Moon, and Sun, History plots annual levels, and a Water Log entry pairs a photo with a gauge reading.](public/feature-preview.webp)](public/feature-preview.webp)

The preview uses NOAA station 8418150 in Portland, Maine. The example Water Log entry includes a [NOAA station photo](https://cdn.tidesandcurrents.noaa.gov/assets/stationphotos/8418150A.jpg).

On first use, search by waterway, city, or station ID to choose a NOAA water-level or tide-prediction station, an NWS river gauge, or a USGS gauge. Tide Monitor remembers the choice for your account across visits. Use the station picker to change locations.

For a multi-station location, choose **Configure station group** during setup. Give it a name and choose the NWS primary gauge (MHHW), USGS upstream gauge, NOAA reference gauge (NAVD88), NOAA tide prediction station, and airport weather station. Save the group to make it your active location. To change a source later, open **Settings → Edit station group**. Each account stores its own choices. Water Log entries and flood thresholds stay with the primary gauge when you edit companion stations.

- **Overview** shows recent readings, tide times, advisories, and forecasts where available. In **Site outlook**, expand **Water level change since yesterday** to compare readings at the same local time. Where NOAA predictions are available, see how the predicted tide and the remaining difference changed at the same gauge. Open **Recent NWS weather statements** for local notices issued in the past 48 hours, including cancellations.
- **History** charts monthly and annual water levels and lets you export station data as CSV.
- **Water Log** saves readings with optional notes, a photo, and flooding details. Hover over or tap a log marker on a water-level chart to open the entry.
- **Spacial View** shows how the Moon and Sun influence tides. Rotate the globe or advance the clock to compare their positions with station observations and predictions.

**TV mode** expands the active tab. Use the view selector to switch tabs, or bookmark `/#tv`, `/#tv/history`, `/#tv/water-log`, or `/#tv/spacial`. For Discord alerts, view or edit your channel webhook under **Settings → Discord notifications**. Use **View advisory → Clear advisory** to dismiss the current advisory for your account.

The primary account can set **Settings → Keep downloaded water-level history** to 1, 3, or 6 months, 1 or 5 years, or **All history** (the default). Shortening the period removes older downloaded history across stations and reclaims database space. Water Log entries, photos, and their captured readings are preserved. The **1mo** and **3mo** chart buttons show daily means and highs for the selected gauge.

## Run locally

Use Node.js 24 and npm. Run these commands from the repository root.

```sh
npm ci
npm run build
npm start
```

The server listens on loopback port 8787 by default and stores readings and log entries in `data/tide-monitor.sqlite`. [Open Tide Monitor](http://127.0.0.1:8787)

For frontend development, run `npm run server` and `npm run dev` in separate terminals. Open the address printed by Vite.

## Run with Docker Compose

For a new installation, copy `.env.example` to `.env` and set `APP_PASSWORD`. The default username is `tides`. [Example configuration](.env.example)

```sh
docker compose up -d --build
docker compose ps
```

Compose publishes the app at `127.0.0.1:8787` by default. The `tide-data` volume preserves the database and photos across container updates.

- **Shared LAN display.** Set `TIDE_MONITOR_BIND` to the server’s LAN IP and `REQUIRE_AUTH=0`. Leave `APP_PASSWORD` and `APP_ACCOUNTS_JSON` empty. Open Tide Monitor using the LAN IP, or set `APP_PUBLIC_ORIGIN` to allow a LAN hostname. Everyone who can reach the app shares its station, settings, and Water Log.
- **Separate accounts.** Set `APP_ACCOUNTS_JSON` to give each user their own station selection, settings, and log entries.
- **Reverse proxy.** Set `APP_PUBLIC_ORIGIN` to the public origin if the proxy rewrites `Host`. Disable buffering for `/api/events` so live updates reach the browser.

## Deploy over SSH

Set `DEPLOY_DEFAULT=home`, `DEPLOY_HOME_SSH`, and `DEPLOY_HOME_DIR` in your local `.env`. The deploy script uses local `tar` and SSH key access. The Linux host needs Docker Compose, `flock`, and a dedicated deployment directory. For a password-protected deployment, set `APP_PASSWORD` in that directory’s `.env` before the first deploy.

```sh
npm run deploy
```

The script builds the image on the host and waits for the container health check.

## Source layout

The React app lives in `web/`. Screens are in `pages/`, reusable UI in `components/`, React state and effects in `hooks/`, and CSS in `styles/`. The orbital calculations and canvas renderer live in `calculations/` and `rendering/`.

The Express app mounts its routers in `server/app.ts`. Request handlers live in `server/routers/`, upstream feed clients in `server/providers/`, and SQLite queries and migrations in `server/storage/`. Both the frontend and server import API contracts from `shared/`.

Frontend unit tests live in `web/tests/`. Server unit tests sit beside the modules they exercise. Playwright scenarios and their local server fixtures live in `e2e/`.

## Development checks

Run `npm run lint` for Oxlint and `npm run format:check` to check formatting. Use `npm run format` to apply Oxfmt, or pass a file path with `npm run format -- web/formatting/time.ts`.

Run `npm run check` for TypeScript and `npm test` for unit tests. For desktop and mobile browser tests, install the Playwright browsers once with `npx playwright install chromium firefox webkit`, then run `npm run qa`.

## Sources

Spacial View uses Astronomy Engine for orbital positions, Natural Earth for the ocean mask, and the three.js examples for globe textures. [Astronomy Engine](https://github.com/cosinekitty/astronomy) · [Natural Earth ocean mask](https://github.com/nvkelso/natural-earth-vector/blob/v5.1.2/geojson/ne_50m_ocean.geojson) · [Earth and Moon textures](https://github.com/mrdoob/three.js/tree/r160/examples/textures/planets)
