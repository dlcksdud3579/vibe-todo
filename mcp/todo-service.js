// MCP 서버가 쓰는 업무 로직입니다. MCP 프로토콜과 분리해 Node로 바로 테스트할 수 있습니다.
// 앱과 같은 파서·직렬화기(src/markdown.js)를 써서 앱이 쓰는 것과 같은 Markdown을 만듭니다.
const todoFolder = require('../shared/todo-folder');
const markdown = require('../src/markdown');
const workspaceStore = require('../electron/workspace-store');
const notePaths = require('../electron/note-paths');
const noteStore = require('../electron/note-store');
const gitActivity = require('../shared/git-activity');
const reportPeriodLib = require('../src/report-period');

// Markdown 체크박스는 세 가지 표식만 표현할 수 있습니다.
// 앱 화면의 'doing'(진행 중)은 파일에 남지 않고 다시 읽으면 'todo'가 되므로 받지 않습니다.
const WRITABLE_STATUSES = ['todo', 'hold', 'done'];
const PRIORITIES = ['high', 'medium', 'low'];

class ServiceError extends Error {}

function fail(message) {
  throw new ServiceError(message);
}

// TODO 하나를 가리키는 참조입니다.
// 앱의 id는 파일을 읽을 때마다 새로 만들어져 프로세스 사이에서 쓸 수 없으므로 파일+줄번호를 씁니다.
function todoRef(fileName, lineIndex) {
  return fileName + '#' + lineIndex;
}

function parseRef(ref) {
  const raw = String(ref || '').trim();
  const at = raw.lastIndexOf('#');
  const lineIndex = Number(raw.slice(at + 1));
  if (at <= 0 || !Number.isInteger(lineIndex) || lineIndex < 0) {
    fail('TODO 참조 형식이 올바르지 않습니다: "' + ref + '". "파일이름.md#줄번호" 형식이어야 합니다.');
  }
  return { fileName: raw.slice(0, at), lineIndex };
}

async function loadWorkspace() {
  const result = await workspaceStore.readWorkspace();
  if (!result.ok) fail(result.error);
  return result.workspace;
}

// 프로젝트를 id → 이름(대소문자 무시) → 이름 부분 일치 순으로 찾습니다.
function findProject(workspace, key) {
  const projects = workspace.projects || [];
  if (!projects.length) fail('등록된 프로젝트가 없습니다. VibeTodo 앱에서 프로젝트를 먼저 추가해주세요.');

  const raw = String(key || '').trim();
  if (!raw) {
    return projects.find((p) => p.id === workspace.selectedProjectId) || projects[0];
  }

  const byId = projects.find((p) => p.id === raw);
  if (byId) return byId;

  const lower = raw.toLowerCase();
  const exact = projects.filter((p) => String(p.name || '').toLowerCase() === lower);
  if (exact.length === 1) return exact[0];

  const partial = projects.filter((p) => String(p.name || '').toLowerCase().includes(lower));
  if (partial.length === 1) return partial[0];
  if (partial.length > 1) {
    fail('"' + raw + '"에 해당하는 프로젝트가 여럿입니다: ' + partial.map((p) => p.name).join(', '));
  }
  fail('"' + raw + '" 프로젝트를 찾을 수 없습니다. 등록된 프로젝트: ' + projects.map((p) => p.name).join(', '));
}

function requireFolder(project) {
  if (!project.folderPath) {
    fail('"' + project.name + '" 프로젝트에 TODO 폴더가 연결돼 있지 않습니다. 앱에서 TODO 경로를 지정해주세요.');
  }
  return project.folderPath;
}

// 디스크에서 TODO 폴더를 새로 읽어 파싱합니다. 앱 메모리 상태는 참조하지 않습니다.
async function loadFiles(project) {
  const result = await todoFolder.readTodoFolder(requireFolder(project));
  if (!result.ok) fail(result.error);
  return result.files.map((file) => Object.assign({}, file, { todos: markdown.parseMarkdown(file.content) }));
}

function serializeTodo(file, todo) {
  return {
    ref: todoRef(file.fileName, todo.lineIndex),
    file: file.fileName,
    line: todo.lineIndex,
    title: todo.title,
    status: todo.status,
    priority: todo.priority,
    estimate: todo.estimate || '',
    due: todo.due || '',
    kind: todo.kind === 'table' ? 'table' : 'list'
  };
}

