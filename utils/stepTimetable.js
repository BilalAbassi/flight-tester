const path = require('path');

function createStepTracker() {
  const steps = [];

  function addStep({
    step,
    status = 'PASSED',
    detail = '',
    error = '',
    screenshot = '',
    time = new Date().toISOString(),
    durationSec = '',
  }) {
    steps.push({
      order: steps.length + 1,
      step,
      time,
      durationSec,
      status,
      detail,
      error,
      screenshot: screenshot ? path.basename(String(screenshot)) : '',
    });
  }

  function startStep(stepName) {
    const startedAt = Date.now();
    const startedIso = new Date(startedAt).toISOString();
    return {
      done({ status = 'PASSED', detail = '', error = '', screenshot = '' } = {}) {
        const durationSec = Number(((Date.now() - startedAt) / 1000).toFixed(1));
        addStep({
          step: stepName,
          status,
          detail,
          error,
          screenshot,
          time: startedIso,
          durationSec,
        });
      },
    };
  }

  return {
    addStep,
    startStep,
    getSteps: () => [...steps],
  };
}

function findShot(screenshots = [], patterns = []) {
  for (const pat of patterns) {
    const found = screenshots.find((s) => path.basename(String(s)).toLowerCase().includes(pat.toLowerCase()));
    if (found) return path.basename(String(found));
  }
  return '';
}

function findCalls(calls = [], urlSubstr) {
  return calls.filter((c) => String(c.url || c.shortUrl || '').toLowerCase().includes(urlSubstr.toLowerCase()));
}

function formatCallErr(c) {
  if (!c || c.ok) return '';
  return `[${c.status}] ${c.message || 'Request failed'}`.trim();
}

/**
 * Return stored `row.Steps` or build a complete step-by-step timetable from
 * `row` metadata, captured screenshot filenames, and `network-log.json` calls.
 */
