const fs = require('fs');
const path = require('path');
const { REPORTS_DIR } = require('./reportWriter');

const SCREENSHOTS_ROOT = path.join(REPORTS_DIR, 'screenshots');

/**
 * Make a string safe for Windows folder and file names.
 */
function sanitizeName(str, maxLen = 80) {
  return String(str || '')
    .replace(/->/g, '-')
    .replace(/[<>:"/\\|?*]+/g, '-')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/-+/g, '-')
    .replace(/^[_-]+|[_-]+$/g, '')
    .slice(0, maxLen) || 'flight';
}

/**
 * Creates a screenshotter that saves all step screenshots (plus a mini Network Activity
 * panel stamped at the bottom of each image) and `network-log.json` inside a dedicated
 * folder named after the flight (`reports/screenshots/<Airline>_<Flight>_<Route>_<Date>/`).
 * @param {import('@playwright/test').Page} page
 */
function createFlightScreenshotter(
  page,
  { prefix = 'run', flight = {}, route = '', departureDate = '', apiSniffer = null } = {}
) {
  const airlinePart = sanitizeName(flight.airlineName || flight.airlineCode || 'Airline', 40);
  const rawFlightNo = flight.flightNumber || (flight.index !== undefined ? `idx${flight.index}` : '');
  const flightNoPart = rawFlightNo ? sanitizeName(rawFlightNo, 30) : '';
  const flightFolder = [airlinePart, flightNoPart].filter(Boolean).join('_');

  const routePart = sanitizeName(route || flight.route || 'ROUTE', 15);
  const datePart = sanitizeName(departureDate || flight.departureDateIso || '', 15);
  const baseSubFolder = [datePart, routePart].filter(Boolean).join('_') || 'run';

  const parentFolderPath = path.join(SCREENSHOTS_ROOT, flightFolder);
  let subFolder = baseSubFolder;
  let folderPath = path.join(parentFolderPath, subFolder);
  let suffix = 2;
  while (fs.existsSync(folderPath)) {
    subFolder = `${baseSubFolder}_run${suffix}`;
    folderPath = path.join(parentFolderPath, subFolder);
    suffix += 1;
  }
  const folderName = `${flightFolder}/${subFolder}`;
  fs.mkdirSync(folderPath, { recursive: true });

  const capturedFiles = [];
  let stepCounter = 0;

  async function injectNetworkPanel(stepLabel) {
    if (!apiSniffer) return;
    const calls = apiSniffer.getAllCalls().slice(-10).reverse();
    const errors = apiSniffer.getErrors().slice(-5).reverse();
    const totalCount = apiSniffer.getAllCalls().length;
    const errorCount = apiSniffer.getErrors().length;

    await page
      .evaluate(
        ({ stepLabel: label, calls: cList, errors: eList, totalCount: total, errorCount: errs }) => {
          const old = document.getElementById('__pw_network_panel__');
          if (old) old.remove();

          const panel = document.createElement('div');
          panel.id = '__pw_network_panel__';
          panel.style.cssText = [
            'background:#0f1712',
            'color:#e2ece5',
            'font-family:Consolas,Monaco,monospace',
            'font-size:12px',
            'padding:16px 24px',
            'border-top:3px solid #3b9b3e',
            'width:100%',
            'box-sizing:border-box',
          ].join(';');

          const header = document.createElement('div');
          header.style.cssText = 'display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;font-weight:700;font-size:13px;';
          header.textContent = `NETWORK PANEL — Step: ${label}  |  API Calls: ${total}  |  Errors: ${errs}`;
          if (errs > 0) header.style.color = '#fca5a5';
          panel.appendChild(header);

          if (eList.length > 0) {
            const errBox = document.createElement('div');
            errBox.style.cssText = 'background:#3b1212;border:1px solid #ef4444;border-radius:6px;padding:8px 12px;margin-bottom:10px;';
            eList.forEach((er) => {
              const row = document.createElement('div');
              row.style.cssText = 'color:#fecaca;margin:2px 0;word-break:break-word;';
              row.textContent = `[ERROR ${er.status}] ${er.url} -> ${er.message}`;
              errBox.appendChild(row);
            });
            panel.appendChild(errBox);
          }

          if (cList.length === 0) {
            const empty = document.createElement('div');
            empty.style.color = '#94a3b8';
            empty.textContent = 'No API calls recorded yet.';
            panel.appendChild(empty);
          } else {
            const table = document.createElement('table');
            table.style.cssText = 'width:100%;border-collapse:collapse;font-size:11.5px;';
            cList.forEach((c) => {
              const tr = document.createElement('tr');
              tr.style.borderBottom = '1px solid #1f2d24';
              const statusColor = c.ok ? '#4ade80' : '#f87171';

              const tdStatus = document.createElement('td');
              tdStatus.style.cssText = `padding:4px 8px;font-weight:700;color:${statusColor};white-space:nowrap;width:55px;`;
              tdStatus.textContent = String(c.status);

              const tdMethod = document.createElement('td');
              tdMethod.style.cssText = 'padding:4px 8px;color:#93c5fd;white-space:nowrap;width:55px;';
              tdMethod.textContent = c.method;

              const tdUrl = document.createElement('td');
              tdUrl.style.cssText = 'padding:4px 8px;color:#e2ece5;white-space:nowrap;';
              tdUrl.textContent = c.shortUrl || c.url;

              const tdMsg = document.createElement('td');
              tdMsg.style.cssText = `padding:4px 8px;color:${c.ok ? '#a7b8ad' : '#fecaca'};word-break:break-word;`;
              tdMsg.textContent = String(c.message || '').slice(0, 180);

              tr.append(tdStatus, tdMethod, tdUrl, tdMsg);
              table.appendChild(tr);
            });
            panel.appendChild(table);
          }

          document.body.appendChild(panel);
        },
        { stepLabel, calls, errors, totalCount, errorCount }
      )
      .catch(() => {});
  }

  async function removeNetworkPanel() {
    if (!apiSniffer) return;
    await page
      .evaluate(() => {
        const el = document.getElementById('__pw_network_panel__');
        if (el) el.remove();
      })
      .catch(() => {});
  }

  async function capture(stepLabel, { fullPage = true } = {}) {
    stepCounter += 1;
    const num = String(stepCounter).padStart(2, '0');
    const cleanStep = sanitizeName(stepLabel, 40);
    const fileName = `${sanitizeName(prefix, 20)}-${num}-${cleanStep}.png`;
    const filePath = path.join(folderPath, fileName);

    try {
      await injectNetworkPanel(stepLabel);
      await page.screenshot({ path: filePath, fullPage });
      capturedFiles.push(`${folderName}/${fileName}`);
      return filePath;
    } catch {
      return '';
    } finally {
      await removeNetworkPanel();
    }
  }

  function saveNetworkLog() {
    if (!apiSniffer) return '';
    const calls = apiSniffer.getAllCalls();
    const errors = apiSniffer.getErrors();
    const logPath = path.join(folderPath, 'network-log.json');
    const payload = {
      flight: flight.airlineName || '',
      flightNumber: flight.flightNumber || '',
      route: route || flight.route || '',
      departureDate: departureDate || flight.departureDateIso || '',
      savedAt: new Date().toISOString(),
      totalCalls: calls.length,
      errorCount: errors.length,
      errors,
      calls,
    };
    fs.writeFileSync(logPath, JSON.stringify(payload, null, 2), 'utf8');
    return logPath;
  }

  return {
    folderName,
    folderPath,
    capture,
    saveNetworkLog,
    getFiles: () => [...capturedFiles],
  };
}

module.exports = {
  SCREENSHOTS_ROOT,
  sanitizeName,
  createFlightScreenshotter,
};
