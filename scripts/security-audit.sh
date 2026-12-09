#!/usr/bin/env bash
set -euo pipefail

# PE 315 Combatives — Automated Security & Implementation Verification Gate
# Runs static security hygiene checks + syntax verification + full JS & Go test suites.

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
FAILURES=0

pass() { printf "  [PASS] %s\n" "$1"; }
fail() { printf "  [FAIL] %s\n" "$1"; FAILURES=$((FAILURES + 1)); }

echo "=================================================================="
echo " PE 315 Combatives — Security & Implementation Audit"
echo "=================================================================="

echo ""
echo "1. JavaScript Syntax Check (node -c)"
for f in "${ROOT_DIR}"/src/*.js; do
  if node -c "$f" 2>/dev/null; then
    pass "$(basename "$f")"
  else
    fail "Syntax error in $(basename "$f")"
  fi
done

echo ""
echo "2. Static Security Sink Scan (src/ & index.html)"
if grep -rnE '\beval\s*\(|new\s+Function\s*\(|document\.write\s*\(' "${ROOT_DIR}/src" "${ROOT_DIR}/index.html" >/dev/null 2>&1; then
  fail "Forbidden dynamic code execution sink (eval / new Function / document.write) found!"
else
  pass "Zero eval(), new Function(), or document.write() sinks"
fi

if grep -rnE 'https?://' "${ROOT_DIR}/src" | grep -vE 'schemas\.openxmlformats\.org|purl\.org|w3\.org' >/dev/null 2>&1; then
  fail "Unexpected external URL found inside src/ JS modules!"
  grep -rnE 'https?://' "${ROOT_DIR}/src" | grep -vE 'schemas\.openxmlformats\.org|purl\.org|w3\.org'
else
  pass "Zero external network/telemetry URLs in src/ JS modules"
fi

if grep -q 'Content-Security-Policy' "${ROOT_DIR}/index.html" && grep -q 'no-referrer' "${ROOT_DIR}/index.html"; then
  pass "CSP and Referrer-Policy meta directives present in index.html"
else
  fail "Missing Content-Security-Policy or Referrer-Policy in index.html"
fi

if grep -q 'sanitizeCsvCell' "${ROOT_DIR}/src/security.js" && grep -q 'formatCsvRow' "${ROOT_DIR}/src/app.js"; then
  pass "OWASP CSV formula-injection neutralization wired across exports"
else
  fail "Missing CSV formula-injection neutralization"
fi

if grep -q 'withSecurityHeaders' "${ROOT_DIR}/omarchy/main.go" && grep -q 'isAllowedLoopbackOrigin' "${ROOT_DIR}/omarchy/main.go"; then
  pass "Go native server security headers & loopback Origin CSRF guard present"
else
  fail "Missing Go server security middleware or Origin guard"
fi

echo ""
echo "3. Automated JS Unit Test Suites"
for t in security.test.js attendance.test.js matchmaker.test.js adminAnalytics.test.js gradingRubric.test.js; do
  if [ -f "${ROOT_DIR}/tests/${t}" ]; then
    if node "${ROOT_DIR}/tests/${t}" >/dev/null; then
      pass "tests/${t}"
    else
      fail "tests/${t} failed"
    fi
  else
    fail "Missing test file tests/${t}"
  fi
done

echo ""
echo "4. Automated Go Security & Persistence Unit Tests"
if (cd "${ROOT_DIR}/omarchy" && go test ./... >/dev/null); then
  pass "omarchy Go test suite"
else
  fail "omarchy Go test suite failed"
fi

echo ""
echo "=================================================================="
if [ "${FAILURES}" -eq 0 ]; then
  echo " AUDIT RESULT: ALL CHECKS PASSED (0 failures)"
  echo "=================================================================="
  exit 0
else
  echo " AUDIT RESULT: FAILED (${FAILURES} failure(s))"
  echo "=================================================================="
  exit 1
fi
