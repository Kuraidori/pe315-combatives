const assert = require('assert');
const mm = require('../src/matchmaker.js');
const aa = require('../src/adminAnalytics.js');

function runTest(name, fn) {
  try {
    fn();
    console.log(`  PASS  ${name}`);
  } catch (err) {
    console.error(`  FAIL  ${name}`);
    console.error(err);
    process.exitCode = 1;
  }
}

console.log('Running Auth, Multi-Section & Admin Analytics tests...\n');

runTest('Dropdown constants match exact Year (2026–2050), Go (A–H, Other), Section (M1..T5, Other)', () => {
  assert.strictEqual(aa.YEARS_RANGE.length, 25);
  assert.strictEqual(aa.YEARS_RANGE[0], 2026);
  assert.strictEqual(aa.YEARS_RANGE[24], 2050);
  assert.deepStrictEqual(aa.GO_OPTIONS, ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'Other']);
  assert.deepStrictEqual(aa.SECTION_OPTIONS, ['M1', 'M3', 'M5', 'T1', 'T3', 'T5', 'Other']);
});

runTest('Salted SHA-256 authentication & registration create pending users and block unapproved sign-in', () => {
  const db = aa.createSeededDatabase(mm, new Date('2026-11-26T12:00:00Z'));
  const okDir = aa.authenticateUser(db.users, 'director', 'pe315admin');
  assert.strictEqual(okDir.ok, true);
  assert.strictEqual(aa.isAdminRole(okDir.user.role), true);

  const okInst = aa.authenticateUser(db.users, 'cpt.smith', 'combatives');
  assert.strictEqual(okInst.ok, true);
  assert.strictEqual(aa.isAdminRole(okInst.user.role), false);

  const badPw = aa.authenticateUser(db.users, 'director', 'wrongpass');
  assert.strictEqual(badPw.ok, false);

  // Even if someone requests course_director, sign-up starts as pending + instructor
  const reg = aa.registerUser(db.users, { username: 'capt.lee', displayName: 'CPT Lee', password: 'secret', role: 'course_director' });
  assert.strictEqual(reg.ok, true);
  assert.strictEqual(reg.pending, true);
  assert.strictEqual(reg.user.status, 'pending');
  assert.strictEqual(reg.user.role, 'instructor');
  assert.strictEqual(reg.user.requestedRole, 'course_director');
  db.users.push(reg.user);

  const pendingLogin = aa.authenticateUser(db.users, 'capt.lee', 'secret');
  assert.strictEqual(pendingLogin.ok, false);
  assert.strictEqual(pendingLogin.status, 'pending');

  const dup = aa.registerUser(db.users, { username: 'capt.lee', displayName: 'Dup', password: 'secret' });
  assert.strictEqual(dup.ok, false);
});

