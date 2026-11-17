// 앱 동작 설정(시작 시 실행 등)을 userData/app-settings.json에 보관합니다.
// 워크스페이스 데이터와 섞지 않으려고 파일을 따로 둡니다.
const fs = require('fs/promises');
const path = require('path');

const SETTINGS_FILE = 'app-settings.json';

function settingsPath(userDataDir) {
  return path.join(userDataDir, SETTINGS_FILE);
}

// 파일이 없거나 깨져 있으면 빈 설정으로 시작합니다. 설정 때문에 앱이 안 뜨면 안 되기 때문입니다.
async function readSettings(userDataDir) {
  try {
    const parsed = JSON.parse(await fs.readFile(settingsPath(userDataDir), 'utf8'));
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

async function writeSettings(userDataDir, patch) {
  const next = { ...(await readSettings(userDataDir)), ...patch };
  await fs.mkdir(userDataDir, { recursive: true });
  // 쓰는 도중 꺼져도 기존 파일이 깨지지 않도록 임시 파일에 쓴 뒤 교체합니다.
  const target = settingsPath(userDataDir);
  const temp = `${target}.tmp`;
  await fs.writeFile(temp, JSON.stringify(next, null, 2), 'utf8');
  await fs.rename(temp, target);
  return next;
}

module.exports = { readSettings, writeSettings, settingsPath };
