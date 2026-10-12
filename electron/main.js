const { app, BrowserWindow, ipcMain, dialog, shell } = require('electron');
const path = require('path');
const { watch } = require('fs');
const fs = require('fs/promises');
const { spawn, execFile } = require('child_process');
const { noteRelativePath, resolveNotePath } = require('./note-paths');
const noteStore = require('./note-store');
const noteWatch = require('./note-watch');

// Python은 나중에 python/dist 아래에 PyInstaller 결과물을 넣어 연결합니다.
const PYTHON_BINARY = process.platform === 'win32' ? 'todo-bridge.exe' : 'todo-bridge';
const HOT_RELOAD_ENABLED = !app.isPackaged && process.argv.includes('--hot-reload');
const HOT_RELOAD_EXTENSIONS = new Set(['.html', '.css', '.js']);
let hotReloadWatcher = null;
let hotReloadTimer = null;

function startHotReload() {
  if (!HOT_RELOAD_ENABLED || hotReloadWatcher) return;

  const projectRoot = path.join(__dirname, '..');
  // src/ 아래 모듈까지 감시해야 하므로 재귀 감시를 먼저 시도합니다.
  // Linux는 재귀 감시를 지원하지 않아 루트만 감시하는 방식으로 물러섭니다.
  const onChange = (_eventType, fileName) => {
    if (!fileName || !HOT_RELOAD_EXTENSIONS.has(path.extname(fileName.toString()).toLowerCase())) return;

    clearTimeout(hotReloadTimer);
    hotReloadTimer = setTimeout(() => {
      BrowserWindow.getAllWindows().forEach((window) => {
        if (!window.isDestroyed()) window.webContents.reloadIgnoringCache();
      });
    }, 150);
  };

  try {
    hotReloadWatcher = watch(projectRoot, { persistent: false, recursive: true }, onChange);
  } catch {
    hotReloadWatcher = watch(projectRoot, { persistent: false }, onChange);
  }

  hotReloadWatcher.on('error', (error) => {
    console.warn(`[hot-reload] 파일 감시를 중단합니다: ${error.message}`);
    hotReloadWatcher?.close();
    hotReloadWatcher = null;
  });
}

function stopHotReload() {
  clearTimeout(hotReloadTimer);
  hotReloadTimer = null;
  hotReloadWatcher?.close();
  hotReloadWatcher = null;
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1440,
    height: 920,
    minWidth: 960,
    minHeight: 680,
    backgroundColor: '#0e131a',
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  win.loadFile(path.join(__dirname, '..', 'index.html'));
  win.once('ready-to-show', () => win.show());
}

function pythonPath() {
  return path.join(process.resourcesPath, 'python', PYTHON_BINARY);
}

ipcMain.handle('app:get-info', () => ({
  name: app.getName(),
  version: app.getVersion(),
  platform: process.platform,
  packaged: app.isPackaged
}));

ipcMain.handle('python:run', async (_event, { args = [], input = null } = {}) => {
  if (!app.isPackaged) {
    return { ok: false, error: '개발 모드에서는 아직 Python 브리지가 연결되지 않았습니다.' };
  }

  return new Promise((resolve) => {
    const child = spawn(pythonPath(), args, { windowsHide: true });
    let stdout = '';
    let stderr = '';
    if (input !== null) child.stdin.write(JSON.stringify(input));
    child.stdin.end();
    child.stdout.on('data', (chunk) => { stdout += chunk.toString(); });
    child.stderr.on('data', (chunk) => { stderr += chunk.toString(); });
    child.on('error', (error) => resolve({ ok: false, error: error.message }));
    child.on('close', (code) => resolve({ ok: code === 0, code, stdout, stderr }));
  });
});

ipcMain.handle('workspace:choose-folder', async (_event, { defaultPath } = {}) => {
  const result = await dialog.showOpenDialog({
    properties: ['openDirectory'],
    ...(defaultPath ? { defaultPath } : {})
  });
  return result.canceled ? null : result.filePaths[0];
});

async function validateDirectory(folderPath) {
  if (!folderPath || typeof folderPath !== 'string') {
    return { ok: false, error: '프로젝트 경로를 입력해주세요.' };
  }

  try {
    const resolvedPath = path.resolve(folderPath.trim());
    const stat = await fs.stat(resolvedPath);
    if (!stat.isDirectory()) return { ok: false, error: '선택한 경로가 폴더가 아닙니다.' };
    return { ok: true, path: resolvedPath };
  } catch {
    return { ok: false, error: '존재하거나 접근 가능한 프로젝트 폴더가 아닙니다.' };
  }
}

