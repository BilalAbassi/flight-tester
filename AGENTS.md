# AGENTS.md — AI Coding Agent & Developer Guide

> Canonical technical reference for `c:\Users\LALA GROUP\Desktop\script`.
> Designed for instant context loading by AI coding assistants without re-scanning the entire codebase.

---

## 1. Project Purpose & Runtime Architecture

- **Goal**: Zero-AI-token Playwright E2E test suite + local React/Express dashboard for testing **Travelport GDS international flights** (currently **One-Way, 1 Adult**) on the live **TripPlanner.pk** web app.
- **Target Web App**: `https://tripplannerpk.com` (Next.js frontend, App Router + Server Actions).
- **Backend REST API**: `/restfull-api/` (called by the browser against the TripPlanner.pk backend).
- **Control Dashboard**: `http://localhost:4000` (standalone Express + Vite/React app inside `dashboard/`). Never run the dashboard on `:3000`.
- **Module Systems**:
  - Root project (`scenarios/`, `pages/`, `utils/`): **CommonJS** (`require` / `module.exports`).
  - `dashboard/`: **ES Modules** (`"type": "module"`, `import` / `export`).
- **Browser Defaults** (`playwright.config.js`):
  - `channel: 'chrome'` (uses installed Google Chrome).
  - `headless: process.env.HEADLESS === '1'` (headed by default; set `HEADLESS=1` for silent automation runs).
  - `workers: 1`, `timeout: 180_000`, `viewport: { width: 1440, height: 900 }`.

### OS & Shell Constraints (Windows PowerShell 5.1)
- Workspace path contains spaces (`c:\Users\LALA GROUP\Desktop\script`) — always quote paths.
- Use PowerShell 5.1 syntax (`;` + `$LASTEXITCODE`, never `&&` or `||`).
- Spawn Node/Playwright directly via `process.execPath` instead of interpolated shell strings (see `dashboard/server.js`).

---

## 2. Directory & File Map

