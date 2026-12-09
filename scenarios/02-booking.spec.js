const fs = require('fs');
const { test, expect } = require('@playwright/test');
const env = require('../config/env.json');
const { selectedProviders } = require('../utils/providerFilter');
const { routeLabel, tripTypeLabel, normalizeTripType } = require('../utils/tripHelper');
const routes = require('../config/routes.json');
const passenger = require('../config/passenger.json');
const { resolveRouteDate, parseIsoDate, getFutureDate } = require('../utils/dateHelper');
const { attachApiSniffer } = require('../utils/apiSniffer');
const { saveFlights } = require('../utils/flightsStore');
const { recordOutcome, loadCheckpoint, markCheckpoint } = require('../utils/reportWriter');
const { createFlightScreenshotter } = require('../utils/screenshotHelper');
const { createStepTracker } = require('../utils/stepTimetable');
const { buildFlightPassenger } = require('../utils/passengerHelper');
const { SearchBarPage } = require('../pages/SearchBarPage');
const { ResultsPage } = require('../pages/ResultsPage');
const { BookingPage } = require('../pages/BookingPage');
const { SeatMapPage } = require('../pages/SeatMapPage');
const { BaggagePage } = require('../pages/BaggagePage');

function loadTargetedFlights() {
  const filePath = process.env.PW_TARGET_FLIGHTS;
  if (!filePath || !fs.existsSync(filePath)) return [];
  try {
    const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function resolveTargetRouteAndDate(target) {
  let origin = String(target.origin || '').trim().toUpperCase();
  let destination = String(target.destination || '').trim().toUpperCase();
  if ((!origin || !destination) && target.route && String(target.route).includes('-')) {
    const [o, d] = String(target.route).split('-');
    origin = origin || String(o || '').trim().toUpperCase();
    destination = destination || String(d || '').trim().toUpperCase();
  }

  const tripType = normalizeTripType(target.tripType);
  const configured =
    routes.find((r) => target.routeId && r.id === target.routeId) ||
    routes.find((r) => normalizeTripType(r.tripType) === tripType && target.route && routeLabel(r) === target.route) ||
    (tripType === 'oneway'
      ? routes.find((r) => normalizeTripType(r.tripType) === 'oneway' && r.from === origin && r.to === destination)
      : null);

  // No matching route in routes.json: rebuild one from the saved flight
  const savedLegs = Array.isArray(target.legs) ? target.legs.filter((l) => l && l.from && l.to) : [];
  const routeConfig = configured || {
    id: target.routeId || `${origin}-${destination}`.toLowerCase(),
    tripType,
    from: origin,
    to: destination,
    fromQuery: origin,
    toQuery: destination,
    departInDays: 25,
    ...(tripType === 'multicity'
      ? { legs: savedLegs.map((l, i) => ({ from: l.from, fromQuery: l.from, to: l.to, toQuery: l.to, departInDays: 25 + i * 5 })) }
      : {}),
  };

  const todayIso = getFutureDate(0).iso;
  let dateInfo = null;
  const rawDate = target.departureDateIso || target.departureDate || '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(rawDate).trim())) {
    try {
      const parsed = parseIsoDate(rawDate);
      if (parsed.iso >= todayIso) {
        dateInfo = parsed;
      }
    } catch {}
  }
  if (!dateInfo) {
    dateInfo = resolveRouteDate(routeConfig);
  }

  return { routeConfig, dateInfo };
}

async function runSingleFlightBooking({
  page,
  apiSniffer,
  resultsPage,
  bookingPage,
  seatMapPage,
  baggagePage,
  route,
  dateInfo,
  flight,
  flightIdx,
  passengerConfig,
}) {
  const pax = buildFlightPassenger(passengerConfig, flight);
  console.log(
    `[Booking] Testing #${flightIdx} ${flight.airlineName} (${flight.flightNumber}) @ ${flight.currency} ${flight.price} | Pax: ${pax.fullName}`
  );

  const shots = createFlightScreenshotter(page, {
    prefix: 'booking',
    flight,
    route: routeLabel(route),
    departureDate: dateInfo.iso,
    apiSniffer,
  });

  const tracker = createStepTracker();
  const outcome = {
    stageReached: 'Select Flight',
    status: 'FAILED',
    pnr: '',
    ticketNumber: '',
    selectedSeat: '',
    selectedBaggage: '',
    apiError: '',
  };

  let activeStep = null;

  try {
    const searchShot = await shots.capture('search-results');
    tracker.addStep({
      step: 'Flight Search',
      status: 'PASSED',
      detail: `${routeLabel(route)} · ${dateInfo.iso}`,
      screenshot: searchShot,
    });

    activeStep = tracker.startStep('Select Flight');
    await resultsPage.selectFlightByIndex(Number.isInteger(flight.index) ? flight.index : flightIdx, flight);
    activeStep.done({
      status: 'PASSED',
      detail: `${flight.airlineName} ${flight.flightNumber} · ${flight.currency} ${flight.price}`,
      screenshot: searchShot,
    });
    activeStep = null;
    outcome.stageReached = 'Passengers Form';

    activeStep = tracker.startStep('Passenger Details');
    await bookingPage.fillPassengerDetails(pax);
    const paxShot = await shots.capture('passengers-filled');
    activeStep.done({
      status: 'PASSED',
      detail: `Traveler: ${pax.fullName}`,
      screenshot: paxShot,
    });
    activeStep = null;

    activeStep = tracker.startStep('Options Page');
    await bookingPage.continueFromPassengersToOptions();
    outcome.stageReached = 'Options';
    const optShot = await shots.capture('options');
    activeStep.done({
      status: 'PASSED',
      detail: 'Loaded Seat & Baggage options',
      screenshot: optShot,
    });
    activeStep = null;

    if (env.selectSeat !== false) {
      activeStep = tracker.startStep('Seat Map');
      let seatShot = '';
      const seatRes = await seatMapPage.openAndSelectSeat(apiSniffer, {
        timeoutMs: 30000,
        onLoaded: async () => {
          seatShot = await shots.capture('seatmap-loaded');
        },
        onSelected: async () => {
          seatShot = await shots.capture('seat-selected');
        },
      });
      outcome.selectedSeat = seatRes.selectedSeat || '';
      const seatCalls = apiSniffer.getSeatmapResponses();
      const latestSeatCall = seatCalls[seatCalls.length - 1];
      const seatErr =
        latestSeatCall && latestSeatCall.status >= 400
          ? `[${latestSeatCall.status}] ${seatRes.message || ''}`.trim()
          : '';
      activeStep.done({
        status: outcome.selectedSeat ? 'PASSED' : 'NOT_AVAILABLE',
        detail: outcome.selectedSeat
          ? `Selected Seat: ${outcome.selectedSeat}`
          : 'No seat map available for this flight',
        error: outcome.selectedSeat ? '' : seatErr,
        screenshot: seatShot,
      });
      activeStep = null;
    } else {
      tracker.addStep({
        step: 'Seat Map',
        status: 'SKIPPED',
        detail: 'Seat selection disabled in Settings',
      });
    }

    if (env.selectBaggage !== false) {
      activeStep = tracker.startStep('Additional Baggage');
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
      outcome.selectedBaggage = bagRes.selectedBaggage || '';
      const bagCalls = apiSniffer.getBaggageResponses();
      const latestBagCall = bagCalls[bagCalls.length - 1];
      const bagErr =
        latestBagCall && (latestBagCall.status >= 400 || latestBagCall.json?.success === false)
          ? `[${latestBagCall.status}] ${latestBagCall.json?.message || bagRes.message || ''}`.trim()
          : '';
      activeStep.done({
        status: outcome.selectedBaggage ? 'PASSED' : 'NOT_AVAILABLE',
        detail: outcome.selectedBaggage
          ? `Selected: ${outcome.selectedBaggage}`
          : 'No extra baggage options offered by this airline',
        error: outcome.selectedBaggage ? '' : bagErr,
        screenshot: bagShot,
      });
      activeStep = null;
    } else {
      tracker.addStep({
        step: 'Additional Baggage',
        status: 'SKIPPED',
        detail: 'Baggage selection disabled in Settings',
      });
    }

    activeStep = tracker.startStep('Review');
    await bookingPage.continueFromOptionsToReview();
    outcome.stageReached = 'Review';
    const revShot = await shots.capture('review');
    activeStep.done({
      status: 'PASSED',
      detail: 'Reviewed itinerary & total price',
      screenshot: revShot,
    });
    activeStep = null;

    activeStep = tracker.startStep('Payment');
    await bookingPage.continueFromReviewToPayment(env.bookingTimeoutMs);
    outcome.stageReached = 'Payment';
    const payShot = await shots.capture('payment');
    activeStep.done({
      status: 'PASSED',
      detail: 'Opened Payment options',
      screenshot: payShot,
    });
    activeStep = null;

    activeStep = tracker.startStep('Submit Booking (PNR)');
    const bookOutcome = await bookingPage.submitAndCaptureOutcome(apiSniffer, env.bookingTimeoutMs);
    outcome.stageReached = bookOutcome.stageReached;
    outcome.status = bookOutcome.status;
    outcome.pnr = bookOutcome.pnr;
    outcome.apiError = bookOutcome.apiError;
    const bookShot = await shots.capture(outcome.status === 'PASSED' ? 'booking-confirmed' : 'booking-outcome');
    activeStep.done({
      status: outcome.status === 'PASSED' ? 'PASSED' : 'FAILED',
      detail: outcome.pnr ? `PNR Created: ${outcome.pnr}` : 'Booking submission failed',
      error: outcome.status === 'PASSED' ? '' : outcome.apiError,
      screenshot: bookShot,
    });
    activeStep = null;

    if (outcome.status === 'PASSED' && env.generateTicket !== false) {
      activeStep = tracker.startStep('Generate Ticket');
      const tkt = await bookingPage.generateTicketAndCapture(apiSniffer, env.bookingTimeoutMs);
      const ticketShot = await shots.capture(tkt.ok ? 'ticket-generated' : 'ticket-response');
      outcome.stageReached = tkt.stageReached;
      outcome.status = tkt.status;
      outcome.ticketNumber = tkt.ticketNumber;
      if (tkt.apiError) {
        outcome.apiError = [outcome.apiError, tkt.apiError].filter(Boolean).join(' | ');
      }
      activeStep.done({
        status: tkt.ok ? 'PASSED' : 'FAILED',
        detail: tkt.ok ? `Ticket Issued: ${tkt.ticketNumber}` : 'Ticket generation failed after PNR',
        error: tkt.ok ? '' : tkt.apiError,
        screenshot: ticketShot,
      });
      activeStep = null;
    } else {
      tracker.addStep({
        step: 'Generate Ticket',
        status: 'SKIPPED',
        detail:
          env.generateTicket === false
            ? 'Ticket generation disabled in Settings'
            : 'Skipped because booking did not complete',
      });
    }
  } catch (err) {
    const errs = apiSniffer.getErrors().map((e) => `[${e.status}] ${e.message}`).join(' | ');
    outcome.status = 'FAILED';
    outcome.apiError = [err.message, errs].filter(Boolean).join(' || ');
    const errShot = await shots.capture('error');
    if (activeStep) {
      activeStep.done({
        status: 'FAILED',
        detail: `Failed at ${outcome.stageReached}`,
        error: outcome.apiError,
        screenshot: errShot,
      });
    } else {
      tracker.addStep({
        step: outcome.stageReached || 'Error',
        status: 'FAILED',
        error: outcome.apiError,
        screenshot: errShot,
      });
    }
  }

  shots.saveNetworkLog();

  await recordOutcome({
    scenario: '02-booking',
    route: routeLabel(route),
    departureDate: dateInfo.iso,
    provider: flight.provider,
    airline: flight.airlineName,
    flightNumber: flight.flightNumber,
    price: `${flight.currency} ${flight.price}`,
    stageReached: outcome.stageReached,
    status: outcome.status,
    pnr: outcome.pnr,
    ticketNumber: outcome.ticketNumber || '',
    selectedSeat: outcome.selectedSeat || '',
    selectedBaggage: outcome.selectedBaggage || '',
    passengerName: pax.fullName,
    email: pax.email,
    apiError: outcome.apiError,
    screenshotPath: shots.folderPath,
    screenshotFolder: shots.folderName,
    screenshots: shots.getFiles(),
    steps: tracker.getSteps(),
  });

  console.log(
    `[Booking] Outcome: ${outcome.status} | Stage: ${outcome.stageReached} | PNR: ${outcome.pnr || 'N/A'} | Seat: ${outcome.selectedSeat || 'N/A'} | Bag: ${outcome.selectedBaggage || 'N/A'} | Ticket: ${outcome.ticketNumber || 'N/A'} | Folder: ${shots.folderName}`
  );

  const passed =
    outcome.status === 'PASSED' ||
    (!env.requireTicketSuccess && outcome.status === 'BOOKED_TICKET_FAILED');

  return { outcome, pax, shots, passed };
}

const targetedFlights = loadTargetedFlights();

if (targetedFlights.length > 0) {
  test.describe('02 - Targeted Flight Booking (One by One)', () => {
    test(`run full test on ${targetedFlights.length} selected flight(s)`, async ({ page }) => {
      test.setTimeout(Math.max(180_000, targetedFlights.length * 180_000));

      const apiSniffer = attachApiSniffer(page);
      const searchBar = new SearchBarPage(page);
      const resultsPage = new ResultsPage(page);
      const bookingPage = new BookingPage(page);
      const seatMapPage = new SeatMapPage(page);
      const baggagePage = new BaggagePage(page);

      let passedCount = 0;

      for (let i = 0; i < targetedFlights.length; i++) {
        const target = targetedFlights[i];
        const { routeConfig, dateInfo } = resolveTargetRouteAndDate(target);
        const label = `${target.airlineName || target.airlineCode || 'Airline'} ${target.flightNumber || ''} (${routeLabel(routeConfig)} on ${dateInfo.iso})`;
        console.log(`\n[Targeted ${i + 1}/${targetedFlights.length}] Searching fresh keys for: ${label}`);

        apiSniffer.clear();
        await searchBar.searchFlight(routeConfig, dateInfo, env.baseUrl, { legDates: target.legDates || [] });
        const waitOutcome = await resultsPage.waitForResults({
          timeoutMs: env.searchTimeoutMs,
          maxRetries: env.searchRetries,
        });

        if (!waitOutcome.ok) {
          const shots = createFlightScreenshotter(page, {
            prefix: 'booking',
            flight: target,
            route: routeLabel(routeConfig),
            departureDate: dateInfo.iso,
            apiSniffer,
          });
          const failShot = await shots.capture('search-failed');
          shots.saveNetworkLog();
          const errs = apiSniffer.getErrors().map((e) => `[${e.status}] ${e.message}`).join(' | ');
          const errMsg = errs || `Search failed: ${waitOutcome.reason}`;
          await recordOutcome({
            scenario: '02-booking',
            route: routeLabel(routeConfig),
            departureDate: dateInfo.iso,
            provider: 'travelport',
            airline: target.airlineName || target.airlineCode || '',
            flightNumber: target.flightNumber || '',
            price: target.price ? `${target.currency || 'PKR'} ${target.price}` : '',
            stageReached: 'Flight Search',
            status: 'FAILED',
            apiError: errMsg,
            screenshotPath: shots.folderPath,
            screenshotFolder: shots.folderName,
            screenshots: shots.getFiles(),
            steps: [
              {
                order: 1,
                step: 'Flight Search',
                time: new Date().toISOString(),
                durationSec: '',
                status: 'FAILED',
                detail: `${routeLabel(routeConfig)} · ${dateInfo.iso}`,
                error: errMsg,
                screenshot: failShot ? require('path').basename(failShot) : '',
              },
            ],
          });
          console.log(`[Targeted ${i + 1}/${targetedFlights.length}] Search failed: ${waitOutcome.reason}`);
          continue;
        }

        apiSniffer.clearErrors();
        const freshFlights = await resultsPage.extractAllFlights({
          routeConfig,
          dateInfo,
          apiSniffer,
          providers: selectedProviders(env),
        });

        const match = resultsPage.findMatchingFlightIndex(freshFlights, target);
        if (!match) {
          const shots = createFlightScreenshotter(page, {
            prefix: 'booking',
            flight: target,
            route: routeLabel(routeConfig),
            departureDate: dateInfo.iso,
            apiSniffer,
          });
          const nfShot = await shots.capture('flight-not-found');
          shots.saveNetworkLog();
          const nfErr = `Flight ${target.airlineName || ''} ${target.flightNumber || ''} not found in fresh search results (${freshFlights.length} flights returned).`;
          await recordOutcome({
            scenario: '02-booking',
            route: routeLabel(routeConfig),
            departureDate: dateInfo.iso,
            provider: 'travelport',
            airline: target.airlineName || target.airlineCode || '',
            flightNumber: target.flightNumber || '',
            price: target.price ? `${target.currency || 'PKR'} ${target.price}` : '',
            stageReached: 'Find Target Flight',
            status: 'FAILED',
            apiError: nfErr,
            screenshotPath: shots.folderPath,
            screenshotFolder: shots.folderName,
            screenshots: shots.getFiles(),
            steps: [
              {
                order: 1,
                step: 'Flight Search',
                time: new Date().toISOString(),
                durationSec: '',
                status: 'PASSED',
                detail: `${routeLabel(routeConfig)} · ${dateInfo.iso} (${freshFlights.length} flights returned)`,
                error: '',
                screenshot: '',
              },
              {
                order: 2,
                step: 'Select Flight',
                time: new Date().toISOString(),
                durationSec: '',
                status: 'FAILED',
                detail: `${target.airlineName || ''} ${target.flightNumber || ''}`.trim(),
                error: nfErr,
                screenshot: nfShot ? require('path').basename(nfShot) : '',
              },
            ],
          });
          console.log(`[Targeted ${i + 1}/${targetedFlights.length}] Flight not found in fresh search results.`);
          continue;
        }

        console.log(
          `[Targeted ${i + 1}/${targetedFlights.length}] Matched "${match.flight.airlineName} ${match.flight.flightNumber}" at index #${match.index} (${match.matchType})`
        );

        const res = await runSingleFlightBooking({
          page,
          apiSniffer,
          resultsPage,
          bookingPage,
          seatMapPage,
          baggagePage,
          route: routeConfig,
          dateInfo,
          flight: match.flight,
          flightIdx: match.index,
          passengerConfig: passenger,
        });

        if (res.passed) {
          passedCount++;
        }
      }

      expect(passedCount, 'At least one targeted flight booking must pass').toBeGreaterThan(0);
    });
  });
} else {
  const enabledRoutes = routes.filter((r) => r.enabled);

  test.describe('02 - End-to-End Flight Booking (1 Adult, One Way)', () => {
    for (const route of enabledRoutes) {
      test(`book flight on ${routeLabel(route)} (${tripTypeLabel(route)})`, async ({ page }) => {
        const apiSniffer = attachApiSniffer(page);
        const searchBar = new SearchBarPage(page);
        const resultsPage = new ResultsPage(page);
        const bookingPage = new BookingPage(page);
        const seatMapPage = new SeatMapPage(page);
        const baggagePage = new BaggagePage(page);
        const dateInfo = resolveRouteDate(route);

        await searchBar.searchFlight(route, dateInfo, env.baseUrl);
        const waitOutcome = await resultsPage.waitForResults({
          timeoutMs: env.searchTimeoutMs,
          maxRetries: env.searchRetries,
        });
        expect(waitOutcome.ok, `Search failed for ${route.id}: ${waitOutcome.reason}`).toBe(true);
        apiSniffer.clearErrors();

        const routeFlights = await resultsPage.extractAllFlights({
          routeConfig: route,
          dateInfo,
          apiSniffer,
          providers: selectedProviders(env),
        });
        expect(routeFlights.length).toBeGreaterThan(0);
        saveFlights(routeFlights, { merge: true });

        const effectiveBookingMode = String(process.env.PW_BOOKING_MODE || env.bookingMode || 'sample').trim();
        const effectiveMaxBookings =
          process.env.PW_MAX_BOOKINGS_PER_ROUTE !== undefined &&
          process.env.PW_MAX_BOOKINGS_PER_ROUTE !== ''
            ? Number(process.env.PW_MAX_BOOKINGS_PER_ROUTE)
            : env.maxBookingsPerRoute;

        const indices = resultsPage.pickFlightIndices(routeFlights, {
          mode: effectiveBookingMode,
          maxCount: effectiveMaxBookings,
        });

        test.setTimeout(Math.max(180_000, (indices.length + 1) * 180_000));
        console.log(
          `[Booking] Mode="${effectiveBookingMode}" selected ${indices.length} of ${routeFlights.length} flights on ${routeLabel(route)}`
        );

        const checkpoint = loadCheckpoint();
        let passedCount = 0;

        for (let pos = 0; pos < indices.length; pos++) {
          let flightIdx = indices[pos];
          let flight = routeFlights[flightIdx];
          const cpKey = `${route.id}|${dateInfo.iso}|${flight.airlineCode}|${flight.flightNumber}|${flight.offerKey || flightIdx}`;

          if (effectiveBookingMode === 'all' && checkpoint[cpKey]?.status === 'PASSED') {
            console.log(`[Booking] Skipping already-passed checkpoint: ${cpKey}`);
            passedCount++;
            continue;
          }

          if (pos > 0) {
            apiSniffer.clear();
            await searchBar.searchFlight(route, dateInfo, env.baseUrl);
            const reSearch = await resultsPage.waitForResults({
              timeoutMs: env.searchTimeoutMs,
              maxRetries: env.searchRetries,
            });
            expect(reSearch.ok).toBe(true);
            apiSniffer.clearErrors();

            const freshFlights = await resultsPage.extractAllFlights({
              routeConfig: route,
              dateInfo,
              apiSniffer,
              providers: selectedProviders(env),
            });
            let reMatch = resultsPage.findMatchingFlightIndex(freshFlights, flight);
            if (!reMatch && effectiveBookingMode === 'unique') {
              const targetAirline = String(flight.airlineName || flight.airlineCode || '')
                .replace(/\s+/g, ' ')
                .trim()
                .toLowerCase();
              const targetStops = Number.isFinite(Number(flight.stops)) ? Number(flight.stops) : 0;
              const altIdx = freshFlights.findIndex((f) => {
                const a = String(f.airlineName || f.airlineCode || '')
                  .replace(/\s+/g, ' ')
                  .trim()
                  .toLowerCase();
                const s = Number.isFinite(Number(f.stops)) ? Number(f.stops) : 0;
                return a === targetAirline && s === targetStops;
              });
              if (altIdx !== -1) {
                reMatch = { index: altIdx, flight: freshFlights[altIdx], matchType: 'airline-stops' };
              }
            }
            if (reMatch) {
              flight = reMatch.flight;
              flightIdx = reMatch.index;
            }
          }

          const res = await runSingleFlightBooking({
            page,
            apiSniffer,
            resultsPage,
            bookingPage,
            seatMapPage,
            baggagePage,
            route,
            dateInfo,
            flight,
            flightIdx,
            passengerConfig: passenger,
          });

          markCheckpoint(cpKey, {
            status: res.outcome.status,
            pnr: res.outcome.pnr,
            ticketNumber: res.outcome.ticketNumber || '',
          });

          if (res.passed) {
            passedCount++;
          }
        }

        expect(passedCount, `At least one booking must pass on ${route.id}`).toBeGreaterThan(0);
      });
    }
  });
}
