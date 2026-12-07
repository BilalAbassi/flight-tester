import React, { useEffect, useState } from 'react';
import { api } from '../api.js';

const GUIDE_TABS = [
  { id: 'steps', label: '1. Simple Steps' },
  { id: 'buttons', label: '2. Buttons Explained' },
  { id: 'tips', label: '3. Tips' },
  { id: 'docs', label: '4. Technical Notes' },
];

export default function HowItWorksModal({ open, onClose }) {
  const [subTab, setSubTab] = useState('steps');
  const [docState, setDocState] = useState({ loading: false, content: '', path: '', error: '' });

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    if (!open || docState.content) return;
    setDocState((prev) => ({ ...prev, loading: true, error: '' }));
    api
      .getFlowDocs()
      .then((res) => {
        setDocState({
          loading: false,
          content: res.content || 'FLOW_STEPS.md is empty.',
          path: res.path || '',
          error: '',
        });
      })
      .catch((err) => {
        setDocState({ loading: false, content: '', path: '', error: err.message });
      });
  }, [open, docState.content]);

  if (!open) return null;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div className="modal-card modal-wide" onClick={(e) => e.stopPropagation()}>
        <div className="card-header" style={{ marginBottom: 10 }}>
          <div>
            <h2 className="card-title">Quick Guide — How to Use This Dashboard</h2>
            <p className="card-subtitle">
              Runs real Chrome tests on your TripPlanner.pk site and saves every PNR, screenshot, and API error.
            </p>
          </div>
          <button type="button" className="btn btn-sm" onClick={onClose}>
            Close
          </button>
        </div>

        <div className="guide-tabs">
          {GUIDE_TABS.map((t) => (
            <button
              key={t.id}
              type="button"
              className={`guide-tab ${subTab === t.id ? 'active' : ''}`}
              onClick={() => setSubTab(t.id)}
            >
              {t.label}
            </button>
          ))}
        </div>

        {subTab === 'steps' && (
          <div className="guide-body">
            <p className="guide-intro">
              Follow these simple steps whenever you want to test flights:
            </p>

            <div className="flow-pipeline">
              <div className="flow-step">
                <div className="flow-num">1</div>
                <h4>Pick Your Routes</h4>
                <p>
                  Go to the <strong>Routes</strong> tab, turn on the cities you want (like ISB → DXB), and pick your travel dates.
                </p>
              </div>
              <div className="flow-step">
                <div className="flow-num">2</div>
                <h4>Find All Flights</h4>
                <p>
                  On <strong>Home</strong>, click <strong>1. Find All Flights</strong>. It opens Chrome, searches your routes, and saves every airline and flight number.
                </p>
              </div>
              <div className="flow-step">
                <div className="flow-num">3</div>
                <h4>Test Any Flight</h4>
                <p>
                  Open the <strong>Flights</strong> tab, search or tick flights, and click <strong>Test Flight</strong> (or <strong>Test Selected</strong>) to test them one by one.
                </p>
              </div>
              <div className="flow-step">
                <div className="flow-num">4</div>
                <h4>Check Results</h4>
                <p>
                  Open <strong>Results</strong> to see booking codes (PNRs), step-by-step screenshots, and hidden server errors.
                </p>
              </div>
            </div>

            <div className="guide-callout">
              <strong>Fresh keys every time:</strong> When testing multiple flights one by one, the browser runs a brand-new search before every flight so Travelport gives fresh booking keys.
            </div>
          </div>
        )}

        {subTab === 'buttons' && (
          <div className="guide-body">
            <div className="script-grid">
              <div className="script-card">
                <div className="script-head">
                  <span className="badge badge-green">1. Find All Flights</span>
                </div>
                <p>
                  Searches all your active routes and saves the full list of airlines and flight numbers into the <strong>Flights</strong> tab so you can pick any flight later.
                </p>
              </div>

              <div className="script-card">
                <div className="script-head">
                  <span className="badge badge-green">2. Test Full Booking</span>
                </div>
                <p>
                  Runs the complete flow automatically: Search → Select Flight → Fill Traveler Info → Pick Seat → Pick Extra Baggage → Review → Payment → Booking (PNR) → Generate Ticket.
                </p>
              </div>

              <div className="script-card">
                <div className="script-head">
                  <span className="badge badge-blue">Check Seats Only</span>
                </div>
                <p>
                  Quickly checks whether the airline opens a Seat Map and can select an available seat, without completing payment.
                </p>
              </div>

              <div className="script-card">
                <div className="script-head">
                  <span className="badge badge-blue">Check Baggage Only</span>
                </div>
                <p>
                  Quickly checks whether extra baggage options load and can be selected for the airline, without completing payment.
                </p>
              </div>
            </div>
          </div>
        )}

        {subTab === 'tips' && (
          <div className="guide-body">
            <ul className="guide-list">
              <li>
                <strong>Why does each screenshot show a black Network box at the bottom?</strong> That box catches backend API failures even when the website does not show any error popup on screen.
              </li>
              <li>
                <strong>Where are screenshots saved?</strong> Each flight gets its own folder, with a subfolder inside it for the date and route (for example: <code>Saudi_Arabian_Airlines_SV725/2026-12-29_ISB-DXB</code>).
              </li>
              <li>
                <strong>How do I delete old tests cleanly?</strong> Click <strong>Delete</strong> on any row in <strong>Results</strong> to remove both the row and all screenshots inside its folder.
              </li>
              <li>
                <strong>Traveler names during booking:</strong> Every test uses a random English first name and the airline&apos;s name as the last name (with your saved email and phone in <strong>Settings</strong>).
              </li>
              <li>
                <strong>Download for Excel:</strong> Click <strong>Download Excel (CSV)</strong> in the <strong>Results</strong> tab anytime to open all PNRs and errors in Excel.
              </li>
            </ul>
          </div>
        )}

        {subTab === 'docs' && (
          <div className="guide-body">
            {docState.loading && <p>Loading technical notes...</p>}
            {docState.error && <p style={{ color: 'var(--danger)' }}>{docState.error}</p>}
            {!docState.loading && !docState.error && (
              <>
                <div style={{ fontSize: 12, color: 'var(--muted)', marginBottom: 8 }}>
                  File: <code>{docState.path}</code>
                </div>
                <pre className="doc-pre">{docState.content}</pre>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
