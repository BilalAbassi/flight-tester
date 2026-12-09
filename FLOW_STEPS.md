# TripPlanner.pk Flight Automation Flow & Recorded Steps

Recorded from live inspection and execution against `http://localhost:3000/`.

---

## 1. End-to-End Flight Flow (1 Adult; One Way, Round Trip or Multi City)

### Step 1: Search Bar on Results Page (`http://localhost:3000/flight-search-result`)
Tests open `http://localhost:3000/flight-search-result` directly and use its search bar (identified by `input[placeholder="Enter Departure Airport"]` and its ancestor container holding `Departure Date` and `Search`):

1. **Trip Type** (`div:has(> p:text-is("Trip")) button`): pick `One way`, `Return` (Round Trip) or `Multi City` from the `li` list inside the button's parent, per the route's `tripType`. The site remembers the last choice.
   - **Return**: the date box becomes `DEP – ARR Date` (`div:has(> p:has-text("ARR")) button`), a two-month range calendar in a body portal (`div[class*="z-[10000]"]`): click the departure day, then the return day.
   - **Multi City**: a separate form with one row per flight (2-3 rows): `input[placeholder="Departure Airport"]`, `input[placeholder="Arrival Airport"]`, the row's own `Departure Date` calendar (no `Today` button after the first row), `+ Add Destination`, `button[title="Remove Segment"]`, then `Search Flights`.
2. **Travelers**: Defaults to `ADT 1, CHD 0, INF 0` (`div:has(> p:text-is("Travelers")) button`).
3. **Departure Date** (`div:has(> p:text-is("Departure Date")) button`):
   - Opens a custom calendar portal (rendered in `<body>`, anchored by a `Today` button).
   - Header format: `MMM YYYY` (e.g., `Dec 2026`, `Jan 2027`).
   - Navigation buttons: `button[aria-label="Previous year"]`, `button[aria-label="Previous month"]`, `button[aria-label="Next month"]`, `button[aria-label="Next year"]`.
   - Enabled days of the active month are `button:not([disabled])` matching the day number.
4. **Departure Airport** (`input[placeholder="Enter Departure Airport"]`):
   - Triggers `POST /restfull-api/guest/airports`.
   - Select the dropdown item matching the IATA code (e.g., `Islamabad Intl (ISB) - Pakistan`).
   - Fallback: if city name query doesn't show the target code, type the 3-letter IATA code directly (e.g., `ISB`, `LHR`).
5. **Arrival Airport** (`input[placeholder="Enter Arrival Airport"]`):
   - Type destination city or IATA code (e.g., `Dubai` -> `DXB`, `London` -> `LHR`) and click the matching dropdown item.
6. **Submit**: Click `button:text-is("Search")` -> navigates to `/flight-search-result`.

---

### Step 2: Flight Search Results (`/flight-search-result`)
- **Backend API**: `POST http://localhost/umrahfuras.com/restfull-api/search/flights`
  - Request: `{ "adults": 1, "child": 0, "infant": 0, "type": 0, "segments": [{ "date": "YYYY-MM-DD", "departure": "ISB", "arrival": "DXB" }] }`
  - Response: `{ success: true, count: <N>, data: [ ... ] }` where Travelport itineraries have `provider: "travelport"`.
  - **Known Test Environment Quirk**: The backend occasionally returns `400 {"success": false, "message": "Error in flight search"}` and the UI displays `Failed to fetch flights`. `ResultsPage.waitForResults()` automatically retries by clicking `Search` again (up to `env.searchRetries` times).
- **UI Pagination**: Results render 10 cards per page (`1`, `2`, `3`, `Next` buttons), while the intercepted API response contains **all** returned flights at once.
- **Selecting a Flight**:
  - Click `button[aria-label="Toggle fare options"]` (`View Fares`) on the target flight card.
  - Inside the expanded fare grid, click `button:text-is("Select")` -> navigates to `/flight/passengers/flight-extra`.
- **Round Trip / Multi City results**: request `type` is `1` / `2` with one `segments[]` entry per leg (e.g. `ISB>KHI 2026-12-14`, `KHI>ISB 2026-12-18`). Each card is one whole itinerary (`Departure: …` / `Return: …` rows) and is selected with a single `Select`. Seats and baggage are then chosen per flight (`Confirm & Next Flight →` / `Next Flight`).

---

### Step 3: Checkout Stepper (`/flight/passengers/flight-extra`)
The checkout flow uses a 6-stage stepper on the same route:
`Flights` → `Passengers` → `Options` → `Review` → `Payment` → `Ticket`

