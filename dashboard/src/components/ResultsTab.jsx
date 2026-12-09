import React, { useEffect, useMemo, useState } from 'react';

function statusBadge(status) {
  if (status === 'PASSED') return 'badge badge-green';
  if (status === 'FAILED') return 'badge badge-red';
  if (status === 'BOOKED_TICKET_FAILED' || status === 'UNAVAILABLE_FOR_CARRIER') return 'badge badge-amber';
  return 'badge badge-gray';
}

function formatScenario(scenario) {
  if (scenario === '02-booking') return 'Full Booking';
  if (scenario === '03-seatmap') return 'Seat Map';
  if (scenario === '04-baggage') return 'Baggage';
  if (scenario === '01-collect-flights') return 'Collect Flights';
  return scenario || '-';
}

function formatStatus(status) {
  if (status === 'PASSED') return 'Passed';
  if (status === 'BOOKED_TICKET_FAILED') return 'Booked · Ticket Failed';
  if (status === 'UNAVAILABLE_FOR_CARRIER') return 'Not Offered';
  if (status === 'FAILED') return 'Failed';
  return status || '-';
}

// Plain-English summaries for known errors that are account/server settings, not test problems
const KNOWN_ERRORS = [
  {
    match: /INVALID ND LINKAGE|printer is not linked/i,
    summary: 'Ticket not issued: the ticket printer is not linked on the Travelport account. The booking code (PNR) was still created.',
    hint: 'Account setting — ask Travelport to link the printer.',
  },
  {
    match: /key must be a string when using hmac/i,
    summary: 'Booking server error (hmac key). Usually temporary — try again.',
    hint: 'Server-side issue.',
  },
];

const SHORT_LIMIT = 90;

function ErrorNote({ text, failed }) {
  const [open, setOpen] = useState(false);
  if (!text) return <span style={{ color: 'var(--muted)' }}>-</span>;

  const known = KNOWN_ERRORS.find((k) => k.match.test(text));
  const short = known
    ? known.summary
    : text.length > SHORT_LIMIT
      ? `${text.slice(0, SHORT_LIMIT).trimEnd()}…`
      : text;
  const hasMore = Boolean(known) || text.length > SHORT_LIMIT;

  return (
    <div style={{ fontSize: 12, lineHeight: 1.4, color: failed ? 'var(--danger)' : 'var(--text)' }}>
      <div>{short}</div>
      {known && <div style={{ color: 'var(--muted)', marginTop: 2 }}>{known.hint}</div>}
      {hasMore && (
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          style={{
            marginTop: 4,
            padding: 0,
            border: 0,
            background: 'none',
            color: 'var(--primary)',
            cursor: 'pointer',
            fontSize: 11.5,
            fontWeight: 600,
          }}
        >
          {open ? 'Hide details' : 'Show details'}
        </button>
      )}
      {open && (
        <div
          style={{
            marginTop: 4,
            padding: '6px 8px',
            borderRadius: 6,
            background: 'var(--bg)',
            border: '1px solid var(--border)',
            color: 'var(--muted)',
            whiteSpace: 'pre-wrap',
            wordBreak: 'break-word',
          }}
        >
          {text}
        </div>
      )}
    </div>
  );
}

function stepStatusBadge(status) {
  if (status === 'PASSED') return 'badge badge-green';
  if (status === 'NOT_AVAILABLE') return 'badge badge-amber';
  if (status === 'SKIPPED') return 'badge badge-gray';
  if (status === 'FAILED') return 'badge badge-red';
  return 'badge badge-gray';
}

function stepStatusLabel(status) {
  if (status === 'PASSED') return 'Passed';
  if (status === 'NOT_AVAILABLE') return 'Not Available';
  if (status === 'SKIPPED') return 'Skipped';
  if (status === 'FAILED') return 'Failed';
  return status || '-';
}

function stepCellClass(status) {
  if (status === 'PASSED') return 'cell-pass';
  if (status === 'NOT_AVAILABLE') return 'cell-warn';
  if (status === 'SKIPPED') return 'cell-skip';
  if (status === 'FAILED') return 'cell-fail';
  return '';
}

