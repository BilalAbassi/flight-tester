import React, { useEffect, useState } from 'react';

export default function SettingsTab({
  env,
  passenger,
  onSaveEnv,
  onSavePassenger,
  onClearResults,
  onClearCheckpoint,
}) {
  const [envForm, setEnvForm] = useState(env);
  const [paxForm, setPaxForm] = useState(passenger);
  const [savingEnv, setSavingEnv] = useState(false);
  const [savingPax, setSavingPax] = useState(false);

  useEffect(() => {
    setEnvForm(env);
  }, [env]);

  useEffect(() => {
    setPaxForm(passenger);
  }, [passenger]);

  async function handleSaveEnv(e) {
    e.preventDefault();
    setSavingEnv(true);
    try {
      await onSaveEnv({
        ...envForm,
        searchTimeoutMs: Number(envForm.searchTimeoutMs) || 60000,
        searchRetries: Number(envForm.searchRetries) || 3,
        bookingTimeoutMs: Number(envForm.bookingTimeoutMs) || 90000,
        maxBookingsPerRoute: Number(envForm.maxBookingsPerRoute) ?? 1,
        seatmapMaxFlightsPerRoute: Number(envForm.seatmapMaxFlightsPerRoute) || 2,
        baggageMaxFlightsPerRoute: Number(envForm.baggageMaxFlightsPerRoute) || 2,
      });
    } finally {
      setSavingEnv(false);
    }
  }

  async function handleSavePax(e) {
    e.preventDefault();
    setSavingPax(true);
    try {
      await onSavePassenger(paxForm);
    } finally {
      setSavingPax(false);
    }
  }

  return (
    <div className="grid-2">
      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Traveler Info</h2>
            <p className="card-subtitle">Contact and passport details used during booking tests.</p>
          </div>
        </div>

        <div className="helper-note">
          Each booking automatically picks a <strong>random first name</strong> and uses the{' '}
          <strong>airline name as last name</strong>. Your email, phone, and passport below are always used.
        </div>

        <form onSubmit={handleSavePax}>
          <div className="form-grid">
            <div className="field">
              <label>Email</label>
              <input
                type="email"
                value={paxForm.email || ''}
                onChange={(e) => setPaxForm({ ...paxForm, email: e.target.value })}
                required
              />
            </div>
            <div className="field">
              <label>Phone Number</label>
              <input
                value={paxForm.phone || ''}
                onChange={(e) => setPaxForm({ ...paxForm, phone: e.target.value })}
                required
              />
            </div>
            <div className="field">
              <label>Passport Number</label>
              <input
                value={paxForm.passportNumber || ''}
                onChange={(e) => setPaxForm({ ...paxForm, passportNumber: e.target.value })}
                required
              />
            </div>
            <div className="field">
              <label>CNIC (for flights inside Pakistan)</label>
              <input
                value={paxForm.cnic || ''}
                onChange={(e) => setPaxForm({ ...paxForm, cnic: e.target.value.replace(/\D/g, '').slice(0, 13) })}
                placeholder="13 digits, no dashes"
                inputMode="numeric"
                pattern="\d{13}"
                title="CNIC must be exactly 13 digits"
              />
            </div>
            <div className="field">
              <label>Default Title</label>
              <select value={paxForm.title || 'Mr'} onChange={(e) => setPaxForm({ ...paxForm, title: e.target.value })}>
                <option value="Mr">Mr</option>
                <option value="Mrs">Mrs</option>
                <option value="Ms">Ms</option>
              </select>
            </div>
            <div className="field">
              <label>Fallback First Name</label>
              <input
                value={paxForm.firstName || ''}
                onChange={(e) => setPaxForm({ ...paxForm, firstName: e.target.value })}
                required
              />
            </div>
            <div className="field">
              <label>Fallback Last Name</label>
              <input
                value={paxForm.lastName || ''}
                onChange={(e) => setPaxForm({ ...paxForm, lastName: e.target.value })}
                required
              />
            </div>
          </div>

          <div style={{ marginTop: 16 }}>
            <button type="submit" className="btn btn-primary" disabled={savingPax}>
              {savingPax ? 'Saving...' : 'Save Traveler Info'}
            </button>
          </div>
        </form>
      </div>

      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Test Options</h2>
            <p className="card-subtitle">Control how many flights are tested and which steps run.</p>
          </div>
        </div>

        <form onSubmit={handleSaveEnv}>
          <div className="form-grid">
            <div className="field">
              <label>Website URL</label>
              <input
                value={envForm.baseUrl || ''}
                onChange={(e) => setEnvForm({ ...envForm, baseUrl: e.target.value })}
                required
              />
            </div>
            <div className="field">
              <label>How many flights to test</label>
              <select
                value={envForm.bookingMode || 'sample'}
                onChange={(e) => setEnvForm({ ...envForm, bookingMode: e.target.value })}
              >
                <option value="sample">Quick test (first few flights)</option>
                <option value="smart">1 flight per airline (recommended)</option>
                <option value="unique">Bulk unique (1 per airline + stops)</option>
                <option value="all">Every flight (full scan)</option>
              </select>
            </div>
            <div className="field">
              <label>Max flights per route (0 = unlimited)</label>
              <input
                type="number"
                min={0}
                value={envForm.maxBookingsPerRoute ?? 1}
                onChange={(e) => setEnvForm({ ...envForm, maxBookingsPerRoute: Number(e.target.value) })}
              />
            </div>
            <div className="field">
              <label>Airlines for Seat Map check</label>
              <input
                type="number"
                min={1}
                value={envForm.seatmapMaxFlightsPerRoute ?? 2}
                onChange={(e) => setEnvForm({ ...envForm, seatmapMaxFlightsPerRoute: Number(e.target.value) })}
              />
            </div>
            <div className="field">
              <label>Airlines for Baggage check</label>
              <input
                type="number"
                min={1}
                value={envForm.baggageMaxFlightsPerRoute ?? 2}
                onChange={(e) => setEnvForm({ ...envForm, baggageMaxFlightsPerRoute: Number(e.target.value) })}
              />
            </div>
            <div className="field">
              <label>Retries if search fails</label>
              <input
                type="number"
                min={1}
                max={10}
                value={envForm.searchRetries ?? 3}
                onChange={(e) => setEnvForm({ ...envForm, searchRetries: Number(e.target.value) })}
              />
            </div>
          </div>

          <div style={{ marginTop: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <label className="checkbox-inline">
              <input
                type="checkbox"
                checked={Boolean(envForm.travelportOnly)}
                onChange={(e) => setEnvForm({ ...envForm, travelportOnly: e.target.checked })}
              />
              Only test Travelport flights
            </label>
            <label className="checkbox-inline">
              <input
                type="checkbox"
                checked={Boolean(envForm.piaOnly)}
                onChange={(e) => setEnvForm({ ...envForm, piaOnly: e.target.checked })}
              />
              Only test PIA flights
            </label>
            <label className="checkbox-inline">
              <input
                type="checkbox"
                checked={Boolean(envForm.airblueOnly)}
                onChange={(e) => setEnvForm({ ...envForm, airblueOnly: e.target.checked })}
              />
              Only test Airblue flights
            </label>
            <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: -4 }}>
              Tick one or more to test only those flights (for example PIA + Airblue). Leave all unticked to test every
              provider. Click <strong>Find All Flights</strong> again after changing these.
            </div>
            <label className="checkbox-inline">
              <input
                type="checkbox"
                checked={envForm.selectSeat !== false}
                onChange={(e) => setEnvForm({ ...envForm, selectSeat: e.target.checked })}
              />
              Select a seat from Seat Map
            </label>
            <label className="checkbox-inline">
              <input
                type="checkbox"
                checked={envForm.selectBaggage !== false}
                onChange={(e) => setEnvForm({ ...envForm, selectBaggage: e.target.checked })}
              />
              Select additional baggage
            </label>
            <label className="checkbox-inline">
              <input
                type="checkbox"
                checked={envForm.generateTicket !== false}
                onChange={(e) => setEnvForm({ ...envForm, generateTicket: e.target.checked })}
              />
              Click Generate Ticket after booking
            </label>
            <label className="checkbox-inline">
              <input
                type="checkbox"
                checked={Boolean(envForm.requireTicketSuccess)}
                onChange={(e) => setEnvForm({ ...envForm, requireTicketSuccess: e.target.checked })}
              />
              Mark test Failed if ticket generation fails
            </label>
          </div>

          <div style={{ marginTop: 16 }}>
            <button type="submit" className="btn btn-primary" disabled={savingEnv}>
              {savingEnv ? 'Saving...' : 'Save Test Options'}
            </button>
          </div>
        </form>

        <div className="cleanup-box">
          <h3>Cleanup</h3>
          <div className="toolbar">
            <button type="button" className="btn btn-sm" onClick={onClearCheckpoint}>
              Reset Resume Progress
            </button>
            <button
              type="button"
              className="btn btn-sm btn-danger"
              onClick={() => {
                if (
                  window.confirm(
                    'Delete ALL saved test results, Excel CSV, and ALL screenshot folders? This cannot be undone.'
                  )
                ) {
                  onClearResults();
                }
              }}
            >
              Delete All Results &amp; Screenshots
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
