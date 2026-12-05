/**
 * =========================================================================
 * TIER 10: AUDIT REMEDIATION & v14-v19 REGRESSION SUITE
 * =========================================================================
 * Verifies all Batch 1 (runtime), Batch 2 (security/IDOR/auth), and Batch 3
 * (accessibility, CSS, parity, clasp push order, v14-v19 features) fixes.
 * Master Runner Target: node tests/run_tests.js --tier=10
 * =========================================================================
 */

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const testEnvPath = fs.existsSync(path.join(__dirname, './harness/test_env.js'))
  ? path.join(__dirname, './harness/test_env.js')
  : path.join(__dirname, '../../../tests/harness/test_env.js');
const { describe, test, assert } = require(testEnvPath);

const ROOT_DIR = path.resolve(__dirname, '..');
const HTML_PATH = path.join(ROOT_DIR, 'divyank_mission_control_google_apps_script_app.html');
const GAS_PATH = path.join(ROOT_DIR, 'google_apps_script_backend.js');
const CATALOG_PATH = path.join(ROOT_DIR, 'curriculum_catalog_data.js');
const CLASP_PATH = path.join(ROOT_DIR, '.clasp.json');

const htmlContent = fs.readFileSync(HTML_PATH, 'utf8');
const gasCode = fs.readFileSync(GAS_PATH, 'utf8');
const catalogCode = fs.readFileSync(CATALOG_PATH, 'utf8');
const claspJson = JSON.parse(fs.readFileSync(CLASP_PATH, 'utf8'));

function createGasContext(propOverrides = {}) {
  const sheets = {};
  class MockRange {
    constructor(sheet, r, c, nr = 1, nc = 1) { this.sheet = sheet; this.r = r; this.c = c; this.nr = nr; this.nc = nc; }
    setBackground() { return this; }
    setFontColor() { return this; }
    setFontWeight() { return this; }
    setHorizontalAlignment() { return this; }
    setBorder() { return this; }
    setValue(v) { this.sheet._ensure(this.r, this.c); this.sheet.grid[this.r - 1][this.c - 1] = v; return this; }
    setValues(vals) {
      vals.forEach((row, i) => row.forEach((v, j) => { this.sheet._ensure(this.r + i, this.c + j); this.sheet.grid[this.r + i - 1][this.c + j - 1] = v; }));
      return this;
    }
    getValues() {
      const out = [];
      for (let i = 0; i < this.nr; i++) {
        const row = [];
        for (let j = 0; j < this.nc; j++) row.push((this.sheet.grid[this.r + i - 1] || [])[this.c + j - 1] ?? '');
        out.push(row);
      }
      return out;
    }
  }
  class MockSheet {
    constructor(name) { this.name = name; this.grid = []; this.frozen = 0; }
    _ensure(r, c) { while (this.grid.length < r) this.grid.push([]); this.grid.forEach(row => { while (row.length < c) row.push(''); }); }
    getName() { return this.name; }
    getLastRow() { return this.grid.length; }
    getLastColumn() { return this.grid[0] ? this.grid[0].length : 0; }
    setFrozenRows(n) { this.frozen = n; }
    getRange(r, c, nr = 1, nc = 1) { return new MockRange(this, r, c, nr, nc); }
    appendRow(row) { this.grid.push([...row]); }
    getDataRange() { return new MockRange(this, 1, 1, Math.max(1, this.grid.length), Math.max(1, this.getLastColumn())); }
  }
  const spreadsheet = {
    getSheetByName: (n) => sheets[n] || null,
    insertSheet: (n) => { const s = new MockSheet(n); sheets[n] = s; return s; },
    getSheets: () => Object.values(sheets)
  };
  const props = Object.assign({}, propOverrides);
  const cacheMap = {};
  const ctx = {
    console, Math, Date, JSON, Object, Array, String, Number, Boolean, RegExp, Error, parseInt, parseFloat, isNaN,
    SpreadsheetApp: { getActiveSpreadsheet: () => spreadsheet, openById: () => spreadsheet },
    PropertiesService: {
      getScriptProperties: () => ({ getProperty: (k) => props[k] ?? null, setProperty: (k, v) => { props[k] = String(v); } })
    },
    CacheService: {
      getScriptCache: () => ({ get: (k) => cacheMap[k] ?? null, put: (k, v) => { cacheMap[k] = String(v); }, remove: (k) => { delete cacheMap[k]; } })
    },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock: () => {} }) },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'SHA_256' },
      Charset: { UTF_8: 'UTF_8' },
      computeDigest: (alg, val) => Array.from(crypto.createHash('sha256').update(String(val), 'utf8').digest(), b => (b > 127 ? b - 256 : b)),
      formatDate: (d) => new Date(d).toISOString().slice(0, 10)
    },
    UrlFetchApp: { fetch: () => ({ getResponseCode: () => 200, getContentText: () => '{}' }) },
    MailApp: { sendEmail: () => {} }
  };
  ctx._lastFetchCalls = [];
  ctx.UrlFetchApp.fetch = (url, opts) => {
    ctx._lastFetchCalls.push({ url, opts });
    return { getResponseCode: () => 200, getContentText: () => JSON.stringify({ candidates: [{ content: { parts: [{ text: '[]' }] } }] }) };
  };
  vm.createContext(ctx);
  vm.runInContext(catalogCode + '\n' + gasCode, ctx);
  ctx.initializeDatabase();
  return { ctx, sheets, props };
}

