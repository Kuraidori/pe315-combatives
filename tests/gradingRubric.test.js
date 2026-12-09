const assert = require('assert');
const gr = require('../src/gradingRubric.js');

let passed = 0;
function test(name, fn) {
  try {
    fn();
    console.log(`  PASS  ${name}`);
    passed++;
  } catch (err) {
    console.error(`  FAIL  ${name}`);
    console.error(err);
    process.exitCode = 1;
  }
}

console.log('Running PE 315 80/20 (+/-) Grading Rubric tests...\n');

test('All 5 qualitative dimensions and 11 +/- tiers match exact Rubric Reference point values (80 pts max)', () => {
  assert.strictEqual(gr.QUALITATIVE_DIMENSIONS.length, 5);
  assert.strictEqual(gr.QUALITATIVE_TIERS.length, 11);
  const expected = [
    ['A', 16], ['A-', 15], ['B+', 14], ['B', 13.5], ['B-', 13],
    ['C+', 12], ['C', 11.5], ['C-', 11], ['D', 9.5], ['F', 4], ['0', 0],
  ];
  expected.forEach(([code, pts]) => {
    assert.strictEqual(gr.getTierPoints(code), pts, `Tier ${code} must equal ${pts}`);
  });
  assert.strictEqual(gr.getTierPoints('A') * 5, 80);
});

test('All 55 Key Characteristics strings (5 dims x 11 tiers) are populated verbatim from B19:L23', () => {
  let count = 0;
  gr.QUALITATIVE_DIMENSIONS.forEach((d) => {
    gr.QUALITATIVE_TIERS.forEach((t) => {
      const txt = gr.getKeyCharacteristic(d.key, t.code);
      assert(typeof txt === 'string' && txt.length >= 25, `Missing characteristic for ${d.key} / ${t.code}`);
      count++;
    });
  });
  assert.strictEqual(count, 55);
  assert(gr.getKeyCharacteristic('basePosture', 'A').startsWith('GD: Upper/lower body linked'));
  assert(gr.getKeyCharacteristic('couragePace', 'F').includes('ROE/safety/bearing failures trigger deduction/F'));
  assert.strictEqual(gr.getKeyCharacteristic('submissionThreat', '0'), 'Non-participation or refusal to engage.');
});

test('Touch-friendly Quantitative cell tap cycles work for submissions vs advancements/positions and cap at 20 pts', () => {
  // Submission cycle: "" -> "/" (5) -> "+" (10) -> ""
  let s = '';
  s = gr.cycleQuantCell(s, 'submission'); assert.strictEqual(s, '/'); assert.strictEqual(gr.scoreQuantSymbol(s), 5);
  s = gr.cycleQuantCell(s, 'submission'); assert.strictEqual(s, '+'); assert.strictEqual(gr.scoreQuantSymbol(s), 10);
  s = gr.cycleQuantCell(s, 'submission'); assert.strictEqual(s, '');  assert.strictEqual(gr.scoreQuantSymbol(s), 0);

  // Advancement / Position cycle: "" -> "/" (5) -> "//" (10) -> ""
  let p = '';
  p = gr.cycleQuantCell(p, 'position'); assert.strictEqual(p, '/');  assert.strictEqual(gr.scoreQuantSymbol(p), 5);
  p = gr.cycleQuantCell(p, 'position'); assert.strictEqual(p, '//'); assert.strictEqual(gr.scoreQuantSymbol(p), 10);
  p = gr.cycleQuantCell(p, 'position'); assert.strictEqual(p, '');   assert.strictEqual(gr.scoreQuantSymbol(p), 0);

  // Cap at 20 pts even when raw tally exceeds 20
  const side = gr.createEmptyBoutSide8020();
  side.quant.submissions.armbar_guard = '+';       // 10
  side.quant.submissions.choke_kneeRear = '+';     // 10
  side.quant.advancements.sweep = '//';            // 10
  side.quant.positions.frontMt = '/';              // 5 (raw = 35 -> capped = 20)
  const qRes = gr.computeQuantTotal(side.quant);
  assert.strictEqual(qRes.raw, 35);
  assert.strictEqual(qRes.capped, 20);
  assert.strictEqual(qRes.isCapped, true);
});

test('Standard Academic Grade Scale maps every boundary accurately (93+ A ... <60 F)', () => {
  const cases = [
    [100, 'A'], [93, 'A'], [92.5, 'A-'], [90, 'A-'], [89.5, 'B+'], [87, 'B+'],
    [86.5, 'B'], [83, 'B'], [82.5, 'B-'], [80, 'B-'], [79.5, 'C+'], [77, 'C+'],
    [76.5, 'C'], [73, 'C'], [72.5, 'C-'], [70, 'C-'], [69.5, 'D'], [60, 'D'],
    [59.5, 'F'], [0, 'F'], [null, '—'],
  ];
  cases.forEach(([score, expected]) => {
    assert.strictEqual(gr.getAcademicLetterGrade(score), expected, `Score ${score} -> ${expected}`);
  });
});

