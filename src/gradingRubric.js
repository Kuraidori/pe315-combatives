/**
 * PE 315 Combatives — 80/20 (+/-) Ground GR Grading Engine
 *
 * Exact specification extracted from PE315_Combatives_Ground_GR_Gradesheet_v6.xlsx
 * ("Rubric Reference", "Ground GR 1", and "Ground GR 2" tabs).
 *
 * - Qualitative Pool: 80 pts max (5 dimensions x 16 pts max across 11 +/- tiers)
 * - Quantitative Pool: 20 pts max cap (/ = 5 pts, + = 10 pts)
 * - ROE / Safety / Bearing Deduction: default 0, accepts negative adjustments
 * - Standard Academic Grade Scale: 93+ A, 90+ A-, 87+ B+, 83+ B, 80+ B-,
 *   77+ C+, 73+ C, 70+ C-, 60+ D, <60 F
 *
 * Zero dependencies. Runs in browser and Node.js.
 */

const QUANT_MAX = 20;
const QUAL_MAX = 80;
const QUANT_PTS_SLASH = 5;
const QUANT_PTS_PLUS = 10;

const QUANT_SUBMISSION_ROWS = [
  { key: 'armbar', label: 'Armbar' },
  { key: 'americana', label: 'Americana' },
  { key: 'kimura', label: 'Kimura' },
  { key: 'choke', label: 'Choke' },
];

const QUANT_SUBMISSION_COLS = [
  { key: 'guard', label: 'Guard' },
  { key: 'sideMt', label: 'Side Mt' },
  { key: 'frontMt', label: 'Front Mt' },
  { key: 'kneeRear', label: 'Knee/Rear' },
];

const QUANT_ADVANCEMENTS = [
  { key: 'sweep', label: 'Sweep' },
  { key: 'pass', label: 'Pass' },
  { key: 'escapeRev', label: 'Escape/Rev' },
  { key: 'takeBack', label: 'Take Back' },
];

const QUANT_POSITIONS = [
  { key: 'sideMt', label: 'Side Mt' },
  { key: 'kneeMt', label: 'Knee Mt' },
  { key: 'frontMt', label: 'Front Mt' },
  { key: 'rearFig4', label: 'Rear/Fig 4' },
];

const QUALITATIVE_TIERS = [
  { code: 'A',  label: 'Excellent (Mastery)',                    points: 16   },
  { code: 'A-', label: 'Mostly Excellent (1–2 minor holes)',     points: 15   },
  { code: 'B+', label: 'Very Good (2–3 small consistent)',       points: 14   },
  { code: 'B',  label: 'Good (Solid, multiple minor holes)',     points: 13.5 },
  { code: 'B-', label: 'Good-Minus (Mostly good, some bad)',     points: 13   },
  { code: 'C+', label: 'Fair-Plus (More good, glaring hole)',    points: 12   },
  { code: 'C',  label: 'Fair / Average (Mixed bag)',             points: 11.5 },
  { code: 'C-', label: 'Fair-Minus (Mostly bad, glimpses)',      points: 11   },
  { code: 'D',  label: 'Deficient (Mostly bad / accidental)',    points: 9.5  },
  { code: 'F',  label: 'Abysmal (No structure / reckless)',      points: 4    },
  { code: '0',  label: 'Non-Participation',                      points: 0    },
];

const QUALITATIVE_TIER_MAP = QUALITATIVE_TIERS.reduce((acc, t) => {
  acc[t.code] = t;
  return acc;
}, {});

/**
 * Exact 5 qualitative dimensions and all 55 verbatim Key Characteristics strings
 * from Rubric Reference (B19:L23).
 */