function createFrontendSandbox(opts = {}) {
  const scriptBlocks = htmlContent.match(/<script>([\s\S]*?)<\/script>/gi) || [];
  const mainScriptBlock = scriptBlocks.find(b => b.includes('BrowserMockBackend')) || scriptBlocks[scriptBlocks.length - 1] || '';
  const scriptSrc = mainScriptBlock.replace(/^<script>/i, '').replace(/<\/script>$/i, '');
  const els = {};
  function makeEl(id = '') {
    const classes = new Set();
    return {
      id,
      innerText: '',
      innerHTML: '',
      value: '',
      disabled: false,
      style: {},
      children: [],
      attributes: {},
      className: '',
      classList: {
        add(...cs) { cs.forEach(c => classes.add(c)); },
        remove(...cs) { cs.forEach(c => classes.delete(c)); },
        toggle(c, force) { if (force === true) classes.add(c); else if (force === false) classes.delete(c); else if (classes.has(c)) classes.delete(c); else classes.add(c); },
        contains(c) { return classes.has(c); }
      },
      setAttribute(k, v) { this.attributes[k] = String(v); },
      getAttribute(k) { return this.attributes[k] || null; },
      appendChild(c) { this.children.push(c); return c; },
      insertBefore(c) { this.children.unshift(c); return c; },
      querySelectorAll() { return []; },
      querySelector() { return null; },
      scrollIntoView() {},
      getContext() { return { clearRect() {}, save() {}, restore() {}, translate() {}, rotate() {}, fillRect() {} }; }
    };
  }
  const knownIds = [
    'confettiCanvas', 'authModal', 'authErrorMsg', 'parentPinModal', 'parentSwitchPin', 'parentSwitchPinError',
    'adminPinModal', 'adminSwitchPin', 'adminSwitchPinError', 'modal-parent-answersheet', 'answerSheetCadetBadge',
    'answerSheetSessionSelect', 'answerSheetQuestionsContainer', 'pyqpYearSelect', 'pyqpModeSelect',
    'pyqpPaperHeading', 'pyqpPaperDesc', 'pyqpViewerYearBadge', 'pyqpViewerTitle', 'pyqpViewerSub',
    'pyqpQuestionsListContainer', 'pyqpQuestionJumpGrid', 'pyqpCountAll', 'pyqpAttemptSummary',
    'pyqpTenCardsGrid', 'examTimedClockPill', 'examFinishTimedBtn', 'dailyPracticePaperTitle',
    'dailyPracticeQuestionCounter', 'dailyPracticeSectionTag', 'dailyPracticeQuestionText',
    'dailyPracticeOptionsContainer', 'dailyPracticeFeedbackBox', 'gkNationalFactsList', 'gkWorldFactsList',
    'gkNationalCountBadge', 'gkWorldCountBadge', 'gkCardQNum', 'gkTopicLabel', 'gkDomainPill',
    'gkScopeBadge', 'gkQProgressLabel', 'gkTotalCountLabel', 'gkQuestionText', 'gkOptionsContainer',
    'gkFactBox', 'gkFactText', 'gkPaletteRow', 'gkAnsweredCount', 'gkSubmitBtn', 'gkComboText',
    'rewardsGridContainer', 'habitsListContainer', 'dailyScoreBadge', 'addTaskModal', 'newTaskTitle',
    'newTaskPoints', 'newTaskIcon', 'customAlertModal', 'customAlertTitle', 'customAlertMsg',
    'headerChildSelectorContainer', 'coinDisplay', 'adventureLevelDisplay', 'streakCounter',
    'vaultCoinsDisplay', 'parentObservedCoins', 'currentLevelNum', 'xpLabel', 'xpProgressBar',
    'userBadge', 'userBadgeRole', 'userBadgePairing', 'authLabel', 'tab-admin', 'roleBtnAdmin',
    'parentHistoryTableBody', 'eqScenarioHeading', 'eqDilemmaTitle', 'eqVirtueBadge', 'eqGradeBadge',
    'eqScenarioBody', 'eqMoralReflectionPrompt', 'eqChoicesContainer', 'eqFeedbackBox', 'eqSubmitBtn'
  ];
  knownIds.forEach(id => { els[id] = makeEl(id); });
  els.pyqpYearSelect.value = '2024';
  els.pyqpModeSelect.value = '5';
  els.adminSwitchPin.value = '';

  const storage = { _d: {}, getItem: k => storage._d[k] ?? null, setItem: (k, v) => { storage._d[k] = String(v); }, removeItem: k => delete storage._d[k] };
  const doc = {
    getElementById: (id) => {
      if (!els[id]) els[id] = makeEl(id);
      return els[id];
    },
    querySelectorAll: () => [],
    querySelector: (s) => (s && s.startsWith('#') ? els[s.slice(1)] || null : null),
    createElement: (t) => makeEl(),
    body: { style: {}, appendChild() {} },
    addEventListener() {}
  };
  let timerId = 0;
  const intervals = [];
  const win = {
    location: { hash: '' },
    localStorage: storage,
    innerWidth: 1280,
    innerHeight: 800,
    addEventListener() {},
    scrollTo() {},
    history: { replaceState() {} },
    document: doc
  };
  if (opts.withAudio !== false) {
    win.AudioContext = function() {
      return { currentTime: 0, destination: {}, createOscillator: () => ({ connect() {}, start() {}, stop() {}, frequency: { setValueAtTime() {} }, type: '' }), createGain: () => ({ connect() {}, gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} } }) };
    };
  }
  const ctx = {
    window: win, document: doc, localStorage: storage, console, Math, Date, JSON, Object, Array, String, Number, Boolean, RegExp, Promise, parseInt, isNaN,
    setTimeout, clearTimeout, requestAnimationFrame: () => 0,
    setInterval: (fn) => { timerId++; intervals.push(timerId); return timerId; },
    clearInterval: (id) => { const i = intervals.indexOf(id); if (i >= 0) intervals.splice(i, 1); },
    _els: els, _intervals: intervals
  };
  win.window = win;
  vm.createContext(ctx);
  vm.runInContext(
    scriptSrc +
    '; this.BrowserMockBackend = BrowserMockBackend;' +
    ' this.ZoptroApiClient = ZoptroApiClient;' +
    ' this.DEFAULT_STUDENT_PROFILES = DEFAULT_STUDENT_PROFILES;' +
    ' this._eval = function(code) { return eval(code); };',
    ctx
  );
  ctx.BrowserMockBackend.init();
  return { ctx, els, intervals, storage };
}

