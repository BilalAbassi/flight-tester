const { pickCalendarDate } = require('../utils/dateHelper');

class SearchBarPage {
  /**
   * Page object for the flight search bar on `/flight-search-result` (or `/`).
   * @param {import('@playwright/test').Page} page
   */
  constructor(page) {
    this.page = page;
    // Scope to the main search bar containing Departure Airport, Departure Date, and Search
    this.depInput = page.locator('input[placeholder="Enter Departure Airport"]').first();
    this.arrInput = page.locator('input[placeholder="Enter Arrival Airport"]').first();
    this.searchBar = this.depInput.locator(
      'xpath=ancestor::div[contains(., "Departure Date") and contains(., "Search")][1]'
    );
    this.tripButton = this.searchBar.locator('div:has(> p:text-is("Trip")) button').first();
    this.dateButton = this.searchBar.locator('div:has(> p:text-is("Departure Date")) button').first();
    this.travelersButton = this.searchBar.locator('div:has(> p:text-is("Travelers")) button').first();
    this.searchButton = this.searchBar.locator('button:text-is("Search")').first();
  }

  async goto(baseUrl = 'https://tripplannerpk.com') {
    const normalizedBase = String(baseUrl || 'https://tripplannerpk.com').replace(/\/+$/, '');
    await this.page.goto(`${normalizedBase}/flight-search-result`, {
      waitUntil: 'domcontentloaded',
      timeout: 60000,
    });
    await this.depInput.waitFor({ state: 'visible', timeout: 30000 });
  }

  async ensureOneWay() {
    const label = (await this.tripButton.innerText()).trim();
    if (!/one way/i.test(label)) {
      await this.tripButton.click();
      await this.page.locator('button, li, div[role="option"]').filter({ hasText: /^One way$/i }).first().click();
    }
  }

  async selectDepartureDate(dateInfo) {
    await pickCalendarDate(this.page, this.dateButton, {
      year: dateInfo.year,
      monthShort: dateInfo.monthShort,
      day: dateInfo.day,
    });
  }

  async selectAirport(inputLocator, query, expectedCode) {
    const column = inputLocator.locator('xpath=ancestor::div[contains(@class, "px-1.5")][1]');
    const codeBadge = this.page.locator('span', { hasText: new RegExp(`^${expectedCode}$`, 'i') });
    const optionLocator = column.locator('li').filter({ has: codeBadge }).first();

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

  async submitSearch() {
    await this.searchButton.scrollIntoViewIfNeeded();
    const searchResPromise = this.page
      .waitForResponse((res) => res.url().includes('/search/flights'), { timeout: 60000 })
      .catch(() => null);
    await this.searchButton.click();
    await this.page.waitForURL('**/flight-search-result**', { timeout: 30000 });
    await searchResPromise;
    await this.page.waitForTimeout(800);
  }

  /**
   * Perform a complete 1-Adult One-Way flight search from the first search engine.
   */
  async searchFlight(routeConfig, dateInfo, baseUrl) {
    await this.goto(baseUrl);
    await this.ensureOneWay();
    await this.ensureOneAdult();
    await this.selectDepartureDate(dateInfo);
    await this.selectAirport(this.depInput, routeConfig.fromQuery || routeConfig.from, routeConfig.from);
    await this.selectAirport(this.arrInput, routeConfig.toQuery || routeConfig.to, routeConfig.to);
    await this.submitSearch();
  }
}

module.exports = { SearchBarPage };
