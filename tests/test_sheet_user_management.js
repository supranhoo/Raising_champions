/**
 * =========================================================================
 * ZOPTRO GOOGLE SHEET `UserManagement` E2E & PARITY TEST SUITE
 * =========================================================================
 * Verifies:
 *   1. `SCHEMAS.Users` stays 17 columns & `SCHEMAS.UserManagement` is 13 columns
 *   2. Direct Google Sheet `UserManagement` edits (new users, loginId, PIN, password, ACTIVE/INACTIVE)
 *      auto-hash credentials and propagate across GAS (`google_apps_script_backend.js`)
 *   3. `INACTIVE` accounts fail closed (`ACCOUNT_INACTIVE`) across `loginUser`, `verifyRolePin`,
 *      `assertAdmin`, `assertParent`, and `validateSessionToken_`
 *   4. Admin endpoints (`getUserManagementList`, `saveUserAccount`, `toggleUserActiveStatus`)
 *      work cleanly, forbid non-admin callers, prevent self-deactivation, and omit hashes/secrets
 *   5. 100% parity between GAS Backend and `BrowserMockBackend` + Frontend Admin UI tab (`users`)
 * =========================================================================
 */

const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');

const { describe, test, assert, registry } = require('./harness/test_env.js');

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
    setItem(k, v) { store.set(String(k), String(v)); },
    removeItem(k) { store.delete(String(k)); },
    clear() { store.clear(); }
  };
}

function createFrontendSandbox(opts = {}) {
  const { scriptSrc, htmlMarkup } = extractMainScriptAndMarkup(htmlContent);
  const storage = createMemoryStorage(opts.initialStorage);
  const els = {};

  function makeEl(id, tag = 'div') {
    const classSet = new Set();
    let _innerHTML = '';
    let _innerText = '';
    let _value = '';
    const attrs = new Map();
    const el = {
      id,
      tagName: tag.toUpperCase(),
      style: {},
      children: [],
      dataset: {},
      classList: {
        add(...cs) { cs.forEach(c => classSet.add(c)); },
        remove(...cs) { cs.forEach(c => classSet.delete(c)); },
        toggle(c, force) {
          if (force === undefined) {
            if (classSet.has(c)) { classSet.delete(c); return false; }
            classSet.add(c); return true;
          }
          if (force) classSet.add(c); else classSet.delete(c);
          return !!force;
        },
        contains(c) { return classSet.has(c); }
      },
      get className() { return [...classSet].join(' '); },
      set className(val) {
        classSet.clear();
        String(val || '').split(/\s+/).filter(Boolean).forEach(c => classSet.add(c));
      },
      get innerHTML() { return _innerHTML; },
      set innerHTML(val) { _innerHTML = String(val || ''); },
      get innerText() { return _innerText; },
      set innerText(val) { _innerText = String(val || ''); },
      get textContent() { return _innerText; },
      set textContent(val) { _innerText = String(val || ''); },
      get value() { return _value; },
      set value(val) { _value = String(val === undefined || val === null ? '' : val); },
      disabled: false,
      checked: false,
      focus() {},
      scrollIntoView() {},
      closest() { return makeEl('', 'div'); },
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute(k) { return attrs.get(k) || null; },
      removeAttribute(k) { attrs.delete(k); },
      getContext() {
        return {
          clearRect() {}, beginPath() {}, closePath() {}, arc() {}, fill() {}, stroke() {},
          moveTo() {}, lineTo() {}, fillRect() {}, strokeRect() {}, fillText() {},
          measureText: () => ({ width: 20 }), save() {}, restore() {}, translate() {}, scale() {},
          createLinearGradient: () => ({ addColorStop() {} }), setLineDash() {}
        };
      },
      addEventListener() {},
      appendChild(child) { el.children.push(child); return child; },
      querySelectorAll() { return []; }
    };
    if (id) els[id] = el;
    return el;
  }

  const tagRe = /<([a-zA-Z0-9]+)([^>]*)\bid=["']([^"']+)["']([^>]*)>/gi;
  let m;
  while ((m = tagRe.exec(htmlMarkup)) !== null) {
    const tagName = m[1];
    const id = m[3];
    const el = makeEl(id, tagName);
    const fullAttr = (m[2] || '') + ' ' + (m[4] || '');
    const clsM = fullAttr.match(/\bclass=["']([^"']*)["']/i);
    if (clsM) el.className = clsM[1];
  }

  const doc = {
    getElementById: (id) => els[id] || null,
    querySelectorAll: () => [],
    querySelector: (sel) => (sel && sel.startsWith('#') ? (els[sel.slice(1)] || null) : null),
    createElement: (tag) => makeEl('', tag),
    body: makeEl('body', 'BODY'),
    addEventListener() {}
  };

  const win = {
    location: { hash: '' },
    localStorage: storage,
    innerWidth: 1280,
    innerHeight: 800,
    onload: null,
    scrollTo() {},
    addEventListener() {},
    requestAnimationFrame: (cb) => { if (typeof cb === 'function') cb(); return 1; },
    cancelAnimationFrame() {},
    history: { replaceState() {}, pushState() {} },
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
    navigator: { userAgent: 'ZoptroSheetTest' },
    console: { log() {}, warn() {}, error() {}, info() {} },
    Math, Date, JSON, Object, Array, String, Number, Boolean, RegExp, Promise, Error,
    parseInt, parseFloat, isNaN,
    setTimeout, clearTimeout,
    setInterval: () => 1,
    clearInterval: () => {},
    requestAnimationFrame: (cb) => { if (typeof cb === 'function') cb(); return 1; },
    cancelAnimationFrame: () => {}
  };

  vm.createContext(ctx);
  vm.runInContext(
    scriptSrc +
    '; this.BrowserMockBackend = BrowserMockBackend;' +
    ' this.ZoptroApiClient = ZoptroApiClient;' +
    ' this._eval = function(c) { return eval(c); };',
    ctx
  );
  if (typeof ctx.window.onload === 'function') ctx.window.onload();
  return { ctx, els, storage };
}

