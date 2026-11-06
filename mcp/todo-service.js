// MCP 서버가 쓰는 업무 로직입니다. MCP 프로토콜과 분리해 Node로 바로 테스트할 수 있습니다.
// 앱과 같은 파서·직렬화기(src/markdown.js)를 써서 앱이 쓰는 것과 같은 Markdown을 만듭니다.
const todoFolder = require('../shared/todo-folder');
const markdown = require('../src/markdown');
const workspaceStore = require('../electron/workspace-store');
const notePaths = require('../electron/note-paths');
const noteStore = require('../electron/note-store');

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
  writeNote
};
