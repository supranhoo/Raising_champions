# Project: ZOPTRO Kids Multi-User Learning & Family Mission HQ Platform

## Architecture
ZOPTRO Kids is a multi-role (Student, Parent, and Admin) learning platform built for Google Apps Script deployment backed by a 16-table relational Google Sheets store and a full-parity local browser simulation (`BrowserMockBackend`).
It supports a **1-to-N parent-to-children relational architecture**, allowing families to manage multiple children across Class 1–Class 10 with isolated profiles, wallets, streaks, daily GK, CBSE/NCERT curriculum studios, timed PYQP mock practice, Hero Stories & EQ Lab, verification queues, and longitudinal analytics — with server-enforced RBAC, expiring session tokens, `LockService` concurrency protection, and strict ZOPTRO Brand Expression compliance (0px border-radius, Outfit/Figtree typography, `#09293D`/`#F4F2EA`/`#666D57`/`#F65800`).

### System Data Flow
```
[Student / Parent Browser SPA UI]
             │
      (ZoptroApiClient)
       /             \
      ▼               ▼
[GAS Production]  [Local Browser Mock]
 google.script.run   localStorage engine
      │               │
      ▼               ▼
[Google Sheets DB (16 Canonical Tables)] [Persistent Local Store]
  - Core Family: Users, HabitsQuests, SubmissionsQueue, RewardsCatalog, RedemptionsQueue, ActivityLogs
  - Content & Curriculum: Stories, StoryQuestions, EQScenarios, DailyKnowledge, CurriculumQuizzes, CurriculumCatalog
  - Telemetry & Controls: StudentCompletions, StudentQuestionResponses, GrowthEvents, GeminiUsageLogs
```

### Module Boundaries
1. **Relational Backend Engine (`google_apps_script_backend.js` + `curriculum_catalog_data.js`)**:
   - Google Sheets 16-table canonical relational schema with foreign keys (`Users.linkedParentId`, `SubmissionsQueue.studentId`, `RedemptionsQueue.studentId`, `StudentQuestionResponses.studentId`, etc.).
   - Atomic concurrency control via `withScriptLock` (10s timeout, nested re-entry guard, fail-closed).
   - Server-enforced UTF-8 SHA-256 hashing, expiring `sessionToken` (`issueSessionToken_` / `validateSessionToken_`), custom `ADMIN_PIN` enforcement, family-scoped queries, IDOR ownership guards, and formula-injection sanitization.
   - Pre-compiled 548-item CBSE/NCERT `CURRICULUM_CATALOG` (`curriculum_catalog_data.js`) pushed before backend via `.clasp.json`.
   - Gemini question synthesis (`generateCurriculumQuestionsWithGemini`) with header `x-goog-api-key` auth, pre-flight key check, model allowlist, and daily quota metering.
   - Parent governance & pairing assertions: `assertParent(parentUserId)`, `assertParentPairing(parentUserId, studentId)`.
   - 1-to-N multi-child queries: `getLinkedStudents({ parentUserId })`.
   - Enriched verification queue: `getPendingVerifications({ parentUserId, studentId })` with child name attribution and optional child filter.
   - Per-child quest status tracking in `getHabitsAndQuests({ userId, studentId })`.
   - Multi-child progress reporting in `triggerEmailDigest({ parentUserId })`.
   - Backward-compatible legacy bridges (`getCommanderData`, `updateWalletCoins`, `saveHabitStatus`) with optional `studentId`.

