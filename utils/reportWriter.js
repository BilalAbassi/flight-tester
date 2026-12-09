const { fixMojibake } = require('./textFix');
const fs = require('fs');
const path = require('path');
const {
  MAIN_EXCEL_PATH,
  writeMainExcelReport,
  writeFlightExcelReport,
} = require('./excelWriter');

const REPORTS_DIR = path.resolve(__dirname, '..', 'reports');
const CSV_PATH = path.join(REPORTS_DIR, 'booking-report.csv');
const JSON_PATH = path.join(REPORTS_DIR, 'booking-results.json');
const CHECKPOINT_PATH = path.join(REPORTS_DIR, 'checkpoint.json');

const CSV_HEADERS = [
  'Timestamp',
  'Scenario',
  'Route',
  'DepartureDate',
  'Provider',
  'Airline',
  'FlightNumber',
  'Price',
  'StageReached',
  'Status',
  'PNR',
  'TicketNumber',
  'SelectedSeat',
  'SelectedBaggage',
  'PassengerName',
  'Email',
  'ApiError',
  'ScreenshotPath',
];

function escapeCsv(value) {
  const str = value === null || value === undefined ? '' : String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function parseCsvLine(line) {
  const cols = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      cols.push(cur);
      cur = '';
    } else {
      cur += ch;
    }
  }
  cols.push(cur);
  return cols;
}

function ensureCsvSchema() {
  if (!fs.existsSync(CSV_PATH)) {
    fs.writeFileSync(CSV_PATH, CSV_HEADERS.join(',') + '\n', 'utf8');
    return;
  }
  const content = fs.readFileSync(CSV_PATH, 'utf8');
  const lines = content.split(/\r?\n/).filter((l) => l.length > 0);
  if (lines.length === 0) {
    fs.writeFileSync(CSV_PATH, CSV_HEADERS.join(',') + '\n', 'utf8');
    return;
  }
  const existingHeaders = parseCsvLine(lines[0]);
  if (CSV_HEADERS.every((h) => existingHeaders.includes(h))) {
    return;
  }

  // Re-map existing rows onto the current CSV_HEADERS so Excel columns stay aligned
  const migrated = [CSV_HEADERS.join(',')];
  for (let r = 1; r < lines.length; r++) {
    const cols = parseCsvLine(lines[r]);
    const rowObj = {};
    existingHeaders.forEach((h, idx) => {
      rowObj[h] = cols[idx] ?? '';
    });
    migrated.push(CSV_HEADERS.map((h) => escapeCsv(rowObj[h] ?? '')).join(','));
  }
  fs.writeFileSync(CSV_PATH, migrated.join('\n') + '\n', 'utf8');
}

/**
 * Append a booking/seatmap/baggage outcome row to CSV and JSON reports.
 * @param {object} row
 */
async function recordOutcome(row) {
  fs.mkdirSync(REPORTS_DIR, { recursive: true });
  ensureCsvSchema();

  const normalized = {
    Timestamp: new Date().toISOString(),
    Scenario: row.scenario || '',
    Route: row.route || '',
    DepartureDate: row.departureDate || '',
    Provider: row.provider || '',
    Airline: row.airline || '',
    FlightNumber: row.flightNumber || '',
    Price: row.price ?? '',
    StageReached: row.stageReached || '',
    Status: row.status || '',
    PNR: row.pnr || '',
    TicketNumber: row.ticketNumber || '',
    SelectedSeat: row.selectedSeat || '',
    SelectedBaggage: row.selectedBaggage || '',
    PassengerName: row.passengerName || '',
    Email: row.email || '',
    ApiError: fixMojibake(row.apiError || ''),
    ScreenshotPath: row.screenshotPath || '',
  };

  const line = CSV_HEADERS.map((h) => escapeCsv(normalized[h])).join(',');
  fs.appendFileSync(CSV_PATH, line + '\n', 'utf8');

  let existing = [];
  if (fs.existsSync(JSON_PATH)) {
    try {
      existing = JSON.parse(fs.readFileSync(JSON_PATH, 'utf8'));
      if (!Array.isArray(existing)) existing = [];
    } catch {
      existing = [];
    }
  }
  const fullEntry = {
    ...normalized,
    ScreenshotFolder: row.screenshotFolder || '',
    Screenshots: Array.isArray(row.screenshots) ? row.screenshots : [],
    Steps: Array.isArray(row.steps) ? row.steps : [],
  };
  existing.push(fullEntry);
  fs.writeFileSync(JSON_PATH, JSON.stringify(existing, null, 2), 'utf8');

  if (fullEntry.ScreenshotPath) {
    await writeFlightExcelReport(fullEntry);
  }
  await writeMainExcelReport(existing);

  return normalized;
}

function loadCheckpoint() {
  if (!fs.existsSync(CHECKPOINT_PATH)) return {};
  try {
    return JSON.parse(fs.readFileSync(CHECKPOINT_PATH, 'utf8'));
  } catch {
    return {};
  }
}

function markCheckpoint(key, data) {
  fs.mkdirSync(REPORTS_DIR, { recursive: true });
  const current = loadCheckpoint();
  current[key] = { ...data, updatedAt: new Date().toISOString() };
  fs.writeFileSync(CHECKPOINT_PATH, JSON.stringify(current, null, 2), 'utf8');
}

module.exports = {
  REPORTS_DIR,
  CSV_PATH,
  JSON_PATH,
  MAIN_EXCEL_PATH,
  recordOutcome,
  loadCheckpoint,
  markCheckpoint,
};