```text
script/
├── AGENTS.md                        # This AI reference guide
├── FLOW_STEPS.md                    # Recorded user flow steps & selectors (shown in Dashboard Guide)
├── package.json                     # Root npm scripts (Playwright + dashboard)
├── playwright.config.js             # Playwright config (channel: chrome, headless env toggle)
│
├── config/
│   ├── env.json                     # Runner options, timeouts, feature toggles, bulk mode
│   ├── routes.json                  # International routes + date rules (+N days or exactDate)
│   └── passenger.json               # Template contact, DOB, passport & fallback name
│
├── pages/                           # Page Object Model (CommonJS)
│   ├── SearchBarPage.js             # Direct /flight-search-result search bar automation
│   ├── ResultsPage.js               # Search wait/retry, API flight extraction, exact flight matching, pagination
│   ├── BookingPage.js               # 5-step checkout + Submit Booking (PNR) + Generate Ticket (RSC)
│   ├── SeatMapPage.js               # Seat map inspection & multi-leg seat selection under Options
│   └── BaggagePage.js               # Additional baggage ancillary dropdown & confirmation under Options
│
├── scenarios/                       # Playwright test specs
│   ├── 01-collect-flights.spec.js   # Searches enabled routes & writes data/collected-flights.{js,json}
│   ├── 02-booking.spec.js           # End-to-end booking (+ PW_TARGET_FLIGHTS one-by-one mode)
│   ├── 03-seatmap.spec.js           # Standalone seat map check across unique airlines
│   └── 04-baggage.spec.js           # Standalone additional baggage check across unique airlines
│
├── utils/                           # Shared runtime helpers (CommonJS)
│   ├── apiSniffer.js                # Intercepts restfull-api + createTicket Next.js Server Action
│   ├── dateHelper.js                # Relative/exact date resolution + shared calendar portal picker
│   ├── excelWriter.js               # Generates per-flight .xlsx + main reports/booking-report.xlsx (exceljs)
│   ├── flightsStore.js              # Normalizes /search/flights JSON -> collected-flights.{js,json}
│   ├── passengerHelper.js           # Random first name + airline last name generator
│   ├── reportWriter.js              # Appends CSV/JSON/checkpoint & triggers per-flight + main Excel reports
│   ├── screenshotHelper.js          # 2-level folders + bottom #__pw_network_panel__ + network-log.json
│   └── stepTimetable.js             # Live step tracker + retroactive Excel-style step timetable builder
│
├── data/
│   ├── collected-flights.js         # module.exports = { flights }
│   └── collected-flights.json       # JSON mirror read by Dashboard Flights tab
│
├── reports/
│   ├── booking-report.csv           # 18-column Excel-ready run log
│   ├── booking-report.xlsx          # Main Excel workbook (All Results + Summary by Airline sheets)
│   ├── booking-results.json         # Full run history + screenshot/folder arrays
│   ├── checkpoint.json              # Resume map for bookingMode === "all"
│   ├── html-report/                 # Playwright HTML report
│   └── screenshots/                 # <FlightFolder>/<Date>_<Route>[_runN]/*.png + network-log.json + <Flight>.xlsx
│
└── dashboard/                       # React + Express Control Center (ESM, port 4000)
    ├── package.json                 # Uses "nodemon --watch server.js server.js"
    ├── server.js                    # REST API, SSE run streaming, screenshot/delete handlers
    ├── dist/                        # Built Vite bundle served statically by server.js
    └── src/
        ├── App.jsx                  # Header, 5 tabs (Home, Flights, Results, Routes, Settings), SSE listener
        ├── api.js                   # Typed fetch wrapper for /api/*
        ├── styles.css               # UI theme styles
        └── components/
            ├── OverviewTab.jsx      # Home tab: quick start, KPIs, runner buttons, console, preview
            ├── FlightsTab.jsx       # Saved flights table, filters, checkboxes, Test Flight, Delete
            ├── ResultsTab.jsx       # Results history, PNRs, Screenshot & Network modal, Delete / Delete All
            ├── RoutesTab.jsx        # Add/toggle/edit/remove routes & dates
            ├── SettingsTab.jsx      # Traveler info, test options checkboxes, cleanup actions
            └── HowItWorksModal.jsx  # Quick Guide modal + live FLOW_STEPS.md viewer
```

---

## 3. Configuration Schemas (`config/`)

### `config/env.json`
| Key | Type | Purpose |
|---|---|---|
| `baseUrl` | string | Target app URL (`"https://tripplannerpk.com"`) |
| `searchTimeoutMs` | number | Max wait per search attempt (`60000`) |
| `searchRetries` | number | Auto-retries when `/search/flights` fails (`3`) |
| `bookingTimeoutMs` | number | Max wait for booking & ticket actions (`90000`) |
| `travelportOnly` | boolean | Filters `provider`/`flight_name` containing `"travelport"` |
| `bookingMode` | `"sample" \| "smart" \| "unique" \| "all"` | `sample`: first `N`; `smart`: 1 per unique airline; `unique`: 1 per unique Airline + Stops; `all`: every flight with checkpoint resume |
| `maxBookingsPerRoute` | number | Limit in `sample`/`smart`/`unique` (`0` = unlimited in `smart`/`unique`) |
| `selectSeat` | boolean | Run `SeatMapPage.openAndSelectSeat()` during booking |
| `selectBaggage` | boolean | Run `BaggagePage.openAndSelectBaggage()` during booking |
| `generateTicket` | boolean | Click `Generate Ticket` after PNR creation |
| `requireTicketSuccess` | boolean | If `false`, `BOOKED_TICKET_FAILED` counts as route pass (recommended while PCC printer unlinked) |
| `seatmapMaxFlightsPerRoute` | number | Max unique airlines checked in `03-seatmap.spec.js` |
| `baggageMaxFlightsPerRoute` | number | Max unique airlines checked in `04-baggage.spec.js` |