2. **Frontend SPA, Adventure Deck, Parent HQ & Admin Studio (`divyank_mission_control_google_apps_script_app.html`)**:
   - Dedicated ZOPTRO Kids landing page (`#view-landing`), student `#studentQuestArena` 6-tile Adventure Deck, Daily GK, PYQP viewer with timed mock clock, Junior News Desk, Hero Stories & EQ Lab, Reward Vault, Parent Mission HQ, and Admin CMS + AI Studio.
   - `BrowserMockBackend` & `ZoptroApiClient` with full 16-table parity (`getLinkedChildren`, `getStudentAnswerSheet`, `saveAdminContentItem`, `seedCurriculumCatalog`, etc.).
   - Multi-child in-memory state: `activeChildId`, `linkedChildren`.
   - Parent HQ Child Selector bar with dynamic child pill cards (avatar, name, level, streak, coins).
   - Dynamic child-scoped operations in Parent HQ: 1-click verification queue with child attribution badges, custom appreciation bonus targeting `activeChildId`, security/PIN update targeting `activeChildId`, child-specific analytics.
   - Student authentication: individual child profile & PIN access per child.
   - Strict Zoptro Brand System compliance: universal 90° square edges (`* { border-radius: 0px !important; }`), zero gradients, zero neon glows, Outfit display font, Figtree body font, and official color palette (#09293D, #F4F2EA, #666D57, #F65800).

3. **Authoritative Specification & Contract Oracle (`tests/harness/zoptro_contract_oracle.js`)**:
   - Reference implementation maintaining parity with GAS backend and BrowserMockBackend.
   - Multi-child contract simulation for automated test suites.

4. **Automated Test Suites (`tests/`, `tests/run_tests.js`)**:
   - Master runner executing Tiers 1–10 (418+ tests, 100% pass guarantee).
   - Dedicated regression & adversarial tests covering 1-to-N multi-child isolation, Landing Page, Gemini quotas, CBSE/NCERT Curriculum Catalog, and Audit Remediation regression checks.

---

## Feature Inventory
Every feature required for the 1-to-N parent-to-children upgrade is cataloged below with its assigned milestone:

| # | Feature | Description | Milestone | Source |
|---|---------|-------------|-----------|--------|
| 1 | Feasibility Assessment & Architecture Blueprint | Formal architectural assessment detailing 1-to-N schema, API changes, LockService concurrency, Parent HQ state flow, and migration/test strategy | M1 | R1, Survey |
| 2 | Backend 1-to-N Multi-Child Pairing & Query API | Ability for a parent to link multiple children via family pairing code and query them via `getLinkedStudents({ parentUserId })` | M2 | R2, Survey |
| 3 | Per-Child Wallet & Streak State Isolation | Guarantee that coins, XP, level, and streak are tracked strictly per-child with zero cross-child leakage | M2 | R2, Acceptance Criteria |
| 4 | Verification Queue Child Attribution & Filtering | Enrich `getPendingVerifications` with `studentName` and support optional `studentId` filtering | M2 | R2, Survey |
| 5 | Per-Child Quest Status Evaluation | Update `getHabitsAndQuests` to evaluate quest completion per child when queried by a parent | M2 | R2, Survey |
| 6 | LockService Concurrency & RBAC Enforcement | Verify `withScriptLock` wraps all multi-child mutations and `assertParentPairing` prevents cross-family/sibling tampering | M2 | R2, Acceptance Criteria |
| 7 | Multi-Child Email Digest Aggregation | Update `triggerEmailDigest` to format and report progress for all linked children of the parent | M2 | R2, Survey |
| 8 | Legacy Bridge Parameterization | Update legacy bridge functions (`getCommanderData`, `updateWalletCoins`, `saveHabitStatus`) with optional `studentId` | M2 | R2, Survey |
| 9 | Dual-Mode Parity (MockBackend & ZoptroApiClient) | Implement multi-child support and seed data in `BrowserMockBackend`, `ZoptroApiClient`, and `ZoptroContractOracle` | M3 | R3, Survey |
| 10 | Parent HQ Child Selector Component | Brand-compliant child selector bar in Parent HQ allowing parent to switch active child context | M3 | R3, Acceptance Criteria |
| 11 | Child-Scoped Parent Actions & Attribution | Verification queue child badges, custom bonus targeting `activeChildId`, PIN update targeting `activeChildId` | M3 | R3, Acceptance Criteria |
| 12 | Student Login with Individual Profile/PIN | Support individual child profile selection and PIN verification during student sign-in | M3 | R3, Acceptance Criteria |
| 13 | Zoptro Brand Expression Compliance | Verify 0px border-radius, Outfit/Figtree fonts, Zoptro color palette (#09293D, #F4F2EA, #666D57, #F65800), zero gradients | M3 | R3, Brand PDF |
| 14 | Automated Multi-Child Backend & Isolation Tests | Comprehensive test suite for multi-child linking, wallet isolation, redemption escrow/refund, concurrency, and RBAC | M4 | R4, Acceptance Criteria |
| 15 | Automated Multi-Child Frontend & Parent HQ Tests | DOM and SPA workflow tests verifying child selector, child badges, bonus targeting, and student PIN login | M4 | R4, Acceptance Criteria |
| 16 | Regression Verification (216/216 Tests Passing) | Guarantee 100% pass rate on existing test runner (`node tests/run_tests.js`) with zero regressions | M4 | R4, Acceptance Criteria |

---

## Milestones

| # | Name | Scope | Dependencies | Status |
|---|------|-------|-------------|--------|
| M1 | Feasibility Assessment & Architecture Plan | Compile comprehensive feasibility assessment and implementation plan covering schema, concurrency, RBAC, state, and test strategy | Survey complete | DONE |
| M2 | 1-to-N Relational Backend & RBAC Implementation | Update `google_apps_script_backend.js` and `tests/harness/zoptro_contract_oracle.js` for multi-child linking, isolation, queries, and LockService RBAC | M1 | DONE |
| M3 | Multi-Child Frontend SPA & Parent HQ Implementation | Update `divyank_mission_control_google_apps_script_app.html` with Child Selector, child-scoped actions, student PIN login, brand compliance | M2 | DONE |
| M4 | Test Suite Update, Regression Verification & Hardening | Update `tests/`, add multi-child test suites, integrate into `tests/run_tests.js`, verify 100% pass with zero regressions | M2, M3 | DONE |

---

## Interface Contracts

### 1. Multi-Child Backend API Contract
```javascript
// Children Roster Query
getLinkedStudents({ parentUserId }) => Promise<{ success: boolean, students: Array<{ id, fullName, coins, xp, level, streak, createdAt, lastLoginAt }> }>
// Local Mock & Oracle alias:
getLinkedChildren({ parentUserId }) => Promise<{ success: boolean, children: Array<{ id, fullName, coins, xp, level, streak, createdAt, lastLoginAt }> }>

// Verification Queue with Child Attribution
getPendingVerifications({ parentUserId, studentId? }) => Promise<{
  success: boolean,
  pendingQuests: Array<{ id, studentId, studentName, questId, questTitle, points, xp, status, submittedAt, notes }>,
  pendingRedemptions: Array<{ id, studentId, studentName, rewardId, rewardTitle, costCoins, status, requestedAt, notes }>
}>

// Per-Child Quest Status Query
getHabitsAndQuests({ userId, studentId? }) => Promise<{ success: boolean, habits: Array<HabitObject> }>

// Multi-Child Email Digest
triggerEmailDigest({ parentUserId }) => Promise<{ success: boolean, message: string }>

// Legacy Bridges with Optional studentId
getCommanderData({ studentId? }) => Promise<{ success: boolean, commander: object }>
updateWalletCoins(deltaCoins, deltaXp, reason, type, status, parentUserId, studentId?) => Promise<{ success: boolean, updatedWallet: object }>
saveHabitStatus(habitId, isCompleted, points, habitTitle, studentId?) => Promise<{ success: boolean }>
```

### 2. Frontend State Management Contract
```javascript
// Active Multi-Child State in Window Scope:
var activeChildId = 'u_stu_demo';
var linkedChildren = []; // Array of student profile objects

// Child Switcher Function:
function selectActiveChild(childId);
function renderParentChildSelector();
function updateActiveChildDisplay();
```

---

## Code Layout
- `google_apps_script_backend.js`: Production Google Apps Script backend engine with 16-table canonical schema, LockService concurrency, RBAC/token auth, Gemini Studio, and 1-to-N endpoints.
- `curriculum_catalog_data.js`: 548-item CBSE/NCERT curriculum catalog dataset & grade/subject normalizers.
- `divyank_mission_control_google_apps_script_app.html`: Single-page ZOPTRO Kids frontend app with Landing Page, Adventure Deck, timed PYQP viewer, Admin CMS/Studio, Parent HQ child selector, `BrowserMockBackend`, and `ZoptroApiClient`.
- `tests/harness/zoptro_contract_oracle.js`: Authoritative specification reference program and relational schema oracle.
- `tests/test_multichild_backend_and_isolation.js` & `tests/test_multichild_frontend_hq.js`: Automated tests for 1-to-N backend/frontend workflows.
- `tests/test_milestone6_landing_page.js`, `tests/test_gemini_content_generation.js`, `tests/test_curriculum_catalog.js`, `tests/test_audit_remediation_regression.js`: Tiers 7–10 verification suites.
- `tests/run_tests.js`: Master test suite runner executing Tiers 1–10.
- `FEASIBILITY_AND_IMPLEMENTATION_PLAN.md`: Comprehensive feasibility assessment and detailed architectural blueprint.
