/**
 * Trip types supported by TripPlanner.pk's search bar ("Trip" dropdown):
 *   oneway    -> "One way"    (API type 0)  1 leg:  from -> to
 *   return    -> "Return"     (API type 1)  2 legs: from -> to, to -> from
 *   multicity -> "Multi City" (API type 2)  2-3 legs from `route.legs`
 *
 * Route config (config/routes.json):
 *   oneway:    { tripType: "oneway", from, fromQuery, to, toQuery, departInDays | exactDate }
 *   return:    { tripType: "return", from, fromQuery, to, toQuery, departInDays | exactDate,
 *                returnAfterDays (default 7) | returnExactDate }
 *   multicity: { tripType: "multicity", legs: [{ from, fromQuery, to, toQuery, departInDays | exactDate }, ...] }
 *              (from/to are kept equal to the first leg's from and last leg's to)
 */
const { resolveRouteDate, parseIsoDate, getFutureDate, addDays } = require('./dateHelper');

const TRIP_TYPES = {
  oneway: { label: 'One Way', uiOption: 'One way', apiType: 0 },
  return: { label: 'Round Trip', uiOption: 'Return', apiType: 1 },
  multicity: { label: 'Multi City', uiOption: 'Multi City', apiType: 2 },
};

function normalizeTripType(value) {
  const v = String(value || '').trim().toLowerCase().replace(/[\s_-]+/g, '');
  if (['return', 'roundtrip', 'round', 'rt'].includes(v)) return 'return';
  if (['multicity', 'multi', 'mc'].includes(v)) return 'multicity';
  return 'oneway';
}

function tripTypeLabel(route) {
  return TRIP_TYPES[normalizeTripType(route?.tripType)].label;
}

function legDate(leg, fallbackDays) {
  if (leg && leg.exactDate) return parseIsoDate(leg.exactDate);
  const days = Number.isFinite(Number(leg?.departInDays)) ? Number(leg.departInDays) : fallbackDays;
  return getFutureDate(days);
}

/**
 * Resolve every leg of a route with its date.
 * @param {object} route  routes.json entry
 * @param {{ departureIso?: string, legDates?: string[] }} [opts]
 *   departureIso: overrides leg 1's date (later legs keep their gap to leg 1 unless they have exact dates)
 *   legDates:     explicit ISO dates per leg (e.g. from a saved flight), used when valid and not in the past
 * @returns {Array<{ from, fromQuery, to, toQuery, dateInfo }>}
 */
function getTripLegs(route, { departureIso = '', legDates = [] } = {}) {
  const type = normalizeTripType(route?.tripType);
  const todayIso = getFutureDate(0).iso;
  const explicit = (i) => {
    const iso = String(legDates?.[i] || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return null;
    try {
      const d = parseIsoDate(iso);
      return d.iso >= todayIso ? d : null;
    } catch {
      return null;
    }
  };

  let legs;
  if (type === 'multicity') {
    const cfgLegs = Array.isArray(route?.legs) && route.legs.length >= 2 ? route.legs.slice(0, 3) : null;
    if (!cfgLegs) {
      throw new Error(`Multi City route "${route?.id}" needs 2 or 3 legs in "legs".`);
    }
    legs = cfgLegs.map((l, i) => ({
      from: String(l.from || '').toUpperCase(),
      fromQuery: l.fromQuery || l.from,
      to: String(l.to || '').toUpperCase(),
      toQuery: l.toQuery || l.to,
      dateInfo: legDate(l, 25 + i * 5),
    }));
  } else {
    const outbound = {
      from: String(route.from || '').toUpperCase(),
      fromQuery: route.fromQuery || route.from,
      to: String(route.to || '').toUpperCase(),
      toQuery: route.toQuery || route.to,
      dateInfo: resolveRouteDate(route),
    };
    legs = [outbound];
    if (type === 'return') {
      const stay = Number.isFinite(Number(route.returnAfterDays)) ? Math.max(0, Number(route.returnAfterDays)) : 7;
      legs.push({
        from: outbound.to,
        fromQuery: outbound.toQuery,
        to: outbound.from,
        toQuery: outbound.fromQuery,
        dateInfo: route.returnExactDate ? parseIsoDate(route.returnExactDate) : addDays(outbound.dateInfo, stay),
        relativeToFirst: !route.returnExactDate ? stay : null,
      });
    }
  }

  // Override leg 1 (targeted re-search of a saved flight) and keep relative gaps for later legs
  if (departureIso) {
    try {
      const dep = parseIsoDate(departureIso);
      const shift = Math.round((dep.dateObj - legs[0].dateInfo.dateObj) / 86400000);
      legs[0].dateInfo = dep;
      for (let i = 1; i < legs.length; i++) {
        const isExact = type === 'multicity' ? Boolean(route.legs[i]?.exactDate) : Boolean(route.returnExactDate);
        if (!isExact) legs[i].dateInfo = addDays(legs[i].dateInfo, shift);
      }
    } catch {}
  }

  legs.forEach((leg, i) => {
    const d = explicit(i);
    if (d) leg.dateInfo = d;
  });

  // Each leg must be on or after the previous one
  for (let i = 1; i < legs.length; i++) {
    if (legs[i].dateInfo.iso < legs[i - 1].dateInfo.iso) {
      legs[i].dateInfo = legs[i - 1].dateInfo;
    }
  }

  return legs.map(({ relativeToFirst, ...rest }) => rest);
}

/** Short label used in reports, folders and the dashboard: ISB-KHI, ISB-KHI-ISB, ISB-KHI-DXB. */
function routeLabel(route) {
  const type = normalizeTripType(route?.tripType);
  if (type === 'return') return `${route.from}-${route.to}-${route.from}`;
  if (type === 'multicity' && Array.isArray(route.legs) && route.legs.length) {
    const codes = [route.legs[0].from];
    for (const l of route.legs) codes.push(l.to);
    return codes.map((c) => String(c || '').toUpperCase()).join('-');
  }
  return `${route.from}-${route.to}`;
}

module.exports = { TRIP_TYPES, normalizeTripType, tripTypeLabel, getTripLegs, routeLabel };
