import React, { useCallback, useEffect, useState } from 'react';
import { api } from './api.js';
import OverviewTab from './components/OverviewTab.jsx';
import RoutesTab from './components/RoutesTab.jsx';
import SettingsTab from './components/SettingsTab.jsx';
import FlightsTab from './components/FlightsTab.jsx';
import ResultsTab from './components/ResultsTab.jsx';
import HowItWorksModal from './components/HowItWorksModal.jsx';

const TABS = [
  { id: 'overview', label: 'Home' },
  { id: 'flights', label: 'Flights' },
  { id: 'results', label: 'Results' },
  { id: 'routes', label: 'Routes' },
  { id: 'settings', label: 'Settings' },
];

export default function App() {
  const [activeTab, setActiveTab] = useState('overview');
  const [env, setEnv] = useState({});
  const [routes, setRoutes] = useState([]);
  const [passenger, setPassenger] = useState({});
  const [flightsData, setFlightsData] = useState({ flights: [], updatedAt: null });
  const [results, setResults] = useState([]);
  const [files, setFiles] = useState([]);
  const [runState, setRunState] = useState({ running: false, scenario: null, logs: [] });
  const [guideOpen, setGuideOpen] = useState(false);
  const [toast, setToast] = useState(null);

  function showToast(message, isError = false) {
    setToast({ message, isError });
    setTimeout(() => setToast(null), 3500);
  }

  const refreshAll = useCallback(async () => {
    try {
      const [cfg, flt, resData, fileData] = await Promise.all([
        api.getConfig(),
        api.getFlights(),
        api.getResults(),
        api.getFiles(),
      ]);
      setEnv(cfg.env || {});
      setRoutes(cfg.routes || []);
      setPassenger(cfg.passenger || {});
      setFlightsData({ flights: flt.flights || [], updatedAt: flt.updatedAt || null });
      setResults(resData.results || []);
      setFiles(fileData.files || []);
    } catch (err) {
      showToast(err.message, true);
    }
  }, []);

  useEffect(() => {
    refreshAll();
  }, [refreshAll]);

  useEffect(() => {
    const es = new EventSource('/api/runs/stream');
    es.addEventListener('snapshot', (e) => {
      const data = JSON.parse(e.data);
      setRunState({
        running: data.running,
        scenario: data.scenario,
        logs: data.logs || [],
      });
    });
    es.addEventListener('started', (e) => {
      const data = JSON.parse(e.data);
      setRunState({ running: true, scenario: data.scenario, logs: [] });
    });
    es.addEventListener('log', (e) => {
      const entry = JSON.parse(e.data);
      setRunState((prev) => ({
        ...prev,
        logs: [...prev.logs.slice(-900), entry],
      }));
    });
    es.addEventListener('finished', (e) => {
      const data = JSON.parse(e.data);
      setRunState((prev) => ({ ...prev, running: false }));
      refreshAll();
      showToast(
        `Finished "${data.scenario}" (exit code ${data.exitCode})`,
        data.exitCode !== 0
      );
    });
    return () => es.close();
  }, [refreshAll]);

  async function handleSaveRoutes(nextRoutes) {
    try {
      const res = await api.saveRoutes(nextRoutes);
      setRoutes(res.routes);
      showToast('Routes saved');
    } catch (err) {
      showToast(err.message, true);
    }
  }

  async function handleSaveEnv(nextEnv) {
    try {
      const res = await api.saveEnv(nextEnv);
      setEnv(res.env);
      showToast('Test options saved');
    } catch (err) {
      showToast(err.message, true);
    }
  }

  async function handleSavePassenger(nextPax) {
    try {
      const res = await api.savePassenger(nextPax);
      setPassenger(res.passenger);
      showToast('Traveler info saved');
    } catch (err) {
      showToast(err.message, true);
    }
  }

  async function handleStartRun(scenario, headed, workers) {
    try {
      await api.startRun({ scenario, headed, workers });
      showToast('Test started');
    } catch (err) {
      showToast(err.message, true);
    }
  }

  async function handleStartTargetedRun(targetFlights, headed = true) {
    try {
      await api.startRun({
        scenario: 'targeted',
        headed,
        workers: 1,
        targetFlights,
      });
      setActiveTab('overview');
      showToast(`Testing ${targetFlights.length} flight${targetFlights.length > 1 ? 's' : ''} one by one`);
    } catch (err) {
      showToast(err.message, true);
    }
  }

  async function handleStopRun() {
    try {
      await api.stopRun();
      showToast('Test stopped');
    } catch (err) {
      showToast(err.message, true);
    }
  }

  async function handleClearResults() {
    try {
      await api.clearResults();
      await refreshAll();
      showToast('All results and screenshots deleted');
    } catch (err) {
      showToast(err.message, true);
    }
  }

  async function handleDeleteResultEntry(row) {
    try {
      const res = await api.deleteResultEntry(row.Timestamp, row._originalIndex);
      await refreshAll();
      if (res.deletedFilesCount > 0) {
        showToast(`Deleted entry and ${res.deletedFilesCount} file(s)`);
      } else {
        showToast('Entry deleted');
      }
    } catch (err) {
      showToast(err.message, true);
    }
  }

  async function handleClearCheckpoint() {
    try {
      await api.clearCheckpoint();
      showToast('Resume progress reset');
    } catch (err) {
      showToast(err.message, true);
    }
  }

  async function handleDeleteFlight(flight) {
    try {
      await api.deleteFlightEntry(flight._originalIndex, flight.flightNumber, flight.route);
      await refreshAll();
      showToast('Flight removed');
    } catch (err) {
      showToast(err.message, true);
    }
  }

  async function handleDeleteSelectedFlights(selectedFlights) {
    try {
      const res = await api.deleteFlights(selectedFlights.map((f) => f._originalIndex));
      await refreshAll();
      showToast(`Removed ${res.deletedCount} flight(s)`);
    } catch (err) {
      showToast(err.message, true);
    }
  }

  async function handleClearFlights() {
    try {
      await api.clearFlights();
      await refreshAll();
      showToast('All saved flights deleted');
    } catch (err) {
      showToast(err.message, true);
    }
  }

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-badge">TP</div>
          <div>
            <h1>TripPlanner.pk Flight Tester</h1>
            <p>Website: {env.baseUrl || 'https://tripplannerpk.com'}</p>
          </div>
        </div>
        <div className="topbar-right">
          <button type="button" className="btn-guide" onClick={() => setGuideOpen(true)}>
            ? Quick Guide
          </button>
          <div className="status-dot">
            <span className={`dot ${runState.running ? 'running' : ''}`} />
            {runState.running ? 'Running test...' : 'Ready'}
          </div>
        </div>
      </header>

      <nav className="nav-tabs">
        {TABS.map((t) => (
          <button
            key={t.id}
            className={`nav-tab ${activeTab === t.id ? 'active' : ''}`}
            onClick={() => setActiveTab(t.id)}
          >
            {t.label}
            {t.id === 'flights' && flightsData.flights.length > 0 ? ` (${flightsData.flights.length})` : ''}
            {t.id === 'results' && results.length > 0 ? ` (${results.length})` : ''}
          </button>
        ))}
      </nav>

      <main className="main-content">
        {activeTab === 'overview' && (
          <OverviewTab
            routes={routes}
            flights={flightsData.flights}
            results={results}
            files={files}
            runState={runState}
            onStartRun={handleStartRun}
            onStopRun={handleStopRun}
            onRefresh={refreshAll}
            onOpenTab={setActiveTab}
            onOpenFlightsTab={() => setActiveTab('flights')}
            onOpenGuide={() => setGuideOpen(true)}
          />
        )}
        {activeTab === 'routes' && (
          <RoutesTab routes={routes} onSaveRoutes={handleSaveRoutes} />
        )}
        {activeTab === 'settings' && (
          <SettingsTab
            env={env}
            passenger={passenger}
            onSaveEnv={handleSaveEnv}
            onSavePassenger={handleSavePassenger}
            onClearResults={handleClearResults}
            onClearCheckpoint={handleClearCheckpoint}
          />
        )}
        {activeTab === 'flights' && (
          <FlightsTab
            flights={flightsData.flights}
            updatedAt={flightsData.updatedAt}
            runState={runState}
            onTestFlights={handleStartTargetedRun}
            onDeleteFlight={handleDeleteFlight}
            onDeleteSelectedFlights={handleDeleteSelectedFlights}
            onClearFlights={handleClearFlights}
          />
        )}
        {activeTab === 'results' && (
          <ResultsTab
            results={results}
            onRefresh={refreshAll}
            onDeleteEntry={handleDeleteResultEntry}
            onClearResults={handleClearResults}
          />
        )}
      </main>

      <HowItWorksModal open={guideOpen} onClose={() => setGuideOpen(false)} />

      {toast && (
        <div className={`toast ${toast.isError ? 'error' : ''}`}>{toast.message}</div>
      )}
    </div>
  );
}