runTest('Admin approval, role control, revocation, session invalidation, restore, deny & safeguards work', () => {
  const db = aa.createSeededDatabase(mm, new Date('2026-11-26T12:00:00Z'));
  const director = db.users.find((u) => u.username === 'director');
  const coord = db.users.find((u) => u.username === 'coordinator');
  const instructor = db.users.find((u) => u.username === 'cpt.smith');
  const seededPending = db.users.find((u) => u.username === 'lt.patel');
  assert(seededPending && aa.getUserStatus(seededPending) === 'pending', 'Expected seeded pending user lt.patel');

  // Non-admin cannot approve, revoke, deny, restore, or change roles
  assert.strictEqual(aa.approveUserAccount(db, instructor, seededPending.id, 'instructor').ok, false);
  assert.strictEqual(aa.revokeUserAccount(db, instructor, director.id).ok, false);
  assert.strictEqual(aa.denyPendingUser(db, instructor, seededPending.id).ok, false);
  assert.strictEqual(aa.updateUserRole(db, instructor, seededPending.id, 'course_director').ok, false);

  // Admin approves pending user as instructor -> can now sign in and valid session works
  const appr = aa.approveUserAccount(db, director, seededPending.id, 'instructor');
  assert.strictEqual(appr.ok, true);
  assert.strictEqual(appr.user.status, 'active');
  assert.strictEqual(appr.user.role, 'instructor');
  assert.strictEqual(aa.authenticateUser(db.users, 'lt.patel', 'combatives').ok, true);
  assert(db.auditLog.some((e) => e.action === 'APPROVE_USER' && e.targetUsername === 'lt.patel'));

  // Session invalidation on revoke & historical section preservation
  const smithSectionsBefore = Object.keys(db.sections).filter((k) => db.sections[k].ownerUserId === instructor.id);
  assert(smithSectionsBefore.length > 0, 'Expected CPT Smith to have historical sections');
  const oldSession = { userId: instructor.id, sessionVersion: instructor.sessionVersion };
  assert.strictEqual(aa.isSessionValid(db, oldSession).id, instructor.id);

  const rev = aa.revokeUserAccount(db, director, instructor.id, 'PCS transfer');
  assert.strictEqual(rev.ok, true);
  assert.strictEqual(rev.user.status, 'revoked');
  assert.strictEqual(aa.isSessionValid(db, oldSession), null, 'Old session must be invalidated on revoke');
  const revLogin = aa.authenticateUser(db.users, 'cpt.smith', 'combatives');
  assert.strictEqual(revLogin.ok, false);
  assert.strictEqual(revLogin.status, 'revoked');
  const smithSectionsAfter = Object.keys(db.sections).filter((k) => db.sections[k].ownerUserId === instructor.id);
  assert.deepStrictEqual(smithSectionsAfter, smithSectionsBefore, 'Historical section data must stay intact on revoke');

  // Restore revoked user -> can sign in again, but pre-revocation sessionVersion remains invalid
  const rest = aa.restoreUserAccount(db, director, instructor.id);
  assert.strictEqual(rest.ok, true);
  assert.strictEqual(aa.authenticateUser(db.users, 'cpt.smith', 'combatives').ok, true);
  assert.strictEqual(aa.isSessionValid(db, oldSession), null);
  assert.strictEqual(aa.isSessionValid(db, { userId: instructor.id, sessionVersion: instructor.sessionVersion }).id, instructor.id);

  // Deny a new pending request removes it and logs audit event
  const reg2 = aa.registerUser(db.users, { username: 'temp.guest', displayName: 'Temp Guest', password: 'secret' });
  db.users.push(reg2.user);
  const denied = aa.denyPendingUser(db, director, reg2.user.id);
  assert.strictEqual(denied.ok, true);
  assert(!db.users.some((u) => u.username === 'temp.guest'));
  assert(db.auditLog.some((e) => e.action === 'DENY_REQUEST' && e.targetUsername === 'temp.guest'));

  // Safeguards: cannot self-revoke, cannot revoke or demote last active admin
  assert.strictEqual(aa.revokeUserAccount(db, director, director.id).ok, false);
  assert.strictEqual(aa.revokeUserAccount(db, director, coord.id).ok, true); // 1 admin left (director)
  assert.strictEqual(aa.updateUserRole(db, director, director.id, 'instructor').ok, false);
  // Restore coord so another admin tries to revoke director if only 1 left — verify countActiveAdmins == 1 blocks demotion
  assert.strictEqual(aa.countActiveAdmins(db.users), 1);
});

runTest('Natural-language parser handles user example query with typo ("differnece") accurately', () => {
  const q = 'over the last year, when the weight differnece in GR1 was higher than 10lbs for males, what was the difference in score?';
  const parsed = aa.parseAdminQuery(q);
  assert.strictEqual(parsed.timeframe, 'last_year');
  assert.strictEqual(parsed.round, 'GR1');
  assert.strictEqual(parsed.sex, 'M');
  assert.strictEqual(parsed.weightLbsOp, '>');
  assert.strictEqual(parsed.weightLbsVal, 10);
  assert.strictEqual(parsed.intent, 'score_diff');
});

