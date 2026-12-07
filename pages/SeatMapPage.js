class SeatMapPage {
  /**
   * Handles the "Choose Seats" view under the Options step on `/flight/passengers/flight-extra`.
   * Supports single-leg and multi-leg seat maps and confirms selected seats.
   * @param {import('@playwright/test').Page} page
   */
  constructor(page) {
    this.page = page;
    this.chooseSeatsCard = page.locator('text=Choose Seats').first();
    this.backToOptionsBtn = page.locator('button:has-text("Back to Options")').first();
  }

  /**
   * Opens "Choose Seats", selects an available seat on each supported flight leg,
   * confirms the selection, and returns cleanly to the main Options page.
   * @param {ReturnType<import('../utils/apiSniffer').attachApiSniffer>} apiSniffer
   */
  async openAndSelectSeat(apiSniffer, { timeoutMs = 30000, onLoaded = null, onSelected = null } = {}) {
    await this.chooseSeatsCard.scrollIntoViewIfNeeded();
    await this.chooseSeatsCard.click();

    const loadingLocator = this.page.locator('text=Loading seat arrangements...');
    const unavailableToast = this.page.locator('text=/Seat selection is not available/i').first();
    const unavailableCard = this.page.locator('text=Seat Map Unavailable').first();

    await Promise.race([
      loadingLocator.waitFor({ state: 'hidden', timeout: timeoutMs }),
      unavailableToast.waitFor({ state: 'visible', timeout: timeoutMs }),
      unavailableCard.waitFor({ state: 'visible', timeout: timeoutMs }),
    ]).catch(() => {});

    await this.page.waitForTimeout(1000);

    const seatmapResponses = apiSniffer.getSeatmapResponses();
    const latest = seatmapResponses[seatmapResponses.length - 1];
    const segments = Array.isArray(latest?.json?.segments) ? latest.json.segments : [];
    const allSeats = segments.flatMap((seg) => seg?.data?.seatMap || []);
    const availableSeatsList = allSeats.filter((s) => s.available === true);

    if (typeof onLoaded === 'function') {
      await onLoaded();
    }

    const selectedSeats = [];
    const isToastUnavailable = await unavailableToast.isVisible().catch(() => false);

    if (!isToastUnavailable) {
      // Loop up to 4 legs (outbound / connecting segments)
      for (let leg = 0; leg < 4; leg++) {
        const segUnavailable = await unavailableCard.isVisible().catch(() => false);
        if (segUnavailable) break;

        const seatDiv = this.page.locator('div[title^="Seat "][style*="cursor: pointer"]').first();
        if (!(await seatDiv.isVisible().catch(() => false))) {
          break;
        }

        const titleAttr = (await seatDiv.getAttribute('title')) || '';
        const match = titleAttr.match(/Seat\s+([A-Z0-9]+)/i);
        const seatCode = match ? match[1] : 'SELECTED';

        await seatDiv.scrollIntoViewIfNeeded();
        await seatDiv.click();
        await this.page.waitForTimeout(600);
        selectedSeats.push(seatCode);

        if (leg === 0 && typeof onSelected === 'function') {
          await onSelected();
        }

        const confirmBtn = this.page
          .locator('button:has-text("Confirm & Next Flight"), button:has-text("Confirm Seats"), button:has-text("Confirm"), button:has-text("Save")')
          .first();

        if (await confirmBtn.isVisible().catch(() => false)) {
          await confirmBtn.scrollIntoViewIfNeeded();
          await confirmBtn.click();
          await this.page.waitForTimeout(1500);
          // If confirmation returned directly to Options main screen, stop looping
          if (await this.chooseSeatsCard.isVisible().catch(() => false)) {
            break;
          }
        } else {
          break;
        }
      }
    }

    // Ensure we return to the main Options view so Continue to Review / Baggage are visible
    if (!(await this.chooseSeatsCard.isVisible().catch(() => false))) {
      if (await this.backToOptionsBtn.isVisible().catch(() => false)) {
        await this.backToOptionsBtn.scrollIntoViewIfNeeded();
        await this.backToOptionsBtn.click().catch(() => {});
        await this.page.waitForTimeout(600);
      }
    }

    const available = !isToastUnavailable && (allSeats.length > 0 || selectedSeats.length > 0);
    return {
      available,
      totalSeats: allSeats.length,
      availableSeats: availableSeatsList.length,
      selectedSeat: selectedSeats.join(', '),
      message:
        latest?.json?.message ||
        (isToastUnavailable ? 'Seat selection is not available for this flight.' : 'Checked seat map'),
    };
  }

  /**
   * Backward-compatible alias used by earlier callers.
   */
  async openAndInspect(apiSniffer, timeoutMs = 30000, onReady = null) {
    return this.openAndSelectSeat(apiSniffer, { timeoutMs, onLoaded: onReady });
  }
}

module.exports = { SeatMapPage };