const QUALITATIVE_DIMENSIONS = [
  {
    key: 'basePosture',
    num: 1,
    shortLabel: '1. Base & Posture',
    label: '1. Base, Posture & Structure',
    characteristics: {
      'A':  'GD: Upper/lower body linked, active leg barrier (DP) or upright/square base (NDP). TOP: Controlled weight/posts (DP); hips loaded, fights to face (NDP).',
      'A-': 'Mostly excellent base, posture & alignment; 1–2 minor lapses during scrambles but recovers immediately.',
      'B+': 'Very good structure & posture; 2–3 small consistent holes (e.g., slight lean or brief guard opening) under heavy pressure.',
      'B':  'Solid base & posture overall, with multiple minor alignment lapses that require resetting.',
      'B-': 'Mostly good base & structure, but shows a consistent bad habit (e.g., occasional sitting back or dropping head).',
      'C+': 'More good than bad in base/posture, but has 1–2 glaring structural holes opponent can exploit.',
      'C':  'Mixed bag: holds base/posture in static moments, but loses alignment or opens guard/space under moderate pressure.',
      'C-': 'Mostly poor base/posture with occasional glimpses of upright alignment or proper framing.',
      'D':  'Frequently surrenders base/posture; only holds structure momentarily or when opponent gives it away.',
      'F':  'Gives up base, sits on hip/butt, postures forward thru midline; legs dead/floppy, turns away, or flops over.',
      '0':  'Non-participation or refusal to engage.',
    },
  },
  {
    key: 'handFighting',
    num: 2,
    shortLabel: '2. Hand-Fight & Control',
    label: '2. Hand-Fighting, Control & Pressure',
    characteristics: {
      'A':  'Proactive hand-fighting, hip/post control & purposeful pressure (DP); strategic frames to alleviate pressure & disrupt (NDP).',
      'A-': 'Mostly proactive hand-fighting, pressure & framing; 1–2 brief moments of conceding grips or space.',
      'B+': 'Very good hand-fighting & control; 2–3 small consistent lapses in closing space or breaking grips.',
      'B':  'Good hand-fighting & pressure overall, with multiple minor space gaps during transitions.',
      'B-': 'Mostly good control/framing, but consistently leaves a gap or delays hand-fighting in specific spots.',
      'C+': 'More good than bad in control/pressure, but has glaring holes (e.g., reaching or floating hands under fatigue).',
      'C':  'Mixed bag: reactive hand-fighting; applies intermittent pressure or frames, but concedes grips and space.',
      'C-': 'Mostly weak control/hand-fighting with occasional glimpses of solid framing or hip control.',
      'D':  'Minimal hand-fighting; reacts late, leaves floating hands/limbs, or relies on strength over frames/wedges.',
      'F':  'Floating/useless hands, reaches thru centerline, digs arm in closed guard; crumbles under pressure or watches escapes.',
      '0':  'Non-participation or refusal to engage.',
    },
  },
  {
    key: 'anglesTransitions',
    num: 3,
    shortLabel: '3. Angles & Transitions',
    label: '3. Angles, Transitions & Chaining',
    characteristics: {
      'A':  'Creates/exploits angles, removes posts before sweeping/passing, links attacks together with calculated risk & bailout sense.',
      'A-': 'Mostly sharp angles & chained transitions; 1–2 missed secondary openings or slight timing delays.',
      'B+': 'Very good angle creation & transitions; 2–3 small consistent misses on follow-up chains or post removal.',
      'B':  'Good single transitions & angle awareness, with multiple minor missed opportunities to chain attacks.',
      'B-': 'Mostly good movement/transitions, but occasionally forces an un-set sweep/pass or misses open-guard cues.',
      'C+': 'More good than bad in transitions, but has glaring holes (e.g., stalls on open guard or ignores posts).',
      'C':  'Mixed bag: attempts sweeps, passes, or escapes in isolation; occasionally notices openings but struggles to chain.',
      'C-': 'Mostly reactive/static transitions with occasional glimpses of angle creation or purposeful movement.',
      'D':  'Rarely creates angles or exploits openings; forces low-percentage moves without setup or post removal.',
      'F':  'Oblivious to angles/open guard; passes on both knees, sweeps without removing posts, or throws reckless moves.',
      '0':  'Non-participation or refusal to engage.',
    },
  },
  {
    key: 'submissionThreat',
    num: 4,
    shortLabel: '4. Sub Threat & Defense',
    label: '4. Submission Threat & Defense',
    characteristics: {
      'A':  'Actively isolates appendages with wedges/grips (DP); recognizes threats early and mounts timely, sound defense (NDP).',
      'A-': 'Mostly strong limb isolation & early defense; 1–2 minor telegraphing or half-beat late defensive reactions.',
      'B+': 'Very good sub awareness & defense; 2–3 small consistent technical gaps in finishing mechanics or early frames.',
      'B':  'Good sub threat/defense overall, with multiple minor lapses in grip isolation or secondary defense.',
      'B-': 'Mostly sound sub offense/defense, but occasionally leaves a limb exposed or forces a loose attack.',
      'C+': 'More good than bad in sub awareness, but has a glaring defensive hole or misses obvious isolation cues.',
      'C':  'Mixed bag: recognizes obvious threats or attacks occasionally, but telegraphs setups or defends a beat late.',
      'C-': 'Mostly poor sub awareness/defense with occasional glimpses of recognizing a threat or isolating a limb.',
      'D':  'Rarely threatens subs; leaves limbs exposed and relies on late, frantic defense.',
      'F':  'Hanging on for dear life with zero sub threat; compromises own limbs, defends too late, or taps without cause.',
      '0':  'Non-participation or refusal to engage.',
    },
  },
  {
    key: 'couragePace',
    num: 5,
    shortLabel: '5. Courage & Pace',
    label: '5. Courage, Pace & Intent',
    characteristics: {
      'A':  'Actively works to improve position whether DP or NDP; sustains purposeful pace & composure under fatigue; full ROE compliance.',
      'A-': 'Mostly high pace, composure & intent; 1–2 brief lulls in urgency when fatigued or stuck in NDP.',
      'B+': 'Very good effort & composure; slight consistent dip in pace during extended bottom/NDP stretches.',
      'B':  'Good effort & intent overall, with multiple brief pauses or reactive stretches under pressure.',
      'B-': 'Mostly strong effort, but pace or composure noticeably dips when put in a tough spot.',
      'C+': 'More good than bad in effort/intent, but has glaring lulls or brief moments of rushing without purpose.',
      'C':  'Mixed bag: works consistently when ahead, but pace dips or becomes reactive/hesitant in bad spots.',
      'C-': 'Mostly low urgency or erratic effort with occasional glimpses of composed, purposeful work.',
      'D':  'Low urgency or erratic effort; visibly shuts down under pressure or spazzes briefly without clear intent.',
      'F':  'Passive, quits under pressure, or spazzes wildly without technical intent. (ROE/safety/bearing failures trigger deduction/F.)',
      '0':  'Non-participation or refusal to engage.',
    },
  },
];

