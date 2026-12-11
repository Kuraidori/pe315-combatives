/**
 * Combatives PE Matchmaker UI Controller v11
 * Multi-User Auth + Year (2026-2050) / Go / Section Persistence + 8-Lesson Attendance + 80/20 Rubric + Admin Analytics
 * Depends on security.js, attendance.js, matchmaker.js, xlsxExporter.js, pdfExporter.js, gradingRubric.js, and adminAnalytics.js.
 */

const SAMPLE_ROSTER = [
  { name: 'Marcus Reid', weight: 138, sex: 'M', ability: 2.5 },
  { name: 'Devon Brooks', weight: 141, sex: 'M', ability: 3.0 },
  { name: 'Lucas Morales', weight: 152, sex: 'M', ability: 1.5 },
  { name: 'Ethan Park', weight: 156, sex: 'M', ability: 2.0 },
  { name: 'Caleb Foster', weight: 158, sex: 'M', ability: 4.5 },
  { name: 'Noah Bennett', weight: 164, sex: 'M', ability: 4.0 },
  { name: 'Isaiah Grant', weight: 171, sex: 'M', ability: 3.0 },
  { name: 'Owen Walsh', weight: 176, sex: 'M', ability: 3.5 },
  { name: 'Mateo Cruz', weight: 185, sex: 'M', ability: 2.5 },
  { name: 'Darius Cole', weight: 192, sex: 'M', ability: 3.0 },
  { name: 'Gavin Price', weight: 210, sex: 'M', ability: 2.5 },
  { name: 'Trevor Hayes', weight: 245, sex: 'M', ability: 4.0 },
  { name: 'Maya Patel', weight: 112, sex: 'F', ability: 2.0 },
  { name: 'Chloe Kim', weight: 116, sex: 'F', ability: 2.5 },
  { name: 'Elena Diaz', weight: 125, sex: 'F', ability: 3.0 },
  { name: 'Hannah Okafor', weight: 128, sex: 'F', ability: 3.5 },
  { name: 'Sofia Alvarez', weight: 131, sex: 'F', ability: 3.0 },
  { name: 'Avery Simmons', weight: 138, sex: 'F', ability: 4.0 },
  { name: 'Zoe Mercer', weight: 144, sex: 'F', ability: 4.5 },
  { name: 'Brianna Novak', weight: 155, sex: 'F', ability: 2.5 },
  { name: 'Jordan Kelly', weight: 162, sex: 'F', ability: 3.0 },
];

const DB_STORAGE_KEY = 'pe315_combatives_db_v6';
const SESSION_STORAGE_KEY = 'pe315_combatives_session_v6';

const MATCHMAKER_FNS = {
  generateMatchups,
  buildGr1Context,
  buildGr2ScoreMap,
  computeFinalGradeRow,
};

function createRoundState(label) {
  return {
    label, matchups: [], byes: [],
    audit: { issues: [], highCount: 0, warningCount: 0, infoCount: 0, actionableCount: 0, needsFirstLastFix: false },
    preferredDoubleMenId: null, preferredDoubleWomenId: null, undoStack: [],
    sheetGr: label, sheetDate: new Date().toISOString().slice(0, 10), sheetGo: 'A', sheetFilter: 'ALL',
  };
}

let db = null;
let currentUser = null;
let lastAdminResult = null;

const state = {
  activeTab: 'roster',
  context: {
    ownerUserId: null,
    ownerDisplayName: '',
    year: 2026,
    goSelect: 'A',
    goCustom: '',
    sectionSelect: 'M1',
    sectionCustom: '',
    inspectingExternal: false,
  },
  roster: [],
  attendance: {},
  gr1: createRoundState('GR 1'),
  gr2: createRoundState('GR 2'),
  gr1BoutScores: {},
  gr2BoutScores: {},
  finalGradeOverrides: {},
  fgCourseTitle: 'AY 2026-2027 PE 315 Grade Calculations',
  fgGoSection: 'GO A / Sec M1',
  profile: 'balanced',
  oddMode: 'double',
  divFilter: 'ALL',
  learning: createLearningState(),
  learningDetailsOpen: false,
  swapSelection: null,
  dragSource: null,
  sheetCourse: 'PE 315',
  sheetInstructor: '',
  sheetSection: 'M1',
  sheetShowAbility: false,
  sheetIncludeAdHoc: true,
  sheetIncludeScores: false,
  sheetBlankPages: 2,
  guestImportOpen: false,
  searchQuery: '',
  rosterSexFilter: 'ALL',
  subPoolOpen: { gr1: true, gr2: true },
  subPoolSelected: { gr1: null, gr2: null },
  activeSubDrawer: null,
};

function currentRoundKey() { return state.activeTab.startsWith('gr2') ? 'gr2' : 'gr1'; }
function currentRound() { return state[currentRoundKey()]; }
function getGr1Context() { return buildGr1Context(state.gr1.matchups, state.gr1BoutScores); }
function getGr2ScoreMap() { return buildGr2ScoreMap(state.gr2.matchups, state.gr2BoutScores); }
function getFinalGradeRows() {
  const gr1Ctx = getGr1Context();
  const gr2Map = getGr2ScoreMap();
  return state.roster.filter((s) => !s.crossSectionGuest).map((student) =>
    computeFinalGradeRow(
      student,
      gr1Ctx.bestBreakdown[student.id] || null,
      gr2Map.bestBreakdown[student.id] || null,
      state.finalGradeOverrides[student.id] || {}
    )
  );
}

function activeGoValue() { return formatGoValue(state.context.goSelect, state.context.goCustom); }
function activeSectionValue() { return formatSectionValue(state.context.sectionSelect, state.context.sectionCustom); }
function currentSectionKey() {
  const ownerId = state.context.ownerUserId || currentUser?.id || 'anon';
  return buildSectionKey(ownerId, state.context.year, activeGoValue(), activeSectionValue());
}

const IS_OMARCHY_NATIVE = Boolean(typeof window !== 'undefined' && window.__OMARCHY_NATIVE__);
let _nativePersistTimer = null;

function persistDb() {
  try { localStorage.setItem(DB_STORAGE_KEY, JSON.stringify(db)); } catch (_) {}
  if (IS_OMARCHY_NATIVE && db) {
    clearTimeout(_nativePersistTimer);
    _nativePersistTimer = setTimeout(() => {
      fetch('/api/db', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(db),
      }).catch(() => {});
    }, 150);
  }
}

async function loadOrCreateDb() {
  if (IS_OMARCHY_NATIVE) {
    try {
      const resp = await fetch('/api/db', { cache: 'no-store' });
      if (resp.ok) {
        const parsed = stripDangerousKeys(await resp.json());
        if (validateDatabasePayload(parsed).valid) {
          db = migrateDatabaseSchema(parsed);
          try { localStorage.setItem(DB_STORAGE_KEY, JSON.stringify(db)); } catch (_) {}
          return;
        }
      }
    } catch (_) {}
  }
  try {
    const raw = localStorage.getItem(DB_STORAGE_KEY);
    if (raw) {
      const parsed = safeJsonParse(raw, null);
      if (validateDatabasePayload(parsed).valid) {
        db = migrateDatabaseSchema(parsed);
        if (IS_OMARCHY_NATIVE) persistDb();
        return;
      }
    }
  } catch (_) {}
  db = migrateDatabaseSchema(createSeededDatabase(MATCHMAKER_FNS, new Date()));
  persistDb();
}

function applyOmarchyThemePayload(payload) {
  if (!payload || !payload.cssVars) return;
  const root = document.documentElement;
  Object.entries(payload.cssVars).forEach(([k, v]) => {
    if (k.startsWith('--') && typeof v === 'string' && v) root.style.setProperty(k, v);
  });
  if (payload.mode === 'dark' || payload.mode === 'light') {
    root.style.colorScheme = payload.mode;
  }
  const badge = document.getElementById('omarchy-theme-badge');
  if (badge && payload.themeName) {
    badge.textContent = `Omarchy: ${payload.themeName}`;
    badge.classList.remove('hidden');
  }
}

function connectOmarchyThemeStream() {
  if (!IS_OMARCHY_NATIVE) return;
  fetch('/api/theme', { cache: 'no-store' })
    .then((r) => (r.ok ? r.json() : null))
    .then((data) => { if (data) applyOmarchyThemePayload(data); })
    .catch(() => {});
  if (typeof EventSource !== 'undefined') {
    try {
      const es = new EventSource('/api/theme/stream');
      es.onmessage = (ev) => {
        try { applyOmarchyThemePayload(safeJsonParse(ev.data, null)); } catch (_) {}
      };
    } catch (_) {}
  }
}

function saveState() {
  if (!db || !currentUser) return;
  const goVal = activeGoValue();
  const secVal = activeSectionValue();
  const ownerId = state.context.ownerUserId || currentUser.id;
  const ownerName = state.context.ownerDisplayName || currentUser.displayName;
  const key = buildSectionKey(ownerId, state.context.year, goVal, secVal);

  const shouldSaveSection = state.roster.length > 0 || Boolean(db.sections[key]);
  if (shouldSaveSection) {
    db.sections[key] = {
      schemaVersion: APP_SCHEMA_VERSION,
      key,
      ownerUserId: ownerId,
      ownerDisplayName: state.sheetInstructor || ownerName,
      year: Number(state.context.year) || 2026,
      go: goVal,
      goSelect: state.context.goSelect,
      goCustom: state.context.goCustom,
      section: secVal,
      sectionSelect: state.context.sectionSelect,
      sectionCustom: state.context.sectionCustom,
      roster: state.roster,
      attendance: normalizeAttendanceMap(state.attendance),
      gr1Matchups: state.gr1.matchups,
      gr1Byes: state.gr1.byes,
      gr1Date: state.gr1.sheetDate,
      gr1BoutScores: state.gr1BoutScores,
      gr2Matchups: state.gr2.matchups,
      gr2Byes: state.gr2.byes,
      gr2Date: state.gr2.sheetDate,
      gr2BoutScores: state.gr2BoutScores,
      finalGradeOverrides: state.finalGradeOverrides,
      fgCourseTitle: state.fgCourseTitle,
      fgGoSection: state.fgGoSection,
      profile: state.profile,
      oddMode: state.oddMode,
      sheetCourse: state.sheetCourse,
      sheetShowAbility: state.sheetShowAbility,
      sheetIncludeAdHoc: state.sheetIncludeAdHoc,
      sheetIncludeScores: state.sheetIncludeScores,
      sheetBlankPages: state.sheetBlankPages,
      updatedAt: new Date().toISOString(),
    };
  }

  if (!db.userPrefs[currentUser.id]) db.userPrefs[currentUser.id] = {};
  db.userPrefs[currentUser.id].learning = state.learning;
  if (!state.context.inspectingExternal) {
    db.userPrefs[currentUser.id].lastContext = {
      year: state.context.year,
      goSelect: state.context.goSelect,
      goCustom: state.context.goCustom,
      sectionSelect: state.context.sectionSelect,
      sectionCustom: state.context.sectionCustom,
    };
  }
  persistDb();
  const statusEl = document.getElementById('ctx-save-status');
  if (statusEl) statusEl.textContent = `Saved · ${state.context.year} · Go ${goVal} · ${secVal}`;
  renderSavedSectionsDropdown();
}

function loadContextSection(sectionRecord = null) {
  const goVal = activeGoValue();
  const secVal = activeSectionValue();
  const yr = Number(state.context.year) || 2026;
  const ownerName = state.context.ownerDisplayName || currentUser?.displayName || '';
  const rec = sectionRecord || db.sections[currentSectionKey()] || null;

  state.gr1 = createRoundState('GR 1');
  state.gr2 = createRoundState('GR 2');
  state.gr1.sheetGo = goVal;
  state.gr2.sheetGo = goVal;
  state.swapSelection = null;
  state.dragSource = null;

  if (rec) {
    const cleanRec = migrateSectionRecord(rec);
    state.roster = Array.isArray(cleanRec.roster) ? JSON.parse(JSON.stringify(cleanRec.roster)) : [];
    state.attendance = normalizeAttendanceMap(cleanRec.attendance);
    state.gr1.matchups = Array.isArray(cleanRec.gr1Matchups) ? JSON.parse(JSON.stringify(cleanRec.gr1Matchups)) : [];
    state.gr1.byes = Array.isArray(cleanRec.gr1Byes) ? JSON.parse(JSON.stringify(cleanRec.gr1Byes)) : [];
    state.gr1.sheetDate = cleanRec.gr1Date || state.gr1.sheetDate;
    state.gr1BoutScores = cleanRec.gr1BoutScores ? JSON.parse(JSON.stringify(cleanRec.gr1BoutScores)) : {};
    state.gr2.matchups = Array.isArray(cleanRec.gr2Matchups) ? JSON.parse(JSON.stringify(cleanRec.gr2Matchups)) : [];
    state.gr2.byes = Array.isArray(cleanRec.gr2Byes) ? JSON.parse(JSON.stringify(cleanRec.gr2Byes)) : [];
    state.gr2.sheetDate = cleanRec.gr2Date || state.gr2.sheetDate;
    state.gr2BoutScores = cleanRec.gr2BoutScores ? JSON.parse(JSON.stringify(cleanRec.gr2BoutScores)) : {};
    state.finalGradeOverrides = cleanRec.finalGradeOverrides ? JSON.parse(JSON.stringify(cleanRec.finalGradeOverrides)) : {};
    state.fgCourseTitle = cleanRec.fgCourseTitle || `AY ${yr}-${yr + 1} PE 315 Grade Calculations`;
    state.fgGoSection = cleanRec.fgGoSection || `GO ${goVal} / Sec ${secVal}`;
    state.profile = cleanRec.profile && NORM_PROFILES[cleanRec.profile] ? cleanRec.profile : 'balanced';
    state.oddMode = cleanRec.oddMode === 'bye' ? 'bye' : 'double';
    state.sheetCourse = cleanRec.sheetCourse || 'PE 315';
    state.sheetInstructor = cleanRec.ownerDisplayName || ownerName;
    state.sheetSection = secVal;
    state.sheetShowAbility = Boolean(cleanRec.sheetShowAbility);
    state.sheetIncludeAdHoc = cleanRec.sheetIncludeAdHoc !== false;
    state.sheetIncludeScores = Boolean(cleanRec.sheetIncludeScores);
    state.sheetBlankPages = cleanRec.sheetBlankPages !== undefined ? Number(cleanRec.sheetBlankPages) : 2;
    if (state.gr1.matchups.length > 0) refreshRoundAudit('gr1');
    if (state.gr2.matchups.length > 0) refreshRoundAudit('gr2');
  } else {
    state.roster = [];
    state.attendance = {};
    state.gr1BoutScores = {};
    state.gr2BoutScores = {};
    state.finalGradeOverrides = {};
    state.fgCourseTitle = `AY ${yr}-${yr + 1} PE 315 Grade Calculations`;
    state.fgGoSection = `GO ${goVal} / Sec ${secVal}`;
    state.sheetCourse = 'PE 315';
    state.sheetInstructor = ownerName;
    state.sheetSection = secVal;
    state.sheetIncludeAdHoc = true;
    state.sheetIncludeScores = false;
    state.sheetBlankPages = 2;
  }

  syncContextBarUI();
  updateHeaderCounts();
}

function escHtml(str) { return escapeHtml(str); }
function formatSexLabel(sex) { return sex === 'M' ? 'Male' : 'Female'; }
function formatDivisionLabel(sex) { return sex === 'M' ? "Men's Division" : "Women's Division"; }
function formatWeight(wt) { const n = Number(wt); return Number.isInteger(n) ? `${n} lbs` : `${n.toFixed(1)} lbs`; }
function formatWeightShort(wt) { const n = Number(wt); return Number.isInteger(n) ? `${n}` : `${n.toFixed(1)}`; }

function getStudentFlag(studentId) {
  const stu = state.roster.find((s) => s.id === studentId);
  return normalizeStudentFlag(stu ? stu.flag : '');
}

function getFlagMeta(flag) {
  const norm = normalizeStudentFlag(flag);
  if (norm === 'red') return { value: 'red', label: 'Red Flag', cssClass: 'stu-flag-red', filled: true };
  if (norm === 'yellow') return { value: 'yellow', label: 'Yellow Flag', cssClass: 'stu-flag-yellow', filled: true };
  return { value: '', label: 'No Flag', cssClass: 'stu-flag-none', filled: false };
}

function renderStudentFlagSvg(filled) {
  return filled
    ? '<svg width="13" height="13" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="M3 1.5a.75.75 0 0 1 .75.75v.5h8.6a.65.65 0 0 1 .55 1l-1.55 2.45 1.55 2.45a.65.65 0 0 1-.55 1H3.75v4.6a.75.75 0 0 1-1.5 0v-12A.75.75 0 0 1 3 1.5Z"/></svg>'
    : '<svg width="13" height="13" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 14.25V2.25m0 .75h9.2l-1.6 2.8 1.6 2.8H3"/></svg>';
}

function renderStudentFlagButton(student, extraClass = '') {
  if (!student || !student.id) return '';
  const meta = getFlagMeta(getStudentFlag(student.id) || student.flag);
  const title = `${student.name || 'Student'} — ${meta.label} (click to cycle: Red → Yellow → No Flag)`;
  return `<button type="button" data-flag-student="${escHtml(student.id)}" data-flag-value="${escHtml(meta.value)}" class="stu-flag-btn ${meta.cssClass} ${extraClass}" title="${escHtml(title)}" aria-label="${escHtml(title)}">${renderStudentFlagSvg(meta.filled)}</button>`;
}

function cycleAndSyncStudentFlag(studentId) {
  const stu = state.roster.find((s) => s.id === studentId);
  if (!stu) return '';
  const next = cycleStudentFlag(stu.flag);
  stu.flag = next;
  // Also keep flag synced inside matchup fighter snapshots
  ['gr1', 'gr2'].forEach((rKey) => {
    (state[rKey]?.matchups || []).forEach((m) => {
      if (m.fighterA && m.fighterA.id === studentId) m.fighterA.flag = next;
      if (m.fighterB && m.fighterB.id === studentId) m.fighterB.flag = next;
    });
  });
  const meta = getFlagMeta(next);
  const title = `${stu.name} — ${meta.label} (click to cycle: Red → Yellow → No Flag)`;
  document.querySelectorAll(`[data-flag-student="${CSS.escape(studentId)}"]`).forEach((btn) => {
    btn.classList.remove('stu-flag-none', 'stu-flag-red', 'stu-flag-yellow');
    btn.classList.add(meta.cssClass);
    btn.dataset.flagValue = meta.value;
    btn.title = title;
    btn.setAttribute('aria-label', title);
    btn.innerHTML = renderStudentFlagSvg(meta.filled);
  });
  saveState();
  return next;
}

function showToast(message) {
  const banner = document.getElementById('toast-banner');
  document.getElementById('toast-text').textContent = message;
  banner.classList.remove('hidden');
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => banner.classList.add('hidden'), 6000);
}

function setMobileNavOpen(open) {
  const rail = document.getElementById('sidebar-rail');
  const backdrop = document.getElementById('mobile-nav-backdrop');
  if (!rail || !backdrop) return;
  rail.classList.toggle('-translate-x-full', !open);
  backdrop.classList.toggle('hidden', !open);
}

function setRosterIntakeMode(mode) {
  const wrap = document.getElementById('roster-intake-wrap');
  const addEl = document.getElementById('roster-intake-add');
  const csvEl = document.getElementById('roster-intake-csv');
  const btnAdd = document.getElementById('btn-intake-mode-add');
  const btnCsv = document.getElementById('btn-intake-mode-csv');
  const btnHide = document.getElementById('btn-intake-mode-hide');
  if (!wrap || !addEl || !csvEl) return;
  wrap.classList.toggle('hidden', mode === 'hide');
  addEl.classList.toggle('hidden', mode !== 'add');
  csvEl.classList.toggle('hidden', mode !== 'csv');
  [
    { el: btnAdd, on: mode === 'add' },
    { el: btnCsv, on: mode === 'csv' },
    { el: btnHide, on: mode === 'hide' },
  ].forEach(({ el, on }) => {
    if (!el) return;
    el.classList.toggle('bg-[var(--primary)]', on);
    el.classList.toggle('text-[var(--primary-foreground)]', on);
    el.classList.toggle('font-semibold', on);
    el.classList.toggle('text-[var(--muted-foreground)]', !on);
  });
}

function updateFlowNextButton() {
  const btn = document.getElementById('btn-flow-next');
  if (!btn) return;
  const tab = state.activeTab;
  const map = {
    roster: { label: 'Build GR 1 Matchups →', show: true },
    'gr1-review': { label: 'Approve & Open GR 1 Sheets →', show: state.gr1.matchups.length > 0 },
    'gr1-sheets': { label: 'Enter GR 1 Scores →', show: true },
    'gr1-scores': { label: 'Build GR 2 Matchups →', show: true },
    'gr2-review': { label: 'Approve & Open GR 2 Sheets →', show: state.gr2.matchups.length > 0 },
    'gr2-sheets': { label: 'Enter GR 2 Scores →', show: true },
    'gr2-scores': { label: 'Final Grades (.xlsx) →', show: true },
    'final-grades': { label: 'Download Excel (.xlsx)', show: true },
    admin: { label: 'Back to My Roster →', show: true },
  };
  const cfg = map[tab] || { label: 'Next Step →', show: false };
  btn.textContent = cfg.label;
  btn.classList.toggle('hidden', !cfg.show);
}

function handleFlowNextClick() {
  const tab = state.activeTab;
  if (tab === 'roster') rebuildRound('gr1', true);
  else if (tab === 'gr1-review') document.getElementById('btn-approve-all').click();
  else if (tab === 'gr1-sheets') switchTab('gr1-scores');
  else if (tab === 'gr1-scores') { rebuildRound('gr2', true); showToast(`Built ${state.gr2.matchups.length} GR 2 matchups.`); }
  else if (tab === 'gr2-review') document.getElementById('btn-approve-all').click();
  else if (tab === 'gr2-sheets') switchTab('gr2-scores');
  else if (tab === 'gr2-scores') switchTab('final-grades');
  else if (tab === 'final-grades') downloadFinalGradesXlsx();
  else switchTab('roster');
}

function switchTab(tabName) {
  if (tabName === 'admin' && (!currentUser || !isAdminRole(currentUser.role))) {
    showToast('Admin Analytics is restricted to Course Directors and Area Coordinators.');
    tabName = 'roster';
  }
  state.activeTab = tabName;
  state.swapSelection = null;
  setMobileNavOpen(false);
  document.getElementById('panel-roster').classList.toggle('hidden', tabName !== 'roster');
  document.getElementById('panel-review').classList.toggle('hidden', tabName !== 'gr1-review' && tabName !== 'gr2-review');
  document.getElementById('panel-gr1-scores').classList.toggle('hidden', tabName !== 'gr1-scores');
  document.getElementById('panel-sheets').classList.toggle('hidden', tabName !== 'gr1-sheets' && tabName !== 'gr2-sheets');
  document.getElementById('panel-gr2-scores').classList.toggle('hidden', tabName !== 'gr2-scores');
  document.getElementById('panel-final-grades').classList.toggle('hidden', tabName !== 'final-grades');
  document.getElementById('panel-admin').classList.toggle('hidden', tabName !== 'admin');

  document.querySelectorAll('.tab-btn').forEach((btn) => {
    const active = btn.dataset.tab === tabName;
    btn.classList.toggle('is-active', active);
    btn.classList.toggle('bg-[var(--primary)]', active);
    btn.classList.toggle('text-[var(--primary-foreground)]', active);
    btn.classList.toggle('text-[var(--muted-foreground)]', !active);
    btn.classList.toggle('hover:bg-[var(--secondary)]', !active);
    const badge = btn.querySelector('[id^="tab-count-"]');
    if (badge) {
      badge.classList.toggle('bg-[var(--secondary)]', !active);
      badge.classList.toggle('text-[var(--foreground)]', !active);
      badge.classList.toggle('bg-white/15', active);
      badge.classList.toggle('text-[var(--primary-foreground)]', active);
    }
  });

  if (tabName === 'roster') renderRoster();
  else if (tabName === 'gr1-review' || tabName === 'gr2-review') renderReviewPanel();
  else if (tabName === 'gr1-scores') renderScoresPanel();
  else if (tabName === 'gr1-sheets' || tabName === 'gr2-sheets') renderSheetsPanel();
  else if (tabName === 'gr2-scores') renderGr2ScoresPanel();
  else if (tabName === 'final-grades') renderFinalGradesPanel();
  else if (tabName === 'admin') renderAdminPanel();
  updateFlowNextButton();
}

function updateHeaderCounts() {
  const active = state.roster.filter((s) => s.active !== false);
  const ctx = getGr1Context();
  const map2 = getGr2ScoreMap();
  const fgRows = getFinalGradeRows();
  const scoredActive = active.filter((s) => ctx.officialScores[s.id] !== undefined).length;
  const scored2 = active.filter((s) => map2.officialScores[s.id] !== undefined).length;
  const gradedFinal = fgRows.filter((r) => r.finalRounded !== null).length;

  document.getElementById('stat-active').textContent = active.length;
  document.getElementById('stat-men').textContent = active.filter((s) => s.sex === 'M').length;
  document.getElementById('stat-women').textContent = active.filter((s) => s.sex === 'F').length;
  document.getElementById('tab-count-roster').textContent = state.roster.length;
  document.getElementById('tab-count-gr1-review').textContent = state.gr1.matchups.length;
  document.getElementById('tab-count-gr1-sheets').textContent = state.gr1.matchups.filter((m) => m.approved).length;
  document.getElementById('tab-count-gr1-scores').textContent = `${scoredActive}/${active.length}`;
  document.getElementById('tab-count-gr2-review').textContent = state.gr2.matchups.length;
  document.getElementById('tab-count-gr2-sheets').textContent = state.gr2.matchups.filter((m) => m.approved).length;
  document.getElementById('tab-count-gr2-scores').textContent = `${scored2}/${active.length}`;
  document.getElementById('tab-count-final-grades').textContent = `${gradedFinal}/${fgRows.length}`;
  const bar1 = document.getElementById('gr1-progress-bar');
  if (bar1) bar1.style.width = `${active.length ? Math.round((scoredActive / active.length) * 100) : 0}%`;
  const bar2 = document.getElementById('gr2-progress-bar');
  if (bar2) bar2.style.width = `${active.length ? Math.round((scored2 / active.length) * 100) : 0}%`;
  const adminCountEl = document.getElementById('tab-count-admin');
  if (adminCountEl && db) {
    const pendingUsers = (db.users || []).filter((u) => getUserStatus(u) === 'pending').length;
    adminCountEl.textContent = pendingUsers > 0 ? `${pendingUsers} pending` : String(Object.keys(db.sections || {}).length);
  }
  const learnPill = document.getElementById('header-learning-pill');
  if (state.learning.editCount > 0) { learnPill.classList.remove('hidden'); document.getElementById('header-learning-text').textContent = `Learned: ${state.learning.editCount} edit${state.learning.editCount === 1 ? '' : 's'}`; }
  else learnPill.classList.add('hidden');
  updateFlowNextButton();
}

function getActiveRosterForRound(roundKey) {
  return state.roster.filter((s) => {
    if (!s || s.active === false) return false;
    if (s.crossSectionGuest && s.guestRound && s.guestRound !== 'both' && s.guestRound !== roundKey) return false;
    return true;
  });
}

function updateAthleteAbility(studentId, newAbilityVal, isPostGr1 = false) {
  const s = state.roster.find((x) => x.id === studentId);
  if (!s) return false;
  const nextAb = normalizeAbility(newAbilityVal);
  if (isPostGr1 && s.preGr1Ability === undefined && Number(s.ability) !== nextAb) {
    s.preGr1Ability = normalizeAbility(s.ability);
  }
  s.ability = nextAb;
  // Sync updated ability into active matchup fighter snapshots
  ['gr1', 'gr2'].forEach((rk) => {
    state[rk].matchups.forEach((m) => {
      if (m.fighterA && m.fighterA.id === studentId) m.fighterA = { ...m.fighterA, ability: nextAb, preGr1Ability: s.preGr1Ability };
      if (m.fighterB && m.fighterB.id === studentId) m.fighterB = { ...m.fighterB, ability: nextAb, preGr1Ability: s.preGr1Ability };
    });
    if (state[rk].matchups.length > 0) refreshRoundAudit(rk);
  });
  saveState();
  return true;
}

function getFilteredRosterStudents() {
  const q = state.searchQuery.trim().toLowerCase();
  const filtered = state.roster.filter(
    (s) => (state.rosterSexFilter === 'ALL' || s.sex === state.rosterSexFilter) && (!q || s.name.toLowerCase().includes(q))
  );
  filtered.sort((a, b) => (a.sex === b.sex ? a.weight - b.weight : a.sex === 'M' ? -1 : 1));
  return filtered;
}

function formatAttendanceBtnInner(status) {
  const meta = getAttendanceMeta(status);
  if (!meta.value) return '<span class="opacity-35 text-[11px] font-normal">—</span>';
  if (meta.line2) {
    return `<span>${escHtml(meta.line1)}</span><span class="text-[9.5px] opacity-90">${escHtml(meta.line2)}</span>`;
  }
  return `<span>${escHtml(meta.line1)}</span>`;
}

function updateAttendanceSummaryUI(filteredStudents = null) {
  const list = filteredStudents || getFilteredRosterStudents();
  const ids = list.map((s) => s.id);
  for (let i = 0; i < ATTENDANCE_LESSON_COUNT; i += 1) {
    const colBtn = document.querySelector(`[data-att-fill-lesson="${i}"]`);
    if (colBtn) {
      const colSum = computeLessonColumnSummary(state.attendance, ids, i);
      colBtn.textContent = `${colSum.present}/${colSum.total}`;
      colBtn.title = `Lesson ${i + 1}: ${colSum.present} Present, ${colSum.excusedMedical} Medical, ${colSum.bedRest} Bed Rest, ${colSum.excusedSca} SCA, ${colSum.unexcused} Unexcused (${colSum.blank} blank). Click to mark blank cells Present.`;
    }
  }
  const pillsEl = document.getElementById('attendance-summary-pills');
  if (!pillsEl) return;
  const secSum = computeSectionAttendanceSummary(state.attendance, ids);
  if (secSum.marked === 0) {
    pillsEl.innerHTML = `<span class="text-[var(--muted-foreground)]">No attendance marked yet</span>`;
    return;
  }
  pillsEl.innerHTML = [
    `<span class="px-1.5 py-0.5 rounded att-cell-present font-semibold">P: ${secSum.present}</span>`,
    `<span class="px-1.5 py-0.5 rounded att-cell-medical font-semibold">Med: ${secSum.excusedMedical}</span>`,
    `<span class="px-1.5 py-0.5 rounded att-cell-bedrest font-semibold">BR: ${secSum.bedRest}</span>`,
    `<span class="px-1.5 py-0.5 rounded att-cell-sca font-semibold">SCA: ${secSum.excusedSca}</span>`,
    `<span class="px-1.5 py-0.5 rounded att-cell-unexcused font-semibold">Unexc: ${secSum.unexcused}</span>`,
  ].join('');
}

