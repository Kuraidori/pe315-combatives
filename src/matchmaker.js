/**
 * Combatives PE Matchmaker Engine (GR 1 & GR 2)
 *
 * Implements strict sex-segregated matchmaking grounded in Judo (IJF),
 * Brazilian Jiu-Jitsu (IBJJF), and Wrestling (NFHS/NCAA) norms,
 * odd-pool double-fight scheduling (First & Last bout, keeps highest score),
 * GR 1 score aggregation, GR 2 performance-aware & rematch-avoiding matchmaking,
 * pre-sheet issue flagging, and online preference learning from instructor edits.
 */

const ABILITY_MIN = 1.0;
const ABILITY_MAX = 5.0;
const ABILITY_STEP = 0.5;
const ABILITY_DEFAULT = 3.0;

const WEIGHT_NORMS = {
  wrestling: {
    M: [106, 113, 120, 126, 132, 138, 144, 150, 157, 165, 175, 190, 215, 285],
    F: [100, 105, 110, 115, 120, 125, 130, 135, 140, 145, 155, 170, 190, 235],
  },
  bjj: {
    M: [127, 141.5, 154.5, 168, 181.5, 195, 208, 222, Infinity],
    F: [107, 118, 129, 141.5, 152.5, 163.5, 175, Infinity],
  },
  judo: {
    M: [132, 145, 161, 178, 198, 220, Infinity],
    F: [106, 115, 126, 139, 154, 172, Infinity],
  },
};

const NORM_PROFILES = {
  balanced: {
    id: 'balanced',
    label: 'Combatives Balanced (Judo / BJJ / Wrestling)',
    description:
      'Balances relative weight difference (~10% norm) and ability tier (plus GR 1 scores in Round 2), rewarding slight skill offsetting slight size while heavily penalizing double mismatches.',
    weightFactor: 1.0,
    abilityFactor: 1.0,
    scoreFactor: 1.0,
    maxSafeWeightPct: 10,
    cautionWeightPct: 14,
    maxSafeAbilityDiff: 1.0,
    skillOffsetsSizeBonus: 0.25,
    doubleDisadvantagePenalty: 1.8,
  },
  wrestling: {
    id: 'wrestling',
    label: 'Wrestling Norm (Tight Weight Classes)',
    description:
      'Prioritizes strict weight proximity (NFHS/NCAA class spacing ~6–8%) first, then matches ability and GR 1 scores among weight neighbors.',
    weightFactor: 1.65,
    abilityFactor: 0.75,
    scoreFactor: 0.85,
    maxSafeWeightPct: 8,
    cautionWeightPct: 12,
    maxSafeAbilityDiff: 1.5,
    skillOffsetsSizeBonus: 0.15,
    doubleDisadvantagePenalty: 2.0,
  },
  bjj: {
    id: 'bjj',
    label: 'BJJ Norm (Skill Tier + Weight)',
    description:
      'Prioritizes belt/ability & GR 1 score parity (IBJJF style) alongside ~10–12% weight brackets; allows technique to offset modest weight gaps.',
    weightFactor: 0.85,
    abilityFactor: 1.55,
    scoreFactor: 1.25,
    maxSafeWeightPct: 12,
    cautionWeightPct: 16,
    maxSafeAbilityDiff: 0.5,
    skillOffsetsSizeBonus: 0.35,
    doubleDisadvantagePenalty: 2.1,
  },
  judo: {
    id: 'judo',
    label: 'Judo Norm (IJF ~10% Brackets + Control)',
    description:
      'Uses IJF ~10% weight spacing with strong safety weighting against pairing novice throwers/ukemi learners with advanced or high-scoring athletes.',
    weightFactor: 1.15,
    abilityFactor: 1.2,
    scoreFactor: 1.05,
    maxSafeWeightPct: 10,
    cautionWeightPct: 13,
    maxSafeAbilityDiff: 1.0,
    skillOffsetsSizeBonus: 0.22,
    doubleDisadvantagePenalty: 2.2,
  },
};

/**
 * Official PE 315 Grade Scale.
 */
function getLetterGrade(score) {
  if (score === null || score === undefined || score === '' || !Number.isFinite(Number(score))) {
    return '—';
  }
  const s = Number(score);
  if (s >= 90) return 'A';
  if (s >= 80) return 'A-';
  if (s >= 70) return 'B+';
  if (s >= 60) return 'B';
  if (s >= 40) return 'B-';
  if (s >= 30) return 'C+';
  if (s >= 20) return 'C';
  if (s >= 10) return 'C-';
  if (s >= 1) return 'D';
  return 'F';
}

function normalizeAbility(raw) {
  if (raw === null || raw === undefined || String(raw).trim() === '') return ABILITY_DEFAULT;
  const num = Number(String(raw).trim());
  if (!Number.isFinite(num)) return ABILITY_DEFAULT;
  const clamped = Math.min(ABILITY_MAX, Math.max(ABILITY_MIN, num));
  return Math.round(clamped / ABILITY_STEP) * ABILITY_STEP;
}

function normalizeSex(raw) {
  if (raw === null || raw === undefined) return null;
  const val = String(raw).trim().toLowerCase();
  if (['m', 'male', 'man', 'men', 'boy', 'boys'].includes(val)) return 'M';
  if (['f', 'female', 'woman', 'women', 'girl', 'girls'].includes(val)) return 'F';
  return null;
}

function normalizeWeight(raw, defaultUnit = 'lbs') {
  if (raw === null || raw === undefined) return null;
  const str = String(raw).trim().toLowerCase();
  if (!str) return null;
  const isKg = str.includes('kg');
  const isLbs = str.includes('lb');
  const match = str.match(/-?\d+(\.\d+)?/);
  if (!match) return null;
  const val = parseFloat(match[0]);
  if (!Number.isFinite(val) || val <= 0) return null;
  const lbs = isKg || (!isLbs && defaultUnit === 'kg') ? val * 2.20462 : val;
  return Math.round(lbs * 10) / 10;
}

function normalizeScore(raw) {
  if (raw === null || raw === undefined || String(raw).trim() === '') return null;
  const num = Number(String(raw).trim());
  if (!Number.isFinite(num)) return null;
  return Math.round(Math.min(100, Math.max(0, num)) * 10) / 10;
}

function splitDelimitedLine(line, delimiter) {
  const result = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else inQuotes = !inQuotes;
    } else if (ch === delimiter && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else current += ch;
  }
  result.push(current.trim());
  return result;
}

