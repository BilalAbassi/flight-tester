/**
 * Provider filter shared by all scenarios, driven by config/env.json:
 *   "travelportOnly": true  -> Travelport flights
 *   "piaOnly":        true  -> PIA's own flights (API provider "piaAirline")
 *   "airblueOnly":    true  -> Airblue flights (API provider "airblue" / "airblue_airline")
 * Several can be ticked together (e.g. PIA + Airblue). None ticked = all providers.
 */

const PROVIDERS = [
  { key: 'travelport', envKey: 'travelportOnly', label: 'Travelport' },
  { key: 'pia', envKey: 'piaOnly', label: 'PIA' },
  { key: 'airblue', envKey: 'airblueOnly', label: 'Airblue' },
];

/** Normalize a raw API provider ("travelport", "piaAirline", "airblue_airline", ...) to a key. */
function providerKey(provider) {
  const p = String(provider || '').trim().toLowerCase();
  if (!p || p === 'unknown') return 'unknown';
  if (p.includes('travelport')) return 'travelport';
  if (p.startsWith('pia') || p.includes('hitit')) return 'pia';
  if (p.includes('airblue')) return 'airblue';
  return p;
}

/** Provider keys selected in env (empty array = no filter, test every provider). */
function selectedProviders(env = {}) {
  return PROVIDERS.filter((p) => env[p.envKey] === true).map((p) => p.key);
}

function describeSelection(keys) {
  if (!keys || keys.length === 0) return 'all providers';
  return keys.map((k) => PROVIDERS.find((p) => p.key === k)?.label || k).join(' + ');
}

/**
 * Keep only flights whose provider is in `keys`. Flights scraped from the page (provider "unknown")
 * are kept because their provider cannot be told apart.
 */
function filterByProviders(flights, keys) {
  if (!Array.isArray(keys) || keys.length === 0) return flights;
  return flights.filter((f) => {
    const k = providerKey(f.provider);
    return k === 'unknown' || keys.includes(k);
  });
}

module.exports = { PROVIDERS, providerKey, selectedProviders, describeSelection, filterByProviders };
