/**
 * PE 315 Combatives — 8-Lesson Attendance Engine
 * ==============================================
 * Modular, zero-dependency attendance tracking designed to sit directly on the
 * Instructor Roster (Tab 1) across 8 horizontal lesson columns (L1–L8).
 *
 * Touch / Click Cycle Order (exact):
 *   Blank ("") -> "Present" -> "Excused - Medical" -> "Excused - SCA" -> "Unexcused" -> Blank ("")
 *
 * Designed for future extensibility:
 *   - Change `ATTENDANCE_LESSON_COUNT` or pass a custom `lessonCount` to adapt to new syllabi.
 *   - Extend `ATTENDANCE_STATUSES` to introduce additional status codes without breaking legacy rows.
 */

const ATTENDANCE_LESSON_COUNT = 8;

const ATTENDANCE_CYCLE = [
  '',
  'Present',
  'Excused - Medical',
  'Bed Rest',
  'Excused - SCA',
  'Unexcused',
];

const ATTENDANCE_VALID_SET = new Set(ATTENDANCE_CYCLE);

const ATTENDANCE_STATUS_META = {
  '': {
    value: '',
    label: '',
    line1: '',
    line2: '',
    shortCode: '—',
    accessibleLabel: 'Blank',
    cssClass: 'att-cell-blank',
  },
  Present: {
    value: 'Present',
    label: 'Present',
    line1: 'Present',
    line2: '',
    shortCode: 'P',
    accessibleLabel: 'Present',
    cssClass: 'att-cell-present',
  },
  'Excused - Medical': {
    value: 'Excused - Medical',
    label: 'Excused - Medical',
    line1: 'Excused',
    line2: 'Medical',
    shortCode: 'Med',
    accessibleLabel: 'Excused - Medical',
    cssClass: 'att-cell-medical',
  },
  'Bed Rest': {
    value: 'Bed Rest',
    label: 'Bed Rest',
    line1: 'Bed Rest',
    line2: '',
    shortCode: 'BR',
    accessibleLabel: 'Bed Rest',
    cssClass: 'att-cell-bedrest',
  },
  'Excused - SCA': {
    value: 'Excused - SCA',
    label: 'Excused - SCA',
    line1: 'Excused',
    line2: 'SCA',
    shortCode: 'SCA',
    accessibleLabel: 'Excused - SCA',
    cssClass: 'att-cell-sca',
  },
  Unexcused: {
    value: 'Unexcused',
    label: 'Unexcused',
    line1: 'Unexcused',
    line2: '',
    shortCode: 'U',
    accessibleLabel: 'Unexcused',
    cssClass: 'att-cell-unexcused',
  },
};

/**
 * Returns the next attendance value in the cycle:
 * "" -> "Present" -> "Excused - Medical" -> "Excused - SCA" -> "Unexcused" -> ""
 * @param {string} currentStatus
 * @returns {string}
 */
function cycleAttendanceStatus(currentStatus) {
  const normalized = ATTENDANCE_VALID_SET.has(currentStatus) ? currentStatus : '';
  const idx = ATTENDANCE_CYCLE.indexOf(normalized);
  return ATTENDANCE_CYCLE[(idx + 1) % ATTENDANCE_CYCLE.length];
}

/**
 * Returns display metadata for a given attendance status.
 * @param {string} status
 */
function getAttendanceMeta(status) {
  return ATTENDANCE_STATUS_META[ATTENDANCE_VALID_SET.has(status) ? status : ''];
}

/**
 * Creates a blank attendance row for `lessonCount` lessons.
 * @param {number} [lessonCount=ATTENDANCE_LESSON_COUNT]
 * @returns {string[]}
 */
function createEmptyAttendanceRow(lessonCount = ATTENDANCE_LESSON_COUNT) {
  const n = Math.max(1, Math.min(32, Number(lessonCount) || ATTENDANCE_LESSON_COUNT));
  return Array.from({ length: n }, () => '');
}

/**
 * Normalizes a single student's attendance array to exact length `lessonCount` with valid values only.
 * @param {*} rawRow
 * @param {number} [lessonCount=ATTENDANCE_LESSON_COUNT]
 * @returns {string[]}
 */
function normalizeAttendanceRow(rawRow, lessonCount = ATTENDANCE_LESSON_COUNT) {
  const row = createEmptyAttendanceRow(lessonCount);
  if (!Array.isArray(rawRow)) return row;
  for (let i = 0; i < row.length; i += 1) {
    const val = typeof rawRow[i] === 'string' ? rawRow[i].trim() : '';
    row[i] = ATTENDANCE_VALID_SET.has(val) ? val : '';
  }
  return row;
}