const QUALITATIVE_DIM_MAP = QUALITATIVE_DIMENSIONS.reduce((acc, d) => {
  acc[d.key] = d;
  return acc;
}, {});

const ACADEMIC_GRADE_SCALE = [
  { min: 93, range: '93–100', grade: 'A'  },
  { min: 90, range: '90–92',  grade: 'A-' },
  { min: 87, range: '87–89',  grade: 'B+' },
  { min: 83, range: '83–86',  grade: 'B'  },
  { min: 80, range: '80–82',  grade: 'B-' },
  { min: 77, range: '77–79',  grade: 'C+' },
  { min: 73, range: '73–76',  grade: 'C'  },
  { min: 70, range: '70–72',  grade: 'C-' },
  { min: 60, range: '60–69',  grade: 'D'  },
  { min: 0,  range: '0–59',   grade: 'F'  },
];

function getAcademicLetterGrade(score) {
  if (score === null || score === undefined || score === '' || !Number.isFinite(Number(score))) return '—';
  const n = Number(score);
  if (n >= 93) return 'A';
  if (n >= 90) return 'A-';
  if (n >= 87) return 'B+';
  if (n >= 83) return 'B';
  if (n >= 80) return 'B-';
  if (n >= 77) return 'C+';
  if (n >= 73) return 'C';
  if (n >= 70) return 'C-';
  if (n >= 60) return 'D';
  return 'F';
}

const QUANT_LOCK_MS = 5000;

/**
 * Touch-friendly tap cycle for a single quantitative edit burst:
 * - Submission cells: "" -> "/" (5 pts) -> "+" (10 pts) -> "" (undo burst)
 * - Advancement & Position cells: "" -> "/" (5 pts) -> "//" (10 pts) -> "" (undo burst)
 */
function cycleQuantCell(currentVal, kind = 'position') {
  const cur = String(currentVal || '').trim();
  if (kind === 'submission') {
    if (cur === '') return '/';
    if (cur === '/') return '+';
    return '';
  }
  if (cur === '') return '/';
  if (cur === '/') return '//';
  return '';
}

/**
 * 5-second lock-window quantitative tap handler supporting multiple attempts,
 * submissions, advancements, and dominant positions in the same cell:
 * - Within `lockMs` (default 5000ms) of the previous tap on the same cell:
 *   cycles the uncommitted mark ("/" -> "+" or "//" -> cancel burst) and resets the 5s timer.
 * - After `lockMs` has elapsed (or first tap):
 *   locks prior marks as `base` and appends a new "/" starting a fresh 5s edit window.
 */