test('End-to-end 80/20 bout evaluation computes Quant + Qual + negative ROE deduction with [0, 100] clamp', () => {
  const side = gr.createEmptyBoutSide8020();
  side.quant.submissions.armbar_frontMt = '+'; // 10
  side.quant.advancements.pass = '/';          // 5
  side.quant.positions.sideMt = '/';           // 5 -> Quant = 20
  side.qual.basePosture = 'A-';                // 15
  side.qual.handFighting = 'B+';               // 14
  side.qual.anglesTransitions = 'B';           // 13.5
  side.qual.submissionThreat = 'A';            // 16
  side.qual.couragePace = 'B-';                // 13 -> Qual = 71.5

  const res1 = gr.evaluateBoutSide8020(side);
  assert.strictEqual(res1.quant, 20);
  assert.strictEqual(res1.qual, 71.5);
  assert.strictEqual(res1.total, 91.5);
  assert.strictEqual(res1.grade, 'A-');

  // Apply -10 ROE deduction -> 81.5 (B-)
  side.roeAdj = -10;
  const res2 = gr.evaluateBoutSide8020(side);
  assert.strictEqual(res2.total, 81.5);
  assert.strictEqual(res2.grade, 'B-');

  // Clamp floor at 0
  side.roeAdj = -100;
  const res3 = gr.evaluateBoutSide8020(side);
  assert.strictEqual(res3.total, 0);
  assert.strictEqual(res3.grade, 'F');
});

test('5-second lock timer allows cycling within 5s and appends additional slashes/pluses after 5s', () => {
  assert.strictEqual(gr.QUANT_LOCK_MS, 5000);

  // Submission cell: rapid taps within 5s cycle "" -> "/" -> "+" -> ""
  let s = gr.applyQuantTap('', 'submission', null, 1000);
  assert.strictEqual(s.value, '/');
  assert.strictEqual(s.burst.expiresAt, 6000);

  s = gr.applyQuantTap(s.value, 'submission', s.burst, 2500);
  assert.strictEqual(s.value, '+');
  assert.strictEqual(s.burst.expiresAt, 7500);

  // Wait > 5s (at t = 13000): previous "+" is locked; next tap appends a new "/" -> "+/"
  s = gr.applyQuantTap(s.value, 'submission', s.burst, 13000);
  assert.strictEqual(s.value, '+/');
  assert.strictEqual(gr.scoreQuantSymbol(s.value), 15);

  // Tap again within 5s (at t = 15000): upgrades new "/" to "+" -> "++" (20 pts)
  s = gr.applyQuantTap(s.value, 'submission', s.burst, 15000);
  assert.strictEqual(s.value, '++');
  assert.strictEqual(gr.scoreQuantSymbol(s.value), 20);

  // Tap a 3rd time within 5s (at t = 16000): cancels just the uncommitted burst, keeping locked "+"
  s = gr.applyQuantTap(s.value, 'submission', s.burst, 16000);
  assert.strictEqual(s.value, '+');
  assert.strictEqual(s.burst, null);

  // Position cell: accumulate multiple passes across the bout ("/" -> wait 5s -> "//" -> rapid tap -> "///")
  let p = gr.applyQuantTap('', 'position', null, 1000);
  assert.strictEqual(p.value, '/');
  p = gr.applyQuantTap(p.value, 'position', p.burst, 7000); // > 5s elapsed
  assert.strictEqual(p.value, '//');
  p = gr.applyQuantTap(p.value, 'position', p.burst, 8500); // within 5s -> upgrades pending "/" to "//" => "///"
  assert.strictEqual(p.value, '///');
  assert.strictEqual(gr.scoreQuantSymbol(p.value), 15);

  // popLastQuantMark removes one mark cleanly
  assert.strictEqual(gr.popLastQuantMark('+//'), '+/');
  assert.strictEqual(gr.popLastQuantMark('+/'), '+');
  assert.strictEqual(gr.popLastQuantMark('+'), '');
  assert.strictEqual(gr.popLastQuantMark(''), '');

  // 3-second hold upgrades last "/" into "+" (attempt -> success)
  assert.strictEqual(gr.QUANT_UPGRADE_HOLD_MS, 3000);
  assert.deepStrictEqual(gr.upgradeLastSlashToPlus('/'), { value: '+', upgraded: true });
  assert.deepStrictEqual(gr.upgradeLastSlashToPlus('+/'), { value: '++', upgraded: true });
  assert.deepStrictEqual(gr.upgradeLastSlashToPlus('//'), { value: '/+', upgraded: true });
  assert.deepStrictEqual(gr.upgradeLastSlashToPlus('+'), { value: '+', upgraded: false });
  assert.deepStrictEqual(gr.upgradeLastSlashToPlus(''), { value: '', upgraded: false });
});

test('normalizeBoutSide8020 preserves valid handwritten notesStrokes and clamps coords', () => {
  const empty = gr.createEmptyBoutSide8020();
  assert.deepStrictEqual(empty.notesStrokes, []);

  const norm = gr.normalizeBoutSide8020({
    comments: 'Keep elbows tucked',
    notesStrokes: [
      { color: 'blue', width: 2.5, pts: [[-0.2, 0.5], [1.4, 0.25], ['bad', 0.1]] },
      { color: 'invalid', width: 99, pts: [[0.123456, 0.987654]] },
      { color: 'red', pts: [] },
      null,
    ],
  });
  assert.strictEqual(norm.comments, 'Keep elbows tucked');
  assert.strictEqual(norm.notesStrokes.length, 2);
  assert.deepStrictEqual(norm.notesStrokes[0], {
    color: 'blue',
    width: 2.5,
    pts: [[0, 0.5], [1, 0.25]],
  });
  assert.deepStrictEqual(norm.notesStrokes[1], {
    color: 'ink',
    width: 8,
    pts: [[0.1235, 0.9877]],
  });
});

if (!process.exitCode) {
  console.log(`\nAll ${passed} 80/20 Grading Rubric tests passed.`);
}
