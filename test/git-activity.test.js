// 기간별 Git 활동 조회(shared/git-activity.js)와 보고 기간 계산(src/report-period.js),
// MCP git_activity 업무 로직을 임시 Git 저장소로 확인합니다.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs/promises');
const { execFileSync } = require('node:child_process');

const period = require('../src/report-period');
const { readGitPeriodLog, parsePeriodLog } = require('../shared/git-activity');

let root;
let repo;
let todoDir;
let service;

function git(args, env = {}) {
  return execFileSync('git', ['-C', repo, ...args], { env: Object.assign({}, process.env, env), windowsHide: true }).toString();
}

async function commitAt(fileName, message, date, author = '나 <me@example.com>') {
  await fs.writeFile(path.join(repo, fileName), message + '\n', 'utf8');
  git(['add', fileName]);
  const [name, email] = author.replace('>', '').split(' <');
  git(['commit', '-q', '-m', message], {
    GIT_AUTHOR_NAME: name,
    GIT_AUTHOR_EMAIL: email,
    GIT_AUTHOR_DATE: date + 'T10:00:00',
    GIT_COMMITTER_NAME: name,
    GIT_COMMITTER_EMAIL: email,
    GIT_COMMITTER_DATE: date + 'T10:00:00'
  });
}

test.before(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'vibetodo-git-'));
  repo = path.join(root, 'repo');
  todoDir = path.join(repo, 'todo');
  await fs.mkdir(todoDir, { recursive: true });
  await fs.mkdir(path.join(root, 'empty'), { recursive: true });
  git(['init', '-q', '-b', 'main']);
  git(['config', 'user.email', 'me@example.com']);
  git(['config', 'user.name', '나']);
  git(['config', 'commit.gpgsign', 'false']);

  await commitAt('a.txt', 'feat: 지난 기간 기능', '2026-11-05');
  await commitAt('b.txt', 'feat: 이번 기간 기능', '2026-11-16');
  await commitAt('c.txt', 'fix: 이번 기간 수정', '2026-11-18');
  await commitAt('d.txt', 'docs: 다른 사람 문서', '2026-11-17', '남 <other@example.com>');
  await commitAt('e.txt', '접두사 없는 커밋', '2026-11-19');

  await fs.writeFile(
    path.join(todoDir, '00-project-main.md'),
    '# 메인\n\n- [x] 기간 안 회의 [due:2026-11-17T09:00]\n- [ ] 기간 밖 회의 [due:2026-11-25T09:00]\n- [ ] 기한 없는 일\n',
    'utf8'
  );

  process.env.VIBETODO_WORKSPACE_FILE = path.join(root, 'workspace.json');
  await fs.writeFile(
    process.env.VIBETODO_WORKSPACE_FILE,
    JSON.stringify({
      selectedProjectId: 'p1',
      projects: [
        { id: 'p1', name: '깃프로젝트', projectPath: repo, folderPath: todoDir, files: [] },
        { id: 'p2', name: '경로없음', projectPath: '', folderPath: '', files: [] },
        { id: 'p3', name: '깃아님', projectPath: path.join(root, 'empty'), folderPath: '', files: [] }
      ]
    }),
    'utf8'
  );
  service = require('../mcp/todo-service');
});

test.after(async () => {
  delete process.env.VIBETODO_WORKSPACE_FILE;
  await fs.rm(root, { recursive: true, force: true });
});

test('보고 기간은 가장 최근 목요일로 끝나는 7일이다', () => {
  // 2026-11-20은 금요일이다.
  const friday = new Date(2026, 10, 20, 15, 0);
  assert.deepStrictEqual(period.reportPeriod(0, friday), { start: '2026-11-13', end: '2026-11-19' });
  assert.deepStrictEqual(period.reportPeriod(1, friday), { start: '2026-11-06', end: '2026-11-12' });
  // 목요일 당일은 그날이 기간의 끝이다.
  assert.deepStrictEqual(period.reportPeriod(0, new Date(2026, 10, 19, 9, 0)), { start: '2026-11-13', end: '2026-11-19' });
  assert.deepStrictEqual(period.presetPeriod('last-7', friday), { start: '2026-11-14', end: '2026-11-20' });
  assert.deepStrictEqual(period.presetPeriod('last-month', friday), { start: '2026-10-01', end: '2026-10-31' });
  assert.strictEqual(period.presetPeriod('custom', friday), null);
});