function buildScreenshotItems(row) {
  if (Array.isArray(row.Screenshots) && row.Screenshots.length > 0) {
    return row.Screenshots.map((relPath) => {
      const parts = String(relPath).replace(/\\/g, '/').split('/').filter(Boolean);
      const file = parts[parts.length - 1] || '';
      return {
        label: file.replace(/\.png$/i, ''),
        url: `/api/screenshots/${parts.map(encodeURIComponent).join('/')}`,
      };
    });
  }
  if (row.ScreenshotPath && /\.png$/i.test(row.ScreenshotPath)) {
    const file = row.ScreenshotPath.split(/[\\/]/).pop();
    return [{ label: file, url: `/api/screenshots/${encodeURIComponent(file)}` }];
  }
  return [];
}

export default function ResultsTab({ results, onRefresh, onDeleteEntry, onClearResults }) {
  const [scenarioFilter, setScenarioFilter] = useState('ALL');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [search, setSearch] = useState('');
  const [gallery, setGallery] = useState(null);
  const [modalTab, setModalTab] = useState('timetable');
  const [networkLog, setNetworkLog] = useState({ loading: false, calls: [], errorCount: 0 });
  const [timetable, setTimetable] = useState({ loading: false, steps: [] });
  const [deletingKey, setDeletingKey] = useState('');
  const [clearingAll, setClearingAll] = useState(false);

  const scenarios = useMemo(() => [...new Set(results.map((r) => r.Scenario).filter(Boolean))], [results]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return results
      .map((r, _originalIndex) => ({ ...r, _originalIndex }))
      .reverse()
      .filter((r) => {
        if (scenarioFilter !== 'ALL' && r.Scenario !== scenarioFilter) return false;
        if (statusFilter !== 'ALL' && r.Status !== statusFilter) return false;
        if (q) {
          const hay = `${r.Route} ${r.Airline} ${r.FlightNumber} ${r.PNR} ${r.TicketNumber || ''} ${r.SelectedSeat || ''} ${r.SelectedBaggage || ''} ${r.PassengerName || ''} ${r.ApiError} ${r.Email} ${r.ScreenshotFolder || ''}`.toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
  }, [results, scenarioFilter, statusFilter, search]);

  useEffect(() => {
    if (!gallery?.folderName) {
      setNetworkLog({ loading: false, calls: [], errorCount: 0 });
    } else {
      setNetworkLog({ loading: true, calls: [], errorCount: 0 });
      fetch(`/api/screenshots-network-log?folder=${encodeURIComponent(gallery.folderName)}`)
        .then((res) => res.json())
        .then((data) => {
          setNetworkLog({
            loading: false,
            calls: Array.isArray(data.calls) ? data.calls : [],
            errorCount: data.errorCount || 0,
          });
        })
        .catch(() => setNetworkLog({ loading: false, calls: [], errorCount: 0 }));
    }

    if (!gallery?.timestamp && !gallery?.folderName) {
      setTimetable({ loading: false, steps: [] });
      return;
    }
    setTimetable({ loading: true, steps: [] });
    const params = new URLSearchParams();
    if (gallery.folderName) params.set('folder', gallery.folderName);
    if (gallery.timestamp) params.set('timestamp', gallery.timestamp);
    fetch(`/api/reports/flight-timetable?${params.toString()}`)
      .then((res) => res.json())
      .then((data) => {
        setTimetable({
          loading: false,
          steps: Array.isArray(data.steps) ? data.steps : [],
        });
      })
      .catch(() => setTimetable({ loading: false, steps: [] }));
  }, [gallery?.folderName, gallery?.timestamp]);

  function openGallery(row, items, initialTab = 'timetable') {
    setModalTab(initialTab);
    setGallery({
      row,
      timestamp: row.Timestamp,
      title: `${row.Airline} (${row.FlightNumber}) — ${row.Route}`,
      folderName: row.ScreenshotFolder || '',
      folder: row.ScreenshotFolder || row.ScreenshotPath || '',
      items,
      index: 0,
    });
  }

  function jumpToScreenshot(filename) {
    if (!gallery?.items?.length || !filename) return;
    const targetName = String(filename).toLowerCase();
    const idx = gallery.items.findIndex(
      (it) => it.label.toLowerCase() === targetName.replace(/\.png$/i, '') || it.url.toLowerCase().endsWith(`/${encodeURIComponent(targetName)}`)
    );
    if (idx !== -1) {
      setGallery((g) => ({ ...g, index: idx }));
      setModalTab('screenshots');
    }
  }

  async function handleDeleteRow(row) {
    if (!onDeleteEntry) return;
    const folderNote = row.ScreenshotFolder
      ? `\n\nThis will also delete all saved screenshots and the network log inside "${row.ScreenshotFolder}".`
      : '';
    const confirmed = window.confirm(
      `Delete this test result (${row.Airline || 'Flight'} ${row.FlightNumber || ''} · ${row.Route || ''})?${folderNote}`
    );
    if (!confirmed) return;

    const key = `${row.Timestamp}-${row._originalIndex}`;
    setDeletingKey(key);
    try {
      await onDeleteEntry(row);
      if (gallery?.timestamp === row.Timestamp) {
        setGallery(null);
      }
    } finally {
      setDeletingKey('');
    }
  }

  async function handleDeleteAll() {
    if (!onClearResults) return;
    const confirmed = window.confirm(
      'Delete ALL saved test results, Excel CSV, and ALL screenshot folders? This cannot be undone.'
    );
    if (!confirmed) return;

    setClearingAll(true);
    try {
      await onClearResults();
      setGallery(null);
    } finally {
      setClearingAll(false);
    }
  }

  return (
    <>
      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Test Results ({filtered.length})</h2>
            <p className="card-subtitle">
              See booking codes (PNRs), step-by-step screenshots, and API errors for every run.
            </p>
          </div>
          <div className="toolbar">
            <button type="button" className="btn btn-sm" onClick={onRefresh}>Refresh</button>
            <a className="btn btn-sm btn-primary" href="/api/reports/excel">Download Excel (.xlsx)</a>
            <a className="btn btn-sm" href="/api/reports/csv">Download CSV</a>
            <a className="btn btn-sm" href="/playwright-report/" target="_blank" rel="noreferrer">
              Full HTML Report
            </a>
            {onClearResults && (
              <button
                type="button"
                className="btn btn-sm btn-danger"
                disabled={results.length === 0 || clearingAll}
                onClick={handleDeleteAll}
              >
                {clearingAll ? 'Deleting...' : 'Delete All'}
              </button>
            )}
          </div>
        </div>

        <div className="form-grid" style={{ marginBottom: 14 }}>
          <div className="field">
            <label>Search</label>
            <input
              placeholder="PNR, airline, route, error..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <div className="field">
            <label>Test Type</label>
            <select value={scenarioFilter} onChange={(e) => setScenarioFilter(e.target.value)}>
              <option value="ALL">All Tests</option>
              {scenarios.map((s) => (
                <option key={s} value={s}>{formatScenario(s)}</option>
              ))}
            </select>
          </div>
          <div className="field">
            <label>Result Status</label>
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="ALL">All Statuses</option>
              <option value="PASSED">Passed</option>
              <option value="BOOKED_TICKET_FAILED">Booked · Ticket Failed</option>
              <option value="FAILED">Failed</option>
              <option value="UNAVAILABLE_FOR_CARRIER">Not Offered</option>
            </select>
          </div>
        </div>

        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Time</th>
                <th>Test</th>
                <th>Route &amp; Date</th>
                <th>Flight &amp; Passenger</th>
                <th>Price</th>
                <th>Last Step</th>
                <th>Status</th>
                <th>Booking Info</th>
                <th>Error / Note</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((r, idx) => {
                const items = buildScreenshotItems(r);
                return (
                  <tr key={`${r.Timestamp}-${idx}`}>
                    <td style={{ whiteSpace: 'nowrap', fontSize: 12 }}>
                      {r.Timestamp ? new Date(r.Timestamp).toLocaleString() : ''}
                    </td>
                    <td style={{ whiteSpace: 'nowrap' }}>{formatScenario(r.Scenario)}</td>
                    <td>
                      <strong>{r.Route}</strong>
                      <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>{r.DepartureDate}</div>
                    </td>
                    <td>
                      <div><strong>{r.Airline}</strong></div>
                      <div className="mono" style={{ color: 'var(--muted)' }}>{r.FlightNumber}</div>
                      {r.PassengerName && (
                        <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>Traveler: {r.PassengerName}</div>
                      )}
                    </td>
                    <td style={{ whiteSpace: 'nowrap' }}>{r.Price}</td>
                    <td>{r.StageReached}</td>
                    <td><span className={statusBadge(r.Status)}>{formatStatus(r.Status)}</span></td>
                    <td>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                        {r.PNR ? <span className="badge badge-blue mono">{r.PNR}</span> : '-'}
                        {r.TicketNumber && <span className="badge badge-green mono">TKT: {r.TicketNumber}</span>}
                        {r.SelectedSeat && <span className="badge badge-gray mono">Seat: {r.SelectedSeat}</span>}
                        {r.SelectedBaggage && <span className="badge badge-gray">Bag: {r.SelectedBaggage}</span>}
                      </div>
                    </td>
                    <td style={{ minWidth: 220, maxWidth: 300 }}>
                      <ErrorNote text={r.ApiError} failed={r.Status === 'FAILED'} />
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: 6, alignItems: 'center', whiteSpace: 'nowrap' }}>
                        <button
                          type="button"
                          className="btn btn-sm btn-primary"
                          onClick={() => openGallery(r, items, 'timetable')}
                        >
                          Timetable
                        </button>
                        {items.length > 0 && (
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => openGallery(r, items, 'screenshots')}
                          >
                            Screenshots ({items.length})
                          </button>
                        )}
                        {r.ScreenshotFolder && (
                          <a
                            className="btn btn-sm"
                            href={`/api/screenshots-excel?folder=${encodeURIComponent(r.ScreenshotFolder)}&timestamp=${encodeURIComponent(r.Timestamp || '')}`}
                          >
                            Excel
                          </a>
                        )}
                        {onDeleteEntry && (
                          <button
                            type="button"
                            className="btn btn-sm btn-danger"
                            disabled={deletingKey === `${r.Timestamp}-${r._originalIndex}`}
                            onClick={() => handleDeleteRow(r)}
                          >
                            {deletingKey === `${r.Timestamp}-${r._originalIndex}` ? 'Deleting...' : 'Delete'}
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={10} className="empty-state">
                    No test results yet. Run a test from Home or the Flights tab to see results here.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {gallery && (
        <div className="modal-backdrop" onClick={() => setGallery(null)}>
          <div className="modal-card modal-wide" onClick={(e) => e.stopPropagation()}>
            <div className="card-header" style={{ marginBottom: 10 }}>
              <div>
                <h3 className="card-title">{gallery.title}</h3>
                {gallery.folder && (
                  <p className="card-subtitle mono">Folder: reports/screenshots/{gallery.folder}</p>
                )}
              </div>
              <div className="toolbar">
                {modalTab === 'screenshots' && gallery.items.length > 0 && (
                  <>
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={gallery.index <= 0}
                      onClick={() => setGallery((g) => ({ ...g, index: g.index - 1 }))}
                    >
                      Prev
                    </button>
                    <span style={{ fontSize: 12.5, fontWeight: 600 }}>
                      {gallery.index + 1} / {gallery.items.length}
                    </span>
                    <button
                      type="button"
                      className="btn btn-sm"
                      disabled={gallery.index >= gallery.items.length - 1}
                      onClick={() => setGallery((g) => ({ ...g, index: g.index + 1 }))}
                    >
                      Next
                    </button>
                  </>
                )}
                <a
                  className="btn btn-sm btn-primary"
                  href={`/api/reports/flight-view?folder=${encodeURIComponent(gallery.folderName || '')}&timestamp=${encodeURIComponent(gallery.timestamp || '')}`}
                  target="_blank"
                  rel="noreferrer"
                >
                  Open Full Page
                </a>
                {gallery.folderName && (
                  <a
                    className="btn btn-sm"
                    href={`/api/screenshots-excel?folder=${encodeURIComponent(gallery.folderName)}&timestamp=${encodeURIComponent(gallery.timestamp || '')}`}
                  >
                    Download Excel
                  </a>
                )}
                {onDeleteEntry && gallery.row && (
                  <button
                    type="button"
                    className="btn btn-sm btn-danger"
                    disabled={deletingKey === `${gallery.row.Timestamp}-${gallery.row._originalIndex}`}
                    onClick={() => handleDeleteRow(gallery.row)}
                  >
                    Delete Entry
                  </button>
                )}
                <button type="button" className="btn btn-sm" onClick={() => setGallery(null)}>
                  Close
                </button>
              </div>
            </div>

            <div className="guide-tabs">
              <button
                type="button"
                className={`guide-tab ${modalTab === 'timetable' ? 'active' : ''}`}
                onClick={() => setModalTab('timetable')}
              >
                Step Timetable ({timetable.steps.length})
              </button>
              <button
                type="button"
                className={`guide-tab ${modalTab === 'screenshots' ? 'active' : ''}`}
                onClick={() => setModalTab('screenshots')}
              >
                Screenshots ({gallery.items.length})
              </button>
              <button
                type="button"
                className={`guide-tab ${modalTab === 'network' ? 'active' : ''}`}
                onClick={() => setModalTab('network')}
              >
                API / Network Log ({networkLog.calls.length} calls · {networkLog.errorCount} errors)
              </button>
            </div>

            {modalTab === 'timetable' && (
              <div>
                {timetable.loading && <p>Loading step timetable...</p>}
                {!timetable.loading && timetable.steps.length === 0 && (
                  <p className="empty-state">No step timetable available for this run.</p>
                )}
                {!timetable.loading && timetable.steps.length > 0 && (
                  <div className="table-wrap">
                    <table className="excel-table">
                      <thead>
                        <tr>
                          <th>#</th>
                          <th>Step</th>
                          <th>Time</th>
                          <th>Duration</th>
                          <th>Status</th>
                          <th>Details</th>
                          <th>Error (Where It Happened)</th>
                          <th>Screenshot</th>
                        </tr>
                      </thead>
                      <tbody>
                        {timetable.steps.map((s, sIdx) => (
                          <tr key={`${s.step}-${sIdx}`}>
                            <td className="excel-num">{s.order ?? sIdx + 1}</td>
                            <td><strong>{s.step}</strong></td>
                            <td className="mono" style={{ whiteSpace: 'nowrap' }}>
                              {s.time ? new Date(s.time).toLocaleTimeString() : '-'}
                            </td>
                            <td className="mono">
                              {s.durationSec !== '' && s.durationSec !== undefined ? `${s.durationSec}s` : '-'}
                            </td>
                            <td className={stepCellClass(s.status)}>
                              <span className={stepStatusBadge(s.status)}>{stepStatusLabel(s.status)}</span>
                            </td>
                            <td>{s.detail || '-'}</td>
                            <td className={s.error ? 'cell-error' : ''}>{s.error || '-'}</td>
                            <td>
                              {s.screenshot ? (
                                <button
                                  type="button"
                                  className="btn btn-sm"
                                  onClick={() => jumpToScreenshot(s.screenshot)}
                                >
                                  View
                                </button>
                              ) : (
                                '-'
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}

            {modalTab === 'screenshots' && (
              gallery.items.length > 0 && gallery.items[gallery.index] ? (
                <>
                  <div className="preset-row">
                    {gallery.items.map((item, i) => (
                      <button
                        key={item.url}
                        type="button"
                        className={`chip ${gallery.index === i ? 'chip-active' : ''}`}
                        onClick={() => setGallery((g) => ({ ...g, index: i }))}
                      >
                        {item.label}
                      </button>
                    ))}
                  </div>
                  <img
                    src={gallery.items[gallery.index].url}
                    alt={gallery.items[gallery.index].label}
                  />
                </>
              ) : (
                <p className="empty-state">No screenshots saved for this run.</p>
              )
            )}

            {modalTab === 'network' && (
              <div>
                {networkLog.loading && <p>Loading network-log.json...</p>}
                {!networkLog.loading && networkLog.calls.length === 0 && (
                  <p className="empty-state">
                    No network log was saved for this older run. Run this flight again to record API calls.
                  </p>
                )}
                {!networkLog.loading && networkLog.calls.length > 0 && (
                  <>
                    <div className="helper-note">
                      Shows all backend API calls from this test — including hidden server errors that did not show an alert on screen.
                    </div>
                    <div className="table-wrap">
                    <table>
                      <thead>
                        <tr>
                          <th>Status</th>
                          <th>Method</th>
                          <th>Endpoint</th>
                          <th>Message</th>
                          <th>Payload</th>
                        </tr>
                      </thead>
                      <tbody>
                        {networkLog.calls.map((c, idx) => (
                          <tr key={`${c.timestamp}-${idx}`}>
                            <td>
                              <span className={`badge ${c.ok ? 'badge-green' : 'badge-red'}`}>
                                {c.status}
                              </span>
                            </td>
                            <td className="mono">{c.method}</td>
                            <td className="mono">{c.shortUrl || c.url}</td>
                            <td style={{ fontSize: 12, color: c.ok ? 'var(--text)' : 'var(--danger)' }}>
                              {c.message}
                            </td>
                            <td style={{ maxWidth: 280 }}>
                              <details>
                                <summary style={{ cursor: 'pointer', fontSize: 12 }}>View JSON</summary>
                                <div className="mono" style={{ marginTop: 6, whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>
                                  <strong>Request:</strong> {c.requestBody || '(empty)'}
                                  {'\n\n'}
                                  <strong>Response:</strong> {c.responsePreview || '(empty)'}
                                </div>
                              </details>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    </div>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      )}
    </>
  );
}
