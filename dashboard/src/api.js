async function request(url, options = {}) {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  if (!res.ok) {
    let msg = `HTTP ${res.status}`;
    try {
      const data = await res.json();
      msg = data.error || data.message || msg;
    } catch {}
    throw new Error(msg);
  }
  return res.json();
}

export const api = {
  getConfig: () => request('/api/config'),
  saveEnv: (env) => request('/api/config/env', { method: 'PUT', body: JSON.stringify(env) }),
  saveRoutes: (routes) => request('/api/config/routes', { method: 'PUT', body: JSON.stringify(routes) }),
  savePassenger: (passenger) => request('/api/config/passenger', { method: 'PUT', body: JSON.stringify(passenger) }),
  getFlights: () => request('/api/flights'),
  deleteFlightEntry: (index, flightNumber, route) => {
    const params = new URLSearchParams();
    if (index !== undefined && index !== null) params.set('index', String(index));
    if (flightNumber) params.set('flightNumber', flightNumber);
    if (route) params.set('route', route);
    return request(`/api/flights/entry?${params.toString()}`, { method: 'DELETE' });
  },
  deleteFlights: (indices) =>
    request('/api/flights/delete', { method: 'POST', body: JSON.stringify({ indices }) }),
  clearFlights: () => request('/api/flights', { method: 'DELETE' }),
  getResults: () => request('/api/reports/results'),
  deleteResultEntry: (timestamp, index) => {
    const params = new URLSearchParams();
    if (timestamp) params.set('timestamp', timestamp);
    if (index !== undefined && index !== null) params.set('index', String(index));
    return request(`/api/reports/results/entry?${params.toString()}`, { method: 'DELETE' });
  },
  clearResults: () => request('/api/reports/results', { method: 'DELETE' }),
  clearCheckpoint: () => request('/api/reports/checkpoint', { method: 'DELETE' }),
  getFiles: () => request('/api/files'),
  getFlowDocs: () => request('/api/docs/flow-steps'),
  getRunStatus: () => request('/api/runs/status'),
  startRun: (payload) => request('/api/runs/start', { method: 'POST', body: JSON.stringify(payload) }),
  stopRun: () => request('/api/runs/stop', { method: 'POST' }),
};