test('커밋 메시지 접두사로 유형을 나눈다', () => {
  assert.strictEqual(period.commitType('feat: 기능'), '기능');
  assert.strictEqual(period.commitType('[fix] : 수정'), '수정');
  assert.strictEqual(period.commitType('그냥 메시지'), '기타');
});

test('git log 출력에서 커밋과 파일을 나눈다', () => {
  const parsed = parsePeriodLog('abc123\t2026-11-16\tfeat: 하나\ta\nsrc/a.js\n\ndef456\t2026-11-17\tfix: 둘\nsrc/a.js\nsrc/b.js\n');
  assert.strictEqual(parsed.commits.length, 2);
  assert.strictEqual(parsed.commits[0].message, 'feat: 하나\ta');
  assert.deepStrictEqual(parsed.commits[1].files, ['src/a.js', 'src/b.js']);
  assert.deepStrictEqual(parsed.files, ['src/a.js', 'src/b.js']);
});

test('기간과 내 계정으로 커밋을 거른다', async () => {
  const mine = await readGitPeriodLog({ folderPath: repo, since: '2026-11-13', until: '2026-11-19', onlyMine: true, noMerges: true });
  assert.strictEqual(mine.ok, true);
  assert.strictEqual(mine.authorFilter, 'me@example.com');
  assert.deepStrictEqual(mine.commits.map((c) => c.message), ['접두사 없는 커밋', 'fix: 이번 기간 수정', 'feat: 이번 기간 기능']);

  const all = await readGitPeriodLog({ folderPath: repo, since: '2026-11-13', until: '2026-11-19' });
  assert.strictEqual(all.commits.length, 4);
});

test('잘못된 조건과 Git 저장소가 아닌 폴더는 오류로 돌려준다', async () => {
  assert.strictEqual((await readGitPeriodLog({ folderPath: repo, since: '2026-11-13' })).ok, false);
  assert.match((await readGitPeriodLog({ folderPath: repo, since: '11/13', until: '2026-11-19' })).error, /YYYY-MM-DD/);
  assert.match((await readGitPeriodLog({ folderPath: repo, since: '2026-11-20', until: '2026-11-19' })).error, /늦습니다/);
  const notRepo = await fs.mkdtemp(path.join(os.tmpdir(), 'vibetodo-norepo-'));
  try {
    assert.strictEqual((await readGitPeriodLog({ folderPath: notRepo, since: '2026-11-13', until: '2026-11-19' })).ok, false);
  } finally {
    await fs.rm(notRepo, { recursive: true, force: true });
  }
});

test('git_activity가 모든 프로젝트의 커밋·요약·일정을 모은다', async () => {
  const report = await service.gitActivityReport({ start: '2026-11-13', end: '2026-11-19' });
  assert.strictEqual(report.period.key, 'custom');
  assert.deepStrictEqual(report.skippedProjects, ['경로없음']);

  const ok = report.projects.find((p) => p.project === '깃프로젝트');
  assert.strictEqual(ok.commitCount, 3);
  assert.strictEqual(ok.allAuthors, false);
  assert.strictEqual(ok.commits[0].files, undefined);
  assert.strictEqual(report.projects.find((p) => p.project === '깃아님').ok, false);

  assert.deepStrictEqual(report.summary, { totalCommits: 3, projectCount: 1, activeDays: 3, typeCounts: { 기타: 1, 수정: 1, 기능: 1 } });
  assert.strictEqual(report.schedule.total, 1);
  assert.strictEqual(report.schedule.items[0].title, '기간 안 회의');
  assert.strictEqual(report.schedule.done, 1);
});

test('git_activity는 프리셋·프로젝트·파일 옵션을 따른다', async () => {
  const report = await service.gitActivityReport({ project: '깃프로젝트', period: 'period-1', includeFiles: true, onlyMine: false, now: new Date(2026, 10, 27) });
  assert.deepStrictEqual(report.period, { key: 'period-1', label: '직전 보고 기간', start: '2026-11-13', end: '2026-11-19' });
  assert.strictEqual(report.projects.length, 1);
  assert.strictEqual(report.projects[0].commitCount, 4);
  assert.ok(report.projects[0].commits.every((c) => Array.isArray(c.files) && c.files.length === 1));

  await assert.rejects(() => service.gitActivityReport({ period: 'yesterday' }), /period는/);
  await assert.rejects(() => service.gitActivityReport({ start: '2026-11-13' }), /함께/);
});
