// 컴퓨터를 켤 때 VibeTodo가 자동으로 실행되도록 OS 로그인 항목을 관리합니다.
// 설치본(패키징된 앱)에서만 동작합니다. 개발 모드에서 등록하면 electron.exe가 등록되기 때문입니다.
const { readSettings, writeSettings } = require('./app-settings');

// 로그인 항목으로 실행됐는지 구분하는 인자입니다. Windows는 등록할 때와 같은 args로 조회해야 합니다.
const AUTOSTART_ARG = '--autostart';

function isLaunchedAtLogin(app, argv = process.argv) {
  if (argv.includes(AUTOSTART_ARG)) return true;
  // macOS는 args를 넘길 수 없어 OS가 알려주는 값을 씁니다.
  return process.platform === 'darwin' && Boolean(app.getLoginItemSettings().wasOpenedAtLogin);
}

function applyLoginItem(app, enabled) {
  app.setLoginItemSettings({ openAtLogin: enabled, args: [AUTOSTART_ARG] });
}

function getAutoLaunch(app) {
  if (!app.isPackaged) return { ok: true, supported: false, enabled: false };
  const { openAtLogin } = app.getLoginItemSettings({ args: [AUTOSTART_ARG] });
  return { ok: true, supported: true, enabled: Boolean(openAtLogin) };
}

// 앱이 뜰 때마다 저장된 설정을 OS에 다시 반영합니다.
// 처음 설치했을 때는 켜 두고, 사용자가 끈 뒤에는 그 선택을 유지합니다.
// 업데이트로 실행 파일 경로가 바뀌어도 이 단계에서 새 경로로 다시 등록됩니다.
async function initAutoLaunch(app) {
  if (!app.isPackaged) return;
  const userData = app.getPath('userData');
  const settings = await readSettings(userData);
  const enabled = settings.autoLaunch !== false;
  applyLoginItem(app, enabled);
  if (settings.autoLaunch === undefined) await writeSettings(userData, { autoLaunch: enabled });
}

async function setAutoLaunch(app, enabled) {
  if (!app.isPackaged) {
    return { ok: false, supported: false, enabled: false, error: '설치된 앱에서만 시작 시 실행을 설정할 수 있습니다.' };
  }
  try {
    applyLoginItem(app, Boolean(enabled));
    await writeSettings(app.getPath('userData'), { autoLaunch: Boolean(enabled) });
    return getAutoLaunch(app);
  } catch (error) {
    return { ok: false, supported: true, enabled: getAutoLaunch(app).enabled, error: `시작 시 실행 설정을 바꾸지 못했습니다. (${error.message})` };
  }
}

module.exports = { AUTOSTART_ARG, isLaunchedAtLogin, getAutoLaunch, initAutoLaunch, setAutoLaunch };
