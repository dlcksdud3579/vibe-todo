// TODO 폴더 읽기/쓰기와 Git 상태 조회처럼 Electron IPC를 거치는 작업입니다.

// 메모리 상의 TODO를 Markdown 파일에 저장합니다.
// Electron이 아니거나 파일과 연결되지 않은 프로젝트면 메모리 상태만 갱신하고 성공으로 처리합니다.
async function persistFile(p, file) {
  if (!file) return false;
  markChangedTodoStatuses(file);
  syncFileContent(file);
  if (!p?.folderPath || !file.fileName || !window.electronAPI) return true;

  const result = await window.electronAPI.writeMarkdown({
    folderPath: p.folderPath,
    fileName: file.fileName,
    content: file.content
  });
  if (!result.ok) {
    toast(`파일 저장 실패: ${result.error}`);
    return false;
  }
  file.modifiedAt = new Date().toISOString();
  return true;
}

// 저장에 실패했을 때 메모리 상태를 되돌리고 content도 원래대로 맞춥니다.
function revertFile(file, restore) {
  restore();
  syncFileContent(file);
}

// TODO 파일별 Git 이력을 병렬로(최대 3개씩) 조회합니다.
async function loadGitFileMeta(p) {
  if (!window.electronAPI?.getGitFileMeta || !p?.folderPath) return;
  const files = p.files || [];
  const workerCount = Math.min(3, files.length);
  await Promise.all(
    Array.from({ length: workerCount }, async (_, workerIndex) => {
      for (let index = workerIndex; index < files.length; index += workerCount) {
        const file = files[index];
        const result = await window.electronAPI.getGitFileMeta({ folderPath: p.folderPath, fileName: file.fileName });
        if (result.ok) {
          file.gitModifiedAt = result.lastModified;
          file.latestCommit = result.latestCommit;
          file.lineCommits = result.lineCommits;
        }
      }
    })
  );
}

// TODO 폴더를 다시 읽어 파일 목록과 TODO를 새로 만듭니다.
// 같은 줄·같은 제목의 TODO는 기존 id와 상태 변경 시각, 메모 경로를 이어받습니다.
async function refreshFolder(p, notify = true) {
  if (!p.folderPath || !window.electronAPI) return;
  const result = await window.electronAPI.readMarkdownFolder(p.folderPath);
  if (!result.ok) {
    toast(`TODO 폴더를 읽을 수 없습니다: ${result.error}`);
    return;
  }

  const previousFiles = p.files || [];
  p.files = result.files.map((raw) => {
    const previous = previousFiles.find((file) => file.fileName === raw.fileName);
    const todos = parseMarkdown(raw.content);
    todos.forEach((todo) => {
      const old = previous?.todos?.find((item) => item.lineIndex === todo.lineIndex && item.title === todo.title);
      if (!old) return;
      todo.id = old.id;
      todo.statusChangedAt = old.status === todo.status ? old.statusChangedAt : new Date().toISOString();
      // Vault 메모 연결은 파일을 다시 읽어도 유지합니다.
      if (old.notePath) todo.notePath = old.notePath;
    });
    return {
      id: previous?.id || uid(),
      name: raw.name,
      fileName: raw.fileName,
      isMain: raw.isMain,
      content: raw.content,
      modifiedAt: raw.modifiedAt,
      todos
    };
  });

  await loadGitFileMeta(p);
  p.folderLoaded = true;
  p.folderLoadedAt = new Date().toISOString();
  activeFileId = p.files[0]?.id || null;
  save();
  render();
  if (notify) toast(`${p.files.length}개의 Markdown 파일을 읽었습니다.`);
}

async function syncFiles() {
  if (!window.electronAPI) return toast('동기화는 Electron 앱에서 사용할 수 있습니다.');
  if (!project().folderPath) return toast('먼저 TODO 폴더를 연결해주세요.');
  const button = document.querySelector('#sync-files');
  button.disabled = true;
  button.textContent = '동기화 중…';
  await refreshFolder(project(), false);
  button.disabled = false;
  button.textContent = '↻ 동기화';
  toast('TODO Markdown 파일을 동기화했습니다.');
}

async function syncSelectedProjectOnStartup() {
  const p = project();
  if (!window.electronAPI?.readMarkdownFolder || !p?.folderPath) return;
  try {
    await refreshFolder(p, false);
  } catch (error) {
    console.error('시작 시 TODO 동기화 실패', error);
  }
}

function gitStatusLabel(p) {
  if (p.gitStatus === 'connected') return 'Git 연결됨';
  if (p.gitStatus === 'disconnected') return 'Git 미연결';
  return '확인 중';
}

// 프로젝트 경로의 Git 상태를 조회합니다.
// 같은 경로를 이미 확인했으면 force가 아닌 이상 다시 조회하지 않습니다.
async function checkGitStatus(p, force = false) {
  if (!p?.projectPath || !window.electronAPI?.getGitStatus) return;
  const alreadyChecked = p.gitStatusCheckedPath === p.projectPath && Object.prototype.hasOwnProperty.call(p, 'gitStatusDetails');
  if (p.gitStatusChecking || (!force && alreadyChecked)) return;

  const checkedPath = p.projectPath;
  p.gitStatusCheckedPath = checkedPath;
  p.gitStatusChecking = true;
  if (!p.gitStatus) p.gitStatus = 'unknown';

  try {
    const result = await window.electronAPI.getGitStatus(checkedPath);
    if (p.projectPath !== checkedPath) return;
    p.gitStatus = result.connected ? 'connected' : 'disconnected';
    p.gitStatusError = result.error || '';
    p.gitStatusDetails = result.connected ? result : null;
  } catch (error) {
    if (p.projectPath !== checkedPath) return;
    p.gitStatus = 'disconnected';
    p.gitStatusError = error?.message || 'Git 상태를 확인할 수 없습니다.';
    p.gitStatusDetails = null;
  } finally {
    p.gitStatusChecking = false;
    // 조회 중에 경로가 바뀌었으면 새 경로로 다시 조회합니다.
    if (p.projectPath !== checkedPath) {
      void checkGitStatus(p);
    } else {
      save();
      render();
    }
  }
}

async function openProjectInVSCode() {
  const p = project();
  if (!p?.projectPath) return toast('먼저 프로젝트 경로를 추가해주세요.');
  if (!window.electronAPI?.openInVSCode) return toast('VS Code 열기는 Electron 앱에서 사용할 수 있습니다.');

  const button = document.querySelector('#open-vscode');
  button.disabled = true;
  button.textContent = '여는 중…';
  try {
    const result = await window.electronAPI.openInVSCode(p.projectPath);
    if (!result.ok) return toast(result.error);
    toast('VS Code에서 프로젝트를 열었습니다.');
  } catch (error) {
    toast(`VS Code를 열 수 없습니다: ${error.message}`);
  } finally {
    if (button.isConnected) {
      button.disabled = false;
      button.textContent = 'VS Code에서 열기';
    }
  }
}
