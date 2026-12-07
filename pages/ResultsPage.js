const { normalizeApiFlights } = require('../utils/flightsStore');

class ResultsPage {
  /**
   * @param {import('@playwright/test').Page} page
   */
  constructor(page) {
    this.page = page;
    this.viewFaresButtons = page.locator('button[aria-label="Toggle fare options"]');
    this.errorBanner = page.locator('text=Failed to fetch flights');
    this.searchAgainBtn = page.locator('button:text-is("Search")').first();
  }

  /**
   * Wait for `/flight-search-result` to render flights, retrying transient Travelport 400 errors.
   */
  async waitForResults({ timeoutMs = 60000, maxRetries = 3 } = {}) {
    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      // Wait for either flight cards OR the actual "Search Error" card (avoid matching transient "0 Flights Found" during loading)
      const outcome = await Promise.race([
        this.viewFaresButtons.first().waitFor({ state: 'visible', timeout: timeoutMs }).then(() => 'LOADED'),
        this.page.locator('text=Search Error').waitFor({ state: 'visible', timeout: timeoutMs }).then(() => 'ERROR'),
      ]).catch(() => 'TIMEOUT');

      if (outcome === 'LOADED') {
        await this.page.waitForTimeout(800);
        return { ok: true, attempt };
      }

      if (attempt === maxRetries) {
        return { ok: false, attempt, reason: outcome };
      }

      await this.page.waitForTimeout(3000);
      if (await this.searchAgainBtn.isVisible().catch(() => false)) {
        const searchResPromise = this.page
          .waitForResponse((res) => res.url().includes('/search/flights'), { timeout: timeoutMs })
          .catch(() => null);
        await this.searchAgainBtn.click();
        await searchResPromise;
        await this.page.waitForTimeout(1000);
      } else {
        await this.page.reload({ waitUntil: 'domcontentloaded' });
      }
    }
    return { ok: false, attempt: maxRetries, reason: 'EXHAUSTED' };
  }

  /**
   * Extract ALL flights from the intercepted `/restfull-api/search/flights` response
   * (which returns the full Travelport result set regardless of UI pagination).
   * Falls back to scraping visible DOM cards if no API response was captured.
   */
  async extractAllFlights({ routeConfig, dateInfo, apiSniffer, travelportOnly = true }) {
    const searchRes = apiSniffer.getLatestSuccessfulSearch();
    if (searchRes && Array.isArray(searchRes.json?.data)) {
      let raw = searchRes.json.data;
      if (travelportOnly) {
        const tp = raw.filter((f) => String(f.provider || f.flight_name || '').toLowerCase().includes('travelport'));
        if (tp.length > 0) {
          raw = tp;
        }
      }
      return normalizeApiFlights(raw, {
        routeId: routeConfig.id,
        origin: routeConfig.from,
        destination: routeConfig.to,
        departureDate: dateInfo.iso,
      });
    }

    // Fallback: scrape visible DOM flight cards
    const count = await this.viewFaresButtons.count();
    const fallback = [];
    for (let i = 0; i < count; i++) {
      const card = this.viewFaresButtons.nth(i).locator('xpath=ancestor::div[contains(@class, "rounded-xl")][1]');
      const text = (await card.innerText()).replace(/\s+/g, ' ').trim();
      fallback.push({
        index: i,
        routeId: routeConfig.id,
        route: `${routeConfig.from}-${routeConfig.to}`,
        origin: routeConfig.from,
        destination: routeConfig.to,
        departureDate: dateInfo.formatted,
        departureDateIso: dateInfo.iso,
        provider: 'unknown',
        airlineName: 'Scraped from UI',
        airlineCode: '',
        flightNumber: '',
        rawText: text,
        collectedAt: new Date().toISOString(),
      });
    }
    return fallback;
  }

  /**
   * Pick indices of flights to test according to bookingMode:
   * - "sample": first N flights (up to maxCount)
   * - "smart": 1 flight per unique airline
   * - "unique": 1 flight per unique Airline + Stops combination
   * - "all": every flight
   */
  pickFlightIndices(flights, { mode = 'sample', maxCount = 1 } = {}) {
    if (!flights.length) return [];
    if (mode === 'all') {
      return flights.map((_, idx) => idx);
    }
    if (mode === 'unique') {
      const seenPairs = new Set();
      const indices = [];
      for (let i = 0; i < flights.length; i++) {
        const f = flights[i] || {};
        const airlineKey = String(f.airlineName || f.airlineCode || `idx_${i}`)
          .replace(/\s+/g, ' ')
          .trim()
          .toLowerCase();
        const stopsKey = Number.isFinite(Number(f.stops)) ? Number(f.stops) : 0;
        const key = `${airlineKey}|${stopsKey}`;
        if (!seenPairs.has(key)) {
          seenPairs.add(key);
          indices.push(i);
        }
      }
      return maxCount > 0 ? indices.slice(0, maxCount) : indices;
    }
    if (mode === 'smart') {
      const seenAirlines = new Set();
      const indices = [];
      for (let i = 0; i < flights.length; i++) {
        const key = flights[i].airlineName || flights[i].airlineCode || `idx_${i}`;
        if (!seenAirlines.has(key)) {
          seenAirlines.add(key);
          indices.push(i);
        }
      }
      return maxCount > 0 ? indices.slice(0, maxCount) : indices;
    }
    // default "sample"
    const limit = Math.min(maxCount || 1, flights.length);
    return Array.from({ length: limit }, (_, i) => i);
  }

  /**
   * Find the best matching flight index inside a freshly searched flight list.
   * Matches by airline + flightNumber (+ departureTime/price tie-breaker).
   */
  findMatchingFlightIndex(freshFlights, target = {}) {
    if (!Array.isArray(freshFlights) || freshFlights.length === 0) return null;

    const norm = (v) => String(v || '').replace(/\s+/g, ' ').trim().toLowerCase();
    const targetAirlineName = norm(target.airlineName);
    const targetAirlineCode = norm(target.airlineCode);
    const targetFlightNo = norm(target.flightNumber);
    const targetDepTime = norm(target.departureTime);
    const targetPrice = Number(target.price) || 0;

    const airlineMatches = (f) => {
      const fCode = norm(f.airlineCode);
      const fName = norm(f.airlineName);
      if (targetAirlineCode && fCode && fCode === targetAirlineCode) return true;
      if (targetAirlineName && fName) {
        return fName === targetAirlineName || fName.includes(targetAirlineName) || targetAirlineName.includes(fName);
      }
      return false;
    };

    const flightNoMatches = (f) => Boolean(targetFlightNo) && norm(f.flightNumber) === targetFlightNo;

    const pickBestIndex = (candidateIndices) => {
      if (candidateIndices.length === 0) return -1;
      if (candidateIndices.length === 1 || !targetPrice) return candidateIndices[0];
      return candidateIndices.reduce((best, idx) => {
        const bestDiff = Math.abs((Number(freshFlights[best].price) || 0) - targetPrice);
        const curDiff = Math.abs((Number(freshFlights[idx].price) || 0) - targetPrice);
        return curDiff < bestDiff ? idx : best;
      }, candidateIndices[0]);
    };

    // Priority 1: airline + flightNumber + departureTime
    if (targetFlightNo && targetDepTime) {
      const p1 = freshFlights
        .map((f, i) => (airlineMatches(f) && flightNoMatches(f) && norm(f.departureTime) === targetDepTime ? i : -1))
        .filter((i) => i !== -1);
      if (p1.length > 0) {
        const index = pickBestIndex(p1);
        return { index, flight: freshFlights[index], matchType: 'exact-time' };
      }
    }

    // Priority 2: airline + flightNumber
    if (targetFlightNo) {
      const p2 = freshFlights
        .map((f, i) => (airlineMatches(f) && flightNoMatches(f) ? i : -1))
        .filter((i) => i !== -1);
      if (p2.length > 0) {
        const index = pickBestIndex(p2);
        return { index, flight: freshFlights[index], matchType: 'airline-flightno' };
      }

      // Priority 3: flightNumber only
      const p3 = freshFlights
        .map((f, i) => (flightNoMatches(f) ? i : -1))
        .filter((i) => i !== -1);
      if (p3.length > 0) {
        const index = pickBestIndex(p3);
        return { index, flight: freshFlights[index], matchType: 'flightno' };
      }
    }

    // Priority 4: airline-only targeting when no flightNumber was specified
    if (!targetFlightNo && (targetAirlineName || targetAirlineCode)) {
      const p4 = freshFlights
        .map((f, i) => (airlineMatches(f) ? i : -1))
        .filter((i) => i !== -1);
      if (p4.length > 0) {
        const index = pickBestIndex(p4);
        return { index, flight: freshFlights[index], matchType: 'airline-only' };
      }
    }

    return null;
  }

  /**
   * Select a flight by its global 0-based index (handling 10-per-page UI pagination),
   * expand "View Fares", and click the first available "Select" button.
   */
  async selectFlightByIndex(globalIndex = 0) {
    const pageSize = 10;
    const targetPage = Math.floor(globalIndex / pageSize) + 1;
    const indexOnPage = globalIndex % pageSize;

    if (targetPage > 1) {
      const pageBtn = this.page.locator(`button:text-is("${targetPage}")`).last();
      if (await pageBtn.isVisible().catch(() => false)) {
        await pageBtn.scrollIntoViewIfNeeded();
        await pageBtn.click();
        await this.page.waitForTimeout(500);
      }
    }

    const viewBtn = this.viewFaresButtons.nth(indexOnPage);
    await viewBtn.scrollIntoViewIfNeeded();
    await viewBtn.click();
    await this.page.waitForTimeout(450);

    // Find the Select button inside the same flight card
    const card = viewBtn.locator('xpath=ancestor::div[contains(@class, "rounded-xl")][1]');
    const selectBtn = card.locator('button:text-is("Select")').first();
    await selectBtn.scrollIntoViewIfNeeded();
    await selectBtn.click();

    await this.page.waitForURL('**/flight/passengers/**', { timeout: 30000 });
  }
}

module.exports = { ResultsPage };