function parseRosterText(text, options = {}) {
  const defaultUnit = options.unit || 'lbs';
  const lines = String(text || '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length === 0) return { students: [], errors: ['Input is empty.'], warnings: [] };

  const firstLine = lines[0];
  let delimiter = ',';
  if (firstLine.includes('\t')) delimiter = '\t';
  else if (!firstLine.includes(',') && firstLine.includes(';')) delimiter = ';';

  const firstCells = splitDelimitedLine(firstLine, delimiter).map((c) => c.toLowerCase());
  const headerMap = { name: -1, weight: -1, sex: -1, ability: -1 };

  firstCells.forEach((cell, idx) => {
    const cleaned = cell.replace(/[^a-z0-9]/g, '');
    if (headerMap.name === -1 && ['name', 'student', 'studentname', 'athlete', 'fullname', 'competitor'].includes(cleaned)) headerMap.name = idx;
    else if (headerMap.weight === -1 && ['weight', 'wt', 'lbs', 'weightlbs', 'kg', 'weightkg', 'mass'].includes(cleaned)) headerMap.weight = idx;
    else if (headerMap.sex === -1 && ['sex', 'gender', 'division', 'mf'].includes(cleaned)) headerMap.sex = idx;
    else if (headerMap.ability === -1 && ['ability', 'skill', 'rating', 'level', 'experience', 'rank', 'tier'].includes(cleaned)) headerMap.ability = idx;
  });

  const hasHeader = headerMap.name !== -1 || headerMap.weight !== -1 || headerMap.sex !== -1 || headerMap.ability !== -1;
  let effectiveUnit = defaultUnit;
  if (hasHeader && headerMap.weight !== -1 && firstCells[headerMap.weight].includes('kg')) effectiveUnit = 'kg';

  const colIdx = hasHeader
    ? {
        name: headerMap.name !== -1 ? headerMap.name : 0,
        weight: headerMap.weight !== -1 ? headerMap.weight : 1,
        sex: headerMap.sex !== -1 ? headerMap.sex : 2,
        ability: headerMap.ability !== -1 ? headerMap.ability : 3,
      }
    : { name: 0, weight: 1, sex: 2, ability: 3 };

  const students = [];
  const errors = [];
  const warnings = [];

  for (let i = hasHeader ? 1 : 0; i < lines.length; i++) {
    const rowNum = i + 1;
    const cells = splitDelimitedLine(lines[i], delimiter);
    const rawName = cells[colIdx.name] || '';
    const rawWeight = cells[colIdx.weight];
    const rawSex = cells[colIdx.sex];
    const rawAbility = cells[colIdx.ability];

    if (!rawName) { errors.push(`Row ${rowNum}: Missing name — skipped.`); continue; }
    const weight = normalizeWeight(rawWeight, effectiveUnit);
    if (weight === null) { errors.push(`Row ${rowNum} (${rawName}): Invalid weight "${rawWeight || ''}" — skipped.`); continue; }
    const sex = normalizeSex(rawSex);
    if (sex === null) { errors.push(`Row ${rowNum} (${rawName}): Invalid or missing sex "${rawSex || ''}" (must be M or F) — skipped.`); continue; }

    let ability = ABILITY_DEFAULT;
    if (rawAbility === undefined || String(rawAbility).trim() === '') {
      warnings.push(`Row ${rowNum} (${rawName}): Ability omitted, defaulted to 3.0.`);
    } else {
      const parsedNum = Number(String(rawAbility).trim());
      ability = normalizeAbility(rawAbility);
      if (!Number.isFinite(parsedNum)) warnings.push(`Row ${rowNum} (${rawName}): Invalid ability "${rawAbility}", defaulted to 3.0.`);
      else if (parsedNum !== ability) warnings.push(`Row ${rowNum} (${rawName}): Ability "${rawAbility}" normalized to ${ability.toFixed(1)}.`);
    }

    students.push({
      id: `stu_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 7)}`,
      name: rawName,
      weight,
      sex,
      ability,
      active: true,
    });
  }

  return { students, errors, warnings };
}

// ============================================================================
// GR 1 SCORE AGGREGATION (KEEPS HIGHEST SCORE FOR DOUBLE-FIGHTERS)
// ============================================================================

function pairKey(a, b) {
  const k1 = String(a.id || a.name).toLowerCase();
  const k2 = String(b.id || b.name).toLowerCase();
  return k1 < k2 ? `${k1}::${k2}` : `${k2}::${k1}`;
}

/**
 * Compute official GR 1 scores & prior-bout context from GR 1 matchups and score entries.
 * gr1BoutScores: { [boutIndexOrId]: { scoreA: number|null, scoreB: number|null, grapA?, hopA?, grapB?, hopB? } }
 * manualScoreOverrides: optional { [athleteId]: number }
 */
function buildGr1Context(gr1Matchups = [], gr1BoutScores = {}, manualScoreOverrides = {}) {
  const scoresByAthlete = {}; // athleteId -> number[]
  const bestBreakdown = {}; // athleteId -> { total, grap, hop, quant, qual, roeAdj, grade }
  const priorPairs = new Set(); // pairKey of all GR 1 bouts
  const appearanceCount = {};

  const recordFighter = (id, totalRaw, grapRaw, hopRaw, quantRaw, qualRaw, roeRaw, gradeRaw) => {
    const s = normalizeScore(totalRaw);
    if (s === null) return;
    if (!scoresByAthlete[id]) scoresByAthlete[id] = [];
    scoresByAthlete[id].push(s);

    const hasQual = qualRaw !== undefined && qualRaw !== null && String(qualRaw).trim() !== '' && Number.isFinite(Number(qualRaw));
    const hasQuant = quantRaw !== undefined && quantRaw !== null && String(quantRaw).trim() !== '' && Number.isFinite(Number(quantRaw));
    const hasRoe = roeRaw !== undefined && roeRaw !== null && String(roeRaw).trim() !== '' && Number.isFinite(Number(roeRaw));
    const hasGrap = grapRaw !== undefined && grapRaw !== null && String(grapRaw).trim() !== '' && Number.isFinite(Number(grapRaw));
    const hasHop = hopRaw !== undefined && hopRaw !== null && String(hopRaw).trim() !== '' && Number.isFinite(Number(hopRaw));

    const quantVal = hasQuant ? Math.max(0, Math.min(20, Number(quantRaw))) : null;
    const qualVal = hasQual ? Math.max(0, Math.min(80, Number(qualRaw))) : null;
    const roeVal = hasRoe ? Math.max(-100, Math.min(0, Number(roeRaw))) : 0;

    let hop = hasHop ? Math.max(0, Math.min(20, Number(hopRaw))) : (quantVal !== null ? quantVal : null);
    let grap = hasGrap ? Math.max(0, Math.min(80, Number(grapRaw))) : (qualVal !== null ? qualVal : null);
    if (hop === null && grap === null) {
      // Derive clean split when only Total was entered (preserve sum === s)
      hop = s >= 20 ? 20 : s >= 10 ? 10 : 0;
      grap = Math.max(0, Math.min(80, Math.round((s - hop) * 10) / 10));
      if (Math.abs((grap + hop) - s) > 0.01) hop = Math.max(0, Math.round((s - grap) * 10) / 10);
    } else if (hop === null) {
      hop = Math.max(0, Math.min(20, Math.round((s - grap) * 10) / 10));
    } else if (grap === null) {
      grap = Math.max(0, Math.min(80, Math.round((s - hop) * 10) / 10));
    }

    if (!bestBreakdown[id] || s > bestBreakdown[id].total) {
      bestBreakdown[id] = {
        total: s,
        grap,
        hop,
        quant: quantVal !== null ? quantVal : hop,
        qual: qualVal !== null ? qualVal : grap,
        roeAdj: roeVal,
        grade: gradeRaw ? String(gradeRaw) : null,
      };
    }
  };

  gr1Matchups.forEach((m, idx) => {
    priorPairs.add(pairKey(m.fighterA, m.fighterB));
    appearanceCount[m.fighterA.id] = (appearanceCount[m.fighterA.id] || 0) + 1;
    appearanceCount[m.fighterB.id] = (appearanceCount[m.fighterB.id] || 0) + 1;

    const entry = gr1BoutScores[m.id] || gr1BoutScores[String(idx)] || {};
    recordFighter(m.fighterA.id, entry.scoreA, entry.grapA, entry.hopA, entry.quantA, entry.qualA, entry.roeA, entry.gradeA);
    recordFighter(m.fighterB.id, entry.scoreB, entry.grapB, entry.hopB, entry.quantB, entry.qualB, entry.roeB, entry.gradeB);
  });

  const officialScores = {};
  Object.keys(scoresByAthlete).forEach((id) => {
    officialScores[id] = Math.max(...scoresByAthlete[id]);
  });

  Object.keys(manualScoreOverrides || {}).forEach((id) => {
    const val = normalizeScore(manualScoreOverrides[id]);
    if (val !== null) {
      officialScores[id] = val;
      if (!bestBreakdown[id] || bestBreakdown[id].total !== val) {
        const hop = val >= 20 ? 20 : val >= 10 ? 10 : 0;
        const grap = Math.max(0, Math.min(80, Math.round((val - hop) * 10) / 10));
        const remHop = Math.max(0, Math.round((val - grap) * 10) / 10);
        bestBreakdown[id] = { total: val, grap, hop: remHop, quant: remHop, qual: grap, roeAdj: 0, grade: null };
      }
    }
  });

  const priorDoubleFighterIds = new Set(
    Object.keys(appearanceCount).filter((id) => appearanceCount[id] >= 2)
  );

  return {
    officialScores,
    bestBreakdown, // { [athleteId]: { total, grap, hop, quant, qual, roeAdj, grade } }
    allBoutScoresByAthlete: scoresByAthlete,
    priorPairs,
    priorDoubleFighterIds,
  };
}

/**
 * Aggregate GR 2 scores across GR 2 bouts (automatically keeps HIGHEST total for double-fighters).
 */
function buildGr2ScoreMap(gr2Matchups = [], gr2BoutScores = {}) {
  const allScoresByAthlete = {};
  const bestBreakdown = {}; // athleteId -> { total, grap, outcomes, courage, appTech, quant, qual, roeAdj, grade }
  const appearanceCount = {};

  const recordFighter = (id, totalRaw, grapRaw, courageRaw, appTechRaw, outcomesRaw, quantRaw, qualRaw, roeRaw, gradeRaw) => {
    const hasQual = qualRaw !== undefined && qualRaw !== null && String(qualRaw).trim() !== '' && Number.isFinite(Number(qualRaw));
    const hasQuant = quantRaw !== undefined && quantRaw !== null && String(quantRaw).trim() !== '' && Number.isFinite(Number(quantRaw));
    const hasRoe = roeRaw !== undefined && roeRaw !== null && String(roeRaw).trim() !== '' && Number.isFinite(Number(roeRaw));
    const hasGrap = grapRaw !== undefined && grapRaw !== null && String(grapRaw).trim() !== '' && Number.isFinite(Number(grapRaw));
    const hasCour = courageRaw !== undefined && courageRaw !== null && String(courageRaw).trim() !== '' && Number.isFinite(Number(courageRaw));
    const hasApp = appTechRaw !== undefined && appTechRaw !== null && String(appTechRaw).trim() !== '' && Number.isFinite(Number(appTechRaw));
    const hasOut = outcomesRaw !== undefined && outcomesRaw !== null && String(outcomesRaw).trim() !== '' && Number.isFinite(Number(outcomesRaw));

    const quantVal = hasQuant ? Math.max(0, Math.min(20, Number(quantRaw))) : null;
    const qualVal = hasQual ? Math.max(0, Math.min(80, Number(qualRaw))) : null;
    const roeVal = hasRoe ? Math.max(-100, Math.min(0, Number(roeRaw))) : 0;

    let outcomes = hasOut
      ? Math.max(-20, Math.min(20, Number(outcomesRaw)))
      : (hasCour || hasApp)
      ? Math.max(-20, Math.min(20, Number(courageRaw || 0) + Number(appTechRaw || 0)))
      : quantVal !== null
      ? Math.max(-20, Math.min(20, quantVal + roeVal))
      : null;
    let grap = hasGrap ? Math.max(0, Math.min(80, Number(grapRaw))) : (qualVal !== null ? qualVal : null);

    let total = normalizeScore(totalRaw);
    if (total === null && (grap !== null || outcomes !== null)) {
      total = Math.max(0, Math.min(100, Math.round(((grap || 0) + (outcomes || 0)) * 10) / 10));
    }
    if (total === null) return;

    if (outcomes === null && grap === null) {
      outcomes = total >= 20 ? 20 : total;
      grap = Math.max(0, Math.min(80, Math.round((total - outcomes) * 10) / 10));
    } else if (outcomes === null) {
      outcomes = Math.max(-20, Math.min(20, Math.round((total - grap) * 10) / 10));
    } else if (grap === null) {
      grap = Math.max(0, Math.min(80, Math.round((total - outcomes) * 10) / 10));
    }

    if (!allScoresByAthlete[id]) allScoresByAthlete[id] = [];
    allScoresByAthlete[id].push(total);

    if (!bestBreakdown[id] || total > bestBreakdown[id].total) {
      bestBreakdown[id] = {
        total,
        grap,
        outcomes,
        courage: hasCour ? Number(courageRaw) : null,
        appTech: hasApp ? Number(appTechRaw) : null,
        quant: quantVal !== null ? quantVal : Math.max(0, outcomes),
        qual: qualVal !== null ? qualVal : grap,
        roeAdj: roeVal,
        grade: gradeRaw ? String(gradeRaw) : null,
      };
    }
  };

  gr2Matchups.forEach((m, idx) => {
    appearanceCount[m.fighterA.id] = (appearanceCount[m.fighterA.id] || 0) + 1;
    appearanceCount[m.fighterB.id] = (appearanceCount[m.fighterB.id] || 0) + 1;
    const entry = gr2BoutScores[m.id] || gr2BoutScores[String(idx)] || {};
    recordFighter(m.fighterA.id, entry.scoreA, entry.grapA, entry.courageA, entry.appTechA, entry.outcomesA, entry.quantA, entry.qualA, entry.roeA, entry.gradeA);
    recordFighter(m.fighterB.id, entry.scoreB, entry.grapB, entry.courageB, entry.appTechB, entry.outcomesB, entry.quantB, entry.qualB, entry.roeB, entry.gradeB);
  });

  const officialScores = {};
  Object.keys(bestBreakdown).forEach((id) => {
    officialScores[id] = bestBreakdown[id].total;
  });
  const doubleFighterIds = new Set(Object.keys(appearanceCount).filter((id) => appearanceCount[id] >= 2));

  return { officialScores, bestBreakdown, allScoresByAthlete, doubleFighterIds };
}

/**
 * Exact PE 315 Raw Points (0-100) -> Percentage Grade conversion curve
 * matching columns H & L of PE_315_Final_Grade_Calc_10-40-50_BLANK_CAO_5_Mar_2024.xlsx.
 */
function pe315RawPointsToGrade(rawPts) {
  if (rawPts === null || rawPts === undefined || rawPts === '' || !Number.isFinite(Number(rawPts))) return null;
  const g = Number(rawPts);
  if (g >= 100) return 100;
  if (g >= 99) return 99;
  if (g >= 98) return 98;
  if (g >= 97) return 97;
  if (g >= 96) return 96;
  if (g >= 94) return 95;
  if (g >= 92) return 94;
  if (g >= 90) return 93;
  if (g >= 87) return 92;
  if (g >= 84) return 91;
  if (g >= 80) return 90;
  if (g >= 77) return 89;
  if (g >= 74) return 88;
  if (g >= 70) return 87;
  if (g >= 67) return 86;
  if (g >= 64) return 85;
  if (g >= 60) return 84;
  if (g >= 55) return 83;
  if (g >= 50) return 82;
  if (g >= 45) return 81;
  if (g >= 40) return 80;
  if (g >= 37) return 79;
  if (g >= 34) return 78;
  if (g >= 30) return 77;
  if (g >= 25) return 76;
  if (g >= 20) return 75;
  if (g >= 18) return 74;
  if (g >= 16) return 73;
  if (g >= 14) return 72;
  if (g >= 12) return 71;
  if (g >= 10) return 70;
  if (g >= 9) return 68;
  if (g >= 8) return 67;
  if (g >= 7) return 66;
  if (g >= 6) return 65;
  if (g >= 5) return 64;
  if (g >= 4) return 63;
  if (g >= 3) return 62;
  if (g >= 2) return 61;
  if (g >= 1) return 60;
  return 0;
}

/**
 * Exact PE 315 Final Rounded Grade -> Letter Grade matching Column O of official Excel sheet.
 */
function pe315FinalLetterGrade(roundedFinal) {
  if (roundedFinal === null || roundedFinal === undefined || roundedFinal === '' || !Number.isFinite(Number(roundedFinal))) return '—';
  const m = Number(roundedFinal);
  if (m >= 93) return 'A';
  if (m >= 90) return 'A-';
  if (m >= 87) return 'B+';
  if (m >= 84) return 'B';
  if (m >= 80) return 'B-';
  if (m >= 77) return 'C+';
  if (m >= 75) return 'C';
  if (m >= 70) return 'C-';
  if (m >= 60) return 'D';
  return 'F';
}

/**
 * Compute a single student's exact 10-40-50 PE 315 final grade row.
 */
function computeFinalGradeRow(student, gr1Breakdown = null, gr2Breakdown = null, overrides = {}) {
  const numOrNull = (v) => (v === null || v === undefined || String(v).trim() === '' || !Number.isFinite(Number(v)) ? null : Number(v));

  const quizPts = numOrNull(overrides.quizPts);
  const quizGrade = quizPts !== null ? Math.round(((quizPts / 15) * 100) * 100) / 100 : null;

  const gr1Hop = numOrNull(overrides.gr1Hop !== undefined ? overrides.gr1Hop : gr1Breakdown?.hop);
  const gr1Grap = numOrNull(overrides.gr1Grap !== undefined ? overrides.gr1Grap : gr1Breakdown?.grap);
  const gr1Total = gr1Hop !== null || gr1Grap !== null ? Math.min(80, gr1Grap || 0) + (gr1Hop || 0) : null;
  const gr1Grade40 = gr1Total !== null ? pe315RawPointsToGrade(gr1Total) : null;

  const gr2Outcomes = numOrNull(overrides.gr2Outcomes !== undefined ? overrides.gr2Outcomes : gr2Breakdown?.outcomes);
  const gr2Grap = numOrNull(overrides.gr2Grap !== undefined ? overrides.gr2Grap : gr2Breakdown?.grap);
  const gr2Total = gr2Outcomes !== null || gr2Grap !== null ? Math.min(80, gr2Grap || 0) + (gr2Outcomes || 0) : null;
  const gr2Grade50 = gr2Total !== null ? pe315RawPointsToGrade(gr2Total) : null;

  let finalExact = null;
  let finalRounded = null;
  let finalLetter = '—';
  if (quizGrade !== null && gr1Grade40 !== null && gr2Grade50 !== null) {
    finalExact = Math.round(((quizGrade * 0.1) + (gr1Grade40 * 0.4) + (gr2Grade50 * 0.5)) * 100) / 100;
    finalRounded = Math.round(finalExact);
    finalLetter = pe315FinalLetterGrade(finalRounded);
  }

  return {
    id: student.id,
    name: student.name,
    sex: student.sex,
    weight: student.weight,
    ability: student.ability,
    quizPts,
    quizGrade,
    gr1Hop,
    gr1Grap,
    gr1Total,
    gr1Grade40,
    gr2Outcomes,
    gr2Grap,
    gr2Total,
    gr2Grade50,
    finalExact,
    finalRounded,
    finalLetter,
  };
}

// ============================================================================
// ONLINE PREFERENCE LEARNING ENGINE
// ============================================================================

function createLearningState() {
  return {
    enabled: true,
    editCount: 0,
    weightMult: 1.0,
    abilityMult: 1.0,
    scoreMult: 1.0,
    doubleDisadvantageMult: 1.0,
    skillOffsetMult: 1.0,
    pairBias: {},
    doubleFighterBias: {},
    history: [],
  };
}

function clamp(val, min, max) {
  return Math.min(max, Math.max(min, val));
}

function extractPairFeatures(a, b, gr1Scores = null) {
  const weightDiff = Math.abs(a.weight - b.weight);
  const lighterWeight = Math.min(a.weight, b.weight);
  const weightPct = lighterWeight > 0 ? (weightDiff / lighterWeight) * 100 : 100;
  const hwThreshold = a.sex === 'F' ? 175 : 205;
  const effectiveWeightPct = lighterWeight >= hwThreshold ? weightPct * 0.72 : weightPct;
  const abilityDiff = Math.abs(a.ability - b.ability);

  let scoreDiffNorm = 0;
  if (gr1Scores && gr1Scores[a.id] !== undefined && gr1Scores[b.id] !== undefined) {
    scoreDiffNorm = Math.abs(gr1Scores[a.id] - gr1Scores[b.id]) / 20; // ~1.0 at 20-pt spread
  }

  let doubleDisadvantage = 0;
  let skillOffsetsSize = 0;
  if (weightDiff >= 4 && abilityDiff >= 0.5) {
    const heavier = a.weight > b.weight ? a : b;
    const lighter = a.weight > b.weight ? b : a;
    if (heavier.ability > lighter.ability) {
      doubleDisadvantage = (effectiveWeightPct / 10) * abilityDiff;
    } else if (lighter.ability > heavier.ability && abilityDiff <= 1.0 && effectiveWeightPct <= 14) {
      skillOffsetsSize = (Math.min(effectiveWeightPct, 10) / 10) * abilityDiff;
    }
  }

  return {
    weightPctNorm: effectiveWeightPct / 10,
    abilityDiffNorm: abilityDiff,
    scoreDiffNorm,
    doubleDisadvantage,
    skillOffsetsSize,
  };
}

function recordSwapLearning(learningState, beforePairs, afterPairs, gr1Scores = null) {
  const ls = learningState || createLearningState();
  if (typeof ls.scoreMult !== 'number') ls.scoreMult = 1.0;

  const sumFeatures = (pairs) =>
    pairs.reduce(
      (acc, [x, y]) => {
        const f = extractPairFeatures(x, y, gr1Scores);
        acc.weightPctNorm += f.weightPctNorm;
        acc.abilityDiffNorm += f.abilityDiffNorm;
        acc.scoreDiffNorm += f.scoreDiffNorm;
        acc.doubleDisadvantage += f.doubleDisadvantage;
        acc.skillOffsetsSize += f.skillOffsetsSize;
        return acc;
      },
      { weightPctNorm: 0, abilityDiffNorm: 0, scoreDiffNorm: 0, doubleDisadvantage: 0, skillOffsetsSize: 0 }
    );

  const beforeF = sumFeatures(beforePairs);
  const afterF = sumFeatures(afterPairs);

  const dWeight = beforeF.weightPctNorm - afterF.weightPctNorm;
  const dAbility = beforeF.abilityDiffNorm - afterF.abilityDiffNorm;
  const dScore = beforeF.scoreDiffNorm - afterF.scoreDiffNorm;
  const dDoubleDis = beforeF.doubleDisadvantage - afterF.doubleDisadvantage;
  const dSkillOffset = afterF.skillOffsetsSize - beforeF.skillOffsetsSize;

  const lr = 0.14;
  const signals = [];

  if (Math.abs(dWeight) > 0.12) {
    ls.weightMult = Math.round(clamp(ls.weightMult + clamp(dWeight * lr, -0.22, 0.25), 0.45, 2.2) * 100) / 100;
    signals.push(dWeight > 0 ? 'tighter weight focus' : 'more flexible on weight');
  }
  if (Math.abs(dAbility) > 0.2) {
    ls.abilityMult = Math.round(clamp(ls.abilityMult + clamp(dAbility * lr * 1.15, -0.22, 0.25), 0.45, 2.2) * 100) / 100;
    signals.push(dAbility > 0 ? 'tighter ability parity' : 'more flexible on ability');
  }
  if (gr1Scores && Math.abs(dScore) > 0.25) {
    ls.scoreMult = Math.round(clamp(ls.scoreMult + clamp(dScore * lr * 1.15, -0.22, 0.25), 0.45, 2.2) * 100) / 100;
    signals.push(dScore > 0 ? 'tighter GR 1 score matching' : 'more flexible on GR 1 score spread');
  }
  if (Math.abs(dDoubleDis) > 0.15) {
    ls.doubleDisadvantageMult = Math.round(clamp(ls.doubleDisadvantageMult + clamp(dDoubleDis * 0.18, -0.2, 0.3), 0.5, 2.5) * 100) / 100;
    if (dDoubleDis > 0) signals.push('stricter double-mismatch avoidance');
  }
  if (Math.abs(dSkillOffset) > 0.15) {
    ls.skillOffsetMult = Math.round(clamp(ls.skillOffsetMult + clamp(dSkillOffset * 0.18, -0.2, 0.25), 0.4, 2.2) * 100) / 100;
    if (dSkillOffset > 0) signals.push('favors skill offsetting slight size');
  }

  const beforeKeys = new Set(beforePairs.map(([x, y]) => pairKey(x, y)));
  const afterKeys = new Set(afterPairs.map(([x, y]) => pairKey(x, y)));

  beforePairs.forEach(([x, y]) => {
    const k = pairKey(x, y);
    if (afterKeys.has(k)) return;
    const prev = ls.pairBias[k] ? ls.pairBias[k].score : 0;
    ls.pairBias[k] = { score: Math.round(clamp(prev + 1.0, -3.0, 3.0) * 10) / 10, names: [x.name, y.name] };
  });
  afterPairs.forEach(([x, y]) => {
    const k = pairKey(x, y);
    if (beforeKeys.has(k)) return;
    const prev = ls.pairBias[k] ? ls.pairBias[k].score : 0;
    ls.pairBias[k] = { score: Math.round(clamp(prev - 1.0, -3.0, 3.0) * 10) / 10, names: [x.name, y.name] };
  });

  ls.editCount += 1;
  const summaryText =
    signals.length > 0
      ? `Learned: ${signals.join(', ')}`
      : `Remembered preferred pairing (${afterPairs.map(([x, y]) => `${x.name} vs ${y.name}`).join('; ')})`;

  ls.history.unshift({ timestamp: new Date().toISOString(), summary: summaryText });
  if (ls.history.length > 25) ls.history.length = 25;

  return summaryText;
}

function recordDoubleFighterPreference(learningState, preferredAthlete, replacedAthlete = null) {
  const ls = learningState || createLearningState();
  if (preferredAthlete) {
    const prev = ls.doubleFighterBias[preferredAthlete.id]?.score || 0;
    ls.doubleFighterBias[preferredAthlete.id] = { score: clamp(prev - 1.0, -3, 3), name: preferredAthlete.name };
  }
  if (replacedAthlete && replacedAthlete.id !== preferredAthlete?.id) {
    const prev = ls.doubleFighterBias[replacedAthlete.id]?.score || 0;
    ls.doubleFighterBias[replacedAthlete.id] = { score: clamp(prev + 1.0, -3, 3), name: replacedAthlete.name };
  }
  ls.editCount += 1;
  const summary = `Preferred ${preferredAthlete.name} for double-fight slot${replacedAthlete ? ` over ${replacedAthlete.name}` : ''}`;
  ls.history.unshift({ timestamp: new Date().toISOString(), summary });
  if (ls.history.length > 25) ls.history.length = 25;
  return summary;
}

function summarizeLearning(learningState) {
  const ls = learningState || createLearningState();
  const insights = [];
  if (ls.weightMult >= 1.08) insights.push(`Weight parity +${Math.round((ls.weightMult - 1) * 100)}%`);
  else if (ls.weightMult <= 0.92) insights.push(`Weight spread relaxed ${Math.round((1 - ls.weightMult) * 100)}%`);
  if (ls.abilityMult >= 1.08) insights.push(`Ability parity +${Math.round((ls.abilityMult - 1) * 100)}%`);
  else if (ls.abilityMult <= 0.92) insights.push(`Ability spread relaxed ${Math.round((1 - ls.abilityMult) * 100)}%`);
  if ((ls.scoreMult || 1) >= 1.08) insights.push(`GR 1 score parity +${Math.round(((ls.scoreMult || 1) - 1) * 100)}%`);
  else if ((ls.scoreMult || 1) <= 0.92) insights.push(`GR 1 score spread relaxed ${Math.round((1 - (ls.scoreMult || 1)) * 100)}%`);
  if (ls.doubleDisadvantageMult >= 1.1) insights.push(`Mismatch guard +${Math.round((ls.doubleDisadvantageMult - 1) * 100)}%`);
  if (ls.skillOffsetMult >= 1.1) insights.push(`Skill-offsets-size +${Math.round((ls.skillOffsetMult - 1) * 100)}%`);

  const entries = Object.values(ls.pairBias || {});
  return {
    editCount: ls.editCount || 0,
    enabled: ls.enabled !== false,
    weightMult: ls.weightMult,
    abilityMult: ls.abilityMult,
    scoreMult: ls.scoreMult || 1.0,
    doubleDisadvantageMult: ls.doubleDisadvantageMult,
    skillOffsetMult: ls.skillOffsetMult,
    insights,
    preferredPairs: entries.filter((p) => p.score < 0).map((p) => `${p.names[0]} vs ${p.names[1]}`),
    avoidedPairs: entries.filter((p) => p.score > 0).map((p) => `${p.names[0]} vs ${p.names[1]}`),
    recentHistory: (ls.history || []).slice(0, 6),
  };
}

// ============================================================================
// COST MODEL, EVALUATION & PRE-SHEET ISSUE FLAGGING (GR 1 & GR 2)
// ============================================================================

function computePairCost(a, b, profileKey = 'balanced', learningState = null, gr2Context = null) {
  if (a.sex !== b.sex) return Number.POSITIVE_INFINITY;

  const profile = NORM_PROFILES[profileKey] || NORM_PROFILES.balanced;
  const ls = learningState && learningState.enabled !== false ? learningState : null;

  const weightMult = ls ? ls.weightMult : 1.0;
  const abilityMult = ls ? ls.abilityMult : 1.0;
  const scoreMult = ls ? (ls.scoreMult || 1.0) : 1.0;
  const doubleDisMult = ls ? ls.doubleDisadvantageMult : 1.0;
  const skillOffsetMult = ls ? ls.skillOffsetMult : 1.0;

  const weightDiff = Math.abs(a.weight - b.weight);
  const lighterWeight = Math.min(a.weight, b.weight);
  const weightPct = lighterWeight > 0 ? (weightDiff / lighterWeight) * 100 : 100;
  const hwThreshold = a.sex === 'F' ? 175 : 205;
  const effectiveWeightPct = lighterWeight >= hwThreshold ? weightPct * 0.72 : weightPct;
  const abilityDiff = Math.abs(a.ability - b.ability);

  let weightCost = effectiveWeightPct * 1.15;
  if (effectiveWeightPct > profile.maxSafeWeightPct) {
    const excess = effectiveWeightPct - profile.maxSafeWeightPct;
    weightCost += excess * excess * 0.9;
  }
  if (effectiveWeightPct > 18) weightCost += (effectiveWeightPct - 18) * 12;

  let abilityCost = abilityDiff * 9.0;
  if (abilityDiff > 0.5) {
    const excess = abilityDiff - 0.5;
    abilityCost += excess * excess * 11.0;
  }
  if (abilityDiff >= 2.0) abilityCost += (abilityDiff - 1.5) * 35.0;
  if (Math.min(a.ability, b.ability) <= 1.5 && abilityDiff >= 1.5) abilityCost += 40.0;

  let interactionCost = 0;
  if (weightDiff >= 5 && abilityDiff >= 0.5) {
    const heavier = a.weight > b.weight ? a : b;
    const lighter = a.weight > b.weight ? b : a;
    if (heavier.ability > lighter.ability) {
      interactionCost = effectiveWeightPct * abilityDiff * profile.doubleDisadvantagePenalty * doubleDisMult;
    } else if (lighter.ability > heavier.ability && abilityDiff <= 1.0 && effectiveWeightPct <= 14) {
      interactionCost = -Math.min(effectiveWeightPct, 10) * abilityDiff * profile.skillOffsetsSizeBonus * 3.0 * skillOffsetMult;
    }
  }

  // GR 2 additions: GR 1 score parity + rematch avoidance + performance double-disadvantage
  let gr2Cost = 0;
  if (gr2Context) {
    // Strongly avoid repeating a GR 1 matchup!
    if (gr2Context.priorPairs && gr2Context.priorPairs.has(pairKey(a, b))) {
      gr2Cost += 140.0;
    }

    const sA = gr2Context.officialScores ? gr2Context.officialScores[a.id] : undefined;
    const sB = gr2Context.officialScores ? gr2Context.officialScores[b.id] : undefined;
    if (sA !== undefined && sA !== null && sB !== undefined && sB !== null) {
      const scoreDiff = Math.abs(sA - sB);
      // 0–15 pts = tight; 20–30 pts = moderate; 35+ pts = steep penalty
      let sc = scoreDiff * 0.65;
      if (scoreDiff > 15) {
        const ex = (scoreDiff - 15) / 10;
        sc += ex * ex * 8.5;
      }
      if (scoreDiff >= 35) {
        sc += (scoreDiff - 30) * 1.8;
      }
      gr2Cost += sc * (profile.scoreFactor || 1.0) * scoreMult;

      // Performance x Weight interaction: heavier fighter ALSO crushed GR 1 score
      if (weightDiff >= 5 && scoreDiff >= 20) {
        const heavierScore = a.weight > b.weight ? sA : sB;
        const lighterScore = a.weight > b.weight ? sB : sA;
        if (heavierScore > lighterScore) {
          gr2Cost += (effectiveWeightPct / 10) * (scoreDiff / 10) * 9.0 * doubleDisMult;
        } else if (lighterScore > heavierScore && scoreDiff <= 25 && effectiveWeightPct <= 14) {
          // Lighter fighter scored better in GR 1 -> competitive balance!
          gr2Cost -= Math.min(effectiveWeightPct, 10) * 0.7 * skillOffsetMult;
        }
      }
    }
  }

  let memoryAdjust = 0;
  if (ls && ls.pairBias && ls.pairBias[pairKey(a, b)]) {
    memoryAdjust = ls.pairBias[pairKey(a, b)].score * 14.0;
  }

  return Math.max(
    0,
    weightCost * profile.weightFactor * weightMult +
      abilityCost * profile.abilityFactor * abilityMult +
      interactionCost +
      gr2Cost +
      memoryAdjust
  );
}

function evaluateMatchup(a, b, profileKey = 'balanced', learningState = null, gr2Context = null) {
  if (a.sex !== b.sex) throw new Error('Safety violation: Men and women can never be matched.');
  const profile = NORM_PROFILES[profileKey] || NORM_PROFILES.balanced;

  const weightDiff = Math.round(Math.abs(a.weight - b.weight) * 10) / 10;
  const lighterWeight = Math.min(a.weight, b.weight);
  const weightPct = lighterWeight > 0 ? Math.round((weightDiff / lighterWeight) * 1000) / 10 : 0;
  const abilityDiff = Math.round(Math.abs(a.ability - b.ability) * 10) / 10;
  const cost = Math.round(computePairCost(a, b, profileKey, learningState, gr2Context) * 10) / 10;

  const isHeavyweight = lighterWeight >= (a.sex === 'F' ? 175 : 205);
  const safeWeightLimit = isHeavyweight ? profile.maxSafeWeightPct + 5 : profile.maxSafeWeightPct;
  const cautionWeightLimit = isHeavyweight ? profile.cautionWeightPct + 6 : profile.cautionWeightPct;

  const heavier = a.weight >= b.weight ? a : b;
  const lighter = a.weight >= b.weight ? b : a;
  const isDoubleDisadvantage = weightPct >= 8 && abilityDiff >= 1.0 && heavier.ability > lighter.ability;
  const isNoviceVsVeteran = Math.min(a.ability, b.ability) <= 1.5 && abilityDiff >= 1.5;
  const isSkillCompensated =
    weightPct >= 5 &&
    weightPct <= cautionWeightLimit &&
    abilityDiff >= 0.5 &&
    abilityDiff <= 1.0 &&
    lighter.ability > heavier.ability;

  const flags = [];
  const notes = [];

  if (weightPct > cautionWeightLimit) {
    flags.push({ severity: 'high', code: 'WEIGHT_EXCEEDS_NORM', message: `Weight spread ${weightDiff} lbs (${weightPct}%) exceeds ${cautionWeightLimit}% norm` });
  } else if (weightPct > safeWeightLimit) {
    flags.push({ severity: 'warning', code: 'WEIGHT_MODERATE', message: `Moderate weight spread: ${weightDiff} lbs (${weightPct}%)` });
  }
  if (abilityDiff >= 2.0) {
    flags.push({ severity: 'high', code: 'ABILITY_LARGE_GAP', message: `Large ability gap (${abilityDiff.toFixed(1)} pts)` });
  } else if (abilityDiff > profile.maxSafeAbilityDiff) {
    flags.push({ severity: 'warning', code: 'ABILITY_GAP', message: `Ability gap ${abilityDiff.toFixed(1)} exceeds target (${profile.maxSafeAbilityDiff.toFixed(1)})` });
  }
  if (isNoviceVsVeteran) {
    flags.push({ severity: 'high', code: 'NOVICE_SAFETY', message: `Novice (${Math.min(a.ability, b.ability).toFixed(1)}) vs experienced (${Math.max(a.ability, b.ability).toFixed(1)})` });
  }
  if (isDoubleDisadvantage) {
    flags.push({ severity: 'high', code: 'DOUBLE_DISADVANTAGE', message: `Heavier fighter (${heavier.name}) also has higher ability (+${abilityDiff.toFixed(1)})` });
  }

  // GR 2 specific checks
  let scoreDiff = null;
  let isRematch = false;
  let scoreA = null;
  let scoreB = null;

  if (gr2Context) {
    isRematch = Boolean(gr2Context.priorPairs && gr2Context.priorPairs.has(pairKey(a, b)));
    if (isRematch) {
      flags.push({ severity: 'high', code: 'REMATCH_GR1', message: `GR 1 Rematch — ${a.name} and ${b.name} already fought in GR 1` });
    }

    scoreA = gr2Context.officialScores && gr2Context.officialScores[a.id] !== undefined ? gr2Context.officialScores[a.id] : null;
    scoreB = gr2Context.officialScores && gr2Context.officialScores[b.id] !== undefined ? gr2Context.officialScores[b.id] : null;

    if (scoreA === null || scoreB === null) {
      const missingNames = [scoreA === null ? a.name : null, scoreB === null ? b.name : null].filter(Boolean).join(' & ');
      flags.push({ severity: 'warning', code: 'MISSING_GR1_SCORE', message: `Missing GR 1 score for ${missingNames} (paired on weight/ability)` });
    } else {
      scoreDiff = Math.abs(scoreA - scoreB);
      if (scoreDiff >= 35) {
        flags.push({ severity: 'high', code: 'GR1_SCORE_GAP_HIGH', message: `Large GR 1 score gap (${scoreDiff} pts: ${scoreA} vs ${scoreB})` });
      } else if (scoreDiff >= 25) {
        flags.push({ severity: 'warning', code: 'GR1_SCORE_GAP_WARN', message: `Moderate GR 1 score gap (${scoreDiff} pts: ${scoreA} vs ${scoreB})` });
      }

      if (weightPct >= 8 && scoreDiff >= 20) {
        const heavierScore = a.weight >= b.weight ? scoreA : scoreB;
        const lighterScore = a.weight >= b.weight ? scoreB : scoreA;
        if (heavierScore > lighterScore) {
          flags.push({ severity: 'high', code: 'PERFORMANCE_DOUBLE_DISADVANTAGE', message: `Heavier fighter (${heavier.name}) also scored +${scoreDiff} pts higher in GR 1` });
        }
      }
    }
  }

  let rating = 'optimal';
  if (flags.some((f) => f.severity === 'high')) {
    rating = 'review';
    notes.push(...flags.map((f) => f.message));
  } else if (flags.length > 0) {
    rating = 'good';
    notes.push(...flags.map((f) => f.message));
  } else {
    rating = 'optimal';
    if (gr2Context && scoreDiff !== null && scoreDiff <= 15 && !isRematch) {
      notes.push(`New opponent · Tight GR 1 score parity (Δ ${scoreDiff} pts)`);
    } else if (isSkillCompensated) {
      notes.push('Skill offsets slight weight gap');
    } else if (weightPct <= 5 && abilityDiff <= 0.5) {
      notes.push('Tight weight & ability parity');
    } else {
      notes.push('Within grappling safety norms');
    }
  }

  return {
    weightDiff,
    weightPct,
    abilityDiff,
    scoreA,
    scoreB,
    scoreDiff,
    isRematch,
    cost,
    rating,
    isSkillCompensated,
    isDoubleDisadvantage,
    isNoviceVsVeteran,
    flags,
    notes,
  };
}

function findCrossSectionCandidates(roster = [], matchups = [], profileKey = 'balanced', gr2Context = null) {
  const active = (roster || []).filter((s) => s && s.active !== false);
  const bySex = { M: [], F: [] };
  active.forEach((s) => {
    const sx = normalizeSex(s.sex);
    if (sx === 'M' || sx === 'F') {
      bySex[sx].push({ ...s, sex: sx, ability: normalizeAbility(s.ability) });
    }
  });

  // Map athleteId -> first assigned bout index + evaluation
  const assignedMap = new Map();
  (matchups || []).forEach((m, idx) => {
    const ev = m.evaluation || evaluateMatchup(m.fighterA, m.fighterB, profileKey, null, gr2Context);
    [m.fighterA, m.fighterB].forEach((f) => {
      if (!assignedMap.has(f.id)) {
        assignedMap.set(f.id, { matchIdx: idx, boutNumber: m.matchNumber || idx + 1, ev });
      }
    });
  });

  const CRITERIA_HIGH_CODES = new Set(['WEIGHT_EXCEEDS_NORM', 'ABILITY_LARGE_GAP', 'NOVICE_SAFETY', 'DOUBLE_DISADVANTAGE']);
  const flagged = [];
  const flaggedById = {};

  ['M', 'F'].forEach((sx) => {
    const pool = bySex[sx];
    pool.forEach((athlete) => {
      // External guests brought in from another section are already cross-section solutions
      if (athlete.crossSectionGuest) return;
      const others = pool.filter((o) => o.id !== athlete.id);
      const assigned = assignedMap.get(athlete.id) || null;

      if (others.length === 0) {
        const entry = {
          athlete,
          reasons: ['sex'],
          detail: `Only ${sx === 'M' ? 'male' : 'female'} fighter in this section — no same-sex opponent available`,
          label: 'Find another bout in another section',
          matchIdx: assigned ? assigned.matchIdx : null,
          boutNumber: assigned ? assigned.boutNumber : null,
        };
        flagged.push(entry);
        flaggedById[athlete.id] = entry;
        return;
      }

      // Check whether ANY opponent in this section yields a clean match on weight & experience criteria
      let hasAppropriateMatch = false;
      let bestOpp = null;
      let bestEv = null;
      others.forEach((opp) => {
        const ev = evaluateMatchup(athlete, opp, profileKey, null, gr2Context);
        const hasCriteriaHigh = (ev.flags || []).some((fl) => CRITERIA_HIGH_CODES.has(fl.code));
        if (!hasCriteriaHigh) hasAppropriateMatch = true;
        if (!bestEv || ev.cost < bestEv.cost) {
          bestEv = ev;
          bestOpp = opp;
        }
      });

      if (!hasAppropriateMatch && bestEv) {
        const reasons = [];
        const codes = new Set((bestEv.flags || []).map((f) => f.code));
        if (codes.has('WEIGHT_EXCEEDS_NORM') || codes.has('DOUBLE_DISADVANTAGE')) reasons.push('weight');
        if (codes.has('ABILITY_LARGE_GAP') || codes.has('NOVICE_SAFETY') || codes.has('DOUBLE_DISADVANTAGE')) reasons.push('experience');
        if (reasons.length === 0) reasons.push('weight');
        const reasonStr = reasons.join(' & ');
        const detail = `No appropriate match in section on ${reasonStr} (closest: ${bestOpp.name}, Δ ${bestEv.weightDiff} lbs / ${bestEv.weightPct}%, Δ Skill ${bestEv.abilityDiff.toFixed(1)})`;
        const entry = {
          athlete,
          reasons,
          detail,
          label: 'Find another bout in another section',
          matchIdx: assigned ? assigned.matchIdx : null,
          boutNumber: assigned ? assigned.boutNumber : null,
        };
        flagged.push(entry);
        flaggedById[athlete.id] = entry;
      }
    });
  });

  return { flagged, flaggedById };
}

/**
 * Group like sex, weight, and ability fighters into compact Ad-Hoc Substitution Pods (3-5 fighters)
 * for easy mat-side swaps when a student does not show up. Strictly separates Men & Women.
 */
function buildAdHocSubstitutionGroups(matchups = [], roster = [], opts = {}) {
  const filterSex = opts.filterSex || 'ALL';
  const crossSectionIds = opts.crossSectionIds || new Set();

  // Map athleteId -> assigned bout labels + double-fighter status
  const boutRefsById = new Map();
  const doubleIds = new Set();
  const athleteById = new Map();

  (roster || []).forEach((s) => {
    if (s && s.active !== false) {
      const sx = normalizeSex(s.sex);
      if (sx) athleteById.set(s.id, { ...s, sex: sx, ability: normalizeAbility(s.ability) });
    }
  });

  (matchups || []).forEach((m) => {
    const boutNum = m.matchNumber || 0;
    [
      { f: m.fighterA, side: 'BLUE' },
      { f: m.fighterB, side: 'GRAY' },
    ].forEach(({ f, side }) => {
      if (!f) return;
      if (!athleteById.has(f.id)) {
        athleteById.set(f.id, { ...f, sex: normalizeSex(f.sex) || m.sex, ability: normalizeAbility(f.ability) });
      }
      if (!boutRefsById.has(f.id)) boutRefsById.set(f.id, []);
      boutRefsById.get(f.id).push(`#${boutNum} ${side}`);
      if (m.doubleFighterId === f.id) doubleIds.add(f.id);
    });
  });

  // Partition sorted fighters into balanced pods of 3-5 fighters, preferring splits at natural weight/ability gaps
  const partitionIntoPods = (sorted) => {
    const n = sorted.length;
    if (n === 0) return [];
    if (n <= 5) return [sorted];

    const podCount = Math.max(2, Math.round(n / 4));
    const baseSize = Math.floor(n / podCount);
    const extra = n % podCount;
    const pods = [];
    let cursor = 0;

    for (let p = 0; p < podCount; p++) {
      const targetSize = baseSize + (p < extra ? 1 : 0);
      if (p === podCount - 1) {
        pods.push(sorted.slice(cursor));
        break;
      }
      // Look +/-1 around target boundary to split on the largest combined weight+ability jump
      const idealEnd = cursor + targetSize;
      const minEnd = Math.max(cursor + 3, idealEnd - 1);
      const maxEnd = Math.min(n - 3 * (podCount - p - 1), idealEnd + 1);
      let bestEnd = idealEnd;
      let bestGap = -1;
      for (let cand = minEnd; cand <= maxEnd; cand++) {
        if (cand <= cursor || cand >= n) continue;
        const left = sorted[cand - 1];
        const right = sorted[cand];
        const wtGapPct = left.weight > 0 ? ((right.weight - left.weight) / left.weight) * 100 : 0;
        const abGap = Math.abs(right.ability - left.ability) * 4;
        const gap = wtGapPct + abGap;
        if (gap > bestGap) {
          bestGap = gap;
          bestEnd = cand;
        }
      }
      pods.push(sorted.slice(cursor, bestEnd));
      cursor = bestEnd;
    }
    return pods.filter((pod) => pod.length > 0);
  };

  const divisions = [];
  const podLetters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const targetSexes = filterSex === 'M' ? ['M'] : filterSex === 'F' ? ['F'] : ['M', 'F'];

  targetSexes.forEach((sx) => {
    const divAthletes = Array.from(athleteById.values())
      .filter((a) => a.sex === sx)
      .sort((a, b) => a.weight - b.weight || a.ability - b.ability || a.name.localeCompare(b.name));
    if (divAthletes.length === 0) return;

    const rawPods = partitionIntoPods(divAthletes);
    const pods = rawPods.map((members, idx) => {
      const weights = members.map((m) => m.weight);
      const abilities = members.map((m) => m.ability);
      const minW = Math.min(...weights);
      const maxW = Math.max(...weights);
      const minA = Math.min(...abilities);
      const maxA = Math.max(...abilities);
      const fmtW = (w) => (Number.isInteger(w) ? String(w) : w.toFixed(1));
      return {
        podCode: `${sx === 'M' ? 'M' : 'W'}-${podLetters[idx] || idx + 1}`,
        podLabel: `${sx === 'M' ? "Men's" : "Women's"} Pod ${podLetters[idx] || idx + 1}`,
        sex: sx,
        weightRange: minW === maxW ? `${fmtW(minW)} lbs` : `${fmtW(minW)}-${fmtW(maxW)} lbs`,
        abilityRange: minA === maxA ? `Skill ${minA.toFixed(1)}` : `Skill ${minA.toFixed(1)}-${maxA.toFixed(1)}`,
        fighters: members.map((m) => ({
          id: m.id,
          name: m.name,
          sex: m.sex,
          weight: m.weight,
          ability: m.ability,
          boutRefs: boutRefsById.get(m.id) || ['Standby'],
          isDouble: doubleIds.has(m.id),
          isGuest: Boolean(m.crossSectionGuest),
          guestSection: m.guestSection || '',
          needsOtherSection: crossSectionIds.has(m.id),
        })),
      };
    });

    divisions.push({
      sex: sx,
      title: sx === 'M' ? "Men's Division — Ad-Hoc Swap Pods" : "Women's Division — Ad-Hoc Swap Pods",
      totalFighters: divAthletes.length,
      pods,
    });
  });

  return divisions;
}

/**
 * Suggest a post-GR 1 ability adjustment (clamped 1.0-5.0, step 0.5) based on first bout result.
 */
function suggestPostGr1Ability(fighter, gr1Score, opponent = null, oppGr1Score = null) {
  const cur = normalizeAbility(fighter?.ability);
  const sc = normalizeScore(gr1Score);
  if (sc === null) {
    return { currentAbility: cur, suggestedAbility: cur, delta: 0, reason: 'Enter GR 1 score to evaluate' };
  }
  const oppSc = normalizeScore(oppGr1Score);
  const margin = oppSc !== null ? sc - oppSc : null;
  const oppAb = opponent ? normalizeAbility(opponent.ability) : cur;
  const beatStronger = opponent && margin !== null && margin >= 10 && (oppAb > cur || opponent.weight >= fighter.weight + 8);
  const lostToWeaker = opponent && margin !== null && margin <= -15 && oppAb <= cur;

  let delta = 0;
  let reason = 'Confirmed by GR 1 result';

  if (sc >= 90 && (margin === null || margin >= 20) && beatStronger && cur <= 4.0) {
    delta = 1.0;
    reason = `Dominant GR 1 upset (${sc} pts${margin !== null ? `, +${margin} margin` : ''})`;
  } else if (sc >= 85 || (margin !== null && margin >= 20) || beatStronger) {
    delta = 0.5;
    reason = sc >= 85
      ? `Strong GR 1 performance (${sc} pts)`
      : beatStronger
      ? `Outperformed heavier/higher-rated opponent (+${margin} pts)`
      : `Won GR 1 decisively (+${margin} pts)`;
  } else if (sc <= 45 || (margin !== null && margin <= -25) || lostToWeaker) {
    delta = -0.5;
    reason = sc <= 45
      ? `Low GR 1 score (${sc} pts)`
      : lostToWeaker
      ? `Outscored by equal/lower-rated opponent (${margin} pts)`
      : `Large GR 1 loss margin (${margin} pts)`;
  }

  const suggested = normalizeAbility(cur + delta);
  const actualDelta = Math.round((suggested - cur) * 10) / 10;
  return {
    currentAbility: cur,
    suggestedAbility: suggested,
    delta: actualDelta,
    reason: actualDelta === 0 ? 'Confirmed by GR 1 result' : reason,
  };
}

function auditMatchups(matchups, byes = [], profileKey = 'balanced', gr2Context = null, roster = null) {
  const issues = [];
  const athleteAppearances = new Map();

  matchups.forEach((m, idx) => {
    const boutNum = m.matchNumber || idx + 1;
    if (m.fighterA.sex !== m.fighterB.sex) {
      issues.push({ severity: 'high', code: 'CROSS_SEX', matchIdx: idx, boutNumber: boutNum, message: `Fight #${boutNum}: Cross-sex matchup (${m.fighterA.name} vs ${m.fighterB.name}).` });
    }
    if (m.fighterA.id === m.fighterB.id) {
      issues.push({ severity: 'high', code: 'SELF_MATCH', matchIdx: idx, boutNumber: boutNum, message: `Fight #${boutNum}: ${m.fighterA.name} is paired against themselves.` });
    }
    [m.fighterA, m.fighterB].forEach((f) => {
      if (!athleteAppearances.has(f.id)) athleteAppearances.set(f.id, { athlete: f, boutIndices: [] });
      athleteAppearances.get(f.id).boutIndices.push(idx);
    });

    const ev = m.evaluation || evaluateMatchup(m.fighterA, m.fighterB, profileKey, null, gr2Context);
    (ev.flags || []).forEach((flag) => {
      issues.push({ severity: flag.severity, code: flag.code, matchIdx: idx, boutNumber: boutNum, message: `Fight #${boutNum} (${m.fighterA.name} vs ${m.fighterB.name}): ${flag.message}.` });
    });
  });

  const seenPairs = new Map();
  matchups.forEach((m, idx) => {
    const k = pairKey(m.fighterA, m.fighterB);
    if (seenPairs.has(k)) {
      issues.push({ severity: 'high', code: 'DUPLICATE_BOUT', matchIdx: idx, boutNumber: idx + 1, message: `Fight #${idx + 1}: Duplicate of Fight #${seenPairs.get(k) + 1} (${m.fighterA.name} vs ${m.fighterB.name}).` });
    } else seenPairs.set(k, idx);
  });

  let needsFirstLastFix = false;
  athleteAppearances.forEach(({ athlete, boutIndices }) => {
    if (boutIndices.length > 2) {
      issues.push({ severity: 'high', code: 'OVER_SCHEDULED', matchIdx: boutIndices[0], boutNumber: boutIndices[0] + 1, message: `${athlete.name} is scheduled ${boutIndices.length} times (max 2).` });
    } else if (boutIndices.length === 2) {
      const [firstIdx, secondIdx] = boutIndices;
      const divIndices = matchups.map((m, i) => ({ m, i })).filter(({ m }) => m.sex === athlete.sex).map(({ i }) => i);
      const isDivFirst = divIndices.length > 0 && firstIdx === divIndices[0];
      const isDivLast = divIndices.length > 0 && secondIdx === divIndices[divIndices.length - 1];
      const isBackToBack = secondIdx - firstIdx === 1 && matchups.length > 2;

      if (gr2Context && gr2Context.priorDoubleFighterIds && gr2Context.priorDoubleFighterIds.has(athlete.id)) {
        issues.push({ severity: 'warning', code: 'REPEAT_DOUBLE_FIGHTER', matchIdx: firstIdx, boutNumber: firstIdx + 1, message: `${athlete.name} fought twice in GR 1 and is scheduled to fight twice again in GR 2.` });
      }

      if (isBackToBack) {
        needsFirstLastFix = true;
        issues.push({ severity: 'high', code: 'DOUBLE_FIGHT_BACK_TO_BACK', matchIdx: secondIdx, boutNumber: secondIdx + 1, message: `${athlete.name} fights twice back-to-back (Fights #${firstIdx + 1} & #${secondIdx + 1}). Reschedule First & Last.` });
      } else if (!isDivFirst || !isDivLast) {
        needsFirstLastFix = true;
        issues.push({ severity: 'warning', code: 'DOUBLE_FIGHT_NOT_FIRST_LAST', matchIdx: firstIdx, boutNumber: firstIdx + 1, message: `${athlete.name} fights twice (Fights #${firstIdx + 1} & #${secondIdx + 1}) but is not First & Last in their division.` });
      } else {
        issues.push({ severity: 'info', code: 'DOUBLE_FIGHT_SCHEDULED', matchIdx: firstIdx, boutNumber: firstIdx + 1, message: `Odd ${athlete.sex === 'M' ? "Men's" : "Women's"} roster: ${athlete.name} fights twice — scheduled FIRST (Fight #${firstIdx + 1}) & LAST (Fight #${secondIdx + 1}), keeps highest score.` });
      }
    }
  });

  // Cross-section candidate detection: flag fighters with no appropriate match on sex, weight, or experience
  const effectiveRoster = Array.isArray(roster) && roster.length > 0
    ? roster
    : [...Array.from(athleteAppearances.values()).map((x) => x.athlete), ...(byes || [])];
  const { flagged: crossSectionFlags } = findCrossSectionCandidates(effectiveRoster, matchups, profileKey, gr2Context);
  crossSectionFlags.forEach((cf) => {
    issues.push({
      severity: 'high',
      code: 'FIND_OTHER_SECTION',
      athleteId: cf.athlete.id,
      athlete: cf.athlete,
      matchIdx: cf.matchIdx,
      boutNumber: cf.boutNumber,
      message: `${cf.athlete.name}: Find another bout in another section — ${cf.detail}.`,
    });
  });

  (byes || []).forEach((b) => {
    issues.push({ severity: 'warning', code: 'UNMATCHED_STUDENT', matchIdx: null, boutNumber: null, message: `${b.name} (${b.sex === 'M' ? 'Male' : 'Female'}, ${b.weight} lbs) has no opponent.` });
  });

  const rank = { high: 0, warning: 1, info: 2 };
  issues.sort((a, b) => rank[a.severity] - rank[b.severity]);

  return {
    issues,
    crossSectionFlags,
    highCount: issues.filter((i) => i.severity === 'high').length,
    warningCount: issues.filter((i) => i.severity === 'warning').length,
    infoCount: issues.filter((i) => i.severity === 'info').length,
    actionableCount: issues.filter((i) => i.severity === 'high' || i.severity === 'warning').length,
    needsFirstLastFix,
  };
}

// ============================================================================
// OPTIMIZER & FIRST/LAST SCHEDULER
// ============================================================================

function buildCostMatrix(athletes, profileKey, learningState, gr2Context) {
  const n = athletes.length;
  const cost = Array.from({ length: n }, () => new Float64Array(n));
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const c = computePairCost(athletes[i], athletes[j], profileKey, learningState, gr2Context);
      cost[i][j] = c;
      cost[j][i] = c;
    }
  }
  return cost;
}