1. **Passengers**:
   - Title & Name: Automatically picks a random English first name with matching `Mr`/`Ms` title and uses the flight's airline name (letters A-Z only, <= 25 chars) as the last name (via `utils/passengerHelper.js`).
   - Title buttons: `Mr` / `Mrs` / `Ms` (`getByRole('button', { name: /^Mr$/i })`)
   - First Name: `input[placeholder="First name"]` (letters A-Z and spaces only)
   - Last Name: `input[placeholder="Last name"]`
   - Email: `input[placeholder="Email address"]` → **`testingupright@yopmail.com`**
   - Phone: `input[type="tel"]` (prefixed `+92`, e.g., `+923001234567`)
   - Date of Birth: `button:has-text("Date of Birth")` (uses the same calendar portal)
   - **International flights**:
     - Passport Number: `input[placeholder="Enter Passport Number"]`
     - Passport Expiry Date: `button:has-text("Passport Expiry Date")` (uses the same calendar portal)
   - **Domestic flights (inside Pakistan, e.g. ISB-KHI)**: no passport needed. A Passport/CNIC selector defaults to CNIC:
     - CNIC: `input[placeholder="Enter CNIC"]` (exactly 13 digits, from `cnic` in `config/passenger.json`; no expiry date)
   - Country: React-select defaulting to `Pakistan`
   - Click `button:has-text("Continue to Options")`.

2. **Options (`Enhance Your Travel Experience`)**:
   - Contains two optional ancillary cards (enabled in `config/env.json` via `selectSeat` and `selectBaggage`):
     - **Choose Seats** (`POST /restfull-api/customer/booking/services/seat-map`):
       - Available seats are `<button title="Seat 1B: 6,000 PKR">` (not disabled; legacy builds used `div[title^="Seat "][style*="cursor: pointer"]`). Taken/restricted seats have titles like `Seat 1A: Not available`.
       - After picking a seat, click `Confirm & Next Flight →` (connecting legs) or `Save Seat Selection (… PKR)` on the last leg (or returns via `Back to Options`).
       - **Airblue requires a seat on every leg** before `Continue to Review` is allowed (the app re-opens the seat map with a warning toast otherwise).
       - Seat-map API shape: `segments[].data.seatMap[]` = cabins → `rows[]` → `seats[]` with `column_id` and `occupation_status` (`available` / `occupied`).
       - For unsupported carriers/fares, shows toast `"Seat selection is not available for this flight."`
     - **Additional Baggage** (`POST /restfull-api/booking/services/ancillary-items`):
       - Opens `Add Additional Baggage`. Two layouts:
         - Dropdown (e.g. Travelport): clicks `button:has-text("Additional Baggage")`, selects an option from `div.max-h-[250px] > div` (skipping `No selection`).
         - Multi-select cards (e.g. Airblue): `<button>` cards like `10kgs 1 Extra Bag · +10 KG · PKR 4,000` (matched by `+<n> KG`).
       - Then clicks `Confirm & Continue`.
       - Returns `422 ANCILLARIES ARE NOT AVAILABLE FOR THE REQUESTED FLIGHT DATA` when the airline doesn't expose paid baggage ancillaries.
   - Click `button:has-text("Continue to Review")` to proceed.

3. **Review**:
   - Displays itinerary, passenger summary, fare & tax breakdown.
   - Click `button:has-text("Continue to Payment")`.

4. **Payment & Booking Creation**:
   - Calls `POST /restfull-api/customer/booking` and `POST /restfull-api/booking/retrieve`.
   - Displays payment methods (`Pay Later`, `Online Payment`, `Credit / Debit Card`, `Interbank Transfer`) and `button:has-text("Submit Booking")`.
   - Click `Submit Booking` -> saves booking, shows toast `"Booking completed successfully!"`, displays **`Booking Created Successfully`**, **`PNR: <CODE>`** (Travelport `1G` Hold PNR), and switches the button to **`Generate Ticket`**.

5. **Generate Ticket (`createTicket` Server Action)**:
   - Clicking `button:has-text("Generate Ticket")` invokes the Next.js Server Action `createTicket` via `POST /flight/passengers/flight-extra` with `{ airline: "travelport", offerId: "<PNR>", amount, currency, form_of_payment: "cash" }`.
   - `utils/apiSniffer.js` parses the streamed RSC response (`1:{"status":...,"data":...}`).
   - If ticketing succeeds, extracts `TicketNumber` and marks `StageReached: "Ticket Generated"` (`Status: "PASSED"`).
   - Note: On Travelport test PCC `35X3_1G`, if the ticketing printer is not linked, `createTicket` returns `400` (`INVALID ND LINKAGE: Ticketing printer is not linked for this Travelport PCC (35X3_1G)...`), which is logged as `BOOKED_TICKET_FAILED` with the exact error and `TicketNumber` column in `reports/booking-report.csv`.

---

## 2. Collected Flights Array File (`data/collected-flights.js`)

All flights returned by Travelport search are normalized and saved to:
- `data/collected-flights.js` (CommonJS module exporting `{ flights }`)
- `data/collected-flights.json` (JSON array mirror)

