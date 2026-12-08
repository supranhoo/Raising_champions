/**
 * =========================================================================
 * ZOPTRO MILESTONE 3: UNIFIED LOGIN, DEMO MODE & BACKEND PARITY ACCEPTANCE SUITE
 * =========================================================================
 * Black-box acceptance & regression suite derived strictly from SPEC.md and
 * ORIGINAL_REQUEST.md contracts:
 *   1. Initial unauthenticated startup DOM & state
 *   2. Unified login across Student, Parent, and Admin roles (incl. 0-child parent safety & #authModal admin option)
 *   3. Sign-out (logoutUser()) full reset & admin re-lock
 *   4. Explicit Demo User access (enterDemoMode() / #btnExitDemoMode / non-persistence across reload)
 *   5. New Family Registration trigger (#landingBtnFamilyOnboarding -> #modal-family-onboarding)
 *   6. Brand & markup invariants (0px radius, Outfit/Figtree, ZOPTRO palette, single <h1>, unique DOM IDs)
 *   7. 100% google_apps_script_backend.js vs BrowserMockBackend loginUser parity
 * =========================================================================
 */

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');

const testEnvPath = fs.existsSync(path.join(__dirname, './harness/test_env.js'))
  ? path.join(__dirname, './harness/test_env.js')
  : path.join(__dirname, '../../../tests/harness/test_env.js');
const { describe, test, assert, registry } = require(testEnvPath);

const ROOT_DIR = path.resolve(__dirname, '..');
const HTML_PATH = path.join(ROOT_DIR, 'divyank_mission_control_google_apps_script_app.html');
const GAS_PATH = path.join(ROOT_DIR, 'google_apps_script_backend.js');
const CATALOG_PATH = path.join(ROOT_DIR, 'curriculum_catalog_data.js');

const htmlContent = fs.readFileSync(HTML_PATH, 'utf8');
const gasCode = fs.readFileSync(GAS_PATH, 'utf8');
const catalogCode = fs.readFileSync(CATALOG_PATH, 'utf8');

function extractMainScriptAndMarkup(html) {
  const scriptMatches = html.match(/<script[\s\S]*?<\/script>/gi) || [];
  const mainScriptTag = scriptMatches.find(b => b.includes('BrowserMockBackend')) || scriptMatches[scriptMatches.length - 1] || '';
  const scriptSrc = mainScriptTag.replace(/^<script[^>]*>/i, '').replace(/<\/script>$/i, '');
  const mainScriptIndex = html.lastIndexOf(mainScriptTag);
  const htmlMarkup = mainScriptIndex >= 0 ? html.slice(0, mainScriptIndex) : html;
  return { scriptSrc, htmlMarkup };
}

function createMemoryStorage(initialData = {}) {
  const store = new Map(Object.entries(initialData).map(([k, v]) => [String(k), String(v)]));
  return {
    getItem(k) {
      const val = store.get(String(k));
      return val !== undefined ? val : null;
    },
    setItem(k, v) {
      store.set(String(k), String(v));
    },
    removeItem(k) {
      store.delete(String(k));
    },
    clear() {
      store.clear();
    }
  };
}

function createFrontendSandbox(opts = {}) {
  const { scriptSrc, htmlMarkup } = extractMainScriptAndMarkup(htmlContent);
  const els = {};

  function makeEl(id = '', tagName = 'DIV') {
    const classes = new Set();
    return {
      id,
      tagName: tagName.toUpperCase(),
      _innerText: '',
      _innerHTML: '',
      get innerText() {
        return this._innerText || (this._innerHTML ? this._innerHTML.replace(/<[^>]+>/g, '').trim() : '');
      },
      set innerText(v) {
        this._innerText = String(v);
        this._innerHTML = String(v);
      },
      get innerHTML() {
        return this._innerHTML || this._innerText || '';
      },
      set innerHTML(v) {
        this._innerHTML = String(v);
        this._innerText = String(v).replace(/<[^>]+>/g, '').trim();
      },
      value: '',
      checked: false,
      disabled: false,
      style: {},
      children: [],
      attributes: {},
      className: '',
      classList: {
        add(...cs) { cs.forEach(c => { if (c) classes.add(c); }); },
        remove(...cs) { cs.forEach(c => classes.delete(c)); },
        toggle(c, force) {
          if (force === true) classes.add(c);
          else if (force === false) classes.delete(c);
          else if (classes.has(c)) classes.delete(c);
          else classes.add(c);
        },
        contains(c) { return classes.has(c); }
      },
      setAttribute(k, v) { this.attributes[k] = String(v); },
      getAttribute(k) { return this.attributes[k] ?? null; },
      removeAttribute(k) { delete this.attributes[k]; },
      appendChild(c) { this.children.push(c); return c; },
      insertBefore(c) { this.children.unshift(c); return c; },
      remove() {},
      focus() {},
      blur() {},
      select() {},
      scrollIntoView() {},
      addEventListener() {},
      removeEventListener() {},
      querySelectorAll() { return []; },
      querySelector() { return null; },
      getContext() {
        return {
          clearRect() {}, save() {}, restore() {}, translate() {}, rotate() {},
          fillRect() {}, beginPath() {}, arc() {}, fill() {}, stroke() {}
        };
      }
    };
  }

  // Parse all genuine element IDs and their initial classes/tags from HTML markup
  const tagWithIdRegex = /<([a-zA-Z0-9-]+)\b[^>]*\bid=["']([^"']+)["'][^>]*>/g;
  let m;
  while ((m = tagWithIdRegex.exec(htmlMarkup)) !== null) {
    const tagStr = m[0];
    const tagName = m[1];
    const id = m[2];
    const el = makeEl(id, tagName);
    const classMatch = tagStr.match(/\bclass=["']([^"']*)["']/i);
    if (classMatch) {
      el.className = classMatch[1];
      classMatch[1].split(/\s+/).forEach(c => { if (c) el.classList.add(c); });
    }
    els[id] = el;
  }

  // Default select values matching markup defaults
  if (els.pyqpYearSelect && !els.pyqpYearSelect.value) els.pyqpYearSelect.value = '2024';
  if (els.pyqpModeSelect && !els.pyqpModeSelect.value) els.pyqpModeSelect.value = '5';
  if (els.landingLoginRole) els.landingLoginRole.value = '';
  if (els.signInRole) els.signInRole.value = 'student';

  const storage = opts.storage || createMemoryStorage();
  const doc = {
    getElementById: (id) => els[id] || null,
    querySelectorAll: (sel) => {
      if (sel === '.tab-view') {
        return Object.keys(els).filter(k => k.startsWith('view-')).map(k => els[k]);
      }
      if (sel === '.tab-btn') {
        return Object.keys(els).filter(k => k.startsWith('tab-')).map(k => els[k]);
      }
      return [];
    },
    querySelector: (sel) => (sel && sel.startsWith('#') ? (els[sel.slice(1)] || null) : null),
    createElement: (tag) => makeEl('', tag),
    body: makeEl('body', 'BODY'),
    addEventListener() {}
  };

  const win = {
    location: { hash: opts.hash || '' },
    localStorage: storage,
    innerWidth: 1280,
    innerHeight: 800,
    onload: null,
    scrollTo() {},
    addEventListener() {},
    requestAnimationFrame: (cb) => { if (typeof cb === 'function') cb(); return 1; },
    cancelAnimationFrame() {},
    history: {
      replaceState(_s, _t, url) { if (typeof url === 'string' && url.startsWith('#')) win.location.hash = url; },
      pushState(_s, _t, url) { if (typeof url === 'string' && url.startsWith('#')) win.location.hash = url; }
    },
    document: doc,
    AudioContext: function () {
      return {
        currentTime: 0,
        destination: {},
        createOscillator: () => ({ connect() {}, start() {}, stop() {}, frequency: { setValueAtTime() {} }, type: '' }),
        createGain: () => ({ connect() {}, gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} } })
      };
    }
  };
  win.window = win;

  const ctx = {
    window: win,
    document: doc,
    localStorage: storage,
    navigator: { userAgent: 'ZoptroAcceptanceTest' },
    console: opts.quietConsole ? { log() {}, warn() {}, error() {}, info() {} } : console,
    Math, Date, JSON, Object, Array, String, Number, Boolean, RegExp, Promise, Error,
    parseInt, parseFloat, isNaN,
    setTimeout,
    clearTimeout,
    setInterval: () => 1,
    clearInterval: () => {},
    requestAnimationFrame: (cb) => { if (typeof cb === 'function') cb(); return 1; },
    cancelAnimationFrame: () => {},
    _els: els
  };

  vm.createContext(ctx);
  vm.runInContext(
    scriptSrc +
    '; this.BrowserMockBackend = typeof BrowserMockBackend !== "undefined" ? BrowserMockBackend : undefined;' +
    ' this.ZoptroApiClient = typeof ZoptroApiClient !== "undefined" ? ZoptroApiClient : undefined;' +
    ' this.DEFAULT_STUDENT_PROFILES = typeof DEFAULT_STUDENT_PROFILES !== "undefined" ? DEFAULT_STUDENT_PROFILES : undefined;' +
    ' this._eval = function(code) { return eval(code); };',
    ctx
  );

  if (opts.runOnload !== false && typeof ctx.window.onload === 'function') {
    ctx.window.onload();
  } else if (ctx.BrowserMockBackend && typeof ctx.BrowserMockBackend.init === 'function') {
    ctx.BrowserMockBackend.init();
  }

  return { ctx, els, storage, win };
}

