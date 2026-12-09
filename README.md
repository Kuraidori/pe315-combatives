# PE 315 Combatives — Matchmaker, Scoresheets, Gradebook & Admin Hub

An end-to-end, zero-dependency platform for running **PE 315 Combatives** sections from initial roster intake through **Graded Round 1 (GR 1)**, **Graded Round 2 (GR 2)**, **10-40-50 Final Gradebook (.xlsx)** export, and **Course-Wide Admin Analytics & User Governance**.

**Live Web App:** https://kuraidori.github.io/pe315-combatives/  
**Security & Implementation Review Dossier:** [docs/SECURITY_AND_ARCHITECTURE.md](./docs/SECURITY_AND_ARCHITECTURE.md) · **Automated Audit Gate:** `./scripts/security-audit.sh`

---

## Why This Exists

Running combatives bouts fairly and accurately involves juggling attendance across 8 lessons, weight classes, skill ratings, sex separation, odd-numbered rosters, rematch avoidance between rounds, printable mat-side scoresheets, 80/20 (+/-) grading rubrics with finger/stylus notes, curved final grades, and cross-section oversight.

This app replaces scattered spreadsheets with a single workflow that runs **100% locally in your browser** (or as a **native Omarchy Linux `x86_64` desktop app**) with zero third-party cloud dependencies, zero external API/LLM calls, strict security hygiene (CSP, XSS output encoding, OWASP CSV formula neutralization, prototype-pollution-safe schema migrations), and instant PDF & Excel exports.

---

## End-to-End Course Workflow

```mermaid
flowchart LR
    A["1. Roster & Attendance<br/>(CSV / Weight / Sex / Skill + L1–L8 Roll)"] --> B["2. GR 1 Review<br/>(Auto-Pair, Swap & Approve)"]
    B --> C["3. GR 1 Sheets<br/>(Print or Download PDF)"]
    C --> D["4. GR 1 Scores<br/>(80/20 Rubric + Pen/Finger Notes)"]
    D --> E["5. GR 2 Review<br/>(No Rematches + Score-Aware)"]
    E --> F["6. GR 2 Sheets<br/>(Print or Download PDF)"]
    F --> G["7. GR 2 Scores<br/>(80/20 Rubric + Pen/Finger Notes)"]
    G --> H["8. Final Grades<br/>(10-40-50 Curve + .xlsx)"]
    H -. "Course-Wide Rollup" .-> I["9. Admin Analytics<br/>(Queries + User Approvals)"]
```

---

## Quick Start (60 Seconds)

### Option A — Use the Web App
1. Open **https://kuraidori.github.io/pe315-combatives/** (or open `index.html` directly in any modern browser).
2. Sign in with one of the built-in accounts below (or click a quick-login button on the sign-in screen).
3. Choose your **Year (2026–2050)**, **Go (A–H, Other)**, and **Section (M1, M3, M5, T1, T3, T5, Other)** in the top bar.

### Built-In Demo Accounts

| Role | Username | Password | Access Level |
| :--- | :--- | :--- | :--- |
| **Course Director (Admin)** | `director` | `pe315admin` | Full instructor tools + Tab 9 Admin Analytics & User Access Control |
| **Area Coordinator (Admin)** | `coordinator` | `pe315coord` | Full instructor tools + Tab 9 Admin Analytics & User Access Control |
| **Instructor** | `cpt.smith` | `combatives` | Own sections only (pre-loaded with 2026 Go A/B sections) |
| **Instructor** | `maj.alvarez` | `combatives` | Own sections only (pre-loaded with 2026 Go C/D sections) |
| **Pending Request (Demo)** | `lt.patel` | `combatives` | **Blocked until approved** — test approving/denying in Tab 9 as Admin |

---

## Feature Tour (All 9 Tabs)