function renderRoster() {
  updateHeaderCounts();
  const ctx = getGr1Context(), tbody = document.getElementById('roster-tbody'), empty = document.getElementById('roster-empty');
  const { flaggedById } = findCrossSectionCandidates(state.roster, state.gr1.matchups, state.profile);
  const filtered = getFilteredRosterStudents();
  updateAttendanceSummaryUI(filtered);
  if (state.roster.length === 0) { tbody.innerHTML = ''; empty.classList.remove('hidden'); return; }
  empty.classList.add('hidden');
  if (filtered.length === 0) { tbody.innerHTML = `<tr><td colspan="15" class="py-6 text-center text-xs text-[var(--muted-foreground)]">No students match the current filter.</td></tr>`; return; }

  tbody.innerHTML = filtered.map((s) => {
    const isActive = s.active !== false, gr1Score = ctx.officialScores[s.id];
    const abilityOptions = [1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5].map((v) => `<option value="${v}" ${Number(s.ability) === v ? 'selected' : ''}>${v.toFixed(1)}</option>`).join('');
    const guestBadge = s.crossSectionGuest
      ? `<span class="ml-1.5 inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[var(--secondary)] text-[var(--foreground)] border border-[var(--border)]">Guest${s.guestSection ? ` · ${escHtml(s.guestSection)}` : ''}${s.guestRound && s.guestRound !== 'both' ? ` (${s.guestRound.toUpperCase()})` : ''}</span>`
      : '';
    const csFlag = flaggedById[s.id];
    const csBadge = csFlag
      ? `<div class="mt-0.5"><span class="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold border border-[var(--error)] text-[var(--error)] bg-[var(--background)]" title="${escHtml(csFlag.detail)}">Find another bout in another section</span></div>`
      : '';
    const preAbNote = s.preGr1Ability !== undefined && Number(s.preGr1Ability) !== Number(s.ability)
      ? `<span class="ml-1 text-[10px] font-mono text-[var(--muted-foreground)]" title="Adjusted after GR 1">(was ${Number(s.preGr1Ability).toFixed(1)})</span>`
      : '';
    const attRow = getStudentAttendanceRow(state.attendance, s.id, ATTENDANCE_LESSON_COUNT);
    const attCellsHtml = attRow.map((val, lessonIdx) => {
      const meta = getAttendanceMeta(val);
      const labelTitle = `${s.name} — Lesson ${lessonIdx + 1}: ${meta.accessibleLabel} (tap to cycle)`;
      return `<td class="py-1.5 px-1 text-center"><button type="button" data-att-student="${escHtml(s.id)}" data-att-lesson="${lessonIdx}" data-att-value="${escHtml(meta.value)}" class="att-cell-btn ${meta.cssClass}" title="${escHtml(labelTitle)}" aria-label="${escHtml(labelTitle)}">${formatAttendanceBtnInner(meta.value)}</button></td>`;
    }).join('');
    return `
      <tr class="${isActive ? '' : 'opacity-50'} hover:bg-[var(--background)]/60 transition">
        <td class="py-2 px-2.5 text-center"><input type="checkbox" data-toggle-id="${escHtml(s.id)}" ${isActive ? 'checked' : ''} class="accent-[var(--primary)] w-4 h-4 cursor-pointer" /></td>
        <td class="py-2 px-3 font-medium text-[var(--foreground)] att-sticky-col"><div class="flex items-center gap-1.5">${renderStudentFlagButton(s)}<span class="truncate">${escHtml(s.name)}</span>${guestBadge}</div>${csBadge}</td>
        <td class="py-2 px-2 whitespace-nowrap"><span class="inline-flex items-center px-1.5 py-0.5 rounded text-[11px] font-semibold bg-[var(--secondary)] text-[var(--secondary-foreground)] border border-[var(--border)]">${s.sex === 'M' ? 'M' : 'F'}</span></td>
        <td class="py-2 px-2 font-mono tabular-nums text-xs text-[var(--foreground)] whitespace-nowrap">${formatWeightShort(s.weight)}</td>
        <td class="py-2 px-2 whitespace-nowrap"><select data-ability-id="${escHtml(s.id)}" class="px-1.5 py-1 rounded text-xs font-mono tabular-nums bg-[var(--background)] text-[var(--foreground)] border border-[var(--border)] cursor-pointer">${abilityOptions}</select>${preAbNote}</td>
        ${attCellsHtml}
        <td class="py-2 px-2 font-mono tabular-nums text-xs whitespace-nowrap">${gr1Score !== undefined ? `<strong>${gr1Score}</strong> (${getLetterGrade(gr1Score)})` : '<span class="text-[var(--muted-foreground)]">—</span>'}</td>
        <td class="py-2 px-2.5 text-right whitespace-nowrap space-x-2"><button type="button" data-edit-id="${escHtml(s.id)}" class="text-xs text-[var(--link)] hover:underline cursor-pointer">Edit</button><button type="button" data-delete-id="${escHtml(s.id)}" class="text-xs text-[var(--error)] hover:underline cursor-pointer">Remove</button></td>
      </tr>`;
  }).join('');
}

function resetStudentForm() {
  document.getElementById('edit-student-id').value = ''; document.getElementById('input-name').value = '';
  document.getElementById('input-weight').value = ''; document.getElementById('input-sex').value = 'M'; document.getElementById('input-ability').value = '3';
  document.getElementById('input-cross-section-guest').checked = false;
  document.getElementById('input-guest-section').value = '';
  document.getElementById('input-guest-round').value = 'both';
  document.getElementById('guest-fields-wrap').classList.add('hidden');
  document.getElementById('form-title').textContent = 'Add Student'; document.getElementById('btn-submit-student').textContent = 'Add to Roster'; document.getElementById('btn-cancel-edit').classList.add('hidden');
}

function startEditStudent(id) {
  const s = state.roster.find((x) => x.id === id); if (!s) return;
  setRosterIntakeMode('add');
  document.getElementById('edit-student-id').value = s.id; document.getElementById('input-name').value = s.name;
  document.getElementById('input-weight').value = s.weight; document.getElementById('input-sex').value = s.sex; document.getElementById('input-ability').value = String(normalizeAbility(s.ability));
  const isGuest = Boolean(s.crossSectionGuest);
  document.getElementById('input-cross-section-guest').checked = isGuest;
  document.getElementById('input-guest-section').value = s.guestSection || '';
  document.getElementById('input-guest-round').value = s.guestRound || 'both';
  document.getElementById('guest-fields-wrap').classList.toggle('hidden', !isGuest);
  document.getElementById('form-title').textContent = 'Edit Student'; document.getElementById('btn-submit-student').textContent = 'Save Changes'; document.getElementById('btn-cancel-edit').classList.remove('hidden'); document.getElementById('input-name').focus();
}

function refreshRoundAudit(roundKey) {
  const rnd = state[roundKey], gr2Ctx = roundKey === 'gr2' ? getGr1Context() : null;
  rnd.matchups.forEach((m, idx) => { m.matchNumber = idx + 1; m.evaluation = evaluateMatchup(m.fighterA, m.fighterB, state.profile, state.learning, gr2Ctx); });
  const counts = new Map();
  rnd.matchups.forEach((m) => { counts.set(m.fighterA.id, (counts.get(m.fighterA.id) || 0) + 1); counts.set(m.fighterB.id, (counts.get(m.fighterB.id) || 0) + 1); });
  const seen = new Set();
  rnd.matchups.forEach((m) => {
    const dfId = counts.get(m.fighterA.id) === 2 ? m.fighterA.id : counts.get(m.fighterB.id) === 2 ? m.fighterB.id : null;
    m.doubleFighterId = dfId;
    if (dfId) { if (!seen.has(dfId)) { seen.add(dfId); m.doubleSlot = 'first'; } else m.doubleSlot = 'last'; } else m.doubleSlot = null;
  });
  rnd.audit = auditMatchups(rnd.matchups, rnd.byes, state.profile, gr2Ctx, getActiveRosterForRound(roundKey));
  updateHeaderCounts();
}

function rebuildRound(roundKey, switchAfter = false) {
  const rnd = state[roundKey], gr2Ctx = roundKey === 'gr2' ? getGr1Context() : null;
  state.swapSelection = null; state.dragSource = null; rnd.undoStack = [];
  const result = generateMatchups(state.roster, {
    profile: state.profile, oddMode: state.oddMode, learningState: state.learning, gr2Context: gr2Ctx,
    preferredDoubleMenId: rnd.preferredDoubleMenId, preferredDoubleWomenId: rnd.preferredDoubleWomenId,
  });
  rnd.matchups = result.matchups; rnd.byes = result.byes; rnd.audit = result.audit;
  saveState(); updateHeaderCounts();
  if (switchAfter) switchTab(roundKey === 'gr2' ? 'gr2-review' : 'gr1-review');
  else {
    if (state.activeTab === 'gr1-review' || state.activeTab === 'gr2-review') renderReviewPanel();
    if (state.activeTab === 'gr1-sheets' || state.activeTab === 'gr2-sheets') renderSheetsPanel();
  }
}

function executeSwap(srcIdx, srcSide, dstIdx, dstSide) {
  if (srcIdx === dstIdx && srcSide === dstSide) return;
  const rKey = currentRoundKey(), rnd = state[rKey];
  const srcMatch = rnd.matchups[srcIdx], dstMatch = rnd.matchups[dstIdx];
  if (!srcMatch || !dstMatch) return;
  const srcAthlete = srcMatch[srcSide], dstAthlete = dstMatch[dstSide];
  if (srcAthlete.sex !== dstAthlete.sex) return showToast('Blocked: Men and women can never be matched or swapped across divisions.');
  const srcOther = srcSide === 'fighterA' ? srcMatch.fighterB : srcMatch.fighterA;
  const dstOther = dstSide === 'fighterA' ? dstMatch.fighterB : dstMatch.fighterA;
  if (srcIdx !== dstIdx && (srcOther.id === dstAthlete.id || dstOther.id === srcAthlete.id)) return showToast('Blocked: A student cannot fight themselves.');

  rnd.undoStack.push({ matchups: rnd.matchups.map((m) => ({ ...m })), learning: JSON.parse(JSON.stringify(state.learning)) });
  if (rnd.undoStack.length > 15) rnd.undoStack.shift();

  const beforePairs = srcIdx === dstIdx ? [[srcMatch.fighterA, srcMatch.fighterB]] : [[srcMatch.fighterA, srcMatch.fighterB], [dstMatch.fighterA, dstMatch.fighterB]];
  srcMatch[srcSide] = dstAthlete; dstMatch[dstSide] = srcAthlete;
  srcMatch.approved = false; srcMatch.modified = true; dstMatch.approved = false; dstMatch.modified = true;
  const afterPairs = srcIdx === dstIdx ? [[srcMatch.fighterA, srcMatch.fighterB]] : [[srcMatch.fighterA, srcMatch.fighterB], [dstMatch.fighterA, dstMatch.fighterB]];

  let learnedMsg = '';
  if (srcIdx !== dstIdx) learnedMsg = recordSwapLearning(state.learning, beforePairs, afterPairs, rKey === 'gr2' ? getGr1Context().officialScores : null);
  state.swapSelection = null;
  refreshRoundAudit(rKey); saveState(); renderReviewPanel();
  showToast(srcIdx !== dstIdx ? `Swapped ${srcAthlete.name} & ${dstAthlete.name}. ${learnedMsg}` : `Swapped BLUE / GRAY sides for Fight #${srcIdx + 1}.`);
}

function undoLastSwap() {
  const rKey = currentRoundKey(), rnd = state[rKey]; if (rnd.undoStack.length === 0) return;
  const snap = rnd.undoStack.pop();
  rnd.matchups = snap.matchups; state.learning = snap.learning; state.swapSelection = null;
  refreshRoundAudit(rKey); saveState(); renderReviewPanel();
  showToast('Undid last manual change and restored previous learning state.');
}

function renderCrossSectionImportPanel(rKey) {
  const panel = document.getElementById('cross-section-import-panel');
  panel.classList.toggle('hidden', !state.guestImportOpen);
  const guestRoundSel = document.getElementById('gr-guest-round');
  if (guestRoundSel && !panel.dataset.userPickedRound) {
    guestRoundSel.value = rKey;
  }
  const guests = state.roster.filter((s) => s.crossSectionGuest);
  const listEl = document.getElementById('gr-guest-list');
  if (guests.length === 0) {
    listEl.innerHTML = `<span class="text-[var(--muted-foreground)]">No cross-section guests imported yet.</span>`;
  } else {
    listEl.innerHTML = `<span class="text-[var(--muted-foreground)] font-medium">Imported guests:</span>` + guests.map((g) => `
      <span class="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-[var(--secondary)] text-[var(--foreground)] border border-[var(--border)]">
        <strong>${escHtml(g.name)}</strong> (${g.sex}, ${formatWeightShort(g.weight)} lb, Skill ${Number(g.ability).toFixed(1)}${g.guestSection ? ` · Sec ${escHtml(g.guestSection)}` : ''})
        <button type="button" data-remove-guest-id="${escHtml(g.id)}" class="text-[var(--error)] font-bold hover:opacity-75 cursor-pointer" title="Remove guest">&times;</button>
      </span>`).join('');
  }
}

function renderIssuesPanel(rnd, rKey) {
  const panel = document.getElementById('issues-panel'), badge = document.getElementById('issues-badge'), list = document.getElementById('issues-list');
  const fixBtn = document.getElementById('btn-fix-first-last'), dfControls = document.getElementById('double-fighter-controls');
  if (rnd.matchups.length === 0 && rnd.byes.length === 0) { panel.classList.add('hidden'); renderCrossSectionImportPanel(rKey); return; }
  panel.classList.remove('hidden');

  const { issues, highCount, warningCount, actionableCount, needsFirstLastFix } = rnd.audit;
  fixBtn.classList.toggle('hidden', !needsFirstLastFix);
  if (highCount > 0) { badge.textContent = `${actionableCount} Flagged Issue${actionableCount === 1 ? '' : 's'} (${highCount} High)`; badge.className = 'text-xs font-semibold px-2.5 py-0.5 rounded-full border border-[var(--error)] text-[var(--error)] bg-[var(--background)]'; }
  else if (warningCount > 0) { badge.textContent = `${warningCount} Warning${warningCount === 1 ? '' : 's'} to Review`; badge.className = 'text-xs font-semibold px-2.5 py-0.5 rounded-full border border-[var(--warning)] text-[var(--warning)] bg-[var(--background)]'; }
  else { badge.textContent = 'All Matchups Clear'; badge.className = 'text-xs font-semibold px-2.5 py-0.5 rounded-full border border-[var(--success)] text-[var(--success)] bg-[var(--background)]'; }

  list.innerHTML = issues.length === 0
    ? `<div class="text-xs text-[var(--muted-foreground)]">No flags detected. Ready for approval.</div>`
    : issues.map((iss) => {
        const isCrossSec = iss.code === 'FIND_OTHER_SECTION';
        const sevLabel = isCrossSec ? 'OTHER SEC' : iss.severity === 'high' ? 'FLAG' : iss.severity === 'warning' ? 'WARN' : 'INFO';
        const sevClass = iss.severity === 'high' ? 'text-[var(--error)] border-[var(--error)]' : iss.severity === 'warning' ? 'text-[var(--warning)] border-[var(--warning)]' : 'text-[var(--foreground)] border-[var(--border)]';
        const actions = [];
        if (isCrossSec && iss.athleteId) {
          actions.push(`<button type="button" data-import-for-athlete="${escHtml(iss.athleteId)}" class="px-2 py-0.5 rounded border border-[var(--primary)] bg-[var(--secondary)] text-[var(--foreground)] font-semibold hover:opacity-85 shrink-0 cursor-pointer">+ Import Opponent</button>`);
        }
        if (iss.matchIdx !== null && iss.matchIdx !== undefined) {
          actions.push(`<button type="button" data-jump-bout="${iss.matchIdx}" class="text-xs text-[var(--link)] hover:underline shrink-0 cursor-pointer">Jump to Fight #${iss.boutNumber}</button>`);
        }
        return `<div class="flex flex-wrap items-center justify-between gap-2 rounded-lg border ${isCrossSec ? 'border-[var(--error)]' : 'border-[var(--border)]'} bg-[var(--background)] px-3 py-2 text-xs"><div class="flex items-start sm:items-center gap-2 min-w-0"><span class="px-1.5 py-0.5 rounded border text-[11px] font-bold font-mono shrink-0 ${sevClass}">${sevLabel}</span><span class="text-[var(--foreground)]">${escHtml(iss.message)}</span></div><div class="flex items-center gap-2 shrink-0">${actions.join('')}</div></div>`;
      }).join('');

  const selectors = [];
  const activePool = getActiveRosterForRound(rKey);
  const buildDfPicker = (sex, label, pool) => {
    if (state.oddMode !== 'double' || pool.length < 3 || pool.length % 2 === 0) return;
    const currentDf = rnd.matchups.find((m) => m.sex === sex && m.doubleFighterId);
    const currentId = currentDf ? currentDf.doubleFighterId : '';
    const options = pool.slice().sort((a, b) => a.weight - b.weight).map((s) => `<option value="${escHtml(s.id)}" ${s.id === currentId ? 'selected' : ''}>${escHtml(s.name)} (${formatWeight(s.weight)}, Skill ${s.ability.toFixed(1)})</option>`).join('');
    selectors.push(`<label class="inline-flex flex-wrap items-center gap-2 text-[var(--muted-foreground)]"><span>${label} ${rnd.label} Double-Fighter (First &amp; Last):</span><select data-change-double-sex="${sex}" class="px-2 py-1 rounded bg-[var(--background)] text-[var(--foreground)] border border-[var(--border)] text-xs cursor-pointer">${options}</select></label>`);
  };
  buildDfPicker('M', "Men's", activePool.filter((s) => s.sex === 'M'));
  buildDfPicker('F', "Women's", activePool.filter((s) => s.sex === 'F'));
  if (selectors.length > 0) { dfControls.innerHTML = selectors.join(''); dfControls.classList.remove('hidden'); } else dfControls.classList.add('hidden');
  renderCrossSectionImportPanel(rKey);
}

function renderLearningPanel() {
  const summary = summarizeLearning(state.learning);
  document.getElementById('learning-count-badge').textContent = `${summary.editCount} edit${summary.editCount === 1 ? '' : 's'} learned`;
  document.getElementById('toggle-learning-enabled').checked = summary.enabled;
  const summaryLine = document.getElementById('learning-summary-line');
  if (summary.editCount === 0) summaryLine.textContent = 'No manual changes yet. Drag students between matchups and the software will adapt its weight, ability, and GR 1 score priorities.';
  else {
    const parts = [...summary.insights];
    if (summary.preferredPairs.length > 0) parts.push(`${summary.preferredPairs.length} preferred pair(s)`);
    if (summary.avoidedPairs.length > 0) parts.push(`${summary.avoidedPairs.length} avoided pair(s)`);
    summaryLine.textContent = parts.length > 0 ? parts.join(' · ') : `Adapted from ${summary.editCount} instructor edit(s).`;
  }
  const details = document.getElementById('learning-details');
  details.classList.toggle('hidden', !state.learningDetailsOpen);
  if (state.learningDetailsOpen) {
    const ls = state.learning;
    details.innerHTML = `
      <div class="grid grid-cols-2 sm:grid-cols-5 gap-2 font-mono tabular-nums">
        <div class="p-2 rounded bg-[var(--background)] border border-[var(--border)]"><div class="text-[var(--muted-foreground)]">Weight</div><div class="font-bold text-[var(--foreground)]">${ls.weightMult.toFixed(2)}&times;</div></div>
        <div class="p-2 rounded bg-[var(--background)] border border-[var(--border)]"><div class="text-[var(--muted-foreground)]">Ability</div><div class="font-bold text-[var(--foreground)]">${ls.abilityMult.toFixed(2)}&times;</div></div>
        <div class="p-2 rounded bg-[var(--background)] border border-[var(--border)]"><div class="text-[var(--muted-foreground)]">GR 1 Score</div><div class="font-bold text-[var(--foreground)]">${(ls.scoreMult || 1).toFixed(2)}&times;</div></div>
        <div class="p-2 rounded bg-[var(--background)] border border-[var(--border)]"><div class="text-[var(--muted-foreground)]">Mismatch Guard</div><div class="font-bold text-[var(--foreground)]">${ls.doubleDisadvantageMult.toFixed(2)}&times;</div></div>
        <div class="p-2 rounded bg-[var(--background)] border border-[var(--border)]"><div class="text-[var(--muted-foreground)]">Skill-Offset</div><div class="font-bold text-[var(--foreground)]">${ls.skillOffsetMult.toFixed(2)}&times;</div></div>
      </div>
      ${summary.preferredPairs.length > 0 ? `<div><strong class="text-[var(--foreground)]">Preferred pairs:</strong> <span class="text-[var(--muted-foreground)]">${escHtml(summary.preferredPairs.slice(0, 6).join(', '))}</span></div>` : ''}
      ${summary.avoidedPairs.length > 0 ? `<div><strong class="text-[var(--foreground)]">Avoided pairs:</strong> <span class="text-[var(--muted-foreground)]">${escHtml(summary.avoidedPairs.slice(0, 6).join(', '))}</span></div>` : ''}
      ${summary.recentHistory.length > 0 ? `<div class="space-y-1"><div class="font-semibold text-[var(--foreground)]">Recent Learned Adjustments</div>${summary.recentHistory.map((h) => `<div class="text-[var(--muted-foreground)]">&bull; ${escHtml(h.summary)}</div>`).join('')}</div>` : ''}`;
  }
}

function renderReviewPanel() {
  const rKey = currentRoundKey(), rnd = state[rKey], isGr2 = rKey === 'gr2', gr1Ctx = isGr2 ? getGr1Context() : null;
  const profile = NORM_PROFILES[state.profile] || NORM_PROFILES.balanced;

  document.getElementById('review-round-heading').textContent = isGr2 ? 'GR 2 Matchup Review & Approval' : 'GR 1 Matchup Review & Approval';
  document.getElementById('review-round-subtitle').textContent = isGr2
    ? 'Built from weight, sex, post-GR 1 ability, GR 1 scores, rematch avoidance, double-fighter rotation, and learned preferences.'
    : 'Initial matchups built from weight, sex, ability, grappling norms, and learned preferences.';
  document.getElementById('btn-rebuild-round').textContent = isGr2 ? 'Regenerate GR 2' : 'Regenerate GR 1';
  document.getElementById('review-round-actions').innerHTML = isGr2
    ? `<button type="button" id="btn-jump-scores-from-gr2" class="px-3 py-1.5 rounded-md text-xs font-medium bg-[var(--secondary)] text-[var(--secondary-foreground)] border border-[var(--border)] cursor-pointer">&larr; Edit GR 1 Scores &amp; Ability</button>`
    : `<button type="button" id="btn-jump-scores-from-gr1" class="px-3 py-1.5 rounded-md text-xs font-medium bg-[var(--secondary)] text-[var(--secondary-foreground)] border border-[var(--border)] cursor-pointer">Go to GR 1 Scores &rarr;</button>`;
  document.getElementById('btn-jump-scores-from-gr2')?.addEventListener('click', () => switchTab('gr1-scores'));
  document.getElementById('btn-jump-scores-from-gr1')?.addEventListener('click', () => switchTab('gr1-scores'));

  document.getElementById('norm-description').textContent = profile.description;
  document.getElementById('select-norm').value = state.profile;
  document.getElementById('select-odd-mode').value = state.oddMode;
  renderIssuesPanel(rnd, rKey); renderLearningPanel();

  const approvalBar = document.getElementById('approval-bar'), toolbar = document.getElementById('matchup-toolbar');
  const container = document.getElementById('matchups-container'), empty = document.getElementById('matchups-empty');
  const byesContainer = document.getElementById('byes-container'), byesList = document.getElementById('byes-list'), swapBanner = document.getElementById('swap-active-banner');

  if (state.swapSelection) { swapBanner.classList.remove('hidden'); document.getElementById('swap-active-text').textContent = `Selected ${state.swapSelection.athlete.name}: click another ${formatSexLabel(state.swapSelection.athlete.sex)} slot to swap.`; }
  else swapBanner.classList.add('hidden');

  document.querySelectorAll('.div-filter-btn').forEach((btn) => {
    const active = btn.dataset.divFilter === state.divFilter;
    btn.classList.toggle('bg-[var(--primary)]', active); btn.classList.toggle('text-[var(--primary-foreground)]', active);
    btn.classList.toggle('bg-[var(--card)]', !active); btn.classList.toggle('text-[var(--foreground)]', !active);
  });

  if (rnd.matchups.length === 0 && rnd.byes.length === 0) {
    approvalBar.classList.add('hidden'); toolbar.classList.add('hidden'); container.innerHTML = ''; byesContainer.classList.add('hidden'); empty.classList.remove('hidden');
    document.getElementById('matchups-empty-title').textContent = isGr2 ? 'GR 2 matchups not built yet' : 'No GR 1 matchups built yet';
    document.getElementById('matchups-empty-sub').textContent = isGr2 ? 'Enter GR 1 scores on Tab 4 (or click below to build GR 2).' : 'Add students on the Roster tab, then build matchups.';
    return;
  }

  empty.classList.add('hidden'); approvalBar.classList.remove('hidden'); toolbar.classList.remove('hidden');
  const total = rnd.matchups.length, approvedCount = rnd.matchups.filter((m) => m.approved).length;
  document.getElementById('btn-undo-edit').disabled = rnd.undoStack.length === 0;
  document.getElementById('btn-unapprove-all').classList.toggle('hidden', approvedCount === 0);

  const approveAllBtn = document.getElementById('btn-approve-all');
  if (total > 0 && approvedCount === total) {
    document.getElementById('approval-status-title').textContent = `All ${total} ${rnd.label} Matchups Approved — Ready for PE 315 ${rnd.label} Sheets`;
    approveAllBtn.textContent = `Open ${rnd.label} Sheets →`;
  } else {
    document.getElementById('approval-status-title').textContent = `${rnd.label} Approval: ${approvedCount} of ${total} Approved`;
    approveAllBtn.textContent = rnd.audit.actionableCount > 0 ? `Approve All (${rnd.audit.actionableCount} Flagged) & Open ${rnd.label} Sheets` : `Approve All & Open ${rnd.label} Sheets`;
  }

  const avgWt = total ? (rnd.matchups.reduce((s, x) => s + x.evaluation.weightDiff, 0) / total).toFixed(1) : '0';
  const avgPct = total ? (rnd.matchups.reduce((s, x) => s + x.evaluation.weightPct, 0) / total).toFixed(1) : '0';
  const avgAb = total ? (rnd.matchups.reduce((s, x) => s + x.evaluation.abilityDiff, 0) / total).toFixed(2) : '0.0';
  const scorePairs = rnd.matchups.filter((x) => x.evaluation.scoreDiff !== null);
  const scoreStat = isGr2 && scorePairs.length ? ` · Avg Δ GR 1: ${(scorePairs.reduce((s, x) => s + x.evaluation.scoreDiff, 0) / scorePairs.length).toFixed(1)} pts` : '';
  document.getElementById('matchup-inline-stats').textContent = `Avg Δ Wt: ${avgWt} lbs (${avgPct}%) · Avg Δ Skill: ${avgAb}${scoreStat}`;

  const crossSecSet = new Set((rnd.audit.crossSectionFlags || []).map((cf) => cf.athlete.id));
  const visible = rnd.matchups.map((m, idx) => ({ m, idx })).filter(({ m }) => state.divFilter === 'ALL' || m.sex === state.divFilter);
  container.innerHTML = visible.length
    ? visible.map(({ m, idx }) => {
        const ev = m.evaluation, hasHigh = ev.flags.some((f) => f.severity === 'high'), hasWarn = ev.flags.some((f) => f.severity === 'warning');
        const ratingStyle = hasHigh ? 'text-[var(--error)] border-[var(--error)] bg-[var(--background)]' : hasWarn ? 'text-[var(--warning)] border-[var(--warning)] bg-[var(--background)]' : 'text-[var(--success)] border-[var(--border)] bg-[var(--background)]';
        const ratingText = hasHigh ? 'Flagged' : hasWarn ? 'Watch' : 'Clear';
        const cardBorder = m.approved ? 'border-[var(--success)]' : hasHigh ? 'border-[var(--error)]' : 'border-[var(--border)]';

        const renderSlot = (fighter, side, cornerLabel) => {
          const isSelected = state.swapSelection && state.swapSelection.matchIdx === idx && state.swapSelection.side === side;
          const isWrongSex = state.swapSelection && state.swapSelection.athlete.sex !== fighter.sex;
          const isDouble = m.doubleFighterId === fighter.id, gr1Sc = isGr2 && gr1Ctx ? gr1Ctx.officialScores[fighter.id] : undefined;
          const needsOtherSec = crossSecSet.has(fighter.id);
          const guestPill = fighter.crossSectionGuest
            ? `<span class="px-1.5 py-0.5 rounded bg-[var(--secondary)] text-[var(--foreground)] border border-[var(--border)] font-semibold text-[10px]">Guest${fighter.guestSection ? ` · ${escHtml(fighter.guestSection)}` : ''}</span>`
            : '';
          const otherSecPill = needsOtherSec
            ? `<div class="mt-1"><span class="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-semibold border border-[var(--error)] text-[var(--error)] bg-[var(--card)]">Find another bout in another section</span></div>`
            : '';
          const stateCls = isSelected ? 'border-[var(--primary)] ring-2 ring-[var(--primary)]' : isWrongSex ? 'opacity-40 cursor-not-allowed border-[var(--border)]' : 'border-[var(--border)] hover:border-[var(--primary)]';
          const isBlue = side === 'fighterA';
          const cornerCls = isBlue ? 'corner-blue' : 'corner-gray';
          const cornerPillCls = isBlue ? 'corner-pill-blue' : 'corner-pill-gray';
          return `
            <div class="fighter-slot flex-1 rounded-lg border bg-[var(--background)] p-3 transition ${cornerCls} ${stateCls}" draggable="true" data-slot-match="${idx}" data-slot-side="${side}" data-slot-sex="${fighter.sex}">
              <div class="flex items-center justify-between gap-2"><span class="inline-flex flex-wrap items-center gap-1.5 text-xs font-semibold text-[var(--muted-foreground)]"><span class="font-mono tracking-tighter opacity-70">&#8942;&#8942;</span><span class="px-1.5 py-0.5 rounded text-[10.5px] font-bold ${cornerPillCls}">${isBlue ? 'BLUE' : 'GRAY'}</span>${isDouble ? `<span class="px-1.5 py-0.5 rounded bg-[var(--secondary)] text-[var(--foreground)] font-semibold text-[11px]">2&times; Fighter</span>` : ''}${guestPill}</span><span class="text-xs font-mono tabular-nums text-[var(--muted-foreground)]">Skill ${fighter.ability.toFixed(1)}</span></div>
              <div class="text-sm font-semibold text-[var(--foreground)] mt-1.5 truncate">${escHtml(fighter.name)}</div>
              <div class="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-1 text-xs font-mono tabular-nums text-[var(--muted-foreground)]"><span class="text-[var(--foreground)] font-medium">${formatWeight(fighter.weight)}</span><span>&middot;</span><span>${formatSexLabel(fighter.sex)}</span>${isGr2 ? `<span>&middot;</span><span class="${gr1Sc !== undefined ? 'text-[var(--foreground)] font-semibold' : 'text-[var(--warning)]'}">GR 1: ${gr1Sc !== undefined ? `${gr1Sc} (${getLetterGrade(gr1Sc)})` : 'Missing'}</span>` : ''}</div>
              ${otherSecPill}
            </div>`;
        };

        const doubleBanner = m.doubleFighterId ? `<span class="text-xs font-semibold px-2 py-0.5 rounded bg-[var(--secondary)] text-[var(--foreground)] border border-[var(--border)]">${m.doubleSlot === 'first' ? 'FIRST BOUT' : 'LAST BOUT'} &middot; Fights Twice (Keeps Highest Score)</span>` : '';
        const rematchPill = ev.isRematch ? `<span class="text-xs font-semibold px-2 py-0.5 rounded border border-[var(--error)] text-[var(--error)]">GR 1 REMATCH</span>` : '';
        const scoreGapTxt = isGr2 && ev.scoreDiff !== null ? ` &middot; &Delta; GR 1: ${ev.scoreDiff} pts` : '';

        return `
          <div id="bout-card-${idx}" class="ui-surface border ${cardBorder} p-3.5 sm:p-4 space-y-3 transition">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <div class="flex flex-wrap items-center gap-2"><span class="text-xs font-bold font-mono tabular-nums px-2 py-0.5 rounded bg-[var(--secondary)] text-[var(--secondary-foreground)] border border-[var(--border)]">FIGHT #${m.matchNumber}</span><span class="text-xs font-medium text-[var(--foreground)]">${formatDivisionLabel(m.sex)}</span>${doubleBanner}${rematchPill}${m.modified && !m.approved ? `<span class="text-xs px-2 py-0.5 rounded bg-[var(--background)] border border-[var(--border)] text-[var(--muted-foreground)]">Edited</span>` : ''}</div>
              <div class="flex flex-wrap items-center gap-2"><span class="text-xs font-mono tabular-nums text-[var(--muted-foreground)]">&Delta; ${ev.weightDiff} lbs (${ev.weightPct}%) &middot; &Delta; Skill ${ev.abilityDiff.toFixed(1)}${scoreGapTxt}</span><span class="text-xs font-semibold px-2 py-0.5 rounded border ${ratingStyle}">${ratingText}</span><button type="button" data-approve-idx="${idx}" class="px-2.5 py-1 rounded-md text-xs font-semibold border transition cursor-pointer ${m.approved ? 'bg-[var(--success)] text-white border-[var(--success)]' : 'bg-[var(--secondary)] text-[var(--secondary-foreground)] border border-[var(--border)] hover:border-[var(--primary)]'}">${m.approved ? 'Approved ✓' : 'Approve'}</button></div>
            </div>
            <div class="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">${renderSlot(m.fighterA, 'fighterA', 'BLUE Corner')}<div class="text-center text-xs font-bold text-[var(--muted-foreground)] px-1">VS</div>${renderSlot(m.fighterB, 'fighterB', 'GRAY Corner')}</div>
            <div class="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--muted-foreground)] pt-1.5 border-t border-[var(--border)]"><span class="${hasHigh ? 'text-[var(--error)] font-medium' : hasWarn ? 'text-[var(--warning)]' : ''}">${escHtml(ev.notes.join(' · '))}</span><div class="flex items-center gap-2"><button type="button" data-move-bout="${idx}" data-move-dir="-1" ${idx === 0 ? 'disabled' : ''} class="px-1.5 py-0.5 rounded border border-[var(--border)] bg-[var(--background)] disabled:opacity-30 cursor-pointer">&uarr;</button><button type="button" data-move-bout="${idx}" data-move-dir="1" ${idx === rnd.matchups.length - 1 ? 'disabled' : ''} class="px-1.5 py-0.5 rounded border border-[var(--border)] bg-[var(--background)] disabled:opacity-30 cursor-pointer">&darr;</button></div></div>
          </div>`;
      }).join('')
    : `<div class="ui-surface py-8 text-center text-xs text-[var(--muted-foreground)]">No matchups in this division filter.</div>`;

  const visibleByes = rnd.byes.filter((b) => state.divFilter === 'ALL' || b.sex === state.divFilter);
  if (visibleByes.length > 0) {
    byesContainer.classList.remove('hidden');
    byesList.innerHTML = visibleByes.map((b) => `<div class="px-3 py-1.5 rounded-lg bg-[var(--background)] border border-[var(--border)] text-xs flex flex-wrap items-center gap-2"><span class="font-semibold text-[var(--foreground)]">${escHtml(b.name)}</span><span class="text-[var(--muted-foreground)] font-mono">${formatWeight(b.weight)} &middot; ${formatSexLabel(b.sex)} &middot; Skill ${b.ability.toFixed(1)}</span>${crossSecSet.has(b.id) ? '<span class="px-1.5 py-0.5 rounded text-[10px] font-semibold border border-[var(--error)] text-[var(--error)]">Find another bout in another section</span>' : ''}</div>`).join('');
  } else byesContainer.classList.add('hidden');
}