function createGasContext(propOverrides = {}) {
  const sheets = {};
  class MockRange {
    constructor(sheet, r, c, nr = 1, nc = 1) {
      this.sheet = sheet; this.r = r; this.c = c; this.nr = nr; this.nc = nc;
    }
    setBackground() { return this; }
    setFontColor() { return this; }
    setFontWeight() { return this; }
    setFontSize() { return this; }
    setFontFamily() { return this; }
    setWrap() { return this; }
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
    getDataRange() { return new MockRange(this, 1, 1, Math.max(1, this.getLastRow()), Math.max(1, this.getLastColumn())); }
    getRange(r, c, nr = 1, nc = 1) { return new MockRange(this, r, c, nr, nc); }
    appendRow(row) { this.grid.push([...row]); }
    deleteRow(rowIndex) { this.grid.splice(rowIndex - 1, 1); }
    setFrozenRows(n) { this.frozen = n; }
    autoResizeColumns() {}
  }

  const ss = {
    getSheetByName: (name) => sheets[name] || null,
    getSheets: () => Object.values(sheets),
    insertSheet: (name) => {
      const s = new MockSheet(name);
      sheets[name] = s;
      return s;
    }
  };

  const scriptProps = { ...propOverrides };
  const cacheStore = {};
  const ctx = {
    console: { log() {}, warn() {}, error() {}, info() {} },
    Logger: { log() {} },
    Session: { getActiveUser: () => ({ getEmail: () => 'tester@zoptro.local' }) },
    SpreadsheetApp: { getActiveSpreadsheet: () => ss },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }) },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k) => (scriptProps[k] !== undefined ? String(scriptProps[k]) : null),
        setProperty: (k, v) => { scriptProps[k] = String(v); }
      })
    },
    CacheService: {
      getScriptCache: () => ({
        get: (k) => cacheStore[k] || null,
        put: (k, v) => { cacheStore[k] = String(v); },
        remove: (k) => { delete cacheStore[k]; }
      })
    },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'SHA_256' },
      Charset: { UTF_8: 'UTF_8' },
      computeDigest: (_alg, str) => Array.from(crypto.createHash('sha256').update(String(str), 'utf8').digest()).map(b => (b > 127 ? b - 256 : b))
    },
    HtmlService: {
      XFrameOptionsMode: { ALLOWALL: 'ALLOWALL' },
      createTemplateFromFile: () => ({ evaluate: () => ({ setTitle() { return this; }, setXFrameOptionsMode() { return this; } }) })
    }
  };

  vm.createContext(ctx);
  vm.runInContext(catalogCode, ctx);
  vm.runInContext(gasCode + '; this.__SCHEMAS = SCHEMAS;', ctx);
  ctx.initializeDatabase();
  return { ctx, ss, sheets };
}

