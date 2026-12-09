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

const TRIP_TYPES = [
  { value: 'oneway', label: 'One Way' },
  { value: 'return', label: 'Round Trip' },
  { value: 'multicity', label: 'Multi City' },
];

const MAX_MC_LEGS = 3; // the site allows 2 or 3 flights in Multi City

function tripTypeOf(r) {
  const t = String(r?.tripType || '').toLowerCase();
  if (t === 'return' || t === 'roundtrip') return 'return';
  if (t === 'multicity') return 'multicity';
  return 'oneway';
}

function tripLabel(r) {
  return TRIP_TYPES.find((t) => t.value === tripTypeOf(r))?.label || 'One Way';
}

function routeCodes(r) {
  const type = tripTypeOf(r);
  if (type === 'return') return `${r.from} → ${r.to} → ${r.from}`;
  if (type === 'multicity' && Array.isArray(r.legs) && r.legs.length) {
    return [r.legs[0].from, ...r.legs.map((l) => l.to)].join(' → ');
  }
  return `${r.from} → ${r.to}`;
}

function blankLeg(prev, days) {
  return {
    from: prev?.to || '',
    fromQuery: prev?.toQuery || '',
    to: '',
    toQuery: '',
    departInDays: days,
    exactDate: '',
  };
}

const smallInput = { height: 30, padding: '0 6px', borderRadius: 6, border: '1px solid var(--border)' };

