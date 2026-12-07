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

    let selectedBaggage = '';
    if (dropdownCount > 0) {
      const firstDropdown = dropdownBtns.first();
      await firstDropdown.scrollIntoViewIfNeeded();
      await firstDropdown.click();
      await this.page.waitForTimeout(450);

      // Select the first real paid/baggage option (preferring BAGGAGE label, else first non-"No selection")
      const optionList = this.page.locator('div.max-h-\\[250px\\] > div').filter({ hasNotText: /^No selection$/i });
      const optCount = await optionList.count();
      if (optCount > 0) {
        if (optionsCount === 0) optionsCount = optCount;
        const preferred = optionList.filter({ hasText: /BAGGAGE|EXCESS/i }).first();
        const chosen = (await preferred.count()) > 0 ? preferred : optionList.first();
        selectedBaggage = (await chosen.innerText()).replace(/\s+/g, ' ').trim();
        await chosen.scrollIntoViewIfNeeded();
        await chosen.click();
        await this.page.waitForTimeout(450);

        if (typeof onSelected === 'function') {
          await onSelected();
        }
      } else {
        // Close open dropdown if only "No selection" exists
        await firstDropdown.click().catch(() => {});
      }
    }

    if (selectedBaggage && (await this.confirmContinueBtn.isVisible().catch(() => false))) {
      await this.confirmContinueBtn.scrollIntoViewIfNeeded();
      await this.confirmContinueBtn.click();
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
   * Backward-compatible alias used by earlier callers.
   */
  async openAndInspect(apiSniffer, timeoutMs = 30000, onReady = null) {
    return this.openAndSelectBaggage(apiSniffer, { timeoutMs, onLoaded: onReady });
  }
}

module.exports = { BaggagePage };
