const assert = require('node:assert/strict');
const {
  ABILITY_DEFAULT,
  getLetterGrade,
  normalizeAbility,
  buildGr1Context,
  createLearningState,
  recordSwapLearning,
  recordDoubleFighterPreference,
  summarizeLearning,
  auditMatchups,
  normalizeScheduleAndDoubleTags,
  generateMatchups,
} = require('../src/matchmaker');

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  PASS  ${name}`);
  } catch (err) {
    console.error(`  FAIL  ${name}`);
    console.error(err);
    process.exitCode = 1;
  }
}

console.log('Running Combatives Matchmaker GR 1 + GR 2 tests...\n');

test('PE 315 Grade Scale maps 0–100 accurately', () => {
  assert.equal(getLetterGrade(95), 'A');
  assert.equal(getLetterGrade(85), 'A-');
  assert.equal(getLetterGrade(70), 'B+');
  assert.equal(getLetterGrade(60), 'B');
  assert.equal(getLetterGrade(45), 'B-');
  assert.equal(getLetterGrade(35), 'C+');
  assert.equal(getLetterGrade(20), 'C');
  assert.equal(getLetterGrade(10), 'C-');
  assert.equal(getLetterGrade(5), 'D');
  assert.equal(getLetterGrade(0), 'F');
});

test('Ability defaults to 3.0 and snaps to 0.5 increments clamped 1.0–5.0', () => {
  assert.equal(normalizeAbility(''), ABILITY_DEFAULT);
  assert.equal(normalizeAbility(2.3), 2.5);
  assert.equal(normalizeAbility(6.5), 5.0);
});

test('HARD RULE: Men and Women NEVER fight in GR 1 or GR 2', () => {
  const roster = [
    { id: 'm1', name: 'M1', weight: 140, sex: 'M', ability: 3.0 },
    { id: 'm2', name: 'M2', weight: 142, sex: 'M', ability: 3.0 },
    { id: 'm3', name: 'M3', weight: 144, sex: 'M', ability: 3.0 },
    { id: 'f1', name: 'F1', weight: 140, sex: 'F', ability: 3.0 },
    { id: 'f2', name: 'F2', weight: 142, sex: 'F', ability: 3.0 },
    { id: 'f3', name: 'F3', weight: 144, sex: 'F', ability: 3.0 },
  ];
  const gr1 = generateMatchups(roster);
  const ctx = buildGr1Context(gr1.matchups, {
    [gr1.matchups[0].id]: { scoreA: 80, scoreB: 75 },
    [gr1.matchups[1].id]: { scoreA: 85, scoreB: 60 },
    [gr1.matchups[2].id]: { scoreA: 70, scoreB: 65 },
    [gr1.matchups[3].id]: { scoreA: 90, scoreB: 55 },
  });
  const gr2 = generateMatchups(roster, { gr2Context: ctx });
  for (const m of [...gr1.matchups, ...gr2.matchups]) {
    assert.equal(m.fighterA.sex, m.fighterB.sex);
  }
});

test('buildGr1Context keeps HIGHEST score for odd-roster double-fighter', () => {
  const f1 = { id: 'f1', name: 'F1', weight: 125, sex: 'F', ability: 3.0 };
  const f2 = { id: 'f2', name: 'F2', weight: 128, sex: 'F', ability: 3.0 };
  const f3 = { id: 'f3', name: 'F3', weight: 131, sex: 'F', ability: 3.0 };
  const gr1 = generateMatchups([f1, f2, f3]);
  assert.equal(gr1.matchups.length, 2);
  const dfId = gr1.doubleFighters[0].id;

  const boutScores = {};
  boutScores[gr1.matchups[0].id] = {
    scoreA: gr1.matchups[0].fighterA.id === dfId ? 62 : 70,
    scoreB: gr1.matchups[0].fighterB.id === dfId ? 62 : 70,
  };
  boutScores[gr1.matchups[1].id] = {
    scoreA: gr1.matchups[1].fighterA.id === dfId ? 88 : 55,
    scoreB: gr1.matchups[1].fighterB.id === dfId ? 88 : 55,
  };

  const ctx = buildGr1Context(gr1.matchups, boutScores);
  assert.equal(ctx.officialScores[dfId], 88, 'Double fighter must keep highest score (88 vs 62)');
  assert.ok(ctx.priorDoubleFighterIds.has(dfId));
});

test('GR 2 avoids GR 1 rematches, pairs similar GR 1 scores, and rotates odd double-fighter', () => {
  // 4 similar-weight men with same ability (3.0) whose GR 1 scores reveal 2 strong (90, 85) & 2 developing (35, 30)
  const m1 = { id: 'm1', name: 'M1', weight: 160, sex: 'M', ability: 3.0 };
  const m2 = { id: 'm2', name: 'M2', weight: 161, sex: 'M', ability: 3.0 };
  const m3 = { id: 'm3', name: 'M3', weight: 162, sex: 'M', ability: 3.0 };
  const m4 = { id: 'm4', name: 'M4', weight: 163, sex: 'M', ability: 3.0 };

  // Pretend GR 1 paired (m1 vs m2) and (m3 vs m4)
  const gr1Bouts = [
    { id: 'b1', fighterA: m1, fighterB: m2, sex: 'M' },
    { id: 'b2', fighterA: m3, fighterB: m4, sex: 'M' },
  ];
  // m1 (90) & m3 (85) scored high; m2 (35) & m4 (30) scored lower
  const ctx = buildGr1Context(gr1Bouts, {
    b1: { scoreA: 90, scoreB: 35 },
    b2: { scoreA: 85, scoreB: 30 },
  });

  const gr2 = generateMatchups([m1, m2, m3, m4], { gr2Context: ctx });
  const pairs = gr2.matchups.map((m) => [m.fighterA.id, m.fighterB.id].sort().join('-')).sort();
  // Should pair high vs high (m1-m3) and developing vs developing (m2-m4), avoiding GR 1 rematches!
  assert.deepEqual(pairs, ['m1-m3', 'm2-m4']);
  assert.equal(gr2.audit.highCount, 0);

  // Odd 5-person division rotates double fighter away from GR 1 double fighter
  const oddPool = [
    { id: 'w1', name: 'W1', weight: 125, sex: 'F', ability: 3.0 },
    { id: 'w2', name: 'W2', weight: 127, sex: 'F', ability: 3.0 },
    { id: 'w3', name: 'W3', weight: 129, sex: 'F', ability: 3.0 },
    { id: 'w4', name: 'W4', weight: 131, sex: 'F', ability: 3.0 },
    { id: 'w5', name: 'W5', weight: 133, sex: 'F', ability: 3.0 },
  ];
  const oddGr1 = generateMatchups(oddPool);
  const gr1DfId = oddGr1.doubleFighters[0].id;
  const oddScores = {};
  oddGr1.matchups.forEach((m) => { oddScores[m.id] = { scoreA: 70, scoreB: 70 }; });
  const oddCtx = buildGr1Context(oddGr1.matchups, oddScores);
  const oddGr2 = generateMatchups(oddPool, { gr2Context: oddCtx });
  assert.notEqual(oddGr2.doubleFighters[0].id, gr1DfId, 'GR 2 should rotate double-fighter to a different student');
  assert.equal(oddGr2.matchups[0].doubleSlot, 'first');
  assert.equal(oddGr2.matchups[oddGr2.matchups.length - 1].doubleSlot, 'last');
});

test('GR 2 pre-sheet audit flags rematches, huge GR 1 score gaps, and performance double-disadvantage', () => {
  const a = { id: 'a', name: 'Light Low', weight: 150, sex: 'M', ability: 3.0 };
  const b = { id: 'b', name: 'Heavy High', weight: 170, sex: 'M', ability: 3.0 };
  const ctx = buildGr1Context([{ id: 'b1', fighterA: a, fighterB: b, sex: 'M' }], {
    b1: { scoreA: 30, scoreB: 90 },
  });
  const gr2 = generateMatchups([a, b], { gr2Context: ctx });
  const codes = gr2.audit.issues.map((i) => i.code);
  assert.ok(codes.includes('REMATCH_GR1'));
  assert.ok(codes.includes('GR1_SCORE_GAP_HIGH'));
  assert.ok(codes.includes('PERFORMANCE_DOUBLE_DISADVANTAGE'));
});

test('Learning engine adapts to GR 2 manual swaps (including score sensitivity)', () => {
  const ls = createLearningState();
  const a = { id: 'a', name: 'A', weight: 155, sex: 'M', ability: 3.0 };
  const b = { id: 'b', name: 'B', weight: 156, sex: 'M', ability: 3.0 };
  const c = { id: 'c', name: 'C', weight: 162, sex: 'M', ability: 3.0 };
  const d = { id: 'd', name: 'D', weight: 163, sex: 'M', ability: 3.0 };
  const scores = { a: 90, b: 40, c: 88, d: 42 };

  // Instructor swaps (a vs b, c vs d) -> (a vs c, b vs d) to match GR 1 scores tightly
  recordSwapLearning(ls, [[a, b], [c, d]], [[a, c], [b, d]], scores);
  assert.ok(ls.scoreMult > 1.0, `Expected scoreMult > 1.0, got ${ls.scoreMult}`);
  const sum = summarizeLearning(ls);
  assert.equal(sum.editCount, 1);

  recordDoubleFighterPreference(ls, c, a);
  assert.ok(ls.doubleFighterBias['c'].score < 0);
});

test('Auto-schedule fixes back-to-back double-fighter bouts', () => {
  const a = { id: 'a', name: 'A', weight: 150, sex: 'M', ability: 3.0 };
  const b = { id: 'b', name: 'B', weight: 152, sex: 'M', ability: 3.0 };
  const c = { id: 'c', name: 'C', weight: 154, sex: 'M', ability: 3.0 };
  const d = { id: 'd', name: 'D', weight: 170, sex: 'M', ability: 3.0 };
  const e = { id: 'e', name: 'E', weight: 172, sex: 'M', ability: 3.0 };
  const bad = [
    { matchNumber: 1, fighterA: a, fighterB: b, sex: 'M' },
    { matchNumber: 2, fighterA: a, fighterB: c, sex: 'M' },
    { matchNumber: 3, fighterA: d, fighterB: e, sex: 'M' },
  ];
  assert.ok(auditMatchups(bad).issues.some((i) => i.code === 'DOUBLE_FIGHT_BACK_TO_BACK'));
  const fixed = normalizeScheduleAndDoubleTags(bad, 'balanced');
  assert.equal(fixed[0].doubleSlot, 'first');
  assert.equal(fixed[2].doubleSlot, 'last');
});

const { buildPe315GradebookXlsx } = require('../src/xlsxExporter');

test('PE 315 10-40-50 final grade curve and weighted formula match official Excel sheet', () => {
  const {
    pe315RawPointsToGrade,
    pe315FinalLetterGrade,
    buildGr2ScoreMap,
    computeFinalGradeRow,
  } = require('../src/matchmaker');

  // Spot-check official piecewise curve points
  assert.equal(pe315RawPointsToGrade(100), 100);
  assert.equal(pe315RawPointsToGrade(90), 93);
  assert.equal(pe315RawPointsToGrade(80), 90);
  assert.equal(pe315RawPointsToGrade(70), 87);
  assert.equal(pe315RawPointsToGrade(60), 84);
  assert.equal(pe315RawPointsToGrade(40), 80);
  assert.equal(pe315RawPointsToGrade(20), 75);
  assert.equal(pe315RawPointsToGrade(10), 70);
  assert.equal(pe315RawPointsToGrade(1), 60);
  assert.equal(pe315RawPointsToGrade(0), 0);

  // Student: Quiz 12/15 (80.0%), GR1 HoP 20 + Grap 60 = 80 raw -> 90%, GR2 Outcomes 15 + Grap 75 = 90 raw -> 93%
  // Weighted: 80*0.1 + 90*0.4 + 93*0.5 = 8 + 36 + 46.5 = 90.5 -> rounded 91 -> A-
  const student = { id: 's1', name: 'Jordan Alvarez', sex: 'M', weight: 165, ability: 3.5 };
  const row = computeFinalGradeRow(
    student,
    { hop: 20, grap: 60, total: 80 },
    { outcomes: 15, grap: 75, total: 90 },
    { quizPts: 12 }
  );
  assert.equal(row.quizGrade, 80);
  assert.equal(row.gr1Total, 80);
  assert.equal(row.gr1Grade40, 90);
  assert.equal(row.gr2Total, 90);
  assert.equal(row.gr2Grade50, 93);
  assert.equal(row.finalExact, 90.5);
  assert.equal(row.finalRounded, 91);
  assert.equal(row.finalLetter, 'A-');
  assert.equal(pe315FinalLetterGrade(93), 'A');

  // Double-fighter in GR 2 keeps highest total & that bout's exact breakdown
  const gr2Map = buildGr2ScoreMap(
    [
      { id: 'b1', fighterA: student, fighterB: { id: 's2', name: 'Opp1', sex: 'M', weight: 165, ability: 3.0 } },
      { id: 'b2', fighterA: student, fighterB: { id: 's3', name: 'Opp2', sex: 'M', weight: 166, ability: 3.0 } },
    ],
    {
      b1: { grapA: 45, courageA: 5, appTechA: 5, scoreA: 55, grapB: 50, courageB: 8, appTechB: 8, scoreB: 66 },
      b2: { grapA: 70, courageA: 8, appTechA: 7, scoreA: 85, grapB: 40, courageB: 6, appTechB: 6, scoreB: 52 },
    }
  );
  assert.equal(gr2Map.officialScores['s1'], 85);
  assert.equal(gr2Map.bestBreakdown['s1'].grap, 70);
  assert.equal(gr2Map.bestBreakdown['s1'].outcomes, 15);

  // Verify pure-JS .xlsx ZIP output starts with PK header & has non-empty payload
  const xlsxBytes = buildPe315GradebookXlsx([row], { instructor: 'CPT Smith', goSection: 'GO 2 / Sec A1' });
  assert.equal(xlsxBytes[0], 0x50); // 'P'
  assert.equal(xlsxBytes[1], 0x4b); // 'K'
  assert.ok(xlsxBytes.length > 2000);
});

const { buildPe315SheetsPdf } = require('../src/pdfExporter');

test('PE 315 GR 1 & GR 2 sheets export as valid US Letter Landscape PDF 1.4 with 2 blank ad-hoc sheets + Ad-Hoc Pods', () => {
  const { buildAdHocSubstitutionGroups } = require('../src/matchmaker');
  const roster = [
    { id: 'p1', name: 'Marcus Reid', weight: 150, sex: 'M', ability: 3.0 },
    { id: 'p2', name: 'Devon Brooks', weight: 154, sex: 'M', ability: 3.0 },
    { id: 'p3', name: 'Caleb Foster', weight: 162, sex: 'M', ability: 3.5 },
    { id: 'p4', name: 'Maya Patel', weight: 118, sex: 'F', ability: 2.5 },
    { id: 'p5', name: 'Elena Diaz', weight: 124, sex: 'F', ability: 3.0 },
  ];
  const { matchups, audit } = generateMatchups(roster, { profile: 'balanced', oddMode: 'double' });
  const adHocGroups = buildAdHocSubstitutionGroups(matchups, roster);
  const gr1Pdf = buildPe315SheetsPdf(matchups, {
    isGr2: false, course: 'PE 315', grLabel: 'GR 1', instructor: 'CPT Smith', section: 'M1', goVal: 'A', dateStr: '28 Nov 2026',
    adHocGroups, crossSectionFlags: audit.crossSectionFlags,
  });
  const gr1Str = Buffer.from(gr1Pdf).toString('latin1');
  assert.ok(gr1Str.startsWith('%PDF-1.4\n'), 'Must start with %PDF-1.4 header');
  assert.ok(gr1Str.includes('/MediaBox [ 0 0 792 612 ]'), 'Must be US Letter Landscape (792x612 pt)');
  assert.ok(gr1Str.includes(`/Count ${Math.ceil(matchups.length / 2) + 2 + 1}`), 'Must include bout pages + 2 blank sheets + 1 Ad-Hoc Pods page');
  assert.ok(gr1Str.includes('BLANK AD-HOC BOUT SHEET'), 'Must include labeled blank ad-hoc bout sheets');
  assert.ok(gr1Str.includes('AD-HOC SWAP PODS'), 'Must include Ad-Hoc Swap Pods page');
  assert.ok(gr1Str.includes('Quant \\(20\\)'), 'GR 1 PDF must include 80/20 Quant (20) section');
  assert.ok(gr1Str.includes('Qual \\(80\\)'), 'GR 1 PDF must include 80/20 Qual (80) section');
  assert.ok(gr1Str.includes('1. Base & Posture'), 'GR 1 PDF must include Qualitative dimensions');
  assert.ok(gr1Str.includes('ROE / Safety / Bearing'), 'GR 1 PDF must include ROE Deduction row');
  assert.ok(gr1Str.includes('93-100'), 'GR 1 PDF must include Standard Academic Grade Scale');
  assert.ok(gr1Str.trimEnd().endsWith('%%EOF'), 'Must end with %%EOF');

  const sampleScores = {
    [matchups[0].id]: {
      quantA: 15, qualA: 72, roeA: -5, scoreA: 82, gradeA: 'B-',
      rubricA: { quant: { submissions: { armbar_guard: '+' }, advancements: { pass: '/' }, positions: {} }, qual: { basePosture: 'A-' }, roeAdj: -5, comments: 'Good pressure' },
    },
  };
  const gr2Pdf = buildPe315SheetsPdf(matchups, {
    isGr2: true, course: 'PE 315', grLabel: 'GR 2', gr1Scores: { p1: 88, p2: 91 },
    boutScores: sampleScores, includeFilledScores: true,
  });
  const gr2Str = Buffer.from(gr2Pdf).toString('latin1');
  assert.ok(gr2Str.includes(`/Count ${Math.ceil(matchups.length / 2) + 2}`), 'GR 2 PDF defaults to bout pages + 2 blank ad-hoc sheets');
  assert.ok(gr2Str.includes('GR1: 88') || gr2Str.includes('GR1: 91'), 'GR 2 PDF must include GR 1 score reference');
  assert.ok(gr2Str.includes('Quant \\(20\\): 15 / 20'), 'GR 2 PDF must render pre-filled Quant (20) when includeFilledScores is true');
  assert.ok(gr2Str.includes('Qual: 72/80'), 'GR 2 PDF must render pre-filled Qual (80) when includeFilledScores is true');
  assert.ok(gr2Str.includes('80/20 KEY'), 'GR 2 PDF must include 80/20 KEY reference');
});

test('Flags fighters with no appropriate match on sex/weight/experience as "Find another bout in another section" & supports round-scoped cross-section guests', () => {
  const { findCrossSectionCandidates } = require('../src/matchmaker');
  const roster = [
    { id: 'm1', name: 'Light Male', weight: 140, sex: 'M', ability: 3.0 },
    { id: 'm2', name: 'Mid Male', weight: 145, sex: 'M', ability: 3.0 },
    { id: 'm3', name: 'Outlier Heavy', weight: 260, sex: 'M', ability: 5.0 },
    { id: 'f1', name: 'Sole Female', weight: 130, sex: 'F', ability: 3.0 },
  ];
  const res = generateMatchups(roster, { profile: 'balanced', oddMode: 'double' });
  const { flagged, flaggedById } = findCrossSectionCandidates(roster, res.matchups, 'balanced');
  assert.ok(flaggedById['f1'], 'Sole female must be flagged for another section');
  assert.equal(flaggedById['f1'].label, 'Find another bout in another section');
  assert.ok(flaggedById['f1'].reasons.includes('sex'));
  assert.ok(flaggedById['m3'], 'Extreme weight/ability outlier must be flagged for another section');
  assert.ok(res.audit.issues.some((i) => i.code === 'FIND_OTHER_SECTION' && i.athleteId === 'f1'));

  // Importing a matching GR 1-only female guest from Sec M3 clears f1's flag in GR 1 without leaking into GR 2
  const withGuest = [
    ...roster,
    { id: 'g1', name: 'Guest Female', weight: 132, sex: 'F', ability: 3.0, crossSectionGuest: true, guestSection: 'M3', guestRound: 'gr1' },
  ];
  const gr1WithGuest = generateMatchups(withGuest, { profile: 'balanced', oddMode: 'double' });
  assert.ok(!gr1WithGuest.audit.crossSectionFlags.some((c) => c.athlete.id === 'f1'), 'Guest resolves f1 cross-section flag in GR 1');
  const gr2WithoutGr1Guest = generateMatchups(withGuest, { profile: 'balanced', oddMode: 'double', gr2Context: { officialScores: {}, priorPairs: new Set(), priorDoubleFighterIds: new Set() } });
  assert.ok(!gr2WithoutGr1Guest.matchups.some((m) => m.fighterA.id === 'g1' || m.fighterB.id === 'g1'), 'GR 1-only guest must not appear in GR 2');
});

test('Ad-Hoc Substitution Pods strictly separate sex and cluster fighters by weight & ability into 3-5 person pods', () => {
  const { buildAdHocSubstitutionGroups } = require('../src/matchmaker');
  const roster = [
    { id: 'm1', name: 'M1', weight: 138, sex: 'M', ability: 2.5 },
    { id: 'm2', name: 'M2', weight: 142, sex: 'M', ability: 3.0 },
    { id: 'm3', name: 'M3', weight: 150, sex: 'M', ability: 2.5 },
    { id: 'm4', name: 'M4', weight: 165, sex: 'M', ability: 3.5 },
    { id: 'm5', name: 'M5', weight: 170, sex: 'M', ability: 3.0 },
    { id: 'm6', name: 'M6', weight: 195, sex: 'M', ability: 3.5 },
    { id: 'm7', name: 'M7', weight: 205, sex: 'M', ability: 4.0 },
    { id: 'm8', name: 'M8', weight: 215, sex: 'M', ability: 3.5 },
    { id: 'f1', name: 'F1', weight: 115, sex: 'F', ability: 2.5 },
    { id: 'f2', name: 'F2', weight: 122, sex: 'F', ability: 3.0 },
    { id: 'f3', name: 'F3', weight: 130, sex: 'F', ability: 3.0 },
    { id: 'f4', name: 'F4', weight: 140, sex: 'F', ability: 3.5 },
  ];
  const { matchups } = generateMatchups(roster);
  const divs = buildAdHocSubstitutionGroups(matchups, roster);
  assert.equal(divs.length, 2);
  divs.forEach((d) => {
    d.pods.forEach((pod) => {
      assert.ok(pod.fighters.length >= 3 && pod.fighters.length <= 5, `Pod size ${pod.fighters.length} should be 3-5`);
      pod.fighters.forEach((f) => assert.equal(f.sex, d.sex, 'Pods must never mix sexes'));
    });
  });
});

test('Post-GR 1 ability recommendation adjusts based on first bout result and clamps 1.0–5.0', () => {
  const { suggestPostGr1Ability } = require('../src/matchmaker');
  const f = { id: 'a', name: 'Fighter A', weight: 160, sex: 'M', ability: 3.0 };
  const opp = { id: 'b', name: 'Fighter B', weight: 170, sex: 'M', ability: 3.5 };
  const up = suggestPostGr1Ability(f, 92, opp, 65);
  assert.ok(up.delta >= 0.5 && up.suggestedAbility > 3.0, 'Dominant upset should suggest ability increase');
  const down = suggestPostGr1Ability({ ...f, ability: 3.5 }, 40, { ...opp, ability: 3.0 }, 75);
  assert.equal(down.delta, -0.5);
  assert.equal(down.suggestedAbility, 3.0);
  const clamped = suggestPostGr1Ability({ ...f, ability: 5.0 }, 98, opp, 50);
  assert.equal(clamped.suggestedAbility, 5.0, 'Ability must clamp at 5.0 max');
});

test('Clickable student flags cycle cleanly: No Flag -> Red -> Yellow -> No Flag', () => {
  const { normalizeStudentFlag, cycleStudentFlag } = require('../src/matchmaker');
  assert.equal(normalizeStudentFlag('RED'), 'red');
  assert.equal(normalizeStudentFlag('yellow'), 'yellow');
  assert.equal(normalizeStudentFlag('green'), '');
  let f = '';
  f = cycleStudentFlag(f); assert.equal(f, 'red');
  f = cycleStudentFlag(f); assert.equal(f, 'yellow');
  f = cycleStudentFlag(f); assert.equal(f, '');
});

test('findQuickSubCandidates enforces same-sex only and ranks like weight/ability fighters first', () => {
  const { findQuickSubCandidates } = require('../src/matchmaker');
  const roster = [
    { id: 'm1', name: 'Staying Male', weight: 165, sex: 'M', ability: 3.0, active: true },
    { id: 'm2', name: 'No-Show Male', weight: 168, sex: 'M', ability: 3.0, active: true },
    { id: 'm3', name: 'Close Sub', weight: 167, sex: 'M', ability: 3.0, active: true, flag: '' },
    { id: 'm4', name: 'Heavy Far', weight: 235, sex: 'M', ability: 5.0, active: true, flag: '' },
    { id: 'm5', name: 'Close Red Flagged', weight: 166, sex: 'M', ability: 3.0, active: true, flag: 'red' },
    { id: 'f1', name: 'Female Same Weight', weight: 165, sex: 'F', ability: 3.0, active: true },
  ];
  const cands = findQuickSubCandidates(roster[0], roster, [], { excludeIds: ['m2'] });
  assert.ok(cands.every((c) => c.fighter.sex === 'M'), 'Must never include opposite sex');
  assert.ok(!cands.some((c) => c.fighter.id === 'm1' || c.fighter.id === 'm2'), 'Must exclude staying and no-show fighter');
  assert.equal(cands[0].fighter.id, 'm3', 'Closest unflagged like-weight/ability male should rank first');
});

console.log(`\nAll ${passed} tests passed.`);
