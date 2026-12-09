const { pickCalendarDate, pickRangeDates } = require('../utils/dateHelper');
const { TRIP_TYPES, normalizeTripType, getTripLegs } = require('../utils/tripHelper');

class SearchBarPage {
  /**
   * Page object for the flight search bar on `/flight-search-result` (or `/`).
   * Supports the three "Trip" options: One way, Return and Multi City.
   * @param {import('@playwright/test').Page} page
   */
  constructor(page) {
    this.page = page;
    // One way / Return bar
    this.depInput = page.locator('input[placeholder="Enter Departure Airport"]').first();
    this.arrInput = page.locator('input[placeholder="Enter Arrival Airport"]').first();
    this.searchBar = this.depInput.locator(
      'xpath=ancestor::div[contains(., "Travelers") and contains(., "Search")][1]'
    );
    this.dateButton = this.searchBar.locator('div:has(> p:text-is("Departure Date")) button').first();
    // Return: "DEP – ARR Date" range picker trigger
    this.rangeDateButton = page.locator('div:has(> p:has-text("ARR")) button').first();
    this.searchButton = this.searchBar.locator('button:text-is("Search")').first();

    // Shared
    this.tripButton = page.locator('div:has(> p:text-is("Trip")) button').first();
    this.travelersButton = page.locator('div:has(> p:text-is("Travelers")) button').first();

    // Multi City form
    this.mcDepInputs = page.locator('input[placeholder="Departure Airport"]');
    this.mcArrInputs = page.locator('input[placeholder="Arrival Airport"]');
    this.mcAddButton = page.locator('button:has-text("+ Add Destination")').first();
    this.mcSearchButton = page.locator('button:text-is("Search Flights")').first();
  }

  async goto(baseUrl = 'http://localhost:3000') {
    await this.page.goto(`${baseUrl}/flight-search-result`, {
      waitUntil: 'domcontentloaded',
      timeout: 60000,
    });
    // The site remembers the last trip type, so wait for the Trip selector rather than a specific layout
    await this.tripButton.waitFor({ state: 'visible', timeout: 30000 });
  }

  async selectTripType(tripType) {
    const wanted = TRIP_TYPES[normalizeTripType(tripType)].uiOption;
    const current = (await this.tripButton.innerText()).trim();
    if (current.toLowerCase() === wanted.toLowerCase()) return;
    // Scope to this dropdown's own list: other hidden <li> elements on the page also read "Return"
    const option = this.tripButton
      .locator('xpath=..')
      .locator('li')
      .filter({ hasText: new RegExp(`^${wanted}$`, 'i') })
      .first();
    // The first click can land before the page is interactive; retry until the list opens
    for (let attempt = 0; attempt < 4; attempt++) {
      await this.tripButton.click();
      const opened = await option.waitFor({ state: 'visible', timeout: 5000 }).then(() => true, () => false);
      if (opened) break;
    }
    await option.click();
    await this.page.waitForTimeout(400);
  }

  /** Backward-compatible helper */
  async ensureOneWay() {
    await this.selectTripType('oneway');
  }

  async selectDepartureDate(dateInfo) {
    await pickCalendarDate(this.page, this.dateButton, {
      year: dateInfo.year,
      monthShort: dateInfo.monthShort,
      day: dateInfo.day,
    });
  }

  /**
   * Type into an airport box and click the dropdown entry whose code badge equals `expectedCode`.
   * @param {import('@playwright/test').Locator} inputLocator
   * @param {string} query
   * @param {string} expectedCode
   * @param {import('@playwright/test').Locator} [column] element containing the input and its dropdown
   */
  async selectAirport(inputLocator, query, expectedCode, column = null) {
    const scope = column || inputLocator.locator('xpath=ancestor::div[contains(@class, "px-1.5")][1]');
    const codeBadge = this.page.locator('span', { hasText: new RegExp(`^${expectedCode}$`, 'i') });
    const optionLocator = scope.locator('li').filter({ has: codeBadge }).first();

    await inputLocator.click();
    await inputLocator.fill('');
    await inputLocator.fill(query);
    try {
      await optionLocator.waitFor({ state: 'visible', timeout: 6000 });
    } catch {
      // Fallback: type the IATA code directly if city query didn't return the expected airport
      await inputLocator.fill('');
      await inputLocator.fill(expectedCode);
      await optionLocator.waitFor({ state: 'visible', timeout: 10000 });
    }
    await optionLocator.click();
    await this.page.waitForTimeout(250);
  }

