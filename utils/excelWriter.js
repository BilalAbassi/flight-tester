const fs = require('fs');
const path = require('path');
const ExcelJS = require('exceljs');
const { buildStepsFromRecord } = require('./stepTimetable');

const REPORTS_DIR = path.resolve(__dirname, '..', 'reports');
const MAIN_EXCEL_PATH = path.join(REPORTS_DIR, 'booking-report.xlsx');

const EXCEL_COLUMNS = [
  { key: 'Timestamp', header: 'Timestamp', width: 22 },
  { key: 'Scenario', header: 'Scenario', width: 15 },
  { key: 'Route', header: 'Route', width: 11 },
  { key: 'DepartureDate', header: 'DepartureDate', width: 14 },
  { key: 'Provider', header: 'Provider', width: 12 },
  { key: 'Airline', header: 'Airline', width: 26 },
  { key: 'FlightNumber', header: 'FlightNumber', width: 18 },
  { key: 'Price', header: 'Price', width: 14 },
  { key: 'StageReached', header: 'StageReached', width: 24 },
  { key: 'Status', header: 'Status', width: 22 },
  { key: 'PNR', header: 'PNR', width: 14 },
  { key: 'TicketNumber', header: 'TicketNumber', width: 18 },
  { key: 'SelectedSeat', header: 'SelectedSeat', width: 14 },
  { key: 'SelectedBaggage', header: 'SelectedBaggage', width: 26 },
  { key: 'PassengerName', header: 'PassengerName', width: 28 },
  { key: 'Email', header: 'Email', width: 26 },
  { key: 'ApiError', header: 'ApiError', width: 46 },
  { key: 'ScreenshotPath', header: 'ScreenshotPath', width: 46 },
];

function sanitizePart(str, maxLen) {
  return String(str || '')
    .replace(/->/g, '_')
    .replace(/[<>:"/\\|?*\s]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, maxLen)
    .replace(/_+$/g, '');
}

/**
 * Build a short, unique, Excel-safe `.xlsx` filename (<= 60 chars) for a flight folder.
 */
function buildFlightExcelFilename(row = {}) {
  const airline = sanitizePart(row.Airline || row.airline || 'Flight', 20);
  const flightNo = sanitizePart(row.FlightNumber || row.flightNumber || '', 16);
  const date = sanitizePart(row.DepartureDate || row.departureDate || '', 10);
  const route = sanitizePart(row.Route || row.route || '', 10);

  const stem = [airline, flightNo, date, route]
    .filter(Boolean)
    .join('_')
    .slice(0, 55)
    .replace(/_+$/g, '');

  return `${stem || 'flight-report'}.xlsx`;
}

function getStatusStyle(status) {
  if (status === 'PASSED') {
    return { fill: 'FFEAF6EB', font: 'FF166534' };
  }
  if (status === 'BOOKED_TICKET_FAILED' || status === 'UNAVAILABLE_FOR_CARRIER' || status === 'NOT_AVAILABLE') {
    return { fill: 'FFFFFBEB', font: 'FF92400E' };
  }
  if (status === 'SKIPPED') {
    return { fill: 'FFEDF1EE', font: 'FF4B5563' };
  }
  if (status === 'FAILED') {
    return { fill: 'FFFEF2F2', font: 'FF991B1B' };
  }
  return null;
}

function styleHeaderRow(row) {
  row.height = 22;
  row.eachCell((cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF152219' } };
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 11 };
    cell.alignment = { vertical: 'middle', horizontal: 'left' };
  });
}

async function safeWriteWorkbook(workbook, outPath) {
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const baseNoExt = outPath.replace(/\.xlsx$/i, '');
  const tmpPath = `${baseNoExt}.tmp.xlsx`;
  try {
    await workbook.xlsx.writeFile(tmpPath);
    fs.renameSync(tmpPath, outPath);
    return outPath;
  } catch (err) {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch {}
    if (err && (err.code === 'EBUSY' || err.code === 'EPERM')) {
      console.warn(`[Excel] Could not update "${path.basename(outPath)}" because it is currently open (${err.code}).`);
      return '';
    }
    throw err;
  }
}

/**
 * Write or update the main Excel workbook containing all tested flights + airline summary.
 * @param {Array<object>} rows
 * @param {string} outPath
 */
async function writeMainExcelReport(rows = [], outPath = MAIN_EXCEL_PATH) {
  const safeRows = Array.isArray(rows) ? rows : [];
  const wb = new ExcelJS.Workbook();
  wb.creator = 'TripPlanner.pk Flight Tester';
  wb.created = new Date();

  // Sheet 1: All Results
  const sheet = wb.addWorksheet('All Results', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  sheet.columns = EXCEL_COLUMNS;
  styleHeaderRow(sheet.getRow(1));
  sheet.autoFilter = 'A1:R1';

  for (const r of safeRows) {
    const rowData = {};
    for (const col of EXCEL_COLUMNS) {
      rowData[col.key] = r?.[col.key] ?? '';
    }
    const added = sheet.addRow(rowData);
    added.alignment = { vertical: 'top', wrapText: false };
    added.getCell('ApiError').alignment = { vertical: 'top', wrapText: true };

    const st = getStatusStyle(r?.Status);
    if (st) {
      const cell = added.getCell('Status');
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: st.fill } };
      cell.font = { bold: true, color: { argb: st.font } };
    }
  }

  // Sheet 2: Summary by Airline
  const sumSheet = wb.addWorksheet('Summary by Airline');
  sumSheet.columns = [
    { key: 'c1', width: 32 },
    { key: 'c2', width: 14 },
    { key: 'c3', width: 12 },
    { key: 'c4', width: 22 },
    { key: 'c5', width: 12 },
    { key: 'c6', width: 16 },
    { key: 'c7', width: 16 },
  ];

  const total = safeRows.length;
  const passed = safeRows.filter((r) => r.Status === 'PASSED').length;
  const bookedTicketFailed = safeRows.filter((r) => r.Status === 'BOOKED_TICKET_FAILED').length;
  const failed = safeRows.filter((r) => r.Status === 'FAILED').length;
  const notOffered = safeRows.filter((r) => r.Status === 'UNAVAILABLE_FOR_CARRIER').length;

  const titleRow = sumSheet.addRow(['Overall Test Summary', 'Count']);
  styleHeaderRow(titleRow);
  sumSheet.addRow(['Total Tests', total]);
  sumSheet.addRow(['Passed', passed]);
  sumSheet.addRow(['Booked · Ticket Failed', bookedTicketFailed]);
  sumSheet.addRow(['Failed', failed]);
  sumSheet.addRow(['Not Offered', notOffered]);
  sumSheet.addRow([]);

  const airlineHeader = sumSheet.addRow([
    'Airline',
    'Total Tests',
    'Passed',
    'Booked (Ticket Failed)',
    'Failed',
    'Latest PNR',
    'Latest Price',
  ]);
  styleHeaderRow(airlineHeader);

  const byAirline = new Map();
  for (const r of safeRows) {
    const key = r.Airline || 'Unknown Airline';
    if (!byAirline.has(key)) {
      byAirline.set(key, {
        airline: key,
        total: 0,
        passed: 0,
        bookedTicketFailed: 0,
        failed: 0,
        latestPnr: '',
        latestPrice: '',
      });
    }
    const stat = byAirline.get(key);
    stat.total += 1;
    if (r.Status === 'PASSED') stat.passed += 1;
    else if (r.Status === 'BOOKED_TICKET_FAILED') stat.bookedTicketFailed += 1;
    else if (r.Status === 'FAILED') stat.failed += 1;
    if (r.PNR) stat.latestPnr = r.PNR;
    if (r.Price) stat.latestPrice = r.Price;
  }

  for (const stat of byAirline.values()) {
    sumSheet.addRow([
      stat.airline,
      stat.total,
      stat.passed,
      stat.bookedTicketFailed,
      stat.failed,
      stat.latestPnr,
      stat.latestPrice,
    ]);
  }

  return safeWriteWorkbook(wb, outPath);
}

