const MONTHS_SHORT = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
];

function formatDateInfo(dateObj) {
  const year = dateObj.getFullYear();
  const monthIndex = dateObj.getMonth();
  const monthShort = MONTHS_SHORT[monthIndex];
  const day = dateObj.getDate();
  const mm = String(monthIndex + 1).padStart(2, '0');
  const dd = String(day).padStart(2, '0');

  return {
    dateObj,
    iso: `${year}-${mm}-${dd}`,
    year,
    monthIndex,
    monthShort,
    day,
    formatted: `${dd} ${monthShort} ${year}`,
  };
}

/**
 * Compute a future calendar date from today + offsetDays.
 * @param {number} offsetDays
 */
function getFutureDate(offsetDays) {
  const dateObj = new Date();
  dateObj.setDate(dateObj.getDate() + offsetDays);
  return formatDateInfo(dateObj);
}

/**
 * Shift a dateInfo object by N days.
 * @param {{ dateObj: Date }} dateInfo
 * @param {number} days
 */
function addDays(dateInfo, days) {
  const d = new Date(dateInfo.dateObj.getTime());
  d.setDate(d.getDate() + Number(days || 0));
  return formatDateInfo(d);
}

/**
 * Parse an ISO date string ('YYYY-MM-DD') into the shared dateInfo object.
 * @param {string} isoString
 */
function parseIsoDate(isoString) {
  const match = String(isoString || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) {
    throw new Error(`Invalid exactDate "${isoString}". Expected YYYY-MM-DD.`);
  }
  const year = parseInt(match[1], 10);
  const monthIndex = parseInt(match[2], 10) - 1;
  const day = parseInt(match[3], 10);
  const dateObj = new Date(year, monthIndex, day);
  if (
    dateObj.getFullYear() !== year ||
    dateObj.getMonth() !== monthIndex ||
    dateObj.getDate() !== day
  ) {
    throw new Error(`Non-existent calendar date "${isoString}".`);
  }
  return formatDateInfo(dateObj);
}

/**
 * Resolve a route's departure date: uses `route.exactDate` if set, otherwise `route.departInDays`.
 * @param {{ exactDate?: string, departInDays?: number }} route
 */
function resolveRouteDate(route) {
  if (route && route.exactDate) {
    return parseIsoDate(route.exactDate);
  }
  const offset = Number.isFinite(Number(route?.departInDays)) ? Number(route.departInDays) : 25;
  return getFutureDate(offset);
}

/**
 * Interact with TripPlanner.pk's custom calendar portal.
 * Works identically for Departure Date, Date of Birth, and Passport Expiry Date.
 * @param {import('@playwright/test').Page} page
 * @param {import('@playwright/test').Locator} triggerLocator
 * @param {{ year: number, monthShort: string, day: number }} target
 */
