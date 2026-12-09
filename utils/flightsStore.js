const fs = require('fs');
const path = require('path');

const DATA_DIR = path.resolve(__dirname, '..', 'data');
const JS_STORE_PATH = path.join(DATA_DIR, 'collected-flights.js');
const JSON_STORE_PATH = path.join(DATA_DIR, 'collected-flights.json');

/**
 * Normalize raw flight items from `/restfull-api/search/flights` into a clean, consistent shape.
 * @param {Array<object>} rawFlights
 * @param {{ routeId: string, origin: string, destination: string, departureDate: string }} context
 */
/**
 * Split a flat segment list into trip legs the same way the site does (utils/flightLegs.js there):
 * a new leg starts at the first later segment departing from the next searched leg's origin.
 * @param {Array<object>} segments
 * @param {Array<{ from: string }>} searchLegs
 */
function splitIntoLegs(segments, searchLegs) {
  if (!Array.isArray(searchLegs) || searchLegs.length <= 1) return [segments];
  const splits = [];
  let cursor = 1;
  for (const leg of searchLegs.slice(1)) {
    const code = String(leg.from || '').toUpperCase();
    const idx = segments.findIndex((s, i) => i >= cursor && String(s.departure?.location_code || '').toUpperCase() === code);
    if (idx === -1) break;
    splits.push(idx);
    cursor = idx + 1;
  }
  const bounds = [0, ...splits, segments.length];
  const legs = [];
  for (let i = 0; i < bounds.length - 1; i++) {
    const part = segments.slice(bounds[i], bounds[i + 1]);
    if (part.length) legs.push(part);
  }
  return legs.length ? legs : [segments];
}

/**
 * @param {Array<object>} rawFlights
 * @param {{ routeId: string, origin: string, destination: string, departureDate: string,
 *           tripType?: string, routeLabel?: string, searchLegs?: Array<{ from: string, to: string, date: string }> }} context
 */
function normalizeApiFlights(rawFlights, context) {
  const collectedAt = new Date().toISOString();
  const searchLegs = Array.isArray(context.searchLegs) ? context.searchLegs : [];
  const tripType = context.tripType || 'oneway';

  return rawFlights.map((flight, index) => {
    const segments = Array.isArray(flight.segments) ? flight.segments : [];
    const firstSeg = segments[0] || {};
    const legSegments = splitIntoLegs(segments, searchLegs);
    const firstLeg = legSegments[0] || segments;
    // For a round trip the "destination" is where the first leg ends, not back home
    const mainLastSeg =
      tripType === 'return' ? firstLeg[firstLeg.length - 1] || firstSeg : segments[segments.length - 1] || firstSeg;
    const lastSeg = mainLastSeg;
    const firstOpt = Array.isArray(firstSeg.options) && firstSeg.options[0] ? firstSeg.options[0] : {};

    const airlineNames = [...new Set(segments.map((s) => s.airline_name).filter(Boolean))];
    const carriers = [...new Set(segments.map((s) => s.carrier).filter(Boolean))];
    const flightNumbers = segments
      .map((s) => `${s.carrier || ''}${s.flight_number || ''}`.trim())
      .filter(Boolean);

    // Connections happen inside a leg only (the gap between legs is not a stop)
    const layovers = legSegments.flatMap((leg) =>
      leg.length > 1 ? leg.slice(0, -1).map((s) => s.arrival?.location_code).filter(Boolean) : []
    );
    const legs = legSegments.map((leg, li) => {
      const a = leg[0] || {};
      const b = leg[leg.length - 1] || a;
      return {
        from: a.departure?.location_code || searchLegs[li]?.from || '',
        to: b.arrival?.location_code || searchLegs[li]?.to || '',
        date: searchLegs[li]?.date || '',
        departureDate: a.departure?.date || '',
        departureTime: a.departure?.time || '',
        arrivalTime: b.arrival?.time || '',
        stops: Math.max(0, leg.length - 1),
        flightNumber: leg.map((s) => `${s.carrier || ''}${s.flight_number || ''}`.trim()).filter(Boolean).join(' -> '),
      };
    });

    const adultBag = firstOpt.baggage?.Adult || null;
    const baggageSummary = adultBag?.baggage
      ? `${adultBag.baggage} ${adultBag.unit || ''}`.trim()
      : (adultBag?.text || 'Check fare rules');

    return {
      index,
      routeId: context.routeId,
      route: context.routeLabel || `${context.origin}-${context.destination}`,
      tripType,
      origin: firstSeg.departure?.location_code || context.origin,
      destination: lastSeg.arrival?.location_code || context.destination,
      departureDate: firstSeg.departure?.date || context.departureDate,
      departureDateIso: context.departureDate,
      provider: flight.provider || flight.flight_name || 'unknown',
      travelType: flight.travel_type || 'international',
      offerKey: flight.key || firstOpt.rph || null,
      airlineName: airlineNames.join(' / ') || 'Unknown Airline',
      airlineCode: carriers.join('/') || '',
      flightNumbers,
      flightNumber: flightNumbers.join(' -> '),
      // Most stops on any one leg (a round trip of two non-stop legs is still non-stop)
      stops: legs.length ? Math.max(...legs.map((l) => l.stops)) : Math.max(0, segments.length - 1),
      layovers,
      legs,
      legDates: legs.map((l) => l.date).filter(Boolean),
      returnDateIso: tripType === 'return' ? (searchLegs[1]?.date || '') : '',
      departureAirport: firstSeg.departure?.location || context.origin,
      departureTime: firstSeg.departure?.time || '',
      arrivalAirport: lastSeg.arrival?.location || context.destination,
      arrivalTime: lastSeg.arrival?.time || '',
      segmentDurations: segments.map((s) => s.duration).filter(Boolean),
      cabinClass: firstOpt.cabin_class || 'Economy',
      fareFamily: firstOpt.sub_category || '',
      fareBasisCode: firstOpt.fare_basis_code || '',
      baggage: baggageSummary,
      changePenalty: firstOpt.penalty_details?.changes?.amount ?? null,
      refundPenalty: firstOpt.penalty_details?.refund?.amount ?? null,
      price: flight.fare_price ?? flight.fare ?? firstOpt.price?.value ?? null,
      currency: flight.currency || firstOpt.price?.currency || 'PKR',
      segmentsCount: segments.length,
      segments: segments.map((s) => ({
        airlineName: s.airline_name,
        carrier: s.carrier,
        flightNumber: s.flight_number,
        duration: s.duration,
        from: s.departure?.location_code,
        fromTime: s.departure?.time,
        to: s.arrival?.location_code,
        toTime: s.arrival?.time,
      })),
      collectedAt,
    };
  });
}

