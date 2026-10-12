// 메모 편집 중에 Obsidian이 같은 파일을 고치는지 지켜봅니다.
// 편집 모달은 한 번에 하나뿐이라 감시도 하나만 유지합니다.
// electron 모듈에 기대지 않아 Node로 테스트할 수 있습니다.
const path = require('path');
const fsSync = require('fs');
const fs = require('fs/promises');
const { resolveNotePath } = require('./note-paths');

// 에디터는 저장 한 번에 여러 이벤트를 내므로 조금 모아서 한 번만 알립니다.
const DEBOUNCE_MS = 150;

let active = null;

function stopWatch() {
  if (!active) return { ok: true };
  clearTimeout(active.timer);
  try { active.watcher.close(); } catch { /* 이미 닫힌 감시자는 무시합니다. */ }
  active = null;
  return { ok: true };
}

// 파일이 아직 없을 수도 있고 에디터가 파일을 지웠다 다시 만들기도 해서
// 파일이 아니라 상위 폴더를 감시하고 이름으로 걸러냅니다.
function watchNote({ vaultPath, relativePath } = {}, onChange) {
  stopWatch();
  let target;
  try {
    target = resolveNotePath(vaultPath, relativePath);
  } catch (error) {
    return { ok: false, error: error.message };
  }

  const folder = path.dirname(target);
  const baseName = path.basename(target);

  try {
    const watcher = fsSync.watch(folder, { persistent: false }, (_eventType, fileName) => {
      if (!fileName || path.basename(fileName.toString()) !== baseName) return;
      if (!active) return;
      clearTimeout(active.timer);
      active.timer = setTimeout(async () => {
        let modifiedAt = '';
        let exists = true;
        try {
          modifiedAt = (await fs.stat(target)).mtime.toISOString();
        } catch {
          exists = false;
        }
        // 앱이 방금 저장해서 난 이벤트는 알리지 않습니다.
        if (active?.ignoreModifiedAt && modifiedAt === active.ignoreModifiedAt) return;
        onChange({ relativePath, exists, modifiedAt });
      }, DEBOUNCE_MS);
    });

    watcher.on('error', () => stopWatch());
    active = { watcher, relativePath, timer: null, ignoreModifiedAt: '' };
    return { ok: true, relativePath };
  } catch (error) {
    // 폴더가 아직 없으면(메모를 한 번도 저장하지 않은 경우) 감시할 대상이 없습니다.
    if (error?.code === 'ENOENT') return { ok: true, relativePath, watching: false };
    return { ok: false, error: error.message };
  }
}

// 앱이 스스로 저장한 직후의 변경은 알림 대상이 아니라고 표시합니다.
function markSelfWrite(modifiedAt) {
  if (active) active.ignoreModifiedAt = modifiedAt || '';
  return { ok: true };
}

module.exports = { watchNote, stopWatch, markSelfWrite, DEBOUNCE_MS };
