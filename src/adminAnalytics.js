/**
 * PE 315 Combatives — User Accounts, Multi-Section Persistence & Admin Query Engine
 *
 * Supports:
 * - Salted password hashing (pure-JS SHA-256, works offline/file:// and in Node.js)
 * - Roles: 'instructor', 'course_director' (admin), 'area_coordinator' (admin)
 * - Per-user saved sections keyed by (userId, year [2026-2050], go [A-H / Other], section [M1,M3,M5,T1,T3,T5 / Other])
 * - Admin cross-course visibility across all instructors, years, GOs, and sections
 * - Natural-language & structured query engine for Course Directors & Area Coordinators
 */

const YEARS_RANGE = Array.from({ length: 25 }, (_, i) => 2026 + i); // 2026..2050
const GO_OPTIONS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'Other'];
const SECTION_OPTIONS = ['M1', 'M3', 'M5', 'T1', 'T3', 'T5', 'Other'];

const USER_ROLES = {
  instructor: { id: 'instructor', label: 'Instructor', isAdmin: false },
  course_director: { id: 'course_director', label: 'Course Director', isAdmin: true },
  area_coordinator: { id: 'area_coordinator', label: 'Area Coordinator', isAdmin: true },
};

function isAdminRole(role) {
  return Boolean(USER_ROLES[role]?.isAdmin);
}