function getBoutScoresMap(roundKey) {
  return roundKey === 'gr2' ? state.gr2BoutScores : state.gr1BoutScores;
}

function fmt8020Num(n) {
  if (n === null || n === undefined || n === '' || !Number.isFinite(Number(n))) return '—';
  const v = Number(n);
  return Number.isInteger(v) ? String(v) : v.toFixed(1);
}

function ensureBoutSideRubric(roundKey, boutId, sideKey) {
  const map = getBoutScoresMap(roundKey);
  if (!map[boutId]) map[boutId] = {};
  const entry = map[boutId];
  entry[`rubric${sideKey}`] = normalizeBoutSide8020(entry[`rubric${sideKey}`]);
  return { entry, rubric: entry[`rubric${sideKey}`] };
}

function updateGr1ScoresSummaryOnly() {
  const ctx = getGr1Context(), active = getActiveRosterForRound('gr1');
  const scoredValues = active.map((s) => ctx.officialScores[s.id]).filter((v) => v !== undefined);
  const countEl = document.getElementById('sc-sum-count');
  if (countEl) countEl.textContent = `${scoredValues.length} / ${active.length}`;
  if (scoredValues.length > 0) {
    const avg = (scoredValues.reduce((a, b) => a + b, 0) / scoredValues.length).toFixed(1);
    document.getElementById('sc-sum-avg').textContent = `${avg} (${getAcademicLetterGrade(Number(avg))})`;
    document.getElementById('sc-sum-range').textContent = `${Math.max(...scoredValues)} / ${Math.min(...scoredValues)}`;
  } else {
    document.getElementById('sc-sum-avg').textContent = '—';
    document.getElementById('sc-sum-range').textContent = '—';
  }
  const dfNames = Array.from(ctx.priorDoubleFighterIds).map((id) => state.roster.find((s) => s.id === id)?.name).filter(Boolean);
  const dfEl = document.getElementById('sc-sum-double');
  if (dfEl) dfEl.textContent = dfNames.length > 0 ? `${dfNames.join(', ')} — highest kept` : 'No double-fighter in GR 1';
}

function syncBoutSide8020(roundKey, boutId, sideKey) {
  const { entry, rubric } = ensureBoutSideRubric(roundKey, boutId, sideKey);
  const ev = evaluateBoutSide8020(rubric);

  entry[`rubric${sideKey}`] = rubric;
  if (ev.hasInput) {
    entry[`quant${sideKey}`] = ev.quant;
    entry[`qual${sideKey}`] = ev.qual;
    entry[`roe${sideKey}`] = ev.roeAdj;
    entry[`score${sideKey}`] = ev.total;
    entry[`grade${sideKey}`] = ev.grade;
    // Maintain seamless compatibility with Final Gradebook (.xlsx) & Admin Analytics
    entry[`grap${sideKey}`] = ev.qual;
    if (roundKey === 'gr1') {
      entry[`hop${sideKey}`] = Math.max(0, Math.min(20, Math.round((ev.quant + ev.roeAdj) * 10) / 10));
    } else {
      entry[`outcomes${sideKey}`] = Math.max(-20, Math.min(20, Math.round((ev.quant + ev.roeAdj) * 10) / 10));
    }
  } else {
    entry[`quant${sideKey}`] = '';
    entry[`qual${sideKey}`] = '';
    entry[`roe${sideKey}`] = 0;
    entry[`score${sideKey}`] = '';
    entry[`grade${sideKey}`] = '';
    entry[`grap${sideKey}`] = '';
    if (roundKey === 'gr1') entry[`hop${sideKey}`] = '';
    else entry[`outcomes${sideKey}`] = '';
  }

  const pfx = `q8020-${roundKey}-${boutId}-${sideKey}`;
  const setTxt = (id, txt) => { const el = document.getElementById(id); if (el) el.textContent = txt; };
  setTxt(`${pfx}-quant`, `${fmt8020Num(ev.quant)} / 20`);
  setTxt(`${pfx}-quant-hdr`, `${fmt8020Num(ev.quant)}/20`);
  const capEl = document.getElementById(`${pfx}-quant-cap`);
  if (capEl) capEl.classList.toggle('hidden', !ev.quantCapped);
  setTxt(`${pfx}-qual`, `${fmt8020Num(ev.qual)} / 80`);
  setTxt(`${pfx}-qual-hdr`, `${fmt8020Num(ev.qual)}/80`);
  setTxt(`${pfx}-roe-hdr`, ev.roeAdj !== 0 ? String(ev.roeAdj) : '0');
  setTxt(`${pfx}-total`, ev.total !== null ? fmt8020Num(ev.total) : '—');
  setTxt(`${pfx}-grade`, ev.grade);

  QUALITATIVE_DIMENSIONS.forEach((dim) => {
    const code = rubric.qual[dim.key] || '';
    const pts = ev.dimPoints[dim.key];
    setTxt(`${pfx}-dimpts-${dim.key}`, code ? `${fmt8020Num(pts)} / 16` : '— / 16');
    const charEl = document.getElementById(`${pfx}-dimchar-${dim.key}`);
    if (charEl) {
      const txt = ev.dimCharacteristics[dim.key] || '';
      charEl.textContent = txt || 'Select a +/- tier to auto-populate official rubric key characteristics...';
      charEl.classList.toggle('is-empty', !txt);
    }
  });

  // Refresh live post-GR 1 ability suggestions for both fighters
  if (roundKey === 'gr1') {
    const bout = state.gr1.matchups.find((m) => m.id === boutId);
    if (bout) {
      [
        { f: bout.fighterA, opp: bout.fighterB, sKey: 'A', oKey: 'B' },
        { f: bout.fighterB, opp: bout.fighterA, sKey: 'B', oKey: 'A' },
      ].forEach(({ f, opp, sKey, oKey }) => {
        const rosterStu = state.roster.find((x) => x.id === f.id) || f;
        const sug = suggestPostGr1Ability(rosterStu, entry[`score${sKey}`], opp, entry[`score${oKey}`]);
        const sugEl = document.getElementById(`sug-${boutId}-${sKey}`);
        if (sugEl) {
          sugEl.innerHTML = sug.delta !== 0
            ? `<button type="button" data-apply-ability-id="${escHtml(f.id)}" data-apply-ability-val="${sug.suggestedAbility}" title="${escHtml(sug.reason)}" class="px-1.5 py-0.5 rounded text-[10px] font-semibold border border-[var(--primary)] bg-[var(--secondary)] text-[var(--foreground)] hover:opacity-85 cursor-pointer">Suggest ${sug.suggestedAbility.toFixed(1)} (${sug.delta > 0 ? '+' : ''}${sug.delta.toFixed(1)})</button>`
            : '';
        }
      });
    }
  }

  saveState();
  updateHeaderCounts();
  if (roundKey === 'gr1') {
    updateGr1ScoresSummaryOnly();
    renderOfficialGr1Table();
  } else {
    updateGr2ScoresSummaryOnly();
  }
}

function renderBout8020FighterCard(roundKey, matchup, fighter, opp, sideKey, oppSideKey, gr1Ctx) {
  const map = getBoutScoresMap(roundKey);
  const sc = map[matchup.id] || {};
  const rubric = normalizeBoutSide8020(sc[`rubric${sideKey}`]);
  const ev = evaluateBoutSide8020(rubric);
  const rosterStu = state.roster.find((s) => s.id === fighter.id) || fighter;
  const isBlue = sideKey === 'A';
  const isDf = matchup.doubleFighterId === fighter.id;
  const legacyScore = !ev.hasInput && sc[`score${sideKey}`] !== undefined && sc[`score${sideKey}`] !== '' && sc[`score${sideKey}`] !== null
    ? Number(sc[`score${sideKey}`])
    : null;
  const displayTotal = ev.hasInput ? fmt8020Num(ev.total) : (legacyScore !== null ? fmt8020Num(legacyScore) : '—');
  const displayGrade = ev.hasInput ? ev.grade : (legacyScore !== null ? getAcademicLetterGrade(legacyScore) : '—');
  const pfx = `q8020-${roundKey}-${escHtml(matchup.id)}-${sideKey}`;
  const gr1Off = roundKey === 'gr2' && gr1Ctx ? gr1Ctx.officialScores[fighter.id] : undefined;

  const tapCls = (v) => (!v ? '' : (v.includes('+') || v.length >= 2) ? 'is-plus' : 'is-slash');
  const tapDisp = (v) => {
    if (!v) return '<span class="quant-val-wrap">&middot;</span>';
    const marks = Array.from(String(v)).map((ch) => (ch === '+' ? '<span class="quant-mark-plus">+</span>' : `<span class="quant-mark-slash">${escHtml(ch)}</span>`)).join('');
    return `<span class="quant-val-wrap">${marks}</span>`;
  };

  const subsHeader = QUANT_SUBMISSION_COLS.map((c) => `<th class="py-1 px-1 text-[10px] font-semibold text-center text-[var(--muted-foreground)]">${escHtml(c.label)}</th>`).join('');
  const subsRows = QUANT_SUBMISSION_ROWS.map((r) => {
    const cells = QUANT_SUBMISSION_COLS.map((c) => {
      const k = `${r.key}_${c.key}`;
      const val = rubric.quant.submissions[k] || '';
      return `<td class="p-0.5"><button type="button" class="quant-tap-btn ${tapCls(val)}" data-q8020-tap="1" data-q8020-round="${roundKey}" data-q8020-bout="${escHtml(matchup.id)}" data-q8020-side="${sideKey}" data-q8020-group="submissions" data-q8020-key="${k}" data-q8020-kind="submission" title="${escHtml(r.label)} from ${escHtml(c.label)} — tap within 5s to cycle / (+); after 5s adds another; hold 3s to turn / into +" aria-label="${escHtml(r.label)} ${escHtml(c.label)}: ${val || 'empty'}">${tapDisp(val)}</button></td>`;
    }).join('');
    return `<tr><td class="py-0.5 pr-1.5 text-[11px] font-semibold text-[var(--foreground)] whitespace-nowrap">${escHtml(r.label)}</td>${cells}</tr>`;
  }).join('');

  const advButtons = QUANT_ADVANCEMENTS.map((a) => {
    const val = rubric.quant.advancements[a.key] || '';
    return `<div class="space-y-0.5"><div class="text-[10px] font-semibold text-[var(--muted-foreground)] text-center truncate">${escHtml(a.label)}</div><button type="button" class="quant-tap-btn ${tapCls(val)}" data-q8020-tap="1" data-q8020-round="${roundKey}" data-q8020-bout="${escHtml(matchup.id)}" data-q8020-side="${sideKey}" data-q8020-group="advancements" data-q8020-key="${a.key}" data-q8020-kind="position" title="${escHtml(a.label)} — tap within 5s to cycle / (//); after 5s adds another; Undo or right-click removes last" aria-label="${escHtml(a.label)}: ${val || 'empty'}">${tapDisp(val)}</button></div>`;
  }).join('');

  const posButtons = QUANT_POSITIONS.map((p) => {
    const val = rubric.quant.positions[p.key] || '';
    return `<div class="space-y-0.5"><div class="text-[10px] font-semibold text-[var(--muted-foreground)] text-center truncate">${escHtml(p.label)}</div><button type="button" class="quant-tap-btn ${tapCls(val)}" data-q8020-tap="1" data-q8020-round="${roundKey}" data-q8020-bout="${escHtml(matchup.id)}" data-q8020-side="${sideKey}" data-q8020-group="positions" data-q8020-key="${p.key}" data-q8020-kind="position" title="${escHtml(p.label)} — tap within 5s to cycle / (//); after 5s adds another; Undo or right-click removes last" aria-label="${escHtml(p.label)}: ${val || 'empty'}">${tapDisp(val)}</button></div>`;
  }).join('');

  const qualRows = QUALITATIVE_DIMENSIONS.map((dim) => {
    const selCode = rubric.qual[dim.key] || '';
    const pts = ev.dimPoints[dim.key];
    const charTxt = ev.dimCharacteristics[dim.key] || '';
    const optsHtml = `<option value="">— Pick tier (+/-) —</option>` + QUALITATIVE_TIERS.map((t) => `<option value="${escHtml(t.code)}" ${selCode === t.code ? 'selected' : ''}>${escHtml(t.code)} (${t.points} pts) — ${escHtml(t.label)}</option>`).join('');
    return `
      <div class="rounded-lg border border-[var(--border)] bg-[var(--card)] p-2 space-y-1.5">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <label class="text-xs font-semibold text-[var(--foreground)]">${escHtml(dim.label)}</label>
          <div class="flex items-center gap-2 ml-auto">
            <select data-q8020-qual="1" data-q8020-round="${roundKey}" data-q8020-bout="${escHtml(matchup.id)}" data-q8020-side="${sideKey}" data-q8020-dim="${dim.key}" class="px-2 py-1.5 rounded-md text-xs font-mono bg-[var(--background)] text-[var(--foreground)] border border-[var(--border)] cursor-pointer max-w-[235px]">${optsHtml}</select>
            <span id="${pfx}-dimpts-${dim.key}" class="text-xs font-mono font-bold tabular-nums min-w-[56px] text-right text-[var(--foreground)]">${selCode ? `${fmt8020Num(pts)} / 16` : '— / 16'}</span>
          </div>
        </div>
        <div id="${pfx}-dimchar-${dim.key}" class="qual-char-box ${charTxt ? '' : 'is-empty'}">${charTxt ? escHtml(charTxt) : 'Select a +/- tier to auto-populate official rubric key characteristics...'}</div>
      </div>`;
  }).join('');

  let postGr1Row = '';
  if (roundKey === 'gr1') {
    const curAb = normalizeAbility(rosterStu.ability);
    const abOpts = [1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5].map((v) => `<option value="${v}" ${curAb === v ? 'selected' : ''}>${v.toFixed(1)}</option>`).join('');
    const sug = suggestPostGr1Ability(rosterStu, sc[`score${sideKey}`], opp, sc[`score${oppSideKey}`]);
    const sugBtn = sug.delta !== 0
      ? `<button type="button" data-apply-ability-id="${escHtml(fighter.id)}" data-apply-ability-val="${sug.suggestedAbility}" title="${escHtml(sug.reason)}" class="px-2 py-0.5 rounded text-[11px] font-semibold border border-[var(--primary)] bg-[var(--secondary)] text-[var(--foreground)] hover:opacity-85 cursor-pointer">Suggest ${sug.suggestedAbility.toFixed(1)} (${sug.delta > 0 ? '+' : ''}${sug.delta.toFixed(1)})</button>`
      : '';
    const preBadge = rosterStu.preGr1Ability !== undefined && Number(rosterStu.preGr1Ability) !== curAb
      ? `<span class="text-[10.5px] font-mono text-[var(--link)]">was ${Number(rosterStu.preGr1Ability).toFixed(1)}</span>`
      : '';
    postGr1Row = `
      <div class="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border)] text-xs">
        <label class="inline-flex items-center gap-1.5 text-[var(--muted-foreground)]"><span>Post-GR 1 Ability:</span><select data-post-gr1-ability="${escHtml(fighter.id)}" class="px-2 py-1 rounded text-xs font-mono bg-[var(--card)] text-[var(--foreground)] border border-[var(--border)] cursor-pointer">${abOpts}</select>${preBadge}</label>
        <span id="sug-${escHtml(matchup.id)}-${sideKey}">${sugBtn}</span>
      </div>`;
  }

  const isSubDrawerOpen = Boolean(
    state.activeSubDrawer &&
    state.activeSubDrawer.roundKey === roundKey &&
    state.activeSubDrawer.boutId === matchup.id &&
    state.activeSubDrawer.sideKey === sideKey
  );
  let subDrawerHtml = '';
  if (isSubDrawerOpen && opp) {
    const cands = findQuickSubCandidates(opp, getActiveRosterForRound(roundKey), state[roundKey].matchups, {
      excludeIds: [fighter.id],
      profile: state.profile,
      gr2Context: roundKey === 'gr2' ? gr1Ctx : null,
    }).slice(0, 6);
    const candRows = cands.length > 0
      ? cands.map((c) => {
          const wtSign = c.weightDiffLbs > 0 ? `+${c.weightDiffLbs}` : `${c.weightDiffLbs}`;
          const boutTag = c.bouts.length ? c.bouts.join(', ') : 'Unassigned';
          return `
            <div class="flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[var(--card)] border border-[var(--border)] text-xs">
              <div class="flex items-center gap-1.5 min-w-0">
                ${renderStudentFlagButton(c.fighter)}
                <span class="font-semibold text-[var(--foreground)] truncate">${escHtml(c.fighter.name)}</span>
                <span class="font-mono text-[11px] text-[var(--muted-foreground)] whitespace-nowrap">${formatWeightShort(c.fighter.weight)} lb (${wtSign}) &middot; Skill ${c.fighter.ability.toFixed(1)}</span>
                ${c.samePod ? `<span class="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[var(--secondary)] text-[var(--success)] border border-[var(--border)]">Same Pool</span>` : ''}
                ${c.isRematch ? `<span class="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-[var(--secondary)] text-[var(--warning)] border border-[var(--border)]">GR1 Rematch</span>` : ''}
                <span class="text-[10.5px] font-mono text-[var(--muted-foreground)]">${escHtml(boutTag)}</span>
              </div>
              <button type="button" data-sub-apply="1" data-sub-round="${roundKey}" data-sub-bout="${escHtml(matchup.id)}" data-sub-side="${sideKey}" data-sub-fighter="${escHtml(c.fighter.id)}" class="px-2.5 py-1 rounded-md text-[11px] font-semibold ui-btn-primary cursor-pointer shrink-0">Use Sub</button>
            </div>`;
        }).join('')
      : `<div class="text-xs text-[var(--muted-foreground)] py-2">No other active ${formatSexLabel(opp.sex).toLowerCase()} fighters available in this section.</div>`;

    subDrawerHtml = `
      <div class="rounded-lg border border-[var(--warning)] bg-[var(--secondary)]/60 p-2.5 space-y-2">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="text-[11px] font-bold text-[var(--foreground)]">Replace No-Show (${escHtml(fighter.name)}) &mdash; Best Matches for ${escHtml(opp.name)} (${formatWeightShort(opp.weight)} lb · Skill ${Number(opp.ability).toFixed(1)})</div>
          <button type="button" data-sub-close="1" class="text-[11px] text-[var(--muted-foreground)] hover:text-[var(--foreground)] underline cursor-pointer">Close</button>
        </div>
        <div class="space-y-1.5">${candRows}</div>
      </div>`;
  }

  return `
    <div id="bout-card-${roundKey}-${escHtml(matchup.id)}-${sideKey}" class="rounded-xl border border-[var(--border)] bg-[var(--background)] p-3.5 space-y-3 ${isBlue ? 'corner-blue side-blue-card' : 'corner-gray side-gray-card'}">
      <!-- Fighter Header + Live 80/20 Scoreboard -->
      <div class="flex flex-wrap items-start justify-between gap-2.5 pb-2.5 border-b border-[var(--border)]">
        <div class="min-w-0">
          <div class="flex flex-wrap items-center gap-1.5">
            <span class="px-2 py-0.5 rounded text-[10.5px] font-bold ${isBlue ? 'corner-pill-blue' : 'corner-pill-gray'}">${isBlue ? 'BLUE' : 'GRAY'}</span>
            ${isDf ? `<span class="text-[10.5px] font-semibold px-1.5 py-0.5 rounded bg-[var(--secondary)] text-[var(--foreground)]">2&times; (${matchup.doubleSlot === 'first' ? '1st' : 'Last'})</span>` : ''}
            ${rosterStu.crossSectionGuest ? `<span class="text-[10.5px] font-semibold px-1.5 py-0.5 rounded bg-[var(--secondary)] border border-[var(--border)]">Guest${rosterStu.guestSection ? ` · ${escHtml(rosterStu.guestSection)}` : ''}</span>` : ''}
            ${gr1Off !== undefined ? `<span class="text-[10.5px] font-mono px-1.5 py-0.5 rounded bg-[var(--card)] border border-[var(--border)] text-[var(--muted-foreground)]">GR 1: ${gr1Off}</span>` : ''}
            <button type="button" data-sub-open="1" data-sub-round="${roundKey}" data-sub-bout="${escHtml(matchup.id)}" data-sub-side="${sideKey}" class="px-2 py-0.5 rounded text-[10.5px] font-semibold border border-[var(--border)] bg-[var(--card)] text-[var(--muted-foreground)] hover:text-[var(--foreground)] hover:border-[var(--primary)] cursor-pointer transition" title="Replace this fighter if they are a no-show using a like sex/weight/ability substitute">No-Show / Sub</button>
          </div>
          <div class="flex items-center gap-1.5 mt-1">
            ${renderStudentFlagButton(rosterStu)}
            <div class="text-sm sm:text-base font-bold text-[var(--foreground)] truncate">${escHtml(fighter.name)}</div>
          </div>
          <div class="text-xs font-mono text-[var(--muted-foreground)]">${formatWeight(fighter.weight)} &middot; ${formatSexLabel(fighter.sex)} &middot; Skill ${Number(rosterStu.ability).toFixed(1)}</div>
          ${legacyScore !== null ? `<div class="text-[10.5px] text-[var(--warning)] mt-0.5">Legacy total (${legacyScore}) preserved — tap grid or select tiers to switch to 80/20 breakdown.</div>` : ''}
        </div>
        <div class="flex items-center gap-2 shrink-0 bg-[var(--card)] border border-[var(--border)] rounded-lg px-2.5 py-1.5">
          <div class="text-center px-1.5 border-r border-[var(--border)]">
            <div class="text-[9.5px] uppercase tracking-wide text-[var(--muted-foreground)]">Quant</div>
            <div id="${pfx}-quant-hdr" class="text-xs font-mono font-bold tabular-nums text-[var(--foreground)]">${fmt8020Num(ev.quant)}/20</div>
          </div>
          <div class="text-center px-1.5 border-r border-[var(--border)]">
            <div class="text-[9.5px] uppercase tracking-wide text-[var(--muted-foreground)]">Qual</div>
            <div id="${pfx}-qual-hdr" class="text-xs font-mono font-bold tabular-nums text-[var(--foreground)]">${fmt8020Num(ev.qual)}/80</div>
          </div>
          <div class="text-center px-1.5 border-r border-[var(--border)]">
            <div class="text-[9.5px] uppercase tracking-wide text-[var(--muted-foreground)]">ROE</div>
            <div id="${pfx}-roe-hdr" class="text-xs font-mono font-bold tabular-nums ${ev.roeAdj < 0 ? 'text-[var(--error)]' : 'text-[var(--muted-foreground)]'}">${ev.roeAdj}</div>
          </div>
          <div class="text-center px-1.5 border-r border-[var(--border)]">
            <div class="text-[9.5px] uppercase tracking-wide font-semibold text-[var(--foreground)]">Total</div>
            <div id="${pfx}-total" class="text-base font-extrabold font-mono tabular-nums text-[var(--foreground)]">${displayTotal}</div>
          </div>
          <div class="text-center px-1.5">
            <div class="text-[9.5px] uppercase tracking-wide text-[var(--muted-foreground)]">Grade</div>
            <div id="${pfx}-grade" class="text-base font-extrabold font-mono text-[var(--primary)]">${escHtml(displayGrade)}</div>
          </div>
        </div>
      </div>
      ${subDrawerHtml}

      <!-- 1. QUANTITATIVE TAP GRID (MAX 20 PTS) -->
      <div class="space-y-2">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div>
            <span class="text-[11px] font-bold uppercase tracking-wide text-[var(--foreground)]">Quantitative Grid (Max 20 pts)</span>
            <span class="ml-1.5 text-[10.5px] text-[var(--muted-foreground)]">Within <strong>5s</strong>: tap cycles &middot; After <strong>5s</strong>: locks &amp; appends &middot; <strong>Hold Sub 3s</strong>: <strong>/</strong> &rarr; <strong>+</strong> &middot; <strong>2-finger tap</strong>: delete last</span>
          </div>
          <div class="flex items-center gap-2">
            <span id="${pfx}-quant-cap" class="${ev.quantCapped ? '' : 'hidden'} px-1.5 py-0.5 rounded text-[10px] font-bold bg-[var(--secondary)] text-[var(--success)] border border-[var(--border)]">Capped 20</span>
            <span id="${pfx}-quant" class="text-xs font-mono font-bold px-2 py-0.5 rounded bg-[var(--card)] border border-[var(--border)] tabular-nums">${fmt8020Num(ev.quant)} / 20</span>
            <button type="button" data-q8020-undo-quant="1" data-q8020-round="${roundKey}" data-q8020-bout="${escHtml(matchup.id)}" data-q8020-side="${sideKey}" class="text-[10.5px] text-[var(--muted-foreground)] hover:text-[var(--foreground)] underline cursor-pointer">Undo</button>
            <button type="button" data-q8020-clear-quant="1" data-q8020-round="${roundKey}" data-q8020-bout="${escHtml(matchup.id)}" data-q8020-side="${sideKey}" class="text-[10.5px] text-[var(--muted-foreground)] hover:text-[var(--error)] underline cursor-pointer">Clear</button>
          </div>
        </div>

        <div class="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-start">
          <div class="md:col-span-7 rounded-lg border border-[var(--border)] bg-[var(--card)] p-2">
            <div class="text-[10px] font-bold uppercase tracking-wide text-[var(--muted-foreground)] mb-1">Submissions (/ = Attempt 5 · + = Finish 10)</div>
            <table class="w-full border-collapse">
              <thead><tr><th class="py-1 text-left text-[10px] text-[var(--muted-foreground)]">Sub</th>${subsHeader}</tr></thead>
              <tbody>${subsRows}</tbody>
            </table>
          </div>
          <div class="md:col-span-5 space-y-2">
            <div class="rounded-lg border border-[var(--border)] bg-[var(--card)] p-2">
              <div class="text-[10px] font-bold uppercase tracking-wide text-[var(--muted-foreground)] mb-1.5">Advancements (/ = 5 · // = 10)</div>
              <div class="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-2 gap-1.5">${advButtons}</div>
            </div>
            <div class="rounded-lg border border-[var(--border)] bg-[var(--card)] p-2">
              <div class="text-[10px] font-bold uppercase tracking-wide text-[var(--muted-foreground)] mb-1.5">Dominant Positions (/ = 5 · // = 10)</div>
              <div class="grid grid-cols-2 sm:grid-cols-4 md:grid-cols-2 gap-1.5">${posButtons}</div>
            </div>
          </div>
        </div>
      </div>

      <!-- 2. QUALITATIVE RUBRIC (MAX 80 PTS — 5 x 16 +/-) -->
      <div class="space-y-2 pt-2 border-t border-[var(--border)]">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <span class="text-[11px] font-bold uppercase tracking-wide text-[var(--foreground)]">Qualitative Rubric (Max 80 pts &middot; 5 &times; 16 +/-)</span>
          <span id="${pfx}-qual" class="text-xs font-mono font-bold px-2 py-0.5 rounded bg-[var(--card)] border border-[var(--border)] tabular-nums">${fmt8020Num(ev.qual)} / 80</span>
        </div>
        <div class="space-y-1.5">${qualRows}</div>
      </div>

      <!-- 3. ROE / SAFETY / BEARING DEDUCTION + INSTRUCTOR NOTES -->
      <div class="space-y-2.5 pt-2 border-t border-[var(--border)]">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <label class="text-[11px] font-semibold text-[var(--error)]">ROE / Safety / Bearing Deduction (&le; 0)</label>
          <div class="flex items-center gap-1.5">
            <input type="number" max="0" min="-100" step="1" value="${escHtml(rubric.roeAdj)}" data-q8020-roe="1" data-q8020-round="${roundKey}" data-q8020-bout="${escHtml(matchup.id)}" data-q8020-side="${sideKey}" class="w-20 px-2 py-1 rounded-md text-xs font-mono font-bold bg-[var(--card)] text-[var(--foreground)] border border-[var(--border)]" />
            <div class="flex items-center gap-1">
              <button type="button" data-q8020-roe-set="0" data-q8020-round="${roundKey}" data-q8020-bout="${escHtml(matchup.id)}" data-q8020-side="${sideKey}" class="px-2 py-1 rounded text-[11px] font-mono ui-btn-secondary cursor-pointer">0</button>
              <button type="button" data-q8020-roe-set="-5" data-q8020-round="${roundKey}" data-q8020-bout="${escHtml(matchup.id)}" data-q8020-side="${sideKey}" class="px-2 py-1 rounded text-[11px] font-mono ui-btn-secondary cursor-pointer">-5</button>
              <button type="button" data-q8020-roe-set="-10" data-q8020-round="${roundKey}" data-q8020-bout="${escHtml(matchup.id)}" data-q8020-side="${sideKey}" class="px-2 py-1 rounded text-[11px] font-mono ui-btn-secondary cursor-pointer">-10</button>
              <button type="button" data-q8020-roe-set="-20" data-q8020-round="${roundKey}" data-q8020-bout="${escHtml(matchup.id)}" data-q8020-side="${sideKey}" class="px-2 py-1 rounded text-[11px] font-mono ui-btn-secondary cursor-pointer">-20</button>
            </div>
          </div>
        </div>
        <div class="space-y-1.5" data-notes-root="${pfx}">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex items-center gap-2">
              <span class="text-[11px] font-semibold text-[var(--foreground)]">Instructor Notes</span>
              <div class="inline-flex rounded-md border border-[var(--border)] bg-[var(--card)] p-0.5 text-[10.5px]">
                <button type="button" data-notes-mode="draw" data-notes-pfx="${pfx}" class="px-2 py-0.5 rounded font-semibold cursor-pointer bg-[var(--primary)] text-[var(--primary-foreground)]">Pen / Finger</button>
                <button type="button" data-notes-mode="type" data-notes-pfx="${pfx}" class="px-2 py-0.5 rounded font-semibold cursor-pointer text-[var(--muted-foreground)]">Type${rubric.comments ? ' •' : ''}</button>
              </div>
            </div>
            <div id="${pfx}-draw-tools" class="flex items-center gap-1.5">
              <button type="button" title="Ink" data-notes-color="ink" data-notes-pfx="${pfx}" class="pen-dot is-active" style="background:var(--foreground);"></button>
              <button type="button" title="Blue pen" data-notes-color="blue" data-notes-pfx="${pfx}" class="pen-dot" style="background:#2563eb;"></button>
              <button type="button" title="Red pen" data-notes-color="red" data-notes-pfx="${pfx}" class="pen-dot" style="background:#dc2626;"></button>
              <button type="button" data-notes-undo="1" data-notes-round="${roundKey}" data-notes-bout="${escHtml(matchup.id)}" data-notes-side="${sideKey}" data-notes-pfx="${pfx}" class="ml-1 text-[10.5px] text-[var(--muted-foreground)] hover:text-[var(--foreground)] underline cursor-pointer">Undo</button>
              <button type="button" data-notes-clear="1" data-notes-round="${roundKey}" data-notes-bout="${escHtml(matchup.id)}" data-notes-side="${sideKey}" data-notes-pfx="${pfx}" class="text-[10.5px] text-[var(--muted-foreground)] hover:text-[var(--error)] underline cursor-pointer">Clear</button>
            </div>
          </div>
          <div id="${pfx}-draw-pane" class="notes-pad-wrap">
            <canvas id="${pfx}-canvas" class="notes-pad-canvas" data-notes-canvas="1" data-notes-round="${roundKey}" data-notes-bout="${escHtml(matchup.id)}" data-notes-side="${sideKey}" data-notes-pfx="${pfx}" data-pen-color="ink"></canvas>
            <div id="${pfx}-pad-ph" class="notes-pad-placeholder ${rubric.notesStrokes && rubric.notesStrokes.length > 0 ? 'hidden' : ''}">Write here with finger or pen / stylus...</div>
          </div>
          <div id="${pfx}-type-pane" class="hidden">
            <textarea rows="2" placeholder="Type quick mat-side notes (e.g., strong frames & hip pressure; keep elbows tight)..." data-q8020-comment="1" data-q8020-round="${roundKey}" data-q8020-bout="${escHtml(matchup.id)}" data-q8020-side="${sideKey}" class="w-full px-2.5 py-1.5 rounded-lg text-xs leading-snug bg-[var(--card)] text-[var(--foreground)] border border-[var(--border)] resize-y min-h-[48px]">${escHtml(rubric.comments)}</textarea>
          </div>
        </div>
      </div>

      ${postGr1Row}
    </div>`;
}

