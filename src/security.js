/**
 * PE 315 Combatives — Security, Sanitization & Schema Migration Layer
 * ===================================================================
 * Single source of truth for:
 *   1. Output encoding (`escapeHtml`) to prevent XSS across all DOM renders.
 *   2. CSV Formula / DDE injection neutralization (`sanitizeCsvCell`, OWASP guidance).
 *   3. Prototype-pollution-safe JSON deserialization (`safeJsonParse`, `stripDangerousKeys`).
 *   4. Forward-compatible schema versioning & non-destructive migrations
 *      (`APP_SCHEMA_VERSION`, `migrateDatabaseSchema`, `migrateSectionRecord`)
 *      so future curriculum, rubric, or feature updates upgrade cleanly.
 *
 * Zero external dependencies. Compatible with browser globals and Node.js CommonJS tests.
 */

const APP_SCHEMA_VERSION = 12;
const APP_RELEASE_TAG = 'v12.0-subpool-flags-pdf';

const DANGEROUS_OBJECT_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const CSV_FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;

/**
 * Escapes HTML special characters for safe interpolation into HTML templates and attributes.
 * @param {*} str
 * @returns {string}
 */
function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/**
 * Neutralizes spreadsheet formula injection (CSV/DDE) and applies RFC-4180 quoting.
 * Prevents cells beginning with =, +, -, @, Tab, or CR from executing when opened in Excel.
 * Numeric values (e.g. -10 ROE adjustment) remain unprefixed numbers for spreadsheet formulas.
 * @param {*} value
 * @returns {string}
 */
function sanitizeCsvCell(value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') {
    return Number.isFinite(value) ? String(value) : '';
  }
  let text = String(value);
  if (CSV_FORMULA_PREFIX_RE.test(text)) {
    // Allow plain negative numbers like "-10" or "-5.5" to remain numeric
    if (!/^-\d+(\.\d+)?$/.test(text.trim())) {
      text = `'${text}`;
    }
  }
  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

/**
 * Builds an RFC-4180 CSV line with formula-injection protection on every cell.
 * @param {Array<*>} cells
 * @returns {string}
 */
function formatCsvRow(cells) {
  return (Array.isArray(cells) ? cells : []).map(sanitizeCsvCell).join(',');
}

/**
 * Recursively clones plain JSON data while stripping prototype-pollution keys
 * (`__proto__`, `constructor`, `prototype`).
 * @param {*} input
 * @param {number} [depth=0]
 * @returns {*}
 */
function stripDangerousKeys(input, depth = 0) {
  if (depth > 32 || input === null || typeof input !== 'object') return input;
  if (Array.isArray(input)) {
    return input.map((item) => stripDangerousKeys(item, depth + 1));
  }
  const clean = {};
  for (const key of Object.keys(input)) {
    if (DANGEROUS_OBJECT_KEYS.has(key)) continue;
    clean[key] = stripDangerousKeys(input[key], depth + 1);
  }
  return clean;
}

/**
 * Parses untrusted JSON safely, stripping dangerous prototype keys and returning `fallback` on error.
 * @param {string} raw
 * @param {*} [fallback=null]
 * @returns {*}
 */
function safeJsonParse(raw, fallback = null) {
  if (typeof raw !== 'string' || !raw.trim()) return fallback;
  try {
    return stripDangerousKeys(JSON.parse(raw));
  } catch (_) {
    return fallback;
  }
}

/**
 * Validates the top-level database envelope before accepting persisted or imported state.
 * @param {*} payload
 * @returns {{ valid: boolean, error?: string }}
 */
function validateDatabasePayload(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { valid: false, error: 'Database payload must be a JSON object.' };
  }
  if (!Array.isArray(payload.users)) {
    return { valid: false, error: 'Database payload is missing required users array.' };
  }
  if (!payload.sections || typeof payload.sections !== 'object' || Array.isArray(payload.sections)) {
    return { valid: false, error: 'Database payload is missing required sections map.' };
  }
  return { valid: true };
}

/**
 * Migrates a single section workspace record forward to the current schema non-destructively.
 * Future schema revisions can append step-by-step upgrades here without breaking legacy records.
 * @param {object} rawRec
 * @param {{ normalizeAttendanceMap?: Function }} [helpers]
 * @returns {object}
 */
function migrateSectionRecord(rawRec, helpers = {}) {
  const rec = rawRec && typeof rawRec === 'object' ? stripDangerousKeys(rawRec) : {};
  if (!Array.isArray(rec.roster)) rec.roster = [];
  rec.roster = rec.roster.map((stu) => {
    if (!stu || typeof stu !== 'object') return stu;
    const rawFlag = String(stu.flag ?? '').trim().toLowerCase();
    return { ...stu, flag: rawFlag === 'red' || rawFlag === 'yellow' ? rawFlag : '' };
  });
  if (!Array.isArray(rec.gr1Matchups)) rec.gr1Matchups = [];
  if (!Array.isArray(rec.gr1Byes)) rec.gr1Byes = [];
  if (!Array.isArray(rec.gr2Matchups)) rec.gr2Matchups = [];
  if (!Array.isArray(rec.gr2Byes)) rec.gr2Byes = [];
  if (!rec.gr1BoutScores || typeof rec.gr1BoutScores !== 'object') rec.gr1BoutScores = {};
  if (!rec.gr2BoutScores || typeof rec.gr2BoutScores !== 'object') rec.gr2BoutScores = {};
  if (!rec.finalGradeOverrides || typeof rec.finalGradeOverrides !== 'object') rec.finalGradeOverrides = {};

  // v11: Normalize per-student 8-lesson attendance map if attendance helper is loaded
  const normAtt = helpers.normalizeAttendanceMap || (typeof normalizeAttendanceMap === 'function' ? normalizeAttendanceMap : null);
  if (normAtt) {
    rec.attendance = normAtt(rec.attendance);
  } else if (!rec.attendance || typeof rec.attendance !== 'object' || Array.isArray(rec.attendance)) {
    rec.attendance = {};
  }

  rec.schemaVersion = APP_SCHEMA_VERSION;
  return rec;
}

/**
 * Migrates the top-level course database object forward to `APP_SCHEMA_VERSION`.
 * Preserves unknown future keys so rolling back or forward remains lossless.
 * @param {object} rawDb
 * @param {{ normalizeAttendanceMap?: Function }} [helpers]
 * @returns {object}
 */
function migrateDatabaseSchema(rawDb, helpers = {}) {
  const clean = stripDangerousKeys(rawDb);
  const check = validateDatabasePayload(clean);
  if (!check.valid) return clean;

  if (!clean.userPrefs || typeof clean.userPrefs !== 'object' || Array.isArray(clean.userPrefs)) {
    clean.userPrefs = {};
  }
  if (!Array.isArray(clean.auditLog)) {
    clean.auditLog = [];
  }

  const migratedSections = {};
  for (const [key, sec] of Object.entries(clean.sections)) {
    if (DANGEROUS_OBJECT_KEYS.has(key)) continue;
    migratedSections[key] = migrateSectionRecord(sec, helpers);
  }
  clean.sections = migratedSections;
  clean.schemaVersion = APP_SCHEMA_VERSION;
  return clean;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    APP_SCHEMA_VERSION,
    APP_RELEASE_TAG,
    escapeHtml,
    sanitizeCsvCell,
    formatCsvRow,
    stripDangerousKeys,
    safeJsonParse,
    validateDatabasePayload,
    migrateSectionRecord,
    migrateDatabaseSchema,
  };
}