ipcMain.handle('workspace:validate-folder', async (_event, folderPath) => validateDirectory(folderPath));

ipcMain.handle('workspace:open-vscode', async (_event, folderPath) => {
  const validation = await validateDirectory(folderPath);
  if (!validation.ok) return validation;

  try {
    const normalizedPath = validation.path.replace(/\\/g, '/');
    const encodedPath = normalizedPath.split('/').map(encodeURIComponent).join('/');
    await shell.openExternal(`vscode://file/${encodedPath}`);
    return { ok: true };
  } catch (error) {
    return { ok: false, error: `VS Code를 열 수 없습니다. 설치 여부를 확인해주세요. (${error.message})` };
  }
});

ipcMain.handle('git:period-log', async (_event, { folderPath, since, until, onlyMine = false, noMerges = false } = {}) => {
  if (!folderPath || !since || !until) return { ok: false, error: 'Git 조회 조건이 부족합니다.' };
  // onlyMine이면 저장소에 설정된 내 계정(user.email)의 커밋만 조회합니다.
  // 이메일이 설정되어 있지 않으면 필터 없이 전체를 보여주고 authorFilter로 알립니다.
  const authorFilter = onlyMine ? await new Promise(resolve => execFile('git', ['-C', folderPath, 'config', 'user.email'], { windowsHide: true }, (error, stdout) => resolve(error ? '' : stdout.trim()))) : '';
  const authorArgs = authorFilter ? [`--author=${authorFilter}`] : [];
  // 병합 커밋은 작업 내용이 아니라 통합 기록이므로 필요 시 제외합니다.
  const mergeArgs = noMerges ? ['--no-merges'] : [];
  return new Promise((resolve) => {
    execFile('git', ['-C', folderPath, 'log', `--since=${since} 00:00`, `--until=${until} 23:59`, ...authorArgs, ...mergeArgs, '--date=short', '--pretty=format:%h%x09%ad%x09%s', '--name-only'], { windowsHide: true, maxBuffer: 1024 * 1024 }, (error, stdout, stderr) => {
      if (error) return resolve({ ok: false, error: stderr.trim() || 'Git 저장소가 아니거나 Git 로그를 읽을 수 없습니다.' });
      const lines = stdout.split(/\r?\n/), commits = [], files = new Set();
      let current = null;
      lines.forEach(line => { if (!line.trim()) return; if (/^\S+\t\d{4}-\d{2}-\d{2}\t/.test(line)) { const [hash, date, ...message] = line.split('\t'); current = { hash, date, message: message.join('\t'), files: [] }; commits.push(current); } else if (current) { current.files.push(line.trim()); files.add(line.trim()); } });
      resolve({ ok: true, commits, files: [...files], authorFilter, authorFilterRequested: Boolean(onlyMine) });
    });
  });
});

ipcMain.handle('git:is-repo', async (_event, folderPath) => {
  if (!folderPath) return { ok: false, connected: false, error: '폴더가 연결되지 않았습니다.' };
  return new Promise(resolve => {
    const runGit = (args, options = {}) => new Promise(done => execFile('git', ['-C', folderPath, ...args], { windowsHide: true, ...options }, (error, stdout, stderr) => done({ error, stdout, stderr })));
    (async () => {
      const repo = await runGit(['rev-parse', '--is-inside-work-tree']);
      if (repo.error || repo.stdout.trim() !== 'true') return resolve({ ok: true, connected: false, error: (repo.stderr || 'Git 저장소가 아닙니다.').trim() });
      const [root, branch, remote, status] = await Promise.all([
        runGit(['rev-parse', '--show-toplevel']),
        runGit(['branch', '--show-current']),
        runGit(['remote', 'get-url', 'origin']),
        runGit(['status', '--porcelain=v1'], { maxBuffer: 1024 * 1024 })
      ]);
      const files = status.stdout.split(/\r?\n/).filter(Boolean).map(line => ({
        path: line.slice(3),
        staged: line[0] !== ' ' && line[0] !== '?',
        modified: line[1] !== ' ' && line[1] !== '?',
        untracked: line[0] === '?' && line[1] === '?'
      }));
      resolve({ ok: true, connected: true, root: root.stdout.trim(), branch: branch.stdout.trim() || '(detached HEAD)', remote: remote.error ? '' : remote.stdout.trim(), files, stagedCount: files.filter(file => file.staged).length, changedCount: files.length });
    })().catch(error => resolve({ ok: false, connected: false, error: error.message }));
  });
});