function resolveNotesInkColor(colorKey) {
  if (colorKey === 'blue') return '#2563eb';
  if (colorKey === 'red') return '#dc2626';
  const fg = getComputedStyle(document.documentElement).getPropertyValue('--foreground').trim();
  return fg || '#0f172a';
}

function redrawNotesCanvas(canvas, strokes = []) {
  if (!canvas) return;
  const rect = canvas.getBoundingClientRect();
  const cssW = Math.max(120, Math.round(rect.width || canvas.clientWidth || 320));
  const cssH = Math.max(80, Math.round(rect.height || canvas.clientHeight || 112));
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  if (canvas.width !== Math.round(cssW * dpr) || canvas.height !== Math.round(cssH * dpr)) {
    canvas.width = Math.round(cssW * dpr);
    canvas.height = Math.round(cssH * dpr);
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cssW, cssH);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  (strokes || []).forEach((st) => {
    if (!st || !Array.isArray(st.pts) || st.pts.length === 0) return;
    ctx.strokeStyle = resolveNotesInkColor(st.color);
    ctx.fillStyle = ctx.strokeStyle;
    ctx.lineWidth = Number(st.width) || 2.2;
    if (st.pts.length === 1) {
      const x = st.pts[0][0] * cssW, y = st.pts[0][1] * cssH;
      ctx.beginPath();
      ctx.arc(x, y, Math.max(1, ctx.lineWidth / 2), 0, Math.PI * 2);
      ctx.fill();
      return;
    }
    ctx.beginPath();
    ctx.moveTo(st.pts[0][0] * cssW, st.pts[0][1] * cssH);
    for (let i = 1; i < st.pts.length - 1; i++) {
      const cx = st.pts[i][0] * cssW, cy = st.pts[i][1] * cssH;
      const nx = st.pts[i + 1][0] * cssW, ny = st.pts[i + 1][1] * cssH;
      ctx.quadraticCurveTo(cx, cy, (cx + nx) / 2, (cy + ny) / 2);
    }
    const last = st.pts[st.pts.length - 1];
    ctx.lineTo(last[0] * cssW, last[1] * cssH);
    ctx.stroke();
  });

  const pfx = canvas.dataset.notesPfx;
  if (pfx) {
    const ph = document.getElementById(`${pfx}-pad-ph`);
    if (ph) ph.classList.toggle('hidden', Boolean(strokes && strokes.length > 0));
  }
}

function hydrateNotesCanvases(container, roundKey) {
  if (!container) return;
  container.querySelectorAll('canvas[data-notes-canvas="1"]').forEach((cv) => {
    const boutId = cv.dataset.notesBout, side = cv.dataset.notesSide;
    const map = getBoutScoresMap(roundKey);
    const rubric = normalizeBoutSide8020(map[boutId]?.[`rubric${side}`]);
    redrawNotesCanvas(cv, rubric.notesStrokes || []);
  });
}

function renderSubPoolPanel(roundKey) {
  const panel = document.getElementById(roundKey === 'gr2' ? 'gr2-sub-pool-panel' : 'gr1-sub-pool-panel');
  if (!panel) return;
  const active = getActiveRosterForRound(roundKey);
  if (active.length === 0) {
    panel.classList.add('hidden');
    panel.innerHTML = '';
    return;
  }
  panel.classList.remove('hidden');

  const isOpen = state.subPoolOpen[roundKey] !== false;
  const selectedId = state.subPoolSelected[roundKey] || null;
  const selectedStu = selectedId ? active.find((s) => s.id === selectedId) : null;
  const divisions = buildAdHocSubstitutionGroups(state[roundKey].matchups, active, {});
  const totalPods = divisions.reduce((sum, d) => sum + (d.pods || []).length, 0);

  const selBanner = selectedStu
    ? `<div class="rounded-lg border border-[var(--link)] bg-[var(--background)] px-3 py-2 flex flex-wrap items-center justify-between gap-2 text-xs">
         <span>Selected <strong>${escHtml(selectedStu.name)}</strong> (${formatWeightShort(selectedStu.weight)} lb &middot; ${formatSexLabel(selectedStu.sex)} &middot; Skill ${Number(selectedStu.ability).toFixed(1)}) &mdash; tap another <strong>${formatSexLabel(selectedStu.sex)}</strong> fighter in the pool to create a quick bout immediately.</span>
         <button type="button" data-subpool-clear-sel="${roundKey}" class="px-2 py-0.5 rounded ui-btn-secondary text-[11px] font-semibold cursor-pointer">Cancel</button>
       </div>`
    : '';

  const podsBody = isOpen
    ? `<div class="space-y-3">
         ${selBanner}
         <div class="grid grid-cols-1 lg:grid-cols-2 gap-3">
           ${divisions.map((div) => `
             <div class="space-y-2">
               <div class="text-[11px] font-bold uppercase tracking-wide text-[var(--muted-foreground)]">${escHtml(div.title)} (${div.pods.length} pool${div.pods.length === 1 ? '' : 's'})</div>
               <div class="space-y-2">
                 ${div.pods.map((pod) => `
                   <div class="rounded-lg border border-[var(--border)] bg-[var(--background)] p-2.5 space-y-2">
                     <div class="flex flex-wrap items-center justify-between gap-1 text-[11px]">
                       <span class="font-bold text-[var(--foreground)]">${escHtml(pod.podLabel)}</span>
                       <span class="font-mono text-[10.5px] text-[var(--muted-foreground)]">${escHtml(pod.weightRange)} &middot; ${escHtml(pod.abilityRange)}</span>
                     </div>
                     <div class="flex flex-wrap gap-1.5">
                       ${pod.fighters.map((f) => {
                         const liveStu = state.roster.find((s) => s.id === f.id) || f;
                         const isSel = selectedId === f.id;
                         const isOppositeSex = Boolean(selectedStu && selectedStu.sex !== liveStu.sex);
                         const boutTxt = f.boutRefs && f.boutRefs.length ? f.boutRefs.join(', ') : 'Open';
                         return `
                           <div class="sub-pool-chip ${isSel ? 'is-selected' : ''} ${isOppositeSex ? 'opacity-45' : ''}">
                             ${renderStudentFlagButton(liveStu)}
                             <button type="button" data-subpool-pick="1" data-subpool-round="${roundKey}" data-subpool-fighter="${escHtml(f.id)}" class="text-left cursor-pointer leading-tight" title="Tap two same-sex fighters to create a quick no-show bout">
                               <div class="font-semibold text-[var(--foreground)]">${escHtml(liveStu.name)}</div>
                               <div class="text-[10px] font-mono text-[var(--muted-foreground)]">${formatWeightShort(liveStu.weight)} lb &middot; ${Number(liveStu.ability).toFixed(1)} &middot; ${escHtml(boutTxt)}</div>
                             </button>
                           </div>`;
                       }).join('')}
                     </div>
                   </div>`).join('')}
               </div>
             </div>`).join('')}
         </div>
       </div>`
    : '';

  panel.innerHTML = `
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div>
        <div class="flex items-center gap-2">
          <h3 class="text-xs sm:text-sm font-bold text-[var(--foreground)]">No-Show Quick Sub Pool (Like Sex, Weight &amp; Ability)</h3>
          <span class="text-[10.5px] font-mono px-2 py-0.5 rounded bg-[var(--secondary)] text-[var(--muted-foreground)] border border-[var(--border)]">${totalPods} pod${totalPods === 1 ? '' : 's'}</span>
        </div>
        <p class="text-[11px] text-[var(--muted-foreground)]">Tap <strong>No-Show / Sub</strong> on any bout card to swap an absent fighter, or tap any <strong>two same-sex fighters</strong> below to add a quick ad-hoc bout. Click flags to mark <strong>Red / Yellow / None</strong>.</p>
      </div>
      <button type="button" data-subpool-toggle="${roundKey}" class="px-2.5 py-1 rounded-md text-xs font-medium ui-btn-secondary cursor-pointer">${isOpen ? 'Hide Pool ▴' : 'Show Pool ▾'}</button>
    </div>
    ${podsBody}`;
}

function replaceNoShowFighterInBout(roundKey, boutId, sideKey, subFighterId) {
  const rnd = state[roundKey];
  const matchup = rnd.matchups.find((m) => m.id === boutId);
  const subStu = state.roster.find((s) => s.id === subFighterId);
  if (!matchup || !subStu) return;
  const oppSide = sideKey === 'A' ? 'B' : 'A';
  const opp = matchup[`fighter${oppSide}`];
  const prev = matchup[`fighter${sideKey}`];
  if (!opp) return;
  if (normalizeSex(opp.sex) !== normalizeSex(subStu.sex)) {
    return showToast('Blocked: Men and women can never be matched across divisions.');
  }
  if (opp.id === subStu.id) {
    return showToast('Blocked: A fighter cannot fight themselves.');
  }

  matchup[`fighter${sideKey}`] = { ...subStu };
  matchup.approved = true;
  matchup.modified = true;

  // Reset only the replaced fighter's side score so the staying opponent's score is preserved
  const scoreMap = getBoutScoresMap(roundKey);
  if (scoreMap[matchup.id]) {
    delete scoreMap[matchup.id][`rubric${sideKey}`];
    delete scoreMap[matchup.id][`score${sideKey}`];
  }

  state.activeSubDrawer = null;
  refreshRoundAudit(roundKey);
  saveState();
  if (roundKey === 'gr2') renderGr2ScoresPanel();
  else renderScoresPanel();
  showToast(`Replaced no-show ${prev ? prev.name : ''} with ${subStu.name} in ${rnd.label} Fight #${matchup.matchNumber}.`);
}

function createQuickAdHocBoutFromPool(roundKey, fighterAId, fighterBId) {
  const stuA = state.roster.find((s) => s.id === fighterAId);
  const stuB = state.roster.find((s) => s.id === fighterBId);
  if (!stuA || !stuB || stuA.id === stuB.id) return;
  if (normalizeSex(stuA.sex) !== normalizeSex(stuB.sex)) {
    state.subPoolSelected[roundKey] = null;
    renderSubPoolPanel(roundKey);
    return showToast('Blocked: Men and women can never be matched across divisions.');
  }

  const rnd = state[roundKey];
  const gr2Ctx = roundKey === 'gr2' ? getGr1Context() : null;
  const newNum = rnd.matchups.length + 1;
  const newId = `${roundKey}_adhoc_${Date.now()}_${stuA.id}_${stuB.id}`;
  const evaluation = evaluateMatchup(stuA, stuB, state.profile, state.learning, gr2Ctx);
  rnd.matchups.push({
    matchNumber: newNum,
    id: newId,
    sex: stuA.sex,
    fighterA: { ...stuA },
    fighterB: { ...stuB },
    approved: true,
    modified: true,
    adHocSub: true,
    evaluation,
  });

  state.subPoolSelected[roundKey] = null;
  refreshRoundAudit(roundKey);
  saveState();
  if (roundKey === 'gr2') renderGr2ScoresPanel();
  else renderScoresPanel();
  showToast(`Added quick no-show bout: ${rnd.label} Fight #${newNum} (${stuA.name} vs ${stuB.name}).`);

  requestAnimationFrame(() => {
    const newEl = document.getElementById(`bout-card-${roundKey}-${newId}-A`);
    if (newEl) newEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
  });
}

function renderOfficialGr1Table() {
  const ctx = getGr1Context(), active = getActiveRosterForRound('gr1');
  const officialTbody = document.getElementById('scores-official-tbody');
  if (!officialTbody) return;
  const sortedRoster = active.slice().sort((a, b) => (a.sex === b.sex ? (ctx.officialScores[b.id] ?? -1) - (ctx.officialScores[a.id] ?? -1) : a.sex === 'M' ? -1 : 1));
  officialTbody.innerHTML = sortedRoster.map((s) => {
    const allScores = ctx.allBoutScoresByAthlete[s.id] || [], offScore = ctx.officialScores[s.id], isDf = ctx.priorDoubleFighterIds.has(s.id);
    const abilityOpts = [1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5].map((v) => `<option value="${v}" ${Number(s.ability) === v ? 'selected' : ''}>${v.toFixed(1)}</option>`).join('');
    const preNote = s.preGr1Ability !== undefined && Number(s.preGr1Ability) !== Number(s.ability)
      ? `<span class="ml-1 text-[10px] font-mono text-[var(--link)]">(was ${Number(s.preGr1Ability).toFixed(1)})</span>`
      : '';
    return `<tr><td class="py-2 px-3 font-medium text-[var(--foreground)]"><div class="flex items-center gap-1.5">${renderStudentFlagButton(s)}<span>${escHtml(s.name)}</span>${isDf ? '<span class="ml-1 text-[11px] px-1.5 py-0.5 rounded bg-[var(--secondary)]">2&times;</span>' : ''}${s.crossSectionGuest ? `<span class="ml-1 text-[10px] px-1.5 py-0.5 rounded bg-[var(--secondary)] border border-[var(--border)]">Guest${s.guestSection ? ` · ${escHtml(s.guestSection)}` : ''}</span>` : ''}</div></td><td class="py-2 px-3">${s.sex}</td><td class="py-2 px-3 font-mono">${formatWeight(s.weight)}</td><td class="py-2 px-3 whitespace-nowrap"><select data-post-gr1-ability="${escHtml(s.id)}" class="px-1.5 py-0.5 rounded text-xs font-mono bg-[var(--background)] text-[var(--foreground)] border border-[var(--border)] cursor-pointer">${abilityOpts}</select>${preNote}</td><td class="py-2 px-3 font-mono text-[var(--muted-foreground)]">${allScores.length ? allScores.join(', ') : '—'}</td><td class="py-2 px-3 font-mono font-bold text-[var(--foreground)]">${offScore !== undefined ? offScore : '—'}</td><td class="py-2 px-3 font-mono font-bold">${getAcademicLetterGrade(offScore)}</td></tr>`;
  }).join('');
}

function renderScoresPanel() {
  updateHeaderCounts();
  updateGr1ScoresSummaryOnly();
  renderSubPoolPanel('gr1');
  const container = document.getElementById('scores-bouts-container'), officialPanel = document.getElementById('scores-official-panel');
  const postActions = document.getElementById('gr1-post-score-actions');

  if (state.gr1.matchups.length === 0) {
    container.innerHTML = `<div class="ui-surface py-10 text-center text-xs text-[var(--muted-foreground)]">Build GR 1 matchups first (or select two fighters from the Quick Sub Pool above).</div>`;
    officialPanel.classList.add('hidden');
    if (postActions) postActions.classList.add('hidden');
    return;
  }

  container.innerHTML = state.gr1.matchups.map((m) => {
    const boutNotes = (state.gr1BoutScores[m.id] && state.gr1BoutScores[m.id].boutNotes) || '';
    return `
    <div class="bg-[var(--card)] border border-[var(--border)] rounded-xl p-3.5 space-y-3">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex items-center gap-2">
          <span class="text-xs font-bold font-mono px-2.5 py-0.5 rounded bg-[var(--secondary)] text-[var(--secondary-foreground)] border border-[var(--border)]">GR 1 FIGHT #${m.matchNumber}</span>
          <span class="text-xs text-[var(--muted-foreground)]">${formatDivisionLabel(m.sex)}</span>
          ${m.adHocSub ? `<span class="text-[10.5px] font-semibold px-2 py-0.5 rounded bg-[var(--secondary)] text-[var(--link)] border border-[var(--border)]">Quick Sub Bout</span>` : ''}
        </div>
        ${m.doubleFighterId ? `<span class="text-xs font-medium text-[var(--muted-foreground)]">${m.doubleSlot === 'first' ? 'First Bout' : 'Last Bout'} of double-fighter</span>` : ''}
      </div>
      <div class="grid grid-cols-1 xl:grid-cols-2 gap-3.5">
        ${renderBout8020FighterCard('gr1', m, m.fighterA, m.fighterB, 'A', 'B', null)}
        ${renderBout8020FighterCard('gr1', m, m.fighterB, m.fighterA, 'B', 'A', null)}
      </div>
      <div class="flex flex-col sm:flex-row sm:items-center gap-2 pt-2 border-t border-[var(--border)]">
        <label class="text-[11px] font-semibold text-[var(--muted-foreground)] whitespace-nowrap">Bout #${m.matchNumber} Notes:</label>
        <input type="text" value="${escHtml(boutNotes)}" placeholder="Optional mat-side bout note (e.g., Mat 2, stoppage time, injury/ROE check)..." data-q8020-bout-notes="1" data-q8020-round="gr1" data-q8020-bout="${escHtml(m.id)}" class="flex-1 px-2.5 py-1.5 rounded-lg text-xs bg-[var(--background)] text-[var(--foreground)] border border-[var(--border)]" />
      </div>
    </div>`;
  }).join('');

  officialPanel.classList.remove('hidden');
  if (postActions) postActions.classList.remove('hidden');
  renderOfficialGr1Table();
  requestAnimationFrame(() => hydrateNotesCanvases(container, 'gr1'));
}

function buildPe315FighterTable(fighter, sideClass, colorLabel, isGr2, gr1ScoreVal, doubleNote = '', filledData = null) {
  const nameVal = fighter ? escHtml(fighter.name) : '', weightVal = fighter ? formatWeightShort(fighter.weight) : '';
  const isM = fighter && fighter.sex === 'M', isF = fighter && fighter.sex === 'F';
  const hasFilled = Boolean(filledData && filledData.hasData);
  const rubric = (filledData && filledData.rubric) || null;

  const wtDisplay = isGr2
    ? `<span class="pe315-hdr-sub-center hdr-lbl">${weightVal ? `${weightVal} lb` : 'Weight'}</span><span style="display:block;font-size:9px;font-weight:800;margin-top:3px;">GR1: ${gr1ScoreVal !== null && gr1ScoreVal !== undefined ? escHtml(String(gr1ScoreVal)) : '__'}</span>`
    : `<span class="pe315-hdr-sub-center hdr-lbl">Weight</span><span class="pe315-weight-val" style="font-size:10px;">${weightVal}${fighter && state.sheetShowAbility ? ` (${fighter.ability.toFixed(1)})` : ''}</span>`;

  const subRows = [
    { key: 'armbar',    label: 'Armbar',    advKey: 'sweep',     advLbl: 'Sweep',     posKey: 'sideMt',   posLbl: 'Side Mt' },
    { key: 'americana', label: 'Americana', advKey: 'pass',      advLbl: 'Pass',      posKey: 'kneeMt',   posLbl: 'Knee Mt' },
    { key: 'kimura',    label: 'Kimura',    advKey: 'escapeRev', advLbl: 'Esc/Rev',   posKey: 'frontMt',  posLbl: 'Front Mt' },
    { key: 'choke',     label: 'Choke',     advKey: 'takeBack',  advLbl: 'Take Back', posKey: 'rearFig4', posLbl: 'Rear/Fig4' },
  ];
  const subCols = ['guard', 'sideMt', 'frontMt', 'kneeRear'];

  const quantRowsHtml = subRows.map((sr) => {
    const subTds = subCols.map((ck) => {
      const v = hasFilled && rubric?.quant?.submissions ? (rubric.quant.submissions[`${sr.key}_${ck}`] || '') : '';
      const formatted = v ? Array.from(String(v)).map((ch) => (ch === '+' ? '<span class="pe315-plus-big">+</span>' : escHtml(ch))).join('') : '';
      return `<td style="font-weight:800;color:#1d4ed8;">${formatted}</td>`;
    }).join('');
    const advVal = hasFilled && rubric?.quant?.advancements ? (rubric.quant.advancements[sr.advKey] || '') : '';
    const posVal = hasFilled && rubric?.quant?.positions ? (rubric.quant.positions[sr.posKey] || '') : '';
    return `<tr class="pe315-row-std"><td class="strip-light">${sr.label}</td>${subTds}<td><div class="pe315-8020-subcell"><span style="font-weight:700;font-size:8px;">${sr.advLbl}</span><span class="pe315-8020-subval">${escHtml(advVal)}</span></div></td><td><div class="pe315-8020-subcell"><span style="font-weight:700;font-size:8px;">${sr.posLbl}</span><span class="pe315-8020-subval">${escHtml(posVal)}</span></div></td></tr>`;
  }).join('');

  const qualRowsHtml = QUALITATIVE_DIMENSIONS.map((dim, idx) => {
    const code = hasFilled && rubric?.qual ? (rubric.qual[dim.key] || '') : '';
    const pts = code ? getTierPoints(code) : null;
    return `<tr class="pe315-row-std" style="${idx % 2 === 1 ? 'background:#f8fafc;' : ''}"><td colspan="5" style="text-align:left;padding-left:4px;font-weight:700;font-size:8.5px;">${escHtml(dim.shortLabel)}</td><td style="font-weight:800;color:#1d4ed8;">${escHtml(code)}</td><td style="font-weight:700;font-size:8.5px;">${pts !== null ? `${fmt8020Num(pts)} / 16` : '<span style="color:#64748b;">/ 16</span>'}</td></tr>`;
  }).join('');

  const quantLabel = hasFilled && filledData.quant !== null && filledData.quant !== undefined ? `Quant (20): ${fmt8020Num(filledData.quant)}/20` : 'Quant (20): ___ /20';
  const qualLabel = hasFilled && filledData.qual !== null && filledData.qual !== undefined ? `Qual: ${fmt8020Num(filledData.qual)}/80` : 'Qual (80)';
  const roeDisp = hasFilled && filledData.roeAdj !== undefined && filledData.roeAdj !== null ? String(filledData.roeAdj) : '0';
  const commentTxt = hasFilled && rubric?.comments ? rubric.comments.trim() : '';
  const inkStrokes = hasFilled && Array.isArray(rubric?.notesStrokes) ? rubric.notesStrokes : [];
  const inkSvgHtml = inkStrokes.length > 0
    ? (() => {
        const cMap = { ink: '#0f172a', blue: '#1d4ed8', red: '#dc2626' };
        const paths = inkStrokes.map((st) => {
          if (!st?.pts?.length) return '';
          const d = st.pts.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${(x * 200).toFixed(1)} ${(y * 44).toFixed(1)}`).join(' ');
          return `<path d="${d}" fill="none" stroke="${cMap[st.color] || '#0f172a'}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />`;
        }).join('');
        return `<svg viewBox="0 0 200 44" preserveAspectRatio="none" style="display:block;width:100%;height:26px;margin-top:2px;">${paths}</svg>`;
      })()
    : '';

  return `
    <table class="pe315-fighter-table ${sideClass}">
      <colgroup><col style="width:15.5%" /><col style="width:11.5%" /><col style="width:11.5%" /><col style="width:11.5%" /><col style="width:12.5%" /><col style="width:19%" /><col style="width:18.5%" /></colgroup>
      <tbody>
        <tr>
          <td colspan="3" class="pe315-hdr-cell" style="height:31px;"><span class="pe315-hdr-sub hdr-lbl">Name (${colorLabel})</span><span class="pe315-fighter-name" style="font-size:11px;margin-top:2px;">${nameVal}</span></td>
          <td class="pe315-hdr-cell" style="height:31px;vertical-align:middle !important;"><div class="pe315-sex-stack hdr-lbl"><span class="pe315-sex-opt ${isM ? 'is-circled' : ''}">M</span><span class="pe315-sex-opt ${isF ? 'is-circled' : ''}">F</span></div></td>
          <td class="pe315-hdr-cell" style="height:31px;">${wtDisplay}</td>
          <td class="pe315-hdr-cell strip-light" style="height:31px;"><span class="pe315-hdr-sub-center hdr-lbl">TOTAL</span><span style="display:block;font-size:12px;font-weight:800;margin-top:2px;">${hasFilled && filledData.total !== null && filledData.total !== undefined ? escHtml(fmt8020Num(filledData.total)) : ''}</span></td>
          <td class="pe315-hdr-cell strip-light" style="height:31px;"><span class="pe315-hdr-sub-center hdr-lbl">GRADE</span><span style="display:block;font-size:12px;font-weight:800;color:#1d4ed8;margin-top:2px;">${hasFilled && filledData.grade ? escHtml(filledData.grade) : ''}</span></td>
        </tr>
        <tr class="pe315-row-banner"><td colspan="5" class="banner-dark" style="font-size:8px;">QUANTITATIVE (MAX 20 PTS): &nbsp;/ = 5 pts &nbsp;&nbsp;+ = 10 pts</td><td colspan="2" class="label-mid" style="font-size:8px;">${escHtml(quantLabel)}</td></tr>
        <tr class="pe315-row-std"><td class="strip-light" style="font-size:8px;font-weight:800;">SUBS</td><td class="label-mid" style="font-size:8px;">Guard</td><td class="label-mid" style="font-size:8px;">Side Mt</td><td class="label-mid" style="font-size:8px;">Front Mt</td><td class="label-mid" style="font-size:8px;">Knee/Rear</td><td class="label-mid" style="font-size:8px;">ADVANCEMENT</td><td class="label-mid" style="font-size:8px;">POSITION</td></tr>
        ${quantRowsHtml}
        <tr class="pe315-row-banner"><td colspan="5" class="banner-dark" style="font-size:8px;">QUALITATIVE RUBRIC (MAX 80 PTS &mdash; 5 &times; 16 +/-)</td><td class="label-mid" style="font-size:8px;">Tier (+/-)</td><td class="label-mid" style="font-size:8px;">${escHtml(qualLabel)}</td></tr>
        ${qualRowsHtml}
        <tr class="pe315-row-std" style="background:#fef2f2;"><td colspan="5" style="text-align:left;padding-left:4px;font-size:8px;font-weight:700;color:#991b1b;">ROE / Safety / Bearing Deduction (0 or negative):</td><td style="background:#fee2e2;font-size:8px;font-weight:700;color:#991b1b;">ROE Adj</td><td style="font-weight:800;font-size:8.5px;color:${Number(roeDisp) < 0 ? '#dc2626' : '#0f172a'};">${escHtml(roeDisp)}</td></tr>
        <tr><td colspan="7" class="pe315-comments-cell" style="height:36px;"><span style="text-decoration:underline;font-weight:700;">Sustain / Improve Comments:</span>${doubleNote ? `<span class="pe315-double-note">${escHtml(doubleNote)}</span>` : ''}${commentTxt ? `<span style="display:block;font-size:8px;color:#0f172a;margin-top:2px;white-space:pre-wrap;">${escHtml(commentTxt)}</span>` : ''}${inkSvgHtml}</td></tr>
      </tbody>
    </table>`;
}

function buildGradeScaleTable() {
  const rows = ACADEMIC_GRADE_SCALE.map((r) => [r.range, r.grade]);
  return `
    <div class="pe315-8020-key">
      <table class="pe315-grade-scale" style="width:100%;">
        <thead><tr><th colspan="2">Grade Scale</th></tr></thead>
        <tbody>${rows.map(([r, g]) => `<tr><td>${r}</td><td>${g}</td></tr>`).join('')}</tbody>
      </table>
      <div class="pe315-8020-key-box">
        <div class="pe315-8020-key-hdr">80/20 KEY</div>
        <div style="padding:2px 3px;">
          <div><strong>Quant: 20 max</strong></div>
          <div>/ = 5 &nbsp; + = 10</div>
          <div><strong>Qual: 5 &times; 16</strong></div>
          <div>A=16 &nbsp; A-=15</div>
          <div>B+=14 B=13.5</div>
          <div>B-=13 C+=12</div>
          <div>C=11.5 C-=11</div>
          <div>D=9.5 &nbsp; F=4</div>
        </div>
      </div>
    </div>`;
}

function buildPe315BoutBlock(matchup, grLabel, isGr2, gr1Scores, boutScoreEntry = null) {
  const fightNum = matchup ? String(matchup.matchNumber) : '', fighterA = matchup ? matchup.fighterA : null, fighterB = matchup ? matchup.fighterB : null;
  const scA = isGr2 && fighterA && gr1Scores ? gr1Scores[fighterA.id] : null, scB = isGr2 && fighterB && gr1Scores ? gr1Scores[fighterB.id] : null;
  const buildNote = (fighter, isDouble) => {
    const parts = [];
    if (isDouble) parts.push(`2x FIGHT (${matchup.doubleSlot === 'first' ? 'FIRST BOUT' : 'LAST BOUT'}) — Keeps highest score`);
    if (fighter && fighter.crossSectionGuest) parts.push(`CROSS-SECTION GUEST${fighter.guestSection ? ` (Home Sec: ${fighter.guestSection})` : ''}`);
    return parts.join(' | ');
  };
  const noteA = matchup ? buildNote(fighterA, Boolean(matchup.doubleFighterId && fighterA && fighterA.id === matchup.doubleFighterId)) : '';
  const noteB = matchup ? buildNote(fighterB, Boolean(matchup.doubleFighterId && fighterB && fighterB.id === matchup.doubleFighterId)) : '';

  const extractSide = (entry, suffix) => {
    if (!entry) return null;
    const total = entry[`score${suffix}`];
    const rubric = entry[`rubric${suffix}`] || null;
    const hasData = (total !== null && total !== undefined && total !== '') || Boolean(rubric);
    if (!hasData) return null;
    return { hasData: true, total, quant: entry[`quant${suffix}`], qual: entry[`qual${suffix}`], roeAdj: entry[`roe${suffix}`] ?? 0, grade: entry[`grade${suffix}`], rubric };
  };

  return `<div class="pe315-bout-row"><div class="pe315-left-rail"><div class="pe315-fight-num-box"><div class="pe315-fight-num-label">FIGHT<br/>#</div><div class="pe315-fight-num-val">${escHtml(fightNum)}</div></div><div class="pe315-vertical-gr">${escHtml(grLabel)}</div></div><div class="pe315-main-grid">${buildPe315FighterTable(fighterA, 'side-blue', 'BLUE', isGr2, scA, noteA, extractSide(boutScoreEntry, 'A'))}<div class="pe315-vs-col">VS</div>${buildPe315FighterTable(fighterB, 'side-gray', 'GRAY', isGr2, scB, noteB, extractSide(boutScoreEntry, 'B'))}</div>${buildGradeScaleTable()}</div>`;
}