function pickFile(files, fileName) {
  if (!fileName) {
    const main = files.find((f) => f.isMain) || files[0];
    if (!main) fail('TODO 폴더에 Markdown 파일이 없습니다.');
    return main;
  }
  const wanted = String(fileName).toLowerCase();
  const found = files.find((f) => f.fileName.toLowerCase() === wanted || f.name.toLowerCase() === wanted);
  if (!found) {
    fail('"' + fileName + '" 파일을 찾을 수 없습니다. 있는 파일: ' + files.map((f) => f.fileName).join(', '));
  }
  return found;
}

// 참조가 가리키는 TODO를 찾습니다. title을 함께 주면 줄 내용이 그대로인지 확인합니다.
// 다른 쪽에서 파일을 고쳐 줄이 밀렸을 때 엉뚱한 줄을 건드리지 않도록 하는 장치입니다.
function locateTodo(files, { ref, title }) {
  if (ref) {
    const { fileName, lineIndex } = parseRef(ref);
    const file = files.find((f) => f.fileName.toLowerCase() === fileName.toLowerCase());
    if (!file) fail('"' + fileName + '" 파일을 찾을 수 없습니다.');
    const todo = file.todos.find((t) => t.lineIndex === lineIndex);
    if (!todo) {
      fail(fileName + ' ' + lineIndex + '번 줄에 TODO가 없습니다. 파일이 바뀌었을 수 있으니 list_todos로 참조를 다시 받아주세요.');
    }
    if (title && todo.title !== title) {
      fail('참조한 줄의 내용이 달라졌습니다. 기대: "' + title + '", 현재: "' + todo.title + '". list_todos로 참조를 다시 받아주세요.');
    }
    return { file, todo };
  }

  if (!title) fail('ref 또는 title 중 하나는 지정해야 합니다.');
  const lower = String(title).toLowerCase();
  const matches = [];
  files.forEach((file) => {
    file.todos.forEach((todo) => {
      if (String(todo.title).toLowerCase().includes(lower)) matches.push({ file, todo });
    });
  });
  if (!matches.length) fail('"' + title + '"에 해당하는 TODO를 찾을 수 없습니다.');
  if (matches.length > 1) {
    const refs = matches.map((m) => todoRef(m.file.fileName, m.todo.lineIndex)).join(', ');
    fail('"' + title + '"에 해당하는 TODO가 ' + matches.length + '개입니다. ref로 지정해주세요: ' + refs);
  }
  return matches[0];
}

// 해당 줄만 다시 씁니다.
// 앱처럼 파일 전체를 재직렬화하면 손대지 않은 줄까지 형식이 바뀌므로 변경 범위를 좁혔습니다.
async function writeTodoLine(project, file, todo) {
  const lines = (file.content || '').split(/\r?\n/);
  lines[todo.lineIndex] = markdown.markdownLine(todo);
  const content = lines.join('\n');
  const result = await todoFolder.writeMarkdownFile({
    folderPath: project.folderPath,
    fileName: file.fileName,
    content
  });
  if (!result.ok) fail(result.error);
  file.content = content;
}

function validateStatus(status) {
  if (!WRITABLE_STATUSES.includes(status)) {
    fail(
      'status는 ' +
        WRITABLE_STATUSES.join(', ') +
        " 중 하나여야 합니다. ('doing'은 Markdown 체크박스로 표현할 수 없어 파일에 저장되지 않습니다.)"
    );
  }
  return status;
}

function validatePriority(priority) {
  if (priority !== undefined && priority !== null && !PRIORITIES.includes(priority)) {
    fail('priority는 ' + PRIORITIES.join(', ') + ' 중 하나여야 합니다.');
  }
  return priority;
}

// --- 도구 구현 ---

// 사용자가 하위 저장소 합산에서 뺀 저장소(relPath) 목록입니다. 값이 없거나 형식이 다르면 빈 목록입니다.
function repoExcludes(p) {
  return Array.isArray(p?.gitRepoExcludes) ? p.gitRepoExcludes.filter((item) => typeof item === 'string') : [];
}

async function listProjects() {
  const workspace = await loadWorkspace();
  return {
    savedAt: workspace.savedAt,
    selectedProjectId: workspace.selectedProjectId,
    vaultPath: workspace.vaultPath || '',
    projects: (workspace.projects || []).map((p) => ({
      id: p.id,
      name: p.name,
      description: p.description || '',
      projectPath: p.projectPath || '',
      todoFolder: p.folderPath || '',
      closed: Boolean(p.closed),
      gitRepoExcludes: repoExcludes(p),
      fileCount: (p.files || []).length
    }))
  };
}