ipcMain.handle('git:file-meta', async (_event, { folderPath, fileName } = {}) => {
  if (!folderPath || !fileName || path.basename(fileName) !== fileName || !fileName.toLowerCase().endsWith('.md')) return { ok: false, error: 'Markdown 파일 정보 조건이 부족합니다.' };
  const runGit = args => new Promise(resolve => execFile('git', ['-C', folderPath, ...args], { windowsHide: true, maxBuffer: 1024 * 1024 }, (error, stdout) => resolve(error ? '' : stdout)));
  const [latestOutput, blame] = await Promise.all([
    runGit(['log', '-1', '--date=short', '--format=%h%x09%ad%x09%an%x09%s', '--', fileName]),
    runGit(['blame', '--line-porcelain', '--', fileName])
  ]);
  const latestRaw = latestOutput.trim();
  const [latestHash = '', latestDate = '', latestAuthor = '', ...latestMessage] = latestRaw.split('\t');
  const latestCommit = latestHash ? { hash: latestHash, date: latestDate, author: latestAuthor, message: latestMessage.join('\t') } : null;
  const lineCommits = {};
  let lineNumber = null;
  let lineHash = '';
  blame.split(/\r?\n/).forEach(line => {
    const header = line.match(/^([0-9a-f^]+)\s+\d+\s+(\d+)(?:\s+\d+)?$/);
    if (header) { lineHash = header[1].replace(/^\^/, ''); lineNumber = Number(header[2]) - 1; lineCommits[lineNumber] = { hash: lineHash.slice(0, 7) }; }
    const author = line.match(/^author\s+(.+)$/);
    if (author && Number.isInteger(lineNumber)) lineCommits[lineNumber].author = author[1];
    const time = line.match(/^author-time\s+(\d+)$/);
    if (time && Number.isInteger(lineNumber)) lineCommits[lineNumber].date = new Date(Number(time[1]) * 1000).toISOString().slice(0, 10);
    const summary = line.match(/^summary\s+(.*)$/);
    if (summary && Number.isInteger(lineNumber)) lineCommits[lineNumber].message = summary[1];
  });
  return { ok: true, lastModified: latestDate, latestCommit, lineCommits };
});

ipcMain.handle('workspace:read-markdown-folder', async (_event, folderPath) => {
  if (!folderPath) return { ok: false, error: 'TODO 폴더가 지정되지 않았습니다.' };
  try {
    const mainFileName = '00-project-main.md';
    const mainFilePath = path.join(folderPath, mainFileName);
    try { await fs.access(mainFilePath); } catch {
      await fs.writeFile(mainFilePath, '# 프로젝트 메인 TODO\n\n## 목표\n\n프로젝트의 전체 목표와 방향을 작성하세요.\n\n## 핵심 TODO\n\n- [ ] 프로젝트 목표 정리\n- [ ] 다음 개발 단계 결정\n\n## 메모\n\n', 'utf8');
    }
    const entries = await fs.readdir(folderPath, { withFileTypes: true });
    const files = [];
    for (const entry of entries.filter(item => item.isFile() && item.name.toLowerCase().endsWith('.md'))) {
      const filePath = path.join(folderPath, entry.name);
      const content = await fs.readFile(filePath, 'utf8');
      const stat = await fs.stat(filePath);
      const isMain = entry.name.toLowerCase() === mainFileName;
      // 일반 문서나 README는 제외하되, 프로젝트 메인 TODO는 설명만 있어도 항상 표시합니다.
      if (!isMain && !/^\s*[-*+]\s+\[[ xX>]\]\s+.+$/m.test(content)) continue;
      files.push({ name: entry.name.replace(/\.md$/i, ''), fileName: entry.name, isMain, content, modifiedAt: stat.mtime.toISOString() });
    }
    files.sort((a, b) => Number(b.isMain) - Number(a.isMain) || a.name.localeCompare(b.name));
    return { ok: true, files };
  } catch (error) {
    return { ok: false, error: describeFsError(error, { folderPath, action: 'read' }) };
  }
});