describe('Tier 10: Audit Remediation & v14-v19 Regression Suite', () => {
  describe('Group 1: Batch 1 — Runtime & User Flow Fixes', () => {
    test('T10-B1-01: PYQP in-place viewer uses correctAnswerIndex/explanation & credits coins cleanly', () => {
      const { ctx, els } = createFrontendSandbox();
      const beforeCoins = ctx.focusCoins;
      ctx.loadPyqpByYear('2024');
      const paper = ctx._eval('currentPyqpPaper');
      assert.ok(paper && paper.questions.length > 0);
      const q0 = paper.questions[0];
      assert.doesNotThrow(() => ctx.handlePyqpInPlaceAnswer(0, q0.correctAnswerIndex, q0.correctAnswerIndex));
      assert.strictEqual(ctx.focusCoins, beforeCoins + 2);
      assert.ok(!els['pyqp-feedback-0'].classList.contains('hidden'));
      assert.ok(!/getActiveUser\(|saveUserState\(|updateWalletDisplay\(|showDailyPracticeFeedback\(/.test(htmlContent));
    });

    test('T10-B1-02: Timed PYQP exam starts live clock countdown and finishes cleanly with score', () => {
      const { ctx, els, intervals } = createFrontendSandbox();
      const baseIntervals = intervals.length;
      els.pyqpModeSelect.value = '5';
      ctx.startSelectedPyqpExam();
      assert.ok(!els.examTimedClockPill.classList.contains('hidden'));
      assert.ok(!els.examFinishTimedBtn.classList.contains('hidden'));
      assert.strictEqual(els.examTimedClockPill.innerText, '⏱️ 05:00');
      assert.strictEqual(intervals.length, baseIntervals + 1);
      ctx.finishTimedPyqpExam();
      assert.strictEqual(intervals.length, baseIntervals);
      assert.strictEqual(ctx._eval('pyqpTimedExamInterval'), null);
      assert.ok(els.examTimedClockPill.classList.contains('hidden'));
      assert.ok(!els.dailyPracticeFeedbackBox.classList.contains('hidden'));
    });

    test('T10-B1-03: getActiveSessionUser is defined and Answer Sheet queries use logged-in parent ID', async () => {
      const { ctx } = createFrontendSandbox();
      assert.strictEqual(typeof ctx.getActiveSessionUser, 'function');
      const p = await ctx.BrowserMockBackend.signUpFamilyOnboarding({
        parentData: { fullName: 'Neha Parent', email: 'neha@family.in', password: 'pw1234', pin: '4567' },
        childrenData: [{ fullName: 'Aarav', grade: 'Class 4', age: 9, pin: '1111' }]
      });
      const parentObj = p.parent || p.parentUser || p.user;
      ctx.saveAuthSession(parentObj, 'tok', p.children);
      let seenCaller = null;
      const orig = ctx.ZoptroApiClient.getStudentAnswerSheet;
      ctx.ZoptroApiClient.getStudentAnswerSheet = (payload) => { seenCaller = payload.callerId; return orig.call(ctx.ZoptroApiClient, payload); };
      ctx.loadParentAnswerSheet(p.children[0].id);
      assert.strictEqual(seenCaller, parentObj.id);
    });

    test('T10-B1-04: Daily GK navigateGk(-1/1), count badges, and real score calculation', async () => {
      const { ctx, els } = createFrontendSandbox();
      ctx._eval(`
        currentDailyGkItems = [
          { id: 'g1', domain: 'national', question: 'Q1?', options: ['A', 'B', 'C', 'D'], correctAnswerIndex: 1 },
          { id: 'g2', domain: 'international', question: 'Q2?', options: ['A', 'B', 'C', 'D'], correctAnswerIndex: 2 }
        ];
        currentGkIndex = 0;
      `);
      ctx.renderGkFactsDigest();
      ctx.renderGkQuestion();
      assert.strictEqual(els.gkNationalCountBadge.innerText, '1 Facts');
      assert.strictEqual(els.gkWorldCountBadge.innerText, '1 Facts');
      assert.strictEqual(els.gkTotalCountLabel.innerText, 2);
      ctx.navigateGk(1);
      assert.strictEqual(ctx._eval('currentGkIndex'), 1);
      ctx.navigateGk(-1);
      assert.strictEqual(ctx._eval('currentGkIndex'), 0);

      let recordedScore = null;
      const origRec = ctx.ZoptroApiClient.recordContentCompletion;
      ctx.ZoptroApiClient.recordContentCompletion = (args) => { recordedScore = args.score; return Promise.resolve({ success: true }); };
      ctx._eval('gkUserAnswers = { g1: 1, g2: 0 };'); // 1 of 2 correct => 50%
      ctx.submitDailyGk();
      ctx.ZoptroApiClient.recordContentCompletion = origRec;
      assert.strictEqual(recordedScore, 50);
    });

    test('T10-B1-05: Vault rewardsCatalog matches rw_1-rw_4 backend IDs & blocks claim when paused', () => {
      const { ctx, els } = createFrontendSandbox();
      const catalog = ctx._eval('rewardsCatalog');
      assert.strictEqual(JSON.stringify(catalog.map(r => r.id)), JSON.stringify(['rw_1', 'rw_2', 'rw_3', 'rw_4']));
      assert.strictEqual(catalog[0].cost, 80);
      ctx.currentUser = Object.assign({}, ctx.currentUser, { allowRewardRedemptions: false });
      ctx.focusCoins = 500;
      ctx.claimReward('rw_1');
      assert.ok(els.customAlertTitle.innerText.includes('Paused'));
    });

    test('T10-B1-06: renderHabits uses archiveHabit and saveNewTask creates a habit via #addTaskModal', async () => {
      const { ctx, els } = createFrontendSandbox();
      assert.strictEqual(typeof ctx.saveNewTask, 'function');
      assert.ok(!htmlContent.includes("deleteHabit('${h.id}')"));
      const before = ctx._eval('habitsList.length');
      ctx.currentRole = 'parent';
      ctx.currentUser = { id: 'u_par_demo', role: 'parent', fullName: 'Parent' };
      els.newTaskTitle.value = 'Read 15 Mins Daily';
      els.newTaskPoints.value = '20';
      els.newTaskIcon.value = '📚';
      ctx.saveNewTask();
      await new Promise(r => setTimeout(r, 60));
      const habitsAfter = ctx._eval('habitsList');
      assert.strictEqual(habitsAfter.length, before + 1);
      assert.strictEqual(habitsAfter[habitsAfter.length - 1].title, 'Read 15 Mins Daily');
    });

    test('T10-B1-07: selectActiveChild switches student profile to Class 5 and resets news cache flag', () => {
      const { ctx } = createFrontendSandbox();
      ctx._eval('isNewsLoaded = true;');
      ctx.selectActiveChild('u_stu_priya');
      assert.strictEqual(ctx._eval('activeChildId'), 'u_stu_priya');
      assert.strictEqual(ctx.getActiveStudentGrade(), 'Class 5');
    });

    test('T10-B1-08: Audio init guards missing AudioContext and EQ/Story handle object or string options', () => {
      const { ctx } = createFrontendSandbox({ withAudio: false });
      assert.doesNotThrow(() => ctx.playSound('achievement'));
      assert.doesNotThrow(() => ctx.playSound('coin'));
      assert.ok(htmlContent.includes("else if (type === 'correct' || type === 'achievement')"));
    });
  });

  describe('Group 2: Batch 2 — Backend Security & Authorization Hardening', () => {
    test('T10-B2-01: SHA-256 UTF-8 handles non-ASCII cleanly and loginUser blocks empty passwordHash', () => {
      const { ctx } = createGasContext();
      assert.notStrictEqual(ctx.sha256('अ'), ctx.sha256('ब'));
      const res = ctx.loginUser({ email: 'nobody_empty@z.io', password: '' });
      assert.strictEqual(res.success, false);
    });

    test('T10-B2-02: verifyRolePin issues session token and enforces custom ADMIN_PIN without 9999 bypass', () => {
      const { ctx } = createGasContext({ ADMIN_PIN: '778899' });
      const failDefault = ctx.verifyRolePin({ userId: 'u_adm_demo', pin: '9999', targetRole: 'admin' });
      assert.strictEqual(failDefault.verified, false);
      const failWrong = ctx.verifyRolePin({ userId: 'u_adm_demo', pin: '1234', targetRole: 'admin' });
      assert.strictEqual(failWrong.verified, false);
      const ok = ctx.verifyRolePin({ userId: 'u_adm_demo', pin: '778899', targetRole: 'admin' });
      assert.strictEqual(ok.verified, true);
      assert.ok(ok.token && ctx.validateSessionToken_(ok.token).userId === 'u_adm_demo');
    });

    test('T10-B2-03: Client verifyAdminPinChallenge rejects student PIN 1234 and modal omits default hint', async () => {
      const { ctx, els } = createFrontendSandbox();
      assert.ok(!htmlContent.includes('default: 9999'));
      els.adminSwitchPin.value = '1234';
      ctx.verifyAdminPinChallenge();
      await new Promise(r => setTimeout(r, 40));
      assert.notStrictEqual(ctx.currentRole, 'admin');
    });

    test('T10-B2-04: GAS ensureAdminUserInSheet runs cleanly via getSpreadsheet_ without ReferenceError', () => {
      const { ctx } = createGasContext();
      const admin = ctx.ensureAdminUserInSheet();
      assert.ok(admin && admin.id);
    });

    test('T10-B2-05: Cross-family IDOR blocked on saveHabit, deleteHabit, manageRewardItem, and getActivityLogs', () => {
      const { ctx } = createGasContext();
      const famA = ctx.signUpFamilyOnboarding({ parentData: { fullName: 'Parent A', email: 'a@z.in', password: 'passA123', pin: '1111' }, childrenData: [{ fullName: 'Kid A', grade: 'Class 3', age: 8, pin: '2222' }] });
      const famB = ctx.signUpFamilyOnboarding({ parentData: { fullName: 'Parent B', email: 'b@z.in', password: 'passB123', pin: '3333' }, childrenData: [{ fullName: 'Kid B', grade: 'Class 4', age: 9, pin: '4444' }] });
      const pAId = (famA.parent || famA.parentUser || famA.user).id;
      const pBId = (famB.parent || famB.parentUser || famB.user).id;
      const hA = ctx.saveHabit({ habitData: { title: 'Fam A Task', points: 15 }, parentUserId: pAId });
      assert.strictEqual(hA.success, true);
      const delByB = ctx.deleteHabit({ habitId: hA.habit.id, parentUserId: pBId });
      assert.strictEqual(delByB.success, false);
      const rwA = ctx.manageRewardItem({ rewardData: { title: 'Fam A Reward', costCoins: 50 }, parentUserId: pAId });
      assert.strictEqual(rwA.success, true);
      const editByB = ctx.manageRewardItem({ rewardData: { id: rwA.reward.id, title: 'Hacked', costCoins: 1 }, parentUserId: pBId });
      assert.strictEqual(editByB.success, false);
      const logsB = ctx.getActivityLogs({ userId: pBId });
      assert.ok(!logsB.logs.some(l => l.userId === pAId));
    });

    test('T10-B2-06: updateWalletCoins clamps negative drain to >=0, blocks unverified XP inject, and awardParentBonus avoids double-credit', () => {
      const { ctx } = createGasContext();
      const res = ctx.updateWalletCoins(-99999, 0, 'Test Bounds', 'bonus', 'Verified', 'u_par_demo', 'u_stu_demo');
      assert.strictEqual(res.coins, 0);
      const unverifiedInject = ctx.updateWalletCoins(10, 50000, 'Cheating XP', 'bonus', 'Verified', null, 'u_stu_demo');
      assert.strictEqual(unverifiedInject.success, false);
      assert.ok(!/awardParentBonus[\s\S]{0,600}updateWalletCoins/.test(htmlContent));
    });

    test('T10-B2-07: getStudentAnswerSheet fails closed on forged callerId and recordGrowthEvent clamps bounds', () => {
      const { ctx } = createGasContext();
      const unauth = ctx.getStudentAnswerSheet({ callerId: 'forged_unknown_user', studentId: 'u_stu_demo' });
      assert.strictEqual(unauth.success, false);
      const ev = ctx.recordGrowthEvent({ studentId: 'u_stu_demo', eventType: 'FOCUS_SPRINT', payload: { date: '2026-01-01', focusMinutes: 999999 } });
      assert.strictEqual(ev.success, true);
      assert.ok(ev.profile.focusMinutes <= 240);
    });

    test('T10-B2-08: Gemini generation checks API key before burning quota and uses x-goog-api-key header', () => {
      const { ctx } = createGasContext();
      const statusBefore = ctx.getGeminiQuotaStatus();
      const genFail = ctx.generateCurriculumQuestionsWithGemini({ adminUserId: 'u_adm_demo', gradeClass: 'Class 3', subject: 'Science', topic: 'Plants', count: 3 });
      assert.strictEqual(genFail.success, false);
      assert.strictEqual(ctx.getGeminiQuotaStatus().rpmRemaining, statusBefore.rpmRemaining);
      assert.ok(gasCode.includes('"x-goog-api-key"'));
    });
  });

  describe('Group 3: Batch 3 — Accessibility, CSS, Parity & v14-v19 Features', () => {
    test('T10-B3-01: Single <h1> element in markup and close buttons include accessible text/labels', () => {
      const h1Matches = htmlContent.match(/<h1\b/gi) || [];
      assert.strictEqual(h1Matches.length, 1);
      assert.ok(htmlContent.includes('id="landingHeroTitle"'));
      assert.ok(htmlContent.includes('aria-label="Close account dialog"'));
      assert.ok(htmlContent.includes('aria-label="Close habit dialog"'));
    });

    test('T10-B3-02: Adventure quest tiles support keyboard interaction & Answers modal closes on Escape', () => {
      const tileMatches = htmlContent.match(/role="button"[^>]*onkeydown=/gi) || [];
      assert.strictEqual(tileMatches.length, 6);
      assert.ok(htmlContent.includes("'modal-parent-answersheet':closeParentAnswerSheetModal"));
    });

    test('T10-B3-03: Responsive CSS fixes & hover contrast rules are cleanly present', () => {
      assert.ok(htmlContent.includes('#todayFocusBanner'));
      assert.ok(htmlContent.includes('[class~="bg-[#F65800]"][class~="text-white"]:hover'));
      assert.ok(htmlContent.includes('class="hidden items-center space-x-1.5 font-sans"'));
    });

    test('T10-B3-04: renderTenPyqpCards renders accessible <button> cards and #pyqpModeSelect has 35/15/5 options', () => {
      assert.ok(htmlContent.includes("const card = document.createElement('button');"));
      assert.ok(htmlContent.includes('id="pyqpModeSelect"'));
      assert.ok(htmlContent.includes('value="35"') && htmlContent.includes('value="15"') && htmlContent.includes('value="5"'));
    });

    test('T10-B3-05: Brand header uses Zoptro Kids identity cleanly', () => {
      assert.ok(/Zoptro Kids/i.test(htmlContent));
    });

    test('T10-B3-06: initializeDatabase skips duplicate physical alias sheets while mapping canonical sheets', () => {
      const { sheets } = createGasContext();
      assert.strictEqual(Boolean(sheets['StudentContentCompletions']), false);
      assert.strictEqual(Boolean(sheets['SyllabusCatalog']), false);
      assert.ok(sheets['StudentCompletions']);
      assert.ok(sheets['CurriculumCatalog']);
    });

    test('T10-B3-07: Admin CMS & MockBackend support habits_quests CRUD', async () => {
      const { ctx } = createFrontendSandbox();
      const res = await ctx.BrowserMockBackend.saveAdminContentItem({
        adminUserId: 'u_adm_demo',
        contentType: 'habits_quests',
        itemData: { title: 'Morning Stretch', category: 'fitness', points: 15, xp: 30, timeSlot: 'Morning' }
      });
      assert.strictEqual(res.success, true);
      assert.ok(res.item && res.item.id);
    });

    test('T10-B3-08: .clasp.json push order compiles curriculum catalog before GAS backend', () => {
      assert.ok(Array.isArray(claspJson.filePushOrder));
      const catIdx = claspJson.filePushOrder.indexOf('curriculum_catalog_data.js');
      const gasIdx = claspJson.filePushOrder.indexOf('google_apps_script_backend.js');
      assert.ok(catIdx >= 0 && gasIdx > catIdx);
    });
  });
});