async function listTodos({ project: projectKey, file, status, priority, query, includeDone = true } = {}) {
  const workspace = await loadWorkspace();
  const project = findProject(workspace, projectKey);
  const files = await loadFiles(project);

  const wanted = file ? [pickFile(files, file)] : files;
  const todos = [];
  wanted.forEach((f) => {
    f.todos.forEach((todo) => {
      if (status && todo.status !== status) return;
      if (priority && todo.priority !== priority) return;
      if (!includeDone && todo.status === 'done') return;
      if (query && !String(todo.title).toLowerCase().includes(String(query).toLowerCase())) return;
      todos.push(serializeTodo(f, todo));
    });
  });

  return {
    project: project.name,
    todoFolder: project.folderPath,
    files: files.map((f) => ({ fileName: f.fileName, isMain: f.isMain, todoCount: f.todos.length })),
    count: todos.length,
    todos
  };
}

async function projectSummary({ project: projectKey } = {}) {
  const workspace = await loadWorkspace();
  const project = findProject(workspace, projectKey);
  const files = await loadFiles(project);
  const all = files.flatMap((f) => f.todos);
  const count = (status) => all.filter((t) => t.status === status).length;
  const done = count('done');

  const next = files
    .flatMap((f) => f.todos.filter((t) => t.status === 'todo').map((t) => serializeTodo(f, t)))
    .sort((a, b) => PRIORITIES.indexOf(a.priority) - PRIORITIES.indexOf(b.priority))
    .slice(0, 5);

  return {
    project: project.name,
    description: project.description || '',
    projectPath: project.projectPath || '',
    todoFolder: project.folderPath,
    total: all.length,
    done,
    todo: count('todo'),
    hold: count('hold'),
    progress: all.length ? Math.round((done / all.length) * 100) : 0,
    next,
    notes: project.notes || []
  };
}

async function addTodo({
  project: projectKey,
  file,
  title,
  status = 'todo',
  priority = 'medium',
  estimate = '',
  due = ''
} = {}) {
  if (!String(title || '').trim()) fail('title은 필수입니다.');
  validateStatus(status);
  validatePriority(priority);

  const workspace = await loadWorkspace();
  const project = findProject(workspace, projectKey);
  const files = await loadFiles(project);
  const target = pickFile(files, file);

  const todo = { title: String(title).trim(), status, priority, estimate, due, prefix: '- ' };
  markdown.appendTodoLine(target, todo);

  const result = await todoFolder.writeMarkdownFile({
    folderPath: project.folderPath,
    fileName: target.fileName,
    content: target.content
  });
  if (!result.ok) fail(result.error);

  return { ok: true, project: project.name, todo: serializeTodo(target, todo) };
}

async function setTodoStatus({ project: projectKey, ref, title, status } = {}) {
  validateStatus(status);
  const workspace = await loadWorkspace();
  const project = findProject(workspace, projectKey);
  const files = await loadFiles(project);
  const located = locateTodo(files, { ref, title });

  const before = located.todo.status;
  located.todo.status = status;
  await writeTodoLine(project, located.file, located.todo);
  return { ok: true, project: project.name, before, todo: serializeTodo(located.file, located.todo) };
}

async function updateTodo({ project: projectKey, ref, title, newTitle, priority, estimate, due, status } = {}) {
  if (status !== undefined) validateStatus(status);
  validatePriority(priority);

  const workspace = await loadWorkspace();
  const project = findProject(workspace, projectKey);
  const files = await loadFiles(project);
  const located = locateTodo(files, { ref, title });
  const todo = located.todo;

  if (newTitle !== undefined) todo.title = String(newTitle).trim();
  if (priority !== undefined) todo.priority = priority;
  if (estimate !== undefined) todo.estimate = estimate;
  if (due !== undefined) todo.due = due;
  if (status !== undefined) todo.status = status;

  await writeTodoLine(project, located.file, todo);
  return { ok: true, project: project.name, todo: serializeTodo(located.file, todo) };
}