function solveEvenMatching(indices, costMatrix) {
  const m = indices.length;
  if (m === 0) return { pairs: [], totalCost: 0 };
  const totalPairsCost = (pairs) => pairs.reduce((s, p) => s + costMatrix[p[0]][p[1]], 0);

  function localSearch(initialPairs) {
    const pairs = initialPairs.map((p) => [p[0], p[1]]);
    let improved = true;
    let iter = 0;
    while (improved && iter < 80) {
      improved = false;
      iter++;
      const k = pairs.length;
      for (let p = 0; p < k; p++) {
        for (let q = p + 1; q < k; q++) {
          const [a, b] = pairs[p];
          const [c, d] = pairs[q];
          const cur = costMatrix[a][b] + costMatrix[c][d];
          const opt1 = costMatrix[a][c] + costMatrix[b][d];
          const opt2 = costMatrix[a][d] + costMatrix[b][c];
          if (opt1 + 1e-9 < cur && opt1 <= opt2) {
            pairs[p] = [a, c]; pairs[q] = [b, d]; improved = true;
          } else if (opt2 + 1e-9 < cur) {
            pairs[p] = [a, d]; pairs[q] = [b, c]; improved = true;
          }
        }
      }
      if (!improved && k >= 3 && k <= 30) {
        outer3: for (let p = 0; p < k; p++) {
          for (let q = p + 1; q < k; q++) {
            for (let r = q + 1; r < k; r++) {
              const [a, b] = pairs[p], [c, d] = pairs[q], [e, f] = pairs[r];
              const cur = costMatrix[a][b] + costMatrix[c][d] + costMatrix[e][f];
              const cands = [
                [[a, c], [b, e], [d, f]], [[a, c], [b, f], [d, e]],
                [[a, d], [b, e], [c, f]], [[a, d], [b, f], [c, e]],
                [[a, e], [b, c], [d, f]], [[a, e], [b, d], [c, f]],
                [[a, f], [b, c], [d, e]], [[a, f], [b, d], [c, e]],
              ];
              let bestCand = null, bestVal = cur - 1e-9;
              for (const cand of cands) {
                const val = costMatrix[cand[0][0]][cand[0][1]] + costMatrix[cand[1][0]][cand[1][1]] + costMatrix[cand[2][0]][cand[2][1]];
                if (val < bestVal) { bestVal = val; bestCand = cand; }
              }
              if (bestCand) {
                pairs[p] = bestCand[0]; pairs[q] = bestCand[1]; pairs[r] = bestCand[2];
                improved = true; break outer3;
              }
            }
          }
        }
      }
    }
    return { pairs, totalCost: totalPairsCost(pairs) };
  }

  const start1 = [];
  for (let i = 0; i < m; i += 2) start1.push([indices[i], indices[i + 1]]);
  const edges = [];
  for (let i = 0; i < m; i++) for (let j = i + 1; j < m; j++) edges.push([indices[i], indices[j], costMatrix[indices[i]][indices[j]]]);
  edges.sort((x, y) => x[2] - y[2]);
  const used = new Set(), start2 = [];
  for (const [u, v] of edges) if (!used.has(u) && !used.has(v)) { used.add(u); used.add(v); start2.push([u, v]); }

  const remaining = new Set(indices), start3 = [];
  while (remaining.size > 0) {
    const remArr = Array.from(remaining);
    if (remArr.length === 2) { start3.push([remArr[0], remArr[1]]); break; }
    let worstIdx = remArr[0], maxRegret = -1, bestPartner = remArr[1];
    for (let i = 0; i < remArr.length; i++) {
      const u = remArr[i]; let firstMin = Infinity, secondMin = Infinity, bestV = -1;
      for (let j = 0; j < remArr.length; j++) {
        if (i === j) continue;
        const c = costMatrix[u][remArr[j]];
        if (c < firstMin) { secondMin = firstMin; firstMin = c; bestV = remArr[j]; }
        else if (c < secondMin) secondMin = c;
      }
      if (secondMin - firstMin > maxRegret) { maxRegret = secondMin - firstMin; worstIdx = u; bestPartner = bestV; }
    }
    start3.push([worstIdx, bestPartner]); remaining.delete(worstIdx); remaining.delete(bestPartner);
  }

  return [localSearch(start1), localSearch(start2), localSearch(start3)].sort((x, y) => x.totalCost - y.totalCost)[0];
}