### `config/routes.json`
Array of route objects:
- `id`, `name`, `enabled` (`boolean`), `tripType` (`"oneway"`), `from`, `fromQuery`, `to`, `toQuery`, `departInDays` (number), optional `exactDate` (`"YYYY-MM-DD"`, overrides `departInDays` in `dateHelper.resolveRouteDate`), `adults` (`1`), `children` (`0`), `infants` (`0`).

### `config/passenger.json` + Dynamic Naming
- Base template supplies `email` (`"testingupright@yopmail.com"`), `phone` (`"+923001234567"`), `dob`, `passportNumber`, `passportExpiry`, `country`.
- `utils/passengerHelper.js` (`buildFlightPassenger(basePassenger, flight)`) overrides:
  - `firstName` & `title`: random pair from `FIRST_NAMES` (`Mr` or `Ms`).
  - `lastName`: `sanitizeAirlineLastName(flight.airlineName)` — primary carrier before `/`, ASCII letters & spaces only, trimmed to `<= 25` chars on word boundary for Travelport compatibility.

---

## 4. Critical DOM Selectors & TripPlanner.pk Quirks

> Respect these selectors when modifying `pages/*`; they reflect non-obvious app behaviors discovered via live DOM inspection.

1. **Entry URL**: Always open `${baseUrl}/flight-search-result` directly (`SearchBarPage.goto`), NOT `/` (`SearchBarPage` scopes to the container holding `input[placeholder="Enter Departure Airport"]`, `Departure Date`, and `Search`).
2. **Airport Dropdowns (`SearchBarPage.selectAirport`)**:
   - Dropdown `<li>` items concatenate text with no space (`PakistanISB`). Do NOT match `\bISB\b`.
   - Match `column.locator('li').filter({ has: page.locator('span', { hasText: new RegExp('^' + code + '$', 'i') }) }).first()`.
   - Fallback: clear and fill the 3-letter IATA code directly if city query doesn't surface it.
3. **Calendar Portal (`dateHelper.pickCalendarDate`)**:
   - Used for Departure Date, Date of Birth, and Passport Expiry Date.
   - Renders in a body portal outside the triggering column. Locate root by finding the `Today` button and walking up until text contains both `Su` and `Today`.
   - Header format: `MMM YYYY` (e.g. `Dec 2026`). Buttons: `button[aria-label="Next year|Previous year|Next month|Previous month"]`.
4. **Search Wait & Auto-Retry (`ResultsPage.waitForResults`)**:
   - Do NOT race against `0 Flights Found` — it stays mounted briefly while reloading.
   - Race only `button[aria-label="Toggle fare options"]` visible vs `text=Search Error` visible, and await `POST /search/flights` when clicking `Search` to retry.
5. **Pagination & Selection (`ResultsPage.selectFlightByIndex`)**:
   - API returns all flights in one response; UI paginates **10 cards per page** (`button:text-is("<page>")`).
   - Scroll to `button[aria-label="Toggle fare options"]` -> click -> click `button:text-is("Select")` inside ancestor `div[contains(@class, "rounded-xl")]` -> wait for `**/flight/passengers/**`.
6. **Checkout Stepper (`BookingPage`)** at `/flight/passengers/flight-extra`:
   - **Title buttons**: Use `page.getByRole('button', { name: /^Mr$/i }).first()` (`:text-is("Mr")` timed out due to sibling SVG).
   - **Submit Booking**: Sometimes needs a retry click if neither `Saving booking...`, `Booking Created Successfully`, nor `Generate Ticket` appears within 4s.
   - **PNR extraction**: Regex `bodyText.match(/PNR:\s*([A-Z0-9]{5,8})/i)` with fallback to `apiSniffer.getRetrieveResponses()`.
   - **Generate Ticket**: Next.js RSC Server Action `POST /flight/passengers/flight-extra` (no REST JSON endpoint). `apiSniffer.js` detects `postData` containing `offerId` or `form_of_payment` and parses streamed `1:{"status":...,"data":...}` lines.