function applyQuantTap(currentVal, kind = 'position', burstState = null, nowMs = Date.now(), lockMs = QUANT_LOCK_MS) {
  const cur = String(currentVal || '').trim();
  const isActiveBurst = Boolean(burstState && typeof burstState.expiresAt === 'number' && nowMs < burstState.expiresAt);

  if (!isActiveBurst) {
    const pending = '/';
    return {
      value: cur + pending,
      burst: { base: cur, pending, expiresAt: nowMs + lockMs },
    };
  }

  const nextPending = cycleQuantCell(burstState.pending, kind);
  if (!nextPending) {
    return {
      value: burstState.base,
      burst: null,
    };
  }
  return {
    value: burstState.base + nextPending,
    burst: { base: burstState.base, pending: nextPending, expiresAt: nowMs + lockMs },
  };
}

const QUANT_UPGRADE_HOLD_MS = 3000;

/**
 * Upgrades the most recent submission attempt ("/") into a finished submission ("+")
 * when the instructor holds a submission cell for 3 seconds.
 */
function upgradeLastSlashToPlus(currentVal) {
  const cur = String(currentVal || '').trim();
  const idx = cur.lastIndexOf('/');
  if (idx === -1) return { value: cur, upgraded: false };
  return {
    value: cur.slice(0, idx) + '+' + cur.slice(idx + 1),
    upgraded: true,
  };
}

/**
 * Removes the last mark ("/" or "+") from a quantitative cell (for undo / right-click).
 */
function popLastQuantMark(currentVal) {
  const cur = String(currentVal || '').trim();
  return cur.length > 0 ? cur.slice(0, -1) : '';
}

/**
 * Exact Excel formula equivalent for tally string scoring:
 * count('/') * 5 + count('+') * 10
 */
function scoreQuantSymbol(symbolStr) {
  const s = String(symbolStr || '');
  if (!s) return 0;
  let slashes = 0;
  let pluses = 0;
  for (let i = 0; i < s.length; i++) {
    if (s[i] === '/') slashes += 1;
    else if (s[i] === '+') pluses += 1;
  }
  return slashes * QUANT_PTS_SLASH + pluses * QUANT_PTS_PLUS;
}

function createEmptyBoutSide8020() {
  const quant = { submissions: {}, advancements: {}, positions: {} };
  QUANT_SUBMISSION_ROWS.forEach((r) => {
    QUANT_SUBMISSION_COLS.forEach((c) => {
      quant.submissions[`${r.key}_${c.key}`] = '';
    });
  });
  QUANT_ADVANCEMENTS.forEach((a) => { quant.advancements[a.key] = ''; });
  QUANT_POSITIONS.forEach((p) => { quant.positions[p.key] = ''; });

  const qual = {};
  QUALITATIVE_DIMENSIONS.forEach((d) => { qual[d.key] = ''; });

  return {
    quant,
    qual,
    roeAdj: 0,
    comments: '',
    notesStrokes: [],
  };
}

function normalizeBoutSide8020(raw) {
  const base = createEmptyBoutSide8020();
  if (!raw || typeof raw !== 'object') return base;
  if (raw.quant && typeof raw.quant === 'object') {
    if (raw.quant.submissions) Object.keys(base.quant.submissions).forEach((k) => { if (raw.quant.submissions[k]) base.quant.submissions[k] = String(raw.quant.submissions[k]); });
    if (raw.quant.advancements) Object.keys(base.quant.advancements).forEach((k) => { if (raw.quant.advancements[k]) base.quant.advancements[k] = String(raw.quant.advancements[k]); });
    if (raw.quant.positions) Object.keys(base.quant.positions).forEach((k) => { if (raw.quant.positions[k]) base.quant.positions[k] = String(raw.quant.positions[k]); });
  }
  if (raw.qual && typeof raw.qual === 'object') {
    QUALITATIVE_DIMENSIONS.forEach((d) => {
      const code = String(raw.qual[d.key] ?? '').trim();
      if (code && QUALITATIVE_TIER_MAP[code]) base.qual[d.key] = code;
    });
  }
  const roeNum = Number(raw.roeAdj);
  base.roeAdj = Number.isFinite(roeNum) ? Math.min(0, Math.max(-100, roeNum)) : 0;
  base.comments = typeof raw.comments === 'string' ? raw.comments : '';
  if (Array.isArray(raw.notesStrokes)) {
    base.notesStrokes = raw.notesStrokes
      .filter((s) => s && Array.isArray(s.pts) && s.pts.length > 0)
      .map((s) => ({
        color: ['ink', 'blue', 'red'].includes(s.color) ? s.color : 'ink',
        width: Number.isFinite(Number(s.width)) ? Math.max(1, Math.min(8, Number(s.width))) : 2.2,
        pts: s.pts
          .filter((pt) => Array.isArray(pt) && pt.length >= 2 && Number.isFinite(Number(pt[0])) && Number.isFinite(Number(pt[1])))
          .map((pt) => [Math.round(Math.max(0, Math.min(1, Number(pt[0]))) * 10000) / 10000, Math.round(Math.max(0, Math.min(1, Number(pt[1]))) * 10000) / 10000]),
      }))
      .filter((s) => s.pts.length > 0);
  }
  return base;
}