async function pickCalendarDate(page, triggerLocator, { year, monthShort, day }) {
  await triggerLocator.scrollIntoViewIfNeeded();
  await triggerLocator.click();
  await page.waitForTimeout(300);

  const targetHeader = `${monthShort} ${year}`;
  const targetMonthIdx = MONTHS_SHORT.indexOf(monthShort);
  if (targetMonthIdx === -1) {
    throw new Error(`Invalid monthShort "${monthShort}"`);
  }

  // Navigate year/month using the calendar header & aria-label buttons
  for (let step = 0; step < 65; step++) {
    const headerText = await page.evaluate(() => {
      // Calendar root: walk up from the "Today" button; calendars with a minimum date (e.g. Multi City
      // leg 2+) have no "Today" button, so fall back to the last visible "MMM YYYY" header button.
      const isHeader = (b) => /^[A-Z][a-z]{2} \d{4}$/.test(b.textContent.trim());
      const todayBtn = Array.from(document.querySelectorAll('button'))
        .find((b) => b.textContent.trim() === 'Today');
      let root = todayBtn?.parentElement;
      while (root && !(root.innerText.includes('Su') && root.innerText.includes('Today'))) {
        root = root.parentElement;
      }
      if (!root) {
        const header = Array.from(document.querySelectorAll('button'))
          .filter((b) => isHeader(b) && b.offsetParent !== null)
          .pop();
        root = header?.parentElement;
        while (root && !(root.innerText.includes('Su') && root.innerText.includes('Sa'))) {
          root = root.parentElement;
        }
      }
      if (!root) return null;
      return Array.from(root.querySelectorAll('button'))
        .find((b) => /^[A-Z][a-z]{2} \d{4}$/.test(b.textContent.trim()))
        ?.textContent.trim() || null;
    });

    if (!headerText) {
      throw new Error('Calendar popup did not open or "Today" button was not found.');
    }
    if (headerText === targetHeader) {
      break;
    }

    const match = headerText.match(/([A-Z][a-z]{2}) (\d{4})/);
    if (!match) {
      throw new Error(`Unexpected calendar header format: "${headerText}"`);
    }

    const curMonthIdx = MONTHS_SHORT.indexOf(match[1]);
    const curYear = parseInt(match[2], 10);

    if (curYear < year) {
      await page.locator('button[aria-label="Next year"]').last().click();
    } else if (curYear > year) {
      await page.locator('button[aria-label="Previous year"]').last().click();
    } else if (curMonthIdx < targetMonthIdx) {
      await page.locator('button[aria-label="Next month"]').last().click();
    } else {
      await page.locator('button[aria-label="Previous month"]').last().click();
    }
    await page.waitForTimeout(80);
  }

  // Click the enabled day cell inside the active calendar root
  const clicked = await page.evaluate((dayStr) => {
    const isHeader = (b) => /^[A-Z][a-z]{2} \d{4}$/.test(b.textContent.trim());
    const todayBtn = Array.from(document.querySelectorAll('button'))
      .find((b) => b.textContent.trim() === 'Today');
    let root = todayBtn?.parentElement;
    while (root && !(root.innerText.includes('Su') && root.innerText.includes('Today'))) {
      root = root.parentElement;
    }
    if (!root) {
      const header = Array.from(document.querySelectorAll('button'))
        .filter((b) => isHeader(b) && b.offsetParent !== null)
        .pop();
      root = header?.parentElement;
      while (root && !(root.innerText.includes('Su') && root.innerText.includes('Sa'))) {
        root = root.parentElement;
      }
    }
    if (!root) return false;
    const btn = Array.from(root.querySelectorAll('button:not([disabled])'))
      .find((b) => b.textContent.trim() === dayStr);
    if (!btn) return false;
    btn.click();
    return true;
  }, String(day));

  if (!clicked) {
    throw new Error(`Could not select day ${day} in ${targetHeader}`);
  }
  await page.waitForTimeout(250);
}

/**
 * Pick a departure + return date in the Return-trip range picker ("DEP – ARR Date").
 * It renders in a body portal (`div` with class `z-[10000]`) showing two months side by side,
 * each with an "MMM yyyy" header and Previous/Next month buttons. The second click closes it.
 * @param {import('@playwright/test').Page} page
 * @param {import('@playwright/test').Locator} triggerLocator
 * @param {{ year: number, monthShort: string, day: number }} fromDate
 * @param {{ year: number, monthShort: string, day: number }} toDate
 */
async function pickRangeDates(page, triggerLocator, fromDate, toDate) {
  await triggerLocator.scrollIntoViewIfNeeded();
  await triggerLocator.click();
  const panel = page.locator('div[class*="z-[10000]"]').last();
  await panel.waitFor({ state: 'visible', timeout: 10000 });

  for (const target of [fromDate, toDate]) {
    const header = `${target.monthShort} ${target.year}`;
    let clicked = false;
    for (let step = 0; step < 40 && !clicked; step++) {
      // Innermost calendar body whose header shows the target month
      const calendar = panel
        .locator('div')
        .filter({ has: page.locator('button', { hasText: new RegExp(`^${header}$`) }) })
        .filter({ has: page.locator('div.grid.grid-cols-7 button') })
        .last();
      if ((await calendar.count()) > 0) {
        const dayBtn = calendar
          .locator('div.grid.grid-cols-7 button:not([disabled])')
          .filter({ hasText: new RegExp(`^${target.day}$`) })
          .first();
        await dayBtn.click();
        clicked = true;
        await page.waitForTimeout(300);
        break;
      }
      await panel.locator('button[aria-label="Next month"]').first().click();
      await page.waitForTimeout(150);
    }
    if (!clicked) {
      throw new Error(`Could not find ${header} in the return-date calendar.`);
    }
  }

  await panel.waitFor({ state: 'hidden', timeout: 5000 }).catch(() => {});
}

module.exports = {
  MONTHS_SHORT,
  getFutureDate,
  parseIsoDate,
  resolveRouteDate,
  addDays,
  pickCalendarDate,
  pickRangeDates,
};
