const FIRST_NAMES = [
  { firstName: 'Aarav', title: 'Mr' },
  { firstName: 'Hamza', title: 'Mr' },
  { firstName: 'Zain', title: 'Mr' },
  { firstName: 'Bilal', title: 'Mr' },
  { firstName: 'Omar', title: 'Mr' },
  { firstName: 'Saad', title: 'Mr' },
  { firstName: 'Tariq', title: 'Mr' },
  { firstName: 'Faisal', title: 'Mr' },
  { firstName: 'Hassan', title: 'Mr' },
  { firstName: 'Imran', title: 'Mr' },
  { firstName: 'Kamran', title: 'Mr' },
  { firstName: 'Usman', title: 'Mr' },
  { firstName: 'Ayesha', title: 'Ms' },
  { firstName: 'Zara', title: 'Ms' },
  { firstName: 'Sana', title: 'Ms' },
  { firstName: 'Hira', title: 'Ms' },
  { firstName: 'Fatima', title: 'Ms' },
  { firstName: 'Nadia', title: 'Ms' },
  { firstName: 'Amna', title: 'Ms' },
  { firstName: 'Mariam', title: 'Ms' },
  { firstName: 'Sara', title: 'Ms' },
  { firstName: 'Laila', title: 'Ms' },
  { firstName: 'Noor', title: 'Ms' },
  { firstName: 'Yasmin', title: 'Ms' },
];

/**
 * Clean an airline name into English letters (A-Z) and spaces only,
 * capped at 25 characters on a word boundary for Travelport GDS compatibility.
 * @param {string} airlineName
 */
function sanitizeAirlineLastName(airlineName) {
  const primary = String(airlineName || '').split('/')[0];
  const cleaned = primary
    .replace(/[^A-Za-z\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (!cleaned) return 'Flight';
  if (cleaned.length <= 25) return cleaned;

  const words = cleaned.split(' ');
  let result = '';
  for (const w of words) {
    const candidate = result ? `${result} ${w}` : w;
    if (candidate.length > 25) break;
    result = candidate;
  }
  return result || cleaned.slice(0, 25).trim();
}

/**
 * Build a passenger object with a random first name (and matching title)
 * and the flight's airline name as the last name.
 * @param {object} basePassenger
 * @param {object} flight
 */
function buildFlightPassenger(basePassenger, flight) {
  const pick = FIRST_NAMES[Math.floor(Math.random() * FIRST_NAMES.length)];
  const lastName = sanitizeAirlineLastName(flight?.airlineName || basePassenger?.lastName);
  return {
    ...basePassenger,
    title: pick.title,
    firstName: pick.firstName,
    lastName,
    fullName: `${pick.title} ${pick.firstName} ${lastName}`,
  };
}

module.exports = {
  FIRST_NAMES,
  sanitizeAirlineLastName,
  buildFlightPassenger,
};