function matchSexPool(pool, options = {}) {
  const profileKey = options.profile || 'balanced';
  const oddMode = options.oddMode || 'double';
  const learningState = options.learningState || null;
  const gr2Context = options.gr2Context || null;
  const preferredDoubleId = options.preferredDoubleId || null;

  const athletes = [...pool].sort((a, b) => a.weight - b.weight || a.ability - b.ability || a.name.localeCompare(b.name));
  const n = athletes.length;
  if (n === 0) return { matchups: [], doubleFighters: [], byes: [] };
  if (n === 1) return { matchups: [], doubleFighters: [], byes: [athletes[0]] };

  const costMatrix = buildCostMatrix(athletes, profileKey, learningState, gr2Context);
  const allIndices = athletes.map((_, idx) => idx);

  if (n % 2 === 0) {
    const res = solveEvenMatching(allIndices, costMatrix);
    res.pairs.sort((p1, p2) => (athletes[p1[0]].weight + athletes[p1[1]].weight) - (athletes[p2[0]].weight + athletes[p2[1]].weight));
    return {
      matchups: res.pairs.map(([i, j]) => ({
        fighterA: athletes[i], fighterB: athletes[j], sex: athletes[i].sex,
        doubleFighterId: null, doubleSlot: null,
        evaluation: evaluateMatchup(athletes[i], athletes[j], profileKey, learningState, gr2Context),
      })),
      doubleFighters: [], byes: [],
    };
  }

  if (oddMode === 'bye') {
    let bestCost = Infinity, bestPairs = [], bestBye = athletes[0];
    for (let byeIdx = 0; byeIdx < n; byeIdx++) {
      const res = solveEvenMatching(allIndices.filter((idx) => idx !== byeIdx), costMatrix);
      if (res.totalCost < bestCost) { bestCost = res.totalCost; bestPairs = res.pairs; bestBye = athletes[byeIdx]; }
    }
    bestPairs.sort((p1, p2) => (athletes[p1[0]].weight + athletes[p1[1]].weight) - (athletes[p2[0]].weight + athletes[p2[1]].weight));
    return {
      matchups: bestPairs.map(([i, j]) => ({
        fighterA: athletes[i], fighterB: athletes[j], sex: athletes[i].sex,
        doubleFighterId: null, doubleSlot: null,
        evaluation: evaluateMatchup(athletes[i], athletes[j], profileKey, learningState, gr2Context),
      })),
      doubleFighters: [], byes: [bestBye],
    };
  }

  // DEFAULT oddMode === 'double': pick 1 fighter to fight twice (First & Last)
  const ls = learningState && learningState.enabled !== false ? learningState : null;
  let bestScore = Infinity, bestPlan = null;
  const candDoubles =
    preferredDoubleId && athletes.some((a) => a.id === preferredDoubleId)
      ? [athletes.findIndex((a) => a.id === preferredDoubleId)]
      : allIndices;

  for (const d of candDoubles) {
    const neighbors = allIndices.filter((idx) => idx !== d).sort((u, v) => costMatrix[d][u] - costMatrix[d][v]).slice(0, Math.min(n - 1, 6));
    let doubleBias = athletes[d].ability < 2.0 ? 8.0 : athletes[d].ability >= 3.0 ? -1.5 : 0;
    // In GR 2, strongly avoid making the same person fight twice again unless explicitly chosen
    if (!preferredDoubleId && gr2Context && gr2Context.priorDoubleFighterIds && gr2Context.priorDoubleFighterIds.has(athletes[d].id)) {
      doubleBias += 45.0;
    }
    if (ls && ls.doubleFighterBias && ls.doubleFighterBias[athletes[d].id]) {
      doubleBias += ls.doubleFighterBias[athletes[d].id].score * 10.0;
    }
    for (let aIdx = 0; aIdx < neighbors.length; aIdx++) {
      for (let bIdx = aIdx + 1; bIdx < neighbors.length; bIdx++) {
        const o1 = neighbors[aIdx], o2 = neighbors[bIdx];
        const restRes = solveEvenMatching(allIndices.filter((idx) => idx !== d && idx !== o1 && idx !== o2), costMatrix);
        const score = costMatrix[d][o1] + costMatrix[d][o2] + restRes.totalCost + doubleBias;
        if (score < bestScore) { bestScore = score; bestPlan = { d, o1, o2, restPairs: restRes.pairs }; }
      }
    }
  }

  const { d, o1, o2, restPairs } = bestPlan;
  restPairs.sort((p1, p2) => (athletes[p1[0]].weight + athletes[p1[1]].weight) - (athletes[p2[0]].weight + athletes[p2[1]].weight));
  const df = athletes[d];

  return {
    matchups: [
      { fighterA: df, fighterB: athletes[o1], sex: df.sex, doubleFighterId: df.id, doubleSlot: 'first', evaluation: evaluateMatchup(df, athletes[o1], profileKey, learningState, gr2Context) },
      ...restPairs.map(([i, j]) => ({ fighterA: athletes[i], fighterB: athletes[j], sex: athletes[i].sex, doubleFighterId: null, doubleSlot: null, evaluation: evaluateMatchup(athletes[i], athletes[j], profileKey, learningState, gr2Context) })),
      { fighterA: df, fighterB: athletes[o2], sex: df.sex, doubleFighterId: df.id, doubleSlot: 'last', evaluation: evaluateMatchup(df, athletes[o2], profileKey, learningState, gr2Context) },
    ],
    doubleFighters: [df], byes: [],
  };
}