function formatDisplayDate(iso) {
  if (!iso) return '';
  const parts = iso.split('-'); if (parts.length !== 3) return iso;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${Number(parts[2])} ${months[Number(parts[1]) - 1] || parts[1]} ${parts[0]}`;
}

function buildAdHocPodsPagesMarkup(divisions, crossSectionFlags, meta) {
  const podItems = [];
  (divisions || []).forEach((div) => (div.pods || []).forEach((pod) => podItems.push(pod)));
  if (podItems.length === 0) return [];

  const pages = [];
  const PODS_PER_PAGE = 6;
  for (let start = 0; start < podItems.length; start += PODS_PER_PAGE) {
    const slice = podItems.slice(start, start + PODS_PER_PAGE);
    const isLast = start + PODS_PER_PAGE >= podItems.length;
    const pageNum = meta.startPageNum + Math.floor(start / PODS_PER_PAGE);
    const cardsHtml = slice.map((pod) => {
      const cls = pod.sex === 'M' ? 'is-men' : 'is-women';
      const rowsHtml = pod.fighters.map((f) => {
        const guestTag = f.isGuest ? (f.guestSection ? ` [Guest ${escHtml(f.guestSection)}]` : ' [Guest]') : '';
        const tag = `${f.isDouble ? ' [2x]' : ''}${guestTag}${f.needsOtherSection ? ' [Other Sec]' : ''}`;
        return `<tr class="${f.needsOtherSection ? 'is-flagged' : ''}"><td>${escHtml(f.name)}${tag}</td><td style="font-family:monospace;">${formatWeightShort(f.weight)} lb</td><td style="font-family:monospace;font-weight:700;">${Number(f.ability).toFixed(1)}</td><td style="font-family:monospace;font-size:8.5px;">${escHtml((f.boutRefs || []).join(', '))}</td><td style="width:78px;"><span class="pe315-adhoc-note-box"></span></td></tr>`;
      }).join('');
      return `
        <div class="pe315-adhoc-card">
          <div class="pe315-adhoc-hdr ${cls}"><span>${escHtml(pod.podLabel)} (${pod.fighters.length})</span><span class="pe315-adhoc-hdr-meta">${escHtml(pod.weightRange)} &middot; ${escHtml(pod.abilityRange)}</span></div>
          <table class="pe315-adhoc-table ${cls}">
            <thead><tr><th>Fighter</th><th>Weight</th><th>Skill</th><th>Assigned Fight</th><th>No-Show / Swap</th></tr></thead>
            <tbody>${rowsHtml}</tbody>
          </table>
        </div>`;
    }).join('');

    const alertHtml = isLast && crossSectionFlags.length > 0
      ? `<div class="pe315-adhoc-alert"><strong>FIND ANOTHER BOUT IN ANOTHER SECTION (No Appropriate In-Section Match):</strong> ${escHtml(crossSectionFlags.map((cf) => `${cf.athlete.name} (${cf.athlete.sex}, ${formatWeightShort(cf.athlete.weight)} lbs, Skill ${Number(cf.athlete.ability).toFixed(1)} — ${cf.reasons.join('/')})`).join('  |  '))}</div>`
      : '';

    pages.push(`
      <section class="pe315-page">
        <div class="pe315-header">
          <div class="pe315-course" style="font-size:16px;">${meta.course} &mdash; AD-HOC SWAP PODS</div>
          <div class="pe315-meta">
            <span class="pe315-meta-field">INSTRUCTOR:<span class="pe315-meta-val" style="min-width:105px;">${meta.instructor}</span></span>
            <span class="pe315-meta-field">SECTION:<span class="pe315-meta-val" style="min-width:55px;">${meta.section}</span></span>
            <span class="pe315-meta-field">GO:<span class="pe315-meta-val" style="min-width:40px;">${meta.goVal}</span></span>
            <span class="pe315-meta-field">DATE:<span class="pe315-meta-val" style="min-width:80px;">${meta.dateStr}</span></span>
          </div>
          <div class="pe315-gr-big" style="font-size:22px;">${escHtml(meta.grLabel)}</div>
        </div>
        <div class="pe315-adhoc-sub">Grouped by Sex, Weight &amp; Ability for fast mat-side substitutions when a student does not show up. Strictly keep swaps within the same sex.</div>
        <div class="pe315-adhoc-grid">${cardsHtml}</div>
        ${alertHtml}
        <div class="pe315-footer-bottom" style="margin-top:8px;"><span style="width:140px;font-weight:700;font-size:8.5px;color:#475569;">NO-SHOW BACKUP SHEET</span><span style="font-weight:700;">Page ${pageNum} (Ad-Hoc Pods)</span><span style="width:140px;text-align:right;font-style:italic;font-size:8.5px;">PE 315 Mat-Side Reference</span></div>
      </section>`);
  }
  return pages;
}

function getSheetAdHocContext(matchups, roundKey) {
  const rnd = state[roundKey];
  const crossSectionFlags = rnd.audit.crossSectionFlags || [];
  const crossSectionIds = new Set(crossSectionFlags.map((cf) => cf.athlete.id));
  const adHocGroups = state.sheetIncludeAdHoc
    ? buildAdHocSubstitutionGroups(matchups, getActiveRosterForRound(roundKey), { filterSex: rnd.sheetFilter, crossSectionIds })
    : [];
  return { adHocGroups, crossSectionFlags };
}

function buildPe315PagesMarkup(matchups, roundKey, opts = {}) {
  const rnd = state[roundKey], isGr2 = roundKey === 'gr2', gr1Scores = isGr2 ? getGr1Context().officialScores : null;
  const course = escHtml(state.sheetCourse || 'PE 315'), grLabel = rnd.sheetGr || (isGr2 ? 'GR 2' : 'GR 1');
  const instructor = escHtml(state.sheetInstructor || ''), section = escHtml(state.sheetSection || ''), goVal = escHtml(rnd.sheetGo || ''), dateStr = escHtml(formatDisplayDate(rnd.sheetDate));
  const includeScores = opts.forceIncludeScores !== undefined ? Boolean(opts.forceIncludeScores) : Boolean(state.sheetIncludeScores);
  const boutScores = includeScores ? getBoutScoresMap(roundKey) : null;

  const buildSheetPage = (b1, b2, pageNum, isBlank = false) => {
    const sc1 = b1 && boutScores ? (boutScores[b1.id] || null) : null;
    const sc2 = b2 && boutScores ? (boutScores[b2.id] || null) : null;
    return `
    <section class="pe315-page ${isGr2 ? 'is-gr2' : ''}">
      <div class="pe315-header"><div class="pe315-course">${course}</div><div class="pe315-meta"><span class="pe315-meta-field">INSTRUCTOR:<span class="pe315-meta-val" style="min-width:110px;">${instructor}</span></span><span class="pe315-meta-field">SECTION:<span class="pe315-meta-val" style="min-width:60px;">${section}</span></span><span class="pe315-meta-field">GO:<span class="pe315-meta-val" style="min-width:44px;">${goVal}</span></span><span class="pe315-meta-field">DATE:<span class="pe315-meta-val" style="min-width:85px;">${dateStr}</span></span></div><div class="pe315-gr-big" style="font-size:21px;">${escHtml(grLabel)} (80/20)</div></div>
      ${buildPe315BoutBlock(b1, grLabel, isGr2, gr1Scores, sc1)}
      ${buildPe315BoutBlock(b2, grLabel, isGr2, gr1Scores, sc2)}
      <div class="pe315-footer-warning">*FAILURE TO MEET THE INTENT OF THE GR, COMPLY W/ ROEs, COMPLY W/ INSTRUCTOR DIRECTIONS, &amp;/OR LOSS OF BEARING MAY<br/>RESULT IN A GRADE DEDUCTION &amp;/OR FAILING GRADE FOR THE GR &amp;/OR COURSE*</div>
      <div class="pe315-footer-bottom"><span style="width:210px;font-weight:700;font-size:8px;color:#475569;">${isBlank ? 'BLANK AD-HOC BOUT SHEET (HAND-WRITTEN)' : ''}</span><span style="font-weight:700;">Page ${pageNum}</span><span style="width:210px;text-align:right;font-style:italic;font-size:8.5px;">PE 315 80/20 (+/-) Gradesheet v6</span></div>
    </section>`;
  };

  const pages = [];
  for (let i = 0; i < matchups.length; i += 2) {
    pages.push(buildSheetPage(matchups[i], matchups[i + 1] || null, pages.length + 1, false));
  }
  const blankCount = opts.includeBlankPages === false ? 0 : Math.max(0, Number(state.sheetBlankPages) || 0);
  for (let b = 0; b < blankCount; b++) {
    pages.push(buildSheetPage(null, null, pages.length + 1, true));
  }
  if (opts.includeAdHoc !== false) {
    const { adHocGroups, crossSectionFlags } = getSheetAdHocContext(matchups, roundKey);
    if (adHocGroups.length > 0) {
      pages.push(...buildAdHocPodsPagesMarkup(adHocGroups, crossSectionFlags, {
        course, grLabel, instructor, section, goVal, dateStr, startPageNum: pages.length + 1,
      }));
    }
  }
  return pages.join('');
}

function getApprovedSheetMatchups(roundKey) {
  const rnd = state[roundKey];
  return rnd.matchups.filter((m) => m.approved && (rnd.sheetFilter === 'ALL' || m.sex === rnd.sheetFilter));
}

function renderSheetsPanel() {
  const rKey = currentRoundKey(), rnd = state[rKey], isGr2 = rKey === 'gr2';
  document.getElementById('sheet-course').value = state.sheetCourse; document.getElementById('sheet-gr').value = rnd.sheetGr;
  document.getElementById('sheet-instructor').value = state.sheetInstructor; document.getElementById('sheet-section').value = state.sheetSection;
  document.getElementById('sheet-go').value = rnd.sheetGo; document.getElementById('sheet-date').value = rnd.sheetDate;
  document.getElementById('sheet-filter').value = rnd.sheetFilter; document.getElementById('sheet-show-ability').checked = state.sheetShowAbility;
  document.getElementById('sheet-include-adhoc').checked = state.sheetIncludeAdHoc !== false;
  const incScoresEl = document.getElementById('sheet-include-scores');
  if (incScoresEl) incScoresEl.checked = Boolean(state.sheetIncludeScores);
  document.getElementById('sheet-blank-pages').value = String(state.sheetBlankPages !== undefined ? state.sheetBlankPages : 2);
  document.getElementById('sheet-ability-toggle-wrap').classList.toggle('hidden', isGr2);
  const enterScoresBtn = document.getElementById('btn-go-enter-scores');
  enterScoresBtn.classList.remove('hidden');
  enterScoresBtn.textContent = isGr2 ? 'Enter GR 2 Scores →' : 'Enter GR 1 Scores →';

  const gateBlocked = document.getElementById('sheets-gate-blocked'), gateMsg = document.getElementById('sheets-gate-message');
  const partialBanner = document.getElementById('sheets-partial-banner'), controlsCard = document.getElementById('sheets-controls-card');
  const preview = document.getElementById('sheets-preview-container'), printContainer = document.getElementById('print-only-container');
  const totalApproved = rnd.matchups.filter((m) => m.approved).length, unapprovedCount = rnd.matchups.length - totalApproved;

  if (totalApproved === 0) {
    gateBlocked.classList.remove('hidden'); partialBanner.classList.add('hidden'); controlsCard.classList.add('hidden');
    preview.innerHTML = ''; printContainer.innerHTML = '';
    document.getElementById('sheets-gate-title').textContent = `Review & Approve ${rnd.label} Matchups Before Printing`;
    gateMsg.textContent = rnd.matchups.length === 0 ? `Build ${rnd.label} matchups first.` : `${rnd.matchups.length} ${rnd.label} matchup(s) pending approval (${rnd.audit.actionableCount} flagged).`;
    return;
  }
  gateBlocked.classList.add('hidden'); controlsCard.classList.remove('hidden');
  if (unapprovedCount > 0) { partialBanner.classList.remove('hidden'); document.getElementById('sheets-partial-text').textContent = `Showing ${totalApproved} approved ${rnd.label} bout(s). ${unapprovedCount} unapproved bout(s) held back.`; }
  else partialBanner.classList.add('hidden');
  const list = getApprovedSheetMatchups(rKey);
  const boutPages = Math.ceil(list.length / 2);
  const blankPages = Math.max(0, Number(state.sheetBlankPages) || 0);
  const { adHocGroups } = getSheetAdHocContext(list, rKey);
  const podCount = adHocGroups.reduce((s, d) => s + (d.pods || []).length, 0);
  const adHocPages = podCount > 0 ? Math.ceil(podCount / 6) : 0;
  const pageBits = [`${boutPages} bout`];
  if (blankPages > 0) pageBits.push(`${blankPages} blank`);
  if (adHocPages > 0) pageBits.push(`${adHocPages} Ad-Hoc Pods`);
  document.getElementById('sheets-page-count').textContent = `${list.length} bout(s) → ${boutPages + blankPages + adHocPages} page(s) (${pageBits.join(' + ')})`;
  if (list.length === 0) { preview.innerHTML = `<div class="bg-[var(--card)] border border-[var(--border)] rounded-xl py-8 text-center text-xs text-[var(--muted-foreground)]">No approved matchups in this division filter.</div>`; printContainer.innerHTML = ''; return; }
  const markup = buildPe315PagesMarkup(list, rKey);
  preview.innerHTML = markup; printContainer.innerHTML = markup;
}

function downloadSheetsPdf() {
  const rKey = currentRoundKey(), rnd = state[rKey], isGr2 = rKey === 'gr2', list = getApprovedSheetMatchups(rKey);
  if (list.length === 0) return showToast(`Approve at least one ${rnd.label} matchup first.`);
  const gr1Scores = isGr2 ? getGr1Context().officialScores : null;
  const { adHocGroups, crossSectionFlags } = getSheetAdHocContext(list, rKey);
  const blankPages = Math.max(0, Number(state.sheetBlankPages) || 0);
  const pdfBytes = buildPe315SheetsPdf(list, {
    isGr2,
    course: state.sheetCourse || 'PE 315',
    grLabel: rnd.sheetGr || (isGr2 ? 'GR 2' : 'GR 1'),
    instructor: state.sheetInstructor || '',
    section: state.sheetSection || '',
    goVal: rnd.sheetGo || '',
    dateStr: formatDisplayDate(rnd.sheetDate),
    gr1Scores,
    showAbility: state.sheetShowAbility,
    boutScores: getBoutScoresMap(rKey),
    includeFilledScores: Boolean(state.sheetIncludeScores),
    blankPages,
    adHocGroups,
    crossSectionFlags,
  });
  const blob = new Blob([pdfBytes], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const slug = (s) => String(s || '').trim().replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');
  const parts = [slug(state.sheetCourse || 'PE315'), slug(rnd.sheetGr || rKey), slug(state.context?.year), slug(rnd.sheetGo ? `Go${rnd.sheetGo}` : ''), slug(state.sheetSection)].filter(Boolean);
  a.href = url;
  a.download = `${parts.join('-')}-8020-sheets.pdf`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  const totalPages = Math.ceil(list.length / 2) + blankPages + (adHocGroups.length > 0 ? 1 : 0);
  showToast(`Downloaded print-ready ${rnd.sheetGr} 80/20 landscape PDF (${totalPages} page${totalPages === 1 ? '' : 's'}, incl. ${blankPages} blank${adHocGroups.length > 0 ? ' + Ad-Hoc Pods' : ''}).`);
}

function exportScoredRoundPdf(roundKey) {
  const rnd = state[roundKey], isGr2 = roundKey === 'gr2', list = rnd.matchups || [];
  if (list.length === 0) return showToast(`Build ${rnd.label} matchups before exporting scored PDF.`);
  const gr1Scores = isGr2 ? getGr1Context().officialScores : null;
  const pdfBytes = buildPe315SheetsPdf(list, {
    isGr2,
    course: state.sheetCourse || 'PE 315',
    grLabel: rnd.sheetGr || (isGr2 ? 'GR 2' : 'GR 1'),
    instructor: state.sheetInstructor || '',
    section: state.sheetSection || '',
    goVal: rnd.sheetGo || '',
    dateStr: formatDisplayDate(rnd.sheetDate),
    gr1Scores,
    showAbility: state.sheetShowAbility,
    boutScores: getBoutScoresMap(roundKey),
    includeFilledScores: true,
    blankPages: 0,
    adHocGroups: [],
    crossSectionFlags: [],
  });
  const blob = new Blob([pdfBytes], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const slug = (s) => String(s || '').trim().replace(/[^a-zA-Z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');
  const parts = [slug(state.sheetCourse || 'PE315'), slug(rnd.sheetGr || roundKey), slug(state.context?.year), slug(rnd.sheetGo ? `Go${rnd.sheetGo}` : ''), slug(state.sheetSection), 'SCORED'].filter(Boolean);
  a.href = url;
  a.download = `${parts.join('-')}-8020.pdf`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
  const pages = Math.ceil(list.length / 2);
  showToast(`Exported scored ${rnd.label} 80/20 PDF (${pages} page${pages === 1 ? '' : 's'}, ${list.length} bout${list.length === 1 ? '' : 's'} with scores & handwritten notes).`);
}

function printScoredRoundSheets(roundKey) {
  const rnd = state[roundKey], list = rnd.matchups || [];
  if (list.length === 0) return showToast(`Build ${rnd.label} matchups before printing scored sheets.`);
  const markup = buildPe315PagesMarkup(list, roundKey, {
    forceIncludeScores: true,
    includeBlankPages: false,
    includeAdHoc: false,
  });
  document.getElementById('print-only-container').innerHTML = markup;
  window.print();
}

function updateGr2ScoresSummaryOnly() {
  const map2 = getGr2ScoreMap();
  const active = getActiveRosterForRound('gr2');
  const vals = active.map((s) => map2.officialScores[s.id]).filter((v) => v !== undefined);
  document.getElementById('sc2-sum-count').textContent = `${vals.length} / ${active.length}`;
  if (vals.length > 0) {
    const avg = (vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(1);
    document.getElementById('sc2-sum-avg').textContent = `${avg} (${getAcademicLetterGrade(Number(avg))})`;
    document.getElementById('sc2-sum-range').textContent = `${Math.max(...vals)} / ${Math.min(...vals)}`;
  } else {
    document.getElementById('sc2-sum-avg').textContent = '—';
    document.getElementById('sc2-sum-range').textContent = '—';
  }
  const dfNames = [...map2.doubleFighterIds].map((id) => state.roster.find((s) => s.id === id)?.name).filter(Boolean);
  document.getElementById('sc2-sum-double').textContent = dfNames.length ? `${dfNames.join(', ')} (keeps highest score)` : 'Keeps highest score';
}

function renderGr2ScoresPanel() {
  updateHeaderCounts();
  updateGr2ScoresSummaryOnly();
  renderSubPoolPanel('gr2');
  const container = document.getElementById('scores2-bouts-container');
  const postActions = document.getElementById('gr2-post-score-actions');
  const gr1Ctx = getGr1Context();

  if (state.gr2.matchups.length === 0) {
    container.innerHTML = `<div class="bg-[var(--card)] border border-[var(--border)] rounded-xl py-10 px-4 text-center space-y-3"><p class="text-sm font-medium text-[var(--foreground)]">No GR 2 matchups built yet.</p><p class="text-xs text-[var(--muted-foreground)] max-w-md mx-auto">Enter GR 1 scores and build your GR 2 matchups first (or select two fighters from the Quick Sub Pool above).</p><div class="flex justify-center gap-2"><button type="button" id="btn-sc2-go-gr1-scores" class="px-3.5 py-2 rounded-md text-xs font-medium bg-[var(--secondary)] text-[var(--secondary-foreground)] border border-[var(--border)] cursor-pointer">Go to GR 1 Scores</button><button type="button" id="btn-sc2-build-gr2" class="px-4 py-2 rounded-md text-xs font-semibold bg-[var(--primary)] text-[var(--primary-foreground)] cursor-pointer">Build GR 2 Matchups</button></div></div>`;
    if (postActions) postActions.classList.add('hidden');
    return;
  }

  container.innerHTML = state.gr2.matchups.map((m) => {
    const boutNotes = (state.gr2BoutScores[m.id] && state.gr2BoutScores[m.id].boutNotes) || '';
    return `
    <div class="bg-[var(--card)] border border-[var(--border)] rounded-xl p-3.5 space-y-3">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex items-center gap-2">
          <span class="text-xs font-bold font-mono px-2.5 py-0.5 rounded bg-[var(--secondary)] text-[var(--secondary-foreground)] border border-[var(--border)]">GR 2 FIGHT #${m.matchNumber}</span>
          <span class="text-xs text-[var(--muted-foreground)]">${formatDivisionLabel(m.sex)}</span>
          ${m.adHocSub ? `<span class="text-[10.5px] font-semibold px-2 py-0.5 rounded bg-[var(--secondary)] text-[var(--link)] border border-[var(--border)]">Quick Sub Bout</span>` : ''}
        </div>
        ${m.doubleFighterId ? `<span class="text-xs font-medium text-[var(--muted-foreground)]">${m.doubleSlot === 'first' ? 'First Bout' : 'Last Bout'} of double-fighter</span>` : ''}
      </div>
      <div class="grid grid-cols-1 xl:grid-cols-2 gap-3.5">
        ${renderBout8020FighterCard('gr2', m, m.fighterA, m.fighterB, 'A', 'B', gr1Ctx)}
        ${renderBout8020FighterCard('gr2', m, m.fighterB, m.fighterA, 'B', 'A', gr1Ctx)}
      </div>
      <div class="flex flex-col sm:flex-row sm:items-center gap-2 pt-2 border-t border-[var(--border)]">
        <label class="text-[11px] font-semibold text-[var(--muted-foreground)] whitespace-nowrap">Bout #${m.matchNumber} Notes:</label>
        <input type="text" value="${escHtml(boutNotes)}" placeholder="Optional mat-side bout note (e.g., Mat 2, stoppage time, injury/ROE check)..." data-q8020-bout-notes="1" data-q8020-round="gr2" data-q8020-bout="${escHtml(m.id)}" class="flex-1 px-2.5 py-1.5 rounded-lg text-xs bg-[var(--background)] text-[var(--foreground)] border border-[var(--border)]" />
      </div>
    </div>`;
  }).join('');
  if (postActions) postActions.classList.remove('hidden');
  requestAnimationFrame(() => hydrateNotesCanvases(container, 'gr2'));
}

function updateFinalGradesSummaryOnly(rows) {
  const list = rows || getFinalGradeRows();
  const finals = list.map((r) => r.finalRounded).filter((v) => v !== null && Number.isFinite(v));
  document.getElementById('fg-stat-graded').textContent = `${finals.length} / ${list.length}`;
  if (finals.length > 0) {
    const sum = finals.reduce((a, b) => a + b, 0);
    const mean = (sum / finals.length).toFixed(1);
    document.getElementById('fg-stat-total').textContent = String(sum);
    document.getElementById('fg-stat-mean').textContent = `${mean} (${pe315FinalLetterGrade(Math.round(Number(mean)))})`;
    document.getElementById('fg-stat-range').textContent = `${Math.min(...finals)} – ${Math.max(...finals)}`;
  } else {
    document.getElementById('fg-stat-total').textContent = '—';
    document.getElementById('fg-stat-mean').textContent = '—';
    document.getElementById('fg-stat-range').textContent = '—';
  }
}

function renderFinalGradesPanel() {
  updateHeaderCounts();
  document.getElementById('fg-course-title').value = state.fgCourseTitle || 'AY 2026-2027 PE 315 Grade Calculations';
  document.getElementById('fg-instructor').value = state.sheetInstructor || '';
  document.getElementById('fg-go-section').value = state.fgGoSection || (state.sheetSection ? `GO ${state.gr2.sheetGo || '2'} / Sec ${state.sheetSection}` : '');

  const rows = getFinalGradeRows();
  updateFinalGradesSummaryOnly(rows);
  const tbody = document.getElementById('fg-tbody'), emptyEl = document.getElementById('fg-empty');
  if (rows.length === 0) { tbody.innerHTML = ''; emptyEl.classList.remove('hidden'); return; }
  emptyEl.classList.add('hidden');

  const fmtNum = (v) => (v === null || v === undefined ? '—' : String(v));
  const fmtPct = (v) => (v === null || v === undefined ? '—' : `${Number.isInteger(v) ? v : v.toFixed(1)}%`);
  const inpCls = 'w-14 px-1.5 py-1 rounded text-xs font-mono text-center bg-[var(--background)] text-[var(--foreground)] border border-[var(--border)]';

  tbody.innerHTML = rows.map((r, idx) => `
    <tr class="hover:bg-[var(--background)]/50 transition" data-fg-row="${escHtml(r.id)}">
      <td class="py-2 px-2 text-center font-mono text-[var(--muted-foreground)]">${idx + 1}</td>
      <td class="py-2 px-3"><div class="font-medium text-[var(--foreground)]">${escHtml(r.name)}</div><div class="text-[11px] font-mono text-[var(--muted-foreground)]">${r.sex} &middot; ${formatWeightShort(r.weight)} lbs</div></td>
      <td class="py-2 px-1.5 text-center"><input type="number" min="0" max="15" step="0.5" value="${r.quizPts !== null ? escHtml(r.quizPts) : ''}" placeholder="0–15" data-fg-student="${escHtml(r.id)}" data-fg-field="quizPts" class="${inpCls}" /></td>
      <td id="fg-d-${escHtml(r.id)}" class="py-2 px-2 text-center font-mono tabular-nums text-[var(--muted-foreground)]">${fmtPct(r.quizGrade)}</td>
      <td class="py-2 px-1.5 text-center"><input type="number" min="0" max="20" step="10" value="${r.gr1Hop !== null ? escHtml(r.gr1Hop) : ''}" placeholder="—" data-fg-student="${escHtml(r.id)}" data-fg-field="gr1Hop" class="${inpCls}" /></td>
      <td class="py-2 px-1.5 text-center"><input type="number" min="0" max="80" step="5" value="${r.gr1Grap !== null ? escHtml(r.gr1Grap) : ''}" placeholder="—" data-fg-student="${escHtml(r.id)}" data-fg-field="gr1Grap" class="${inpCls}" /></td>
      <td id="fg-g-${escHtml(r.id)}" class="py-2 px-2 text-center font-mono tabular-nums font-medium">${fmtNum(r.gr1Total)}</td>
      <td id="fg-h-${escHtml(r.id)}" class="py-2 px-2 text-center font-mono tabular-nums text-[var(--muted-foreground)]">${fmtNum(r.gr1Grade40)}</td>
      <td class="py-2 px-1.5 text-center"><input type="number" min="-20" max="20" step="1" value="${r.gr2Outcomes !== null ? escHtml(r.gr2Outcomes) : ''}" placeholder="—" data-fg-student="${escHtml(r.id)}" data-fg-field="gr2Outcomes" class="${inpCls}" /></td>
      <td class="py-2 px-1.5 text-center"><input type="number" min="0" max="80" step="5" value="${r.gr2Grap !== null ? escHtml(r.gr2Grap) : ''}" placeholder="—" data-fg-student="${escHtml(r.id)}" data-fg-field="gr2Grap" class="${inpCls}" /></td>
      <td id="fg-k-${escHtml(r.id)}" class="py-2 px-2 text-center font-mono tabular-nums font-medium">${fmtNum(r.gr2Total)}</td>
      <td id="fg-l-${escHtml(r.id)}" class="py-2 px-2 text-center font-mono tabular-nums text-[var(--muted-foreground)]">${fmtNum(r.gr2Grade50)}</td>
      <td id="fg-m-${escHtml(r.id)}" class="py-2 px-2 text-center font-mono tabular-nums font-extrabold text-[var(--foreground)]">${fmtNum(r.finalRounded)}</td>
      <td id="fg-o-${escHtml(r.id)}" class="py-2 px-2 text-center font-mono font-extrabold text-[var(--foreground)]">${escHtml(r.finalLetter)}</td>
    </tr>`).join('');
}

function downloadFinalGradesXlsx() {
  const rows = getFinalGradeRows();
  if (rows.length === 0) return showToast('Add students to the roster before downloading the Excel gradebook.');
  const courseTitle = state.fgCourseTitle || 'AY 2026-2027 PE 315 Grade Calculations';
  const instructor = state.sheetInstructor || '';
  const goSection = state.fgGoSection || (state.sheetSection ? `GO ${state.gr2.sheetGo || '2'} / Sec ${state.sheetSection}` : '');
  const bytes = buildPe315GradebookXlsx(rows, { courseTitle, instructor, goSection });
  const blob = new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = URL.createObjectURL(blob);
  const slug = (goSection || state.sheetSection || 'PE315').replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '') || 'PE315';
  const filename = `PE_315_Final_Grades_${slug}_${new Date().toISOString().slice(0, 10)}.xlsx`;
  const a = document.createElement('a'); a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); document.body.removeChild(a); URL.revokeObjectURL(url);
  showToast(`Downloaded ${filename} with live PE 315 10-40-50 Excel formulas.`);
}

function buildSample8020Side(fighter, seed) {
  const r = createEmptyBoutSide8020();
  const tierOrder = ['A', 'A-', 'B+', 'B', 'B-', 'C+', 'C', 'C-'];
  const baseIdx = Math.max(0, Math.min(tierOrder.length - 1, Math.round((5 - Number(fighter.ability || 3)) * 1.4)));
  QUALITATIVE_DIMENSIONS.forEach((dim, i) => {
    const jitter = ((seed + i * 3) % 3) - 1;
    const tIdx = Math.max(0, Math.min(tierOrder.length - 1, baseIdx + jitter));
    r.qual[dim.key] = tierOrder[tIdx];
  });
  // Tap 2–4 quantitative cells realistically
  r.quant.advancements.pass = '/';
  r.quant.positions.sideMt = seed % 2 === 0 ? '//' : '/';
  if (seed % 3 === 0) r.quant.submissions.armbar_guard = '+';
  else if (seed % 3 === 1) r.quant.submissions.choke_kneeRear = '/';
  if (seed % 4 === 0) r.quant.advancements.sweep = '/';
  r.roeAdj = 0;
  r.comments = '';
  const ev = evaluateBoutSide8020(r);
  return { rubric: r, ev };
}

function populateSampleGr1Scores() {
  state.gr1.matchups.forEach((m, idx) => {
    const a = buildSample8020Side(m.fighterA, idx + 3);
    const b = buildSample8020Side(m.fighterB, idx + 9);
    state.gr1BoutScores[m.id] = {
      rubricA: a.rubric, quantA: a.ev.quant, qualA: a.ev.qual, roeA: a.ev.roeAdj, scoreA: a.ev.total, gradeA: a.ev.grade,
      grapA: a.ev.qual, hopA: Math.max(0, Math.min(20, a.ev.quant + a.ev.roeAdj)),
      rubricB: b.rubric, quantB: b.ev.quant, qualB: b.ev.qual, roeB: b.ev.roeAdj, scoreB: b.ev.total, gradeB: b.ev.grade,
      grapB: b.ev.qual, hopB: Math.max(0, Math.min(20, b.ev.quant + b.ev.roeAdj)),
    };
  });
}

function populateSampleGr2Scores() {
  state.gr2.matchups.forEach((m, idx) => {
    const a = buildSample8020Side(m.fighterA, idx + 5);
    const b = buildSample8020Side(m.fighterB, idx + 11);
    state.gr2BoutScores[m.id] = {
      rubricA: a.rubric, quantA: a.ev.quant, qualA: a.ev.qual, roeA: a.ev.roeAdj, scoreA: a.ev.total, gradeA: a.ev.grade,
      grapA: a.ev.qual, outcomesA: Math.max(-20, Math.min(20, a.ev.quant + a.ev.roeAdj)),
      rubricB: b.rubric, quantB: b.ev.quant, qualB: b.ev.qual, roeB: b.ev.roeAdj, scoreB: b.ev.total, gradeB: b.ev.grade,
      grapB: b.ev.qual, outcomesB: Math.max(-20, Math.min(20, b.ev.quant + b.ev.roeAdj)),
    };
  });
}

function exportRoundScoresCsv(roundKey) {
  const isGr2 = roundKey === 'gr2';
  const ctx = isGr2 ? getGr2ScoreMap() : getGr1Context();
  const active = getActiveRosterForRound(roundKey);
  const matchups = state[roundKey].matchups || [];
  const boutMap = getBoutScoresMap(roundKey);
  const notesByAthlete = {};
  matchups.forEach((m) => {
    const sc = boutMap[m.id] || {};
    const addNote = (id, txt) => {
      const clean = String(txt || '').replace(/\s+/g, ' ').trim();
      if (!clean) return;
      if (!notesByAthlete[id]) notesByAthlete[id] = [];
      notesByAthlete[id].push(clean);
    };
    if (m.fighterA) addNote(m.fighterA.id, sc.rubricA?.comments);
    if (m.fighterB) addNote(m.fighterB.id, sc.rubricB?.comments);
  });

  const header = 'Name,Sex,Weight,Ability,Bout_Scores,Quant_20,Qual_80,ROE_Adj,Total,Grade,Notes';
  const rows = active.map((s) => {
    const bd = ctx.bestBreakdown[s.id] || null;
    const allList = isGr2 ? (ctx.allScoresByAthlete[s.id] || []) : (ctx.allBoutScoresByAthlete[s.id] || []);
    const offScore = ctx.officialScores[s.id];
    const quantVal = bd && bd.quant !== undefined && bd.quant !== null ? bd.quant : '';
    const qualVal = bd && bd.qual !== undefined && bd.qual !== null ? bd.qual : '';
    const roeVal = bd && bd.roeAdj !== undefined && bd.roeAdj !== null ? bd.roeAdj : (offScore !== undefined ? 0 : '');
    const gradeVal = (bd && bd.grade) ? bd.grade : (offScore !== undefined ? getAcademicLetterGrade(offScore) : '');
    const notesStr = (notesByAthlete[s.id] || []).join(' | ');
    return formatCsvRow([s.name, s.sex, s.weight, Number(s.ability).toFixed(1), allList.join('; '), quantVal, qualVal, roeVal, offScore ?? '', gradeVal, notesStr]);
  });
  downloadCsv(`pe315-${roundKey}-scores-8020.csv`, [header, ...rows].join('\n'));
}

function populateSampleQuizzes() {
  state.roster.forEach((s, idx) => {
    const q = Math.min(15, Math.max(10, 11 + ((idx * 3 + Math.round(s.ability)) % 5)));
    if (!state.finalGradeOverrides[s.id]) state.finalGradeOverrides[s.id] = {};
    state.finalGradeOverrides[s.id].quizPts = q;
  });
}

function handleRosterImportText(rawText) {
  const res = parseRosterText(rawText, { unit: document.getElementById('import-unit').value }), fb = document.getElementById('import-feedback'), lines = [];
  if (res.students.length > 0) {
    const replace = document.getElementById('import-replace').checked;
    state.roster = replace ? res.students : [...state.roster, ...res.students];
    if (replace) { state.attendance = {}; state.gr1 = createRoundState('GR 1'); state.gr2 = createRoundState('GR 2'); state.gr1BoutScores = {}; state.gr2BoutScores = {}; state.finalGradeOverrides = {}; }
    lines.push(`<div class="font-semibold text-[var(--success)]">Imported ${res.students.length} student(s).</div>`);
  }
  res.warnings.forEach((w) => lines.push(`<div class="text-[var(--warning)]">Note: ${escHtml(w)}</div>`));
  res.errors.forEach((e) => lines.push(`<div class="text-[var(--error)]">Error: ${escHtml(e)}</div>`));
  fb.innerHTML = lines.join(''); fb.classList.remove('hidden');
  if (res.students.length > 0) { saveState(); renderRoster(); showToast(`Imported ${res.students.length} students into roster.`); }
}

function downloadCsv(filename, content) {
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8' }), url = URL.createObjectURL(blob), a = document.createElement('a');
  a.href = url; a.download = filename; document.body.appendChild(a); a.click(); document.body.removeChild(a); URL.revokeObjectURL(url);
}

function wireEvents() {
  document.querySelectorAll('.tab-btn').forEach((btn) => btn.addEventListener('click', () => switchTab(btn.dataset.tab)));
  document.getElementById('btn-flow-next')?.addEventListener('click', handleFlowNextClick);
  document.getElementById('btn-open-mobile-nav')?.addEventListener('click', () => setMobileNavOpen(true));
  document.getElementById('btn-close-mobile-nav')?.addEventListener('click', () => setMobileNavOpen(false));
  document.getElementById('mobile-nav-backdrop')?.addEventListener('click', () => setMobileNavOpen(false));
  document.getElementById('btn-intake-mode-add')?.addEventListener('click', () => setRosterIntakeMode('add'));
  document.getElementById('btn-intake-mode-csv')?.addEventListener('click', () => setRosterIntakeMode('csv'));
  document.getElementById('btn-intake-mode-hide')?.addEventListener('click', () => setRosterIntakeMode('hide'));
  document.getElementById('toast-close').addEventListener('click', () => document.getElementById('toast-banner').classList.add('hidden'));
  document.getElementById('btn-load-sample').addEventListener('click', () => {
    state.roster = SAMPLE_ROSTER.map((s, idx) => ({ id: `sample_${idx + 1}`, ...s, active: true }));
    state.attendance = {};
    state.gr1BoutScores = {}; state.gr2BoutScores = {}; state.finalGradeOverrides = {};
    state.gr1.preferredDoubleMenId = null; state.gr1.preferredDoubleWomenId = null; state.gr2 = createRoundState('GR 2');
    saveState(); renderRoster(); rebuildRound('gr1', true); showToast(`Loaded sample class (${state.roster.length} students) & built GR 1 matchups.`);
  });
  document.getElementById('btn-generate-top').addEventListener('click', () => rebuildRound('gr1', true));
  document.getElementById('btn-rebuild-round').addEventListener('click', () => { const rKey = currentRoundKey(); rebuildRound(rKey, false); showToast(`Regenerated ${state[rKey].label} matchups.`); });
  document.getElementById('btn-empty-build').addEventListener('click', () => rebuildRound(currentRoundKey(), false));

  document.getElementById('input-cross-section-guest').addEventListener('change', (e) => {
    document.getElementById('guest-fields-wrap').classList.toggle('hidden', !e.target.checked);
  });

  document.getElementById('student-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const editId = document.getElementById('edit-student-id').value, name = document.getElementById('input-name').value.trim();
    const weight = normalizeWeight(document.getElementById('input-weight').value), sex = normalizeSex(document.getElementById('input-sex').value), ability = normalizeAbility(document.getElementById('input-ability').value);
    const crossSectionGuest = document.getElementById('input-cross-section-guest').checked;
    const guestSection = crossSectionGuest ? document.getElementById('input-guest-section').value.trim() : '';
    const guestRound = crossSectionGuest ? document.getElementById('input-guest-round').value : 'both';
    if (!name || weight === null || !sex) return showToast('Please enter a valid name, weight, and sex.');
    if (editId) {
      const t = state.roster.find((s) => s.id === editId);
      if (t) { t.name = name; t.weight = weight; t.sex = sex; t.ability = ability; t.crossSectionGuest = crossSectionGuest; t.guestSection = guestSection; t.guestRound = guestRound; }
      showToast(`Updated ${name}.`);
    } else {
      state.roster.push({ id: `stu_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`, name, weight, sex, ability, active: true, crossSectionGuest, guestSection, guestRound });
      showToast(crossSectionGuest ? `Imported cross-section guest ${name}${guestSection ? ` (Sec ${guestSection})` : ''}.` : `Added ${name}.`);
    }
    resetStudentForm(); saveState(); renderRoster();
  });
  document.getElementById('btn-cancel-edit').addEventListener('click', resetStudentForm);
  document.getElementById('file-csv-input').addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0]; if (!file) return;
    const reader = new FileReader(); reader.onload = () => { handleRosterImportText(String(reader.result || '')); e.target.value = ''; }; reader.readAsText(file);
  });
  document.getElementById('btn-import-paste').addEventListener('click', () => handleRosterImportText(document.getElementById('paste-roster').value));
  document.getElementById('btn-download-template').addEventListener('click', () => downloadCsv('combatives-roster-template.csv', 'Name,Weight,Sex,Ability\nJordan Alvarez,165,M,3.0\nElena Diaz,128,F,3.5\nChris Taylor,182,M,\nMaya Patel,115,F,2.0'));
  document.getElementById('btn-export-attendance-csv')?.addEventListener('click', () => {
    if (state.roster.length === 0) return showToast('Roster is empty.');
    const csv = buildAttendanceCsv(state.roster, state.attendance, ATTENDANCE_LESSON_COUNT, sanitizeCsvCell);
    downloadCsv(`pe315-attendance-${state.context.year}-${activeGoValue()}-${activeSectionValue()}.csv`, csv);
    showToast('Exported 8-lesson attendance CSV.');
  });
  document.getElementById('btn-export-csv').addEventListener('click', () => {
    if (state.roster.length === 0) return showToast('Roster is empty.');
    const ctx = getGr1Context();
    downloadCsv('combatives-roster.csv', ['Name,Weight,Sex,Ability,Flag,GR1_Score', ...state.roster.map((s) => formatCsvRow([s.name, s.weight, s.sex, s.ability.toFixed(1), normalizeStudentFlag(s.flag), ctx.officialScores[s.id] ?? '']))].join('\n'));
  });
  document.getElementById('btn-clear-roster').addEventListener('click', () => { state.roster = []; state.attendance = {}; state.gr1 = createRoundState('GR 1'); state.gr2 = createRoundState('GR 2'); state.gr1BoutScores = {}; state.gr2BoutScores = {}; state.finalGradeOverrides = {}; resetStudentForm(); saveState(); renderRoster(); showToast('Cleared.'); });
  document.getElementById('roster-search').addEventListener('input', (e) => { state.searchQuery = e.target.value; renderRoster(); });
  document.getElementById('roster-filter-sex').addEventListener('change', (e) => { state.rosterSexFilter = e.target.value; renderRoster(); });
  document.getElementById('roster-thead')?.addEventListener('click', (e) => {
    const fillBtn = e.target.closest('[data-att-fill-lesson]');
    if (!fillBtn) return;
    const lessonIdx = Number(fillBtn.dataset.attFillLesson);
    const visible = getFilteredRosterStudents();
    if (visible.length === 0) return;
    const changed = markLessonBlanksPresent(state.attendance, visible.map((s) => s.id), lessonIdx, ATTENDANCE_LESSON_COUNT);
    if (changed > 0) {
      saveState();
      renderRoster();
      showToast(`Marked ${changed} blank cell(s) Present for Lesson ${lessonIdx + 1}.`);
    } else {
      showToast(`All visible students already have attendance marked for Lesson ${lessonIdx + 1}.`);
    }
  });
  document.getElementById('roster-tbody').addEventListener('change', (e) => {
    if (e.target.dataset.toggleId) { const s = state.roster.find((x) => x.id === e.target.dataset.toggleId); if (s) { s.active = e.target.checked; saveState(); renderRoster(); } }
    else if (e.target.dataset.abilityId) { updateAthleteAbility(e.target.dataset.abilityId, e.target.value, false); renderRoster(); }
  });
  document.getElementById('roster-tbody').addEventListener('click', (e) => {
    const attBtn = e.target.closest('[data-att-student][data-att-lesson]');
    if (attBtn) {
      const studentId = attBtn.dataset.attStudent;
      const lessonIdx = Number(attBtn.dataset.attLesson);
      const nextStatus = cycleStudentLessonAttendance(state.attendance, studentId, lessonIdx, ATTENDANCE_LESSON_COUNT);
      const meta = getAttendanceMeta(nextStatus);
      const student = state.roster.find((x) => x.id === studentId);
      const labelTitle = `${student ? student.name : 'Student'} — Lesson ${lessonIdx + 1}: ${meta.accessibleLabel} (tap to cycle)`;
      attBtn.className = `att-cell-btn ${meta.cssClass}`;
      attBtn.dataset.attValue = meta.value;
      attBtn.title = labelTitle;
      attBtn.setAttribute('aria-label', labelTitle);
      attBtn.innerHTML = formatAttendanceBtnInner(meta.value);
      updateAttendanceSummaryUI();
      saveState();
      return;
    }
    if (e.target.dataset.editId) startEditStudent(e.target.dataset.editId);
    else if (e.target.dataset.deleteId) {
      const delId = e.target.dataset.deleteId;
      state.roster = state.roster.filter((x) => x.id !== delId);
      delete state.attendance[delId];
      saveState();
      renderRoster();
    }
  });

  document.getElementById('select-norm').addEventListener('change', (e) => { state.profile = e.target.value; rebuildRound(currentRoundKey(), false); });
  document.getElementById('select-odd-mode').addEventListener('change', (e) => { state.oddMode = e.target.value; rebuildRound(currentRoundKey(), false); });
  document.querySelectorAll('.div-filter-btn').forEach((btn) => btn.addEventListener('click', () => { state.divFilter = btn.dataset.divFilter; renderReviewPanel(); }));
  document.getElementById('btn-cancel-swap').addEventListener('click', () => { state.swapSelection = null; renderReviewPanel(); });
  document.getElementById('btn-undo-edit').addEventListener('click', undoLastSwap);

  document.getElementById('btn-toggle-guest-import').addEventListener('click', () => {
    state.guestImportOpen = !state.guestImportOpen;
    const panel = document.getElementById('cross-section-import-panel');
    delete panel.dataset.userPickedRound;
    renderCrossSectionImportPanel(currentRoundKey());
    if (state.guestImportOpen) document.getElementById('gr-guest-name').focus();
  });
  document.getElementById('btn-close-guest-import').addEventListener('click', () => {
    state.guestImportOpen = false;
    renderCrossSectionImportPanel(currentRoundKey());
  });
  document.getElementById('gr-guest-round').addEventListener('change', () => {
    document.getElementById('cross-section-import-panel').dataset.userPickedRound = '1';
  });
  document.getElementById('gr-guest-import-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const rKey = currentRoundKey();
    const name = document.getElementById('gr-guest-name').value.trim();
    const guestSection = document.getElementById('gr-guest-section').value.trim();
    const sex = normalizeSex(document.getElementById('gr-guest-sex').value);
    const weight = normalizeWeight(document.getElementById('gr-guest-weight').value);
    const ability = normalizeAbility(document.getElementById('gr-guest-ability').value);
    const guestRound = document.getElementById('gr-guest-round').value || rKey;
    if (!name || !guestSection || !sex || weight === null) return showToast('Enter name, home section, sex, and weight for the imported fighter.');
    state.roster.push({
      id: `guest_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name, weight, sex, ability, active: true,
      crossSectionGuest: true, guestSection, guestRound,
    });
    document.getElementById('gr-guest-name').value = '';
    document.getElementById('gr-guest-section').value = '';
    document.getElementById('gr-guest-weight').value = '';
    rebuildRound(rKey, false);
    showToast(`Imported ${name} (Home Sec: ${guestSection}) and re-paired ${state[rKey].label}.`);
  });
  document.getElementById('gr-guest-list').addEventListener('click', (e) => {
    const rmBtn = e.target.closest('[data-remove-guest-id]');
    if (!rmBtn) return;
    const gid = rmBtn.dataset.removeGuestId;
    const g = state.roster.find((s) => s.id === gid);
    state.roster = state.roster.filter((s) => s.id !== gid);
    rebuildRound(currentRoundKey(), false);
    showToast(`Removed imported guest${g ? ` ${g.name}` : ''} and re-paired.`);
  });

  document.getElementById('issues-panel').addEventListener('click', (e) => {
    const importBtn = e.target.closest('[data-import-for-athlete]');
    if (importBtn) {
      const stu = state.roster.find((s) => s.id === importBtn.dataset.importForAthlete);
      state.guestImportOpen = true;
      const panel = document.getElementById('cross-section-import-panel');
      delete panel.dataset.userPickedRound;
      if (stu) {
        document.getElementById('gr-guest-sex').value = stu.sex;
        document.getElementById('gr-guest-weight').value = String(stu.weight);
        document.getElementById('gr-guest-ability').value = String(normalizeAbility(stu.ability));
        document.getElementById('guest-import-subtitle').textContent = `Pre-filled target criteria to match ${stu.name} (${formatSexLabel(stu.sex)}, ${formatWeight(stu.weight)}, Skill ${Number(stu.ability).toFixed(1)}). Enter the incoming fighter's name and home section.`;
      }
      renderCrossSectionImportPanel(currentRoundKey());
      panel.scrollIntoView({ behavior: 'smooth', block: 'center' });
      document.getElementById('gr-guest-name').focus();
      return;
    }
    const jumpBtn = e.target.closest('[data-jump-bout]');
    if (jumpBtn) { const idx = Number(jumpBtn.dataset.jumpBout); state.divFilter = 'ALL'; renderReviewPanel(); const el = document.getElementById(`bout-card-${idx}`); if (el) { el.scrollIntoView({ behavior: 'smooth', block: 'center' }); el.classList.remove('bout-highlight'); void el.offsetWidth; el.classList.add('bout-highlight'); } }
  });
  document.getElementById('btn-fix-first-last').addEventListener('click', () => {
    const rKey = currentRoundKey(), rnd = state[rKey];
    rnd.matchups = normalizeScheduleAndDoubleTags(rnd.matchups, state.profile, state.learning, rKey === 'gr2' ? getGr1Context() : null);
    refreshRoundAudit(rKey); saveState(); renderReviewPanel(); showToast('Rescheduled double-fighter to First & Last bout.');
  });
  document.getElementById('double-fighter-controls').addEventListener('change', (e) => {
    const sex = e.target.dataset.changeDoubleSex; if (!sex) return;
    const rKey = currentRoundKey(), rnd = state[rKey], newId = e.target.value;
    const oldDfMatch = rnd.matchups.find((m) => m.sex === sex && m.doubleFighterId);
    const oldAthlete = oldDfMatch ? state.roster.find((s) => s.id === oldDfMatch.doubleFighterId) : null;
    const newAthlete = state.roster.find((s) => s.id === newId);
    if (sex === 'M') rnd.preferredDoubleMenId = newId; else rnd.preferredDoubleWomenId = newId;
    if (newAthlete) { recordDoubleFighterPreference(state.learning, newAthlete, oldAthlete); rebuildRound(rKey, false); showToast(`Updated ${rnd.label} double-fighter to ${newAthlete.name}.`); }
  });

  document.getElementById('toggle-learning-enabled').addEventListener('change', (e) => { state.learning.enabled = e.target.checked; saveState(); renderLearningPanel(); });
  document.getElementById('btn-toggle-learning-details').addEventListener('click', () => { state.learningDetailsOpen = !state.learningDetailsOpen; renderLearningPanel(); });
  document.getElementById('btn-reset-learning').addEventListener('click', () => { state.learning = createLearningState(); state.gr1.preferredDoubleMenId = null; state.gr1.preferredDoubleWomenId = null; state.gr2.preferredDoubleMenId = null; state.gr2.preferredDoubleWomenId = null; saveState(); renderLearningPanel(); updateHeaderCounts(); showToast('Cleared learned preferences.'); });

  document.getElementById('btn-approve-all').addEventListener('click', () => {
    const rKey = currentRoundKey(), rnd = state[rKey]; rnd.matchups.forEach((m) => { m.approved = true; });
    saveState(); updateHeaderCounts(); switchTab(rKey === 'gr2' ? 'gr2-sheets' : 'gr1-sheets');
    showToast(`Approved all ${rnd.matchups.length} ${rnd.label} matchups.`);
  });
  document.getElementById('btn-unapprove-all').addEventListener('click', () => {
    const rKey = currentRoundKey(), rnd = state[rKey]; rnd.matchups.forEach((m) => { m.approved = false; });
    saveState(); updateHeaderCounts(); renderReviewPanel();
  });
  document.getElementById('btn-gate-go-review').addEventListener('click', () => switchTab(currentRoundKey() === 'gr2' ? 'gr2-review' : 'gr1-review'));
  document.getElementById('btn-partial-go-review').addEventListener('click', () => switchTab(currentRoundKey() === 'gr2' ? 'gr2-review' : 'gr1-review'));
  document.getElementById('btn-go-enter-scores').addEventListener('click', () => switchTab(currentRoundKey() === 'gr2' ? 'gr2-scores' : 'gr1-scores'));

  const mContainer = document.getElementById('matchups-container');
  mContainer.addEventListener('click', (e) => {
    const rKey = currentRoundKey(), rnd = state[rKey];
    const approveBtn = e.target.closest('[data-approve-idx]');
    if (approveBtn) { const idx = Number(approveBtn.dataset.approveIdx); if (rnd.matchups[idx]) { rnd.matchups[idx].approved = !rnd.matchups[idx].approved; saveState(); updateHeaderCounts(); renderReviewPanel(); } return; }
    const moveBtn = e.target.closest('[data-move-bout]');
    if (moveBtn && !moveBtn.disabled) { const idx = Number(moveBtn.dataset.moveBout), targetIdx = idx + Number(moveBtn.dataset.moveDir); if (targetIdx >= 0 && targetIdx < rnd.matchups.length) { const tmp = rnd.matchups[idx]; rnd.matchups[idx] = rnd.matchups[targetIdx]; rnd.matchups[targetIdx] = tmp; refreshRoundAudit(rKey); saveState(); renderReviewPanel(); } return; }
    const slot = e.target.closest('.fighter-slot');
    if (slot) {
      const idx = Number(slot.dataset.slotMatch), side = slot.dataset.slotSide, athlete = rnd.matchups[idx]?.[side]; if (!athlete) return;
      if (!state.swapSelection) { state.swapSelection = { matchIdx: idx, side, athlete }; renderReviewPanel(); }
      else if (state.swapSelection.matchIdx === idx && state.swapSelection.side === side) { state.swapSelection = null; renderReviewPanel(); }
      else executeSwap(state.swapSelection.matchIdx, state.swapSelection.side, idx, side);
    }
  });
  mContainer.addEventListener('dragstart', (e) => {
    const slot = e.target.closest('.fighter-slot'); if (!slot) return;
    const rnd = currentRound(), idx = Number(slot.dataset.slotMatch), side = slot.dataset.slotSide, athlete = rnd.matchups[idx]?.[side]; if (!athlete) return;
    state.dragSource = { matchIdx: idx, side, athlete }; state.swapSelection = null;
    slot.classList.add('is-dragging'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', `${idx}:${side}`);
    mContainer.querySelectorAll('.fighter-slot').forEach((el) => { if (el.dataset.slotSex !== athlete.sex) el.classList.add('drop-invalid'); });
  });
  mContainer.addEventListener('dragover', (e) => { const slot = e.target.closest('.fighter-slot'); if (!slot || !state.dragSource) return; if (slot.dataset.slotSex === state.dragSource.athlete.sex) { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; slot.classList.add('drop-valid'); } });
  mContainer.addEventListener('dragleave', (e) => { const slot = e.target.closest('.fighter-slot'); if (slot) slot.classList.remove('drop-valid'); });
  mContainer.addEventListener('drop', (e) => { const slot = e.target.closest('.fighter-slot'); if (!slot || !state.dragSource) return; e.preventDefault(); slot.classList.remove('drop-valid'); const src = state.dragSource; state.dragSource = null; executeSwap(src.matchIdx, src.side, Number(slot.dataset.slotMatch), slot.dataset.slotSide); });
  mContainer.addEventListener('dragend', () => { state.dragSource = null; mContainer.querySelectorAll('.fighter-slot').forEach((el) => el.classList.remove('is-dragging', 'drop-valid', 'drop-invalid')); });

  const _quantBurstMap = new Map();
  const _quantUndoMap = new Map();

  const formatQuantMarksHtml = (val) => {
    if (!val) return '<span class="quant-val-wrap">&middot;</span>';
    const marks = Array.from(String(val)).map((ch) => (ch === '+' ? '<span class="quant-mark-plus">+</span>' : `<span class="quant-mark-slash">${escHtml(ch)}</span>`)).join('');
    return `<span class="quant-val-wrap">${marks}</span>`;
  };

  const updateQuantBtnVisual = (btn, val, isTiming, isHolding = false) => {
    if (!btn) return;
    btn.innerHTML = `${formatQuantMarksHtml(val)}${isHolding ? '<span class="quant-hold-bar"></span>' : ''}${isTiming && !isHolding ? '<span class="quant-timer-bar"></span>' : ''}`;
    btn.classList.toggle('is-slash', val === '/');
    btn.classList.toggle('is-plus', Boolean(val && (val.includes('+') || val.length >= 2)));
    btn.classList.toggle('is-timing', Boolean(isTiming && !isHolding));
    btn.classList.toggle('is-holding', Boolean(isHolding));
    btn.setAttribute('aria-label', `${btn.dataset.q8020Key || 'cell'}: ${val || 'empty'}`);
  };

  const clearCellTimer = (cellKey) => {
    const rec = _quantBurstMap.get(cellKey);
    if (rec) {
      if (rec.timerId) clearTimeout(rec.timerId);
      if (rec.btn && rec.btn.isConnected) {
        const curTxt = rec.btn.querySelector('.quant-val-wrap')?.textContent || rec.btn.textContent || '';
        const cleanVal = curTxt === '·' ? '' : curTxt.trim();
        updateQuantBtnVisual(rec.btn, cleanVal, false, false);
      }
      _quantBurstMap.delete(cellKey);
    }
  };

  const wireBout8020Container = (container, roundKey) => {
    let holdTimer = null;
    let holdBtn = null;
    let holdStartMs = 0;
    let suppressClickUntil = 0;
    let twoFingerState = null;

    const removeLastFromCell = (tapBtn) => {
      if (!tapBtn) return;
      const boutId = tapBtn.dataset.q8020Bout;
      const side = tapBtn.dataset.q8020Side;
      const group = tapBtn.dataset.q8020Group;
      const key = tapBtn.dataset.q8020Key;
      const cellKey = `${roundKey}:${boutId}:${side}:${group}:${key}`;
      clearCellTimer(cellKey);
      const { rubric } = ensureBoutSideRubric(roundKey, boutId, side);
      const curVal = (rubric.quant[group] && rubric.quant[group][key]) || '';
      if (!curVal) return;
      const nextVal = popLastQuantMark(curVal);
      rubric.quant[group][key] = nextVal;
      updateQuantBtnVisual(tapBtn, nextVal, false, false);
      if (tapBtn.isConnected) {
        tapBtn.classList.add('is-deleted');
        setTimeout(() => tapBtn.classList.remove('is-deleted'), 450);
      }
      syncBoutSide8020(roundKey, boutId, side);
    };

    const cancelHold = (isRelease = false) => {
      if (holdTimer) {
        clearTimeout(holdTimer);
        holdTimer = null;
      }
      if (holdBtn) {
        const elapsed = Date.now() - holdStartMs;
        if (isRelease && elapsed >= 450) suppressClickUntil = Date.now() + 500;
        const boutId = holdBtn.dataset.q8020Bout;
        const side = holdBtn.dataset.q8020Side;
        const group = holdBtn.dataset.q8020Group;
        const key = holdBtn.dataset.q8020Key;
        const cellKey = `${roundKey}:${boutId}:${side}:${group}:${key}`;
        const { rubric } = ensureBoutSideRubric(roundKey, boutId, side);
        const curVal = (rubric.quant[group] && rubric.quant[group][key]) || '';
        const stillTiming = _quantBurstMap.has(cellKey);
        updateQuantBtnVisual(holdBtn, curVal, stillTiming, false);
        holdBtn = null;
      }
    };

    const findTapBtnFromTouches = (touchList, fallbackTarget = null) => {
      if (touchList) {
        for (let i = 0; i < touchList.length; i++) {
          const t = touchList[i];
          const el = t.target && t.target.closest ? t.target.closest('[data-q8020-tap]') : null;
          if (el) return el;
        }
      }
      return fallbackTarget && fallbackTarget.closest ? fallbackTarget.closest('[data-q8020-tap]') : null;
    };

    // Two-finger (double-finger) tap on any Quantitative cell deletes the last value placed in that cell
    container.addEventListener('touchstart', (e) => {
      if (e.touches && e.touches.length === 2) {
        const targetBtn = findTapBtnFromTouches(e.touches, e.target) || holdBtn;
        if (!targetBtn) return;
        cancelHold(false);
        e.preventDefault();
        suppressClickUntil = Date.now() + 650;
        twoFingerState = {
          btn: targetBtn,
          startMs: Date.now(),
          moved: false,
          p0: { x: e.touches[0].clientX, y: e.touches[0].clientY },
          p1: { x: e.touches[1].clientX, y: e.touches[1].clientY },
        };
      } else if (e.touches && e.touches.length > 2) {
        twoFingerState = null;
      }
    }, { passive: false });

    container.addEventListener('touchmove', (e) => {
      if (!twoFingerState || !e.touches || e.touches.length < 2) return;
      const d0 = Math.hypot(e.touches[0].clientX - twoFingerState.p0.x, e.touches[0].clientY - twoFingerState.p0.y);
      const d1 = Math.hypot(e.touches[1].clientX - twoFingerState.p1.x, e.touches[1].clientY - twoFingerState.p1.y);
      if (d0 > 24 || d1 > 24) twoFingerState.moved = true;
    }, { passive: true });

    container.addEventListener('touchend', (e) => {
      if (!twoFingerState) return;
      if (!e.touches || e.touches.length === 0) {
        const st = twoFingerState;
        twoFingerState = null;
        suppressClickUntil = Date.now() + 550;
        if (!st.moved && (Date.now() - st.startMs) <= 650) {
          removeLastFromCell(st.btn);
        }
      }
    });

    container.addEventListener('touchcancel', () => { twoFingerState = null; });

    container.addEventListener('pointerdown', (e) => {
      if (twoFingerState) return;
      const tapBtn = e.target.closest('[data-q8020-tap]');
      if (!tapBtn || e.button === 2) return;
      cancelHold(false);
      // 3-second hold on a Submission cell containing "/" upgrades the last "/" into "+" (attempt -> finish)
      if (tapBtn.dataset.q8020Kind !== 'submission') return;
      const boutId = tapBtn.dataset.q8020Bout;
      const side = tapBtn.dataset.q8020Side;
      const group = tapBtn.dataset.q8020Group;
      const key = tapBtn.dataset.q8020Key;
      const { rubric } = ensureBoutSideRubric(roundKey, boutId, side);
      const curVal = (rubric.quant[group] && rubric.quant[group][key]) || '';
      if (!curVal.includes('/')) return;

      holdBtn = tapBtn;
      holdStartMs = Date.now();
      updateQuantBtnVisual(tapBtn, curVal, false, true);

      holdTimer = setTimeout(() => {
        holdTimer = null;
        const targetBtn = holdBtn;
        holdBtn = null;
        suppressClickUntil = Date.now() + 550;
        const cellKey = `${roundKey}:${boutId}:${side}:${group}:${key}`;
        clearCellTimer(cellKey);
        const latestVal = (rubric.quant[group] && rubric.quant[group][key]) || '';
        const upg = upgradeLastSlashToPlus(latestVal);
        if (upg.upgraded) {
          rubric.quant[group][key] = upg.value;
          updateQuantBtnVisual(targetBtn, upg.value, false, false);
          if (targetBtn && targetBtn.isConnected) {
            targetBtn.classList.add('is-upgraded');
            setTimeout(() => targetBtn.classList.remove('is-upgraded'), 900);
          }
          syncBoutSide8020(roundKey, boutId, side);
          showToast('Upgraded submission attempt (/) to finish (+)!');
        }
      }, QUANT_UPGRADE_HOLD_MS);
    });
    container.addEventListener('pointerup', () => cancelHold(true));
    container.addEventListener('pointercancel', () => cancelHold(false));
    container.addEventListener('pointerleave', () => cancelHold(false));

    container.addEventListener('contextmenu', (e) => {
      const tapBtn = e.target.closest('[data-q8020-tap]');
      if (!tapBtn) return;
      e.preventDefault();
      cancelHold(false);
      removeLastFromCell(tapBtn);
    });

    container.addEventListener('click', (e) => {
      if (Date.now() < suppressClickUntil) return;

      if (roundKey === 'gr2') {
        if (e.target.id === 'btn-sc2-go-gr1-scores') { switchTab('gr1-scores'); return; }
        if (e.target.id === 'btn-sc2-build-gr2') { rebuildRound('gr2', true); return; }
      }
      if (roundKey === 'gr1') {
        const abBtn = e.target.closest('[data-apply-ability-id]');
        if (abBtn) {
          const stuId = abBtn.dataset.applyAbilityId, val = Number(abBtn.dataset.applyAbilityVal);
          if (updateAthleteAbility(stuId, val, true)) {
            const stu = state.roster.find((s) => s.id === stuId);
            renderScoresPanel();
            showToast(`Applied post-GR 1 ability ${val.toFixed(1)} for ${stu?.name || 'fighter'}.`);
          }
          return;
        }
      }

      const tapBtn = e.target.closest('[data-q8020-tap]');
      if (tapBtn) {
        const boutId = tapBtn.dataset.q8020Bout;
        const side = tapBtn.dataset.q8020Side;
        const group = tapBtn.dataset.q8020Group;
        const key = tapBtn.dataset.q8020Key;
        const kind = tapBtn.dataset.q8020Kind || 'position';
        const cellKey = `${roundKey}:${boutId}:${side}:${group}:${key}`;
        const fighterKey = `${roundKey}:${boutId}:${side}`;
        const { rubric } = ensureBoutSideRubric(roundKey, boutId, side);
        const curVal = (rubric.quant[group] && rubric.quant[group][key]) || '';

        const prevRec = _quantBurstMap.get(cellKey);
        if (prevRec && prevRec.timerId) clearTimeout(prevRec.timerId);

        const res = applyQuantTap(curVal, kind, prevRec ? prevRec.burst : null, Date.now(), QUANT_LOCK_MS);
        rubric.quant[group][key] = res.value;

        if (res.burst) {
          updateQuantBtnVisual(tapBtn, res.value, true);
          const timerId = setTimeout(() => {
            const latest = _quantBurstMap.get(cellKey);
            if (latest && latest.timerId === timerId) {
              _quantBurstMap.delete(cellKey);
              if (tapBtn.isConnected) updateQuantBtnVisual(tapBtn, rubric.quant[group][key] || '', false);
            }
          }, QUANT_LOCK_MS);
          _quantBurstMap.set(cellKey, { burst: res.burst, timerId, btn: tapBtn });
          if (!_quantUndoMap.has(fighterKey)) _quantUndoMap.set(fighterKey, []);
          const stack = _quantUndoMap.get(fighterKey);
          const top = stack[stack.length - 1];
          if (!top || top.group !== group || top.key !== key) stack.push({ group, key });
        } else {
          _quantBurstMap.delete(cellKey);
          updateQuantBtnVisual(tapBtn, res.value, false);
        }

        syncBoutSide8020(roundKey, boutId, side);
        return;
      }

      const undoBtn = e.target.closest('[data-q8020-undo-quant]');
      if (undoBtn) {
        const boutId = undoBtn.dataset.q8020Bout;
        const side = undoBtn.dataset.q8020Side;
        const fighterKey = `${roundKey}:${boutId}:${side}`;
        const { rubric } = ensureBoutSideRubric(roundKey, boutId, side);
        const stack = _quantUndoMap.get(fighterKey) || [];
        let target = null;
        while (stack.length > 0) {
          const cand = stack[stack.length - 1];
          if (rubric.quant[cand.group] && rubric.quant[cand.group][cand.key]) {
            target = cand;
            break;
          }
          stack.pop();
        }
        if (!target) {
          // Fallback: find any non-empty cell
          for (const grp of ['positions', 'advancements', 'submissions']) {
            const found = Object.keys(rubric.quant[grp] || {}).reverse().find((k) => rubric.quant[grp][k]);
            if (found) { target = { group: grp, key: found }; break; }
          }
        }
        if (target) {
          const cellKey = `${roundKey}:${boutId}:${side}:${target.group}:${target.key}`;
          clearCellTimer(cellKey);
          const nextVal = popLastQuantMark(rubric.quant[target.group][target.key]);
          rubric.quant[target.group][target.key] = nextVal;
          if (!nextVal && stack.length > 0 && stack[stack.length - 1].group === target.group && stack[stack.length - 1].key === target.key) {
            stack.pop();
          }
          const btnEl = container.querySelector(`button[data-q8020-bout="${CSS.escape(boutId)}"][data-q8020-side="${side}"][data-q8020-group="${target.group}"][data-q8020-key="${CSS.escape(target.key)}"]`);
          updateQuantBtnVisual(btnEl, nextVal, false);
          syncBoutSide8020(roundKey, boutId, side);
        }
        return;
      }

      const clearBtn = e.target.closest('[data-q8020-clear-quant]');
      if (clearBtn) {
        const boutId = clearBtn.dataset.q8020Bout;
        const side = clearBtn.dataset.q8020Side;
        const prefix = `${roundKey}:${boutId}:${side}:`;
        for (const ck of [..._quantBurstMap.keys()]) {
          if (ck.startsWith(prefix)) clearCellTimer(ck);
        }
        _quantUndoMap.delete(`${roundKey}:${boutId}:${side}`);
        const { rubric } = ensureBoutSideRubric(roundKey, boutId, side);
        rubric.quant = createEmptyBoutSide8020().quant;
        const card = clearBtn.closest('.rounded-xl');
        if (card) {
          card.querySelectorAll('[data-q8020-tap]').forEach((b) => updateQuantBtnVisual(b, '', false));
        }
        syncBoutSide8020(roundKey, boutId, side);
        return;
      }

      const roeQuick = e.target.closest('[data-q8020-roe-set]');
      if (roeQuick) {
        const boutId = roeQuick.dataset.q8020Bout;
        const side = roeQuick.dataset.q8020Side;
        const val = Math.min(0, Math.max(-100, Number(roeQuick.dataset.q8020RoeSet) || 0));
        const { rubric } = ensureBoutSideRubric(roundKey, boutId, side);
        rubric.roeAdj = val;
        const roeInp = container.querySelector(`input[data-q8020-roe="1"][data-q8020-bout="${CSS.escape(boutId)}"][data-q8020-side="${side}"]`);
        if (roeInp) roeInp.value = String(val);
        const roeHdr = document.getElementById(`q8020-${roundKey}-${boutId}-${side}-roe-hdr`);
        if (roeHdr) {
          roeHdr.classList.toggle('text-[var(--error)]', val < 0);
          roeHdr.classList.toggle('text-[var(--muted-foreground)]', val >= 0);
        }
        syncBoutSide8020(roundKey, boutId, side);
      }
    });

    container.addEventListener('change', (e) => {
      if (roundKey === 'gr1' && e.target.dataset.postGr1Ability) {
        const stuId = e.target.dataset.postGr1Ability;
        if (updateAthleteAbility(stuId, e.target.value, true)) {
          const stu = state.roster.find((s) => s.id === stuId);
          renderScoresPanel();
          showToast(`Updated ${stu?.name || 'fighter'} ability to ${Number(e.target.value).toFixed(1)} for GR 2.`);
        }
        return;
      }
      if (e.target.dataset.q8020Qual) {
        const boutId = e.target.dataset.q8020Bout;
        const side = e.target.dataset.q8020Side;
        const dim = e.target.dataset.q8020Dim;
        const { rubric } = ensureBoutSideRubric(roundKey, boutId, side);
        rubric.qual[dim] = e.target.value;
        syncBoutSide8020(roundKey, boutId, side);
      }
    });

    container.addEventListener('input', (e) => {
      if (e.target.dataset.q8020Roe) {
        const boutId = e.target.dataset.q8020Bout;
        const side = e.target.dataset.q8020Side;
        const raw = e.target.value;
        let num = raw === '' || raw === '-' ? 0 : Number(raw);
        if (!Number.isFinite(num)) num = 0;
        if (num > 0) num = -Math.abs(num); // ROE deductions are 0 or negative
        num = Math.max(-100, Math.min(0, num));
        const { rubric } = ensureBoutSideRubric(roundKey, boutId, side);
        rubric.roeAdj = num;
        const roeHdr = document.getElementById(`q8020-${roundKey}-${boutId}-${side}-roe-hdr`);
        if (roeHdr) {
          roeHdr.classList.toggle('text-[var(--error)]', num < 0);
          roeHdr.classList.toggle('text-[var(--muted-foreground)]', num >= 0);
        }
        syncBoutSide8020(roundKey, boutId, side);
        return;
      }
      if (e.target.dataset.q8020Comment) {
        const boutId = e.target.dataset.q8020Bout;
        const side = e.target.dataset.q8020Side;
        const { rubric } = ensureBoutSideRubric(roundKey, boutId, side);
        rubric.comments = e.target.value;
        saveState();
        return;
      }
      if (e.target.dataset.q8020BoutNotes) {
        const boutId = e.target.dataset.q8020Bout;
        const map = getBoutScoresMap(roundKey);
        if (!map[boutId]) map[boutId] = {};
        map[boutId].boutNotes = e.target.value;
        saveState();
      }
    });

    // Finger & Stylus/Pen Handwriting Pad (PointerEvents: Apple Pencil, Surface Pen, Finger, Mouse)
    let activeDraw = null;
    container.addEventListener('pointerdown', (e) => {
      const cv = e.target.closest('canvas[data-notes-canvas="1"]');
      if (!cv || e.button === 2) return;
      e.preventDefault();
      try { cv.setPointerCapture(e.pointerId); } catch (_) {}
      const rect = cv.getBoundingClientRect();
      const nx = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
      const ny = Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height)));
      const boutId = cv.dataset.notesBout;
      const side = cv.dataset.notesSide;
      const color = cv.dataset.penColor || 'ink';
      const baseW = e.pointerType === 'pen'
        ? Math.max(1.5, Math.min(4.2, 1.5 + (Number(e.pressure) || 0.5) * 2.6))
        : (e.pointerType === 'touch' ? 2.5 : 2.2);
      const { rubric } = ensureBoutSideRubric(roundKey, boutId, side);
      if (!Array.isArray(rubric.notesStrokes)) rubric.notesStrokes = [];
      const stroke = { color, width: Math.round(baseW * 10) / 10, pts: [[Math.round(nx * 10000) / 10000, Math.round(ny * 10000) / 10000]] };
      rubric.notesStrokes.push(stroke);
      activeDraw = { cv, pointerId: e.pointerId, boutId, side, rubric, stroke, rect };
      redrawNotesCanvas(cv, rubric.notesStrokes);
    });

    container.addEventListener('pointermove', (e) => {
      if (!activeDraw || e.pointerId !== activeDraw.pointerId) return;
      e.preventDefault();
      const { cv, rubric, stroke, rect } = activeDraw;
      const nx = Math.round(Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width))) * 10000) / 10000;
      const ny = Math.round(Math.max(0, Math.min(1, (e.clientY - rect.top) / Math.max(1, rect.height))) * 10000) / 10000;
      const last = stroke.pts[stroke.pts.length - 1];
      if (!last || Math.hypot(nx - last[0], ny - last[1]) >= 0.0025) {
        stroke.pts.push([nx, ny]);
        redrawNotesCanvas(cv, rubric.notesStrokes);
      }
    });

    const finishDraw = (e) => {
      if (!activeDraw || (e && e.pointerId !== undefined && e.pointerId !== activeDraw.pointerId)) return;
      const { cv } = activeDraw;
      activeDraw = null;
      try { if (e && e.pointerId !== undefined) cv.releasePointerCapture(e.pointerId); } catch (_) {}
      saveState();
    };
    container.addEventListener('pointerup', finishDraw);
    container.addEventListener('pointercancel', finishDraw);

    container.addEventListener('click', (e) => {
      const modeBtn = e.target.closest('[data-notes-mode]');
      if (modeBtn) {
        const mode = modeBtn.dataset.notesMode;
        const pfx = modeBtn.dataset.notesPfx;
        const root = modeBtn.closest('[data-notes-root]');
        if (root) {
          root.querySelectorAll('[data-notes-mode]').forEach((b) => {
            const on = b.dataset.notesMode === mode;
            b.classList.toggle('bg-[var(--primary)]', on);
            b.classList.toggle('text-[var(--primary-foreground)]', on);
            b.classList.toggle('text-[var(--muted-foreground)]', !on);
          });
        }
        const drawPane = document.getElementById(`${pfx}-draw-pane`);
        const typePane = document.getElementById(`${pfx}-type-pane`);
        const drawTools = document.getElementById(`${pfx}-draw-tools`);
        if (drawPane) drawPane.classList.toggle('hidden', mode !== 'draw');
        if (typePane) typePane.classList.toggle('hidden', mode !== 'type');
        if (drawTools) drawTools.classList.toggle('hidden', mode !== 'draw');
        if (mode === 'draw') {
          const cv = document.getElementById(`${pfx}-canvas`);
          if (cv) requestAnimationFrame(() => hydrateNotesCanvases(container, roundKey));
        }
        return;
      }

      const colorBtn = e.target.closest('[data-notes-color]');
      if (colorBtn) {
        const pfx = colorBtn.dataset.notesPfx;
        const col = colorBtn.dataset.notesColor;
        const cv = document.getElementById(`${pfx}-canvas`);
        if (cv) cv.dataset.penColor = col;
        const tools = document.getElementById(`${pfx}-draw-tools`);
        if (tools) tools.querySelectorAll('[data-notes-color]').forEach((b) => b.classList.toggle('is-active', b.dataset.notesColor === col));
        return;
      }

      const undoInkBtn = e.target.closest('[data-notes-undo]');
      if (undoInkBtn) {
        const boutId = undoInkBtn.dataset.notesBout, side = undoInkBtn.dataset.notesSide, pfx = undoInkBtn.dataset.notesPfx;
        const { rubric } = ensureBoutSideRubric(roundKey, boutId, side);
        if (Array.isArray(rubric.notesStrokes) && rubric.notesStrokes.length > 0) {
          rubric.notesStrokes.pop();
          redrawNotesCanvas(document.getElementById(`${pfx}-canvas`), rubric.notesStrokes);
          saveState();
        }
        return;
      }

      const clearInkBtn = e.target.closest('[data-notes-clear]');
      if (clearInkBtn) {
        const boutId = clearInkBtn.dataset.notesBout, side = clearInkBtn.dataset.notesSide, pfx = clearInkBtn.dataset.notesPfx;
        const { rubric } = ensureBoutSideRubric(roundKey, boutId, side);
        rubric.notesStrokes = [];
        redrawNotesCanvas(document.getElementById(`${pfx}-canvas`), rubric.notesStrokes);
        saveState();
        return;
      }

      const subOpenBtn = e.target.closest('[data-sub-open]');
      if (subOpenBtn) {
        const bId = subOpenBtn.dataset.subBout, sKey = subOpenBtn.dataset.subSide;
        const alreadyOpen = state.activeSubDrawer && state.activeSubDrawer.roundKey === roundKey && state.activeSubDrawer.boutId === bId && state.activeSubDrawer.sideKey === sKey;
        state.activeSubDrawer = alreadyOpen ? null : { roundKey, boutId: bId, sideKey: sKey };
        if (roundKey === 'gr2') renderGr2ScoresPanel();
        else renderScoresPanel();
        return;
      }

      if (e.target.closest('[data-sub-close]')) {
        state.activeSubDrawer = null;
        if (roundKey === 'gr2') renderGr2ScoresPanel();
        else renderScoresPanel();
        return;
      }

      const subApplyBtn = e.target.closest('[data-sub-apply]');
      if (subApplyBtn) {
        replaceNoShowFighterInBout(subApplyBtn.dataset.subRound, subApplyBtn.dataset.subBout, subApplyBtn.dataset.subSide, subApplyBtn.dataset.subFighter);
      }
    });
  };

  // Global clickable Red / Yellow / No Flag cycle (syncs across Page 1 Roster, GR 1/2 Scores & Sub Pool)
  document.body.addEventListener('click', (e) => {
    const flagBtn = e.target.closest('[data-flag-student]');
    if (!flagBtn) return;
    e.stopPropagation();
    cycleAndSyncStudentFlag(flagBtn.dataset.flagStudent);
  });

  // No-Show Quick Sub Pool panel events (GR 1 & GR 2 Scores)
  const wireSubPoolPanel = (panelId, roundKey) => {
    const panel = document.getElementById(panelId);
    if (!panel) return;
    panel.addEventListener('click', (e) => {
      if (e.target.closest('[data-flag-student]')) return;
      const toggleBtn = e.target.closest('[data-subpool-toggle]');
      if (toggleBtn) {
        state.subPoolOpen[roundKey] = !(state.subPoolOpen[roundKey] !== false);
        renderSubPoolPanel(roundKey);
        return;
      }
      const clearBtn = e.target.closest('[data-subpool-clear-sel]');
      if (clearBtn) {
        state.subPoolSelected[roundKey] = null;
        renderSubPoolPanel(roundKey);
        return;
      }
      const pickBtn = e.target.closest('[data-subpool-pick]');
      if (pickBtn) {
        const fId = pickBtn.dataset.subpoolFighter;
        const prevId = state.subPoolSelected[roundKey];
        if (!prevId) {
          state.subPoolSelected[roundKey] = fId;
          renderSubPoolPanel(roundKey);
        } else if (prevId === fId) {
          state.subPoolSelected[roundKey] = null;
          renderSubPoolPanel(roundKey);
        } else {
          createQuickAdHocBoutFromPool(roundKey, prevId, fId);
        }
      }
    });
  };
  wireSubPoolPanel('gr1-sub-pool-panel', 'gr1');
  wireSubPoolPanel('gr2-sub-pool-panel', 'gr2');

  window.addEventListener('resize', () => {
    if (state.activeTab === 'gr1-scores') hydrateNotesCanvases(document.getElementById('scores-bouts-container'), 'gr1');
    else if (state.activeTab === 'gr2-scores') hydrateNotesCanvases(document.getElementById('scores2-bouts-container'), 'gr2');
  });
  window.addEventListener('themechange', () => {
    if (state.activeTab === 'gr1-scores') hydrateNotesCanvases(document.getElementById('scores-bouts-container'), 'gr1');
    else if (state.activeTab === 'gr2-scores') hydrateNotesCanvases(document.getElementById('scores2-bouts-container'), 'gr2');
  });

  const sc1Container = document.getElementById('scores-bouts-container');
  wireBout8020Container(sc1Container, 'gr1');

  document.getElementById('scores-official-tbody').addEventListener('change', (e) => {
    const stuId = e.target.dataset.postGr1Ability;
    if (!stuId) return;
    if (updateAthleteAbility(stuId, e.target.value, true)) {
      const stu = state.roster.find((s) => s.id === stuId);
      renderScoresPanel();
      showToast(`Updated ${stu?.name || 'fighter'} ability to ${Number(e.target.value).toFixed(1)} for GR 2.`);
    }
  });
  document.getElementById('btn-apply-suggested-abilities').addEventListener('click', () => {
    if (state.gr1.matchups.length === 0) return showToast('Build GR 1 matchups and enter scores first.');
    const applied = new Set();
    state.gr1.matchups.forEach((m) => {
      const sc = state.gr1BoutScores[m.id] || {};
      [
        { f: m.fighterA, opp: m.fighterB, sVal: sc.scoreA, oVal: sc.scoreB },
        { f: m.fighterB, opp: m.fighterA, sVal: sc.scoreB, oVal: sc.scoreA },
      ].forEach(({ f, opp, sVal, oVal }) => {
        if (applied.has(f.id)) return;
        const rosterStu = state.roster.find((x) => x.id === f.id);
        if (!rosterStu) return;
        const sug = suggestPostGr1Ability(rosterStu, sVal, opp, oVal);
        if (sug.delta !== 0) {
          updateAthleteAbility(rosterStu.id, sug.suggestedAbility, true);
          applied.add(f.id);
        }
      });
    });
    renderScoresPanel();
    showToast(applied.size > 0 ? `Updated post-GR 1 ability for ${applied.size} fighter(s). Ready to build GR 2!` : 'No pending ability adjustments suggested from current GR 1 scores.');
  });

  document.getElementById('btn-fill-sample-scores').addEventListener('click', () => {
    if (state.gr1.matchups.length === 0) return showToast('Build GR 1 matchups first.');
    populateSampleGr1Scores(); saveState(); renderScoresPanel(); showToast('Populated sample 80/20 GR 1 scores. Review post-GR 1 ability updates or build GR 2!');
  });
  document.getElementById('btn-export-scores-csv').addEventListener('click', () => exportRoundScoresCsv('gr1'));
  document.getElementById('btn-export-gr1-scored-pdf')?.addEventListener('click', () => exportScoredRoundPdf('gr1'));
  document.getElementById('btn-print-gr1-scored')?.addEventListener('click', () => printScoredRoundSheets('gr1'));
  document.getElementById('btn-build-gr2-from-scores').addEventListener('click', () => { rebuildRound('gr2', true); showToast(`Built ${state.gr2.matchups.length} GR 2 matchups using GR 1 scores, weight, updated ability & rematch avoidance.`); });

  // GR 2 Scores Events
  const sc2Container = document.getElementById('scores2-bouts-container');
  wireBout8020Container(sc2Container, 'gr2');
  document.getElementById('btn-fill-sample-gr2-scores').addEventListener('click', () => {
    if (state.gr2.matchups.length === 0) return showToast('Build GR 2 matchups first.');
    populateSampleGr2Scores(); saveState(); renderGr2ScoresPanel(); showToast('Populated sample 80/20 GR 2 scores. Ready for Final Grades!');
  });
  document.getElementById('btn-export-gr2-scores-csv').addEventListener('click', () => exportRoundScoresCsv('gr2'));
  document.getElementById('btn-export-gr2-scored-pdf')?.addEventListener('click', () => exportScoredRoundPdf('gr2'));
  document.getElementById('btn-print-gr2-scored')?.addEventListener('click', () => printScoredRoundSheets('gr2'));
  document.getElementById('btn-go-final-grades').addEventListener('click', () => switchTab('final-grades'));

  document.querySelectorAll('[data-export-scored-pdf]').forEach((btn) => {
    btn.addEventListener('click', () => exportScoredRoundPdf(btn.dataset.exportScoredPdf));
  });
  document.querySelectorAll('[data-print-scored-sheets]').forEach((btn) => {
    btn.addEventListener('click', () => printScoredRoundSheets(btn.dataset.printScoredSheets));
  });

  // Final Grades Events
  document.getElementById('fg-course-title').addEventListener('input', (e) => { state.fgCourseTitle = e.target.value; saveState(); });
  document.getElementById('fg-instructor').addEventListener('input', (e) => { state.sheetInstructor = e.target.value; saveState(); });
  document.getElementById('fg-go-section').addEventListener('input', (e) => { state.fgGoSection = e.target.value; saveState(); });
  document.getElementById('fg-tbody').addEventListener('input', (e) => {
    const studentId = e.target.dataset.fgStudent, field = e.target.dataset.fgField;
    if (!studentId || !field) return;
    if (!state.finalGradeOverrides[studentId]) state.finalGradeOverrides[studentId] = {};
    const raw = e.target.value;
    state.finalGradeOverrides[studentId][field] = raw === '' ? '' : Number(raw);
    saveState(); updateHeaderCounts();
    const rows = getFinalGradeRows(), row = rows.find((r) => r.id === studentId);
    if (row) {
      const fmtNum = (v) => (v === null || v === undefined ? '—' : String(v));
      const fmtPct = (v) => (v === null || v === undefined ? '—' : `${Number.isInteger(v) ? v : v.toFixed(1)}%`);
      const setEl = (id, text) => { const el = document.getElementById(id); if (el) el.textContent = text; };
      setEl(`fg-d-${studentId}`, fmtPct(row.quizGrade)); setEl(`fg-g-${studentId}`, fmtNum(row.gr1Total));
      setEl(`fg-h-${studentId}`, fmtNum(row.gr1Grade40)); setEl(`fg-k-${studentId}`, fmtNum(row.gr2Total));
      setEl(`fg-l-${studentId}`, fmtNum(row.gr2Grade50)); setEl(`fg-m-${studentId}`, fmtNum(row.finalRounded));
      setEl(`fg-o-${studentId}`, row.finalLetter);
    }
    updateFinalGradesSummaryOnly(rows);
  });
  document.getElementById('btn-fill-sample-quizzes').addEventListener('click', () => {
    if (state.roster.length === 0) return showToast('Roster is empty.');
    populateSampleQuizzes(); saveState(); renderFinalGradesPanel(); showToast('Filled sample Quiz scores (out of 15).');
  });
  document.getElementById('btn-download-grades-csv').addEventListener('click', () => {
    const rows = getFinalGradeRows();
    if (rows.length === 0) return showToast('Roster is empty.');
    downloadCsv(`PE_315_Final_Grades_${new Date().toISOString().slice(0, 10)}.csv`, [
      '#,Name,Sex,Weight,Quiz_Pts,Quiz_10%,GR1_Quant20,GR1_Qual80,GR1_Total,GR1_40%,GR2_Quant20,GR2_Qual80,GR2_Total,GR2_50%,Final_Grade,Letter',
      ...rows.map((r, i) => formatCsvRow([i + 1, r.name, r.sex, r.weight, r.quizPts ?? '', r.quizGrade ?? '', r.gr1Hop ?? '', r.gr1Grap ?? '', r.gr1Total ?? '', r.gr1Grade40 ?? '', r.gr2Outcomes ?? '', r.gr2Grap ?? '', r.gr2Total ?? '', r.gr2Grade50 ?? '', r.finalRounded ?? '', r.finalLetter === '—' ? '' : r.finalLetter])),
    ].join('\n'));
  });
  document.getElementById('btn-download-grades-xlsx').addEventListener('click', downloadFinalGradesXlsx);

  document.getElementById('sheet-course').addEventListener('input', (e) => { state.sheetCourse = e.target.value; saveState(); renderSheetsPanel(); });
  document.getElementById('sheet-instructor').addEventListener('input', (e) => { state.sheetInstructor = e.target.value; saveState(); renderSheetsPanel(); });
  document.getElementById('sheet-section').addEventListener('input', (e) => { state.sheetSection = e.target.value; saveState(); renderSheetsPanel(); });
  document.getElementById('sheet-gr').addEventListener('input', (e) => { currentRound().sheetGr = e.target.value; saveState(); renderSheetsPanel(); });
  document.getElementById('sheet-go').addEventListener('input', (e) => { currentRound().sheetGo = e.target.value; saveState(); renderSheetsPanel(); });
  document.getElementById('sheet-date').addEventListener('change', (e) => { currentRound().sheetDate = e.target.value; saveState(); renderSheetsPanel(); });
  document.getElementById('sheet-filter').addEventListener('change', (e) => { currentRound().sheetFilter = e.target.value; renderSheetsPanel(); });
  document.getElementById('sheet-blank-pages').addEventListener('change', (e) => { state.sheetBlankPages = Math.max(0, Number(e.target.value) || 0); saveState(); renderSheetsPanel(); });
  document.getElementById('sheet-include-adhoc').addEventListener('change', (e) => { state.sheetIncludeAdHoc = e.target.checked; saveState(); renderSheetsPanel(); });
  document.getElementById('sheet-include-scores').addEventListener('change', (e) => { state.sheetIncludeScores = e.target.checked; saveState(); renderSheetsPanel(); });
  document.getElementById('sheet-show-ability').addEventListener('change', (e) => { state.sheetShowAbility = e.target.checked; saveState(); renderSheetsPanel(); });
  document.getElementById('btn-print-sheets').addEventListener('click', () => {
    const rKey = currentRoundKey(), list = getApprovedSheetMatchups(rKey); if (list.length === 0) return showToast('Approve matchups before printing.');
    document.getElementById('print-only-container').innerHTML = buildPe315PagesMarkup(list, rKey); window.print();
  });
  document.getElementById('btn-download-sheets').addEventListener('click', downloadSheetsPdf);

  // Auth Screen Events
  const setAuthMode = (mode) => {
    const isLogin = mode === 'login';
    document.getElementById('auth-login-form').classList.toggle('hidden', !isLogin);
    document.getElementById('auth-register-form').classList.toggle('hidden', isLogin);
    document.getElementById('auth-tab-login').classList.toggle('bg-[var(--primary)]', isLogin);
    document.getElementById('auth-tab-login').classList.toggle('text-[var(--primary-foreground)]', isLogin);
    document.getElementById('auth-tab-login').classList.toggle('text-[var(--muted-foreground)]', !isLogin);
    document.getElementById('auth-tab-register').classList.toggle('bg-[var(--primary)]', !isLogin);
    document.getElementById('auth-tab-register').classList.toggle('text-[var(--primary-foreground)]', !isLogin);
    document.getElementById('auth-tab-register').classList.toggle('text-[var(--muted-foreground)]', isLogin);
    document.getElementById('auth-login-error').classList.add('hidden');
    document.getElementById('auth-reg-error').classList.add('hidden');
    document.getElementById('auth-reg-success').classList.add('hidden');
  };
  document.getElementById('auth-tab-login').addEventListener('click', () => setAuthMode('login'));
  document.getElementById('auth-tab-register').addEventListener('click', () => setAuthMode('register'));

  document.getElementById('auth-login-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const u = document.getElementById('auth-login-username').value;
    const p = document.getElementById('auth-login-password').value;
    const res = authenticateUser(db.users, u, p);
    const errEl = document.getElementById('auth-login-error');
    if (!res.ok) { errEl.textContent = res.error; errEl.classList.remove('hidden'); return; }
    errEl.classList.add('hidden');
    signInUser(res.user);
  });

  document.querySelectorAll('[data-quick-login]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const [u, p] = btn.dataset.quickLogin.split(':');
      const res = authenticateUser(db.users, u, p);
      if (res.ok) signInUser(res.user);
    });
  });

  document.getElementById('auth-register-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const res = registerUser(db.users, {
      displayName: document.getElementById('auth-reg-name').value,
      username: document.getElementById('auth-reg-username').value,
      password: document.getElementById('auth-reg-password').value,
      role: document.getElementById('auth-reg-role').value,
    });
    const errEl = document.getElementById('auth-reg-error');
    const okEl = document.getElementById('auth-reg-success');
    if (!res.ok) {
      okEl.classList.add('hidden');
      errEl.textContent = res.error;
      errEl.classList.remove('hidden');
      return;
    }
    errEl.classList.add('hidden');
    db.users.push(res.user);
    appendAuditLog(db, res.user, 'REQUEST_ACCESS', res.user, `Requested ${USER_ROLES[res.user.requestedRole]?.label || 'Instructor'} access`);
    persistDb();
    document.getElementById('auth-reg-password').value = '';
    okEl.innerHTML = `<div class="font-semibold text-[var(--success)]">Access Request Submitted</div><div><strong>${escHtml(res.user.displayName)}</strong> (<code class="font-mono">@${escHtml(res.user.username)}</code>) is now <strong>Pending Approval</strong>. A Course Director or Area Coordinator must approve your account in <em>Admin Analytics &rarr; User Access Control</em> before you can sign in.</div>`;
    okEl.classList.remove('hidden');
  });

  document.getElementById('btn-sign-out').addEventListener('click', signOutUser);

  // Class Context Selector Events (Year 2026-2050, Go A-H/Other, Section M1..T5/Other)
  const handleContextChange = () => {
    if (!currentUser) return;
    saveState();
    state.context.ownerUserId = currentUser.id;
    state.context.ownerDisplayName = currentUser.displayName;
    state.context.inspectingExternal = false;
    state.context.year = Number(document.getElementById('ctx-year').value) || 2026;
    state.context.goSelect = document.getElementById('ctx-go').value;
    state.context.goCustom = document.getElementById('ctx-go-custom').value.trim();
    state.context.sectionSelect = document.getElementById('ctx-section').value;
    state.context.sectionCustom = document.getElementById('ctx-section-custom').value.trim();
    loadContextSection();
    if (state.activeTab === 'admin') renderAdminPanel();
    else switchTab(state.activeTab);
    showToast(`Switched workspace to ${state.context.year} · Go ${activeGoValue()} · Section ${activeSectionValue()}.`);
  };
  document.getElementById('ctx-year').addEventListener('change', handleContextChange);
  document.getElementById('ctx-go').addEventListener('change', () => {
    document.getElementById('ctx-go-custom').classList.toggle('hidden', document.getElementById('ctx-go').value !== 'Other');
    handleContextChange();
  });
  document.getElementById('ctx-go-custom').addEventListener('change', handleContextChange);
  document.getElementById('ctx-section').addEventListener('change', () => {
    document.getElementById('ctx-section-custom').classList.toggle('hidden', document.getElementById('ctx-section').value !== 'Other');
    handleContextChange();
  });
  document.getElementById('ctx-section-custom').addEventListener('change', handleContextChange);

  document.getElementById('ctx-saved-sections').addEventListener('change', (e) => {
    const key = e.target.value;
    if (!key || !db.sections[key]) return;
    saveState();
    openSectionByKey(key);
    if (state.activeTab === 'admin') renderAdminPanel();
    else switchTab(state.activeTab);
  });
  document.getElementById('btn-exit-inspect').addEventListener('click', () => {
    if (!currentUser) return;
    state.context.ownerUserId = currentUser.id;
    state.context.ownerDisplayName = currentUser.displayName;
    state.context.inspectingExternal = false;
    restoreUserLastContext(currentUser);
    loadContextSection();
    switchTab('admin');
    showToast(`Returned to ${currentUser.displayName}'s workspace.`);
  });

  // Admin Analytics & Query Hub Events
  document.getElementById('btn-toggle-admin-filters').addEventListener('click', () => {
    const drawer = document.getElementById('admin-filters-drawer');
    const isHidden = drawer.classList.toggle('hidden');
    updateAdminFilterToggleLabel(!isHidden);
  });
  document.getElementById('btn-toggle-audit-log').addEventListener('click', () => {
    const drawer = document.getElementById('admin-audit-drawer');
    const isHidden = drawer.classList.toggle('hidden');
    document.getElementById('btn-toggle-audit-log').innerHTML = isHidden ? 'Audit Log &#9662;' : 'Hide Audit Log &#9652;';
  });
  document.getElementById('admin-users-tbody').addEventListener('click', (e) => {
    const approveBtn = e.target.closest('[data-user-approve]');
    if (approveBtn) {
      const uid = approveBtn.dataset.userApprove;
      const roleSel = document.querySelector(`select[data-user-role-select="${CSS.escape(uid)}"]`);
      const res = approveUserAccount(db, currentUser, uid, roleSel ? roleSel.value : null);
      if (!res.ok) return showToast(res.error);
      persistDb(); renderAdminUsersPanel(); updateHeaderCounts();
      showToast(`Approved ${res.user.displayName} as ${USER_ROLES[res.user.role].label}.`);
      return;
    }
    const denyBtn = e.target.closest('[data-user-deny]');
    if (denyBtn) {
      const res = denyPendingUser(db, currentUser, denyBtn.dataset.userDeny);
      if (!res.ok) return showToast(res.error);
      persistDb(); renderAdminUsersPanel(); updateHeaderCounts();
      showToast(`Denied & removed pending request for ${res.user.displayName}.`);
      return;
    }
    const revokeBtn = e.target.closest('[data-user-revoke]');
    if (revokeBtn) {
      const res = revokeUserAccount(db, currentUser, revokeBtn.dataset.userRevoke);
      if (!res.ok) return showToast(res.error);
      persistDb(); renderAdminUsersPanel(); updateHeaderCounts();
      showToast(`Revoked access for ${res.user.displayName}. Active sessions invalidated.`);
      return;
    }
    const restoreBtn = e.target.closest('[data-user-restore]');
    if (restoreBtn) {
      const res = restoreUserAccount(db, currentUser, restoreBtn.dataset.userRestore);
      if (!res.ok) return showToast(res.error);
      persistDb(); renderAdminUsersPanel(); updateHeaderCounts();
      showToast(`Restored access for ${res.user.displayName}.`);
    }
  });
  document.getElementById('admin-users-tbody').addEventListener('change', (e) => {
    const uid = e.target.dataset.userRoleSelect;
    if (!uid) return;
    const target = (db.users || []).find((u) => u.id === uid);
    if (!target) return;
    if (getUserStatus(target) === 'pending') {
      target.requestedRole = e.target.value;
      persistDb();
      return;
    }
    const res = updateUserRole(db, currentUser, uid, e.target.value);
    if (!res.ok) {
      e.target.value = target.role;
      return showToast(res.error);
    }
    persistDb(); renderAdminUsersPanel(); updateHeaderCounts();
    showToast(`Updated ${res.user.displayName}'s role to ${USER_ROLES[res.user.role].label}.`);
  });

  document.getElementById('btn-admin-run-nl').addEventListener('click', () => runAdminNaturalLanguageQuery(true));
  document.getElementById('admin-nl-query').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); runAdminNaturalLanguageQuery(true); } });
  document.querySelectorAll('[data-admin-preset]').forEach((btn) => {
    btn.addEventListener('click', () => {
      document.getElementById('admin-nl-query').value = btn.dataset.adminPreset;
      runAdminNaturalLanguageQuery(true);
    });
  });
  document.getElementById('btn-admin-apply-filters').addEventListener('click', () => {
    const f = readAdminFiltersFromUI();
    runAdminQueryAndRender(f, { highlight: true });
  });
  document.getElementById('btn-admin-reset-filters').addEventListener('click', () => {
    document.getElementById('admin-nl-query').value = '';
    const f = parseAdminQuery('');
    syncAdminFiltersToUI(f);
    runAdminQueryAndRender(f, { highlight: true });
  });
  document.getElementById('btn-admin-export-csv').addEventListener('click', exportAdminQueryCsv);
  document.getElementById('btn-admin-backup-json').addEventListener('click', downloadDatabaseBackup);
  document.getElementById('file-admin-import-json').addEventListener('change', (e) => {
    const file = e.target.files && e.target.files[0]; if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = safeJsonParse(String(reader.result || ''), null);
        const check = validateDatabasePayload(parsed);
        if (!check.valid) throw new Error(check.error || 'Invalid PE 315 backup file.');
        db = migrateDatabaseSchema(parsed);
        persistDb();
        renderAdminPanel();
        renderSavedSectionsDropdown();
        updateHeaderCounts();
        showToast(`Imported & verified backup (${Object.keys(db.sections).length} sections across ${db.users.length} accounts).`);
      } catch (err) { showToast(`Import failed: ${err.message}`); }
      e.target.value = '';
    };
    reader.readAsText(file);
  });
  document.getElementById('admin-sections-tbody').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-inspect-section]');
    if (!btn) return;
    const key = btn.dataset.inspectSection;
    if (!db.sections[key]) return;
    openSectionByKey(key);
    switchTab('roster');
  });
}

