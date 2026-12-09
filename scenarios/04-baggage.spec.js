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
const { BaggagePage } = require('../pages/BaggagePage');

const enabledRoutes = routes.filter((r) => r.enabled);

test.describe('04 - Additional Baggage Selection', () => {
  for (const route of enabledRoutes) {
    test(`select additional baggage on ${routeLabel(route)} (${tripTypeLabel(route)})`, async ({ page }) => {
      const apiSniffer = attachApiSniffer(page);
      const searchBar = new SearchBarPage(page);
      const resultsPage = new ResultsPage(page);
      const bookingPage = new BookingPage(page);
      const baggagePage = new BaggagePage(page);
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
        maxCount: env.baggageMaxFlightsPerRoute || 1,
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
          prefix: 'baggage',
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

        const sBag = tracker.startStep('Additional Baggage');
        let bagShot = '';
        const bagRes = await baggagePage.openAndSelectBaggage(apiSniffer, {
          timeoutMs: 30000,
          onLoaded: async () => {
            bagShot = await shots.capture('baggage-loaded');
          },
          onSelected: async () => {
            bagShot = await shots.capture('baggage-selected');
          },
        });
        sBag.done({
          status: bagRes.available ? 'PASSED' : 'NOT_AVAILABLE',
          detail: bagRes.selectedBaggage ? `Selected: ${bagRes.selectedBaggage}` : 'No extra baggage options offered by this airline',
          error: bagRes.available ? '' : bagRes.message,
          screenshot: bagShot,
        });
        console.log(`[Baggage] ${routeLabel(route)} ${flight.airlineName} (${flight.flightNumber}):`, bagRes);

        shots.saveNetworkLog();

        await recordOutcome({
          scenario: '04-baggage',
          route: routeLabel(route),
          departureDate: dateInfo.iso,
          provider: flight.provider,
          airline: flight.airlineName,
          flightNumber: flight.flightNumber,
          price: `${flight.currency} ${flight.price}`,
          stageReached: bagRes.selectedBaggage ? 'Baggage Selected & Confirmed' : 'Options / Baggage',
          status: bagRes.available ? 'PASSED' : 'UNAVAILABLE_FOR_CARRIER',
          pnr: `OPTIONS:${bagRes.optionsCount}`,
          selectedBaggage: bagRes.selectedBaggage || '',
          passengerName: pax.fullName,
          email: pax.email,
          apiError: bagRes.available ? '' : bagRes.message,
          screenshotPath: shots.folderPath,
          screenshotFolder: shots.folderName,
          screenshots: shots.getFiles(),
          steps: tracker.getSteps(),
        });

        expect(bagRes.message).toBeTruthy();
      }
    });
  }
});
