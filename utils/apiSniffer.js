const { fixMojibake } = require('./textFix');
/**
 * Parse a Next.js Server Action streamed flight response line such as:
 * `1:{"status":400,"data":{"success":false,...}}`
 */
function parseServerActionResponse(rawText) {
  const lines = String(rawText || '').split(/\r?\n/);
  for (const line of lines) {
    const match = line.match(/^\d+:(\{.*\})$/);
    if (!match) continue;
    try {
      const obj = JSON.parse(match[1]);
      if (obj && typeof obj === 'object' && ('status' in obj || 'data' in obj || 'success' in obj)) {
        return obj;
      }
    } catch {
      // Ignore non-JSON lines
    }
  }
  return null;
}

function toShortUrl(url, suffix = '') {
  try {
    const u = new URL(url);
    return `${u.pathname}${suffix}`;
  } catch {
    return `${url}${suffix}`;
  }
}

/**
 * Attaches network response listeners to capture TripPlanner.pk / Travelport API calls
 * and Next.js Server Actions (`createTicket`), surfacing errors clearly in reports.
 * @param {import('@playwright/test').Page} page
 */
/**
 * True for TripPlanner.pk backend calls: the local `restfull-api` backend, any `/api/` path,
 * or a dedicated API host such as `https://api.tripplannerpk.com/search/flights`.
 */
function isBackendApiUrl(url) {
  if (url.includes('restfull-api') || url.includes('/api/')) {
    return true;
  }
  try {
    return new URL(url).hostname.startsWith('api.');
  } catch {
    return false;
  }
}

function attachApiSniffer(page) {
  const state = {
    searchResponses: [],
    bookingResponses: [],
    retrieveResponses: [],
    seatmapResponses: [],
    baggageResponses: [],
    ticketResponses: [],
    allCalls: [],
    errors: [],
  };

  page.on('response', async (res) => {
    const url = res.url();
    const req = res.request();
    const method = req.method();
    const postData = req.postData() || '';

    const isTicketServerAction =
      method === 'POST' &&
      url.includes('/flight/passengers/flight-extra') &&
      (postData.includes('offerId') || postData.includes('form_of_payment'));

    if (!isTicketServerAction && !isBackendApiUrl(url)) {
      return;
    }
    if (url.includes('/seo/index') || url.includes('/guest/countries')) {
      return;
    }

    const status = res.status();
    let json = null;
    let rawText = '';

    try {
      rawText = await res.text();
      json = isTicketServerAction ? parseServerActionResponse(rawText) : JSON.parse(rawText);
    } catch {
      // Non-JSON or empty response body
    }

    if (isTicketServerAction) {
      const actionStatus = json?.status ?? status;
      const payload = json?.data || json || {};
      const ok = actionStatus >= 200 && actionStatus < 400 && payload.success !== false;
      const message = fixMojibake(payload.message || payload.error || (ok ? 'Ticket generated' : rawText.slice(0, 200)));

      const entry = {
        timestamp: new Date().toISOString(),
        status: actionStatus,
        method,
        url,
        json,
        rawPreview: rawText.slice(0, 500),
      };
      state.ticketResponses.push(entry);
      state.allCalls.push({
        timestamp: entry.timestamp,
        method,
        url,
        shortUrl: toShortUrl(url, ' (createTicket)'),
        status: actionStatus,
        ok,
        message,
        requestBody: postData.slice(0, 3000),
        responsePreview: rawText.slice(0, 4000),
      });

      if (!ok) {
        state.errors.push({
          timestamp: entry.timestamp,
          status: actionStatus,
          url: `${url} (createTicket)`,
          message,
        });
      }
      return;
    }

    const ok = status < 400 && !(json && json.success === false);
    const message = fixMojibake(json?.message || json?.error || (ok ? 'OK' : rawText.slice(0, 200)));

    const entry = {
      timestamp: new Date().toISOString(),
      status,
      method,
      url,
      json,
      rawPreview: rawText.slice(0, 400),
    };

    state.allCalls.push({
      timestamp: entry.timestamp,
      method,
      url,
      shortUrl: toShortUrl(url),
      status,
      ok,
      message,
      requestBody: postData.slice(0, 3000),
      responsePreview: rawText.slice(0, 4000),
    });

    if (url.includes('/search/flights')) {
      state.searchResponses.push(entry);
    } else if (url.includes('/customer/booking/services/seat-map') || url.includes('seat-map')) {
      state.seatmapResponses.push(entry);
    } else if (url.includes('/booking/services/ancillary-items') || url.includes('ancillary')) {
      state.baggageResponses.push(entry);
    } else if (url.includes('/customer/booking')) {
      state.bookingResponses.push(entry);
    } else if (url.includes('/booking/retrieve')) {
      state.retrieveResponses.push(entry);
    }

    if (!ok) {
      state.errors.push({
        timestamp: entry.timestamp,
        status,
        url,
        message,
      });
    }
  });

  return {
    getSearchResponses: () => state.searchResponses,
    getLatestSuccessfulSearch: () =>
      [...state.searchResponses].reverse().find((r) => r.status === 200 && r.json?.success && Array.isArray(r.json?.data)),
    getBookingResponses: () => state.bookingResponses,
    getRetrieveResponses: () => state.retrieveResponses,
    getSeatmapResponses: () => state.seatmapResponses,
    getBaggageResponses: () => state.baggageResponses,
    getTicketResponses: () => state.ticketResponses,
    getAllCalls: () => state.allCalls,
    getErrors: () => state.errors,
    clearErrors: () => {
      state.errors = [];
    },
    clear: () => {
      state.searchResponses = [];
      state.bookingResponses = [];
      state.retrieveResponses = [];
      state.seatmapResponses = [];
      state.baggageResponses = [];
      state.ticketResponses = [];
      state.allCalls = [];
      state.errors = [];
    },
  };
}

module.exports = { attachApiSniffer };
