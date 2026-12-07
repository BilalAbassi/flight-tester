import React, { useState } from 'react';

const CITY_PRESETS = [
  { label: 'Dubai (DXB)', to: 'DXB', toQuery: 'Dubai', departInDays: 25 },
  { label: 'London (LHR)', to: 'LHR', toQuery: 'London', departInDays: 32 },
  { label: 'Jeddah (JED)', to: 'JED', toQuery: 'Jeddah', departInDays: 38 },
  { label: 'Doha (DOH)', to: 'DOH', toQuery: 'Doha', departInDays: 42 },
  { label: 'Istanbul (IST)', to: 'IST', toQuery: 'Istanbul', departInDays: 45 },
  { label: 'Manchester (MAN)', to: 'MAN', toQuery: 'Manchester', departInDays: 50 },
  { label: 'Toronto (YYZ)', to: 'YYZ', toQuery: 'Toronto', departInDays: 55 },
];

export default function RoutesTab({ routes, onSaveRoutes }) {
  const [from, setFrom] = useState('ISB');
  const [fromQuery, setFromQuery] = useState('Islamabad');
  const [to, setTo] = useState('');
  const [toQuery, setToQuery] = useState('');
  const [dateMode, setDateMode] = useState('offset');
  const [departInDays, setDepartInDays] = useState(30);
  const [exactDate, setExactDate] = useState('');
  const [saving, setSaving] = useState(false);

  async function persist(nextRoutes) {
    setSaving(true);
    try {
      await onSaveRoutes(nextRoutes);
    } finally {
      setSaving(false);
    }
  }

  async function handleAddRoute(e) {
    e.preventDefault();
    const fromCode = from.trim().toUpperCase();
    const toCode = to.trim().toUpperCase();
    if (!fromCode || !toCode) return;

    const newRoute = {
      id: `${fromCode.toLowerCase()}-${toCode.toLowerCase()}-${Date.now().toString().slice(-4)}`,
      name: `${fromQuery || fromCode} to ${toQuery || toCode} (One Way, 1 Adult)`,
      enabled: true,
      tripType: 'oneway',
      from: fromCode,
      fromQuery: fromQuery.trim() || fromCode,
      to: toCode,
      toQuery: toQuery.trim() || toCode,
      departInDays: Number(departInDays) || 25,
      ...(dateMode === 'exact' && exactDate ? { exactDate } : {}),
      adults: 1,
      children: 0,
      infants: 0,
    };

    await persist([...routes, newRoute]);
    setTo('');
    setToQuery('');
    setExactDate('');
  }

  function applyPreset(preset) {
    setTo(preset.to);
    setToQuery(preset.toQuery);
    setDateMode('offset');
    setDepartInDays(preset.departInDays);
  }

  function toggleRoute(idx) {
    const next = routes.map((r, i) => (i === idx ? { ...r, enabled: !r.enabled } : r));
    persist(next);
  }

  function updateRouteField(idx, patch) {
    const next = routes.map((r, i) => (i === idx ? { ...r, ...patch } : r));
    persist(next);
  }

  function deleteRoute(idx) {
    const next = routes.filter((_, i) => i !== idx);
    persist(next);
  }

  function formatTravelers(r) {
    const adt = r.adults ?? 1;
    const chd = r.children ?? 0;
    const inf = r.infants ?? 0;
    if (adt === 1 && chd === 0 && inf === 0) return '1 Adult';
    const parts = [`${adt} Adult${adt > 1 ? 's' : ''}`];
    if (chd > 0) parts.push(`${chd} Child`);
    if (inf > 0) parts.push(`${inf} Infant`);
    return parts.join(', ');
  }

  return (
    <>
      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Add a Route</h2>
            <p className="card-subtitle">
              Pick a popular city below or type your own departure and destination airports.
            </p>
          </div>
        </div>

        <div className="preset-row">
          <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--muted)', alignSelf: 'center' }}>
            Quick Pick:
          </span>
          {CITY_PRESETS.map((p) => (
            <button key={p.to} type="button" className="btn btn-sm" onClick={() => applyPreset(p)}>
              {p.label}
            </button>
          ))}
        </div>

        <form onSubmit={handleAddRoute}>
          <div className="form-grid">
            <div className="field">
              <label>From Code (e.g. ISB)</label>
              <input value={from} onChange={(e) => setFrom(e.target.value)} placeholder="ISB" maxLength={3} required />
            </div>
            <div className="field">
              <label>From City</label>
              <input value={fromQuery} onChange={(e) => setFromQuery(e.target.value)} placeholder="Islamabad" />
            </div>
            <div className="field">
              <label>To Code (e.g. DXB)</label>
              <input value={to} onChange={(e) => setTo(e.target.value)} placeholder="LHR / DXB / JED" maxLength={3} required />
            </div>
            <div className="field">
              <label>To City</label>
              <input value={toQuery} onChange={(e) => setToQuery(e.target.value)} placeholder="London" />
            </div>
            <div className="field">
              <label>Date Type</label>
              <select value={dateMode} onChange={(e) => setDateMode(e.target.value)}>
                <option value="offset">Days from today</option>
                <option value="exact">Specific date</option>
              </select>
            </div>
            {dateMode === 'offset' ? (
              <div className="field">
                <label>Days Ahead</label>
                <input
                  type="number"
                  min={1}
                  max={330}
                  value={departInDays}
                  onChange={(e) => setDepartInDays(Number(e.target.value))}
                />
              </div>
            ) : (
              <div className="field">
                <label>Travel Date</label>
                <input type="date" value={exactDate} onChange={(e) => setExactDate(e.target.value)} required />
              </div>
            )}
          </div>
          <div style={{ marginTop: 14 }}>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? 'Saving...' : '+ Add Route'}
            </button>
          </div>
        </form>
      </div>

      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Your Routes ({routes.length})</h2>
            <p className="card-subtitle">Turn routes on or off to choose which ones are included when you run tests.</p>
          </div>
        </div>

        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Active</th>
                <th>Route</th>
                <th>Cities</th>
                <th>Travel Date</th>
                <th>Travelers</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {routes.map((r, idx) => (
                <tr key={r.id || idx}>
                  <td>
                    <input
                      type="checkbox"
                      checked={Boolean(r.enabled)}
                      onChange={() => toggleRoute(idx)}
                      disabled={saving}
                    />
                  </td>
                  <td>
                    <strong>{r.from} → {r.to}</strong>
                    <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>{r.name}</div>
                  </td>
                  <td className="mono">{r.fromQuery} → {r.toQuery}</td>
                  <td>
                    {r.exactDate ? (
                      <div className="toolbar">
                        <input
                          type="date"
                          value={r.exactDate}
                          onChange={(e) => updateRouteField(idx, { exactDate: e.target.value })}
                          style={{ height: 30, padding: '0 6px', borderRadius: 6, border: '1px solid var(--border)' }}
                        />
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => {
                            const copy = { ...r };
                            delete copy.exactDate;
                            updateRouteField(idx, copy);
                            persist(routes.map((item, i) => (i === idx ? copy : item)));
                          }}
                        >
                          Use +Days
                        </button>
                      </div>
                    ) : (
                      <div className="toolbar">
                        <span className="badge badge-blue">+{r.departInDays} days</span>
                        <input
                          type="number"
                          min={1}
                          max={330}
                          value={r.departInDays}
                          onChange={(e) => updateRouteField(idx, { departInDays: Number(e.target.value) || 1 })}
                          style={{ width: 66, height: 30, padding: '0 6px', borderRadius: 6, border: '1px solid var(--border)' }}
                        />
                      </div>
                    )}
                  </td>
                  <td>
                    <span className="badge badge-gray">
                      {formatTravelers(r)}
                    </span>
                  </td>
                  <td>
                    <button type="button" className="btn btn-sm" onClick={() => deleteRoute(idx)} disabled={saving}>
                      Remove
                    </button>
                  </td>
                </tr>
              ))}
              {routes.length === 0 && (
                <tr>
                  <td colSpan={6} className="empty-state">No routes added yet. Add your first route above!</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