  async ensureOneAdult() {
    const label = (await this.travelersButton.innerText()).trim();
    if (!label.includes('ADT 1, CHD 0, INF 0')) {
      throw new Error(`Expected default "ADT 1, CHD 0, INF 0" travelers, got "${label}"`);
    }
  }

  async submitSearch(button = this.searchButton) {
    await button.scrollIntoViewIfNeeded();
    const searchResPromise = this.page
      .waitForResponse((res) => res.url().includes('/search/flights'), { timeout: 60000 })
      .catch(() => null);
    await button.click();
    await this.page.waitForURL('**/flight-search-result**', { timeout: 30000 });
    await searchResPromise;
    await this.page.waitForTimeout(800);
  }

  /** Make the Multi City form show exactly `count` legs (site allows 2-3). */
  async setMultiCityLegCount(count) {
    for (let guard = 0; guard < 5; guard++) {
      const current = await this.mcDepInputs.count();
      if (current === count) return;
      if (current < count) {
        await this.mcAddButton.click();
      } else {
        await this.page.locator('button[title="Remove Segment"]').last().click();
      }
      await this.page.waitForTimeout(300);
    }
    const final = await this.mcDepInputs.count();
    if (final !== count) {
      throw new Error(`Multi City form shows ${final} legs, expected ${count}.`);
    }
  }

  async fillMultiCity(legs) {
    await this.mcDepInputs.first().waitFor({ state: 'visible', timeout: 15000 });
    await this.setMultiCityLegCount(legs.length);

    for (let i = 0; i < legs.length; i++) {
      const leg = legs[i];
      const depInput = this.mcDepInputs.nth(i);
      const arrInput = this.mcArrInputs.nth(i);
      // Each leg row is a 3-column grid: Departure Airport | Arrival Airport | Departure Date
      // Only one airport dropdown is open at a time, so the whole row is a safe scope for its options
      const row = depInput.locator('xpath=ancestor::div[contains(@class, "md:grid-cols-3")][1]');

      await this.selectAirport(depInput, leg.fromQuery, leg.from, row);
      await this.selectAirport(arrInput, leg.toQuery, leg.to, row);
      await pickCalendarDate(this.page, row.locator('div:has(> p:text-is("Departure Date")) button').first(), {
        year: leg.dateInfo.year,
        monthShort: leg.dateInfo.monthShort,
        day: leg.dateInfo.day,
      });
    }
  }

  /**
   * Run a complete 1-Adult search for a route of any trip type.
   * @param {object} routeConfig  routes.json entry (tripType: oneway | return | multicity)
   * @param {object} dateInfo     departure date of leg 1
   * @param {string} baseUrl
   * @param {{ legDates?: string[] }} [opts] explicit ISO dates per leg (e.g. from a saved flight)
   * @returns {Promise<Array>} the legs that were searched
   */
  async searchFlight(routeConfig, dateInfo, baseUrl, { legDates = [] } = {}) {
    const tripType = normalizeTripType(routeConfig.tripType);
    const legs = getTripLegs(routeConfig, { departureIso: dateInfo?.iso, legDates });

    await this.goto(baseUrl);
    await this.selectTripType(tripType);
    await this.ensureOneAdult();

    if (tripType === 'multicity') {
      await this.fillMultiCity(legs);
      await this.submitSearch(this.mcSearchButton);
      return legs;
    }

    if (tripType === 'return') {
      await pickRangeDates(this.page, this.rangeDateButton, legs[0].dateInfo, legs[1].dateInfo);
    } else {
      await this.selectDepartureDate(legs[0].dateInfo);
    }
    await this.selectAirport(this.depInput, legs[0].fromQuery, legs[0].from);
    await this.selectAirport(this.arrInput, legs[0].toQuery, legs[0].to);
    await this.submitSearch();
    return legs;
  }
}

module.exports = { SearchBarPage };
