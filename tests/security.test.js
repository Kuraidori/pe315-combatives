const assert = require('assert');
const sec = require('../src/security');

console.log('Running Security, Sanitization & Schema Migration tests...\n');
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

test('escapeHtml neutralizes HTML and attribute injection vectors', () => {
  const payload = `<img src=x onerror="alert('xss')">&`;
  const escaped = sec.escapeHtml(payload);
  assert.strictEqual(escaped, '&lt;img src=x onerror=&quot;alert(&#39;xss&#39;)&quot;&gt;&amp;');
  assert.strictEqual(sec.escapeHtml(null), '');
  assert.strictEqual(sec.escapeHtml(undefined), '');
});

test('sanitizeCsvCell prevents Excel/DDE formula injection while preserving numbers', () => {
  assert.strictEqual(sec.sanitizeCsvCell("=CMD|' /C calc'!A0"), "'=CMD|' /C calc'!A0");
  assert.strictEqual(sec.sanitizeCsvCell('=HYPERLINK("http://evil","x")'), `"'=HYPERLINK(""http://evil"",""x"")"`);
  assert.strictEqual(sec.sanitizeCsvCell('+1+1'), "'+1+1");
  assert.strictEqual(sec.sanitizeCsvCell('-2+3'), "'-2+3");
  assert.strictEqual(sec.sanitizeCsvCell('@SUM(A1:A2)'), "'@SUM(A1:A2)");
  assert.strictEqual(sec.sanitizeCsvCell('\tcmd'), "'\tcmd");
  // Numeric values and plain negative numbers stay numeric
  assert.strictEqual(sec.sanitizeCsvCell(-10), '-10');
  assert.strictEqual(sec.sanitizeCsvCell('-10'), '-10');
  assert.strictEqual(sec.sanitizeCsvCell('Smith, Jordan'), '"Smith, Jordan"');
  assert.strictEqual(sec.sanitizeCsvCell('CDT "Ace" Reid'), '"CDT ""Ace"" Reid"');
});

test('safeJsonParse strips __proto__, constructor, and prototype keys', () => {
  const malicious = '{"name":"Safe","__proto__":{"polluted":true},"nested":{"constructor":{"x":1},"ok":42}}';
  const parsed = sec.safeJsonParse(malicious, null);
  assert.strictEqual(parsed.name, 'Safe');
  assert.strictEqual(parsed.nested.ok, 42);
  assert.strictEqual(Object.prototype.hasOwnProperty.call(parsed, '__proto__'), false);
  assert.strictEqual(Object.prototype.hasOwnProperty.call(parsed.nested, 'constructor'), false);
  assert.strictEqual(({}).polluted, undefined);
  assert.deepStrictEqual(sec.safeJsonParse('{bad json', { fallback: true }), { fallback: true });
});

test('migrateDatabaseSchema upgrades legacy v6 DB non-destructively to current schemaVersion', () => {
  const legacyDb = {
    version: 6,
    users: [{ id: 'u1', username: 'director', role: 'course_director' }],
    sections: {
      'u1::2026::A::M1': {
        key: 'u1::2026::A::M1',
        roster: [{ id: 's1', name: 'Marcus Reid', weight: 165, sex: 'M', ability: 3.0 }],
      },
    },
  };
  const migrated = sec.migrateDatabaseSchema(legacyDb);
  assert.strictEqual(migrated.schemaVersion, sec.APP_SCHEMA_VERSION);
  assert.ok(Array.isArray(migrated.auditLog));
  assert.deepStrictEqual(migrated.userPrefs, {});
  const secRec = migrated.sections['u1::2026::A::M1'];
  assert.strictEqual(secRec.schemaVersion, sec.APP_SCHEMA_VERSION);
  assert.strictEqual(secRec.roster.length, 1);
  assert.deepStrictEqual(secRec.attendance, {});
  assert.deepStrictEqual(secRec.gr1BoutScores, {});
});

test('validateDatabasePayload rejects malformed payloads cleanly', () => {
  assert.strictEqual(sec.validateDatabasePayload(null).valid, false);
  assert.strictEqual(sec.validateDatabasePayload({ users: 'nope', sections: {} }).valid, false);
  assert.strictEqual(sec.validateDatabasePayload({ users: [], sections: [] }).valid, false);
  assert.strictEqual(sec.validateDatabasePayload({ users: [], sections: {} }).valid, true);
});

if (!process.exitCode) {
  console.log(`\nAll ${passed} Security & Schema Migration tests passed.`);
}