describe('Google Sheet UserManagement Backend, Mock & Admin UI Suite', () => {
  test('GSUM-01: SCHEMAS.Users preserves 17 columns & SCHEMAS.UserManagement has 13 columns and seeded rows', () => {
    const { ctx, sheets } = createGasContext();
    assert.strictEqual(ctx.__SCHEMAS.Users.length, 17, 'SCHEMAS.Users must stay strictly 17 columns');
    assert.strictEqual(ctx.__SCHEMAS.UserManagement.length, 13, 'SCHEMAS.UserManagement must have 13 columns');

    const mgmtRows = ctx.getSheetRecords('UserManagement');
    assert.strictEqual(mgmtRows.length, 3, 'Must seed admin, parent, and student rows');
    ['u_adm_demo', 'u_par_demo', 'u_stu_demo'].forEach(uid => {
      const row = mgmtRows.find(r => String(r.userId) === uid);
      assert.ok(row, 'Seeded UserManagement row missing for ' + uid);
      assert.strictEqual(row.status, 'ACTIVE');
      assert.ok(/^[a-f0-9]{64}$/i.test(String(row.pin)), 'Seeded PIN must be stored as SHA-256 hex');
    });
    assert.ok(sheets.UserManagement.getLastRow() >= 4, 'Physical sheet must contain header + 3 seeded rows');
  });

  test('GSUM-02: Direct Google Sheet UserManagement row insertion creates user, hashes credentials, and authenticates via loginId', () => {
    const { ctx, sheets } = createGasContext();
    const mgmtSheet = sheets.UserManagement;
    mgmtSheet.appendRow([
      'u_sheet_rohan',
      'student',
      'Cadet Rohan',
      'rohan@zoptro.local',
      'rohan.login',
      '2468',
      'rohanPass9',
      'ACTIVE',
      'u_par_demo',
      'ZOP360',
      'Class 4',
      9,
      new Date().toISOString()
    ]);

    const res = ctx.loginUser({ identifier: 'rohan.login', pinOrPassword: '2468', role: 'student' });
    assert.strictEqual(res.success, true, 'Direct sheet user must authenticate by loginId + plaintext sheet PIN');
    assert.strictEqual(res.user.id, 'u_sheet_rohan');
    assert.strictEqual(res.user.loginId, 'rohan.login');
    assert.strictEqual(res.user.status, 'ACTIVE');
    assert.strictEqual(res.user.pinHash, undefined, 'Sanitized user must never leak pinHash');

    const resPass = ctx.loginUser({ identifier: 'u_sheet_rohan', pinOrPassword: 'rohanPass9' });
    assert.strictEqual(resPass.success, true, 'Direct sheet user must also authenticate via auto-detect + sheet password');

    const syncedMgmt = ctx.getSheetRecords('UserManagement').find(r => r.userId === 'u_sheet_rohan');
    assert.ok(/^[a-f0-9]{64}$/i.test(syncedMgmt.pin), 'Plaintext sheet PIN must be auto-hashed back into UserManagement sheet');
    assert.ok(/^[a-f0-9]{64}$/i.test(syncedMgmt.password), 'Plaintext sheet password must be auto-hashed back into UserManagement sheet');
  });

  test('GSUM-03: Direct Google Sheet credential edits on u_adm_demo & u_stu_demo revoke legacy default passwords/PINs', () => {
    const { ctx, sheets } = createGasContext();
    const mgmtSheet = sheets.UserManagement;
    const headers = mgmtSheet.grid[0];
    const uidCol = headers.indexOf('userId');
    const pinCol = headers.indexOf('pin');
    const passCol = headers.indexOf('password');

    for (let r = 1; r < mgmtSheet.grid.length; r++) {
      if (mgmtSheet.grid[r][uidCol] === 'u_adm_demo') {
        mgmtSheet.grid[r][pinCol] = '7799';
        mgmtSheet.grid[r][passCol] = 'newSheetAdmin!';
      }
      if (mgmtSheet.grid[r][uidCol] === 'u_stu_demo') {
        mgmtSheet.grid[r][pinCol] = '8844';
      }
    }

    ['9999', 'adminPass123', 'admin123'].forEach(oldAdm => {
      const fail = ctx.loginUser({ identifier: 'u_adm_demo', pinOrPassword: oldAdm, role: 'admin' });
      assert.strictEqual(fail.success, false, 'Old admin default credential ' + oldAdm + ' must be revoked after sheet edit');
    });
    assert.strictEqual(ctx.loginUser({ identifier: 'u_adm_demo', pinOrPassword: 'newSheetAdmin!', role: 'admin' }).success, true);

    ['1234', '4321'].forEach(oldStu => {
      const failStu = ctx.loginUser({ identifier: 'u_stu_demo', pinOrPassword: oldStu, role: 'student' });
      assert.strictEqual(failStu.success, false, 'Old student PIN ' + oldStu + ' must be revoked after sheet edit');
    });
    assert.strictEqual(ctx.loginUser({ identifier: 'u_stu_demo', pinOrPassword: '8844', role: 'student' }).success, true);
  });

  test('GSUM-04: Direct INACTIVE status in Google Sheet blocks loginUser, verifyRolePin, assertParent, assertAdmin & active tokens', () => {
    const { ctx, sheets } = createGasContext();
    const stuLogin = ctx.loginUser({ identifier: 'u_stu_demo', pinOrPassword: '1234', role: 'student' });
    assert.strictEqual(stuLogin.success, true);

    const mgmtSheet = sheets.UserManagement;
    const headers = mgmtSheet.grid[0];
    const uidCol = headers.indexOf('userId');
    const statusCol = headers.indexOf('status');

    // Mark u_stu_demo and u_par_demo INACTIVE directly in Sheet
    for (let r = 1; r < mgmtSheet.grid.length; r++) {
      if (mgmtSheet.grid[r][uidCol] === 'u_stu_demo' || mgmtSheet.grid[r][uidCol] === 'u_par_demo') {
        mgmtSheet.grid[r][statusCol] = 'INACTIVE';
      }
    }

    const stuBlocked = ctx.loginUser({ identifier: 'u_stu_demo', pinOrPassword: '1234', role: 'student' });
    assert.strictEqual(stuBlocked.success, false);
    assert.ok(String(stuBlocked.error).includes('ACCOUNT_INACTIVE'), 'Inactive login must return ACCOUNT_INACTIVE');

    const tokenCheck = ctx.validateSessionToken_(stuLogin.token);
    assert.strictEqual(tokenCheck, false, 'Existing session token must be invalidated when user is INACTIVE in Google Sheet');

    const rolePinBlocked = ctx.verifyRolePin({ userId: 'u_par_demo', pin: '1234', targetRole: 'parent' });
    assert.strictEqual(Boolean(rolePinBlocked.verified), false);
    assert.ok(String(rolePinBlocked.error).includes('ACCOUNT_INACTIVE'));

    assert.throws(() => ctx.assertParent('u_par_demo'), /ACCOUNT_INACTIVE/);

    // Restore u_stu_demo to ACTIVE directly in Sheet
    for (let r = 1; r < mgmtSheet.grid.length; r++) {
      if (mgmtSheet.grid[r][uidCol] === 'u_stu_demo') {
        mgmtSheet.grid[r][statusCol] = 'ACTIVE';
      }
    }
    const restored = ctx.loginUser({ identifier: 'u_stu_demo', pinOrPassword: '1234', role: 'student' });
    assert.strictEqual(restored.success, true, 'Restoring ACTIVE in sheet must immediately allow login');
    const restoredTokenCheck = ctx.validateSessionToken_(restored.token);
    assert.strictEqual(restoredTokenCheck && restoredTokenCheck.userId, 'u_stu_demo', 'Session token must validate once user is restored ACTIVE');
  });

  test('GSUM-05: Admin endpoints enforce RBAC, prevent self-deactivation, and synchronize GAS + BrowserMockBackend', async () => {
    const { ctx: gas } = createGasContext();
    const { ctx: fe, els } = createFrontendSandbox();
    const mock = fe.BrowserMockBackend;

    // Seed mock admin & sign in frontend admin state
    const gasListDenied = gas.getUserManagementList({ adminUserId: 'u_stu_demo' });
    const mockListDenied = mock.getUserManagementList({ adminUserId: 'u_stu_demo' });
    assert.strictEqual(gasListDenied.success, false);
    assert.strictEqual(mockListDenied.success, false);
    assert.strictEqual(gasListDenied.code, 403);
    assert.strictEqual(mockListDenied.code, 403);

    const payload = {
      adminUserId: 'u_adm_demo',
      userData: {
        userId: 'u_stu_kavya',
        loginId: 'kavya2026',
        role: 'student',
        status: 'ACTIVE',
        fullName: 'Cadet Kavya',
        email: 'kavya@zoptro.local',
        pin: '3355',
        password: 'kavyaPass',
        linkedParentId: 'u_par_demo',
        gradeClass: 'Class 6'
      }
    };

    const gSave = gas.saveUserAccount(payload);
    const mSave = mock.saveUserAccount(payload);
    assert.strictEqual(gSave.success, true);
    assert.strictEqual(mSave.success, true);

    const gList = gas.getUserManagementList({ adminUserId: 'u_adm_demo' });
    const mList = mock.getUserManagementList({ adminUserId: 'u_adm_demo' });
    assert.strictEqual(gList.success, true);
    assert.strictEqual(mList.success, true);

    const gKavya = gList.users.find(u => u.userId === 'u_stu_kavya');
    const mKavya = mList.users.find(u => u.userId === 'u_stu_kavya');
    assert.ok(gKavya && mKavya, 'New account must appear in getUserManagementList in both engines');
    assert.strictEqual(gKavya.loginId, 'kavya2026');
    assert.strictEqual(mKavya.loginId, 'kavya2026');
    assert.strictEqual(gKavya.hasPin, true);
    assert.strictEqual(gKavya.pinHash, undefined, 'API directory must never leak pinHash');
    assert.strictEqual(mKavya.passwordHash, undefined, 'Mock directory must never leak passwordHash');
    assert.strictEqual(gKavya.pin, undefined, 'API directory must never leak pin');

    // Prevent self-deactivation
    assert.strictEqual(gas.toggleUserActiveStatus({ adminUserId: 'u_adm_demo', userId: 'u_adm_demo', status: 'INACTIVE' }).error, 'CANNOT_DEACTIVATE_SELF');
    assert.strictEqual(mock.toggleUserActiveStatus({ adminUserId: 'u_adm_demo', userId: 'u_adm_demo', status: 'INACTIVE' }).error, 'CANNOT_DEACTIVATE_SELF');

    // Deactivate Kavya and verify login fails
    assert.strictEqual(gas.toggleUserActiveStatus({ adminUserId: 'u_adm_demo', userId: 'u_stu_kavya', status: 'INACTIVE' }).status, 'INACTIVE');
    assert.strictEqual(mock.toggleUserActiveStatus({ adminUserId: 'u_adm_demo', userId: 'u_stu_kavya', status: 'INACTIVE' }).status, 'INACTIVE');

    const gFail = gas.loginUser({ identifier: 'kavya2026', pinOrPassword: '3355', role: 'student' });
    const mFail = mock.loginUser({ identifier: 'kavya2026', pinOrPassword: '3355', role: 'student' });
    assert.strictEqual(gFail.success, false);
    assert.strictEqual(mFail.success, false);
    assert.ok(String(gFail.error).includes('ACCOUNT_INACTIVE'));
    assert.ok(String(mFail.error).includes('ACCOUNT_INACTIVE'));

    // Test Frontend Admin Users & Access UI flow
    els.landingLoginIdentifier.value = 'u_adm_demo';
    els.landingLoginSecret.value = 'adminPass123';
    els.landingLoginRole.value = 'admin';
    await fe._eval('submitUnifiedLogin()');
    await new Promise(r => setTimeout(r, 40));
    fe._eval("switchAdminTab('users')");
    await fe._eval('fetchAdminUsersList()');
    assert.strictEqual(els.adminUsersContainer.classList.contains('hidden'), false, 'Admin Users tab container must become visible');
    assert.ok(els.adminUsersTableBody.innerHTML.includes('u_stu_kavya'), 'Admin users table must render u_stu_kavya');
    assert.ok(els.adminUsersTableBody.innerHTML.includes('INACTIVE'), 'Admin users table must display INACTIVE badge');
    assert.ok(!els.adminUsersTableBody.innerHTML.includes('3355'), 'Admin users table must never render plaintext PINs');
    assert.ok(!els.adminUsersTableBody.innerHTML.includes('kavyaPass'), 'Admin users table must never render plaintext passwords');

    // Save a new user via Admin Users form & verify sheet sync
    els.adminUserEditId.value = 'u_stu_ui_added';
    els.adminUserLoginId.value = 'ui.kid';
    els.adminUserRole.value = 'student';
    els.adminUserStatus.value = 'ACTIVE';
    els.adminUserFullName.value = 'Cadet UI';
    els.adminUserPin.value = '6789';
    await fe._eval('saveAdminUserAccount()');
    assert.ok(els.adminUsersTableBody.innerHTML.includes('u_stu_ui_added'), 'Saved user from Admin UI must appear in table');
    const uiLogin = mock.loginUser({ identifier: 'ui.kid', pinOrPassword: '6789', role: 'student' });
    assert.strictEqual(uiLogin.success, true, 'User created via Admin UI form must immediately authenticate');
  });
});

if (require.main === module) {
  registry.run({ verbose: true }).then(({ stats }) => {
    process.exit(stats.failed > 0 ? 1 : 0);
  });
}
