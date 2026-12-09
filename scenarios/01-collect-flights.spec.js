const { test, expect } = require('@playwright/test');
const env = require('../config/env.json');
const { selectedProviders } = require('../utils/providerFilter');
const { routeLabel, tripTypeLabel } = require('../utils/tripHelper');
const routes = require('../config/routes.json');
const { resolveRouteDate } = require('../utils/dateHelper');
const { attachApiSniffer } = require('../utils/apiSniffer');
const { saveFlights } = require('../utils/flightsStore');
const { SearchBarPage } = require('../pages/SearchBarPage');
const { ResultsPage } = require('../pages/ResultsPage');

const enabledRoutes = routes.filter((r) => r.enabled);

test.describe('01 - Collect All Travelport Flights Into Array File', () => {
  test('search enabled international routes (1 Adult, One way) and save all flights', async ({ page }) => {
    expect(enabledRoutes.length, 'At least one route must be enabled in config/routes.json').toBeGreaterThan(0);

    const apiSniffer = attachApiSniffer(page);
    const searchBar = new SearchBarPage(page);
    const resultsPage = new ResultsPage(page);
    const allCollected = [];

    for (const route of enabledRoutes) {
      apiSniffer.clear();
      const dateInfo = resolveRouteDate(route);
      console.log(`\n[Collect] Searching ${routeLabel(route)} (${tripTypeLabel(route)}) on ${dateInfo.formatted} (${dateInfo.iso})...`);

      await searchBar.searchFlight(route, dateInfo, env.baseUrl);
      const waitOutcome = await resultsPage.waitForResults({
        timeoutMs: env.searchTimeoutMs,
        maxRetries: env.searchRetries,
      });

      expect(waitOutcome.ok, `Search failed for ${route.id}: ${waitOutcome.reason}`).toBe(true);

      const routeFlights = await resultsPage.extractAllFlights({
        routeConfig: route,
        dateInfo,
        apiSniffer,
        providers: selectedProviders(env),
      });

      console.log(`[Collect] ${routeLabel(route)}: ${routeFlights.length} flights found.`);
      expect(routeFlights.length, `Expected > 0 flights for ${route.id}`).toBeGreaterThan(0);

      const airlines = [...new Set(routeFlights.map((f) => f.airlineName))];
      console.log(`[Collect] Airlines (${airlines.length}): ${airlines.join(', ')}`);

      allCollected.push(...routeFlights);
    }

    const saved = saveFlights(allCollected, { merge: false });
    console.log(`\n[Collect] Saved ${saved.totalSaved} total flights to:\n  - ${saved.jsPath}\n  - ${saved.jsonPath}`);
    expect(saved.totalSaved).toBeGreaterThan(0);
  });
});