function scheduleBoutsFirstAndLast(menMatchups, womenMatchups) {
  const split = (list) => ({
    first: list.filter((m) => m.doubleSlot === 'first'),
    mid: list.filter((m) => !m.doubleSlot),
    last: list.filter((m) => m.doubleSlot === 'last'),
  });
  const m = split(menMatchups), w = split(womenMatchups);
  return [...m.first, ...w.first, ...m.mid, ...w.mid, ...w.last, ...m.last];
}

function normalizeScheduleAndDoubleTags(matchups, profileKey = 'balanced', learningState = null, gr2Context = null) {
  const counts = new Map();
  matchups.forEach((m) => {
    counts.set(m.fighterA.id, (counts.get(m.fighterA.id) || 0) + 1);
    counts.set(m.fighterB.id, (counts.get(m.fighterB.id) || 0) + 1);
  });
  const doubleIds = new Set();
  counts.forEach((c, id) => { if (c === 2) doubleIds.add(id); });
  const seen = new Set();
  const tagged = matchups.map((m) => {
    const dfId = doubleIds.has(m.fighterA.id) ? m.fighterA.id : doubleIds.has(m.fighterB.id) ? m.fighterB.id : null;
    let slot = null;
    if (dfId) { if (!seen.has(dfId)) { seen.add(dfId); slot = 'first'; } else slot = 'last'; }
    return {
      ...m,
      doubleFighterId: dfId,
      doubleSlot: slot,
      evaluation: evaluateMatchup(m.fighterA, m.fighterB, profileKey, learningState, gr2Context),
    };
  });
  return scheduleBoutsFirstAndLast(tagged.filter((m) => m.sex === 'M'), tagged.filter((m) => m.sex === 'F')).map((m, idx) => ({
    ...m,
    matchNumber: idx + 1,
  }));
}