function computeQuantTotal(quantGrid) {
  const g = quantGrid || {};
  let rawTotal = 0;
  let hasAny = false;
  const addMap = (m) => {
    if (!m || typeof m !== 'object') return;
    Object.values(m).forEach((v) => {
      const s = String(v || '').trim();
      if (s) {
        hasAny = true;
        rawTotal += scoreQuantSymbol(s);
      }
    });
  };
  addMap(g.submissions);
  addMap(g.advancements);
  addMap(g.positions);
  return {
    raw: rawTotal,
    capped: Math.min(QUANT_MAX, rawTotal),
    isCapped: rawTotal > QUANT_MAX,
    hasAny,
  };
}

function getTierPoints(tierCode) {
  const t = QUALITATIVE_TIER_MAP[String(tierCode ?? '').trim()];
  return t ? t.points : 0;
}

function getKeyCharacteristic(dimKey, tierCode) {
  const dim = QUALITATIVE_DIM_MAP[dimKey];
  const code = String(tierCode ?? '').trim();
  if (!dim || !code) return '';
  return dim.characteristics[code] || '';
}

function computeQualTotal(qualMap) {
  const q = qualMap || {};
  let total = 0;
  let ratedCount = 0;
  const dimPoints = {};
  const dimCharacteristics = {};

  QUALITATIVE_DIMENSIONS.forEach((d) => {
    const code = String(q[d.key] ?? '').trim();
    const tier = QUALITATIVE_TIER_MAP[code] || null;
    if (tier) {
      ratedCount += 1;
      dimPoints[d.key] = tier.points;
      dimCharacteristics[d.key] = d.characteristics[code] || '';
      total += tier.points;
    } else {
      dimPoints[d.key] = 0;
      dimCharacteristics[d.key] = '';
    }
  });

  return {
    total: Math.round(total * 10) / 10,
    ratedCount,
    dimPoints,
    dimCharacteristics,
  };
}

function evaluateBoutSide8020(sideData) {
  const norm = normalizeBoutSide8020(sideData);
  const quantRes = computeQuantTotal(norm.quant);
  const qualRes = computeQualTotal(norm.qual);
  const hasInput = quantRes.hasAny || qualRes.ratedCount > 0 || norm.roeAdj !== 0;

  const rawSum = quantRes.capped + qualRes.total + norm.roeAdj;
  const total = hasInput ? Math.round(Math.max(0, Math.min(100, rawSum)) * 10) / 10 : null;
  const grade = hasInput ? getAcademicLetterGrade(total) : '—';

  return {
    quantRaw: quantRes.raw,
    quant: quantRes.capped,
    quantCapped: quantRes.isCapped,
    qual: qualRes.total,
    qualRatedCount: qualRes.ratedCount,
    roeAdj: norm.roeAdj,
    total,
    grade,
    hasInput,
    dimPoints: qualRes.dimPoints,
    dimCharacteristics: qualRes.dimCharacteristics,
  };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    QUANT_MAX,
    QUAL_MAX,
    QUANT_PTS_SLASH,
    QUANT_PTS_PLUS,
    QUANT_LOCK_MS,
    QUANT_UPGRADE_HOLD_MS,
    QUANT_SUBMISSION_ROWS,
    QUANT_SUBMISSION_COLS,
    QUANT_ADVANCEMENTS,
    QUANT_POSITIONS,
    QUALITATIVE_TIERS,
    QUALITATIVE_TIER_MAP,
    QUALITATIVE_DIMENSIONS,
    QUALITATIVE_DIM_MAP,
    ACADEMIC_GRADE_SCALE,
    getAcademicLetterGrade,
    cycleQuantCell,
    applyQuantTap,
    upgradeLastSlashToPlus,
    popLastQuantMark,
    scoreQuantSymbol,
    createEmptyBoutSide8020,
    normalizeBoutSide8020,
    computeQuantTotal,
    getTierPoints,
    getKeyCharacteristic,
    computeQualTotal,
    evaluateBoutSide8020,
  };
}