// Node의 원시 오류(ENOENT 등) 대신 무엇을 해야 하는지 알 수 있는 메시지를 돌려줍니다.
function describeFsError(error, { folderPath = '', fileName = '', action = 'write' } = {}) {
  const where = folderPath ? ` (${folderPath})` : '';
  if (error?.code === 'ENOENT') {
    if (action === 'delete') return `파일을 찾을 수 없습니다: ${fileName}`;
    return `TODO 폴더를 찾을 수 없습니다${where}. 폴더가 옮겨졌거나 이름이 바뀌었는지 확인한 뒤 프로젝트 설정에서 TODO 경로를 다시 지정해주세요.`;
  }
  if (error?.code === 'ENOTDIR') return `TODO 경로가 폴더가 아닙니다${where}. 프로젝트 설정에서 TODO 경로를 다시 지정해주세요.`;
  if (error?.code === 'EEXIST') return `같은 이름의 파일이 이미 있습니다: ${fileName}`;
  if (error?.code === 'EACCES' || error?.code === 'EPERM') return `파일에 접근할 권한이 없습니다: ${fileName || folderPath}`;
  if (error?.code === 'EBUSY') return `다른 프로그램이 파일을 사용 중입니다: ${fileName || folderPath}`;
  return error?.message || '알 수 없는 오류가 발생했습니다.';
}

function safeMarkdownPath(folderPath, fileName) {
  const root = path.resolve(folderPath);
  const target = path.resolve(root, fileName);
  if (path.dirname(target) !== root || !target.toLowerCase().endsWith('.md')) throw new Error('허용되지 않은 Markdown 파일 경로입니다.');
  return target;
}

ipcMain.handle('workspace:write-markdown', async (_event, { folderPath, fileName, content }) => {
  try { await fs.writeFile(safeMarkdownPath(folderPath, fileName), content, 'utf8'); return { ok: true }; }
  catch (error) { return { ok: false, error: describeFsError(error, { folderPath, fileName, action: 'write' }) }; }
});

ipcMain.handle('workspace:create-markdown', async (_event, { folderPath, fileName, content = '' }) => {
  try { await fs.writeFile(safeMarkdownPath(folderPath, fileName), content, { encoding: 'utf8', flag: 'wx' }); return { ok: true }; }
  catch (error) { return { ok: false, error: describeFsError(error, { folderPath, fileName, action: 'create' }) }; }
});

ipcMain.handle('workspace:delete-markdown', async (_event, { folderPath, fileName }) => {
  try { await fs.unlink(safeMarkdownPath(folderPath, fileName)); return { ok: true }; }
  catch (error) { return { ok: false, error: describeFsError(error, { folderPath, fileName, action: 'delete' }) }; }
});

// --- Obsidian 메모 ---
// Vault는 평범한 마크다운 폴더라서 TODO 폴더와 같은 방식으로 읽고 씁니다.
// 경로 검증과 파일 처리는 note-paths.js / note-store.js에 있습니다.

ipcMain.handle('notes:path-for', async (_event, payload = {}) => {
  try { return { ok: true, relativePath: noteRelativePath(payload) }; }
  catch (error) { return { ok: false, error: error.message }; }
});

ipcMain.handle('notes:read', async (_event, payload = {}) => noteStore.readNote(payload));
ipcMain.handle('notes:write', async (_event, payload = {}) => {
  const result = await noteStore.writeNote(payload);
  // 앱이 방금 쓴 변경은 감시 알림에서 걸러냅니다.
  if (result.ok) noteWatch.markSelfWrite(result.modifiedAt);
  return result;
});

// 편집 중인 메모 파일을 지켜보다가 Obsidian 쪽 변경을 렌더러로 알립니다.
ipcMain.handle('notes:watch', async (event, payload = {}) =>
  noteWatch.watchNote(payload, (change) => {
    if (!event.sender.isDestroyed()) event.sender.send('notes:changed', change);
  })
);

ipcMain.handle('notes:unwatch', async () => noteWatch.stopWatch());
ipcMain.handle('notes:delete', async (_event, payload = {}) => noteStore.deleteNote(payload));
ipcMain.handle('notes:list', async (_event, payload = {}) => noteStore.listNotes(payload));

// Obsidian 앱에서 해당 노트를 엽니다. Vault가 Obsidian에 등록돼 있어야 합니다.
ipcMain.handle('notes:open-obsidian', async (_event, { vaultPath, relativePath } = {}) => {
  try {
    const target = resolveNotePath(vaultPath, relativePath);
    await shell.openExternal(`obsidian://open?path=${encodeURIComponent(target)}`);
    return { ok: true };
  } catch (error) {
    return { ok: false, error: `Obsidian을 열 수 없습니다. Vault가 Obsidian에 등록돼 있는지 확인해주세요. (${error.message})` };
  }
});

app.whenReady().then(() => {
  createWindow();
  startHotReload();
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('before-quit', stopHotReload);

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
