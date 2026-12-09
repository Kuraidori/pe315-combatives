# PE 315 Combatives — Security, Implementation Approval & Extensibility Dossier

**Release:** `v11.0-attendance-security` · **Schema Version:** `11`  
**Audience:** Information Security (InfoSec / RMF / ATO), IT Implementation Reviewers, and Future Course Developers

---

## 1. Executive Security Summary

PE 315 Combatives is a **zero-backend, local-first, static web application** (with an optional loopback-only native Linux single-binary runtime for Omarchy). It is explicitly engineered for straightforward code inspection and approval:

| Control Area | Implementation | Inspection Evidence |
|---|---|---|
| **External Data Egress / Telemetry** | **None.** Zero analytics, zero tracking pixels, zero external API calls, zero PII transmitted off-device. | Run `./scripts/security-audit.sh` |
| **Runtime Dependencies** | **Zero npm / third-party JS frameworks.** Plain ES2020 modules with pure-JS XLSX & PDF 1.4 generators. Native binary bundles Tailwind locally (100% air-gapped). | `src/*.js`, `omarchy/build.sh` |
| **Content Security Policy (CSP)** | Strict `<meta http-equiv="Content-Security-Policy">` + `Referrer-Policy: no-referrer` in `index.html`; Omarchy native build strips all external script origins. | `index.html` (`<head>`), `omarchy/build.sh` |
| **XSS / Output Encoding** | Canonical `escapeHtml()` in `src/security.js` applied to all dynamic strings rendered into HTML templates. Zero `eval()`, zero `new Function()`, zero `document.write()`. | `src/security.js`, `scripts/security-audit.sh` |
| **CSV Formula / DDE Injection** | OWASP `sanitizeCsvCell()` / `formatCsvRow()` neutralizes leading `=`, `+`, `-`, `@`, Tab, and CR across **all** CSV exports (Roster, Attendance, GR 1/GR 2 Scores, Final Grades, Admin Queries). | `src/security.js`, `tests/security.test.js` |
| **Prototype Pollution Defense** | `safeJsonParse()` and `stripDangerousKeys()` recursively strip `__proto__`, `constructor`, and `prototype` on localStorage restore, SSE payloads, and JSON backup imports. | `src/security.js`, `tests/security.test.js` |
| **Native Server Hardening (Omarchy)** | Loopback-only (`127.0.0.1`), `withSecurityHeaders` (`nosniff`, `SAMEORIGIN`, `no-referrer`, `Permissions-Policy`, `Cache-Control: no-store` on `/api/*`), loopback `Origin` CSRF guard on `/api/db` writes, `http.MaxBytesReader` (25 MB hard cap), atomic `0600` temp-file rename + daily rolling backups. | `omarchy/main.go`, `omarchy/theme_test.go` |
| **Auth & Access Control** | Salted SHA-256 credentials, role-based access (`course_director`, `area_coordinator`, `instructor`), approval queue for new accounts, session-version revocation, and append-only Audit Log. | `src/adminAnalytics.js`, `tests/adminAnalytics.test.js` |

---

## 2. System Architecture & Trust Boundaries

```mermaid
flowchart LR
  subgraph Client["Browser / Tablet / Native Webview (All Computation Local)"]
    UI["index.html + src/app.js<br/>UI Controller & Event Wiring"]
    SEC["src/security.js<br/>XSS, CSV Sanitizer, Schema Migrations"]
    ATT["src/attendance.js<br/>8-Lesson Attendance Engine"]
    MM["src/matchmaker.js<br/>GR 1 & GR 2 Pairing + 10-40-50 Grades"]
    RUB["src/gradingRubric.js<br/>80/20 (+/-) Rubric + Handwriting Strokes"]
    ADM["src/adminAnalytics.js<br/>Auth, RBAC, Audit Log & NL Queries"]
    EXP["src/pdfExporter.js & src/xlsxExporter.js<br/>Pure-JS Vector PDF 1.4 & Macro-Free XLSX"]
    LS[("Browser localStorage<br/>pe315_combatives_db_v6")]
  end

  subgraph Native["Optional Omarchy Native Binary (127.0.0.1 Loopback Only)"]
    GO["omarchy/main.go<br/>Security Headers + Origin Guard + /api/db"]
    DISK[("XDG Data Dir (0600)<br/>db.json + backups/db-YYYY-MM-DD.json")]
  end

  UI --> SEC & ATT & MM & RUB & ADM & EXP
  UI <--> LS
  UI -. "Optional loopback JSON sync" .-> GO
  GO <--> DISK
```

### Trust Boundaries & Security Notes for Approvers
1. **Browser Storage Boundary (`localStorage`):** When hosted statically (e.g., GitHub Pages or internal SharePoint/intranet), all student rosters, attendance, scores, and handwritten ink strokes remain strictly in the instructor's browser on their device. No data is sent to GitHub or any remote server.
2. **File Import Boundaries (CSV Roster & JSON Backups):**
   - Roster CSV/TSV imports parse strictly as plain text (`parseRosterText`) with numeric clamping on weights and abilities.
   - Admin JSON backup imports pass through `safeJsonParse()` → `validateDatabasePayload()` → `migrateDatabaseSchema()`, rejecting malformed files and stripping prototype-pollution keys before persisting.
