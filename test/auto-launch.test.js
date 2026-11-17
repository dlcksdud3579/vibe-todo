const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const { readSettings, writeSettings, settingsPath } = require('../electron/app-settings');
const autoLaunch = require('../electron/auto-launch');

async function tempDir() {
  return fs.mkdtemp(path.join(os.tmpdir(), 'vibetodo-settings-'));
}

// Electron app 객체 중 자동 실행에 쓰는 부분만 흉내 냅니다.
function fakeApp(userData, { packaged = true } = {}) {
  const calls = [];
  let openAtLogin = false;
  return {
    calls,
    isPackaged: packaged,
    getPath: () => userData,
    setLoginItemSettings: (options) => { calls.push(options); openAtLogin = options.openAtLogin; },
    getLoginItemSettings: () => ({ openAtLogin })
  };
}

test('설정 파일이 없거나 깨져 있으면 빈 설정을 돌려준다', async () => {
  const dir = await tempDir();
  assert.deepEqual(await readSettings(dir), {});
  await fs.writeFile(settingsPath(dir), '{broken', 'utf8');
  assert.deepEqual(await readSettings(dir), {});
});

test('설정 쓰기는 기존 값을 유지하며 병합한다', async () => {
  const dir = await tempDir();
  await writeSettings(dir, { a: 1 });
  await writeSettings(dir, { autoLaunch: false });
  assert.deepEqual(await readSettings(dir), { a: 1, autoLaunch: false });
});

test('처음 실행하면 시작 시 실행을 켜고 설정에 기록한다', async () => {
  const dir = await tempDir();
  const app = fakeApp(dir);
  await autoLaunch.initAutoLaunch(app);
  assert.deepEqual(app.calls, [{ openAtLogin: true, args: [autoLaunch.AUTOSTART_ARG] }]);
  assert.equal((await readSettings(dir)).autoLaunch, true);
});

test('사용자가 끈 설정은 다음 실행에서도 유지된다', async () => {
  const dir = await tempDir();
  const app = fakeApp(dir);
  const result = await autoLaunch.setAutoLaunch(app, false);
  assert.equal(result.ok, true);
  assert.equal(result.enabled, false);
  await autoLaunch.initAutoLaunch(app);
  assert.equal(app.calls.at(-1).openAtLogin, false);
});

test('개발 모드에서는 로그인 항목을 등록하지 않는다', async () => {
  const dir = await tempDir();
  const app = fakeApp(dir, { packaged: false });
  await autoLaunch.initAutoLaunch(app);
  assert.equal(app.calls.length, 0);
  assert.equal(autoLaunch.getAutoLaunch(app).supported, false);
  assert.equal((await autoLaunch.setAutoLaunch(app, true)).ok, false);
});

test('--autostart 인자로 실행되면 로그인 실행으로 판단한다', () => {
  const app = fakeApp('.');
  assert.equal(autoLaunch.isLaunchedAtLogin(app, ['electron', '.', '--autostart']), true);
  assert.equal(autoLaunch.isLaunchedAtLogin(app, ['electron', '.']), false);
});