function generateMatchups(roster, options = {}) {
  const profileKey = options.profile || 'balanced';
  const learningState = options.learningState || null;
  const gr2Context = options.gr2Context || null;
  const roundPrefix = gr2Context ? 'gr2' : 'gr1';
  const activeStudents = (roster || []).filter((s) => {
    if (!s || s.active === false) return false;
    if (s.crossSectionGuest && s.guestRound && s.guestRound !== 'both' && s.guestRound !== roundPrefix) return false;
    return true;
  });

  const men = [], women = [], invalid = [];
  for (const s of activeStudents) {
    const sex = normalizeSex(s.sex);
    if (sex === 'M') men.push({ ...s, sex: 'M', ability: normalizeAbility(s.ability) });
    else if (sex === 'F') women.push({ ...s, sex: 'F', ability: normalizeAbility(s.ability) });
    else invalid.push(s);
  }

  const menRes = matchSexPool(men, { ...options, gr2Context, preferredDoubleId: options.preferredDoubleMenId || null });
  const womenRes = matchSexPool(women, { ...options, gr2Context, preferredDoubleId: options.preferredDoubleWomenId || null });
  const ordered = scheduleBoutsFirstAndLast(menRes.matchups, womenRes.matchups);

  const combined = ordered.map((m, idx) => {
    if (m.fighterA.sex !== m.fighterB.sex) throw new Error('CRITICAL SAFETY ERROR: Cross-sex matchup detected.');
    return {
      matchNumber: idx + 1,
      id: `${roundPrefix}_match_${idx + 1}_${m.fighterA.id}_${m.fighterB.id}`,
      approved: false,
      modified: false,
      ...m,
    };
  });

  const byes = [...menRes.byes, ...womenRes.byes];
  return {
    matchups: combined,
    doubleFighters: [...menRes.doubleFighters, ...womenRes.doubleFighters],
    byes,
    invalid,
    audit: auditMatchups(combined, byes, profileKey, gr2Context, activeStudents),
  };
}