| Tab | What You Do Here |
| :--- | :--- |
| **1. Roster** | Add cadets manually, paste CSV/TSV, or load a sample section (`Name`, `Weight`, `Sex`, `Ability` 1.0–5.0 in 0.5 steps, default `3.0`). |
| **2. GR 1 Review** | Generate optimized GR 1 bouts, audit flagged mismatches, drag-and-drop or click-to-swap fighters (the engine learns your preferences), auto-schedule bout order, and **Approve** bouts. |
| **3. GR 1 Sheets** | Preview official US Letter Landscape PE 315 scoresheets (2 bouts / 4 fighters per page), toggle ability visibility, **Print Landscape Sheets**, or click **Download PDF**. |
| **4. GR 1 Scores** | Enter Grappling (0–80) + Heart of the Patriot (0–20) scores per bout with instant 0–100 grade mapping. Odd double-fighters automatically keep their **highest** score. |
| **5. GR 2 Review** | Generate GR 2 matchups that **avoid GR 1 rematches**, pair fighters with **similar GR 1 performance**, and **rotate** who takes an odd-roster double bout. Audit, swap, and approve. |
| **6. GR 2 Sheets** | Print or **Download PDF** for approved GR 2 landscape scoresheets. |
| **7. GR 2 Scores** | Record GR 2 Grappling + Heart of the Patriot bout scores. |
| **8. Final Grades (.xlsx)** | Review curved PE 315 **10% Homework / 40% GR 1 / 50% GR 2** final averages and export a native **`.xlsx` Excel workbook** containing live Excel formulas. |
| **9. Admin Analytics** *(Admins only)* | Query bouts and final grades across **all instructors & sections** using plain English or structured filters, export/restore JSON & CSV backups, and manage **User Approvals, Roles, Revocations & Audit Logs**. |

---

## Core Combatives Rules Enforced

- **Strict Sex Separation (Hard Rule):** Men and women are **never** paired against each other in GR 1 or GR 2.
- **Fair Weight & Skill Pairing:** Balances weight differential (lbs & percentage, following Judo/BJJ/Wrestling norms) alongside instructor-rated ability (`1.0–5.0`).
- **Odd-Roster Double-Fighter Protocol:**
  - When a sex group has an odd number of fighters, one fighter competes **twice** — scheduled **First & Last** to maximize rest (never back-to-back).
  - Their official round score is the **higher** of their two bouts.
  - In GR 2, the engine rotates the double-fighter role away from whoever doubled in GR 1.
- **GR 2 Rematch Avoidance & Performance Matching:** Avoids repeating GR 1 pairings and uses GR 1 results to build more competitive GR 2 bouts.
- **Online Adaptive Learning:** Manual drag-and-drop swaps update the matchmaker's local preference weights so future pairings match instructor judgment.
- **Approval Gate:** Matchups must be reviewed and approved before printing or downloading scoresheets.

---

## Exports & Zero-Dependency Architecture

Everything runs locally with **no external runtime APIs**:

- **Direct Vector PDF Scoresheets (`src/pdfExporter.js`):** Pure-JavaScript PDF 1.4 generator outputting crisp US Letter Landscape (`11" × 8.5"`) PE 315 scoresheets (2 bouts / 4 fighters per page) directly from the **Download PDF** button.
- **Live-Formula Excel Gradebook (`src/xlsxExporter.js`):** Pure-JavaScript OOXML `.xlsx` generator outputting the PE 315 `10-40-50` gradebook with active spreadsheet formulas (`=0.1*... + 0.4*... + 0.5*...`).
- **Local Natural-Language Admin Query Engine (`src/adminAnalytics.js`):** Parses plain-English questions deterministically on-device (no LLM or cloud API). Example query:
  > *"over the last year, when the weight difference in GR1 was higher than 10lbs for males, what was the difference in score?"*

---

## Security & User Access Control

Built-in user governance in **Tab 9 → User Access Control & Approvals**:

- **Pending-by-Default Sign-Up:** New account requests start as `pending` (`instructor` role) and cannot sign in until approved by a Course Director or Area Coordinator.
- **Admin Role Control:** Only active Admins can approve requests, assign or change roles, or deny pending accounts.
- **Instant Access Revocation:** Revoking an account immediately blocks future sign-ins and increments `sessionVersion` to invalidate existing sessions — while **preserving all historical sections, bouts, and grade records** for course reporting.
- **Safety Guardrails:** Blocks self-revocation and prevents revoking or demoting the last remaining active Admin.
- **Access Audit Log:** Records every access request, approval, denial, role change, revocation, and restoration with timestamps and actor attribution.