7. **Seat Map (`SeatMapPage`)**:
   - Clickable seats are `<div title="Seat 30A: 11,329 PKR" style="cursor: pointer; ...">`, NOT `<button>`.
   - Loops up to 4 legs (`Confirm & Next Flight` / `Confirm Seats`), exiting via `Back to Options` if unavailable or complete.
8. **Additional Baggage (`BaggagePage`)**:
   - Clicks `button:has-text("Additional Baggage")`, chooses first real option inside `div.max-h-[250px] > div` excluding `No selection` (preferring `/BAGGAGE|EXCESS/i`), then clicks `Confirm & Continue` (or `Back to Options`).

---

## 5. Captured APIs & Known Test-Environment Issues

`utils/apiSniffer.js` captures all calls matching `restfull-api`, `/api/`, or the `createTicket` Server Action (ignoring `/seo/index` and `/guest/countries`):
- `POST /restfull-api/guest/airports`
- `POST /restfull-api/search/flights`
- `POST /restfull-api/customer/booking/services/seat-map`
- `POST /restfull-api/booking/services/ancillary-items`
- `POST /restfull-api/customer/booking`
- `POST /restfull-api/booking/retrieve`
- `POST /flight/passengers/flight-extra` (`createTicket` RSC Server Action)

**Known App / Travelport Test Account Behavior (not test-suite bugs):**
1. **Intermittent `400 Error in flight search`** on `/search/flights`: handled by `ResultsPage.waitForResults()` retries; `apiSniffer.clearErrors()` clears transient search errors once results load.
2. **Intermittent `500 key must be a string when using hmac`** on `POST /restfull-api/customer/booking`: often has no UI toast, so it is surfaced in the screenshot's bottom `#__pw_network_panel__`, `network-log.json`, and `ApiError`.
3. **Travelport PCC `35X3_1G` `400 INVALID ND LINKAGE`**: Ticketing printer is not linked for the test PCC, causing `createTicket` to return 400 after Hold PNR creation. Logged as `Status: "BOOKED_TICKET_FAILED"` (PNR preserved). Keep `env.requireTicketSuccess: false` until Travelport links the printer.

---

## 6. Execution Flows & Exact Flight Targeting

### Re-Search Behavior (Fresh Offer Keys)
- In `02-booking.spec.js`, `03-seatmap.spec.js`, and `04-baggage.spec.js`, whenever multiple flights are tested sequentially (`pos > 0` or targeted loop), Playwright **always returns to `/flight-search-result` and runs a brand-new search** before selecting the next flight so Travelport supplies fresh offer keys. **Do not skip this re-search.**

### Targeted Mode (`PW_TARGET_FLIGHTS`)
- Dashboard **Flights** tab lets the user run **1 flight** (`Test Flight`), **checked flights** (`Test Selected`), or **all filtered flights** (`Test All Shown`).
- `dashboard/server.js` writes the selected targets array to `reports/.active-target-flights.json`, forces `workers = 1`, sets `PW_TARGET_FLIGHTS`, and deletes `.active-target-flights.json` when the Playwright child exits.
- `scenarios/02-booking.spec.js`:
  - Resolves route from `config/routes.json` (fallback to target `origin`/`destination`).
  - Uses target `departureDateIso` if today or future, else falls back to `resolveRouteDate(routeConfig)`.
  - Runs a fresh search, extracts `freshFlights`, and calls `ResultsPage.findMatchingFlightIndex(freshFlights, target)` with priority:
    1. `airlineMatches && flightNoMatches && departureTime` (closest price tie-breaker)
    2. `airlineMatches && flightNoMatches`
    3. `flightNoMatches`
    4. `airlineMatches` (only when `flightNumber` omitted)
  - If not found in fresh results, captures `flight-not-found` screenshot + `network-log.json`, logs `FAILED` outcome, and continues to the next queued flight.