export default function RoutesTab({ routes, onSaveRoutes }) {
  const [tripType, setTripType] = useState('oneway');
  const [from, setFrom] = useState('ISB');
  const [fromQuery, setFromQuery] = useState('Islamabad');
  const [to, setTo] = useState('');
  const [toQuery, setToQuery] = useState('');
  const [dateMode, setDateMode] = useState('offset');
  const [departInDays, setDepartInDays] = useState(30);
  const [exactDate, setExactDate] = useState('');
  const [returnAfterDays, setReturnAfterDays] = useState(7);
  const [returnExactDate, setReturnExactDate] = useState('');
  const [mcLegs, setMcLegs] = useState([
    { from: 'ISB', fromQuery: 'Islamabad', to: '', toQuery: '', departInDays: 30, exactDate: '' },
    { from: '', fromQuery: '', to: '', toQuery: '', departInDays: 35, exactDate: '' },
  ]);
  const [formError, setFormError] = useState('');
  const [saving, setSaving] = useState(false);

  async function persist(nextRoutes) {
    setSaving(true);
    try {
      await onSaveRoutes(nextRoutes);
    } finally {
      setSaving(false);
    }
  }

  function updateMcLeg(i, patch) {
    setMcLegs((legs) =>
      legs.map((l, li) => {
        if (li === i) return { ...l, ...patch };
        // Keep the next flight starting where this one lands, unless the user changed it
        if (li === i + 1 && (patch.to !== undefined || patch.toQuery !== undefined)) {
          const prev = legs[i];
          const next = { ...l };
          if (patch.to !== undefined && (!l.from || l.from === prev.to)) next.from = patch.to;
          if (patch.toQuery !== undefined && (!l.fromQuery || l.fromQuery === prev.toQuery)) next.fromQuery = patch.toQuery;
          return next;
        }
        return l;
      })
    );
  }

  function addMcLeg() {
    setMcLegs((legs) =>
      legs.length >= MAX_MC_LEGS ? legs : [...legs, blankLeg(legs[legs.length - 1], (Number(legs[legs.length - 1]?.departInDays) || 30) + 5)]
    );
  }

  function removeMcLeg(i) {
    setMcLegs((legs) => (legs.length <= 2 ? legs : legs.filter((_, li) => li !== i)));
  }

  function buildRoute() {
    const base = { enabled: true, tripType, adults: 1, children: 0, infants: 0 };
    const stamp = Date.now().toString().slice(-4);

    if (tripType === 'multicity') {
      const legs = mcLegs.map((l) => ({
        from: l.from.trim().toUpperCase(),
        fromQuery: l.fromQuery.trim() || l.from.trim().toUpperCase(),
        to: l.to.trim().toUpperCase(),
        toQuery: l.toQuery.trim() || l.to.trim().toUpperCase(),
        departInDays: Number(l.departInDays) || 25,
        ...(dateMode === 'exact' && l.exactDate ? { exactDate: l.exactDate } : {}),
      }));
      if (legs.some((l) => !l.from || !l.to)) return { error: 'Fill in the From and To airport for every flight.' };
      if (dateMode === 'exact' && legs.some((l) => !l.exactDate)) return { error: 'Pick a date for every flight.' };
      for (let i = 1; i < legs.length; i++) {
        const a = dateMode === 'exact' ? legs[i - 1].exactDate : legs[i - 1].departInDays;
        const b = dateMode === 'exact' ? legs[i].exactDate : legs[i].departInDays;
        if (b < a) return { error: `Flight ${i + 1} must be on or after flight ${i}.` };
      }
      const codes = [legs[0].from, ...legs.map((l) => l.to)];
      return {
        route: {
          ...base,
          id: `${codes.join('-').toLowerCase()}-${stamp}`,
          name: `${legs.map((l) => l.fromQuery).concat(legs[legs.length - 1].toQuery).join(' to ')} (Multi City, 1 Adult)`,
          from: legs[0].from,
          fromQuery: legs[0].fromQuery,
          to: legs[legs.length - 1].to,
          toQuery: legs[legs.length - 1].toQuery,
          departInDays: legs[0].departInDays,
          ...(legs[0].exactDate ? { exactDate: legs[0].exactDate } : {}),
          legs,
        },
      };
    }

    const fromCode = from.trim().toUpperCase();
    const toCode = to.trim().toUpperCase();
    if (!fromCode || !toCode) return { error: 'Fill in the From and To airport.' };
    const route = {
      ...base,
      id: `${fromCode.toLowerCase()}-${toCode.toLowerCase()}${tripType === 'return' ? '-rt' : ''}-${stamp}`,
      name: `${fromQuery || fromCode} to ${toQuery || toCode} (${tripType === 'return' ? 'Round Trip' : 'One Way'}, 1 Adult)`,
      from: fromCode,
      fromQuery: fromQuery.trim() || fromCode,
      to: toCode,
      toQuery: toQuery.trim() || toCode,
      departInDays: Number(departInDays) || 25,
      ...(dateMode === 'exact' && exactDate ? { exactDate } : {}),
    };
    if (tripType === 'return') {
      if (dateMode === 'exact') {
        if (!returnExactDate) return { error: 'Pick a return date.' };
        if (exactDate && returnExactDate < exactDate) return { error: 'The return date must be on or after the travel date.' };
        route.returnExactDate = returnExactDate;
      } else {
        route.returnAfterDays = Math.max(0, Number(returnAfterDays) || 0);
      }
    }
    return { route };
  }

  async function handleAddRoute(e) {
    e.preventDefault();
    const { route, error } = buildRoute();
    if (error) {
      setFormError(error);
      return;
    }
    setFormError('');
    await persist([...routes, route]);
    setTo('');
    setToQuery('');
    setExactDate('');
    setReturnExactDate('');
    if (tripType === 'multicity') {
      setMcLegs((legs) => legs.map((l, i) => (i === 0 ? { ...l, to: '', toQuery: '', exactDate: '' } : { ...l, from: '', fromQuery: '', to: '', toQuery: '', exactDate: '' })));
    }
  }

  function applyPreset(preset) {
    setDateMode('offset');
    if (tripType === 'multicity') {
      // Quick pick fills the final destination
      updateMcLeg(mcLegs.length - 1, { to: preset.to, toQuery: preset.toQuery });
      return;
    }
    setTo(preset.to);
    setToQuery(preset.toQuery);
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

  function updateRouteLeg(idx, legIdx, patch) {
    const r = routes[idx];
    const legs = (r.legs || []).map((l, li) => (li === legIdx ? { ...l, ...patch } : l));
    const first = legs[0] || {};
    updateRouteField(idx, {
      legs,
      departInDays: first.departInDays,
      ...(first.exactDate ? { exactDate: first.exactDate } : {}),
    });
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

  function renderDepartDate(r, idx) {
    if (r.exactDate) {
      return (
        <div className="toolbar">
          <input
            type="date"
            value={r.exactDate}
            onChange={(e) => updateRouteField(idx, { exactDate: e.target.value })}
            style={smallInput}
          />
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => {
              const copy = { ...r };
              delete copy.exactDate;
              persist(routes.map((item, i) => (i === idx ? copy : item)));
            }}
          >
            Use +Days
          </button>
        </div>
      );
    }
    return (
      <div className="toolbar">
        <span className="badge badge-blue">+{r.departInDays} days</span>
        <input
          type="number"
          min={1}
          max={330}
          value={r.departInDays}
          onChange={(e) => updateRouteField(idx, { departInDays: Number(e.target.value) || 1 })}
          style={{ ...smallInput, width: 66 }}
        />
      </div>
    );
  }

  function renderTravelDates(r, idx) {
    const type = tripTypeOf(r);
    if (type === 'multicity' && Array.isArray(r.legs)) {
      return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          {r.legs.map((l, li) => (
            <div key={li} className="toolbar" style={{ whiteSpace: 'nowrap' }}>
              <span style={{ fontSize: 11.5, color: 'var(--muted)', minWidth: 64 }}>
                {l.from}-{l.to}
              </span>
              {l.exactDate ? (
                <input
                  type="date"
                  value={l.exactDate}
                  onChange={(e) => updateRouteLeg(idx, li, { exactDate: e.target.value })}
                  style={smallInput}
                />
              ) : (
                <>
                  <span className="badge badge-blue">+{l.departInDays} days</span>
                  <input
                    type="number"
                    min={1}
                    max={330}
                    value={l.departInDays}
                    onChange={(e) => updateRouteLeg(idx, li, { departInDays: Number(e.target.value) || 1 })}
                    style={{ ...smallInput, width: 66 }}
                  />
                </>
              )}
            </div>
          ))}
        </div>
      );
    }
    if (type === 'return') {
      return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
          <div className="toolbar" style={{ whiteSpace: 'nowrap' }}>
            <span style={{ fontSize: 11.5, color: 'var(--muted)', minWidth: 44 }}>Go</span>
            {renderDepartDate(r, idx)}
          </div>
          <div className="toolbar" style={{ whiteSpace: 'nowrap' }}>
            <span style={{ fontSize: 11.5, color: 'var(--muted)', minWidth: 44 }}>Return</span>
            {r.returnExactDate ? (
              <input
                type="date"
                value={r.returnExactDate}
                onChange={(e) => updateRouteField(idx, { returnExactDate: e.target.value })}
                style={smallInput}
              />
            ) : (
              <>
                <span className="badge badge-blue">{r.returnAfterDays ?? 7} days later</span>
                <input
                  type="number"
                  min={0}
                  max={330}
                  value={r.returnAfterDays ?? 7}
                  onChange={(e) => updateRouteField(idx, { returnAfterDays: Math.max(0, Number(e.target.value) || 0) })}
                  style={{ ...smallInput, width: 66 }}
                />
              </>
            )}
          </div>
        </div>
      );
    }
    return renderDepartDate(r, idx);
  }

  function renderCities(r) {
    const type = tripTypeOf(r);
    if (type === 'multicity' && Array.isArray(r.legs)) {
      return r.legs.map((l, li) => (
        <div key={li}>
          {l.fromQuery} → {l.toQuery}
        </div>
      ));
    }
    if (type === 'return') return `${r.fromQuery} ⇄ ${r.toQuery}`;
    return `${r.fromQuery} → ${r.toQuery}`;
  }

  return (
    <>
      <div className="card">
        <div className="card-header">
          <div>
            <h2 className="card-title">Add a Route</h2>
            <p className="card-subtitle">
              Choose the kind of trip, then pick a popular city below or type your own airports.
            </p>
          </div>
        </div>

        <div className="preset-row" style={{ marginBottom: 10 }}>
          <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--muted)', alignSelf: 'center' }}>
            Trip:
          </span>
          {TRIP_TYPES.map((t) => (
            <button
              key={t.value}
              type="button"
              className={`btn btn-sm${tripType === t.value ? ' btn-primary' : ''}`}
              onClick={() => {
                setTripType(t.value);
                setFormError('');
              }}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="preset-row">
          <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--muted)', alignSelf: 'center' }}>
            Quick Pick{tripType === 'multicity' ? ' (final city)' : ''}:
          </span>
          {CITY_PRESETS.map((p) => (
            <button key={p.to} type="button" className="btn btn-sm" onClick={() => applyPreset(p)}>
              {p.label}
            </button>
          ))}
        </div>

        <form onSubmit={handleAddRoute}>
          {tripType === 'multicity' ? (
            <>
              <div className="form-grid">
                <div className="field">
                  <label>Date Type</label>
                  <select value={dateMode} onChange={(e) => setDateMode(e.target.value)}>
                    <option value="offset">Days from today</option>
                    <option value="exact">Specific dates</option>
                  </select>
                </div>
              </div>
              {mcLegs.map((leg, i) => (
                <div key={i} style={{ marginTop: 12 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
                    <strong style={{ fontSize: 13 }}>Flight {i + 1}</strong>
                    {mcLegs.length > 2 && (
                      <button type="button" className="btn btn-sm" onClick={() => removeMcLeg(i)}>
                        Remove
                      </button>
                    )}
                  </div>
                  <div className="form-grid">
                    <div className="field">
                      <label>From Code</label>
                      <input
                        value={leg.from}
                        onChange={(e) => updateMcLeg(i, { from: e.target.value })}
                        placeholder="ISB"
                        maxLength={3}
                        required
                      />
                    </div>
                    <div className="field">
                      <label>From City</label>
                      <input value={leg.fromQuery} onChange={(e) => updateMcLeg(i, { fromQuery: e.target.value })} placeholder="Islamabad" />
                    </div>
                    <div className="field">
                      <label>To Code</label>
                      <input
                        value={leg.to}
                        onChange={(e) => updateMcLeg(i, { to: e.target.value })}
                        placeholder="KHI"
                        maxLength={3}
                        required
                      />
                    </div>
                    <div className="field">
                      <label>To City</label>
                      <input value={leg.toQuery} onChange={(e) => updateMcLeg(i, { toQuery: e.target.value })} placeholder="Karachi" />
                    </div>
                    {dateMode === 'offset' ? (
                      <div className="field">
                        <label>Days Ahead</label>
                        <input
                          type="number"
                          min={1}
                          max={330}
                          value={leg.departInDays}
                          onChange={(e) => updateMcLeg(i, { departInDays: Number(e.target.value) })}
                        />
                      </div>
                    ) : (
                      <div className="field">
                        <label>Travel Date</label>
                        <input
                          type="date"
                          value={leg.exactDate}
                          onChange={(e) => updateMcLeg(i, { exactDate: e.target.value })}
                          required
                        />
                      </div>
                    )}
                  </div>
                </div>
              ))}
              {mcLegs.length < MAX_MC_LEGS && (
                <div style={{ marginTop: 10 }}>
                  <button type="button" className="btn btn-sm" onClick={addMcLeg}>
                    + Add Another Flight
                  </button>
                </div>
              )}
            </>
          ) : (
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
              {tripType === 'return' &&
                (dateMode === 'offset' ? (
                  <div className="field">
                    <label>Come Back After (days)</label>
                    <input
                      type="number"
                      min={0}
                      max={330}
                      value={returnAfterDays}
                      onChange={(e) => setReturnAfterDays(Number(e.target.value))}
                    />
                  </div>
                ) : (
                  <div className="field">
                    <label>Return Date</label>
                    <input
                      type="date"
                      value={returnExactDate}
                      min={exactDate || undefined}
                      onChange={(e) => setReturnExactDate(e.target.value)}
                      required
                    />
                  </div>
                ))}
            </div>
          )}
          {formError && (
            <div style={{ marginTop: 10, color: 'var(--danger, #c0392b)', fontSize: 13 }}>{formError}</div>
          )}
          <div style={{ marginTop: 14 }}>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              {saving ? 'Saving...' : `+ Add ${tripLabel({ tripType })} Route`}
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
                <th>Trip</th>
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
                    <strong>{routeCodes(r)}</strong>
                    <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>{r.name}</div>
                  </td>
                  <td>
                    <span className="badge badge-gray">{tripLabel(r)}</span>
                  </td>
                  <td className="mono">{renderCities(r)}</td>
                  <td style={{ minWidth: 250 }}>{renderTravelDates(r, idx)}</td>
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
                  <td colSpan={7} className="empty-state">No routes added yet. Add your first route above!</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}
