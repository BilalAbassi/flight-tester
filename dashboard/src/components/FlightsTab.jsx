import React, { useMemo, useState } from 'react';

function flightKey(f) {
  return `${f.route || ''}|${f.departureDateIso || f.departureDate || ''}|${f.airlineCode || ''}|${f.flightNumber || ''}|${f.departureTime || ''}|${f.index ?? ''}`;
}

// Friendly provider names: "travelport" -> Travelport, "piaAirline" -> PIA, "airblue" / "airblue_airline" -> Airblue
function providerLabel(provider) {
  const p = String(provider || '').trim().toLowerCase();
  if (!p || p === 'unknown') return 'Unknown';
  if (p.includes('travelport')) return 'Travelport';
  if (p.startsWith('pia') || p.includes('hitit')) return 'PIA';
  if (p.includes('airblue')) return 'Airblue';
  return p
    .replace(/_airline$/, '')
    .split(/[_\s-]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

function providerBadgeClass(label) {
  if (label === 'Travelport') return 'badge badge-blue';
  if (label === 'PIA') return 'badge badge-green';
  if (label === 'Airblue') return 'badge badge-amber';
  return 'badge badge-gray';
}

function toTargetPayload(f) {
  return {
    routeId: f.routeId || '',
    route: f.route || '',
    origin: f.origin || '',
    destination: f.destination || '',
    departureDateIso: f.departureDateIso || '',
    departureDate: f.departureDate || '',
    airlineName: f.airlineName || '',
    airlineCode: f.airlineCode || '',
    provider: f.provider || '',
    flightNumber: f.flightNumber || '',
    departureTime: f.departureTime || '',
    stops: f.stops ?? 0,
    price: f.price ?? 0,
    currency: f.currency || 'PKR',
    tripType: f.tripType || 'oneway',
    legDates: Array.isArray(f.legDates) ? f.legDates : [],
    returnDateIso: f.returnDateIso || '',
    legs: Array.isArray(f.legs) ? f.legs.map((l) => ({ from: l.from, to: l.to, date: l.date })) : [],
  };
}

const TRIP_LABELS = { oneway: 'One Way', return: 'Round Trip', multicity: 'Multi City' };
function tripLabel(f) {
  return TRIP_LABELS[f.tripType] || 'One Way';
}

// Saved flights with more than one leg (round trip / multi city)
function multiLegs(f) {
  return Array.isArray(f.legs) && f.legs.length > 1 ? f.legs : null;
}

function stopsText(stops) {
  return stops === 0 ? 'Non-stop' : `${stops} stop${stops > 1 ? 's' : ''}`;
}

export default function FlightsTab({
  flights,
  updatedAt,
  runState,
  onTestFlights,
  onDeleteFlight,
  onDeleteSelectedFlights,
  onClearFlights,
}) {
  const [search, setSearch] = useState('');
  const [routeFilter, setRouteFilter] = useState('ALL');
  const [airlineFilter, setAirlineFilter] = useState('ALL');
  const [stopsFilter, setStopsFilter] = useState('ALL');
  const [providerFilter, setProviderFilter] = useState('ALL');
  const [sortBy, setSortBy] = useState('price-asc');
  const [expandedKey, setExpandedKey] = useState(null);
  const [selectedKeys, setSelectedKeys] = useState(() => new Set());
  const [uniqueOnly, setUniqueOnly] = useState(false);
  const [headed, setHeaded] = useState(true);
  const [busyDelete, setBusyDelete] = useState(false);

  const indexedFlights = useMemo(
    () => flights.map((f, _originalIndex) => ({ ...f, _originalIndex })),
    [flights]
  );

  const uniqueRoutes = useMemo(() => [...new Set(indexedFlights.map((f) => f.route).filter(Boolean))], [indexedFlights]);
  const airlineCounts = useMemo(() => {
    const map = {};
    for (const f of indexedFlights) {
      if (routeFilter !== 'ALL' && f.route !== routeFilter) continue;
      if (f.airlineName) map[f.airlineName] = (map[f.airlineName] || 0) + 1;
    }
    return Object.entries(map).sort((a, b) => b[1] - a[1]);
  }, [indexedFlights, routeFilter]);
  const uniqueProviders = useMemo(
    () => [...new Set(indexedFlights.map((f) => providerLabel(f.provider)))].sort(),
    [indexedFlights]
  );
  const uniqueAirlines = useMemo(
    () => [...new Set(indexedFlights.map((f) => f.airlineName).filter(Boolean))].sort(),
    [indexedFlights]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = indexedFlights.filter((f) => {
      if (routeFilter !== 'ALL' && f.route !== routeFilter) return false;
      if (airlineFilter !== 'ALL' && f.airlineName !== airlineFilter) return false;
      if (providerFilter !== 'ALL' && providerLabel(f.provider) !== providerFilter) return false;
      if (stopsFilter !== 'ALL') {
        if (stopsFilter === '2+' && (f.stops ?? 0) < 2) return false;
        if (stopsFilter !== '2+' && String(f.stops ?? 0) !== stopsFilter) return false;
      }
      if (q) {
        const hay = `${f.airlineName} ${f.flightNumber} ${f.route} ${f.fareFamily} ${f.provider} ${providerLabel(f.provider)}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      if (sortBy === 'price-asc') return (a.price || 0) - (b.price || 0);
      if (sortBy === 'price-desc') return (b.price || 0) - (a.price || 0);
      if (sortBy === 'stops') return (a.stops || 0) - (b.stops || 0);
      return 0;
    });
  }, [indexedFlights, search, routeFilter, airlineFilter, providerFilter, stopsFilter, sortBy]);

  const uniqueFilteredFlights = useMemo(() => {
    const seen = new Set();
    const out = [];
    for (const f of filtered) {
      const routeKey = String(f.route || '').trim().toLowerCase();
      const airlineKey = String(f.airlineName || f.airlineCode || '')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();
      const stopsKey = Number.isFinite(Number(f.stops)) ? Number(f.stops) : 0;
      const key = `${routeKey}|${airlineKey}|${stopsKey}`;
      if (!seen.has(key)) {
        seen.add(key);
        out.push(f);
      }
    }
    return out;
  }, [filtered]);

  const displayedFlights = uniqueOnly ? uniqueFilteredFlights : filtered;

  const selectedFlights = useMemo(
    () => indexedFlights.filter((f) => selectedKeys.has(flightKey(f))),
    [indexedFlights, selectedKeys]
  );

  const allFilteredSelected =
    displayedFlights.length > 0 && displayedFlights.every((f) => selectedKeys.has(flightKey(f)));

  function toggleOne(f) {
    const key = flightKey(f);
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function toggleAllFiltered() {
    setSelectedKeys((prev) => {
      const next = new Set(prev);
      if (allFilteredSelected) {
        displayedFlights.forEach((f) => next.delete(flightKey(f)));
      } else {
        displayedFlights.forEach((f) => next.add(flightKey(f)));
      }
      return next;
    });
  }

  function handleRunSingle(f) {
    if (!onTestFlights || runState?.running) return;
    onTestFlights([toTargetPayload(f)], headed);
  }

  function handleRunSelected() {
    if (!onTestFlights || runState?.running || selectedFlights.length === 0) return;
    if (
      selectedFlights.length > 3 &&
      !window.confirm(
        `Test ${selectedFlights.length} selected flights one by one (fresh search, booking, ticket, and screenshots for each)?`
      )
    ) {
      return;
    }
    onTestFlights(selectedFlights.map(toTargetPayload), headed);
  }

  function handleRunFiltered() {
    if (!onTestFlights || runState?.running || displayedFlights.length === 0) return;
    if (
      displayedFlights.length > 3 &&
      !window.confirm(
        `Test all ${displayedFlights.length} shown flights one by one (fresh search, booking, ticket, and screenshots for each)?`
      )
    ) {
      return;
    }
    onTestFlights(displayedFlights.map(toTargetPayload), headed);
  }

  function handleRunUnique() {
    if (!onTestFlights || runState?.running || uniqueFilteredFlights.length === 0) return;
    if (
      uniqueFilteredFlights.length > 3 &&
      !window.confirm(
        `Test ${uniqueFilteredFlights.length} unique flights (1 per Airline + Stops) one by one with fresh search, booking, ticket, and screenshots?`
      )
    ) {
      return;
    }
    onTestFlights(uniqueFilteredFlights.map(toTargetPayload), headed);
  }

  async function handleDeleteOne(f) {
    if (!onDeleteFlight || busyDelete) return;
    if (!window.confirm(`Remove ${f.airlineName} (${f.flightNumber}) from your saved flights list?`)) {
      return;
    }
    setBusyDelete(true);
    try {
      await onDeleteFlight(f);
      setSelectedKeys((prev) => {
        const next = new Set(prev);
        next.delete(flightKey(f));
        return next;
      });
    } finally {
      setBusyDelete(false);
    }
  }

  async function handleDeleteSelected() {
    if (!onDeleteSelectedFlights || busyDelete || selectedFlights.length === 0) return;
    if (
      !window.confirm(
        `Remove ${selectedFlights.length} selected flight(s) from your saved flights list?`
      )
    ) {
      return;
    }
    setBusyDelete(true);
    try {
      await onDeleteSelectedFlights(selectedFlights);
      setSelectedKeys(new Set());
    } finally {
      setBusyDelete(false);
    }
  }

  async function handleDeleteAll() {
    if (!onClearFlights || busyDelete || flights.length === 0) return;
    if (
      !window.confirm(
        `Delete ALL ${flights.length} saved flights? You can load fresh flights anytime by clicking "1. Find All Flights" on Home.`
      )
    ) {
      return;
    }
    setBusyDelete(true);
    try {
      await onClearFlights();
      setSelectedKeys(new Set());
    } finally {
      setBusyDelete(false);
    }
  }

  function downloadJson() {
    const blob = new Blob([JSON.stringify(displayedFlights, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'collected-flights.json';
    a.click();
    URL.revokeObjectURL(url);
  }

  const isRunning = Boolean(runState?.running);

  return (
    <div className="card">
      <div className="card-header">
        <div>
          <h2 className="card-title">Saved Flights ({displayedFlights.length} of {flights.length})</h2>
          <p className="card-subtitle">
            Click <strong>Test Flight</strong> on any row, or tick boxes to test multiple flights one by one (each flight gets a fresh search).
            {updatedAt ? ` · Saved ${new Date(updatedAt).toLocaleString()}` : ''}
          </p>
        </div>
        <div className="toolbar">
          <label className="checkbox-inline">
            <input
              type="checkbox"
              checked={headed}
              onChange={(e) => setHeaded(e.target.checked)}
              disabled={isRunning}
            />
            Watch browser
          </label>
          {onTestFlights && (
            <>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                disabled={uniqueFilteredFlights.length === 0 || isRunning}
                title="Test 1 flight per unique Airline + Stops combination from the current list"
                onClick={handleRunUnique}
              >
                Bulk Unique Test ({uniqueFilteredFlights.length})
              </button>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                disabled={selectedFlights.length === 0 || isRunning}
                onClick={handleRunSelected}
              >
                Test Selected ({selectedFlights.length})
              </button>
              <button
                type="button"
                className="btn btn-sm"
                disabled={displayedFlights.length === 0 || isRunning}
                onClick={handleRunFiltered}
              >
                Test All Shown ({displayedFlights.length})
              </button>
              {selectedKeys.size > 0 && (
                <>
                  {onDeleteSelectedFlights && (
                    <button
                      type="button"
                      className="btn btn-sm btn-danger"
                      disabled={busyDelete || isRunning}
                      onClick={handleDeleteSelected}
                    >
                      Delete Selected ({selectedFlights.length})
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-sm"
                    onClick={() => setSelectedKeys(new Set())}
                  >
                    Clear
                  </button>
                </>
              )}
            </>
          )}
          {onClearFlights && (
            <button
              type="button"
              className="btn btn-sm btn-danger"
              disabled={flights.length === 0 || busyDelete || isRunning}
              onClick={handleDeleteAll}
            >
              Delete All
            </button>
          )}
          <button className="btn btn-sm" onClick={downloadJson} disabled={!displayedFlights.length}>
            Export JSON
          </button>
        </div>
      </div>

      <div className="form-grid" style={{ marginBottom: 14 }}>
        <div className="field">
          <label>Search Flight / Airline</label>
          <input
            placeholder="e.g. Saudia, SV725, Emirates..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div className="field">
          <label>Route</label>
          <select value={routeFilter} onChange={(e) => setRouteFilter(e.target.value)}>
            <option value="ALL">All Routes</option>
            {uniqueRoutes.map((r) => (
              <option key={r} value={r}>{r}</option>
            ))}
          </select>
        </div>
        <div className="field">
          <label>Airline</label>
          <select value={airlineFilter} onChange={(e) => setAirlineFilter(e.target.value)}>
            <option value="ALL">All Airlines</option>
            {uniqueAirlines.map((a) => (
              <option key={a} value={a}>{a}</option>
            ))}
          </select>
        </div>
        <div className="field">
          <label>Provider</label>
          <select value={providerFilter} onChange={(e) => setProviderFilter(e.target.value)}>
            <option value="ALL">All Providers</option>
            {uniqueProviders.map((p) => (
              <option key={p} value={p}>{p}</option>
            ))}
          </select>
        </div>
        <div className="field">
          <label>Stops</label>
          <select value={stopsFilter} onChange={(e) => setStopsFilter(e.target.value)}>
            <option value="ALL">Any Stops</option>
            <option value="0">Non-stop</option>
            <option value="1">1 Stop</option>
            <option value="2+">2+ Stops</option>
          </select>
        </div>
        <div className="field">
          <label>Sort By</label>
          <select value={sortBy} onChange={(e) => setSortBy(e.target.value)}>
            <option value="price-asc">Price: Low to High</option>
            <option value="price-desc">Price: High to Low</option>
            <option value="stops">Fewest Stops</option>
          </select>
        </div>
      </div>

      {(airlineCounts.length > 0 || filtered.length > 0) && (
        <div className="preset-row">
          <button
            type="button"
            className={`chip ${uniqueOnly ? 'chip-active' : ''}`}
            onClick={() => setUniqueOnly((prev) => !prev)}
            title="Show only 1 flight per unique Airline + Stops combination"
          >
            Unique Only: Airline + Stops ({uniqueFilteredFlights.length})
          </button>
          {airlineCounts.length > 0 && (
            <>
              <button
                type="button"
                className={`chip ${airlineFilter === 'ALL' ? 'chip-active' : ''}`}
                onClick={() => setAirlineFilter('ALL')}
              >
                All Airlines
              </button>
              {airlineCounts.map(([name, count]) => (
                <button
                  key={name}
                  type="button"
                  className={`chip ${airlineFilter === name ? 'chip-active' : ''}`}
                  onClick={() => setAirlineFilter(airlineFilter === name ? 'ALL' : name)}
                >
                  {name} ({count})
                </button>
              ))}
            </>
          )}
        </div>
      )}

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th style={{ width: 34 }}>
                <input
                  type="checkbox"
                  checked={allFilteredSelected}
                  onChange={toggleAllFiltered}
                  title="Select / deselect all visible flights"
                />
              </th>
              <th>#</th>
              <th>Route</th>
              <th>Date</th>
              <th>Airline</th>
              <th>Provider</th>
              <th>Flight #</th>
              <th>Time</th>
              <th>Stops</th>
              <th>Fare</th>
              <th>Price</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {displayedFlights.map((f, idx) => {
              const rowKey = `${flightKey(f)}-${idx}`;
              const isOpen = expandedKey === rowKey;
              const isChecked = selectedKeys.has(flightKey(f));
              return (
                <React.Fragment key={rowKey}>
                  <tr>
                    <td>
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => toggleOne(f)}
                        aria-label={`Select ${f.airlineName} ${f.flightNumber}`}
                      />
                    </td>
                    <td>{f.index ?? idx}</td>
                    <td>
                      <strong>{f.route}</strong>
                      <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>{tripLabel(f)}</div>
                    </td>
                    <td>
                      {multiLegs(f)
                        ? multiLegs(f).map((l, li) => (
                            <div key={li} style={{ whiteSpace: 'nowrap' }}>
                              {l.departureDate || l.date}
                            </div>
                          ))
                        : f.departureDate}
                    </td>
                    <td>
                      <div><strong>{f.airlineName}</strong></div>
                    </td>
                    <td>
                      <span className={providerBadgeClass(providerLabel(f.provider))}>{providerLabel(f.provider)}</span>
                    </td>
                    <td className="mono">{f.flightNumber}</td>
                    <td>
                      {multiLegs(f) ? (
                        multiLegs(f).map((l, li) => (
                          <div key={li} style={{ whiteSpace: 'nowrap' }}>
                            <span style={{ color: 'var(--muted)', fontSize: 11.5 }}>{l.from}-{l.to}</span>{' '}
                            {l.departureTime} → {l.arrivalTime}
                          </div>
                        ))
                      ) : (
                        <>
                          <div>{f.departureTime} → {f.arrivalTime}</div>
                          <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                            {(f.segmentDurations || []).join(' + ')}
                          </div>
                        </>
                      )}
                    </td>
                    <td>
                      {multiLegs(f) ? (
                        multiLegs(f).map((l, li) => (
                          <div key={li} style={{ marginBottom: 2 }}>
                            <span className={l.stops === 0 ? 'badge badge-green' : 'badge badge-amber'}>
                              {stopsText(l.stops || 0)}
                            </span>
                          </div>
                        ))
                      ) : f.stops === 0 ? (
                        <span className="badge badge-green">Non-stop</span>
                      ) : (
                        <span className="badge badge-amber">
                          {f.stops} stop{(f.stops || 0) > 1 ? 's' : ''} {f.layovers?.length ? `(${f.layovers.join(', ')})` : ''}
                        </span>
                      )}
                    </td>
                    <td>
                      <div>{f.cabinClass}</div>
                      <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>{f.fareFamily || f.fareBasisCode}</div>
                    </td>
                    <td><strong>{f.currency} {Number(f.price || 0).toLocaleString()}</strong></td>
                    <td>
                      <div style={{ display: 'flex', gap: 6, alignItems: 'center', whiteSpace: 'nowrap' }}>
                        {onTestFlights && (
                          <button
                            type="button"
                            className="btn btn-sm btn-primary"
                            disabled={isRunning}
                            onClick={() => handleRunSingle(f)}
                          >
                            Test Flight
                          </button>
                        )}
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => setExpandedKey(isOpen ? null : rowKey)}
                        >
                          {isOpen ? 'Hide' : 'Details'}
                        </button>
                        {onDeleteFlight && (
                          <button
                            type="button"
                            className="btn btn-sm btn-danger"
                            disabled={busyDelete || isRunning}
                            onClick={() => handleDeleteOne(f)}
                          >
                            Delete
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                  {isOpen && (
                    <tr>
                      <td colSpan={12} style={{ background: 'var(--surface-alt)' }}>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 16, fontSize: 12.5 }}>
                          <div><strong>Included Baggage:</strong> {f.baggage}</div>
                          <div><strong>Change Fee:</strong> {f.changePenalty ?? 'N/A'} {f.currency}</div>
                          <div><strong>Refund Fee:</strong> {f.refundPenalty ?? 'N/A'} {f.currency}</div>
                          <div style={{ color: 'var(--muted)' }}>
                            <strong>Ref:</strong> <span className="mono">{f.fareBasisCode}</span> · <span className="mono">{f.offerKey}</span>
                          </div>
                        </div>
                        <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 4 }}>
                          {(f.segments || []).map((seg, sIdx) => (
                            <div key={sIdx} className="mono">
                              Flight {sIdx + 1}: {seg.airlineName} ({seg.carrier}{seg.flightNumber}) · {seg.from} {seg.fromTime} → {seg.to} {seg.toTime} ({seg.duration})
                            </div>
                          ))}
                        </div>
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              );
            })}
            {displayedFlights.length === 0 && (
              <tr>
                <td colSpan={12} className="empty-state">
                  No flights match your search. Go to Home and click &ldquo;1. Find All Flights&rdquo; to load flights.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
