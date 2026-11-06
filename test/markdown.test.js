// Markdown 파서·직렬화기가 Node에서도 앱과 같게 동작하는지 확인합니다.
const test = require('node:test');
const assert = require('node:assert');
const markdown = require('../src/markdown');

test('목록형 체크박스를 TODO로 읽는다', () => {
  const todos = markdown.parseMarkdown('# 제목\n\n- [ ] [high] API 에러 처리 (1h) [due:2026-11-10]\n- [x] 완료한 일\n- [>] 보류한 일\n');

  assert.strictEqual(todos.length, 3);
  assert.deepStrictEqual(
    { title: todos[0].title, status: todos[0].status, priority: todos[0].priority, estimate: todos[0].estimate, due: todos[0].due, lineIndex: todos[0].lineIndex },
    { title: 'API 에러 처리', status: 'todo', priority: 'high', estimate: '1h', due: '2026-11-10', lineIndex: 2 }
  );
  assert.strictEqual(todos[1].status, 'done');
  assert.strictEqual(todos[2].status, 'hold');
});

test('표 행 체크박스도 TODO로 읽는다', () => {
  const todos = markdown.parseMarkdown('| 상태 | 작업 |\n| --- | --- |\n| [ ] T-1 | 로그인 구현 / 2시간 |\n');

  assert.strictEqual(todos.length, 1);
  assert.strictEqual(todos[0].kind, 'table');
  assert.strictEqual(todos[0].title, 'T-1 로그인 구현');
  assert.strictEqual(todos[0].estimate, '2시간');
});

test('읽은 TODO를 다시 쓰면 같은 값으로 되읽힌다', () => {
  const source = '- [ ] [high] API 에러 처리 (1h) [due:2026-11-10]';
  const [todo] = markdown.parseMarkdown(source);
  const [again] = markdown.parseMarkdown(markdown.markdownLine(todo));

  assert.deepStrictEqual(
    { title: again.title, status: again.status, priority: again.priority, estimate: again.estimate, due: again.due },
    { title: todo.title, status: todo.status, priority: todo.priority, estimate: todo.estimate, due: todo.due }
  );
});

test('표 행은 나머지 칸을 그대로 두고 상태 칸만 바뀐다', () => {
  const source = '| [ ] T-1 | 로그인 구현 / 2시간 | 선행 없음 |';
  const [todo] = markdown.parseMarkdown(source);
  todo.status = 'done';
  const line = markdown.markdownLine(todo);

  assert.ok(line.includes('[x]'), line);
  assert.ok(line.includes('선행 없음'), line);
});

test('appendTodoLine이 끝에 줄을 붙이고 lineIndex를 맞춘다', () => {
  const file = { content: '# 제목\n\n- [ ] 기존 할 일\n', todos: [] };
  const todo = { title: '새 할 일', status: 'todo', priority: 'medium', estimate: '', due: '', prefix: '- ' };
  markdown.appendTodoLine(file, todo);

  const lines = file.content.split('\n');
  assert.strictEqual(lines[todo.lineIndex], markdown.markdownLine(todo));
  assert.strictEqual(markdown.parseMarkdown(file.content).length, 2);
});
