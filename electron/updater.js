// GitHub Releases에 올린 새 버전을 받아 설치하는 자동 업데이트입니다.
// 배포: GH_TOKEN을 설정하고 package.json의 version을 올린 뒤 `npm run release:win`.
// 설치된 앱은 시작할 때와 6시간마다 새 버전을 확인하고, 받은 뒤 재시작 여부를 묻습니다.
const { autoUpdater } = require('electron-updater');

const CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
const FIRST_CHECK_DELAY_MS = 15 * 1000;

let state = { status: 'idle', version: null, progress: null, error: null };
let deps = null;
let started = false;
let promptOpen = false;

function setState(patch) {
  state = { ...state, ...patch };
  deps?.broadcast?.('updater:status', state);
}

function getUpdateState() {
  return { ...state, supported: Boolean(deps?.app?.isPackaged) };
}

async function promptRestart(info) {
  if (promptOpen) return;
  promptOpen = true;
  try {
    const { response } = await deps.dialog.showMessageBox(deps.getWindow?.() ?? undefined, {
      type: 'info',
      buttons: ['지금 재시작', '나중에'],
      defaultId: 0,
      cancelId: 1,
      title: 'VibeTodo 업데이트',
      message: `새 버전 ${info.version}을(를) 받았습니다.`,
      detail: '지금 재시작하면 바로 적용됩니다. 나중을 고르면 앱을 종료할 때 설치됩니다.'
    });
    if (response === 0) autoUpdater.quitAndInstall();
  } finally {
    promptOpen = false;
  }
}

function initUpdater({ app, dialog, getWindow, broadcast }) {
  deps = { app, dialog, getWindow, broadcast };
  if (!app.isPackaged || started) return;
  started = true;

  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;

  autoUpdater.on('checking-for-update', () => setState({ status: 'checking', error: null }));
  autoUpdater.on('update-not-available', () => setState({ status: 'latest', progress: null }));
  autoUpdater.on('update-available', (info) => setState({ status: 'downloading', version: info.version, progress: 0 }));
  autoUpdater.on('download-progress', (p) => setState({ status: 'downloading', progress: Math.round(p.percent) }));
  autoUpdater.on('update-downloaded', (info) => {
    setState({ status: 'ready', version: info.version, progress: 100 });
    void promptRestart(info);
  });
  // 네트워크가 없거나 릴리스가 아직 없을 때도 여기로 옵니다. 앱 사용을 막지 않도록 상태만 남깁니다.
  autoUpdater.on('error', (error) => {
    console.warn(`[updater] ${error?.message ?? error}`);
    setState({ status: 'error', error: error?.message ?? String(error) });
  });

  const check = () => autoUpdater.checkForUpdates().catch(() => { /* error 이벤트에서 처리 */ });
  setTimeout(check, FIRST_CHECK_DELAY_MS);
  setInterval(check, CHECK_INTERVAL_MS).unref?.();
}

async function checkForUpdates() {
  if (!deps?.app?.isPackaged) {
    return { ok: false, ...getUpdateState(), error: '설치된 앱에서만 업데이트를 확인할 수 있습니다.' };
  }
  if (state.status === 'ready') {
    void promptRestart({ version: state.version });
    return { ok: true, ...getUpdateState() };
  }
  try {
    await autoUpdater.checkForUpdates();
    return { ok: true, ...getUpdateState() };
  } catch (error) {
    return { ok: false, ...getUpdateState(), error: `업데이트를 확인하지 못했습니다. (${error.message})` };
  }
}

module.exports = { initUpdater, checkForUpdates, getUpdateState };