const STUDENT_FLAG_CYCLE = ['', 'red', 'yellow'];

function normalizeStudentFlag(flag) {
  const f = String(flag ?? '').trim().toLowerCase();
  return f === 'red' || f === 'yellow' ? f : '';
}

/**
 * Cycles an instructor flag next to a student's name:
 * "" (No Flag) -> "red" -> "yellow" -> "" (No Flag)
 */
function cycleStudentFlag(currentFlag) {
  const cur = normalizeStudentFlag(currentFlag);
  const idx = STUDENT_FLAG_CYCLE.indexOf(cur);
  return STUDENT_FLAG_CYCLE[(idx + 1) % STUDENT_FLAG_CYCLE.length];
}

/**
 * Ranks like-sex, like-weight, and like-ability substitute fighters for a staying opponent
 * when their scheduled partner is a no-show on GR 1 or GR 2 Scores.
 * Hard rule: strictly same sex; excludes the staying fighter and the no-show fighter.
 */
function findQuickSubCandidates(stayingFighter, roster = [], matchups = [], opts = {}) {
  if (!stayingFighter) return [];
  const targetSex = normalizeSex(stayingFighter.sex);
  if (!targetSex) return [];
  const excludeIds = new Set([stayingFighter.id, ...(opts.excludeIds || [])].filter(Boolean));
  const profileKey = opts.profile && NORM_PROFILES[opts.profile] ? opts.profile : 'balanced';
  const gr2Context = opts.gr2Context || null;

  // Map fighter -> current bout labels + pod membership
  const boutRefsById = new Map();
  (matchups || []).forEach((m) => {
    const n = m.matchNumber || 0;
    if (m.fighterA) {
      if (!boutRefsById.has(m.fighterA.id)) boutRefsById.set(m.fighterA.id, []);
      boutRefsById.get(m.fighterA.id).push(`#${n} BLUE`);
    }
    if (m.fighterB) {
      if (!boutRefsById.has(m.fighterB.id)) boutRefsById.set(m.fighterB.id, []);
      boutRefsById.get(m.fighterB.id).push(`#${n} GRAY`);
    }
  });

  const podLabelById = new Map();
  const subGroups = buildAdHocSubstitutionGroups(matchups, roster, { filterSex: targetSex });
  subGroups.forEach((div) => {
    (div.pods || []).forEach((pod) => {
      (pod.fighters || []).forEach((f) => {
        podLabelById.set(f.id, pod.podLabel);
      });
    });
  });
  const stayingPod = podLabelById.get(stayingFighter.id) || null;

  const stayWt = Number(stayingFighter.weight) || 0;
  const stayAb = normalizeAbility(stayingFighter.ability);
  const candidates = [];

  (roster || []).forEach((stu) => {
    if (!stu || stu.active === false || excludeIds.has(stu.id)) return;
    if (normalizeSex(stu.sex) !== targetSex) return;
    const wt = Number(stu.weight) || 0;
    const ab = normalizeAbility(stu.ability);
    const weightDiffLbs = Math.round((wt - stayWt) * 10) / 10;
    const absWeightDiffLbs = Math.abs(weightDiffLbs);
    const minWt = Math.max(1, Math.min(stayWt, wt));
    const weightDiffPct = Math.round((absWeightDiffLbs / minWt) * 1000) / 10;
    const abilityDiff = Math.round(Math.abs(ab - stayAb) * 10) / 10;
    const evalRes = evaluateMatchup(stayingFighter, { ...stu, sex: targetSex, ability: ab }, profileKey, null, gr2Context);
    const samePod = Boolean(stayingPod && podLabelById.get(stu.id) === stayingPod);
    const bouts = boutRefsById.get(stu.id) || [];
    const flag = normalizeStudentFlag(stu.flag);

    // Lower rankScore = better substitute fit (prioritize same-pod, close weight & skill, non-red flag)
    const rankScore =
      weightDiffPct * 2.2 +
      abilityDiff * 10 +
      (samePod ? -6 : 0) +
      (evalRes.isRematch ? 18 : 0) +
      (flag === 'red' ? 25 : flag === 'yellow' ? 6 : 0);

    candidates.push({
      fighter: { ...stu, sex: targetSex, ability: ab, flag },
      samePod,
      podLabel: podLabelById.get(stu.id) || '',
      bouts,
      weightDiffLbs,
      absWeightDiffLbs,
      weightDiffPct,
      abilityDiff,
      isRematch: Boolean(evalRes.isRematch),
      fitLabel: evalRes.fitLabel || (weightDiffPct <= 10 && abilityDiff <= 1 ? 'Ideal' : 'Workable'),
      rankScore,
    });
  });

  candidates.sort((a, b) => a.rankScore - b.rankScore || a.absWeightDiffLbs - b.absWeightDiffLbs || a.abilityDiff - b.abilityDiff);
  return candidates;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    ABILITY_MIN,
    ABILITY_MAX,
    ABILITY_STEP,
    ABILITY_DEFAULT,
    NORM_PROFILES,
    WEIGHT_NORMS,
    STUDENT_FLAG_CYCLE,
    getLetterGrade,
    normalizeAbility,
    normalizeSex,
    normalizeWeight,
    normalizeScore,
    normalizeStudentFlag,
    cycleStudentFlag,
    parseRosterText,
    buildGr1Context,
    buildGr2ScoreMap,
    pe315RawPointsToGrade,
    pe315FinalLetterGrade,
    computeFinalGradeRow,
    createLearningState,
    recordSwapLearning,
    recordDoubleFighterPreference,
    summarizeLearning,
    computePairCost,
    evaluateMatchup,
    findCrossSectionCandidates,
    buildAdHocSubstitutionGroups,
    findQuickSubCandidates,
    suggestPostGr1Ability,
    auditMatchups,
    normalizeScheduleAndDoubleTags,
    generateMatchups,
  };
}