---

## 7. Outputs, Reports & 2-Level Screenshot Layout

### Collected Flights (`utils/flightsStore.js`)
- `01-collect-flights.spec.js` overwrites (`merge: false`) `data/collected-flights.js` and `data/collected-flights.json`.
- `02-booking.spec.js` (normal mode) merges (`merge: true`).
- `collected-flights.json` persists across dashboard restarts; deleting rows in **Flights** tab keeps both `.json` and `.js` in sync.

### Test Reports (`utils/reportWriter.js` & `utils/excelWriter.js`)
- `reports/booking-results.json`: array of run objects (`ScreenshotFolder`, `Screenshots[]`, plus CSV fields).
- `reports/booking-report.csv`: auto-migrated 18 columns:
  `Timestamp,Scenario,Route,DepartureDate,Provider,Airline,FlightNumber,Price,StageReached,Status,PNR,TicketNumber,SelectedSeat,SelectedBaggage,PassengerName,Email,ApiError,ScreenshotPath`
- `reports/booking-report.xlsx`: Main Excel workbook built with `exceljs` (`All Results` sheet with styled status cells + `Summary by Airline` sheet), updated automatically after each run and each Dashboard delete.
- Per-flight Excel (`reports/screenshots/<FlightFolder>/<Date>_<Route>[_runN]/<Airline>_<FlightNo>_<Date>_<Route>.xlsx`): Two sheets (`Flight Test Details` + `Network Log`), unique short filename (`<= 60` chars) so multiple flights can open concurrently in Excel.
- `reports/checkpoint.json`: keyed by ``${route.id}|${dateInfo.iso}|${flight.airlineCode}|${flight.flightNumber}|${flight.offerKey || flightIdx}`` for `bookingMode === "all"`.

### Screenshot Folders & Network Panel (`utils/screenshotHelper.js`)
- **2-level folder structure**:
  ```text
  reports/screenshots/<Airline>_<FlightNumber>/<YYYY-MM-DD>_<FROM>-<TO>[_runN]/
  ├── booking-01-search-results.png
  ├── ...
  └── network-log.json
  ```
- Repeat runs on the same flight + date + route automatically increment to `_run2`, `_run3`, etc.
- Legacy 1-level folders (`<Airline>_<Flight>_<Route>_<Date>/`) may also exist in `reports/screenshots/` and remain supported by `server.js` and `ResultsTab.jsx`.
- Before each `page.screenshot({ fullPage: true })`, `injectNetworkPanel` temporarily appends `<div id="__pw_network_panel__">` at the bottom of `document.body` (last 10 calls + last 5 errors) and removes it in `finally`.

---

## 8. Dashboard Backend & UI (`dashboard/`)

- **Process management**: `npm run dashboard` launches `nodemon --watch server.js server.js` inside `dashboard/` (only restarts when `dashboard/server.js` changes, never when Playwright writes reports/screenshots/configs).
- **UI Build**: Whenever files under `dashboard/src/` change, run `npm run dashboard:build` so `dashboard/dist/` updates.

### Server Endpoints (`dashboard/server.js`)
- **Config**: `GET /api/config`, `PUT /api/config/env`, `PUT /api/config/routes`, `PUT /api/config/passenger`
- **Flights**:
  - `GET /api/flights`
  - `DELETE /api/flights/entry?index=&flightNumber=&route=` (updates JSON + JS)
  - `POST /api/flights/delete` (`{ indices: number[] }`, updates JSON + JS)
  - `DELETE /api/flights` (unlinks both files)