// =========================================================================
// AUTH, CONTEXT BAR & ADMIN ANALYTICS CONTROLLERS
// =========================================================================
function populateYearDropdowns() {
  const ctxYear = document.getElementById('ctx-year');
  const aqYear = document.getElementById('aq-year');
  ctxYear.innerHTML = YEARS_RANGE.map((y) => `<option value="${y}">${y}</option>`).join('');
  aqYear.innerHTML = `<option value="ALL">All Years</option>` + YEARS_RANGE.map((y) => `<option value="${y}">${y}</option>`).join('');
}

function renderSavedSectionsDropdown() {
  const sel = document.getElementById('ctx-saved-sections');
  if (!sel || !db || !currentUser) return;
  const ownSections = Object.values(db.sections)
    .filter((s) => s.ownerUserId === currentUser.id)
    .sort((a, b) => (b.year - a.year) || String(a.go).localeCompare(String(b.go)) || String(a.section).localeCompare(String(b.section)));
  const curKey = currentSectionKey();
  if (ownSections.length === 0) {
    sel.innerHTML = `<option value="">No saved sections yet</option>`;
    return;
  }
  sel.innerHTML = `<option value="">Jump to saved (${ownSections.length})…</option>` + ownSections.map((s) =>
    `<option value="${escHtml(s.key)}" ${s.key === curKey ? 'selected' : ''}>${s.year} · Go ${escHtml(s.go)} · ${escHtml(s.section)} (${(s.roster || []).length} stu)</option>`
  ).join('');
}