function buildStepsFromRecord(row = {}, networkCalls = []) {
  if (Array.isArray(row.Steps) && row.Steps.length > 0) {
    return row.Steps;
  }

  const calls = Array.isArray(networkCalls) ? networkCalls : [];
  const shots = Array.isArray(row.Screenshots) ? row.Screenshots : [];
  const scenario = row.Scenario || '02-booking';
  const stage = String(row.StageReached || '').toLowerCase();
  const overallStatus = String(row.Status || '');
  const rawApiErr = String(row.ApiError || '');

  const searchCalls = findCalls(calls, '/search/flights');
  const seatCalls = findCalls(calls, 'seat-map');
  const bagCalls = findCalls(calls, 'ancillary-items');
  const bookCalls = findCalls(calls, '/customer/booking').filter((c) => !String(c.url || '').includes('seat-map'));
  const ticketCalls = findCalls(calls, 'createticket');

  const lastSearchOk = [...searchCalls].reverse().find((c) => c.ok) || searchCalls[searchCalls.length - 1];
  const lastSearchErr = searchCalls.find((c) => !c.ok);
  const lastSeat = seatCalls[seatCalls.length - 1];
  const lastBag = bagCalls[bagCalls.length - 1];
  const lastBook = bookCalls[bookCalls.length - 1];
  const lastTicket = ticketCalls[ticketCalls.length - 1];

  const steps = [];
  const push = (step, status, detail = '', error = '', screenshot = '', callObj = null) => {
    steps.push({
      order: steps.length + 1,
      step,
      time: callObj?.timestamp || row.Timestamp || '',
      durationSec: '',
      status,
      detail,
      error,
      screenshot,
    });
  };

  if (scenario === '03-seatmap' || scenario === '04-baggage') {
    const searchFailed = stage.includes('search') && overallStatus === 'FAILED';
    push(
      'Flight Search',
      searchFailed ? 'FAILED' : 'PASSED',
      `${row.Route || ''} on ${row.DepartureDate || ''}`,
      searchFailed ? rawApiErr : '',
      findShot(shots, ['search-results', 'search-failed']),
      lastSearchOk || lastSearchErr
    );
    push(
      'Select Flight',
      searchFailed ? 'SKIPPED' : 'PASSED',
      `${row.Airline || ''} ${row.FlightNumber || ''} (${row.Price || ''})`.trim(),
      '',
      ''
    );
    push(
      'Passenger Details',
      searchFailed ? 'SKIPPED' : 'PASSED',
      row.PassengerName ? `Traveler: ${row.PassengerName}` : 'Filled traveler form',
      '',
      findShot(shots, ['passengers-filled'])
    );
    push(
      'Options Page',
      searchFailed ? 'SKIPPED' : 'PASSED',
      'Opened Enhance Your Travel Experience',
      '',
      findShot(shots, ['options'])
    );

    if (scenario === '03-seatmap') {
      const hasSeat = Boolean(row.SelectedSeat);
      const st = hasSeat ? 'PASSED' : overallStatus === 'UNAVAILABLE_FOR_CARRIER' ? 'NOT_AVAILABLE' : 'FAILED';
      push(
        'Seat Map',
        st,
        hasSeat ? `Selected Seat: ${row.SelectedSeat}` : 'No seat map available for this flight',
        !hasSeat ? formatCallErr(lastSeat) || rawApiErr : '',
        findShot(shots, ['seat-selected', 'seatmap-loaded']),
        lastSeat
      );
    } else {
      const hasBag = Boolean(row.SelectedBaggage);
      const st = hasBag ? 'PASSED' : overallStatus === 'UNAVAILABLE_FOR_CARRIER' ? 'NOT_AVAILABLE' : 'FAILED';
      push(
        'Additional Baggage',
        st,
        hasBag ? `Selected: ${row.SelectedBaggage}` : 'No extra baggage options offered by this airline',
        !hasBag ? formatCallErr(lastBag) || rawApiErr : '',
        findShot(shots, ['baggage-selected', 'baggage-loaded']),
        lastBag
      );
    }
    return steps;
  }

  // Default 02-booking 10-step timetable
  const searchShot = findShot(shots, ['search-results', 'search-failed', 'flight-not-found']);
  const errShot = findShot(shots, ['error']);

  const failedAtSearch = stage.includes('flight search') || stage.includes('find target');
  const failedAtSelect = stage === 'select flight';
  const failedAtPax = stage.includes('passenger');
  const failedAtOptions = stage === 'options';
  const failedAtReview = stage === 'review';
  const failedAtPayment = stage === 'payment' || stage.includes('submit booking');
  const failedAtTicket = stage.includes('ticket failed') || overallStatus === 'BOOKED_TICKET_FAILED';

  const reachedPax = !failedAtSearch && !failedAtSelect;
  const reachedOptions =
    reachedPax &&
    (!failedAtPax || Boolean(findShot(shots, ['options', 'seatmap', 'baggage', 'review', 'payment', 'booking-'])));
  const reachedReview =
    reachedOptions &&
    !failedAtPax &&
    (!failedAtOptions || Boolean(findShot(shots, ['review', 'payment', 'booking-'])));
  const reachedPayment =
    reachedReview && !failedAtReview && (stage === 'payment' || stage.includes('booking') || stage.includes('ticket') || Boolean(findShot(shots, ['payment', 'booking-'])));
  const reachedSubmit =
    reachedPayment && (stage.includes('booking') || stage.includes('ticket') || stage.includes('submit') || Boolean(findShot(shots, ['booking-confirmed', 'booking-outcome'])));

  // 1. Flight Search
  if (stage.includes('flight search')) {
    push('Flight Search', 'FAILED', `${row.Route || ''} · ${row.DepartureDate || ''}`, rawApiErr || formatCallErr(lastSearchErr), searchShot, lastSearchErr);
  } else {
    push('Flight Search', 'PASSED', `${row.Route || ''} · ${row.DepartureDate || ''}`, '', searchShot, lastSearchOk);
  }

  // 2. Select Flight
  if (stage.includes('flight search')) {
    push('Select Flight', 'SKIPPED', 'Stopped at Flight Search', '', '');
  } else if (stage.includes('find target') || failedAtSelect) {
    push('Select Flight', 'FAILED', `${row.Airline || ''} ${row.FlightNumber || ''}`.trim(), rawApiErr, errShot || searchShot);
  } else {
    push('Select Flight', 'PASSED', `${row.Airline || ''} ${row.FlightNumber || ''} · ${row.Price || ''}`.trim(), '', searchShot);
  }

  // 3. Passenger Details
  const paxShot = findShot(shots, ['passengers-filled']);
  if (!reachedPax) {
    push('Passenger Details', 'SKIPPED', 'Stopped before passenger form', '', '');
  } else if (failedAtPax) {
    push('Passenger Details', 'FAILED', row.PassengerName ? `Traveler: ${row.PassengerName}` : '', rawApiErr, errShot || paxShot);
  } else {
    push('Passenger Details', 'PASSED', row.PassengerName ? `Traveler: ${row.PassengerName}` : 'Filled traveler info', '', paxShot);
  }

  // 4. Options Page
  const optShot = findShot(shots, ['options']);
  if (!reachedOptions) {
    push('Options Page', 'SKIPPED', 'Did not reach Options page', '', '');
  } else if (failedAtOptions) {
    push('Options Page', 'FAILED', 'Stopped on Options page', rawApiErr, errShot || optShot);
  } else {
    push('Options Page', 'PASSED', 'Loaded Seat & Baggage options', '', optShot);
  }

  // 5. Seat Map
  const seatLoadedShot = findShot(shots, ['seatmap-loaded']);
  const seatPickedShot = findShot(shots, ['seat-selected']);
  if (!reachedOptions) {
    push('Seat Map', 'SKIPPED', 'Did not reach Options page', '', '');
  } else if (row.SelectedSeat) {
    push('Seat Map', 'PASSED', `Selected Seat: ${row.SelectedSeat}`, '', seatPickedShot || seatLoadedShot, lastSeat);
  } else if (seatLoadedShot || lastSeat || reachedReview) {
    const seatErr = formatCallErr(lastSeat);
    push(
      'Seat Map',
      'NOT_AVAILABLE',
      'No seat map available for this flight',
      seatErr,
      seatLoadedShot,
      lastSeat
    );
  } else {
    push('Seat Map', 'SKIPPED', 'Seat selection disabled or skipped', '', '');
  }

  // 6. Additional Baggage
  const bagLoadedShot = findShot(shots, ['baggage-loaded']);
  const bagPickedShot = findShot(shots, ['baggage-selected']);
  const bagApiErr = formatCallErr(lastBag) || (rawApiErr.match(/\[422\][^\n|]*/)?.[0] || '').trim();
  if (!reachedOptions) {
    push('Additional Baggage', 'SKIPPED', 'Did not reach Options page', '', '');
  } else if (row.SelectedBaggage) {
    push('Additional Baggage', 'PASSED', `Selected: ${row.SelectedBaggage}`, '', bagPickedShot || bagLoadedShot, lastBag);
  } else if (bagLoadedShot || lastBag || reachedReview) {
    push(
      'Additional Baggage',
      'NOT_AVAILABLE',
      'No extra baggage options offered by this airline',
      bagApiErr,
      bagLoadedShot,
      lastBag
    );
  } else {
    push('Additional Baggage', 'SKIPPED', 'Baggage selection disabled or skipped', '', '');
  }

  // 7. Review
  const revShot = findShot(shots, ['review']);
  if (!reachedReview) {
    push('Review', 'SKIPPED', 'Did not reach Review', '', '');
  } else if (failedAtReview) {
    push('Review', 'FAILED', 'Stopped on Review step', rawApiErr, errShot || revShot);
  } else {
    push('Review', 'PASSED', 'Reviewed itinerary & total price', '', revShot);
  }

  // 8. Payment
  const payShot = findShot(shots, ['payment']);
  if (!reachedPayment) {
    push('Payment', 'SKIPPED', 'Did not reach Payment', '', '');
  } else if (failedAtPayment && !reachedSubmit) {
    push('Payment', 'FAILED', 'Stopped on Payment step', rawApiErr, errShot || payShot);
  } else {
    push('Payment', 'PASSED', 'Opened Payment options', '', payShot);
  }

  // 9. Submit Booking (PNR)
  const bookShot = findShot(shots, ['booking-confirmed', 'booking-outcome']);
  if (!reachedSubmit) {
    push('Submit Booking (PNR)', 'SKIPPED', 'Booking not submitted', '', '');
  } else if (failedAtPayment || (overallStatus === 'FAILED' && !failedAtTicket)) {
    const bookErr = formatCallErr(lastBook) || rawApiErr;
    push(
      'Submit Booking (PNR)',
      'FAILED',
      row.PNR ? `Partial PNR: ${row.PNR} (booking save failed)` : 'Booking submission failed',
      bookErr,
      bookShot || errShot,
      lastBook
    );
  } else {
    push(
      'Submit Booking (PNR)',
      'PASSED',
      row.PNR ? `PNR Created: ${row.PNR}` : 'Booking Created',
      '',
      bookShot,
      lastBook
    );
  }

  // 10. Generate Ticket
  const ticketShot = findShot(shots, ['ticket-generated', 'ticket-response']);
  if (!reachedSubmit || (overallStatus === 'FAILED' && !failedAtTicket)) {
    push('Generate Ticket', 'SKIPPED', 'Skipped because booking did not complete', '', '');
  } else if (row.TicketNumber) {
    push('Generate Ticket', 'PASSED', `Ticket Issued: ${row.TicketNumber}`, '', ticketShot, lastTicket);
  } else if (failedAtTicket || ticketShot || lastTicket) {
    const tktErr =
      formatCallErr(lastTicket) ||
      (rawApiErr.match(/\[400\]\s*INVALID ND LINKAGE[^\n|]*/i)?.[0] || '') ||
      rawApiErr;
    push(
      'Generate Ticket',
      'FAILED',
      'Ticket generation failed after PNR',
      tktErr,
      ticketShot || errShot,
      lastTicket
    );
  } else {
    push('Generate Ticket', 'SKIPPED', 'Ticket generation disabled or skipped', '', '');
  }

  return steps;
}

module.exports = {
  createStepTracker,
  buildStepsFromRecord,
};
