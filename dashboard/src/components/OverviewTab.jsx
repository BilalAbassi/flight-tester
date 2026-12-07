import React, { useEffect, useMemo, useRef, useState } from 'react';

function formatBytes(bytes) {
  if (!bytes) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

export default function OverviewTab({
  routes,
  flights,
  results,
  files,
  runState,
  onStartRun,
  onStopRun,
  onRefresh,
  onOpenTab,
  onOpenFlightsTab,
  onOpenGuide,
}) {
  const [headed, setHeaded] = useState(true);
  const [workers, setWorkers] = useState(1);
  const [routeFilter, setRouteFilter] = useState('ALL');
  const consoleRef = useRef(null);

  const routeCounts = useMemo(() => {
    const map = {};
    for (const f of flights) {
      if (f.route) map[f.route] = (map[f.route] || 0) + 1;
    }
    return map;
  }, [flights]);

  const previewFlights = useMemo(() => {
    const list = routeFilter === 'ALL' ? flights : flights.filter((f) => f.route === routeFilter);
    return list.slice(0, 8);
  }, [flights, routeFilter]);

  useEffect(() => {
    if (consoleRef.current) {
      consoleRef.current.scrollTop = consoleRef.current.scrollHeight;
    }
  }, [runState.logs]);

  const enabledRoutes = routes.filter((r) => r.enabled);
  const bookedCount = results.filter(
    (r) => r.Status === 'PASSED' || r.Status === 'BOOKED_TICKET_FAILED'
  ).length;
  const failedCount = results.filter((r) => r.Status === 'FAILED').length;
  const latestPnrs = results
    .filter(
      (r) =>
        r.Scenario === '02-booking' &&
        (r.Status === 'PASSED' || r.Status === 'BOOKED_TICKET_FAILED') &&
        r.PNR
    )
    .slice(-3)
    .reverse();

  return (
    <>
      <div className="quickstart-strip">
        <button type="button" className="quickstart-step" onClick={() => onOpenTab?.('routes')}>
          <span className="quickstart-num">1</span>
          <div>
            <strong>Pick Routes</strong>
            <span>Choose cities &amp; dates ({enabledRoutes.length} active)</span>
          </div>
        </button>
        <div className="quickstart-step quickstart-static">
          <span className="quickstart-num">2</span>
          <div>
            <strong>Find Flights</strong>
            <span>Click &ldquo;1. Find All Flights&rdquo; below to save flights</span>
          </div>
        </div>
        <button type="button" className="quickstart-step" onClick={() => onOpenTab?.('flights')}>
          <span className="quickstart-num">3</span>
          <div>
            <strong>Run Tests &amp; View Screenshots</strong>
            <span>Test any flight in Flights tab, check PNRs in Results</span>
          </div>
        </button>
      </div>

      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-label">Saved Flights</div>
          <div className="kpi-value">{flights.length}</div>
          <div className="kpi-sub">Ready to test in Flights tab</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Active Routes</div>
          <div className="kpi-value">{enabledRoutes.length}</div>
          <div className="kpi-sub">{enabledRoutes.length} of {routes.length} routes turned on</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Successful Bookings</div>
          <div className="kpi-value" style={{ color: 'var(--primary)' }}>{bookedCount}</div>
          <div className="kpi-sub">{failedCount} failed</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Latest Booking Codes (PNR)</div>
          <div className="kpi-value" style={{ fontSize: 18, marginTop: 10 }}>
            {latestPnrs.length ? latestPnrs.map((p) => p.PNR).join(', ') : 'None yet'}
          </div>
          <div className="kpi-sub">
            {latestPnrs.length ? `${latestPnrs[0].Route} · ${latestPnrs[0].Airline}` : 'Run a booking test to see PNRs'}
          </div>
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Run a Test</h2>
            <p className="card-subtitle">
              Click a button below to search flights or run a full booking test automatically.
            </p>
          </div>
          <div className="toolbar">
            <label className="checkbox-inline">
              <input
                type="checkbox"
                checked={headed}
                onChange={(e) => setHeaded(e.target.checked)}
                disabled={runState.running}
              />
              Watch browser live
            </label>
            <div className="field" style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
              <label htmlFor="workers-select">Browsers</label>
              <select
                id="workers-select"
                value={workers}
                onChange={(e) => setWorkers(Number(e.target.value))}
                disabled={runState.running}
                style={{ height: 32, width: 62 }}
              >
                <option value={1}>1</option>
                <option value={2}>2</option>
                <option value={3}>3</option>
                <option value={4}>4</option>
              </select>
            </div>
            <button type="button" className="btn btn-sm" onClick={onRefresh}>
              Refresh
            </button>
          </div>
        </div>

        <div className="toolbar" style={{ marginBottom: 14 }}>
          <button
            type="button"
            className="btn btn-primary"
            disabled={runState.running}
            onClick={() => onStartRun('collect', headed, workers)}
          >
            1. Find All Flights
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={runState.running}
            onClick={() => onStartRun('booking', headed, workers)}
          >
            2. Test Full Booking
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={runState.running}
            title="Test 1 flight for every unique Airline + Stops combination across enabled routes"
            onClick={() => onStartRun('bulk-unique', headed, workers)}
          >
            Bulk Unique Test (Airline + Stops)
          </button>
          <button
            type="button"
            className="btn"
            disabled={runState.running}
            onClick={() => onStartRun('seatmap', headed, workers)}
          >
            Check Seats Only
          </button>
          <button
            type="button"
            className="btn"
            disabled={runState.running}
            onClick={() => onStartRun('baggage', headed, workers)}
          >
            Check Baggage Only
          </button>
          <button
            type="button"
            className="btn"
            disabled={runState.running}
            onClick={() => onStartRun('all', headed, workers)}
          >
            Run Everything
          </button>
          {runState.running && (
            <button type="button" className="btn btn-danger" onClick={onStopRun}>
              Stop Test
            </button>
          )}
          <button type="button" className="btn" onClick={onOpenGuide}>
            ? Quick Guide
          </button>
        </div>

        <div className="console-box" ref={consoleRef}>
          {runState.logs.length === 0
            ? 'Click any button above to begin. Live progress will appear here.'
            : runState.logs.map((l, idx) => <div key={idx}>{l.text}</div>)}
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Saved Flights Preview ({flights.length})</h2>
            <p className="card-subtitle">
              Quick look at your saved flights. Open the Flights tab to test specific flights one by one.
            </p>
          </div>
          <button type="button" className="btn btn-sm btn-primary" onClick={onOpenFlightsTab}>
            Open All Flights →
          </button>
        </div>

        <div className="preset-row">
          <button
            type="button"
            className={`chip ${routeFilter === 'ALL' ? 'chip-active' : ''}`}
            onClick={() => setRouteFilter('ALL')}
          >
            All Routes ({flights.length})
          </button>
          {Object.entries(routeCounts).map(([route, count]) => (
            <button
              key={route}
              type="button"
              className={`chip ${routeFilter === route ? 'chip-active' : ''}`}
              onClick={() => setRouteFilter(route)}
            >
              {route} ({count})
            </button>
          ))}
        </div>

        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Route</th>
                <th>Date</th>
                <th>Airline</th>
                <th>Flight #</th>
                <th>Time</th>
                <th>Stops</th>
                <th>Cabin</th>
                <th>Price</th>
              </tr>
            </thead>
            <tbody>
              {previewFlights.map((f, idx) => (
                <tr key={`${f.route}-${f.index}-${idx}`}>
                  <td><strong>{f.route}</strong></td>
                  <td>{f.departureDate}</td>
                  <td><strong>{f.airlineName}</strong></td>
                  <td className="mono">{f.flightNumber}</td>
                  <td>{f.departureTime} → {f.arrivalTime}</td>
                  <td>
                    {f.stops === 0 ? (
                      <span className="badge badge-green">Non-stop</span>
                    ) : (
                      <span className="badge badge-amber">
                        {f.stops} stop{f.stops > 1 ? 's' : ''}{f.layovers?.length ? ` (${f.layovers.join(', ')})` : ''}
                      </span>
                    )}
                  </td>
                  <td>{f.cabinClass}{f.fareFamily ? ` · ${f.fareFamily}` : ''}</td>
                  <td><strong>{f.currency} {Number(f.price || 0).toLocaleString()}</strong></td>
                </tr>
              ))}
              {previewFlights.length === 0 && (
                <tr>
                  <td colSpan={8} className="empty-state">
                    No flights saved yet. Click &ldquo;1. Find All Flights&rdquo; above to search and save flights.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      <details className="details-box">
        <summary>
          <span>Saved Files on Your PC (CSV, Screenshots, Reports)</span>
          <span style={{ fontSize: 12, color: 'var(--muted)', fontWeight: 500 }}>
            Click to view file locations
          </span>
        </summary>
        <div style={{ marginTop: 14 }}>
          <div className="toolbar" style={{ marginBottom: 12 }}>
            <a className="btn btn-sm btn-primary" href="/api/reports/excel">
              Download Excel (.xlsx)
            </a>
            <a className="btn btn-sm" href="/api/reports/csv">
              Download CSV
            </a>
            <a className="btn btn-sm" href="/playwright-report/" target="_blank" rel="noreferrer">
              Full HTML Report
            </a>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>File</th>
                  <th>What it is</th>
                  <th>Status</th>
                  <th>Size</th>
                  <th>Folder Location</th>
                </tr>
              </thead>
              <tbody>
                {files.map((f) => (
                  <tr key={f.name}>
                    <td><strong>{f.name}</strong></td>
                    <td>{f.description}</td>
                    <td>
                      <span className={`badge ${f.exists ? 'badge-green' : 'badge-gray'}`}>
                        {f.exists ? 'Ready' : 'Not created yet'}
                      </span>
                    </td>
                    <td>{f.exists ? formatBytes(f.sizeBytes) : '-'}</td>
                    <td className="mono">{f.path}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </details>
    </>
  );
}
