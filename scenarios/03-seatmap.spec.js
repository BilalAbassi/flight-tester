const { test, expect } = require('@playwright/test');
const env = require('../config/env.json');
const { selectedProviders } = require('../utils/providerFilter');
const { routeLabel, tripTypeLabel } = require('../utils/tripHelper');
const routes = require('../config/routes.json');
const passenger = require('../config/passenger.json');
const { resolveRouteDate } = require('../utils/dateHelper');
const { attachApiSniffer } = require('../utils/apiSniffer');
const { recordOutcome } = require('../utils/reportWriter');
const { createFlightScreenshotter } = require('../utils/screenshotHelper');
const { createStepTracker } = require('../utils/stepTimetable');
const { buildFlightPassenger } = require('../utils/passengerHelper');
const { SearchBarPage } = require('../pages/SearchBarPage');
const { ResultsPage } = require('../pages/ResultsPage');
const { BookingPage } = require('../pages/BookingPage');
const { SeatMapPage } = require('../pages/SeatMapPage');

const enabledRoutes = routes.filter((r) => r.enabled);

test.describe('03 - Seat Map Selection', () => {
  for (const route of enabledRoutes) {
    test(`select seat from seat map on ${routeLabel(route)} (${tripTypeLabel(route)})`, async ({ page }) => {
      const apiSniffer = attachApiSniffer(page);
      const searchBar = new SearchBarPage(page);
      const resultsPage = new ResultsPage(page);
      const bookingPage = new BookingPage(page);
      const seatMapPage = new SeatMapPage(page);
      const dateInfo = resolveRouteDate(route);

      await searchBar.searchFlight(route, dateInfo, env.baseUrl);
      const waitOutcome = await resultsPage.waitForResults({
        timeoutMs: env.searchTimeoutMs,
        maxRetries: env.searchRetries,
      });
      expect(waitOutcome.ok, `Search failed: ${waitOutcome.reason}`).toBe(true);
      apiSniffer.clearErrors();

      const flights = await resultsPage.extractAllFlights({
        routeConfig: route,
        dateInfo,
        apiSniffer,
        providers: selectedProviders(env),
      });
      expect(flights.length).toBeGreaterThan(0);

      const indices = resultsPage.pickFlightIndices(flights, {
        mode: 'smart',
        maxCount: env.seatmapMaxFlightsPerRoute || 1,
      });

      for (let pos = 0; pos < indices.length; pos++) {
        const idx = indices[pos];
        const flight = flights[idx];

        if (pos > 0) {
          apiSniffer.clear();
          await searchBar.searchFlight(route, dateInfo, env.baseUrl);
          const reWait = await resultsPage.waitForResults({
            timeoutMs: env.searchTimeoutMs,
            maxRetries: env.searchRetries,
          });
          expect(reWait.ok).toBe(true);
          apiSniffer.clearErrors();
        }

        const pax = buildFlightPassenger(passenger, flight);
        const shots = createFlightScreenshotter(page, {
          prefix: 'seatmap',
          flight,
          route: routeLabel(route),
          departureDate: dateInfo.iso,
          apiSniffer,
        });

        const tracker = createStepTracker();
        tracker.addStep({ step: 'Flight Search', status: 'PASSED', detail: `${routeLabel(route)} · ${dateInfo.iso}` });

        const sSel = tracker.startStep('Select Flight');
        await resultsPage.selectFlightByIndex(Number.isInteger(flight.index) ? flight.index : idx, flight);
        sSel.done({ status: 'PASSED', detail: `${flight.airlineName} ${flight.flightNumber}` });

        const sPax = tracker.startStep('Passenger Details');
        await bookingPage.fillPassengerDetails(pax);
        const paxShot = await shots.capture('passengers-filled');
        sPax.done({ status: 'PASSED', detail: `Traveler: ${pax.fullName}`, screenshot: paxShot });

        const sOpt = tracker.startStep('Options Page');
        await bookingPage.continueFromPassengersToOptions();
        const optShot = await shots.capture('options');
        sOpt.done({ status: 'PASSED', detail: 'Opened Options page', screenshot: optShot });

        const sSeat = tracker.startStep('Seat Map');
        let seatShot = '';
        const seatRes = await seatMapPage.openAndSelectSeat(apiSniffer, {
          timeoutMs: 30000,
          onLoaded: async () => {
            seatShot = await shots.capture('seatmap-loaded');
          },
          onSelected: async () => {
            seatShot = await shots.capture('seat-selected');
          },
        });
        sSeat.done({
          status: seatRes.available ? 'PASSED' : 'NOT_AVAILABLE',
          detail: seatRes.selectedSeat ? `Selected Seat: ${seatRes.selectedSeat}` : 'No seat map available for this flight',
          error: seatRes.available ? '' : seatRes.message,
          screenshot: seatShot,
        });
        console.log(`[SeatMap] ${routeLabel(route)} ${flight.airlineName} (${flight.flightNumber}):`, seatRes);

        shots.saveNetworkLog();

        await recordOutcome({
          scenario: '03-seatmap',
          route: routeLabel(route),
          departureDate: dateInfo.iso,
          provider: flight.provider,
          airline: flight.airlineName,
          flightNumber: flight.flightNumber,
          price: `${flight.currency} ${flight.price}`,
          stageReached: seatRes.selectedSeat ? 'Seat Selected & Confirmed' : 'Options / Seat Map',
          status: seatRes.available ? 'PASSED' : 'UNAVAILABLE_FOR_CARRIER',
          pnr: seatRes.selectedSeat ? `SEAT:${seatRes.selectedSeat}` : `SEATS:${seatRes.availableSeats}/${seatRes.totalSeats}`,
          selectedSeat: seatRes.selectedSeat || '',
          passengerName: pax.fullName,
          email: pax.email,
          apiError: seatRes.available ? '' : seatRes.message,
          screenshotPath: shots.folderPath,
          screenshotFolder: shots.folderName,
          screenshots: shots.getFiles(),
          steps: tracker.getSteps(),
        });

        expect(seatRes.message).toBeTruthy();
      }
    });
  }
});