3. **File Export Boundaries (CSV, XLSX, PDF):**
   - CSV files neutralize spreadsheet formula prefixes (`sanitizeCsvCell`).
   - XLSX files are generated client-side as pure OpenXML (`.xlsx`, macro-free, zero VBA/ActiveX).
   - PDF files are generated client-side as pure PDF 1.4 drawing streams (zero embedded JavaScript or forms).
4. **Authentication Scope & Enterprise Upgrade Path:**
   - The built-in salted SHA-256 auth & RBAC layer (`src/adminAnalytics.js`) supports offline/local multi-instructor use and demos.
   - Because auth and persistence are cleanly isolated (`loadOrCreateDb`, `persistDb`, `authenticateUser`, `isSessionValid`), an organization deploying behind **CAC/PKI, Microsoft Entra ID / OIDC, or an internal REST API** can swap only the storage/auth adapter without touching matchmaking, attendance, grading, or export modules.

---

## 3. Modular Codebase Map (Built for Future Implementations)

Every domain feature lives in its own **dual-environment module** (works natively in the browser via `<script>` tags AND in Node.js via `module.exports` for automated unit testing):

| Module | Responsibility | Automated Tests |
|---|---|---|
| `src/security.js` | `APP_SCHEMA_VERSION`, `escapeHtml`, `sanitizeCsvCell`, `formatCsvRow`, `safeJsonParse`, `stripDangerousKeys`, `validateDatabasePayload`, `migrateDatabaseSchema`, `migrateSectionRecord` | `tests/security.test.js` |
| `src/attendance.js` | 8-lesson horizontal attendance (`ATTENDANCE_LESSON_COUNT`, `ATTENDANCE_CYCLE`, cycling, blank-fill helper, summaries, CSV export) | `tests/attendance.test.js` |
| `src/gradingRubric.js` | 80/20 (+/-) Ground GR rubric (55 verbatim characteristics, 5s lock timer, 3s `/`→`+` hold, 2-finger delete, `notesStrokes` vector normalization) | `tests/gradingRubric.test.js` |
| `src/matchmaker.js` | Sex-separated GR 1 & GR 2 pairing engine, adaptive learning, safety audit, cross-section guests, ad-hoc pods, 10-40-50 final grade calculator | `tests/matchmaker.test.js` |
| `src/adminAnalytics.js` | Auth, RBAC, approval workflow, session invalidation, audit log, cross-instructor natural-language analytics | `tests/adminAnalytics.test.js` |
| `src/pdfExporter.js` | US Letter Landscape PDF 1.4 vector generator (scoresheets, 80/20 rubric grids, handwritten vector polylines, blank sheets, ad-hoc pods) | `tests/matchmaker.test.js` |
| `src/xlsxExporter.js` | Official PE 315 10-40-50 Excel `.xlsx` generator with live formulas | `tests/matchmaker.test.js` |
| `src/app.js` | Thin UI controller binding DOM views and events to the pure domain modules above | Verified via Playwright E2E |
| `omarchy/main.go` | Native Linux loopback HTTP server, embedded assets, security headers, CSRF origin guard, atomic XDG persistence | `omarchy/theme_test.go` |

---

## 4. How to Extend Safely in Future Releases

1. **Adding a New Domain Feature (e.g., Fitness Tests, Additional Lessons, New Rubric):**
   - Create a dedicated pure-JS module `src/<feature>.js` with a matching `tests/<feature>.test.js` (using the `if (typeof module !== 'undefined' && module.exports)` export pattern).
   - Register the script in `index.html`, `omarchy/build.sh`, and `scripts/security-audit.sh`.
2. **Evolving Saved Instructor Data (Zero-Downtime Schema Migrations):**
   - Increment `APP_SCHEMA_VERSION` in `src/security.js`.
   - Add a non-destructive normalization/default step inside `migrateSectionRecord()` or `migrateDatabaseSchema()`.
   - Existing instructor workspaces and `.json` backups from earlier versions (`v6`–`v11`) will automatically upgrade on load without losing data.
3. **Adjusting Attendance Lessons or Status Options:**
   - Update `ATTENDANCE_LESSON_COUNT` (default `8`) or `ATTENDANCE_CYCLE` / `ATTENDANCE_STATUS_META` in `src/attendance.js`.
4. **Instant Version Rollback:**
   - Snapshots are preserved under `snapshots/` (`v8`, `v9`, `v10`, `v11`). Run `./scripts/rollback-ui.sh <version>` to switch and rebuild cleanly at any time.

---

## 5. Reviewer Verification Command (One-Line Inspection Gate)

Any security or implementation reviewer can verify syntax, static security invariants, and all JS + Go unit tests in under 5 seconds:

```bash
./scripts/security-audit.sh
```