/**
 * Normalizes a section-level `{ [studentId]: string[] }` attendance map.
 * @param {*} rawMap
 * @param {number} [lessonCount=ATTENDANCE_LESSON_COUNT]
 * @returns {Record<string, string[]>}
 */
function normalizeAttendanceMap(rawMap, lessonCount = ATTENDANCE_LESSON_COUNT) {
  const out = {};
  if (!rawMap || typeof rawMap !== 'object' || Array.isArray(rawMap)) return out;
  for (const [studentId, rawRow] of Object.entries(rawMap)) {
    if (!studentId || studentId === '__proto__' || studentId === 'constructor' || studentId === 'prototype') continue;
    out[studentId] = normalizeAttendanceRow(rawRow, lessonCount);
  }
  return out;
}

/**
 * Retrieves (without mutating) a normalized attendance row for a student.
 * @param {Record<string, string[]>} attendanceMap
 * @param {string} studentId
 * @param {number} [lessonCount=ATTENDANCE_LESSON_COUNT]
 * @returns {string[]}
 */
function getStudentAttendanceRow(attendanceMap, studentId, lessonCount = ATTENDANCE_LESSON_COUNT) {
  if (!attendanceMap || typeof attendanceMap !== 'object') return createEmptyAttendanceRow(lessonCount);
  return normalizeAttendanceRow(attendanceMap[studentId], lessonCount);
}

/**
 * Cycles a single student's lesson cell in-place and returns the new status string.
 * @param {Record<string, string[]>} attendanceMap
 * @param {string} studentId
 * @param {number} lessonIndex - 0-based index (0..7 for L1..L8)
 * @param {number} [lessonCount=ATTENDANCE_LESSON_COUNT]
 * @returns {string}
 */
function cycleStudentLessonAttendance(attendanceMap, studentId, lessonIndex, lessonCount = ATTENDANCE_LESSON_COUNT) {
  const idx = Number(lessonIndex);
  if (!studentId || !Number.isInteger(idx) || idx < 0 || idx >= lessonCount) return '';
  const row = getStudentAttendanceRow(attendanceMap, studentId, lessonCount);
  const next = cycleAttendanceStatus(row[idx]);
  row[idx] = next;
  attendanceMap[studentId] = row;
  return next;
}

/**
 * Marks all blank cells in a lesson column as "Present" for the given student IDs.
 * Existing Excused / Unexcused marks are preserved so instructors never lose exceptions.
 * @param {Record<string, string[]>} attendanceMap
 * @param {string[]} studentIds
 * @param {number} lessonIndex
 * @param {number} [lessonCount=ATTENDANCE_LESSON_COUNT]
 * @returns {number} count of cells updated from blank to "Present"
 */
function markLessonBlanksPresent(attendanceMap, studentIds, lessonIndex, lessonCount = ATTENDANCE_LESSON_COUNT) {
  const idx = Number(lessonIndex);
  if (!Array.isArray(studentIds) || !Number.isInteger(idx) || idx < 0 || idx >= lessonCount) return 0;
  let updated = 0;
  studentIds.forEach((id) => {
    if (!id) return;
    const row = getStudentAttendanceRow(attendanceMap, id, lessonCount);
    if (row[idx] === '') {
      row[idx] = 'Present';
      attendanceMap[id] = row;
      updated += 1;
    }
  });
  return updated;
}

/**
 * Computes per-student attendance counts across all lessons.
 * @param {string[]} row
 */
function computeStudentAttendanceSummary(row) {
  const norm = normalizeAttendanceRow(row, Array.isArray(row) && row.length ? row.length : ATTENDANCE_LESSON_COUNT);
  const summary = { present: 0, excusedMedical: 0, bedRest: 0, excusedSca: 0, unexcused: 0, blank: 0, marked: 0, totalLessons: norm.length };
  norm.forEach((v) => {
    if (v === 'Present') summary.present += 1;
    else if (v === 'Excused - Medical') summary.excusedMedical += 1;
    else if (v === 'Bed Rest') summary.bedRest += 1;
    else if (v === 'Excused - SCA') summary.excusedSca += 1;
    else if (v === 'Unexcused') summary.unexcused += 1;
    else summary.blank += 1;
  });
  summary.marked = summary.totalLessons - summary.blank;
  return summary;
}

/**
 * Computes attendance counts for one lesson column across the given student IDs.
 * @param {Record<string, string[]>} attendanceMap
 * @param {string[]} studentIds
 * @param {number} lessonIndex
 * @param {number} [lessonCount=ATTENDANCE_LESSON_COUNT]
 */