function createGasContext(propOverrides = {}) {
  const sheets = {};
  class MockRange {
    constructor(sheet, r, c, nr = 1, nc = 1) {
      this.sheet = sheet;
      this.r = r;
      this.c = c;
      this.nr = nr;
      this.nc = nc;
    }
    setBackground() { return this; }
    setFontColor() { return this; }
    setFontWeight() { return this; }
    setHorizontalAlignment() { return this; }
    setBorder() { return this; }
    setValue(v) {
      this.sheet._ensure(this.r, this.c);
      this.sheet.grid[this.r - 1][this.c - 1] = v;
      return this;
    }
    setValues(vals) {
      vals.forEach((row, i) => row.forEach((v, j) => {
        this.sheet._ensure(this.r + i, this.c + j);
        this.sheet.grid[this.r + i - 1][this.c + j - 1] = v;
      }));
      return this;
    }
    getValues() {
      const out = [];
      for (let i = 0; i < this.nr; i++) {
        const row = [];
        for (let j = 0; j < this.nc; j++) {
          row.push((this.sheet.grid[this.r + i - 1] || [])[this.c + j - 1] ?? '');
        }
        out.push(row);
      }
      return out;
    }
  }
  class MockSheet {
    constructor(name) { this.name = name; this.grid = []; this.frozen = 0; }
    _ensure(r, c) {
      while (this.grid.length < r) this.grid.push([]);
      this.grid.forEach(row => { while (row.length < c) row.push(''); });
    }
    getName() { return this.name; }
    setName(n) { this.name = n; }
    getLastRow() { return this.grid.length; }
    getLastColumn() { return this.grid[0] ? this.grid[0].length : 0; }
    setFrozenRows(n) { this.frozen = n; }
    getRange(r, c, nr = 1, nc = 1) { return new MockRange(this, r, c, nr, nc); }
    appendRow(row) { this.grid.push([...row]); }
    getDataRange() {
      return new MockRange(this, 1, 1, Math.max(1, this.grid.length), Math.max(1, this.getLastColumn()));
    }
  }

  const spreadsheet = {
    getSheetByName: (n) => sheets[n] || null,
    insertSheet: (n) => { const s = new MockSheet(n); sheets[n] = s; return s; },
    getSheets: () => Object.values(sheets)
  };
  const props = Object.assign({}, propOverrides);
  const cacheMap = {};
  const ctx = {
    console, Math, Date, JSON, Object, Array, String, Number, Boolean, RegExp, Error,
    parseInt, parseFloat, isNaN,
    SpreadsheetApp: {
      getActiveSpreadsheet: () => spreadsheet,
      openById: () => spreadsheet,
      BorderStyle: { SOLID: 'SOLID' }
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k) => (k in props ? props[k] : null),
        setProperty: (k, v) => { props[k] = String(v); }
      })
    },
    CacheService: {
      getScriptCache: () => ({
        get: (k) => (k in cacheMap ? cacheMap[k] : null),
        put: (k, v) => { cacheMap[k] = String(v); },
        remove: (k) => { delete cacheMap[k]; }
      })
    },
    LockService: {
      getScriptLock: () => ({
        tryLock: () => true,
        waitLock: () => true,
        releaseLock: () => {}
      })
    },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'SHA_256' },
      Charset: { UTF_8: 'UTF_8' },
      computeDigest: (_alg, val) => Array.from(
        crypto.createHash('sha256').update(String(val), 'utf8').digest(),
        b => (b > 127 ? b - 256 : b)
      ),
      formatDate: (d) => new Date(d).toISOString().slice(0, 10)
    },
    UrlFetchApp: { fetch: () => ({ getResponseCode: () => 200, getContentText: () => '{}' }) },
    MailApp: { sendEmail: () => {} },
    Session: { getActiveUser: () => ({ getEmail: () => 'admin@zoptro.local' }), getScriptTimeZone: () => 'GMT+5:30' }
  };
  vm.createContext(ctx);
  vm.runInContext(catalogCode + '\n' + gasCode, ctx);
  ctx.initializeDatabase();
  return { ctx, sheets, props };
}

async function flushAsync(ms = 35) {
  await new Promise(resolve => setTimeout(resolve, ms));
}

