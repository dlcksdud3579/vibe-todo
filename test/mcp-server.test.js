// MCP 서버를 실제로 띄워 stdio JSON-RPC로 초기화·도구 목록·도구 호출을 확인합니다.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs/promises');
const { spawn } = require('node:child_process');

const SERVER = path.join(__dirname, '..', 'mcp', 'server.js');

// 줄 단위 JSON-RPC로 서버와 주고받는 최소 클라이언트입니다.
function startServer(env) {
  const child = spawn(process.execPath, [SERVER], {
    env: Object.assign({}, process.env, env),
    stdio: ['pipe', 'pipe', 'pipe']
  });

  const pending = new Map();
  let buffer = '';
  let stderr = '';

  child.stderr.on('data', (chunk) => {
    stderr += chunk.toString();
  });

  child.stdout.on('data', (chunk) => {
    buffer += chunk.toString();
    let at;
    while ((at = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, at).trim();
      buffer = buffer.slice(at + 1);
      if (!line) continue;
      const message = JSON.parse(line);
      const resolve = pending.get(message.id);
      if (resolve) {
        pending.delete(message.id);
        resolve(message);
      }
    }
  });

  let nextId = 1;

  function send(method, params) {
    const id = nextId++;
    const promise = new Promise((resolve, reject) => {
      pending.set(id, resolve);
      setTimeout(() => reject(new Error('응답이 없습니다: ' + method + ' / stderr: ' + stderr)), 10000).unref();
    });
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n');
    return promise;
  }

  function notify(method, params) {
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, params }) + '\n');
  }

  return { child, send, notify, stop: () => child.kill() };
}

// 도구 결과는 JSON 문자열 한 덩어리로 옵니다.
function toolPayload(response) {
  return JSON.parse(response.result.content[0].text);
}

let root;
let todoDir;
let client;

test.before(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'vibetodo-mcp-'));
  todoDir = path.join(root, 'todo');
  await fs.mkdir(todoDir, { recursive: true });
  await fs.writeFile(path.join(todoDir, '00-project-main.md'), '# 메인\n\n- [ ] 서버 테스트용 할 일\n', 'utf8');

  const workspaceFile = path.join(root, 'workspace.json');
  await fs.writeFile(
    workspaceFile,
    JSON.stringify({
      selectedProjectId: 'p1',
      vaultPath: path.join(root, 'vault'),
      projects: [{ id: 'p1', name: 'mcp테스트', folderPath: todoDir, projectPath: root, notes: [], files: [] }]
    }),
    'utf8'
  );

  client = startServer({ VIBETODO_WORKSPACE_FILE: workspaceFile });

  const initialized = await client.send('initialize', {
    protocolVersion: '2024-11-05',
    capabilities: {},
    clientInfo: { name: 'test', version: '0' }
  });
  assert.strictEqual(initialized.result.serverInfo.name, 'vibetodo');
  client.notify('notifications/initialized', {});
});

test.after(() => {
  client?.stop();
  return fs.rm(root, { recursive: true, force: true });
});

test('tools/list가 도구 목록을 돌려준다', async () => {
  const response = await client.send('tools/list', {});
  const names = response.result.tools.map((t) => t.name);

  assert.ok(names.includes('list_projects'), names.join(', '));
  assert.ok(names.includes('add_todo'));
  assert.ok(names.includes('set_todo_status'));
  assert.ok(names.includes('git_activity'));
  response.result.tools.forEach((tool) => {
    assert.strictEqual(tool.inputSchema.type, 'object', tool.name + '에 입력 스키마가 있어야 합니다.');
    assert.ok(tool.description, tool.name + '에 설명이 있어야 합니다.');
  });
});

test('tools/call로 TODO를 읽고 추가한다', async () => {
  const listed = toolPayload(await client.send('tools/call', { name: 'list_todos', arguments: {} }));
  assert.strictEqual(listed.project, 'mcp테스트');
  assert.strictEqual(listed.count, 1);

  const added = toolPayload(
    await client.send('tools/call', { name: 'add_todo', arguments: { title: 'MCP로 추가', priority: 'high' } })
  );
  assert.strictEqual(added.ok, true);

  const content = await fs.readFile(path.join(todoDir, '00-project-main.md'), 'utf8');
  assert.ok(content.includes('- [ ] [high] MCP로 추가'), content);
});

test('git_activity를 MCP로 호출한다', async () => {
  const response = await client.send('tools/call', { name: 'git_activity', arguments: { start: '2026-11-13', end: '2026-11-19' } });
  assert.notStrictEqual(response.result.isError, true, response.result.content[0].text);
  const report = toolPayload(response);
  assert.strictEqual(report.period.start, '2026-11-13');
  // 임시 폴더는 Git 저장소가 아니므로 조회 실패가 프로젝트별로 담겨 온다.
  assert.strictEqual(report.projects[0].ok, false);
  assert.strictEqual(report.summary.totalCommits, 0);

  const bad = await client.send('tools/call', { name: 'git_activity', arguments: { period: 'nope' } });
  assert.strictEqual(bad.result.isError, true);
});

test('잘못된 인자는 isError와 함께 한국어 메시지로 돌아온다', async () => {
  const response = await client.send('tools/call', { name: 'add_todo', arguments: { title: '  ' } });
  assert.strictEqual(response.result.isError, true);
  assert.match(toolPayload(response).error, /title은 필수/);
});

test('없는 도구를 부르면 오류로 알린다', async () => {
  const response = await client.send('tools/call', { name: 'no_such_tool', arguments: {} });
  assert.strictEqual(response.result.isError, true);
  assert.match(toolPayload(response).error, /알 수 없는 도구/);
});