> **Static Hosting vs. Centralized Enforcement:** On GitHub Pages, data is stored in each browser's `localStorage` (portable via JSON Backup/Restore in Tab 9). For centralized, server-enforced access control across separate instructor devices, the frontend auth/governance layer is structured to plug into a dedicated backend (e.g., Google Cloud Run + Firestore/PostgreSQL).

---

## Native Omarchy Linux App (`x86_64`)

The [`omarchy/`](./omarchy) directory packages the entire web app into a **single static Go binary** tailored for **Omarchy Linux (Hyprland)**:

- **100% Offline:** Embeds all HTML/JS/CSS and Tailwind inside the binary (`//go:embed`).
- **Live Omarchy Theme Sync:** Watches Omarchy 3/4 `colors.toml` and hot-updates app colors via Server-Sent Events (SSE).
- **Atomic XDG Disk Persistence:** Stores the course database at `~/.local/share/pe315-combatives/db.json` with automatic rotating backups.
- **Desktop Integration:** Includes `.desktop` entry, Hyprland window rules, systemd user unit, `PKGBUILD`, and `install-omarchy.sh` / `uninstall-omarchy.sh`.

### Build & Run Native Binary

```bash
# Runs all JS + Go unit tests, compiles static x86_64 binary, and creates release .tar.gz
./omarchy/build.sh

# Launch desktop window (or reuse running instance)
./omarchy/dist/pe315-combatives

# Useful CLI flags
./omarchy/dist/pe315-combatives --server --port 3150     # Headless local server
./omarchy/dist/pe315-combatives --data-dir               # Print XDG data path
./omarchy/dist/pe315-combatives --theme                  # Print detected Omarchy theme JSON
./omarchy/dist/pe315-combatives --export-backup out.json # Snapshot DB to file
./omarchy/dist/pe315-combatives --version                # Print version
```

---

## Running Tests

Requires **Node.js 18+** (and **Go 1.22+** for Omarchy backend tests):

```bash
# Matchmaker, GR 1/GR 2 pairing, gradebook & vector PDF tests (10 tests)
node tests/matchmaker.test.js

# Auth, pending approval, revocation, safeguards & Admin query tests (7 tests)
node tests/adminAnalytics.test.js

# Omarchy theme parser & atomic XDG persistence tests (3 tests)
(cd omarchy && go test -v ./...)
```

---

## Project Structure

```text
combatives-matchmaker/
├── index.html                  # Main single-page UI (9-tab workflow + Auth modal)
├── src/
│   ├── matchmaker.js           # GR 1 & GR 2 pairing engine, audit rules, learning, 10-40-50 grading
│   ├── pdfExporter.js          # Zero-dependency US Letter Landscape PDF 1.4 scoresheet exporter
│   ├── xlsxExporter.js         # Zero-dependency native Excel (.xlsx) live-formula exporter
│   ├── adminAnalytics.js       # Salted SHA-256 auth, user approval/revocation, NL query engine
│   └── app.js                  # UI state, drag-and-drop swaps, per-section persistence, Admin hub
├── tests/
│   ├── matchmaker.test.js      # 10 unit tests (pairing rules, grading curve, PDF validity)
│   └── adminAnalytics.test.js  # 7 unit tests (auth, approval/revocation, safeguards, queries)
├── omarchy/
│   ├── main.go                 # Embedded HTTP server, XDG atomic DB API, single-instance launcher
│   ├── theme.go                # Live Omarchy 3/4 colors.toml watcher & SSE broadcaster
│   ├── theme_test.go           # 3 Go unit tests
│   ├── build.sh                # Full test + static Linux x86_64 binary + release tarball builder
│   └── packaging/              # PKGBUILD, install-omarchy.sh, .desktop, Hyprland & systemd files
└── dist-web/                   # Static bundle ready for GitHub Pages deployment
```