- **Results & Files**:
  - `GET /api/reports/results`, `GET /api/reports/csv`, `GET /api/reports/excel` (regenerates `booking-report.xlsx` if missing/stale)
  - `GET /api/reports/flight-timetable?folder=&timestamp=` (JSON per-flight step timetable)
  - `GET /api/reports/flight-view?folder=&timestamp=` (full-page printable Excel-style browser timetable HTML)
  - `GET /api/screenshots-excel?folder=...&timestamp=...` (downloads or lazily builds per-flight `.xlsx` including Step Timetable)
  - `DELETE /api/reports/results/entry?timestamp=&index=` (removes JSON row, rewrites CSV & main `.xlsx` atomically, clears matching `PNR` in `checkpoint.json`, removes screenshot subfolder + empty parent `<FlightFolder>`, clears stale screenshot links on other rows)
  - `DELETE /api/reports/results` (deletes results JSON, CSV, `booking-report.xlsx`, `checkpoint.json`, and entire `reports/screenshots/`)
  - `DELETE /api/reports/checkpoint`
  - `GET /api/files`, `GET /api/docs/flow-steps`
- **Screenshots & Network Logs** (supports 1-level legacy and 2-level nested folders safely via `resolveSafeScreenshotPath`):
  - `GET /api/screenshots`
  - `GET /api/screenshots-network-log?folder=...` (+ `:flightFolder/:subFolder/network-log` and `:folder/network-log`)
  - `GET /api/screenshots/:flightFolder/:subFolder/:filename` (+ 2-segment & 1-segment image routes)
- **Test Runner**:
  - `GET /api/runs/status`, `GET /api/runs/stream` (SSE: `snapshot`, `started`, `log`, `finished`)
  - `POST /api/runs/start` (`scenario`: `collect | booking | bulk-unique | targeted | seatmap | baggage | all`, `headed`, `workers`, `targetFlights`)
  - `POST /api/runs/stop` (`taskkill /T /F` on Windows)

### UI Wording & UX Convention
- Keep all dashboard UI copy **plain, non-technical everyday English** (avoid jargon like `offerKey`, `RSC`, `array`, `endpoint` in primary labels/buttons). Tabs are ordered: **Home**, **Flights**, **Results**, **Routes**, **Settings**. Keep technical details inside **Home → Saved Files on Your PC** collapsible box and **Quick Guide → 4. Technical Notes**.

---

## 9. Common Commands & Agent Verification Rules

### NPM Scripts (run from `c:\Users\LALA GROUP\Desktop\script`)
- `npm run dashboard` — Start dashboard with `nodemon` (`http://localhost:4000`)
- `npm run dashboard:once` — Start dashboard without `nodemon`
- `npm run dashboard:build` — Rebuild React UI into `dashboard/dist/`
- `npm run collect` — Run `01-collect-flights.spec.js`
- `npm run test:booking` — Run `02-booking.spec.js`
- `npm run test:bulk-unique` — Run `02-booking.spec.js` with `PW_BOOKING_MODE=unique` and unlimited per route (`Airline + Stops`)
- `npm run test:seatmap` — Run `03-seatmap.spec.js`
- `npm run test:baggage` — Run `04-baggage.spec.js`
- `npm run test:all` — Run all Playwright specs
- `npm run report` — Open Playwright HTML report

### Rules for AI Agents Editing This Repo
1. **Dashboard verification port**: Never kill or collide with user's server on port `4000`. Always test changes by spawning `dashboard/server.js` on an isolated port such as `PORT=4099` and killing only your spawned PID in `finally`.
2. **Protect real data**: Never run `DELETE /api/reports/results` or `DELETE /api/flights` against real `reports/` or `data/` without backing up & restoring them, and test single-entry delete flows using synthetic dummy entries/folders that you clean up in `finally`.
3. **Preserve headed Chrome default**: Keep `playwright.config.js` defaulting to `channel: 'chrome'` and headed (`HEADLESS=1` only during silent agent checks).
4. **Update docs when flow changes**: If you change selectors, APIs, endpoints, or folder structure, update `AGENTS.md` and `FLOW_STEPS.md`.
