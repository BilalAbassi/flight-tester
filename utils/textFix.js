/**
 * Repairs "mojibake": UTF-8 text that was wrongly decoded as Windows-1252 somewhere upstream,
 * e.g. "Agency Configuration â†’ Printer" -> "Agency Configuration → Printer".
 * The live TripPlanner API sometimes returns messages already garbled this way.
 * Only suspicious character runs are touched; anything that doesn't decode cleanly is left as-is.
 */

// Windows-1252 characters in the 0x80–0x9F byte range
const CP1252_TO_BYTE = new Map([
  [0x20ac, 0x80], [0x201a, 0x82], [0x0192, 0x83], [0x201e, 0x84], [0x2026, 0x85], [0x2020, 0x86],
  [0x2021, 0x87], [0x02c6, 0x88], [0x2030, 0x89], [0x0160, 0x8a], [0x2039, 0x8b], [0x0152, 0x8c],
  [0x017d, 0x8e], [0x2018, 0x91], [0x2019, 0x92], [0x201c, 0x93], [0x201d, 0x94], [0x2022, 0x95],
  [0x2013, 0x96], [0x2014, 0x97], [0x02dc, 0x98], [0x2122, 0x99], [0x0161, 0x9a], [0x203a, 0x9b],
  [0x0153, 0x9c], [0x017e, 0x9e], [0x0178, 0x9f],
]);

// A UTF-8 lead byte (Â..ô) followed by one or more continuation bytes, as they look in Windows-1252
const SUSPICIOUS_RUN = /[Â-ô][\u0080-¿ŒœŠšŸŽžƒˆ˜–—‘-„†-•…‰‹›€™]+/g;

const utf8Decoder = new TextDecoder('utf-8', { fatal: true });

function toCp1252Byte(ch) {
  const code = ch.charCodeAt(0);
  if (code <= 0xff) return code;
  return CP1252_TO_BYTE.has(code) ? CP1252_TO_BYTE.get(code) : -1;
}

function fixMojibake(text) {
  if (typeof text !== 'string' || !text) return text;
  return text.replace(SUSPICIOUS_RUN, (run) => {
    const bytes = [];
    for (const ch of run) {
      const b = toCp1252Byte(ch);
      if (b < 0) return run;
      bytes.push(b);
    }
    try {
      return utf8Decoder.decode(Uint8Array.from(bytes));
    } catch {
      return run;
    }
  });
}

module.exports = { fixMojibake };