Each flight entry includes:
- `routeId`, `route` (e.g. `ISB-DXB`, `ISB-LHR`), `origin`, `destination`, `departureDate`, `departureDateIso`
- `provider` (`"travelport"`), `travelType`, `offerKey`
- `airlineName`, `airlineCode`, `flightNumber`, `flightNumbers`
- `stops`, `layovers`, `departureAirport`, `departureTime`, `arrivalAirport`, `arrivalTime`, `segmentDurations`
- `cabinClass`, `fareFamily`, `fareBasisCode`, `baggage`, `changePenalty`, `refundPenalty`
- `price`, `currency`, `segments[]`, `collectedAt`

Usage in Node.js:
```js
const { flights } = require('./data/collected-flights.js');
console.log(flights.length);
```

---

## 3. Project Structure & Run Commands

```text
script/
├── config/
│   ├── env.json          # baseUrl, timeouts, bookingMode ("sample" | "smart" | "all"), limits
│   ├── routes.json       # Routes, relative departInDays offsets, 1 Adult One-way
│   └── passenger.json    # Dummy adult profile (testingupright@yopmail.com)
├── data/
│   ├── collected-flights.js
│   └── collected-flights.json
├── pages/
│   ├── SearchBarPage.js
│   ├── ResultsPage.js
│   ├── BookingPage.js
│   ├── SeatMapPage.js
│   └── BaggagePage.js
├── scenarios/
│   ├── 01-collect-flights.spec.js
│   ├── 02-booking.spec.js
│   ├── 03-seatmap.spec.js
│   └── 04-baggage.spec.js
├── utils/
│   ├── apiSniffer.js
│   ├── dateHelper.js
│   ├── flightsStore.js
│   └── reportWriter.js
└── reports/
    ├── booking-report.csv
    ├── booking-results.json
    ├── checkpoint.json
    ├── screenshots/<Flight_Folder>/   # Step-by-step PNGs (with Network Panel) + network-log.json per flight
    └── html-report/
```

### Commands
- **Collect all flights into `data/collected-flights.js`**:
  ```bash
  npm run collect
  ```
- **Run booking scenario**:
  ```bash
  npm run test:booking
  ```
- **Run seat map inspection scenario**:
  ```bash
  npm run test:seatmap
  ```
- **Run baggage ancillary inspection scenario**:
  ```bash
  npm run test:baggage
  ```
- **Run everything**:
  ```bash
  npm run test:all
  ```
- **Open Playwright HTML report**:
  ```bash
  npm run report
  ```
- **Watch browser live (headed mode)**:
  ```bash
  npx playwright test scenarios/02-booking.spec.js --headed
  ```

---

## 4. Scaling Up (More Cities, Dates, and 400+ Flights)

- **Add more international cities or dates**: Edit `config/routes.json` (set `"enabled": true` on `isb-jed` / `isb-doh` or add new entries with `"departInDays": 15`, `45`, `60`, etc.).
- **Switch bulk testing mode** in `config/env.json`:
  - `"bookingMode": "sample"` + `"maxBookingsPerRoute": 1` → fast smoke test (1 flight per route).
  - `"bookingMode": "smart"` + `"maxBookingsPerRoute": 0` → tests **1 flight per unique airline** across the search results.
  - `"bookingMode": "all"` → tests **every flight** in the results with automatic resume via `reports/checkpoint.json`.
  - Use `--workers=3` if you want parallel execution on bulk runs.
- **Next expansions**:
  - Seat Map selection & price verification (`pages/SeatMapPage.js` + `scenarios/03-seatmap.spec.js`)
  - Paid Baggage selection & grand-total verification (`pages/BaggagePage.js` + `scenarios/04-baggage.spec.js`)
  - Round-trip & multi-passenger (`ADT + CHD + INF`) flows in `SearchBarPage.js` and `BookingPage.js`.

---

## 5. React Control Dashboard (`http://localhost:4000`)

A standalone React + Express control dashboard lives inside `dashboard/` (runs on port `4000` so it does not conflict with TripPlanner.pk on `3000`):

- **Start the dashboard**:
  ```bash
  npm run dashboard
  ```
  Then open `http://localhost:4000` in your browser.
- **Capabilities**:
  - **Overview & Runner**: Launch `Collect Flights`, `Booking`, `Seat Map`, `Baggage`, or `Run All` in headless or `--headed` mode with live streaming logs, a Stop button, and a live table of all saved result files.
  - **Routes & Dates**: Dynamically add, enable/disable, edit, or delete international routes using either `+N days` offsets or exact `YYYY-MM-DD` dates.
  - **Passenger & Settings**: Edit email (`testingupright@yopmail.com`), passport/phone details, `bookingMode` (`sample` / `smart` / `all`), and limits.
  - **Collected Flights**: Search, filter, sort, and inspect segment/fare details from `data/collected-flights.json`.
  - **Booking Results & PNRs**: Filter past runs, view PNRs and failure screenshots, download `booking-report.csv`, and open the Playwright HTML report.

