class BaggagePage {
  /**
   * Handles the "Additional Baggage" view under the Options step on `/flight/passengers/flight-extra`.
   * @param {import('@playwright/test').Page} page
   */
  constructor(page) {
    this.page = page;
    this.additionalBaggageCard = page.locator('text=Additional Baggage').first();
    this.backToOptionsBtn = page.locator('button:has-text("Back to Options")').first();
    this.confirmContinueBtn = page.locator('button:has-text("Confirm & Continue")').first();
  }

  /**
   * Opens "Additional Baggage", selects an extra baggage option if offered,
   * confirms it, and returns cleanly to the main Options view.
   * @param {ReturnType<import('../utils/apiSniffer').attachApiSniffer>} apiSniffer
   */
  async openAndSelectBaggage(apiSniffer, { timeoutMs = 30000, onLoaded = null, onSelected = null } = {}) {
    await this.additionalBaggageCard.scrollIntoViewIfNeeded();
    await this.additionalBaggageCard.click();

    await this.page
      .locator('text=Add Additional Baggage')
      .waitFor({ state: 'visible', timeout: timeoutMs })
      .catch(() => {});

    await this.page.waitForTimeout(1500);

    const bagResponses = apiSniffer.getBaggageResponses();
    const latest = bagResponses[bagResponses.length - 1];
    const groups = latest?.json?.data?.groups || [];

    const dropdownBtns = this.page.locator('button:has-text("Additional Baggage")');
    const dropdownCount = await dropdownBtns.count();

    if (typeof onLoaded === 'function') {
      await onLoaded();
    }

    let optionsCount = 0;
    if (Array.isArray(groups) && groups.length > 0) {
      optionsCount = groups.reduce((sum, g) => sum + (Array.isArray(g.items) ? g.items.length : 1), 0);
    }

    // Round trips / multi city show one baggage screen per journey: "Next Flight" until the last
    // journey, which shows "Confirm & Continue".
    const picks = [];
    const nextFlightBtn = this.page.locator('button').filter({ hasText: /^\s*Next Flight\s*$/i }).first();
    for (let journey = 0; journey < 6; journey++) {
      const pick = await this.selectOnCurrentJourney(optionsCount);
      if (pick.optionsCount > optionsCount) optionsCount = pick.optionsCount;
      if (pick.selected) {
        picks.push(pick.selected);
        if (typeof onSelected === 'function' && picks.length === 1) {
          await onSelected();
        }
      }
      if (await nextFlightBtn.isVisible().catch(() => false)) {
        await nextFlightBtn.scrollIntoViewIfNeeded();
        await nextFlightBtn.click();
        await this.page.waitForTimeout(1200);
        continue;
      }
      break;
    }
    const selectedBaggage = picks.length > 1 ? picks.map((p, i) => `Flight ${i + 1}: ${p}`).join(' | ') : picks[0] || '';

    if (selectedBaggage && (await this.confirmContinueBtn.isVisible().catch(() => false))) {
      await this.confirmContinueBtn.scrollIntoViewIfNeeded();
      await this.confirmContinueBtn.click();
      // Saving baggage can call the API; wait to land back on the Options cards
      await this.page
        .locator('text=Choose Seats')
        .first()
        .waitFor({ state: 'visible', timeout: timeoutMs })
        .catch(() => {});
      await this.page.waitForTimeout(1000);
    } else if (await this.backToOptionsBtn.isVisible().catch(() => false)) {
      await this.backToOptionsBtn.scrollIntoViewIfNeeded();
      await this.backToOptionsBtn.click().catch(() => {});
      await this.page.waitForTimeout(600);
    }

    const available =
      (latest?.status === 200 && latest?.json?.success === true && optionsCount > 0) ||
      Boolean(selectedBaggage);

    return {
      available,
      dropdownCount,
      optionsCount,
      selectedBaggage,
      message: latest?.json?.message || 'Checked additional baggage ancillaries',
    };
  }

  /**
   * Pick one extra-baggage option on the journey currently shown.
   * Dropdown layout (Travelport) or multi-select "+N KG" cards (e.g. Airblue).
   * @returns {Promise<{ selected: string, optionsCount: number }>}
   */
  async selectOnCurrentJourney(knownOptions = 0) {
    let optionsCount = knownOptions;
    const dropdownBtns = this.page.locator('button:has-text("Additional Baggage")');
    if ((await dropdownBtns.count()) > 0) {
      const firstDropdown = dropdownBtns.first();
      await firstDropdown.scrollIntoViewIfNeeded();
      await firstDropdown.click();
      await this.page.waitForTimeout(450);

      // Prefer a BAGGAGE/EXCESS option, else the first one that is not "No selection"
      const optionList = this.page.locator('div.max-h-\\[250px\\] > div').filter({ hasNotText: /^No selection$/i });
      const optCount = await optionList.count();
      if (optCount === 0) {
        await firstDropdown.click().catch(() => {});
        return { selected: '', optionsCount };
      }
      if (optionsCount === 0) optionsCount = optCount;
      const preferred = optionList.filter({ hasText: /BAGGAGE|EXCESS/i }).first();
      const chosen = (await preferred.count()) > 0 ? preferred : optionList.first();
      const selected = (await chosen.innerText()).replace(/\s+/g, ' ').trim();
      await chosen.scrollIntoViewIfNeeded();
      await chosen.click();
      await this.page.waitForTimeout(450);
      return { selected, optionsCount };
    }

    // Multi-select card layout: <button> cards like "10kgs 1 Extra Bag  +10 KG  PKR 4,000"
    const bagCards = this.page.locator('button').filter({ hasText: /\+\s*\d+\s*KG/i });
    const cardCount = await bagCards.count();
    if (cardCount === 0) return { selected: '', optionsCount };
    if (optionsCount === 0) optionsCount = cardCount;
    const chosen = bagCards.first();
    const selected = (await chosen.innerText()).replace(/\s+/g, ' ').trim();
    await chosen.scrollIntoViewIfNeeded();
    await chosen.click();
    await this.page.waitForTimeout(450);
    return { selected, optionsCount };
  }

  /**
   * Backward-compatible alias used by earlier callers.
   */
  async openAndInspect(apiSniffer, timeoutMs = 30000, onReady = null) {
    return this.openAndSelectBaggage(apiSniffer, { timeoutMs, onLoaded: onReady });
  }
}

module.exports = { BaggagePage };
