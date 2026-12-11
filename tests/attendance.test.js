const assert = require('assert');
const att = require('../src/attendance');
const sec = require('../src/security');

console.log('Running PE 315 8-Lesson Attendance tests...\n');
let passed = 0;

function test(name, fn) {
  try {
    fn();
    console.log(`  PASS  ${name}`);
    passed += 1;
  } catch (err) {
    console.error(`  FAIL  ${name}`);
    console.error('       ', err.message);
    process.exitCode = 1;
  }
}

test('Attendance supports exactly 8 lessons by default and cycles through exact 6 states ending in blank', () => {
  assert.strictEqual(att.ATTENDANCE_LESSON_COUNT, 8);
  assert.deepStrictEqual(att.ATTENDANCE_CYCLE, [
    '',
    'Present',
    'Excused - Medical',
    'Bed Rest',
    'Excused - SCA',
    'Unexcused',
  ]);

  let v = '';
  v = att.cycleAttendanceStatus(v); assert.strictEqual(v, 'Present');
  v = att.cycleAttendanceStatus(v); assert.strictEqual(v, 'Excused - Medical');
  v = att.cycleAttendanceStatus(v); assert.strictEqual(v, 'Bed Rest');
  v = att.cycleAttendanceStatus(v); assert.strictEqual(v, 'Excused - SCA');
  v = att.cycleAttendanceStatus(v); assert.strictEqual(v, 'Unexcused');
  v = att.cycleAttendanceStatus(v); assert.strictEqual(v, '');
  // Unknown legacy/garbage input resets smoothly to Present on first tap
  assert.strictEqual(att.cycleAttendanceStatus('Bogus'), 'Present');
});

test('cycleStudentLessonAttendance persists exact lesson slots independently across L1-L8', () => {
  const map = {};
  assert.strictEqual(att.cycleStudentLessonAttendance(map, 'stu_1', 0), 'Present');
  assert.strictEqual(att.cycleStudentLessonAttendance(map, 'stu_1', 0), 'Excused - Medical');
  assert.strictEqual(att.cycleStudentLessonAttendance(map, 'stu_1', 0), 'Bed Rest');
  assert.strictEqual(att.cycleStudentLessonAttendance(map, 'stu_1', 7), 'Present');
  assert.strictEqual(map.stu_1.length, 8);
  assert.strictEqual(map.stu_1[0], 'Bed Rest');
  assert.strictEqual(map.stu_1[1], '');
  assert.strictEqual(map.stu_1[7], 'Present');

  // Out-of-bounds lesson index is ignored safely
  assert.strictEqual(att.cycleStudentLessonAttendance(map, 'stu_1', 8), '');
  assert.strictEqual(att.cycleStudentLessonAttendance(map, 'stu_1', -1), '');
});

test('markLessonBlanksPresent fills only blank cells and preserves Excused/Bed Rest/Unexcused marks', () => {
  const map = {
    stu_1: ['Bed Rest', '', '', '', '', '', '', ''],
    stu_2: ['', '', '', '', '', '', '', ''],
    stu_3: ['Unexcused', '', '', '', '', '', '', ''],
  };
  const changed = att.markLessonBlanksPresent(map, ['stu_1', 'stu_2', 'stu_3'], 0);
  assert.strictEqual(changed, 1);
  assert.strictEqual(map.stu_1[0], 'Bed Rest');
  assert.strictEqual(map.stu_2[0], 'Present');
  assert.strictEqual(map.stu_3[0], 'Unexcused');
});

test('normalizeAttendanceMap strips invalid values and prototype-pollution keys', () => {
  const clean = att.normalizeAttendanceMap({
    stu_1: ['Present', 'INVALID', 'Bed Rest', 'Excused - SCA'],
    __proto__: ['Present'],
  });
  assert.strictEqual(Object.prototype.hasOwnProperty.call(clean, '__proto__'), false);
  assert.deepStrictEqual(clean.stu_1, ['Present', '', 'Bed Rest', 'Excused - SCA', '', '', '', '']);
});

test('summaries and CSV export compute exact counts with formula-injection protection', () => {
  const roster = [
    { id: 's1', name: '=Malicious, Cadet', sex: 'M', weight: 170, ability: 3.0 },
    { id: 's2', name: 'Elena Diaz', sex: 'F', weight: 128, ability: 3.5 },
  ];
  const map = {
    s1: ['Present', 'Excused - Medical', 'Bed Rest', 'Excused - SCA', 'Unexcused', '', '', ''],
    s2: ['Present', 'Present', '', '', '', '', '', ''],
  };
  const col0 = att.computeLessonColumnSummary(map, ['s1', 's2'], 0);
  assert.strictEqual(col0.present, 2);
  assert.strictEqual(col0.marked, 2);

  const secSum = att.computeSectionAttendanceSummary(map, ['s1', 's2']);
  assert.strictEqual(secSum.present, 3);
  assert.strictEqual(secSum.excusedMedical, 1);
  assert.strictEqual(secSum.bedRest, 1);
  assert.strictEqual(secSum.excusedSca, 1);
  assert.strictEqual(secSum.unexcused, 1);
  assert.strictEqual(secSum.marked, 7);

  const csv = att.buildAttendanceCsv(roster, map, 8, sec.sanitizeCsvCell);
  const lines = csv.split('\n');
  assert.strictEqual(lines.length, 3);
  assert.ok(lines[0].includes('Lesson_1,Lesson_2,Lesson_3,Lesson_4,Lesson_5,Lesson_6,Lesson_7,Lesson_8'));
  assert.ok(lines[0].includes('Bed_Rest'));
  assert.ok(lines[1].startsWith(`"'=Malicious, Cadet"`), 'CSV formula injection must be neutralized');
  assert.ok(lines[1].includes('Present,Excused - Medical,Bed Rest,Excused - SCA,Unexcused'));
});

if (!process.exitCode) {
  console.log(`\nAll ${passed} 8-Lesson Attendance tests passed.`);
}