// --- Pure-JS SHA-256 (zero-dependency, works in file://, iframes, and Node) ---
const SHA256_K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function sha256Hex(message) {
  const bytes = new TextEncoder().encode(String(message));
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const dv = new DataView(padded.buffer);
  dv.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  dv.setUint32(paddedLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a;
  let h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
  const w = new Uint32Array(64);
  const rotr = (x, n) => (x >>> n) | (x << (32 - n));

  for (let i = 0; i < paddedLen; i += 64) {
    for (let j = 0; j < 16; j++) w[j] = dv.getUint32(i + j * 4, false);
    for (let j = 16; j < 64; j++) {
      const s0 = rotr(w[j - 15], 7) ^ rotr(w[j - 15], 18) ^ (w[j - 15] >>> 3);
      const s1 = rotr(w[j - 2], 17) ^ rotr(w[j - 2], 19) ^ (w[j - 2] >>> 10);
      w[j] = (w[j - 16] + s0 + w[j - 7] + s1) >>> 0;
    }
    let a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
    for (let j = 0; j < 64; j++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + SHA256_K[j] + w[j]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;
      h = g; g = f; f = e; e = (d + temp1) >>> 0;
      d = c; c = b; b = a; a = (temp1 + temp2) >>> 0;
    }
    h0 = (h0 + a) >>> 0; h1 = (h1 + b) >>> 0; h2 = (h2 + c) >>> 0; h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0; h5 = (h5 + f) >>> 0; h6 = (h6 + g) >>> 0; h7 = (h7 + h) >>> 0;
  }
  return [h0, h1, h2, h3, h4, h5, h6, h7].map((x) => x.toString(16).padStart(8, '0')).join('');
}

function hashPassword(password, salt) {
  let h = `${salt}:${password}`;
  for (let i = 0; i < 64; i++) h = sha256Hex(`${salt}:${h}:${i}`);
  return h;
}

function buildSectionKey(userId, year, go, section) {
  const norm = (v) => String(v || '').trim().toUpperCase().replace(/\s+/g, '_');
  return `${String(userId).trim()}::${Number(year) || 2026}::${norm(go || 'A')}::${norm(section || 'M1')}`;
}

function formatGoValue(goSelect, goCustom) {
  if (goSelect === 'Other') return String(goCustom || 'Other').trim() || 'Other';
  return goSelect || 'A';
}

function formatSectionValue(secSelect, secCustom) {
  if (secSelect === 'Other') return String(secCustom || 'Other').trim() || 'Other';
  return secSelect || 'M1';
}

// --- User Account & Governance Helpers ---
function getUserStatus(user) {
  if (!user) return 'revoked';
  return user.status || 'active';
}

function appendAuditLog(db, actorUser, action, targetUser, detail = '') {
  if (!db) return;
  if (!Array.isArray(db.auditLog)) db.auditLog = [];
  db.auditLog.unshift({
    id: `aud_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    at: new Date().toISOString(),
    actorId: actorUser?.id || 'system',
    actorName: actorUser?.displayName || 'System',
    action,
    targetId: targetUser?.id || '',
    targetUsername: targetUser?.username || '',
    targetName: targetUser?.displayName || '',
    detail,
  });
  if (db.auditLog.length > 200) db.auditLog = db.auditLog.slice(0, 200);
}

function countActiveAdmins(users) {
  return (users || []).filter((u) => getUserStatus(u) === 'active' && isAdminRole(u.role)).length;
}

function createUserRecord({ id, username, displayName, password, role = 'instructor', status = 'active', requestedRole = null, approvedBy = null }) {
  const cleanUsername = String(username || '').trim().toLowerCase();
  const salt = `pe315_${cleanUsername}_${id || 'u'}`;
  const validRole = USER_ROLES[role] ? role : 'instructor';
  const validReq = requestedRole && USER_ROLES[requestedRole] ? requestedRole : validRole;
  const nowIso = new Date().toISOString();
  return {
    id: id || `usr_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    username: cleanUsername,
    displayName: String(displayName || username || '').trim(),
    role: status === 'pending' ? 'instructor' : validRole,
    requestedRole: validReq,
    status, // 'pending' | 'active' | 'revoked'
    sessionVersion: 1,
    salt,
    passwordHash: hashPassword(password, salt),
    createdAt: nowIso,
    approvedBy: status === 'active' ? (approvedBy || 'System') : null,
    approvedAt: status === 'active' ? nowIso : null,
    revokedBy: null,
    revokedAt: null,
  };
}

function authenticateUser(users, username, password) {
  const clean = String(username || '').trim().toLowerCase();
  const user = (users || []).find((u) => u.username === clean);
  if (!user) return { ok: false, error: 'Account not found. Check username or request a new account.' };
  const candidate = hashPassword(password, user.salt);
  if (candidate !== user.passwordHash) return { ok: false, error: 'Incorrect password.' };
  const st = getUserStatus(user);
  if (st === 'pending') {
    return { ok: false, status: 'pending', error: 'Your account is pending approval by a Course Director or Area Coordinator.' };
  }
  if (st === 'revoked') {
    return { ok: false, status: 'revoked', error: 'Access to this account has been revoked by an administrator.' };
  }
  return { ok: true, user };
}

function registerUser(users, { username, displayName, password, role = 'instructor' }) {
  const clean = String(username || '').trim().toLowerCase();
  if (!clean || clean.length < 3) return { ok: false, error: 'Username must be at least 3 characters.' };
  if (!/^[a-z0-9._-]+$/.test(clean)) return { ok: false, error: 'Username may only use letters, numbers, dots, underscores, or dashes.' };
  if (!password || String(password).length < 4) return { ok: false, error: 'Password must be at least 4 characters.' };
  if ((users || []).some((u) => u.username === clean)) return { ok: false, error: 'That username is already registered.' };
  // All new sign-ups start as PENDING; only an active Admin can approve and grant Admin roles
  const user = createUserRecord({
    username: clean,
    displayName: displayName || clean,
    password,
    role: 'instructor',
    requestedRole: USER_ROLES[role] ? role : 'instructor',
    status: 'pending',
  });
  return { ok: true, user, pending: true };
}

function isSessionValid(db, session) {
  if (!db || !session || !session.userId) return null;
  const user = (db.users || []).find((u) => u.id === session.userId);
  if (!user) return null;
  if (getUserStatus(user) !== 'active') return null;
  const ver = user.sessionVersion || 1;
  if (session.sessionVersion !== undefined && Number(session.sessionVersion) !== ver) return null;
  return user;
}

function requireActiveAdmin(actorUser) {
  if (!actorUser || getUserStatus(actorUser) !== 'active' || !isAdminRole(actorUser.role)) {
    return 'Admin privileges (Course Director or Area Coordinator) are required.';
  }
  return null;
}

function approveUserAccount(db, actorUser, targetUserId, assignedRole = null) {
  const err = requireActiveAdmin(actorUser);
  if (err) return { ok: false, error: err };
  const target = (db.users || []).find((u) => u.id === targetUserId);
  if (!target) return { ok: false, error: 'User not found.' };
  const roleToGrant = assignedRole && USER_ROLES[assignedRole] ? assignedRole : (target.requestedRole || target.role || 'instructor');
  target.status = 'active';
  target.role = roleToGrant;
  target.approvedBy = actorUser.displayName;
  target.approvedAt = new Date().toISOString();
  target.revokedBy = null;
  target.revokedAt = null;
  appendAuditLog(db, actorUser, 'APPROVE_USER', target, `Approved as ${USER_ROLES[roleToGrant].label}`);
  return { ok: true, user: target };
}

function revokeUserAccount(db, actorUser, targetUserId, reason = '') {
  const err = requireActiveAdmin(actorUser);
  if (err) return { ok: false, error: err };
  const target = (db.users || []).find((u) => u.id === targetUserId);
  if (!target) return { ok: false, error: 'User not found.' };
  if (target.id === actorUser.id) return { ok: false, error: 'You cannot revoke your own active session.' };
  if (getUserStatus(target) === 'active' && isAdminRole(target.role) && countActiveAdmins(db.users) <= 1) {
    return { ok: false, error: 'Cannot revoke the last remaining active Admin account.' };
  }
  target.status = 'revoked';
  target.sessionVersion = (target.sessionVersion || 1) + 1;
  target.revokedBy = actorUser.displayName;
  target.revokedAt = new Date().toISOString();
  appendAuditLog(db, actorUser, 'REVOKE_ACCESS', target, reason || 'Access revoked & active sessions invalidated');
  return { ok: true, user: target };
}

function restoreUserAccount(db, actorUser, targetUserId) {
  const err = requireActiveAdmin(actorUser);
  if (err) return { ok: false, error: err };
  const target = (db.users || []).find((u) => u.id === targetUserId);
  if (!target) return { ok: false, error: 'User not found.' };
  target.status = 'active';
  target.approvedBy = actorUser.displayName;
  target.approvedAt = new Date().toISOString();
  target.revokedBy = null;
  target.revokedAt = null;
  appendAuditLog(db, actorUser, 'RESTORE_ACCESS', target, `Restored as ${USER_ROLES[target.role]?.label || 'Instructor'}`);
  return { ok: true, user: target };
}

function denyPendingUser(db, actorUser, targetUserId) {
  const err = requireActiveAdmin(actorUser);
  if (err) return { ok: false, error: err };
  const idx = (db.users || []).findIndex((u) => u.id === targetUserId && getUserStatus(u) === 'pending');
  if (idx === -1) return { ok: false, error: 'Pending request not found.' };
  const [removed] = db.users.splice(idx, 1);
  appendAuditLog(db, actorUser, 'DENY_REQUEST', removed, 'Pending access request denied & removed');
  return { ok: true, user: removed };
}

function updateUserRole(db, actorUser, targetUserId, newRole) {
  const err = requireActiveAdmin(actorUser);
  if (err) return { ok: false, error: err };
  if (!USER_ROLES[newRole]) return { ok: false, error: 'Invalid role.' };
  const target = (db.users || []).find((u) => u.id === targetUserId);
  if (!target) return { ok: false, error: 'User not found.' };
  if (getUserStatus(target) === 'active' && isAdminRole(target.role) && !isAdminRole(newRole) && countActiveAdmins(db.users) <= 1) {
    return { ok: false, error: 'Cannot demote the last remaining active Admin account.' };
  }
  const prevLabel = USER_ROLES[target.role]?.label || target.role;
  target.role = newRole;
  target.requestedRole = newRole;
  appendAuditLog(db, actorUser, 'CHANGE_ROLE', target, `${prevLabel} -> ${USER_ROLES[newRole].label}`);
  return { ok: true, user: target };
}

// --- Historical Multi-Instructor Seed Generator (for realistic first-run & Admin queries) ---
function createSeededDatabase(matchmakerFns, nowDate = new Date()) {
  const { generateMatchups, buildGr1Context } = matchmakerFns;
  const users = [
    createUserRecord({ id: 'usr_director', username: 'director', displayName: 'LTC Reynolds (Course Director)', password: 'pe315admin', role: 'course_director', status: 'active' }),
    createUserRecord({ id: 'usr_coord', username: 'coordinator', displayName: 'MAJ Morales (Area Coordinator)', password: 'pe315coord', role: 'area_coordinator', status: 'active' }),
    createUserRecord({ id: 'usr_smith', username: 'cpt.smith', displayName: 'CPT Smith', password: 'combatives', role: 'instructor', status: 'active', approvedBy: 'LTC Reynolds (Course Director)' }),
    createUserRecord({ id: 'usr_alvarez', username: 'maj.alvarez', displayName: 'MAJ Alvarez', password: 'combatives', role: 'instructor', status: 'active', approvedBy: 'LTC Reynolds (Course Director)' }),
    createUserRecord({ id: 'usr_patel_pending', username: 'lt.patel', displayName: '1LT Patel', password: 'combatives', role: 'instructor', requestedRole: 'instructor', status: 'pending' }),
  ];

  const daysAgoIso = (daysAgo) => {
    const d = new Date(nowDate.getTime() - daysAgo * 86400000);
    return d.toISOString().slice(0, 10);
  };
  const baseYear = Math.max(2026, nowDate.getFullYear());

  const makeRoster = (prefix, specs) => specs.map((s, idx) => ({
    id: `${prefix}_${idx + 1}`, name: s[0], weight: s[1], sex: s[2], ability: s[3], active: true,
  }));

  const sectionSpecs = [
    {
      owner: users[2], // CPT Smith
      year: baseYear, go: 'A', section: 'M1',
      gr1Date: daysAgoIso(45), gr2Date: daysAgoIso(25),
      roster: makeRoster('s1', [
        ['Marcus Reid', 138, 'M', 2.5], ['Devon Brooks', 142, 'M', 3.0],
        ['Lucas Morales', 152, 'M', 2.0], ['Ethan Park', 166, 'M', 2.5],
        ['Caleb Foster', 162, 'M', 4.0], ['Noah Bennett', 167, 'M', 4.0],
        ['Isaiah Grant', 174, 'M', 3.0], ['Owen Walsh', 188, 'M', 3.5],
        ['Mateo Cruz', 186, 'M', 2.5], ['Darius Cole', 192, 'M', 3.0],
        ['Gavin Price', 208, 'M', 2.5], ['Trevor Hayes', 228, 'M', 4.0],
        ['Maya Patel', 112, 'F', 2.0], ['Chloe Kim', 117, 'F', 2.5],
        ['Elena Diaz', 126, 'F', 3.0], ['Hannah Okafor', 139, 'F', 3.5],
        ['Sofia Alvarez', 134, 'F', 3.0], ['Avery Simmons', 148, 'F', 4.0],
        ['Zoe Mercer', 146, 'F', 4.5], ['Brianna Novak', 153, 'F', 2.5],
        ['Jordan Kelly', 164, 'F', 3.0],
      ]),
    },
    {
      owner: users[2], // CPT Smith
      year: baseYear, go: 'B', section: 'M3',
      gr1Date: daysAgoIso(120), gr2Date: daysAgoIso(95),
      roster: makeRoster('s2', [
        ['Liam Carter', 144, 'M', 2.5], ['Hunter Ross', 158, 'M', 3.0],
        ['Bryce Coleman', 160, 'M', 3.5], ['Tanner Wells', 165, 'M', 3.0],
        ['Cole Jenkins', 179, 'M', 2.5], ['Miles Perry', 193, 'M', 3.5],
        ['Blake Howard', 196, 'M', 3.0], ['Jaxon Barnes', 202, 'M', 3.5],
        ['Nora Fisher', 118, 'F', 2.5], ['Clara Ortiz', 123, 'F', 3.0],
        ['Sadie Long', 133, 'F', 3.5], ['Riley Hughes', 146, 'F', 3.0],
      ]),
    },
    {
      owner: users[3], // MAJ Alvarez
      year: baseYear, go: 'C', section: 'T1',
      gr1Date: daysAgoIso(75), gr2Date: daysAgoIso(52),
      roster: makeRoster('s3', [
        ['Wyatt Powell', 148, 'M', 3.0], ['Julian Ward', 163, 'M', 3.5],
        ['Gabe Ramirez', 165, 'M', 2.5], ['Eli Torres', 170, 'M', 3.0],
        ['Austin Price', 182, 'M', 4.0], ['Dylan Reed', 198, 'M', 3.5],
        ['Logan Ross', 201, 'M', 2.5], ['Carter Bell', 222, 'M', 4.0],
        ['Grace Cox', 115, 'F', 2.5], ['Audrey Ward', 127, 'F', 3.0],
        ['Layla Brooks', 132, 'F', 3.5], ['Piper Diaz', 138, 'F', 4.0],
      ]),
    },
    {
      owner: users[3], // MAJ Alvarez
      year: baseYear, go: 'D', section: 'T3',
      gr1Date: daysAgoIso(210), gr2Date: daysAgoIso(185),
      roster: makeRoster('s4', [
        ['Dominic Shaw', 142, 'M', 2.0], ['Cameron Ford', 147, 'M', 3.0],
        ['Nathaniel Fox', 159, 'M', 3.5], ['Parker Ellis', 174, 'M', 3.0],
        ['Roman Stone', 178, 'M', 4.0], ['Xavier Lane', 184, 'M', 3.5],
        ['Colton Webb', 199, 'M', 2.5], ['Easton West', 218, 'M', 3.0],
        ['Hazel Knight', 116, 'F', 2.0], ['Stella Stone', 129, 'F', 3.0],
        ['Violet Shaw', 135, 'F', 3.5], ['Ruby Dean', 141, 'F', 3.0],
      ]),
    },
  ];

  const sections = {};
  sectionSpecs.forEach((spec, sIdx) => {
    const gr1Res = generateMatchups(spec.roster, { profile: 'balanced', oddMode: 'double' });
    gr1Res.matchups.forEach((m) => { m.approved = true; });
    const gr1BoutScores = {};
    gr1Res.matchups.forEach((m, idx) => {
      const wtDiff = m.fighterA.weight - m.fighterB.weight;
      const abDiff = m.fighterA.ability - m.fighterB.ability;
      // Realistic score model: ability + weight advantage (stronger effect when >10 lbs) + deterministic variance
      const baseA = 42 + m.fighterA.ability * 6 + (wtDiff > 10 ? 7 : wtDiff < -10 ? -6 : wtDiff * 0.25) + abDiff * 3 + (((sIdx + idx) * 7) % 9) - 4;
      const baseB = 42 + m.fighterB.ability * 6 + (wtDiff < -10 ? 7 : wtDiff > 10 ? -6 : -wtDiff * 0.25) - abDiff * 3 + (((sIdx + idx) * 5) % 9) - 4;
      const grapA = Math.max(15, Math.min(80, Math.round(baseA / 5) * 5));
      const grapB = Math.max(15, Math.min(80, Math.round(baseB / 5) * 5));
      const hopA = [20, 20, 20, 10][(idx + sIdx) % 4];
      const hopB = [20, 20, 10, 20][(idx + sIdx + 1) % 4];
      gr1BoutScores[m.id] = {
        grapA, hopA, scoreA: Math.min(100, grapA + hopA),
        grapB, hopB, scoreB: Math.min(100, grapB + hopB),
      };
    });

    const gr1Ctx = buildGr1Context(gr1Res.matchups, gr1BoutScores);
    const gr2Res = generateMatchups(spec.roster, { profile: 'balanced', oddMode: 'double', gr2Context: gr1Ctx });
    gr2Res.matchups.forEach((m) => { m.approved = true; });
    const gr2BoutScores = {};
    gr2Res.matchups.forEach((m, idx) => {
      const wtDiff = m.fighterA.weight - m.fighterB.weight;
      const abDiff = m.fighterA.ability - m.fighterB.ability;
      const gA = Math.max(20, Math.min(80, Math.round((46 + m.fighterA.ability * 5.5 + (wtDiff > 10 ? 5 : wtDiff < -10 ? -4 : wtDiff * 0.2) + abDiff * 2.5 + ((idx * 3) % 7) - 3) / 5) * 5));
      const gB = Math.max(20, Math.min(80, Math.round((46 + m.fighterB.ability * 5.5 + (wtDiff < -10 ? 5 : wtDiff > 10 ? -4 : -wtDiff * 0.2) - abDiff * 2.5 + ((idx * 5) % 7) - 3) / 5) * 5));
      const cA = 6 + ((idx + sIdx) % 4), aA = 6 + ((idx * 2 + sIdx) % 4), oA = Math.min(20, cA + aA);
      const cB = 5 + ((idx + sIdx + 1) % 4), aB = 6 + ((idx + sIdx + 2) % 4), oB = Math.min(20, cB + aB);
      gr2BoutScores[m.id] = {
        grapA: gA, courageA: cA, appTechA: aA, outcomesA: oA, scoreA: Math.min(100, gA + oA),
        grapB: gB, courageB: cB, appTechB: aB, outcomesB: oB, scoreB: Math.min(100, gB + oB),
      };
    });

    const finalGradeOverrides = {};
    spec.roster.forEach((stu, idx) => {
      finalGradeOverrides[stu.id] = { quizPts: Math.min(15, Math.max(10, 11 + ((idx * 3 + sIdx + Math.round(stu.ability)) % 5))) };
    });

    const key = buildSectionKey(spec.owner.id, spec.year, spec.go, spec.section);
    sections[key] = {
      key,
      ownerUserId: spec.owner.id,
      ownerDisplayName: spec.owner.displayName,
      year: spec.year,
      go: spec.go,
      goSelect: GO_OPTIONS.includes(spec.go) ? spec.go : 'Other',
      goCustom: GO_OPTIONS.includes(spec.go) ? '' : spec.go,
      section: spec.section,
      sectionSelect: SECTION_OPTIONS.includes(spec.section) ? spec.section : 'Other',
      sectionCustom: SECTION_OPTIONS.includes(spec.section) ? '' : spec.section,
      roster: spec.roster,
      gr1Matchups: gr1Res.matchups,
      gr1Byes: gr1Res.byes,
      gr1Date: spec.gr1Date,
      gr1BoutScores,
      gr2Matchups: gr2Res.matchups,
      gr2Byes: gr2Res.byes,
      gr2Date: spec.gr2Date,
      gr2BoutScores,
      finalGradeOverrides,
      fgCourseTitle: `AY ${spec.year}-${spec.year + 1} PE 315 Grade Calculations`,
      fgGoSection: `GO ${spec.go} / Sec ${spec.section}`,
      profile: 'balanced',
      oddMode: 'double',
      sheetCourse: 'PE 315',
      sheetShowAbility: false,
      updatedAt: `${spec.gr2Date}T16:00:00.000Z`,
    };
  });

  return {
    version: 6,
    users,
    userPrefs: {}, // { [userId]: { learning, lastContext: { year, goSelect, goCustom, sectionSelect, sectionCustom } } }
    sections,
    auditLog: [
      {
        id: 'aud_seed_1',
        at: nowDate.toISOString(),
        actorId: 'usr_patel_pending',
        actorName: '1LT Patel',
        action: 'REQUEST_ACCESS',
        targetId: 'usr_patel_pending',
        targetUsername: 'lt.patel',
        targetName: '1LT Patel',
        detail: 'Requested Instructor access (awaiting Admin approval)',
      },
    ],
  };
}

// --- Admin Cross-Course Flattening & Query Engine ---
function flattenDatabaseBouts(db) {
  const bouts = [];
  const sections = Object.values(db?.sections || {});
  const userMap = new Map((db?.users || []).map((u) => [u.id, u]));

  sections.forEach((sec) => {
    const owner = userMap.get(sec.ownerUserId);
    const instructor = sec.ownerDisplayName || owner?.displayName || 'Unknown';
    const addRound = (roundLabel, matchups, boutScores, roundDate) => {
      const dateStr = roundDate || (sec.updatedAt ? sec.updatedAt.slice(0, 10) : `${sec.year || 2026}-06-01`);
      (matchups || []).forEach((m) => {
        const entry = (boutScores || {})[m.id] || {};
        const scoreA = entry.scoreA !== '' && entry.scoreA !== undefined && entry.scoreA !== null && Number.isFinite(Number(entry.scoreA)) ? Number(entry.scoreA) : null;
        const scoreB = entry.scoreB !== '' && entry.scoreB !== undefined && entry.scoreB !== null && Number.isFinite(Number(entry.scoreB)) ? Number(entry.scoreB) : null;
        const wtA = Number(m.fighterA?.weight || 0);
        const wtB = Number(m.fighterB?.weight || 0);
        const abA = Number(m.fighterA?.ability ?? 3);
        const abB = Number(m.fighterB?.ability ?? 3);
        const weightDiffLbs = Math.round(Math.abs(wtA - wtB) * 10) / 10;
        const minWt = Math.min(wtA, wtB);
        const weightDiffPct = minWt > 0 ? Math.round((weightDiffLbs / minWt) * 1000) / 10 : 0;
        const abilityDiff = Math.round(Math.abs(abA - abB) * 10) / 10;

        let absScoreDiff = null;
        let heavierScoreAdvantage = null;
        let heavierWon = null;
        let higherAbilityAdvantage = null;
        if (scoreA !== null && scoreB !== null) {
          absScoreDiff = Math.round(Math.abs(scoreA - scoreB) * 10) / 10;
          if (wtA !== wtB) {
            const hScore = wtA > wtB ? scoreA : scoreB;
            const lScore = wtA > wtB ? scoreB : scoreA;
            heavierScoreAdvantage = Math.round((hScore - lScore) * 10) / 10;
            heavierWon = hScore > lScore ? 1 : hScore < lScore ? 0 : 0.5;
          }
          if (abA !== abB) {
            const hiScore = abA > abB ? scoreA : scoreB;
            const loScore = abA > abB ? scoreB : scoreA;
            higherAbilityAdvantage = Math.round((hiScore - loScore) * 10) / 10;
          }
        }

        bouts.push({
          sectionKey: sec.key,
          ownerUserId: sec.ownerUserId,
          instructor,
          year: Number(sec.year) || 2026,
          go: sec.go || 'A',
          section: sec.section || 'M1',
          round: roundLabel, // 'GR1' | 'GR2'
          date: dateStr,
          matchNumber: m.matchNumber,
          sex: m.sex || m.fighterA?.sex || 'M',
          fighterAName: m.fighterA?.name || '',
          fighterAWeight: wtA,
          fighterAAbility: abA,
          scoreA,
          fighterBName: m.fighterB?.name || '',
          fighterBWeight: wtB,
          fighterBAbility: abB,
          scoreB,
          weightDiffLbs,
          weightDiffPct,
          abilityDiff,
          absScoreDiff,
          heavierScoreAdvantage,
          heavierWon,
          higherAbilityAdvantage,
          hasDoubleFighter: Boolean(m.doubleFighterId),
          isRematch: Boolean(m.evaluation?.isRematch),
          scored: scoreA !== null && scoreB !== null,
        });
      });
    };

    addRound('GR1', sec.gr1Matchups, sec.gr1BoutScores, sec.gr1Date);
    addRound('GR2', sec.gr2Matchups, sec.gr2BoutScores, sec.gr2Date);
  });

  return bouts;
}

function flattenDatabaseGrades(db, matchmakerFns) {
  const { buildGr1Context, buildGr2ScoreMap, computeFinalGradeRow } = matchmakerFns;
  const rows = [];
  const sections = Object.values(db?.sections || {});
  const userMap = new Map((db?.users || []).map((u) => [u.id, u]));

  sections.forEach((sec) => {
    const owner = userMap.get(sec.ownerUserId);
    const instructor = sec.ownerDisplayName || owner?.displayName || 'Unknown';
    const gr1Ctx = buildGr1Context(sec.gr1Matchups || [], sec.gr1BoutScores || {});
    const gr2Map = buildGr2ScoreMap(sec.gr2Matchups || [], sec.gr2BoutScores || {});
    const dateStr = sec.gr2Date || sec.gr1Date || (sec.updatedAt ? sec.updatedAt.slice(0, 10) : `${sec.year || 2026}-06-01`);
    (sec.roster || []).forEach((stu) => {
      const calc = computeFinalGradeRow(
        stu,
        gr1Ctx.bestBreakdown[stu.id] || null,
        gr2Map.bestBreakdown[stu.id] || null,
        (sec.finalGradeOverrides || {})[stu.id] || {}
      );
      rows.push({
        ...calc,
        sectionKey: sec.key,
        ownerUserId: sec.ownerUserId,
        instructor,
        year: Number(sec.year) || 2026,
        go: sec.go || 'A',
        section: sec.section || 'M1',
        date: dateStr,
      });
    });
  });
  return rows;
}

/**
 * Deterministic Natural-Language Query Parser for PE 315 Admin Analytics.
 * Parses phrases like:
 *   "over the last year, when the weight differnece in GR1 was higher than 10lbs for males, what was the difference in score?"
 */
function parseAdminQuery(rawQuery, options = {}) {
  const text = String(rawQuery || '').trim();
  const lower = text.toLowerCase();
  const filters = {
    timeframe: 'all',      // 'all' | 'last_year' | 'last_6m' | 'last_90d' | 'year'
    year: 'ALL',
    round: 'ALL',          // 'ALL' | 'GR1' | 'GR2'
    sex: 'ALL',            // 'ALL' | 'M' | 'F'
    go: 'ALL',
    section: 'ALL',
    instructor: 'ALL',
    weightLbsOp: 'none',   // 'none' | '>' | '>=' | '<' | '<='
    weightLbsVal: null,
    weightPctOp: 'none',
    weightPctVal: null,
    abilityOp: 'none',
    abilityVal: null,
    onlyDouble: false,
    onlyRematch: false,
    groupBy: 'none',       // 'none' | 'instructor' | 'year' | 'go' | 'section' | 'sex' | 'round'
    intent: 'score_diff',  // 'score_diff' | 'avg_scores' | 'final_grades'
  };

  if (!text) return filters;

  // 1. Timeframe / Year
  if (/(last|past)\s+(1\s+)?year|last\s+12\s+months|past\s+12\s+months/.test(lower)) {
    filters.timeframe = 'last_year';
  } else if (/(last|past)\s+6\s+months/.test(lower)) {
    filters.timeframe = 'last_6m';
  } else if (/(last|past)\s+(90\s+days|3\s+months)/.test(lower)) {
    filters.timeframe = 'last_90d';
  } else {
    const yrMatch = lower.match(/\b(20[2-5]\d)\b/);
    if (yrMatch) {
      filters.timeframe = 'year';
      filters.year = String(yrMatch[1]);
    }
  }

  // 2. Round (GR1 / GR2)
  const mentionsGr1 = /\bgr\s*1\b|\bround\s*1\b/.test(lower);
  const mentionsGr2 = /\bgr\s*2\b|\bround\s*2\b/.test(lower);
  if (mentionsGr1 && !mentionsGr2) filters.round = 'GR1';
  else if (mentionsGr2 && !mentionsGr1) filters.round = 'GR2';

  // 3. Sex / Division
  const mentionsFemale = /\bfemales?\b|\bwomen\b|\bwoman\b/.test(lower);
  const mentionsMale = /\bmales?\b|\bmen\b|\bman\b/.test(lower);
  if (mentionsFemale && !mentionsMale) filters.sex = 'F';
  else if (mentionsMale && !mentionsFemale) filters.sex = 'M';

  // 4. Go & Section
  const goMatch = lower.match(/\bgo\s+([a-h])\b/);
  if (goMatch) filters.go = goMatch[1].toUpperCase();
  const secMatch = lower.match(/\b(?:section|sec)\s+(m1|m3|m5|t1|t3|t5)\b|\b(m1|m3|m5|t1|t3|t5)\b/);
  if (secMatch) filters.section = (secMatch[1] || secMatch[2]).toUpperCase();

  // 5. Instructor name match (against known instructors if provided)
  if (Array.isArray(options.instructors)) {
    for (const inst of options.instructors) {
      const tokens = String(inst).toLowerCase().split(/\s+/).filter((t) => t.length >= 4 && !['director', 'course', 'area', 'coordinator'].includes(t));
      if (tokens.some((tok) => lower.includes(tok))) {
        filters.instructor = inst;
        break;
      }
    }
  }

  // 6. Weight difference (lbs or %)
  const parseOp = (phrase) => {
    if (/at least|>=|or more|or higher|greater than or equal/.test(phrase)) return '>=';
    if (/at most|<=|or less|or lower|less than or equal/.test(phrase)) return '<=';
    if (/less than|lower than|under|below|<|smaller than/.test(phrase)) return '<';
    return '>';
  };

  const wtPctMatch = lower.match(/(?:weight|wt)[^.,;?]{0,40}?(greater than or equal to|less than or equal to|higher than|greater than|more than|over|above|at least|less than|lower than|under|below|at most|>=|<=|>|<)\s*(\d+(?:\.\d+)?)\s*%/);
  if (wtPctMatch) {
    filters.weightPctOp = parseOp(wtPctMatch[1]);
    filters.weightPctVal = Number(wtPctMatch[2]);
  } else {
    const wtLbsMatch = lower.match(/(?:weight|wt)[^.,;?]{0,45}?(greater than or equal to|less than or equal to|higher than|greater than|more than|over|above|at least|less than|lower than|under|below|at most|>=|<=|>|<)\s*(\d+(?:\.\d+)?)\s*(?:lbs?|pounds?)?/);
    if (wtLbsMatch) {
      filters.weightLbsOp = parseOp(wtLbsMatch[1]);
      filters.weightLbsVal = Number(wtLbsMatch[2]);
    }
  }

  // 7. Ability difference
  const abMatch = lower.match(/(?:ability|skill)[^.,;?]{0,35}?(greater than or equal to|less than or equal to|higher than|greater than|more than|over|above|at least|less than|lower than|under|below|at most|>=|<=|>|<)\s*(\d+(?:\.\d+)?)/);
  if (abMatch) {
    filters.abilityOp = parseOp(abMatch[1]);
    filters.abilityVal = Number(abMatch[2]);
  }

  // 8. Flags
  if (/double[\s-]?fighter|fought\s+twice|fight(?:s|ing)?\s+twice/.test(lower)) filters.onlyDouble = true;
  if (/rematch/.test(lower)) filters.onlyRematch = true;

  // 9. Grouping & Intent
  if (/by\s+instructor|each\s+instructor|which\s+instructor|per\s+instructor/.test(lower)) filters.groupBy = 'instructor';
  else if (/by\s+go\b|each\s+go\b|per\s+go\b/.test(lower)) filters.groupBy = 'go';
  else if (/by\s+section|each\s+section/.test(lower)) filters.groupBy = 'section';
  else if (/by\s+year|each\s+year/.test(lower)) filters.groupBy = 'year';
  else if (/by\s+(?:sex|division|gender)|men\s+vs\s+women|males?\s+vs\s+females?/.test(lower)) filters.groupBy = 'sex';
  else if (/gr\s*1\s+vs\s+gr\s*2|compare\s+gr\s*1|by\s+round/.test(lower)) filters.groupBy = 'round';

  if (/final\s+grade/.test(lower)) filters.intent = 'final_grades';
  else if (/difference\s+in\s+score|score\s+diff|score\s+gap|score\s+margin|point\s+diff|advantage|win\s+rate/.test(lower)) filters.intent = 'score_diff';
  else filters.intent = 'avg_scores';

  return filters;
}

function compareMetric(val, op, threshold) {
  if (op === 'none' || threshold === null || threshold === undefined || threshold === '' || !Number.isFinite(Number(threshold))) return true;
  const t = Number(threshold);
  if (op === '>') return val > t;
  if (op === '>=') return val >= t;
  if (op === '<') return val < t;
  if (op === '<=') return val <= t;
  return true;
}

function summarizeBoutGroup(bouts) {
  const scored = bouts.filter((b) => b.scored);
  const count = bouts.length;
  const scoredCount = scored.length;
  if (scoredCount === 0) {
    return {
      count, scoredCount: 0,
      avgAbsScoreDiff: null, medianAbsScoreDiff: null, maxAbsScoreDiff: null,
      avgHeavierAdv: null, heavierWinRatePct: null, heavierBouts: 0,
      avgHigherAbilityAdv: null, avgBoutScore: null, avgWeightDiffLbs: count ? round1(avg(bouts.map((b) => b.weightDiffLbs))) : null,
    };
  }
  const diffs = scored.map((b) => b.absScoreDiff).sort((a, b) => a - b);
  const mid = Math.floor(diffs.length / 2);
  const median = diffs.length % 2 === 1 ? diffs[mid] : (diffs[mid - 1] + diffs[mid]) / 2;
  const heavier = scored.filter((b) => b.heavierScoreAdvantage !== null);
  const higherAb = scored.filter((b) => b.higherAbilityAdvantage !== null);
  const allScores = scored.flatMap((b) => [b.scoreA, b.scoreB]);

  return {
    count,
    scoredCount,
    avgAbsScoreDiff: round1(avg(diffs)),
    medianAbsScoreDiff: round1(median),
    maxAbsScoreDiff: round1(Math.max(...diffs)),
    avgHeavierAdv: heavier.length ? round1(avg(heavier.map((b) => b.heavierScoreAdvantage))) : null,
    heavierWinRatePct: heavier.length ? round1(avg(heavier.map((b) => b.heavierWon)) * 100) : null,
    heavierBouts: heavier.length,
    avgHigherAbilityAdv: higherAb.length ? round1(avg(higherAb.map((b) => b.higherAbilityAdvantage))) : null,
    avgBoutScore: round1(avg(allScores)),
    avgWeightDiffLbs: round1(avg(scored.map((b) => b.weightDiffLbs))),
  };
}

function avg(arr) {
  return arr.length ? arr.reduce((a, b) => a + b, 0) / arr.length : 0;
}
function round1(n) {
  return Math.round(n * 10) / 10;
}

function executeAdminQuery(db, filters, matchmakerFns, nowDate = new Date()) {
  const allBouts = flattenDatabaseBouts(db);
  const allGrades = flattenDatabaseGrades(db, matchmakerFns);

  const matchesTimeAndScope = (rec) => {
    if (filters.timeframe === 'last_year') {
      const cutoff = new Date(nowDate.getTime() - 365 * 86400000);
      if (new Date(rec.date) < cutoff) return false;
    } else if (filters.timeframe === 'last_6m') {
      const cutoff = new Date(nowDate.getTime() - 183 * 86400000);
      if (new Date(rec.date) < cutoff) return false;
    } else if (filters.timeframe === 'last_90d') {
      const cutoff = new Date(nowDate.getTime() - 90 * 86400000);
      if (new Date(rec.date) < cutoff) return false;
    } else if (filters.timeframe === 'year' && filters.year && filters.year !== 'ALL') {
      if (String(rec.year) !== String(filters.year)) return false;
    }
    if (filters.year && filters.year !== 'ALL' && filters.timeframe === 'all') {
      if (String(rec.year) !== String(filters.year)) return false;
    }
    if (filters.sex && filters.sex !== 'ALL' && rec.sex !== filters.sex) return false;
    if (filters.go && filters.go !== 'ALL' && String(rec.go).toUpperCase() !== String(filters.go).toUpperCase()) return false;
    if (filters.section && filters.section !== 'ALL' && String(rec.section).toUpperCase() !== String(filters.section).toUpperCase()) return false;
    if (filters.instructor && filters.instructor !== 'ALL' && rec.instructor !== filters.instructor) return false;
    return true;
  };

  // Scope bouts (before threshold filters) so we can compute a baseline comparison!
  const scopedBouts = allBouts.filter((b) => {
    if (!matchesTimeAndScope(b)) return false;
    if (filters.round && filters.round !== 'ALL' && b.round !== filters.round) return false;
    return true;
  });

  const hasThreshold =
    (filters.weightLbsOp !== 'none' && filters.weightLbsVal !== null && filters.weightLbsVal !== '') ||
    (filters.weightPctOp !== 'none' && filters.weightPctVal !== null && filters.weightPctVal !== '') ||
    (filters.abilityOp !== 'none' && filters.abilityVal !== null && filters.abilityVal !== '') ||
    filters.onlyDouble || filters.onlyRematch;

  const matchedBouts = scopedBouts.filter((b) => {
    if (!compareMetric(b.weightDiffLbs, filters.weightLbsOp, filters.weightLbsVal)) return false;
    if (!compareMetric(b.weightDiffPct, filters.weightPctOp, filters.weightPctVal)) return false;
    if (!compareMetric(b.abilityDiff, filters.abilityOp, filters.abilityVal)) return false;
    if (filters.onlyDouble && !b.hasDoubleFighter) return false;
    if (filters.onlyRematch && !b.isRematch) return false;
    return true;
  });

  const baselineBouts = hasThreshold
    ? scopedBouts.filter((b) => !matchedBouts.includes(b))
    : [];

  const summary = summarizeBoutGroup(matchedBouts);
  const baselineSummary = baselineBouts.length ? summarizeBoutGroup(baselineBouts) : null;

  // Grade summary (for Final Grade queries & overview)
  const matchedGrades = allGrades.filter(matchesTimeAndScope);
  const gradedFinal = matchedGrades.filter((g) => g.finalRounded !== null);
  const gradeSummary = {
    studentCount: matchedGrades.length,
    gradedCount: gradedFinal.length,
    meanFinal: gradedFinal.length ? round1(avg(gradedFinal.map((g) => g.finalRounded))) : null,
    minFinal: gradedFinal.length ? Math.min(...gradedFinal.map((g) => g.finalRounded)) : null,
    maxFinal: gradedFinal.length ? Math.max(...gradedFinal.map((g) => g.finalRounded)) : null,
  };

  // Optional grouping
  const groups = [];
  if (filters.groupBy && filters.groupBy !== 'none') {
    const map = new Map();
    matchedBouts.forEach((b) => {
      const k = String(b[filters.groupBy] ?? 'Unknown');
      if (!map.has(k)) map.set(k, []);
      map.get(k).push(b);
    });
    const gradeMap = new Map();
    matchedGrades.forEach((g) => {
      const k = String(g[filters.groupBy] ?? 'Unknown');
      if (!gradeMap.has(k)) gradeMap.set(k, []);
      gradeMap.get(k).push(g);
    });
    const keys = new Set([...map.keys(), ...(filters.intent === 'final_grades' ? gradeMap.keys() : [])]);
    [...keys].sort().forEach((label) => {
      const bStats = summarizeBoutGroup(map.get(label) || []);
      const gList = (gradeMap.get(label) || []).filter((g) => g.finalRounded !== null);
      groups.push({
        label,
        ...bStats,
        gradedCount: gList.length,
        meanFinal: gList.length ? round1(avg(gList.map((g) => g.finalRounded))) : null,
      });
    });
  }

  // Human-readable answer headline
  const scopeParts = [];
  if (filters.timeframe === 'last_year') scopeParts.push('over the last 12 months');
  else if (filters.timeframe === 'last_6m') scopeParts.push('over the last 6 months');
  else if (filters.timeframe === 'last_90d') scopeParts.push('over the last 90 days');
  else if (filters.year !== 'ALL') scopeParts.push(`in ${filters.year}`);
  if (filters.round !== 'ALL') scopeParts.push(`in ${filters.round}`);
  if (filters.sex === 'M') scopeParts.push('for males');
  else if (filters.sex === 'F') scopeParts.push('for females');
  if (filters.go !== 'ALL') scopeParts.push(`in Go ${filters.go}`);
  if (filters.section !== 'ALL') scopeParts.push(`Section ${filters.section}`);
  if (filters.instructor !== 'ALL') scopeParts.push(`under ${filters.instructor}`);
  if (filters.weightLbsOp !== 'none' && filters.weightLbsVal !== null) scopeParts.push(`with weight diff ${filters.weightLbsOp} ${filters.weightLbsVal} lbs`);
  if (filters.weightPctOp !== 'none' && filters.weightPctVal !== null) scopeParts.push(`with weight diff ${filters.weightPctOp} ${filters.weightPctVal}%`);
  if (filters.abilityOp !== 'none' && filters.abilityVal !== null) scopeParts.push(`with ability diff ${filters.abilityOp} ${filters.abilityVal}`);
  if (filters.onlyDouble) scopeParts.push('involving double-fighters');
  if (filters.onlyRematch) scopeParts.push('in rematches');

  const scopeDesc = scopeParts.length ? scopeParts.join(', ') : 'across all saved course records';
  let answerText = '';
  if (filters.intent === 'final_grades') {
    answerText = gradeSummary.gradedCount > 0
      ? `Across ${gradeSummary.gradedCount} graded student(s) ${scopeDesc}: mean Final Grade was ${gradeSummary.meanFinal} (range ${gradeSummary.minFinal}–${gradeSummary.maxFinal}).`
      : `No completed final grades matched (${scopeDesc}).`;
  } else if (summary.scoredCount === 0) {
    answerText = `No scored bouts matched your criteria (${scopeDesc}).`;
  } else {
    const advStr = summary.avgHeavierAdv !== null
      ? ` The heavier fighter averaged ${summary.avgHeavierAdv >= 0 ? '+' : ''}${summary.avgHeavierAdv} pts vs. the lighter opponent (winning ${summary.heavierWinRatePct}% of ${summary.heavierBouts} unequal-weight bouts).`
      : '';
    const baseStr = baselineSummary && baselineSummary.scoredCount > 0
      ? ` By comparison, the remaining ${baselineSummary.scoredCount} scoped bout(s) outside this threshold had an average score difference of ${baselineSummary.avgAbsScoreDiff} pts.`
      : '';
    answerText = `Across ${summary.scoredCount} scored bout(s) ${scopeDesc}: average absolute score difference was ${summary.avgAbsScoreDiff} pts (median ${summary.medianAbsScoreDiff} pts, max ${summary.maxAbsScoreDiff} pts).${advStr}${baseStr}`;
  }

  return {
    filters,
    scopeDesc,
    answerText,
    summary,
    baselineSummary,
    gradeSummary,
    groups,
    matchedBouts,
    matchedGrades,
  };
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    YEARS_RANGE,
    GO_OPTIONS,
    SECTION_OPTIONS,
    USER_ROLES,
    isAdminRole,
    getUserStatus,
    countActiveAdmins,
    appendAuditLog,
    sha256Hex,
    hashPassword,
    buildSectionKey,
    formatGoValue,
    formatSectionValue,
    createUserRecord,
    authenticateUser,
    registerUser,
    isSessionValid,
    approveUserAccount,
    revokeUserAccount,
    restoreUserAccount,
    denyPendingUser,
    updateUserRole,
    createSeededDatabase,
    flattenDatabaseBouts,
    flattenDatabaseGrades,
    parseAdminQuery,
    executeAdminQuery,
  };
}