async function deleteTodo({ project: projectKey, ref, title } = {}) {
  const workspace = await loadWorkspace();
  const project = findProject(workspace, projectKey);
  const files = await loadFiles(project);
  const located = locateTodo(files, { ref, title });

  const lines = (located.file.content || '').split(/\r?\n/);
  lines.splice(located.todo.lineIndex, 1);
  const result = await todoFolder.writeMarkdownFile({
    folderPath: project.folderPath,
    fileName: located.file.fileName,
    content: lines.join('\n')
  });
  if (!result.ok) fail(result.error);

  return {
    ok: true,
    project: project.name,
    removed: { title: located.todo.title, file: located.file.fileName, line: located.todo.lineIndex }
  };
}

// --- Obsidian 메모 ---

function requireVault(workspace) {
  if (!workspace.vaultPath) {
    fail('Obsidian Vault 경로가 설정돼 있지 않습니다. 앱의 "Obsidian 연동"에서 지정해주세요.');
  }
  return workspace.vaultPath;
}

async function listNotes({ project: projectKey } = {}) {
  const workspace = await loadWorkspace();
  const project = findProject(workspace, projectKey);
  const result = await noteStore.listNotes({ vaultPath: requireVault(workspace), projectName: project.name });
  if (!result.ok) fail(result.error);
  return {
    project: project.name,
    notes: result.notes.map((n) => ({ name: n.name, relativePath: n.relativePath, modifiedAt: n.modifiedAt }))
  };
}

function resolveNoteTarget(workspace, { project: projectKey, relativePath, kind, title, date }) {
  if (relativePath) return relativePath;
  const projectName = kind === 'common' ? '' : findProject(workspace, projectKey).name;
  return notePaths.noteRelativePath({ projectName, kind, title, date });
}

async function readNote({ project: projectKey, relativePath, kind = 'project', title = '', date = '' } = {}) {
  const workspace = await loadWorkspace();
  const vaultPath = requireVault(workspace);
  const target = resolveNoteTarget(workspace, { project: projectKey, relativePath, kind, title, date });

  const result = await noteStore.readNote({ vaultPath, relativePath: target });
  if (!result.ok) fail(result.error);
  return { relativePath: target, exists: result.exists, modifiedAt: result.modifiedAt || '', content: result.content };
}

async function writeNote({
  project: projectKey,
  relativePath,
  kind = 'project',
  title = '',
  date = '',
  content = ''
} = {}) {
  const workspace = await loadWorkspace();
  const vaultPath = requireVault(workspace);
  const target = resolveNoteTarget(workspace, { project: projectKey, relativePath, kind, title, date });

  // 앱 밖에서 들어온 호출이라 충돌 검사 기준값이 없습니다. 그대로 덮어씁니다.
  const result = await noteStore.writeNote({ vaultPath, relativePath: target, content, force: true });
  if (!result.ok) fail(result.error);
  return { ok: true, relativePath: target, modifiedAt: result.modifiedAt };
}

// --- 기간별 Git 활동 ---

const PERIOD_PRESETS = reportPeriodLib.REPORT_PRESETS.filter(([key]) => key !== 'custom').map(([key]) => key);
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

// 프리셋 또는 start/end로 조회 기간을 정합니다. start/end를 주면 프리셋보다 우선합니다.
function resolvePeriod({ period, start, end, now = new Date() }) {
  if (start || end) {
    if (!DATE_ONLY.test(String(start || '')) || !DATE_ONLY.test(String(end || ''))) {
      fail('start와 end는 함께, YYYY-MM-DD 형식으로 주어야 합니다.');
    }
    if (start > end) fail('start가 end보다 늦습니다.');
    return { key: 'custom', label: '직접 지정', start, end };
  }
  const key = period || 'period-0';
  if (!PERIOD_PRESETS.includes(key)) fail('period는 ' + PERIOD_PRESETS.join(', ') + ' 중 하나여야 합니다.');
  const range = reportPeriodLib.presetPeriod(key, now);
  const label = reportPeriodLib.REPORT_PRESETS.find(([presetKey]) => presetKey === key)[1];
  return { key, label, start: range.start, end: range.end };
}

// 기한(due)이 기간 안에 드는 TODO를 모읍니다. 앱 보고 화면의 'TODO 일정'과 같은 기준입니다.
// 앱 대시보드에만 있는 일정(localStorage)은 앱 밖에서 읽을 수 없어 포함하지 않습니다.
async function periodSchedule(project, range) {
  if (!project.folderPath) return [];
  const result = await todoFolder.readTodoFolder(project.folderPath);
  if (!result.ok) return [];
  const rows = [];
  result.files.forEach((file) => {
    markdown.parseMarkdown(file.content).forEach((todo) => {
      const date = String(todo.due || '').slice(0, 10);
      if (!date || date < range.start || date > range.end) return;
      rows.push(Object.assign({ project: project.name, date }, serializeTodo(file, todo)));
    });
  });
  return rows;
}

