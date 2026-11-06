// 앱 워크스페이스 미러 파일(workspace.json)의 위치를 정합니다.
// Electron 메인 프로세스와 MCP 서버가 같은 경로를 보도록 electron에 기대지 않고 직접 계산합니다.
// Electron의 app.getPath('userData')는 개발/패키징 상태에 따라 이름이 달라지므로 쓰지 않습니다.
const path = require('path');
const os = require('os');

const APP_DIR_NAME = 'VibeTodo';
const WORKSPACE_FILE_NAME = 'workspace.json';

// 테스트나 별도 설치본을 가리킬 때 쓰는 덮어쓰기 환경 변수입니다.
const OVERRIDE_ENV = 'VIBETODO_WORKSPACE_FILE';

function appDataDir() {
  if (process.platform === 'win32') {
    return process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
  }
  if (process.platform === 'darwin') {
    return path.join(os.homedir(), 'Library', 'Application Support');
  }
  return process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');
}

function workspaceDir() {
  return path.join(appDataDir(), APP_DIR_NAME);
}

function workspaceFilePath() {
  const override = process.env[OVERRIDE_ENV];
  if (override && override.trim()) return path.resolve(override.trim());
  return path.join(workspaceDir(), WORKSPACE_FILE_NAME);
}

module.exports = { APP_DIR_NAME, WORKSPACE_FILE_NAME, OVERRIDE_ENV, workspaceDir, workspaceFilePath };