function buildDedupeKey(f) {
  return [
    f.route,
    f.departureDateIso || f.departureDate,
    f.provider,
    f.airlineCode,
    f.flightNumber,
    f.departureTime,
    f.arrivalTime,
    f.price,
    f.offerKey || '',
    // UI-scraped fallback rows have no flight number/offer key: keep each card distinct
    (!f.flightNumber && !f.offerKey) ? (f.rawText || f.index) : '',
  ].join('|');
}

function loadFlights() {
  if (!fs.existsSync(JSON_STORE_PATH)) {
    return [];
  }
  try {
    const data = JSON.parse(fs.readFileSync(JSON_STORE_PATH, 'utf8'));
    return Array.isArray(data) ? data : [];
  } catch {
    return [];
  }
}

/**
 * Save normalized flights into both `data/collected-flights.js` (JS module exporting `{ flights }`)
 * and `data/collected-flights.json` (pure JSON array).
 * @param {Array<object>} newFlights
 * @param {{ merge?: boolean }} options
 */
function saveFlights(newFlights, { merge = true } = {}) {
  fs.mkdirSync(DATA_DIR, { recursive: true });

  const existing = merge ? loadFlights() : [];
  const map = new Map();

  for (const item of existing) {
    map.set(buildDedupeKey(item), item);
  }
  for (const item of newFlights) {
    map.set(buildDedupeKey(item), item);
  }

  const flights = Array.from(map.values());

  fs.writeFileSync(JSON_STORE_PATH, JSON.stringify(flights, null, 2), 'utf8');

  const jsContent =
    `// Auto-generated by TripPlanner.pk Playwright Flight Collector\n` +
    `// Last updated: ${new Date().toISOString()}\n` +
    `// Total flights: ${flights.length}\n\n` +
    `const flights = ${JSON.stringify(flights, null, 2)};\n\n` +
    `module.exports = { flights };\n`;

  fs.writeFileSync(JS_STORE_PATH, jsContent, 'utf8');

  return {
    totalSaved: flights.length,
    jsPath: JS_STORE_PATH,
    jsonPath: JSON_STORE_PATH,
  };
}

module.exports = {
  JS_STORE_PATH,
  JSON_STORE_PATH,
  normalizeApiFlights,
  loadFlights,
  saveFlights,
};