async function gitActivityReport({
  project: projectKey,
  period,
  start,
  end,
  onlyMine = true,
  noMerges = true,
  includeFiles = false,
  includeSchedule = true,
  now
} = {}) {
  const range = resolvePeriod({ period, start, end, now });
  const workspace = await loadWorkspace();
  // 앱의 주간 Git 활동 화면처럼 기본은 모든 프로젝트를 봅니다.
  const targets = projectKey ? [findProject(workspace, projectKey)] : workspace.projects || [];
  if (!targets.length) fail('등록된 프로젝트가 없습니다. VibeTodo 앱에서 프로젝트를 먼저 추가해주세요.');

  const rows = await Promise.all(
    targets.map(async (p) => {
      const schedule = includeSchedule ? await periodSchedule(p, range) : [];
      if (!p.projectPath) return { project: p, skipped: true, schedule };
      // 프로젝트 경로가 하위 저장소를 담은 폴더면 저장소별 로그를 합칩니다(worktree 공통 커밋은 한 번만).
      const result = await gitActivity.readProjectGitActivity({
        projectPath: p.projectPath,
        excludes: repoExcludes(p),
        since: range.start,
        until: range.end,
        onlyMine,
        noMerges
      });
      return { project: p, result, schedule };
    })
  );

  const projects = rows.filter((row) => !row.skipped).map(({ project: p, result }) => {
    const repos = (result.repos || []).map((repo) => ({
      relPath: repo.relPath,
      branch: repo.branch,
      commitCount: repo.commitCount,
      ok: repo.ok,
      error: repo.error || ''
    }));
    if (!result.ok) {
      return { project: p.name, projectPath: p.projectPath, ok: false, error: result.error, single: Boolean(result.single), repos, commitCount: 0, commits: [] };
    }
    const missing = result.authorFiltersMissing || [];
    return {
      project: p.name,
      projectPath: p.projectPath,
      ok: true,
      single: Boolean(result.single),
      truncated: Boolean(result.truncated),
      repos,
      // user.email이 없는 저장소는 내 커밋만 골라낼 수 없어 그 저장소의 전체 커밋이 들어 있습니다.
      allAuthors: Boolean(result.authorFilterRequested) && missing.length > 0,
      authorFiltersMissing: missing,
      commitCount: result.commits.length,
      commits: result.commits.map((commit) => {
        const item = {
          hash: commit.hash,
          date: commit.date,
          message: commit.message,
          type: reportPeriodLib.commitType(commit.message),
          repo: commit.repo,
          branch: commit.branch
        };
        if (includeFiles) item.files = commit.files;
        return item;
      })
    };
  });

  const withCommits = projects.filter((p) => p.commitCount);
  const typeCounts = {};
  const days = new Set();
  withCommits.forEach((p) => p.commits.forEach((commit) => {
    typeCounts[commit.type] = (typeCounts[commit.type] || 0) + 1;
    days.add(commit.date);
  }));

  const schedule = rows
    .flatMap((row) => row.schedule)
    .sort((a, b) => a.date.localeCompare(b.date) || String(a.due).localeCompare(String(b.due)));

  return {
    period: range,
    filters: { onlyMine, noMerges },
    summary: {
      totalCommits: withCommits.reduce((sum, p) => sum + p.commitCount, 0),
      projectCount: withCommits.length,
      activeDays: days.size,
      typeCounts
    },
    projects,
    skippedProjects: rows.filter((row) => row.skipped).map((row) => row.project.name),
    schedule: includeSchedule
      ? { total: schedule.length, done: schedule.filter((row) => row.status === 'done').length, items: schedule }
      : undefined
  };
}

module.exports = {
  ServiceError,
  WRITABLE_STATUSES,
  PRIORITIES,
  todoRef,
  listProjects,
  listTodos,
  projectSummary,
  addTodo,
  setTodoStatus,
  updateTodo,
  deleteTodo,
  listNotes,
  readNote,
  writeNote,
  resolvePeriod,
  gitActivityReport
};
