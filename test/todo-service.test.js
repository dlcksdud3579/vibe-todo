// MCP 업무 로직을 임시 워크스페이스와 임시 TODO 폴더로 끝까지 돌려 봅니다.
// VIBETODO_WORKSPACE_FILE로 사본 위치를 바꿀 수 있어 실제 앱 데이터는 건드리지 않습니다.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs/promises');

let root;
let todoDir;
let vaultDir;
let service;

test.before(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'vibetodo-test-'));
  todoDir = path.join(root, 'todo');
  vaultDir = path.join(root, 'vault');
  await fs.mkdir(todoDir, { recursive: true });
  await fs.mkdir(vaultDir, { recursive: true });

  await fs.writeFile(
    path.join(todoDir, '00-project-main.md'),
    '# 메인 TODO\n\n- [ ] [high] 첫 번째 할 일 (1h)\n- [x] 끝난 일\n- [>] 보류한 일\n',
    'utf8'
  );

  process.env.VIBETODO_WORKSPACE_FILE = path.join(root, 'workspace.json');
  await fs.writeFile(
    process.env.VIBETODO_WORKSPACE_FILE,
    JSON.stringify({
      savedAt: new Date().toISOString(),
      selectedProjectId: 'p1',
      vaultPath: vaultDir,
      projects: [{ id: 'p1', name: '테스트프로젝트', description: '설명', projectPath: root, folderPath: todoDir, notes: [], files: [] }]
    }),
    'utf8'
  );

  // 환경 변수를 세운 뒤에 불러야 사본 경로가 반영됩니다.
  service = require('../mcp/todo-service');
});

test.after(async () => {
  delete process.env.VIBETODO_WORKSPACE_FILE;
  await fs.rm(root, { recursive: true, force: true });
});

test('list_projects가 TODO 폴더 경로를 돌려준다', async () => {
  const result = await service.listProjects();
  assert.strictEqual(result.projects.length, 1);
  assert.strictEqual(result.projects[0].name, '테스트프로젝트');
  assert.strictEqual(result.projects[0].todoFolder, todoDir);
});

test('list_todos가 디스크에서 TODO를 읽고 ref를 붙인다', async () => {
  const result = await service.listTodos({});
  assert.strictEqual(result.count, 3);
  assert.strictEqual(result.todos[0].ref, '00-project-main.md#2');
  assert.strictEqual(result.todos[0].title, '첫 번째 할 일');
  assert.strictEqual(result.todos[0].priority, 'high');
});

test('list_todos의 필터가 동작한다', async () => {
  assert.strictEqual((await service.listTodos({ status: 'done' })).count, 1);
  assert.strictEqual((await service.listTodos({ includeDone: false })).count, 2);
  assert.strictEqual((await service.listTodos({ query: '첫 번째' })).count, 1);
  assert.strictEqual((await service.listTodos({ priority: 'high' })).count, 1);
});

test('없는 프로젝트를 고르면 등록된 이름을 알려준다', async () => {
  await assert.rejects(() => service.listTodos({ project: '없는프로젝트' }), /등록된 프로젝트: 테스트프로젝트/);
});

test('add_todo가 파일 끝에 줄을 추가한다', async () => {
  const result = await service.addTodo({ title: '추가한 할 일', priority: 'low', estimate: '30m' });
  assert.strictEqual(result.ok, true);

  const content = await fs.readFile(path.join(todoDir, '00-project-main.md'), 'utf8');
  assert.ok(content.includes('- [ ] [low] 추가한 할 일 (30m)'), content);
  assert.strictEqual((await service.listTodos({})).count, 4);
});

test('set_todo_status가 해당 줄만 바꾼다', async () => {
  const before = await fs.readFile(path.join(todoDir, '00-project-main.md'), 'utf8');
  const result = await service.setTodoStatus({ ref: '00-project-main.md#2', status: 'done' });

  assert.strictEqual(result.before, 'todo');
  assert.strictEqual(result.todo.status, 'done');

  const after = await fs.readFile(path.join(todoDir, '00-project-main.md'), 'utf8');
  const beforeLines = before.split('\n');
  const afterLines = after.split('\n');
  const changed = afterLines.filter((line, index) => line !== beforeLines[index]);
  assert.strictEqual(changed.length, 1, '한 줄만 바뀌어야 합니다: ' + JSON.stringify(changed));
  assert.ok(changed[0].includes('[x]'), changed[0]);
});

test('doing 상태는 파일에 남길 수 없으므로 거부한다', async () => {
  await assert.rejects(() => service.setTodoStatus({ ref: '00-project-main.md#2', status: 'doing' }), /doing/);
});

test('제목이 달라진 ref는 거부한다', async () => {
  await assert.rejects(
    () => service.setTodoStatus({ ref: '00-project-main.md#2', title: '다른 제목', status: 'done' }),
    /참조한 줄의 내용이 달라졌습니다/
  );
});

test('update_todo가 준 값만 바꾼다', async () => {
  const result = await service.updateTodo({ ref: '00-project-main.md#2', newTitle: '제목 변경', due: '2026-12-01' });
  assert.strictEqual(result.todo.title, '제목 변경');
  assert.strictEqual(result.todo.due, '2026-12-01');
  assert.strictEqual(result.todo.priority, 'high', '건드리지 않은 우선순위는 유지돼야 합니다.');
});

test('title로 TODO를 찾아 지운다', async () => {
  const before = (await service.listTodos({})).count;
  const result = await service.deleteTodo({ title: '추가한 할 일' });
  assert.strictEqual(result.ok, true);
  assert.strictEqual((await service.listTodos({})).count, before - 1);
});

test('title이 여러 개에 걸리면 ref 후보를 알려준다', async () => {
  await service.addTodo({ title: '중복 항목 하나' });
  await service.addTodo({ title: '중복 항목 둘' });
  await assert.rejects(() => service.deleteTodo({ title: '중복 항목' }), /ref로 지정해주세요/);
});

test('project_summary가 진행률을 센다', async () => {
  const summary = await service.projectSummary({});
  assert.strictEqual(summary.total, summary.done + summary.todo + summary.hold);
  assert.strictEqual(summary.progress, Math.round((summary.done / summary.total) * 100));
});

test('메모를 쓰고 다시 읽는다', async () => {
  const written = await service.writeNote({ kind: 'project', content: '# 관리사항\n\n확인할 것\n' });
  assert.ok(written.relativePath.startsWith('VibeTodo/테스트프로젝트/'), written.relativePath);

  const read = await service.readNote({ kind: 'project' });
  assert.strictEqual(read.exists, true);
  assert.ok(read.content.includes('확인할 것'));

  const listed = await service.listNotes({});
  assert.strictEqual(listed.notes.length, 1);
});

test('아직 없는 메모는 빈 내용으로 돌려준다', async () => {
  const read = await service.readNote({ kind: 'todo', title: '없는 메모', date: '2026-11-06' });
  assert.strictEqual(read.exists, false);
  assert.strictEqual(read.content, '');
});

test('Vault 밖을 가리키는 경로는 막는다', async () => {
  await assert.rejects(() => service.readNote({ relativePath: '../밖으로.md' }), /허용되지 않은 메모 경로/);
});