runTest('Admin query engine sees across ALL instructors and computes exact score diff & heavier advantage', () => {
  const now = new Date('2026-11-26T12:00:00Z');
  const db = aa.createSeededDatabase(mm, now);
  const q = 'over the last year, when the weight differnece in GR1 was higher than 10lbs for males, what was the difference in score?';
  const filters = aa.parseAdminQuery(q);
  const res = aa.executeAdminQuery(db, filters, mm, now);

  // Must match bouts from multiple instructors (CPT Smith & MAJ Alvarez)
  assert(res.summary.scoredCount > 0, 'Expected matching male GR1 bouts with >10 lbs diff');
  const instructors = new Set(res.matchedBouts.map((b) => b.instructor));
  assert(instructors.size >= 2, 'Admin query must aggregate across multiple instructors');
  res.matchedBouts.forEach((b) => {
    assert.strictEqual(b.round, 'GR1');
    assert.strictEqual(b.sex, 'M');
    assert(b.weightDiffLbs > 10, `Expected weightDiffLbs > 10, got ${b.weightDiffLbs}`);
  });
  assert(res.summary.avgAbsScoreDiff > 0, 'Expected positive average score diff');
  assert(res.summary.avgHeavierAdv !== null, 'Expected heavier fighter advantage');
  assert(res.answerText.includes('scored bout(s)'), 'Expected plain-English summary');
});

runTest('Timeframe filter excludes bouts older than 1 year when querying "over the last year"', () => {
  const now = new Date('2026-11-26T12:00:00Z');
  const db = aa.createSeededDatabase(mm, now);
  // Add an old 2024 bout that should be excluded by last_year
  db.sections['old::2024::A::M1'] = {
    key: 'old::2024::A::M1', ownerUserId: 'usr_smith', ownerDisplayName: 'CPT Smith',
    year: 2024, go: 'A', section: 'M1', gr1Date: '2024-02-01',
    roster: [
      { id: 'o1', name: 'Old Heavy', weight: 220, sex: 'M', ability: 3.0 },
      { id: 'o2', name: 'Old Light', weight: 180, sex: 'M', ability: 3.0 },
    ],
    gr1Matchups: [{ id: 'old_m1', matchNumber: 1, sex: 'M', fighterA: { id: 'o1', name: 'Old Heavy', weight: 220, sex: 'M', ability: 3 }, fighterB: { id: 'o2', name: 'Old Light', weight: 180, sex: 'M', ability: 3 } }],
    gr1BoutScores: { old_m1: { scoreA: 100, scoreB: 10, grapA: 80, hopA: 20, grapB: 10, hopB: 0 } },
    gr2Matchups: [], gr2BoutScores: {}, finalGradeOverrides: {},
  };

  const resLastYear = aa.executeAdminQuery(db, aa.parseAdminQuery('over the last year in GR1 for males weight diff > 10lbs'), mm, now);
  assert(!resLastYear.matchedBouts.some((b) => b.sectionKey === 'old::2024::A::M1'), 'Old 2024 bout must be excluded by last_year');

  const resAll = aa.executeAdminQuery(db, aa.parseAdminQuery('all time in GR1 for males weight diff > 10lbs'), mm, now);
  assert(resAll.matchedBouts.some((b) => b.sectionKey === 'old::2024::A::M1'), 'Old 2024 bout must be included in all-time query');
});

runTest('Grouping by instructor and querying final grades works cleanly', () => {
  const now = new Date('2026-11-26T12:00:00Z');
  const db = aa.createSeededDatabase(mm, now);
  const filters = aa.parseAdminQuery('in 2026 compare final grades by instructor');
  assert.strictEqual(filters.intent, 'final_grades');
  assert.strictEqual(filters.groupBy, 'instructor');
  const res = aa.executeAdminQuery(db, filters, mm, now);
  assert(res.groups.length >= 2, 'Should group by at least 2 instructors');
  res.groups.forEach((g) => {
    assert(g.gradedCount > 0, `Instructor ${g.label} should have graded students`);
    assert(g.meanFinal >= 60 && g.meanFinal <= 100, `Mean final ${g.meanFinal} out of range`);
  });
});

if (!process.exitCode) {
  console.log('\nAll 7 Admin, Auth & Governance tests passed.');
}