function syncContextBarUI() {
  document.getElementById('ctx-year').value = String(state.context.year);
  document.getElementById('ctx-go').value = state.context.goSelect;
  const goCust = document.getElementById('ctx-go-custom');
  goCust.value = state.context.goCustom || '';
  goCust.classList.toggle('hidden', state.context.goSelect !== 'Other');

  document.getElementById('ctx-section').value = state.context.sectionSelect;
  const secCust = document.getElementById('ctx-section-custom');
  secCust.value = state.context.sectionCustom || '';
  secCust.classList.toggle('hidden', state.context.sectionSelect !== 'Other');

  const inspectBanner = document.getElementById('admin-inspect-banner');
  if (state.context.inspectingExternal) {
    inspectBanner.classList.remove('hidden');
    document.getElementById('admin-inspect-text').textContent =
      `Admin Inspecting: ${state.context.ownerDisplayName} — ${state.context.year} · Go ${activeGoValue()} · Section ${activeSectionValue()}`;
  } else {
    inspectBanner.classList.add('hidden');
  }
  const statusEl = document.getElementById('ctx-save-status');
  const exists = Boolean(db && db.sections[currentSectionKey()]);
  if (statusEl) {
    statusEl.textContent = exists
      ? `Saved · ${state.context.year} · Go ${activeGoValue()} · ${activeSectionValue()}`
      : `New · ${state.context.year} · Go ${activeGoValue()} · ${activeSectionValue()}`;
  }
  renderSavedSectionsDropdown();
}

