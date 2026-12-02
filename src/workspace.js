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

const GIT_REPOS_NOT_FOUND = '프로젝트 경로와 하위 폴더에서 Git 저장소를 찾지 못했습니다.';
const GIT_REPOS_ALL_EXCLUDED = '하위 저장소가 모두 제외되어 있습니다. 프로젝트 편집에서 포함할 저장소를 선택해주세요.';

// 프로젝트 경로가 여러 저장소를 담은 상위 폴더인지(하위 저장소 캐시가 있는지) 봅니다.
function isMultiRepo(p) {
  return Array.isArray(p?.gitRepos) && p.gitRepos.length > 0;
}

function isGitRepoExcluded(p, repo) {
  return (p?.gitRepoExcludes || []).includes(repo.relPath);
}

// 제외하지 않은(포함된) 하위 저장소입니다.
function includedGitRepos(p) {
  return (p?.gitRepos || []).filter((repo) => !isGitRepoExcluded(p, repo));
}

// 같은 git-common-dir(같은 저장소의 worktree)끼리 묶습니다. 대표 이름·원격은 worktree가 아닌 본 저장소를 따릅니다.
function groupGitRepos(repos) {
  const groups = [];
  const byKey = new Map();
  repos.forEach((repo) => {
    const key = repo.commonDir || repo.relPath;
    let group = byKey.get(key);
    if (!group) {
      group = { commonDir: key, name: '', remote: '', repos: [] };
      byKey.set(key, group);
      groups.push(group);
    }
    group.repos.push(repo);
  });
  groups.forEach((group) => {
    // 본 저장소를 worktree보다 앞에 둡니다. (sort는 안정 정렬이라 나머지 순서는 유지)
    group.repos.sort((a, b) => Number(Boolean(a.isWorktree)) - Number(Boolean(b.isWorktree)));
    const main = group.repos.find((repo) => !repo.isWorktree) || group.repos[0];
    group.name = main.name || main.relPath;
    group.remote = main.remote || group.repos.find((repo) => repo.remote)?.remote || '';
  });
  return groups;
}

function gitStatusLabel(p) {
  if (p.gitStatus === 'connected') return isMultiRepo(p) ? `Git 연결됨 · ${includedGitRepos(p).length}` : 'Git 연결됨';
  if (p.gitStatus === 'disconnected') return 'Git 미연결';
  return '확인 중';
}

// 탐색 결과에서 캐시에 남길 필드만 고릅니다.
function pickRepoInfo(repo) {
  return {
    relPath: repo.relPath,
    name: repo.name,
    path: repo.path,
    commonDir: repo.commonDir,
    branch: repo.branch,
    remote: repo.remote || '',
    isWorktree: Boolean(repo.isWorktree)
  };
}

function clearGitReposCache(p) {
  p.gitRepos = [];
  p.gitReposScannedAt = null;
  p.gitReposScannedPath = null;
  p.gitReposTruncated = false;
}

// 작업을 최대 limit개씩 동시에 돌립니다.
async function runWithLimit(items, limit, worker) {
  const workerCount = Math.min(limit, items.length);
  await Promise.all(
    Array.from({ length: workerCount }, async (_, workerIndex) => {
      for (let index = workerIndex; index < items.length; index += workerCount) await worker(items[index]);
    })
  );
}

// 프로젝트 경로가 저장소가 아닐 때 하위 저장소를 찾아 상태를 조회합니다.
// 탐색은 경로가 바뀌었거나 force일 때만 하고, 아니면 마지막 탐색 결과를 재사용합니다.
// 제외한 저장소는 git status를 돌리지 않습니다(외부 클론 등 큰 저장소 비용 절약, 다시 포함하면 저장 시 강제 조회).
// 조회 중 경로가 바뀌면 false를 돌려줘 호출자가 결과를 버리게 합니다.
async function checkSubRepos(p, checkedPath, force) {
  let repos;
  let truncated = Boolean(p.gitReposTruncated);
  if (force || p.gitReposScannedPath !== checkedPath || !isMultiRepo(p)) {
    const scan = await window.electronAPI.discoverGitRepos(checkedPath);
    if (p.projectPath !== checkedPath) return false;
    if (!scan?.ok || scan.single || !scan.repos?.length) {
      clearGitReposCache(p);
      p.gitStatus = 'disconnected';
      p.gitStatusError = scan?.ok === false && scan.error ? scan.error : GIT_REPOS_NOT_FOUND;
      p.gitStatusDetails = null;
      return true;
    }
    repos = scan.repos.map(pickRepoInfo);
    truncated = Boolean(scan.truncated);
    p.gitReposScannedAt = new Date().toISOString();
    p.gitReposScannedPath = checkedPath;
  } else {
    repos = p.gitRepos.map(pickRepoInfo);
  }

  const targets = repos.filter((repo) => !isGitRepoExcluded(p, repo));
  await runWithLimit(targets, 3, async (repo) => {
    try {
      const status = await window.electronAPI.getGitStatus(repo.path);
      repo.connected = Boolean(status?.connected);
      repo.error = repo.connected ? '' : status?.error || 'Git 상태를 확인할 수 없습니다.';
      if (repo.connected) {
        repo.branch = status.branch || repo.branch;
        repo.remote = status.remote || repo.remote;
      }
      repo.files = repo.connected ? status.files || [] : [];
      repo.changedCount = repo.connected ? status.changedCount || 0 : 0;
      repo.stagedCount = repo.connected ? status.stagedCount || 0 : 0;
    } catch (error) {
      Object.assign(repo, { connected: false, error: error?.message || 'Git 상태를 확인할 수 없습니다.', files: [], changedCount: 0, stagedCount: 0 });
    }
  });
  if (p.projectPath !== checkedPath) return false;

  p.gitRepos = repos;
  p.gitReposTruncated = truncated;
  const connectedCount = targets.filter((repo) => repo.connected).length;
  p.gitStatus = connectedCount ? 'connected' : 'disconnected';
  p.gitStatusError = connectedCount ? '' : targets.length ? GIT_REPOS_NOT_FOUND : GIT_REPOS_ALL_EXCLUDED;
  p.gitStatusDetails = null;
  return true;
}

// 프로젝트 경로의 Git 상태를 조회합니다.
// 같은 경로를 이미 확인했으면 force가 아닌 이상 다시 조회하지 않습니다.
// 프로젝트 경로가 저장소면 단일 저장소로, 아니면 하위 폴더(깊이 1)의 저장소를 묶어 조회합니다.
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
    if (result.connected || !window.electronAPI.discoverGitRepos) {
      p.gitStatus = result.connected ? 'connected' : 'disconnected';
      p.gitStatusError = result.error || '';
      p.gitStatusDetails = result.connected ? result : null;
      clearGitReposCache(p);
    } else {
      await checkSubRepos(p, checkedPath, force);
    }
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