describe('Milestone 3 Acceptance: Focused Unified Login Startup & Explicit Demo Mode', () => {
  // =========================================================================
  // 1. INITIAL UNAUTHENTICATED STARTUP DOM & STATE
  // =========================================================================
  describe('1. Initial Unauthenticated Startup DOM & State', () => {
    test('UL-INIT-01: Static HTML renders #landingLoginContainer/#landingLoginForm and hides #landingPortalShowcase & chrome', () => {
      assert.ok(htmlContent.includes('id="landingLoginContainer"'), '#landingLoginContainer must exist');
      assert.ok(htmlContent.includes('id="landingLoginForm"'), '#landingLoginForm must exist');
      assert.ok(htmlContent.includes('id="landingLoginRole"'), '#landingLoginRole must exist');
      assert.ok(htmlContent.includes('id="landingLoginIdentifier"'), '#landingLoginIdentifier must exist');
      assert.ok(htmlContent.includes('id="landingLoginSecret"'), '#landingLoginSecret must exist');
      assert.ok(htmlContent.includes('id="landingLoginSubmitBtn"'), '#landingLoginSubmitBtn must exist');
      assert.ok(htmlContent.includes('id="landingBtnFamilyOnboarding"'), '#landingBtnFamilyOnboarding must exist');
      assert.ok(htmlContent.includes('id="landingBtnDemoMode"'), '#landingBtnDemoMode must exist');
      assert.ok(htmlContent.includes('id="landingPortalShowcase"'), '#landingPortalShowcase must exist');

      const loginContTag = htmlContent.match(/<[^>]+id="landingLoginContainer"[^>]*>/i);
      assert.ok(loginContTag && !/\bhidden\b/.test(loginContTag[0]), '#landingLoginContainer must NOT be hidden initially');

      const showcaseTag = htmlContent.match(/<[^>]+id="landingPortalShowcase"[^>]*>/i);
      assert.ok(showcaseTag && /\bhidden\b/.test(showcaseTag[0]), '#landingPortalShowcase MUST be hidden initially');

      ['appNav', 'progressStrip', 'roleControl', 'pageIntroBanner', 'btnHeaderFamilyOnboarding'].forEach(id => {
        const tag = htmlContent.match(new RegExp(`<[^>]+id="${id}"[^>]*>`, 'i'));
        assert.ok(tag, `#${id} must exist in markup`);
        assert.ok(/\bhidden\b/.test(tag[0]), `#${id} MUST have hidden class in initial markup`);
      });

      assert.ok(
        /\.hidden\s*\{\s*display\s*:\s*none\s*!important/i.test(htmlContent) &&
        /\.role-control\.hidden[\s\S]*display:\s*none\s*!important/i.test(htmlContent) &&
        /\.progress-strip\.hidden[\s\S]*display:\s*none\s*!important/i.test(htmlContent) &&
        /\.app-nav\.hidden[\s\S]*display:\s*none\s*!important/i.test(htmlContent),
        'CSS must enforce display: none !important for hidden chrome containers'
      );
    });

    test('UL-INIT-02: Unauthenticated window.onload() starts with null user/role, isDemoMode === false, and hidden workspace chrome', () => {
      const { ctx, els } = createFrontendSandbox({ hash: '' });

      assert.strictEqual(ctx._eval('currentUser'), null, 'currentUser must be null on unauthenticated load');
      assert.strictEqual(ctx._eval('currentRole'), null, 'currentRole must be null on unauthenticated load');
      assert.strictEqual(ctx._eval('isDemoMode'), false, 'isDemoMode must be false on unauthenticated load');
      assert.ok(Array.isArray(ctx._eval('linkedChildren')), 'linkedChildren must be an array');
      assert.deepStrictEqual(Array.from(ctx._eval('linkedChildren')), [], 'linkedChildren must be empty on unauthenticated load');
      assert.strictEqual(ctx._eval('activeChildId'), null, 'activeChildId must be null on unauthenticated load');

      assert.strictEqual(els['view-landing'].classList.contains('hidden'), false, '#view-landing must be visible');
      assert.strictEqual(els['landingLoginContainer'].classList.contains('hidden'), false, '#landingLoginContainer must be visible');
      assert.strictEqual(els['landingPortalShowcase'].classList.contains('hidden'), true, '#landingPortalShowcase must be hidden');

      ['appNav', 'progressStrip', 'roleControl', 'pageIntroBanner', 'btnHeaderFamilyOnboarding', 'userBadge', 'authBtn', 'headerChildSelectorContainer', 'tab-admin', 'roleBtnAdmin', 'demoModeBanner'].forEach(id => {
        assert.ok(els[id], `#${id} must exist in DOM`);
        assert.strictEqual(els[id].classList.contains('hidden'), true, `#${id} must be hidden when unauthenticated`);
      });

      assert.notStrictEqual(els['connectionMode'].innerText, 'LOCAL DEMO', '#connectionMode must not display LOCAL DEMO when unauthenticated');
    });

    test('UL-INIT-03: Deep-link #dashboard (and #parentview / #admin) is blocked while unauthenticated', () => {
      const { ctx, els } = createFrontendSandbox({ hash: '#dashboard' });

      assert.strictEqual(ctx._eval('currentUser'), null);
      assert.strictEqual(ctx._eval('isDemoMode'), false);
      assert.strictEqual(els['view-landing'].classList.contains('hidden'), false, '#view-landing must stay visible');
      assert.strictEqual(els['view-dashboard'].classList.contains('hidden'), true, '#view-dashboard must stay hidden');
      assert.strictEqual(els['landingLoginContainer'].classList.contains('hidden'), false, '#landingLoginContainer must stay visible');
      assert.strictEqual(els['appNav'].classList.contains('hidden'), true, '#appNav must stay hidden');

      ctx.switchTab('dashboard');
      assert.strictEqual(els['view-dashboard'].classList.contains('hidden'), true, 'switchTab("dashboard") must be blocked while unauthenticated');
      assert.strictEqual(els['view-landing'].classList.contains('hidden'), false, 'user stays on #view-landing');

      ctx.switchTab('admin');
      assert.strictEqual(els['view-admin'].classList.contains('hidden'), true, 'switchTab("admin") must be blocked while unauthenticated');

      ctx.enterStudentPortal();
      assert.strictEqual(els['view-dashboard'].classList.contains('hidden'), true, 'enterStudentPortal() must not bypass login');
      assert.strictEqual(ctx._eval('currentUser'), null, 'enterStudentPortal() must not auto-create demo user');
    });

    test('UL-INIT-04: ZoptroApiClient.getCommanderData is NOT called during unauthenticated startup', () => {
      const { ctx } = createFrontendSandbox({ runOnload: false, hash: '#dashboard' });
      let getCommanderCalls = 0;
      const origGetCommander = ctx.ZoptroApiClient.getCommanderData;
      ctx.ZoptroApiClient.getCommanderData = function () {
        getCommanderCalls++;
        return origGetCommander.apply(this, arguments);
      };

      ctx.window.onload();
      assert.strictEqual(getCommanderCalls, 0, 'getCommanderData must NOT be called when unauthenticated');
    });

    test('UL-INIT-05: No plaintext credentials or PIN hints exposed in unified login markup or portal cards', () => {
      const loginStart = htmlContent.indexOf('id="landingLoginContainer"');
      const showcaseStart = htmlContent.indexOf('id="landingPortalShowcase"');
      assert.ok(loginStart >= 0 && showcaseStart > loginStart);
      const loginSection = htmlContent.slice(loginStart, showcaseStart);
      ['1234', '4321', '9999', 'admin123', 'adminPass123', 'password123'].forEach(secret => {
        assert.strictEqual(loginSection.includes(secret), false, `Plaintext secret "${secret}" must not appear in login UI`);
      });
      assert.ok(!/Enter Parent Space \(PIN:/i.test(htmlContent), 'Parent card must not expose plaintext PIN');
      assert.ok(!/Administrator Access \(PIN:/i.test(htmlContent), 'Admin card must not expose plaintext PIN');
    });
    test('UL-INIT-06: Legacy unversioned tok_admin_ @20 cached session is cleared on boot to show Login Screen', () => {
      const legacyStorage = createMemoryStorage();
      legacyStorage.setItem('zoptro_auth_session', JSON.stringify({
        token: 'tok_admin_1795000000000',
        user: { id: 'u_adm_demo', role: 'admin', fullName: 'Super Admin' }
      }));
      const { ctx, els } = createFrontendSandbox({ storage: legacyStorage });
      assert.strictEqual(ctx._eval('currentUser'), null, 'Stale @20 admin cache must not auto-authenticate');
      assert.strictEqual(legacyStorage.getItem('zoptro_auth_session'), null, 'Legacy unversioned tok_admin_ cache must be removed');
      assert.strictEqual(els['landingLoginContainer'].classList.contains('hidden'), false, 'Login container must be shown');
      assert.strictEqual(els['roleControl'].classList.contains('hidden'), true, 'Header role pills must stay hidden');
    });
  });

  // =========================================================================
  // 2. UNIFIED LOGIN ACROSS STUDENT, PARENT, AND ADMIN ROLES
  // =========================================================================
  describe('2. Unified Login Across Student, Parent & Admin Roles', () => {
    test('UL-LOGIN-01: Invalid unified login displays #landingLoginError and leaves session null & chrome hidden', async () => {
      const { ctx, els } = createFrontendSandbox();
      els['landingLoginRole'].value = 'student';
      els['landingLoginIdentifier'].value = 'Commander Divyank';
      els['landingLoginSecret'].value = '0000';

      ctx.submitUnifiedLogin();
      await flushAsync();

      assert.strictEqual(ctx._eval('currentUser'), null);
      assert.strictEqual(ctx._eval('isDemoMode'), false);
      assert.strictEqual(els['landingLoginError'].classList.contains('hidden'), false, '#landingLoginError must be shown');
      assert.strictEqual(els['appNav'].classList.contains('hidden'), true, 'chrome must remain hidden on failed login');
      assert.strictEqual(els['progressStrip'].classList.contains('hidden'), true);
      assert.strictEqual(els['roleControl'].classList.contains('hidden'), true);
    });

    test('UL-LOGIN-02: Student unified login scopes workspace & HUD to authenticated student (non-demo)', async () => {
      const { ctx, els } = createFrontendSandbox();

      // Register a real family with a Class 6 student so we verify real user scoping (not demo student)
      const fam = await ctx.BrowserMockBackend.signUpFamilyOnboarding({
        parentData: { fullName: 'Meera Parent', email: 'meera@family.test', password: 'Password123!', pin: '5544' },
        childrenData: [{ fullName: 'Rohan Cadet', gradeClass: 'Class 6', age: 11, pin: '7788' }]
      });
      assert.strictEqual(fam.success, true);
      const rohan = fam.children[0];

      // Seed custom habits and verify stale habits are replaced even if student has 0 habits
      ctx._eval('habitsList = [{ id: "stale_h", title: "Stale Demo Task", points: 99 }];');
      const origGetCmd = ctx.ZoptroApiClient.getCommanderData;
      ctx.ZoptroApiClient.getCommanderData = (payload) => {
        assert.strictEqual(payload.studentId, rohan.id, 'getCommanderData must query authenticated studentId');
        return Promise.resolve({
          success: true,
          profile: { focusCoins: 50, xp: 100, streak: 2, avatar: '🛸' },
          habits: []
        });
      };

      els['landingLoginRole'].value = 'student';
      els['landingLoginIdentifier'].value = 'Rohan Cadet';
      els['landingLoginSecret'].value = '7788';
      ctx.submitUnifiedLogin();
      await flushAsync();
      ctx.ZoptroApiClient.getCommanderData = origGetCmd;

      assert.strictEqual(ctx._eval('isDemoMode'), false, 'Authenticated login must keep isDemoMode === false');
      assert.strictEqual(ctx._eval('currentUser.id'), rohan.id);
      assert.strictEqual(ctx._eval('currentUser.role'), 'student');
      assert.strictEqual(ctx._eval('currentRole'), 'divyank');
      assert.strictEqual(ctx._eval('activeChildId'), rohan.id);
      assert.strictEqual(ctx.getActiveStudentGrade(), 'Class 6', 'Grade must be scoped to authenticated student');
      assert.deepStrictEqual(ctx._eval('habitsList'), [], 'Stale habits must be cleared when student has empty habits array');

      assert.strictEqual(els['appNav'].classList.contains('hidden'), false, '#appNav must be revealed');
      assert.strictEqual(els['progressStrip'].classList.contains('hidden'), false, '#progressStrip must be revealed');
      assert.strictEqual(els['roleControl'].classList.contains('hidden'), false, '#roleControl must be revealed');
      assert.strictEqual(els['userBadge'].classList.contains('hidden'), false, '#userBadge must be revealed');
      assert.strictEqual(els['authBtn'].classList.contains('hidden'), false, '#authBtn must be revealed');
      assert.strictEqual(els['view-dashboard'].classList.contains('hidden'), false, '#view-dashboard must be active');
      assert.strictEqual(els['tab-admin'].classList.contains('hidden'), true, '#tab-admin must remain hidden for student');
      assert.strictEqual(els['roleBtnAdmin'].classList.contains('hidden'), true, '#roleBtnAdmin must remain hidden for student');
      assert.strictEqual(els['headerChildSelectorContainer'].classList.contains('hidden'), true, 'student must not see parent multi-child switcher');
    });

    test('UL-LOGIN-03: Parent unified login with 0 children safely handles empty roster without demo profile leakage', async () => {
      const { ctx, els } = createFrontendSandbox();

      const reg = await ctx.BrowserMockBackend.signUpParent({
        fullName: 'Solo Parent',
        email: 'solo.parent@zoptro.test',
        pin: '4455',
        password: 'SoloPass123'
      });
      assert.strictEqual(reg.success, true);

      els['landingLoginRole'].value = 'parent';
      els['landingLoginIdentifier'].value = 'solo.parent@zoptro.test';
      els['landingLoginSecret'].value = 'SoloPass123';
      ctx.submitUnifiedLogin();
      await flushAsync(60);

      assert.strictEqual(ctx._eval('isDemoMode'), false);
      assert.strictEqual(ctx._eval('currentUser.role'), 'parent');
      assert.strictEqual(ctx._eval('currentRole'), 'parent');
      assert.strictEqual(els['view-parentview'].classList.contains('hidden'), false, '#view-parentview must be active');
      assert.strictEqual(els['appNav'].classList.contains('hidden'), false);
      assert.strictEqual(els['headerChildSelectorContainer'].classList.contains('hidden'), false);
      assert.strictEqual(els['tab-admin'].classList.contains('hidden'), true, '#tab-admin must remain hidden for parent');
      assert.strictEqual(els['roleBtnAdmin'].classList.contains('hidden'), true);
      assert.ok(els['userBadgePairing'].innerText.includes(reg.pairingCode), 'Parent pairing code must display in badge');

      // Critical 0-children safety check: NO demo student leakage!
      const children = ctx._eval('linkedChildren');
      assert.strictEqual(children.length, 0, '0-child parent must have empty linkedChildren (no demo fallback)');
      assert.strictEqual(ctx._eval('activeChildId'), null, 'activeChildId must be null when 0 children linked');
      assert.ok(!JSON.stringify(children).includes('u_stu_demo'), 'Demo student must never leak into 0-child parent');
      assert.ok(!JSON.stringify(children).includes('Commander Divyank'), 'Demo student name must never leak');
      assert.strictEqual(els['activeChildNameLabel'].innerText, 'No Child Linked');
      assert.strictEqual(els['parentObservedCoins'].innerText, '0');

      // Attempting to switch to student preview with 0 children must NOT load DEFAULT_STUDENT_PROFILES
      ctx.activateStudentRole();
      assert.strictEqual(ctx._eval('linkedChildren').length, 0, 'activateStudentRole must not inject demo children for 0-child parent');
      assert.strictEqual(ctx._eval('currentRole'), 'parent', 'Parent with 0 children stays in Parent role');
    });

    test('UL-LOGIN-04: Admin unified login unlocks #view-admin and Admin workspace controls', async () => {
      const { ctx, els } = createFrontendSandbox();

      els['landingLoginRole'].value = 'admin';
      els['landingLoginIdentifier'].value = 'admin@zoptro.local';
      els['landingLoginSecret'].value = 'adminPass123';
      ctx.submitUnifiedLogin();
      await flushAsync();

      assert.strictEqual(ctx._eval('isDemoMode'), false);
      assert.strictEqual(ctx._eval('currentUser.role'), 'admin');
      assert.strictEqual(ctx._eval('currentRole'), 'admin');
      assert.strictEqual(els['appNav'].classList.contains('hidden'), false);
      assert.strictEqual(els['tab-admin'].classList.contains('hidden'), false, '#tab-admin must be visible for admin');
      assert.strictEqual(els['roleBtnAdmin'].classList.contains('hidden'), false, '#roleBtnAdmin must be visible for admin');
      assert.strictEqual(els['view-admin'].classList.contains('hidden'), false, '#view-admin must be active');
      assert.strictEqual(els['adminAuthorizedContainer'].classList.contains('hidden'), false, 'Admin CMS must be unlocked');
      assert.strictEqual(els['adminUnauthorizedCard'].classList.contains('hidden'), true);
    });

    test('UL-LOGIN-05: Unified login auto-detect (empty role) authenticates Student, Parent, and Admin', async () => {
      for (const creds of [
        { identifier: 'Commander Divyank', secret: '1234', expectedRole: 'student', expectedUiRole: 'divyank' },
        { identifier: 'rajesh@zoptro.local', secret: 'password123', expectedRole: 'parent', expectedUiRole: 'parent' },
        { identifier: 'admin@zoptro.local', secret: '9999', expectedRole: 'admin', expectedUiRole: 'admin' }
      ]) {
        const { ctx, els } = createFrontendSandbox();
        els['landingLoginRole'].value = '';
        els['landingLoginIdentifier'].value = creds.identifier;
        els['landingLoginSecret'].value = creds.secret;
        ctx.submitUnifiedLogin();
        await flushAsync();

        assert.strictEqual(ctx._eval('currentUser.role'), creds.expectedRole, `Auto-detect failed for ${creds.identifier}`);
        assert.strictEqual(ctx._eval('currentRole'), creds.expectedUiRole);
        assert.strictEqual(ctx._eval('isDemoMode'), false);
      }
    });

    test('UL-LOGIN-06: #authModal includes Admin role option, hides student picker for parent/admin, and clears Demo Mode on sign-in', async () => {
      assert.ok(/<select[^>]*id="signInRole"[\s\S]*?<option[^>]*value="admin"/i.test(htmlContent), '#signInRole must include admin option');

      const { ctx, els } = createFrontendSandbox();
      ctx.enterDemoMode();
      assert.strictEqual(ctx._eval('isDemoMode'), true);

      els['signInRole'].value = 'admin';
      ctx.toggleSignInRoleView();
      assert.strictEqual(els['studentProfilePickerSection'].classList.contains('hidden'), true, 'Student picker must be hidden for admin role');

      els['signInIdentifier'].value = 'admin@zoptro.local';
      els['signInSecret'].value = '9999';
      ctx.submitSignIn();
      await flushAsync();

      assert.strictEqual(ctx._eval('isDemoMode'), false, 'Signing in via #authModal must exit Demo Mode');
      assert.strictEqual(ctx._eval('currentUser.role'), 'admin');
      assert.strictEqual(els['demoModeBanner'].classList.contains('hidden'), true, '#demoModeBanner must be hidden after real sign-in');
    });

    test('UL-LOGIN-07: Transitioning from Demo Mode via #authModal real student/parent sign-in must NOT leak demo linkedChildren into session or Parent HQ', async () => {
      const sharedStorage = createMemoryStorage();
      const { ctx, els } = createFrontendSandbox({ storage: sharedStorage });

      const fam = await ctx.BrowserMockBackend.signUpFamilyOnboarding({
        parentData: { fullName: 'Neha Parent', email: 'neha@family.test', password: 'Password123!', pin: '5544' },
        childrenData: [{ fullName: 'Aarav Cadet', gradeClass: 'Class 6', age: 11, pin: '7788' }]
      });
      assert.strictEqual(fam.success, true);
      const aarav = fam.children[0];

      const zeroParent = await ctx.BrowserMockBackend.signUpParent({
        fullName: 'Solo Transition Parent',
        email: 'solo.transition@zoptro.test',
        pin: '6677',
        password: 'SoloPassword123'
      });
      assert.strictEqual(zeroParent.success, true);

      // 1) Demo Mode -> #authModal real student sign-in -> check stored linkedChildren & reload
      ctx.enterDemoMode();
      await flushAsync();
      assert.strictEqual(ctx._eval('linkedChildren').some(c => c.id === 'u_stu_demo'), true, 'Demo mode starts with demo children');

      els['signInRole'].value = 'student';
      els['signInIdentifier'].value = aarav.fullName;
      els['signInSecret'].value = '7788';
      ctx.submitSignIn();
      await flushAsync();

      const storedStudentSession = JSON.parse(sharedStorage.getItem('zoptro_auth_session') || '{}');
      const storedDemoKids = (storedStudentSession.linkedChildren || []).filter(c => c.id === 'u_stu_demo' || c.id === 'u_stu_priya');
      assert.strictEqual(storedDemoKids.length, 0, 'Saved student session must not retain demo linkedChildren');

      const reloadedStudent = createFrontendSandbox({ storage: sharedStorage });
      await flushAsync();
      assert.strictEqual(reloadedStudent.ctx._eval('currentUser.id'), aarav.id);
      assert.strictEqual(
        reloadedStudent.ctx._eval('linkedChildren').some(c => c.id === 'u_stu_demo' || c.id === 'u_stu_priya'),
        false,
        'Reloaded real student session must not contain demo linkedChildren'
      );

      // 2) Demo Mode -> #authModal real 0-child parent sign-in -> no demo children flashed before async fetch resolves
      reloadedStudent.ctx.logoutUser();
      reloadedStudent.ctx.enterDemoMode();
      await flushAsync();

      let resolveChildrenFetch;
      const origGetChildren = reloadedStudent.ctx.ZoptroApiClient.getLinkedChildren;
      reloadedStudent.ctx.ZoptroApiClient.getLinkedChildren = () => new Promise(resolve => { resolveChildrenFetch = resolve; });

      reloadedStudent.els['signInRole'].value = 'parent';
      reloadedStudent.els['signInIdentifier'].value = 'solo.transition@zoptro.test';
      reloadedStudent.els['signInSecret'].value = 'SoloPassword123';
      reloadedStudent.ctx.submitSignIn();
      await flushAsync();

      assert.strictEqual(reloadedStudent.ctx._eval('linkedChildren').length, 0, '0-child parent must not inherit demo linkedChildren before fetchParentHQData resolves');
      assert.strictEqual(reloadedStudent.ctx._eval('activeChildId'), null, '0-child parent activeChildId must be null');
      const storedParentSession = JSON.parse(sharedStorage.getItem('zoptro_auth_session') || '{}');
      assert.strictEqual((storedParentSession.linkedChildren || []).length, 0, 'Saved 0-child parent session must not contain demo linkedChildren');

      reloadedStudent.ctx.ZoptroApiClient.getLinkedChildren = origGetChildren;
      if (resolveChildrenFetch) resolveChildrenFetch({ success: true, children: [] });
      await flushAsync();
    });
    test('UL-INIT-06: Legacy unversioned tok_admin_ @20 cached session is cleared on boot to show Login Screen', () => {
      const legacyStorage = createMemoryStorage();
      legacyStorage.setItem('zoptro_auth_session', JSON.stringify({
        token: 'tok_admin_1795000000000',
        user: { id: 'u_adm_demo', role: 'admin', fullName: 'Super Admin' }
      }));
      const { ctx, els } = createFrontendSandbox({ storage: legacyStorage });
      assert.strictEqual(ctx._eval('currentUser'), null, 'Stale @20 admin cache must not auto-authenticate');
      assert.strictEqual(legacyStorage.getItem('zoptro_auth_session'), null, 'Legacy unversioned tok_admin_ cache must be removed');
      assert.strictEqual(els['landingLoginContainer'].classList.contains('hidden'), false, 'Login container must be shown');
      assert.strictEqual(els['roleControl'].classList.contains('hidden'), true, 'Header role pills must stay hidden');
    });
  });

  // =========================================================================
  // 3. SIGN-OUT (logoutUser()) RESET & SECURITY
  // =========================================================================
  describe('3. Sign-Out (logoutUser()) Reset & Security', () => {
    test('UL-LOGOUT-01: logoutUser() returns to clean unauthenticated login view, clears habits & session, and re-locks admin view', async () => {
      const { ctx, els, storage } = createFrontendSandbox();

      // Log in as Admin first so admin container is unlocked and session is stored
      els['landingLoginRole'].value = 'admin';
      els['landingLoginIdentifier'].value = 'admin@zoptro.local';
      els['landingLoginSecret'].value = 'adminPass123';
      ctx.submitUnifiedLogin();
      await flushAsync();
      assert.strictEqual(els['adminAuthorizedContainer'].classList.contains('hidden'), false);
      assert.ok(storage.getItem('zoptro_auth_session'), 'Session must exist before logout');

      // Populate habitsList to ensure logout clears it
      ctx._eval('habitsList = [{ id: "h_test", title: "Test Habit", points: 10 }];');

      ctx.logoutUser();

      assert.strictEqual(storage.getItem('zoptro_auth_session'), null, 'Auth session must be removed from localStorage');
      assert.strictEqual(ctx._eval('currentUser'), null, 'currentUser must be null after sign-out');
      assert.strictEqual(ctx._eval('currentRole'), null, 'currentRole must be null after sign-out');
      assert.strictEqual(ctx._eval('isDemoMode'), false, 'isDemoMode must be false after sign-out');
      assert.ok(Array.isArray(ctx._eval('linkedChildren')), 'linkedChildren must be an array');
      assert.deepStrictEqual(Array.from(ctx._eval('linkedChildren')), [], 'linkedChildren must be cleared');
      assert.strictEqual(ctx._eval('activeChildId'), null, 'activeChildId must be null');
      assert.ok(Array.isArray(ctx._eval('habitsList')), 'habitsList must be an array');
      assert.deepStrictEqual(Array.from(ctx._eval('habitsList')), [], 'habitsList must be cleared on sign-out');
      assert.strictEqual(ctx._eval('focusCoins'), 0);
      assert.strictEqual(ctx._eval('commanderXP'), 0);
      assert.strictEqual(ctx._eval('currentStreak'), 0);

      assert.strictEqual(els['view-landing'].classList.contains('hidden'), false, '#view-landing must be active');
      assert.strictEqual(els['landingLoginContainer'].classList.contains('hidden'), false, '#landingLoginContainer must be visible');
      assert.strictEqual(els['landingPortalShowcase'].classList.contains('hidden'), true, '#landingPortalShowcase must be hidden');
      assert.strictEqual(els['demoModeBanner'].classList.contains('hidden'), true, '#demoModeBanner must be hidden');

      ['appNav', 'progressStrip', 'roleControl', 'userBadge', 'authBtn', 'headerChildSelectorContainer', 'tab-admin', 'roleBtnAdmin'].forEach(id => {
        assert.strictEqual(els[id].classList.contains('hidden'), true, `#${id} must be hidden after sign-out`);
      });

      // Admin CMS must be re-locked
      assert.strictEqual(els['adminAuthorizedContainer'].classList.contains('hidden'), true, '#adminAuthorizedContainer must be re-locked on sign-out');
      assert.strictEqual(els['adminUnauthorizedCard'].classList.contains('hidden'), false, '#adminUnauthorizedCard must be shown');

      // Further navigation must remain blocked
      ctx.switchTab('admin');
      assert.strictEqual(els['view-admin'].classList.contains('hidden'), true, 'Post-logout switchTab("admin") must be blocked');
      ctx.switchTab('dashboard');
      assert.strictEqual(els['view-dashboard'].classList.contains('hidden'), true, 'Post-logout switchTab("dashboard") must be blocked');
    });
    test('UL-INIT-06: Legacy unversioned tok_admin_ @20 cached session is cleared on boot to show Login Screen', () => {
      const legacyStorage = createMemoryStorage();
      legacyStorage.setItem('zoptro_auth_session', JSON.stringify({
        token: 'tok_admin_1795000000000',
        user: { id: 'u_adm_demo', role: 'admin', fullName: 'Super Admin' }
      }));
      const { ctx, els } = createFrontendSandbox({ storage: legacyStorage });
      assert.strictEqual(ctx._eval('currentUser'), null, 'Stale @20 admin cache must not auto-authenticate');
      assert.strictEqual(legacyStorage.getItem('zoptro_auth_session'), null, 'Legacy unversioned tok_admin_ cache must be removed');
      assert.strictEqual(els['landingLoginContainer'].classList.contains('hidden'), false, 'Login container must be shown');
      assert.strictEqual(els['roleControl'].classList.contains('hidden'), true, 'Header role pills must stay hidden');
    });
  });

  // =========================================================================
  // 4. EXPLICIT DEMO USER ACCESS & NON-PERSISTENCE
  // =========================================================================
  describe('4. Explicit Demo User Access & Non-Persistence', () => {
    test('UL-DEMO-01: enterDemoMode() activates demo state, shows #landingPortalShowcase + #demoModeBanner, and allows portal exploration', async () => {
      const { ctx, els } = createFrontendSandbox();

      ctx.enterDemoMode();
      await flushAsync();

      assert.strictEqual(ctx._eval('isDemoMode'), true, 'isDemoMode must be true');
      assert.ok(ctx._eval('currentUser') && ctx._eval('currentUser.isDemo') === true, 'currentUser must be marked isDemo');
      assert.strictEqual(ctx._eval('currentRole'), 'divyank');

      assert.strictEqual(els['landingLoginContainer'].classList.contains('hidden'), true, 'Login card hidden in Demo Mode');
      assert.strictEqual(els['landingPortalShowcase'].classList.contains('hidden'), false, '#landingPortalShowcase must be visible in Demo Mode');
      assert.strictEqual(els['demoModeBanner'].classList.contains('hidden'), false, '#demoModeBanner must be visible in Demo Mode');
      assert.ok(els['btnExitDemoMode'], '#btnExitDemoMode must exist');

      ['appNav', 'progressStrip', 'roleControl', 'userBadge', 'authBtn'].forEach(id => {
        assert.strictEqual(els[id].classList.contains('hidden'), false, `#${id} must be visible in Demo Mode`);
      });

      // Explore Student portal
      ctx.enterStudentPortal();
      assert.strictEqual(els['view-dashboard'].classList.contains('hidden'), false, 'Demo user can enter Student dashboard');

      // Explore Parent portal via PIN challenge
      ctx.returnToLanding();
      ctx.enterParentPortal();
      assert.strictEqual(els['parentPinModal'].classList.contains('hidden'), false);
      els['parentSwitchPin'].value = '1234';
      ctx.verifyParentPinChallenge();
      await flushAsync();
      assert.strictEqual(els['view-parentview'].classList.contains('hidden'), false, 'Demo user can unlock Parent view');
      assert.strictEqual(ctx._eval('isDemoMode'), true, 'Demo mode remains ephemeral during PIN elevation');

      // Explore Admin portal via PIN challenge
      ctx.openAdminPinPrompt();
      assert.strictEqual(els['adminPinModal'].classList.contains('hidden'), false);
      els['adminSwitchPin'].value = '9999';
      ctx.verifyAdminPinChallenge();
      await flushAsync();
      assert.strictEqual(els['view-admin'].classList.contains('hidden'), false, 'Demo user can unlock Admin view');
      assert.strictEqual(ctx._eval('isDemoMode'), true, 'Admin elevation from Demo Mode stays in ephemeral Demo Mode');
    });

    test('UL-DEMO-02: Demo session does NOT persist across page reload, and #btnExitDemoMode / logoutUser() exits cleanly', async () => {
      const sharedStorage = createMemoryStorage();
      const firstBoot = createFrontendSandbox({ storage: sharedStorage });

      firstBoot.ctx.enterDemoMode();
      await flushAsync();
      assert.strictEqual(firstBoot.ctx._eval('isDemoMode'), true);
      assert.strictEqual(sharedStorage.getItem('zoptro_auth_session'), null, 'enterDemoMode() must not write zoptro_auth_session to localStorage');

      // Even after Parent PIN elevation in demo mode, session must remain ephemeral
      firstBoot.ctx.enterParentPortal();
      firstBoot.els['parentSwitchPin'].value = '1234';
      firstBoot.ctx.verifyParentPinChallenge();
      await flushAsync();
      assert.strictEqual(sharedStorage.getItem('zoptro_auth_session'), null, 'Demo PIN elevation must not persist permanent auth session');

      // Simulate page reload with same storage
      const reloaded = createFrontendSandbox({ storage: sharedStorage });
      assert.strictEqual(reloaded.ctx._eval('isDemoMode'), false, 'Reload after demo mode must start with isDemoMode === false');
      assert.strictEqual(reloaded.ctx._eval('currentUser'), null, 'Reload after demo mode must start unauthenticated');
      assert.strictEqual(reloaded.els['landingLoginContainer'].classList.contains('hidden'), false);
      assert.strictEqual(reloaded.els['landingPortalShowcase'].classList.contains('hidden'), true);

      // Verify #btnExitDemoMode wired to logoutUser() cleanly exits back to login
      assert.ok(/<button[^>]*id="btnExitDemoMode"[^>]*onclick="logoutUser\(\)"/i.test(htmlContent), '#btnExitDemoMode must invoke logoutUser()');
      reloaded.ctx.enterDemoMode();
      await flushAsync();
      assert.strictEqual(reloaded.ctx._eval('isDemoMode'), true);
      reloaded.ctx.logoutUser();
      assert.strictEqual(reloaded.ctx._eval('isDemoMode'), false);
      assert.strictEqual(reloaded.ctx._eval('currentUser'), null);
      assert.strictEqual(reloaded.els['landingLoginContainer'].classList.contains('hidden'), false);
      assert.strictEqual(reloaded.els['landingPortalShowcase'].classList.contains('hidden'), true);
      assert.strictEqual(reloaded.els['demoModeBanner'].classList.contains('hidden'), true);
    });
    test('UL-INIT-06: Legacy unversioned tok_admin_ @20 cached session is cleared on boot to show Login Screen', () => {
      const legacyStorage = createMemoryStorage();
      legacyStorage.setItem('zoptro_auth_session', JSON.stringify({
        token: 'tok_admin_1795000000000',
        user: { id: 'u_adm_demo', role: 'admin', fullName: 'Super Admin' }
      }));
      const { ctx, els } = createFrontendSandbox({ storage: legacyStorage });
      assert.strictEqual(ctx._eval('currentUser'), null, 'Stale @20 admin cache must not auto-authenticate');
      assert.strictEqual(legacyStorage.getItem('zoptro_auth_session'), null, 'Legacy unversioned tok_admin_ cache must be removed');
      assert.strictEqual(els['landingLoginContainer'].classList.contains('hidden'), false, 'Login container must be shown');
      assert.strictEqual(els['roleControl'].classList.contains('hidden'), true, 'Header role pills must stay hidden');
    });
  });

  // =========================================================================
  // 5. NEW FAMILY REGISTRATION TRIGGER
  // =========================================================================
  describe('5. New Family Registration Trigger', () => {
    test('UL-ONBOARD-01: #landingBtnFamilyOnboarding opens #modal-family-onboarding', () => {
      assert.ok(/id="landingBtnFamilyOnboarding"[^>]*onclick="openFamilyOnboardingModal\(\)"|onclick="openFamilyOnboardingModal\(\)"[^>]*id="landingBtnFamilyOnboarding"/i.test(htmlContent),
        '#landingBtnFamilyOnboarding must invoke openFamilyOnboardingModal()');

      const { ctx, els } = createFrontendSandbox();
      assert.strictEqual(els['modal-family-onboarding'].classList.contains('hidden'), true, 'Onboarding modal starts hidden');
      ctx.openFamilyOnboardingModal();
      assert.strictEqual(els['modal-family-onboarding'].classList.contains('hidden'), false, '#modal-family-onboarding must open');
    });
    test('UL-INIT-06: Legacy unversioned tok_admin_ @20 cached session is cleared on boot to show Login Screen', () => {
      const legacyStorage = createMemoryStorage();
      legacyStorage.setItem('zoptro_auth_session', JSON.stringify({
        token: 'tok_admin_1795000000000',
        user: { id: 'u_adm_demo', role: 'admin', fullName: 'Super Admin' }
      }));
      const { ctx, els } = createFrontendSandbox({ storage: legacyStorage });
      assert.strictEqual(ctx._eval('currentUser'), null, 'Stale @20 admin cache must not auto-authenticate');
      assert.strictEqual(legacyStorage.getItem('zoptro_auth_session'), null, 'Legacy unversioned tok_admin_ cache must be removed');
      assert.strictEqual(els['landingLoginContainer'].classList.contains('hidden'), false, 'Login container must be shown');
      assert.strictEqual(els['roleControl'].classList.contains('hidden'), true, 'Header role pills must stay hidden');
    });
  });

  // =========================================================================
  // 6. BRAND & MARKUP INVARIANTS
  // =========================================================================
  describe('6. Brand & Markup Invariants', () => {
    test('UL-BRAND-01: Strict 0px border-radius, Outfit/Figtree fonts, ZOPTRO palette, zero cyber gradients/glows', () => {
      assert.ok(/\*\s*\{[^}]*border-radius:\s*0px\s*!important/i.test(htmlContent), 'Global * { border-radius: 0px !important; } required');
      assert.strictEqual(htmlContent.match(/\brounded-(sm|md|lg|xl|2xl|3xl|full)\b/g), null, 'No non-none rounded classes allowed');
      assert.strictEqual(htmlContent.match(/\bclass="[^"]*\brounded\b(?!-none)[^"]*"/g), null, 'No standalone rounded class allowed');

      assert.ok(/family=Outfit/i.test(htmlContent) && /Outfit/.test(htmlContent), 'Outfit font must be imported/configured');
      assert.ok(/family=Figtree/i.test(htmlContent) && /Figtree/.test(htmlContent), 'Figtree font must be imported/configured');

      ['#09293D', '#F4F2EA', '#666D57', '#F65800', '#1C5682', '#D9E6EB', '#DED9D3', '#F9F8F3', '#D80707', '#7FBF19'].forEach(token => {
        assert.ok(htmlContent.toUpperCase().includes(token), `ZOPTRO palette token ${token} must be present`);
      });

      assert.strictEqual((htmlContent.match(/\bbg-gradient-[a-z0-9-]+\b/gi) || []).length, 0, 'Zero cyber gradients allowed');
      assert.strictEqual((htmlContent.match(/\bglow-(cyan|neon|gold)\b/gi) || []).length, 0, 'Zero neon glows allowed');
    });

    test('UL-BRAND-02: Single <h1> invariant, zero duplicate DOM IDs, and 100% getElementById resolution', () => {
      const { scriptSrc, htmlMarkup } = extractMainScriptAndMarkup(htmlContent);

      const h1Matches = htmlMarkup.match(/<h1\b/gi) || [];
      assert.strictEqual(h1Matches.length, 1, `Expected exactly 1 <h1> in document, found ${h1Matches.length}`);
      assert.ok(/<h2\b[^>]*id="landingLoginTitle"/i.test(htmlMarkup), '#landingLoginTitle must be an <h2> element');

      const seenIds = new Map();
      const idRegex = /\bid=["']([^"']+)["']/g;
      let match;
      while ((match = idRegex.exec(htmlMarkup)) !== null) {
        const id = match[1];
        seenIds.set(id, (seenIds.get(id) || 0) + 1);
      }
      const duplicates = [...seenIds.entries()].filter(([, count]) => count > 1).map(([id, count]) => `${id}(x${count})`);
      assert.strictEqual(duplicates.length, 0, `Duplicate DOM IDs found: ${duplicates.join(', ')}`);

      const scriptIds = [...scriptSrc.matchAll(/document\.getElementById\(\s*['"]([^'"]+)['"]\s*\)/g)].map(m => m[1]);
      const missing = [...new Set(scriptIds.filter(id => !seenIds.has(id)))];
      assert.strictEqual(missing.length, 0, `Missing HTML IDs referenced in script: ${missing.join(', ')}`);
    });
    test('UL-INIT-06: Legacy unversioned tok_admin_ @20 cached session is cleared on boot to show Login Screen', () => {
      const legacyStorage = createMemoryStorage();
      legacyStorage.setItem('zoptro_auth_session', JSON.stringify({
        token: 'tok_admin_1795000000000',
        user: { id: 'u_adm_demo', role: 'admin', fullName: 'Super Admin' }
      }));
      const { ctx, els } = createFrontendSandbox({ storage: legacyStorage });
      assert.strictEqual(ctx._eval('currentUser'), null, 'Stale @20 admin cache must not auto-authenticate');
      assert.strictEqual(legacyStorage.getItem('zoptro_auth_session'), null, 'Legacy unversioned tok_admin_ cache must be removed');
      assert.strictEqual(els['landingLoginContainer'].classList.contains('hidden'), false, 'Login container must be shown');
      assert.strictEqual(els['roleControl'].classList.contains('hidden'), true, 'Header role pills must stay hidden');
    });
  });

  // =========================================================================
  // 7. 100% GAS BACKEND vs BrowserMockBackend loginUser PARITY
  // =========================================================================
  describe('7. GAS Backend vs BrowserMockBackend loginUser Parity', () => {
    function assertAuthParity(gasRes, mockRes, label) {
      assert.strictEqual(Boolean(gasRes && gasRes.success), Boolean(mockRes && mockRes.success), `${label}: success mismatch (GAS=${JSON.stringify(gasRes)}, Mock=${JSON.stringify(mockRes)})`);
      if (gasRes && gasRes.success) {
        assert.ok(gasRes.token && mockRes.token, `${label}: both must issue session token`);
        assert.strictEqual(gasRes.user.id, mockRes.user.id, `${label}: user.id mismatch`);
        assert.strictEqual(gasRes.user.role, mockRes.user.role, `${label}: user.role mismatch`);
        assert.strictEqual(gasRes.user.fullName, mockRes.user.fullName, `${label}: user.fullName mismatch`);
        assert.strictEqual(gasRes.user.pinHash, undefined, `${label}: GAS must sanitize pinHash`);
        assert.strictEqual(gasRes.user.passwordHash, undefined, `${label}: GAS must sanitize passwordHash`);
        assert.strictEqual(mockRes.user.pinHash, undefined, `${label}: Mock must sanitize pinHash`);
        assert.strictEqual(mockRes.user.passwordHash, undefined, `${label}: Mock must sanitize passwordHash`);
      } else {
        assert.strictEqual(gasRes.error, mockRes.error, `${label}: error code mismatch (GAS=${gasRes && gasRes.error}, Mock=${mockRes && mockRes.error})`);
      }
    }

    test('UL-PARITY-01: Student, Parent, and Admin loginUser (explicit role & auto-detect) match 100%', () => {
      const { ctx: gas } = createGasContext();
      const { ctx: fe } = createFrontendSandbox({ runOnload: false });
      const mock = fe.BrowserMockBackend;

      const cases = [
        // Student
        { label: 'student-name-pin-1234', payload: { identifier: 'Commander Divyank', pinOrPassword: '1234', role: 'student' } },
        { label: 'student-name-pin-4321', payload: { identifier: 'Commander Divyank', pinOrPassword: '4321', role: 'student' } },
        { label: 'student-id-autodetect', payload: { identifier: 'u_stu_demo', pinOrPassword: '4321', role: '' } },
        { label: 'student-wrong-pin', payload: { identifier: 'Commander Divyank', pinOrPassword: '9999', role: 'student' } },
        { label: 'student-role-mismatch', payload: { identifier: 'Commander Divyank', pinOrPassword: '1234', role: 'parent' } },
        // Parent
        { label: 'parent-email-case-insensitive-pw', payload: { identifier: 'RAJESH@ZOPTRO.LOCAL', pinOrPassword: 'password123', role: 'parent' } },
        { label: 'parent-name-pin', payload: { identifier: 'colonel rajesh', pinOrPassword: '1234', role: 'parent' } },
        { label: 'parent-id-autodetect', payload: { identifier: 'u_par_demo', pinOrPassword: '1234', role: '' } },
        { label: 'parent-wrong-pw', payload: { identifier: 'rajesh@zoptro.local', pinOrPassword: 'wrongpw', role: 'parent' } },
        { label: 'parent-role-mismatch', payload: { identifier: 'rajesh@zoptro.local', pinOrPassword: 'password123', role: 'student' } },
        // Admin
        { label: 'admin-email-pin-9999', payload: { identifier: 'admin@zoptro.local', pinOrPassword: '9999', role: 'admin' } },
        { label: 'admin-email-adminPass123', payload: { identifier: 'admin@zoptro.local', pinOrPassword: 'adminPass123', role: 'admin' } },
        { label: 'admin-email-admin123', payload: { identifier: 'admin@zoptro.local', pinOrPassword: 'admin123', role: 'admin' } },
        { label: 'admin-id-autodetect', payload: { identifier: 'u_adm_demo', pinOrPassword: '9999', role: '' } },
        { label: 'admin-name-autodetect', payload: { identifier: 'Super Admin', pinOrPassword: 'adminPass123', role: '' } },
        { label: 'admin-wrong-pw', payload: { identifier: 'admin@zoptro.local', pinOrPassword: 'badpass', role: 'admin' } },
        { label: 'admin-role-mismatch', payload: { identifier: 'admin@zoptro.local', pinOrPassword: '9999', role: 'student' } },
        // Missing / Unknown
        { label: 'missing-identifier', payload: { identifier: '', pinOrPassword: '1234', role: 'student' } },
        { label: 'missing-secret', payload: { identifier: 'rajesh@zoptro.local', pinOrPassword: '', role: 'parent' } },
        { label: 'unknown-user', payload: { identifier: 'ghost@zoptro.local', pinOrPassword: '1234', role: '' } }
      ];

      cases.forEach(({ label, payload }) => {
        const gasRes = gas.loginUser(payload);
        const mockRes = mock.loginUser(payload);
        assertAuthParity(gasRes, mockRes, label);
      });
    });

    test('UL-PARITY-02: GAS on-demand admin provisioning works even when u_adm_demo row was absent from Users sheet', () => {
      const { ctx: gas, sheets } = createGasContext();
      // Remove admin row from Users sheet to simulate a sheet initialized without admin
      const usersGrid = sheets.Users.grid;
      sheets.Users.grid = usersGrid.filter((row, idx) => idx === 0 || row[0] !== 'u_adm_demo');

      const resByIdAuto = gas.loginUser({ identifier: 'u_adm_demo', pinOrPassword: 'adminPass123', role: '' });
      assert.strictEqual(resByIdAuto.success, true, 'GAS loginUser must provision u_adm_demo on demand for u_adm_demo auto-detect');
      assert.strictEqual(resByIdAuto.user.role, 'admin');

      const { ctx: fe } = createFrontendSandbox({ runOnload: false });
      const mockRes = fe.BrowserMockBackend.loginUser({ identifier: 'u_adm_demo', pinOrPassword: 'adminPass123', role: '' });
      assertAuthParity(resByIdAuto, mockRes, 'on-demand-admin-autodetect');
    });

    test('UL-PARITY-03: GAS ADMIN_PIN ScriptProperty override accepts custom PIN and rejects seeded defaults', () => {
      const { ctx: gas } = createGasContext({ ADMIN_PIN: '778899' });

      ['9999', 'admin123', 'adminPass123'].forEach(defaultCred => {
        const denied = gas.loginUser({ identifier: 'admin@zoptro.local', pinOrPassword: defaultCred, role: 'admin' });
        assert.strictEqual(denied.success, false, `Default admin credential "${defaultCred}" must be rejected when ADMIN_PIN is set`);
      });

      const ok = gas.loginUser({ identifier: 'admin@zoptro.local', pinOrPassword: '778899', role: 'admin' });
      assert.strictEqual(ok.success, true, 'Custom ADMIN_PIN must authenticate admin via loginUser');
      assert.strictEqual(ok.user.id, 'u_adm_demo');
      assert.strictEqual(ok.user.role, 'admin');
    });

    test('UL-PARITY-04: u_stu_demo PIN-change via updateStudentSecurity revokes BOTH 1234 and 4321 in both GAS and BrowserMockBackend', () => {
      const { ctx: gas } = createGasContext();
      const { ctx: fe } = createFrontendSandbox({ runOnload: false });
      const mock = fe.BrowserMockBackend;

      // Before PIN change: both 1234 and 4321 succeed in both engines
      assertAuthParity(
        gas.loginUser({ identifier: 'u_stu_demo', pinOrPassword: '1234', role: 'student' }),
        mock.loginUser({ identifier: 'u_stu_demo', pinOrPassword: '1234', role: 'student' }),
        'pre-change-1234'
      );
      assertAuthParity(
        gas.loginUser({ identifier: 'u_stu_demo', pinOrPassword: '4321', role: 'student' }),
        mock.loginUser({ identifier: 'u_stu_demo', pinOrPassword: '4321', role: 'student' }),
        'pre-change-4321'
      );

      // Parent updates u_stu_demo PIN to 7788
      const gasUpd = gas.updateStudentSecurity({ parentUserId: 'u_par_demo', studentId: 'u_stu_demo', newPin: '7788' });
      const mockUpd = mock.updateStudentSecurity({ parentUserId: 'u_par_demo', studentId: 'u_stu_demo', newPin: '7788' });
      assert.strictEqual(gasUpd.success, true);
      assert.strictEqual(mockUpd.success, true);

      // After PIN change: BOTH 1234 and 4321 MUST be rejected in BOTH engines
      ['1234', '4321'].forEach(oldPin => {
        const gFail = gas.loginUser({ identifier: 'u_stu_demo', pinOrPassword: oldPin, role: 'student' });
        const mFail = mock.loginUser({ identifier: 'u_stu_demo', pinOrPassword: oldPin, role: 'student' });
        assert.strictEqual(gFail.success, false, `GAS must revoke old PIN ${oldPin} after updateStudentSecurity`);
        assert.strictEqual(mFail.success, false, `BrowserMockBackend must revoke old PIN ${oldPin} after updateStudentSecurity`);
        assertAuthParity(gFail, mFail, `post-change-revoked-${oldPin}`);
      });

      // New PIN 7788 succeeds in both engines
      const gOk = gas.loginUser({ identifier: 'u_stu_demo', pinOrPassword: '7788', role: 'student' });
      const mOk = mock.loginUser({ identifier: 'u_stu_demo', pinOrPassword: '7788', role: 'student' });
      assert.strictEqual(gOk.success, true);
      assert.strictEqual(mOk.success, true);
      assertAuthParity(gOk, mOk, 'post-change-7788');
    });

    test('UL-PARITY-05: u_stu_demo PIN-change via updateStudentSecurity revokes 1234/4321 in verifyRolePin across BOTH GAS and BrowserMockBackend', () => {
      const { ctx: gas } = createGasContext();
      const { ctx: fe } = createFrontendSandbox({ runOnload: false });
      const mock = fe.BrowserMockBackend;

      const gasUpd = gas.updateStudentSecurity({ parentUserId: 'u_par_demo', studentId: 'u_stu_demo', newPin: '7788' });
      const mockUpd = mock.updateStudentSecurity({ parentUserId: 'u_par_demo', studentId: 'u_stu_demo', newPin: '7788' });
      assert.strictEqual(gasUpd.success, true);
      assert.strictEqual(mockUpd.success, true);

      ['1234', '4321'].forEach(oldPin => {
        const gVerify = gas.verifyRolePin({ userId: 'u_stu_demo', pin: oldPin, targetRole: 'student' });
        const mVerify = mock.verifyRolePin({ userId: 'u_stu_demo', pin: oldPin, targetRole: 'student' });
        assert.strictEqual(Boolean(gVerify.verified), false, `GAS verifyRolePin must reject revoked PIN ${oldPin}`);
        assert.strictEqual(Boolean(mVerify.verified), false, `BrowserMockBackend verifyRolePin must reject revoked PIN ${oldPin}`);
      });

      const gNew = gas.verifyRolePin({ userId: 'u_stu_demo', pin: '7788', targetRole: 'student' });
      const mNew = mock.verifyRolePin({ userId: 'u_stu_demo', pin: '7788', targetRole: 'student' });
      assert.strictEqual(gNew.verified, true, 'GAS verifyRolePin must accept updated PIN 7788');
      assert.strictEqual(mNew.verified, true, 'BrowserMockBackend verifyRolePin must accept updated PIN 7788');
    });
  });
});

if (require.main === module) {
  registry.run({ verbose: true }).then(({ stats }) => {
    process.exit(stats.failed > 0 ? 1 : 0);
  });
}