function computeLessonColumnSummary(attendanceMap, studentIds, lessonIndex, lessonCount = ATTENDANCE_LESSON_COUNT) {
  const ids = Array.isArray(studentIds) ? studentIds : [];
  const summary = { present: 0, excusedMedical: 0, bedRest: 0, excusedSca: 0, unexcused: 0, blank: 0, marked: 0, total: ids.length };
  ids.forEach((id) => {
    const row = getStudentAttendanceRow(attendanceMap, id, lessonCount);
    const v = row[lessonIndex] || '';
    if (v === 'Present') summary.present += 1;
    else if (v === 'Excused - Medical') summary.excusedMedical += 1;
    else if (v === 'Bed Rest') summary.bedRest += 1;
    else if (v === 'Excused - SCA') summary.excusedSca += 1;
    else if (v === 'Unexcused') summary.unexcused += 1;
    else summary.blank += 1;
  });
  summary.marked = summary.total - summary.blank;
  return summary;
}

/**
 * Computes aggregate attendance totals across all students and lessons in the current view.
 * @param {Record<string, string[]>} attendanceMap
 * @param {string[]} studentIds
 * @param {number} [lessonCount=ATTENDANCE_LESSON_COUNT]
 */
function computeSectionAttendanceSummary(attendanceMap, studentIds, lessonCount = ATTENDANCE_LESSON_COUNT) {
  const ids = Array.isArray(studentIds) ? studentIds : [];
  const totals = { present: 0, excusedMedical: 0, bedRest: 0, excusedSca: 0, unexcused: 0, blank: 0, marked: 0, totalCells: ids.length * lessonCount };
  ids.forEach((id) => {
    const s = computeStudentAttendanceSummary(getStudentAttendanceRow(attendanceMap, id, lessonCount));
    totals.present += s.present;
    totals.excusedMedical += s.excusedMedical;
    totals.bedRest += s.bedRest;
    totals.excusedSca += s.excusedSca;
    totals.unexcused += s.unexcused;
    totals.blank += s.blank;
    totals.marked += s.marked;
  });
  return totals;
}

/**
 * Builds an RFC-4180 formula-safe CSV export of the roster with all 8 lesson attendance columns.
 * @param {Array<object>} roster
 * @param {Record<string, string[]>} attendanceMap
 * @param {number} [lessonCount=ATTENDANCE_LESSON_COUNT]
 * @param {Function} [sanitizeCellFn]
 * @returns {string}
 */
function buildAttendanceCsv(roster, attendanceMap, lessonCount = ATTENDANCE_LESSON_COUNT, sanitizeCellFn = null) {
  const escCell = sanitizeCellFn || (typeof sanitizeCsvCell === 'function'
    ? sanitizeCsvCell
    : (v) => {
        const s = String(v ?? '');
        return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
      });
  const lessonHeaders = Array.from({ length: lessonCount }, (_, i) => `Lesson_${i + 1}`);
  const header = ['Name', 'Division', 'Weight_lbs', 'Ability', ...lessonHeaders, 'Present', 'Excused_Medical', 'Bed_Rest', 'Excused_SCA', 'Unexcused'];
  const lines = [header.map(escCell).join(',')];

  (Array.isArray(roster) ? roster : []).forEach((s) => {
    const row = getStudentAttendanceRow(attendanceMap, s.id, lessonCount);
    const sum = computeStudentAttendanceSummary(row);
    const cells = [
      s.name || '',
      s.sex || '',
      s.weight ?? '',
      Number.isFinite(Number(s.ability)) ? Number(s.ability).toFixed(1) : '',
      ...row,
      sum.present,
      sum.excusedMedical,
      sum.bedRest,
      sum.excusedSca,
      sum.unexcused,
    ];
    lines.push(cells.map(escCell).join(','));
  });
  return lines.join('\n');
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    ATTENDANCE_LESSON_COUNT,
    ATTENDANCE_CYCLE,
    ATTENDANCE_STATUS_META,
    cycleAttendanceStatus,
    getAttendanceMeta,
    createEmptyAttendanceRow,
    normalizeAttendanceRow,
    normalizeAttendanceMap,
    getStudentAttendanceRow,
    cycleStudentLessonAttendance,
    markLessonBlanksPresent,
    computeStudentAttendanceSummary,
    computeLessonColumnSummary,
    computeSectionAttendanceSummary,
    buildAttendanceCsv,
  };
}