function openSectionByKey(key) {
  const rec = db.sections[key];
  if (!rec) return;
  state.context = {
    ownerUserId: rec.ownerUserId,
    ownerDisplayName: rec.ownerDisplayName,
    year: Number(rec.year) || 2026,
    goSelect: rec.goSelect || (GO_OPTIONS.includes(rec.go) ? rec.go : 'Other'),
    goCustom: rec.goCustom || (GO_OPTIONS.includes(rec.go) ? '' : rec.go),
    sectionSelect: rec.sectionSelect || (SECTION_OPTIONS.includes(rec.section) ? rec.section : 'Other'),
    sectionCustom: rec.sectionCustom || (SECTION_OPTIONS.includes(rec.section) ? '' : rec.section),
    inspectingExternal: rec.ownerUserId !== currentUser.id,
  };
  loadContextSection(rec);
  showToast(`Loaded ${rec.ownerDisplayName} · ${rec.year} · Go ${rec.go} · Section ${rec.section}.`);
}

function restoreUserLastContext(user) {
  const pref = (db.userPrefs && db.userPrefs[user.id]) || {};
  state.learning = pref.learning ? { ...createLearningState(), ...pref.learning } : createLearningState();
  if (pref.lastContext) {
    state.context = {
      ownerUserId: user.id,
      ownerDisplayName: user.displayName,
      year: Number(pref.lastContext.year) || 2026,
      goSelect: pref.lastContext.goSelect || 'A',
      goCustom: pref.lastContext.goCustom || '',
      sectionSelect: pref.lastContext.sectionSelect || 'M1',
      sectionCustom: pref.lastContext.sectionCustom || '',
      inspectingExternal: false,
    };
    return;
  }
  const firstOwn = Object.values(db.sections).find((s) => s.ownerUserId === user.id);
  if (firstOwn) {
    state.context = {
      ownerUserId: user.id,
      ownerDisplayName: user.displayName,
      year: Number(firstOwn.year) || 2026,
      goSelect: firstOwn.goSelect || 'A',
      goCustom: firstOwn.goCustom || '',
      sectionSelect: firstOwn.sectionSelect || 'M1',
      sectionCustom: firstOwn.sectionCustom || '',
      inspectingExternal: false,
    };
  } else {
    state.context = {
      ownerUserId: user.id,
      ownerDisplayName: user.displayName,
      year: Math.max(2026, new Date().getFullYear()),
      goSelect: 'A', goCustom: '',
      sectionSelect: 'M1', sectionCustom: '',
      inspectingExternal: false,
    };
  }
}

function signInUser(user) {
  if (getUserStatus(user) !== 'active') {
    signOutUser();
    return;
  }
  currentUser = user;
  try { localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify({ userId: user.id, sessionVersion: user.sessionVersion || 1 })); } catch (_) {}
  document.getElementById('auth-screen').classList.add('hidden');
  document.getElementById('app-shell').classList.remove('hidden');

  const roleMeta = USER_ROLES[user.role] || USER_ROLES.instructor;
  document.getElementById('header-user-name').textContent = user.displayName;
  document.getElementById('header-user-role').textContent = roleMeta.isAdmin ? `${roleMeta.label} · Admin` : roleMeta.label;
  document.getElementById('tab-sep-admin').classList.toggle('hidden', !roleMeta.isAdmin);
  document.getElementById('tab-btn-admin').classList.toggle('hidden', !roleMeta.isAdmin);

  restoreUserLastContext(user);
  loadContextSection();
  renderRoster();
  switchTab(roleMeta.isAdmin ? 'admin' : 'roster');
}

function signOutUser() {
  saveState();
  currentUser = null;
  try { localStorage.removeItem(SESSION_STORAGE_KEY); } catch (_) {}
  document.getElementById('app-shell').classList.add('hidden');
  document.getElementById('auth-screen').classList.remove('hidden');
  document.getElementById('auth-login-password').value = '';
}

function getAllInstructorNames() {
  const set = new Set();
  Object.values(db?.sections || {}).forEach((s) => { if (s.ownerDisplayName) set.add(s.ownerDisplayName); });
  return [...set].sort();
}

function syncAdminFiltersToUI(f) {
  document.getElementById('aq-timeframe').value = f.timeframe || 'all';
  document.getElementById('aq-year').value = f.year || 'ALL';
  document.getElementById('aq-round').value = f.round || 'ALL';
  document.getElementById('aq-sex').value = f.sex || 'ALL';
  document.getElementById('aq-instructor').value = f.instructor || 'ALL';
  document.getElementById('aq-go').value = f.go || 'ALL';
  document.getElementById('aq-section').value = f.section || 'ALL';
  document.getElementById('aq-wtlbs-op').value = f.weightLbsOp || 'none';
  document.getElementById('aq-wtlbs-val').value = f.weightLbsVal !== null && f.weightLbsVal !== undefined ? f.weightLbsVal : '';
  document.getElementById('aq-wtpct-op').value = f.weightPctOp || 'none';
  document.getElementById('aq-wtpct-val').value = f.weightPctVal !== null && f.weightPctVal !== undefined ? f.weightPctVal : '';
  document.getElementById('aq-ab-op').value = f.abilityOp || 'none';
  document.getElementById('aq-ab-val').value = f.abilityVal !== null && f.abilityVal !== undefined ? f.abilityVal : '';
  document.getElementById('aq-groupby').value = f.groupBy || 'none';
  document.getElementById('aq-only-double').checked = Boolean(f.onlyDouble);
  document.getElementById('aq-only-rematch').checked = Boolean(f.onlyRematch);
}

function readAdminFiltersFromUI() {
  const numOrNull = (v) => (v === '' || v === null || v === undefined || !Number.isFinite(Number(v)) ? null : Number(v));
  const nlText = document.getElementById('admin-nl-query').value || '';
  const intent = /final\s+grade/i.test(nlText) ? 'final_grades' : 'score_diff';
  return {
    timeframe: document.getElementById('aq-timeframe').value,
    year: document.getElementById('aq-year').value,
    round: document.getElementById('aq-round').value,
    sex: document.getElementById('aq-sex').value,
    instructor: document.getElementById('aq-instructor').value,
    go: document.getElementById('aq-go').value,
    section: document.getElementById('aq-section').value,
    weightLbsOp: document.getElementById('aq-wtlbs-op').value,
    weightLbsVal: numOrNull(document.getElementById('aq-wtlbs-val').value),
    weightPctOp: document.getElementById('aq-wtpct-op').value,
    weightPctVal: numOrNull(document.getElementById('aq-wtpct-val').value),
    abilityOp: document.getElementById('aq-ab-op').value,
    abilityVal: numOrNull(document.getElementById('aq-ab-val').value),
    groupBy: document.getElementById('aq-groupby').value,
    onlyDouble: document.getElementById('aq-only-double').checked,
    onlyRematch: document.getElementById('aq-only-rematch').checked,
    intent,
  };
}

let _lastAdminFilterCount = 0;

function updateAdminFilterToggleLabel(isOpen) {
  const btn = document.getElementById('btn-toggle-admin-filters');
  if (!btn) return;
  const open = isOpen !== undefined ? isOpen : !document.getElementById('admin-filters-drawer').classList.contains('hidden');
  const countTxt = _lastAdminFilterCount > 0 ? ` (${_lastAdminFilterCount} active)` : '';
  btn.innerHTML = `${open ? 'Hide' : 'Advanced'} Filters${countTxt} ${open ? '&#9652;' : '&#9662;'}`;
}

function runAdminNaturalLanguageQuery(highlight = false) {
  const text = document.getElementById('admin-nl-query').value;
  const parsed = parseAdminQuery(text, { instructors: getAllInstructorNames() });
  syncAdminFiltersToUI(parsed);
  runAdminQueryAndRender(parsed, { highlight });
}

function runAdminQueryAndRender(filters, opts = {}) {
  const res = executeAdminQuery(db, filters, MATCHMAKER_FNS, new Date());
  lastAdminResult = res;

  document.getElementById('admin-answer-text').textContent = res.answerText;
  const pills = [];
  if (filters.timeframe === 'last_year') pills.push('Last 12 Months');
  else if (filters.timeframe === 'last_6m') pills.push('Last 6 Months');
  else if (filters.timeframe === 'last_90d') pills.push('Last 90 Days');
  else if (filters.year !== 'ALL') pills.push(`Year ${filters.year}`);
  if (filters.round !== 'ALL') pills.push(filters.round);
  if (filters.sex !== 'ALL') pills.push(filters.sex === 'M' ? 'Male (M)' : 'Female (F)');
  if (filters.instructor !== 'ALL') pills.push(filters.instructor);
  if (filters.go !== 'ALL') pills.push(`Go ${filters.go}`);
  if (filters.section !== 'ALL') pills.push(`Sec ${filters.section}`);
  if (filters.weightLbsOp !== 'none' && filters.weightLbsVal !== null) pills.push(`Wt Diff ${filters.weightLbsOp} ${filters.weightLbsVal} lbs`);
  if (filters.weightPctOp !== 'none' && filters.weightPctVal !== null) pills.push(`Wt Diff ${filters.weightPctOp} ${filters.weightPctVal}%`);
  if (filters.abilityOp !== 'none' && filters.abilityVal !== null) pills.push(`Ability Diff ${filters.abilityOp} ${filters.abilityVal}`);
  if (filters.onlyDouble) pills.push('Double-Fighters');
  if (filters.onlyRematch) pills.push('Rematches');
  if (filters.groupBy !== 'none') pills.push(`Grouped by ${filters.groupBy}`);

  _lastAdminFilterCount = pills.length;
  updateAdminFilterToggleLabel();

  document.getElementById('admin-filter-pills').innerHTML = (pills.length ? pills : ['All Records']).map((p) =>
    `<span class="px-2 py-0.5 rounded-full text-[11px] font-mono bg-[var(--secondary)] text-[var(--secondary-foreground)] border border-[var(--border)]">${escHtml(p)}</span>`
  ).join('');

  const statusEl = document.getElementById('admin-query-status');
  if (statusEl) {
    const tStr = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    const matchCount = filters.intent === 'final_grades'
      ? `${res.gradeSummary.gradedCount} graded student${res.gradeSummary.gradedCount === 1 ? '' : 's'}`
      : `${res.summary.scoredCount} scored bout${res.summary.scoredCount === 1 ? '' : 's'}`;
    statusEl.textContent = `Updated ${tStr} · ${matchCount}`;
  }

  if (opts.highlight) {
    const box = document.getElementById('admin-answer-box');
    if (box) {
      box.classList.remove('bout-highlight');
      void box.offsetWidth;
      box.classList.add('bout-highlight');
      box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    }
  }

  const s = res.summary;
  document.getElementById('aq-kpi-bouts').textContent = String(s.scoredCount);
  document.getElementById('aq-kpi-absdiff').textContent = s.avgAbsScoreDiff !== null ? `${s.avgAbsScoreDiff} pts` : '—';
  document.getElementById('aq-kpi-heavier-adv').textContent = s.avgHeavierAdv !== null ? `${s.avgHeavierAdv >= 0 ? '+' : ''}${s.avgHeavierAdv} pts` : '—';
  document.getElementById('aq-kpi-heavier-win').textContent = s.heavierWinRatePct !== null ? `${s.heavierWinRatePct}%` : '—';
  document.getElementById('aq-kpi-baseline').textContent = res.baselineSummary && res.baselineSummary.avgAbsScoreDiff !== null ? `${res.baselineSummary.avgAbsScoreDiff} pts` : '—';
  document.getElementById('aq-kpi-final').textContent = res.gradeSummary.meanFinal !== null ? `${res.gradeSummary.meanFinal} (${pe315FinalLetterGrade(Math.round(res.gradeSummary.meanFinal))})` : '—';

  // Group breakdown table
  const gPanel = document.getElementById('admin-group-panel');
  if (res.groups.length > 0) {
    gPanel.classList.remove('hidden');
    document.getElementById('admin-group-tbody').innerHTML = res.groups.map((g) => `
      <tr>
        <td class="py-2 px-3 font-semibold text-[var(--foreground)]">${escHtml(g.label)}</td>
        <td class="py-2 px-3 font-mono">${g.scoredCount}</td>
        <td class="py-2 px-3 font-mono">${g.avgAbsScoreDiff !== null ? `${g.avgAbsScoreDiff} pts` : '—'}</td>
        <td class="py-2 px-3 font-mono">${g.avgHeavierAdv !== null ? `${g.avgHeavierAdv >= 0 ? '+' : ''}${g.avgHeavierAdv} pts` : '—'}</td>
        <td class="py-2 px-3 font-mono">${g.heavierWinRatePct !== null ? `${g.heavierWinRatePct}%` : '—'}</td>
        <td class="py-2 px-3 font-mono">${g.avgBoutScore !== null ? g.avgBoutScore : '—'}</td>
        <td class="py-2 px-3 font-mono font-bold">${g.meanFinal !== null ? `${g.meanFinal} (${pe315FinalLetterGrade(Math.round(g.meanFinal))})` : '—'}</td>
      </tr>`).join('');
  } else {
    gPanel.classList.add('hidden');
  }

  // Matching bouts table
  document.getElementById('admin-bouts-count').textContent = `${res.matchedBouts.length} bout(s)`;
  const bTbody = document.getElementById('admin-bouts-tbody');
  if (res.matchedBouts.length === 0) {
    bTbody.innerHTML = `<tr><td colspan="9" class="py-6 text-center text-xs text-[var(--muted-foreground)]">No bouts match the current query filters.</td></tr>`;
  } else {
    bTbody.innerHTML = res.matchedBouts.map((b) => `
      <tr class="hover:bg-[var(--background)]/60">
        <td class="py-2 px-2.5 font-mono text-[var(--muted-foreground)] whitespace-nowrap">${escHtml(b.date)}</td>
        <td class="py-2 px-2.5 font-mono whitespace-nowrap">${b.year}·${escHtml(b.go)}·${escHtml(b.section)}</td>
        <td class="py-2 px-2.5 whitespace-nowrap">${escHtml(b.instructor)}</td>
        <td class="py-2 px-2.5 font-mono font-semibold">${escHtml(b.round)}</td>
        <td class="py-2 px-2.5">${escHtml(b.fighterAName)} <span class="font-mono text-[var(--muted-foreground)]">(${formatWeightShort(b.fighterAWeight)}lb · ${b.scoreA ?? '—'})</span></td>
        <td class="py-2 px-2.5">${escHtml(b.fighterBName)} <span class="font-mono text-[var(--muted-foreground)]">(${formatWeightShort(b.fighterBWeight)}lb · ${b.scoreB ?? '—'})</span></td>
        <td class="py-2 px-2.5 font-mono whitespace-nowrap">${b.weightDiffLbs} lb (${b.weightDiffPct}%)</td>
        <td class="py-2 px-2.5 font-mono font-bold">${b.absScoreDiff !== null ? `${b.absScoreDiff} pts` : '—'}</td>
        <td class="py-2 px-2.5 font-mono">${b.heavierScoreAdvantage !== null ? `${b.heavierScoreAdvantage >= 0 ? '+' : ''}${b.heavierScoreAdvantage}` : '—'}</td>
      </tr>`).join('');
  }
}

function renderAdminUsersPanel() {
  const users = (db?.users || []).slice();
  const order = { pending: 0, active: 1, revoked: 2 };
  users.sort((a, b) => (order[getUserStatus(a)] - order[getUserStatus(b)]) || a.displayName.localeCompare(b.displayName));

  const pendingCount = users.filter((u) => getUserStatus(u) === 'pending').length;
  const activeCount = users.filter((u) => getUserStatus(u) === 'active').length;
  const revokedCount = users.filter((u) => getUserStatus(u) === 'revoked').length;

  const badge = document.getElementById('admin-pending-badge');
  if (pendingCount > 0) {
    badge.textContent = `${pendingCount} Pending Approval`;
    badge.classList.remove('hidden');
  } else {
    badge.classList.add('hidden');
  }
  document.getElementById('admin-users-summary').textContent = `${activeCount} active · ${pendingCount} pending · ${revokedCount} revoked`;

  const tbody = document.getElementById('admin-users-tbody');
  tbody.innerHTML = users.map((u) => {
    const st = getUserStatus(u);
    const isSelf = currentUser && u.id === currentUser.id;
    const statusPill = st === 'pending'
      ? `<span class="px-2 py-0.5 rounded-full text-[11px] font-bold border border-[var(--warning)] text-[var(--warning)] bg-[var(--background)]">PENDING</span>`
      : st === 'revoked'
        ? `<span class="px-2 py-0.5 rounded-full text-[11px] font-bold border border-[var(--error)] text-[var(--error)] bg-[var(--background)]">REVOKED</span>`
        : `<span class="px-2 py-0.5 rounded-full text-[11px] font-bold border border-[var(--success)] text-[var(--success)] bg-[var(--background)]">ACTIVE</span>`;

    const selectedRole = st === 'pending' ? (u.requestedRole || 'instructor') : (u.role || 'instructor');
    const roleOptions = Object.values(USER_ROLES).map((r) =>
      `<option value="${r.id}" ${selectedRole === r.id ? 'selected' : ''}>${escHtml(r.label)}${r.isAdmin ? ' (Admin)' : ''}</option>`
    ).join('');

    const auditNote = st === 'pending'
      ? `Requested ${USER_ROLES[u.requestedRole]?.label || 'Instructor'}`
      : st === 'revoked'
        ? `Revoked by ${escHtml(u.revokedBy || 'Admin')}`
        : `Approved by ${escHtml(u.approvedBy || 'System')}`;

    let actions = '';
    if (st === 'pending') {
      actions = `
        <button type="button" data-user-approve="${escHtml(u.id)}" class="px-2.5 py-1 rounded text-xs font-semibold bg-[var(--primary)] text-[var(--primary-foreground)] hover:opacity-90 cursor-pointer">Approve</button>
        <button type="button" data-user-deny="${escHtml(u.id)}" class="px-2.5 py-1 rounded text-xs font-medium text-[var(--error)] border border-[var(--border)] bg-[var(--background)] hover:bg-[var(--secondary)] cursor-pointer">Deny</button>`;
    } else if (st === 'active') {
      actions = isSelf
        ? `<span class="text-[11px] text-[var(--muted-foreground)] italic">Current session</span>`
        : `<button type="button" data-user-revoke="${escHtml(u.id)}" class="px-2.5 py-1 rounded text-xs font-medium text-[var(--error)] border border-[var(--border)] bg-[var(--background)] hover:bg-[var(--secondary)] cursor-pointer">Revoke Access</button>`;
    } else {
      actions = `<button type="button" data-user-restore="${escHtml(u.id)}" class="px-2.5 py-1 rounded text-xs font-medium bg-[var(--secondary)] text-[var(--secondary-foreground)] border border-[var(--border)] hover:opacity-80 cursor-pointer">Restore Access</button>`;
    }

    return `
      <tr class="hover:bg-[var(--background)]/60 ${st === 'revoked' ? 'opacity-65' : ''}">
        <td class="py-2 px-3">
          <div class="font-semibold text-[var(--foreground)]">${escHtml(u.displayName)} ${isSelf ? '<span class="text-[11px] font-normal text-[var(--muted-foreground)]">(You)</span>' : ''}</div>
          <div class="text-[11px] font-mono text-[var(--muted-foreground)]">@${escHtml(u.username)}</div>
        </td>
        <td class="py-2 px-3">${statusPill}</td>
        <td class="py-2 px-3">
          <select data-user-role-select="${escHtml(u.id)}" ${st === 'revoked' ? 'disabled' : ''} class="px-2 py-1 rounded text-xs bg-[var(--background)] text-[var(--foreground)] border border-[var(--border)] cursor-pointer disabled:opacity-50">${roleOptions}</select>
        </td>
        <td class="py-2 px-3 text-[11px] text-[var(--muted-foreground)]">${auditNote}</td>
        <td class="py-2 px-3 text-right whitespace-nowrap space-x-1.5">${actions}</td>
      </tr>`;
  }).join('');

  const auditList = document.getElementById('admin-audit-list');
  const logs = Array.isArray(db?.auditLog) ? db.auditLog : [];
  auditList.innerHTML = logs.length === 0
    ? `<div>No access events logged yet.</div>`
    : logs.slice(0, 40).map((ev) => {
        const ts = ev.at ? ev.at.replace('T', ' ').slice(0, 19) : '';
        return `<div>[${escHtml(ts)}] <strong class="text-[var(--foreground)]">${escHtml(ev.action)}</strong> · ${escHtml(ev.actorName)} &rarr; ${escHtml(ev.targetName)} (@${escHtml(ev.targetUsername)}): ${escHtml(ev.detail)}</div>`;
      }).join('');
}

function renderAdminPanel() {
  updateHeaderCounts();
  renderAdminUsersPanel();
  // Populate instructor, Go, and Section filter dropdowns dynamically (including any custom "Other" values)
  const instSel = document.getElementById('aq-instructor');
  const prevInst = instSel.value || 'ALL';
  const instructors = getAllInstructorNames();
  instSel.innerHTML = `<option value="ALL">All Instructors</option>` + instructors.map((name) => `<option value="${escHtml(name)}">${escHtml(name)}</option>`).join('');
  if (instructors.includes(prevInst)) instSel.value = prevInst;

  const goSel = document.getElementById('aq-go');
  const prevGo = goSel.value || 'ALL';
  const allGos = [...new Set(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', ...Object.values(db?.sections || {}).map((s) => s.go).filter(Boolean)])];
  goSel.innerHTML = `<option value="ALL">All GOs</option>` + allGos.map((g) => `<option value="${escHtml(g)}">${escHtml(g)}</option>`).join('');
  if (allGos.includes(prevGo)) goSel.value = prevGo;

  const secSel = document.getElementById('aq-section');
  const prevSec = secSel.value || 'ALL';
  const allSecs = [...new Set(['M1', 'M3', 'M5', 'T1', 'T3', 'T5', ...Object.values(db?.sections || {}).map((s) => s.section).filter(Boolean)])];
  secSel.innerHTML = `<option value="ALL">All Sections</option>` + allSecs.map((s) => `<option value="${escHtml(s)}">${escHtml(s)}</option>`).join('');
  if (allSecs.includes(prevSec)) secSel.value = prevSec;

  // All Saved Course Sections directory
  const sections = Object.values(db?.sections || {}).sort((a, b) => (b.year - a.year) || String(a.go).localeCompare(String(b.go)) || String(a.section).localeCompare(String(b.section)));
  document.getElementById('admin-sections-count').textContent = `${sections.length} saved section(s)`;
  const allGrades = flattenDatabaseGrades(db, MATCHMAKER_FNS);
  document.getElementById('admin-sections-tbody').innerHTML = sections.length === 0
    ? `<tr><td colspan="8" class="py-6 text-center text-xs text-[var(--muted-foreground)]">No saved sections in database yet.</td></tr>`
    : sections.map((sec) => {
        const secGrades = allGrades.filter((g) => g.sectionKey === sec.key && g.finalRounded !== null);
        const mean = secGrades.length ? (secGrades.reduce((a, b) => a + b.finalRounded, 0) / secGrades.length).toFixed(1) : null;
        return `
          <tr class="hover:bg-[var(--background)]/60">
            <td class="py-2 px-3 font-mono font-semibold">${sec.year}</td>
            <td class="py-2 px-3 font-mono">Go ${escHtml(sec.go)}</td>
            <td class="py-2 px-3 font-mono">${escHtml(sec.section)}</td>
            <td class="py-2 px-3 font-medium text-[var(--foreground)]">${escHtml(sec.ownerDisplayName || 'Unknown')}</td>
            <td class="py-2 px-3 font-mono">${(sec.roster || []).length}</td>
            <td class="py-2 px-3 font-mono">${(sec.gr1Matchups || []).length} / ${(sec.gr2Matchups || []).length}</td>
            <td class="py-2 px-3 font-mono font-bold">${mean !== null ? `${mean} (${pe315FinalLetterGrade(Math.round(Number(mean)))})` : '—'}</td>
            <td class="py-2 px-3 text-right"><button type="button" data-inspect-section="${escHtml(sec.key)}" class="px-2.5 py-1 rounded text-xs font-medium bg-[var(--secondary)] text-[var(--secondary-foreground)] border border-[var(--border)] hover:opacity-80 cursor-pointer">Inspect</button></td>
          </tr>`;
      }).join('');

  runAdminNaturalLanguageQuery();
}

function exportAdminQueryCsv() {
  if (!lastAdminResult || lastAdminResult.matchedBouts.length === 0) return showToast('No matching bouts to export.');
  const lines = [
    'Date,Year,Go,Section,Instructor,Round,Sex,Blue_Fighter,Blue_Wt,Blue_Score,Gray_Fighter,Gray_Wt,Gray_Score,Wt_Diff_Lbs,Wt_Diff_Pct,Ability_Diff,Abs_Score_Diff,Heavier_Score_Adv',
    ...lastAdminResult.matchedBouts.map((b) => formatCsvRow([
      b.date, b.year, b.go, b.section, b.instructor, b.round, b.sex,
      b.fighterAName, b.fighterAWeight, b.scoreA ?? '',
      b.fighterBName, b.fighterBWeight, b.scoreB ?? '',
      b.weightDiffLbs, b.weightDiffPct, b.abilityDiff, b.absScoreDiff ?? '', b.heavierScoreAdvantage ?? '',
    ])),
  ];
  downloadCsv(`PE_315_Admin_Query_${new Date().toISOString().slice(0, 10)}.csv`, lines.join('\n'));
  showToast(`Exported ${lastAdminResult.matchedBouts.length} matching bout(s) to CSV.`);
}

function downloadDatabaseBackup() {
  const blob = new Blob([JSON.stringify(db, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url;
  a.download = `PE_315_Course_Database_Backup_${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a); a.click(); document.body.removeChild(a); URL.revokeObjectURL(url);
  showToast('Downloaded full course database backup (.json).');
}

(async function init() {
  populateYearDropdowns();
  connectOmarchyThemeStream();
  await loadOrCreateDb();
  wireEvents();

  let restored = null;
  try {
    const sess = safeJsonParse(localStorage.getItem(SESSION_STORAGE_KEY) || '', null);
    restored = isSessionValid(db, sess);
  } catch (_) {}

  if (restored) {
    signInUser(restored);
  } else {
    try { localStorage.removeItem(SESSION_STORAGE_KEY); } catch (_) {}
    document.getElementById('auth-screen').classList.remove('hidden');
    document.getElementById('app-shell').classList.add('hidden');
  }
})();