/**
 * Write a dedicated per-flight `.xlsx` report inside that flight's screenshot folder.
 * @param {object} row
 * @param {{ folderPath?: string, networkCalls?: Array<object> }} options
 */
async function writeFlightExcelReport(row = {}, { folderPath, networkCalls } = {}) {
  const targetDir = folderPath || row.ScreenshotPath || '';
  if (!targetDir || !fs.existsSync(targetDir) || !fs.statSync(targetDir).isDirectory()) {
    return '';
  }

  let calls = Array.isArray(networkCalls) ? networkCalls : null;
  if (!calls) {
    const logPath = path.join(targetDir, 'network-log.json');
    if (fs.existsSync(logPath)) {
      try {
        const parsed = JSON.parse(fs.readFileSync(logPath, 'utf8'));
        calls = Array.isArray(parsed.calls) ? parsed.calls : [];
      } catch {
        calls = [];
      }
    } else {
      calls = [];
    }
  }

  const wb = new ExcelJS.Workbook();
  wb.creator = 'TripPlanner.pk Flight Tester';
  wb.created = new Date();

  // Sheet 1: Flight Test Details + Step-by-Step Timetable
  const detailsSheet = wb.addWorksheet('Flight Test Details');
  detailsSheet.columns = [
    { key: 'c1', width: 22 },
    { key: 'c2', width: 28 },
    { key: 'c3', width: 24 },
    { key: 'c4', width: 14 },
    { key: 'c5', width: 18 },
    { key: 'c6', width: 38 },
    { key: 'c7', width: 46 },
    { key: 'c8', width: 30 },
  ];
  styleHeaderRow(detailsSheet.addRow(['Field', 'Value']));

  const detailPairs = [
    ['Airline', row.Airline || ''],
    ['Flight Number', row.FlightNumber || ''],
    ['Route', row.Route || ''],
    ['Departure Date', row.DepartureDate || ''],
    ['Price', row.Price || ''],
    ['Test Type', row.Scenario || ''],
    ['Status', row.Status || ''],
    ['Stage Reached', row.StageReached || ''],
    ['PNR', row.PNR || ''],
    ['Ticket Number', row.TicketNumber || ''],
    ['Selected Seat', row.SelectedSeat || ''],
    ['Selected Baggage', row.SelectedBaggage || ''],
    ['Passenger Name', row.PassengerName || ''],
    ['Email', row.Email || ''],
    ['API Error', row.ApiError || ''],
    ['Timestamp', row.Timestamp || ''],
    ['Screenshot Folder', row.ScreenshotFolder || targetDir],
  ];

  for (const [field, value] of detailPairs) {
    const added = detailsSheet.addRow([field, value]);
    added.getCell(1).font = { bold: true };
    added.getCell(2).alignment = { wrapText: true, vertical: 'top' };
    if (field === 'Status') {
      const st = getStatusStyle(String(value));
      if (st) {
        added.getCell(2).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: st.fill } };
        added.getCell(2).font = { bold: true, color: { argb: st.font } };
      }
    }
  }

  // Step-by-Step Timetable section
  const steps = buildStepsFromRecord(row, calls);
  detailsSheet.addRow([]);
  const ttTitle = detailsSheet.addRow(['Step-by-Step Timetable']);
  ttTitle.getCell(1).font = { bold: true, size: 12 };
  styleHeaderRow(
    detailsSheet.addRow([
      '#',
      'Step',
      'Time',
      'Duration (s)',
      'Status',
      'Details',
      'Error (Where It Happened)',
      'Screenshot',
    ])
  );

  for (const s of steps) {
    const added = detailsSheet.addRow([
      s.order ?? '',
      s.step || '',
      s.time || '',
      s.durationSec !== '' && s.durationSec !== undefined ? `${s.durationSec}s` : '',
      s.status || '',
      s.detail || '',
      s.error || '',
      s.screenshot || '',
    ]);
    added.alignment = { vertical: 'top', wrapText: true };
    const st = getStatusStyle(String(s.status || ''));
    if (st) {
      added.getCell(5).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: st.fill } };
      added.getCell(5).font = { bold: true, color: { argb: st.font } };
    }
    if (s.error) {
      added.getCell(7).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF2F2' } };
      added.getCell(7).font = { color: { argb: 'FF991B1B' } };
    }
  }

  detailsSheet.addRow([]);
  styleHeaderRow(detailsSheet.addRow(['Captured Screenshots', 'File Name']));

  let shotFiles = Array.isArray(row.Screenshots) ? row.Screenshots : [];
  if (shotFiles.length === 0) {
    shotFiles = fs
      .readdirSync(targetDir)
      .filter((f) => f.toLowerCase().endsWith('.png'))
      .sort();
  }
  if (shotFiles.length === 0) {
    detailsSheet.addRow(['-', 'No screenshots captured']);
  } else {
    shotFiles.forEach((s, idx) => {
      detailsSheet.addRow([`Step ${idx + 1}`, path.basename(String(s))]);
    });
  }

  // Sheet 2: Network Log
  const netSheet = wb.addWorksheet('Network Log', {
    views: [{ state: 'frozen', ySplit: 1 }],
  });
  netSheet.columns = [
    { key: 'timestamp', header: 'Timestamp', width: 22 },
    { key: 'status', header: 'Status', width: 10 },
    { key: 'result', header: 'Result', width: 10 },
    { key: 'method', header: 'Method', width: 10 },
    { key: 'endpoint', header: 'Endpoint', width: 38 },
    { key: 'message', header: 'Message', width: 42 },
    { key: 'requestBody', header: 'Request Body', width: 44 },
    { key: 'responsePreview', header: 'Response Preview', width: 48 },
  ];
  styleHeaderRow(netSheet.getRow(1));

  for (const c of calls) {
    const added = netSheet.addRow({
      timestamp: c.timestamp || '',
      status: c.status ?? '',
      result: c.ok ? 'OK' : 'ERROR',
      method: c.method || '',
      endpoint: c.shortUrl || c.url || '',
      message: c.message || '',
      requestBody: String(c.requestBody || '').slice(0, 1000),
      responsePreview: String(c.responsePreview || '').slice(0, 1000),
    });
    added.alignment = { vertical: 'top', wrapText: true };
    const resultCell = added.getCell('result');
    const statusCell = added.getCell('status');
    if (c.ok) {
      resultCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEAF6EB' } };
      resultCell.font = { bold: true, color: { argb: 'FF166534' } };
    } else {
      resultCell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFEF2F2' } };
      resultCell.font = { bold: true, color: { argb: 'FF991B1B' } };
      statusCell.font = { bold: true, color: { argb: 'FF991B1B' } };
    }
  }

  const outPath = path.join(targetDir, buildFlightExcelFilename(row));
  return safeWriteWorkbook(wb, outPath);
}

module.exports = {
  MAIN_EXCEL_PATH,
  buildFlightExcelFilename,
  writeMainExcelReport,
  writeFlightExcelReport,
};
