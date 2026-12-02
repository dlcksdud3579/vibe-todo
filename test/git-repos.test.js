// 하위 Git 저장소 탐색(shared/git-repos.js)과 다중 저장소 기간 로그 합산(readProjectGitActivity)을
// 임시 폴더의 저장소·worktree로 확인합니다.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const os = require('node:os');
const fs = require('node:fs/promises');
const { execFileSync } = require('node:child_process');

const { discoverGitRepos, applyExcludes } = require('../shared/git-repos');
const { readProjectGitActivity, readGitPeriodLog } = require('../shared/git-activity');

let root;

function git(cwd, args, env = {}) {
  return execFileSync('git', ['-C', cwd, ...args], { env: Object.assign({}, process.env, env), windowsHide: true }).toString();
}

async function initRepo(dir) {
  await fs.mkdir(dir, { recursive: true });
  git(dir, ['init', '-q', '-b', 'main']);
  git(dir, ['config', 'user.email', 'me@example.com']);
  git(dir, ['config', 'user.name', '나']);
  git(dir, ['config', 'commit.gpgsign', 'false']);
}

async function commitAt(dir, fileName, message, date) {
  await fs.writeFile(path.join(dir, fileName), message + '\n', 'utf8');
  git(dir, ['add', fileName]);
  git(dir, ['commit', '-q', '-m', message], {
    GIT_AUTHOR_DATE: date + 'T10:00:00',
    GIT_COMMITTER_DATE: date + 'T10:00:00'
  });
}

test.before(async () => {
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'vibetodo-repos-'));
  const alpha = path.join(root, 'alpha');
  const beta = path.join(root, 'beta');

  await initRepo(alpha);
  await commitAt(alpha, 'a.txt', 'feat: 공통 커밋', '2026-11-16');
  git(alpha, ['remote', 'add', 'origin', 'https://example.com/alpha.git']);
  // alpha의 worktree. 공통 커밋을 그대로 물려받고, 자기 브랜치에 커밋을 하나 더 한다.
  git(alpha, ['worktree', 'add', '-q', '-b', 'feature', path.join(root, 'alpha-wt')]);
  await commitAt(path.join(root, 'alpha-wt'), 'w.txt', 'feat: worktree 커밋', '2026-11-18');

  await initRepo(beta);
  await commitAt(beta, 'b.txt', 'fix: 베타 수정', '2026-11-17');

  await initRepo(path.join(root, '.hidden'));
  await fs.mkdir(path.join(root, 'plain'), { recursive: true });
  await fs.writeFile(path.join(root, 'readme.txt'), '저장소 아님\n', 'utf8');
});

test.after(async () => {
  await fs.rm(root, { recursive: true, force: true });
});

test('하위 폴더에서 저장소와 worktree를 찾고 숨김·일반 폴더는 뺀다', async () => {
  const result = await discoverGitRepos(root);
  assert.strictEqual(result.ok, true);
  assert.strictEqual(result.single, false);
  assert.strictEqual(result.truncated, false);
  assert.deepStrictEqual(result.repos.map((r) => r.relPath), ['alpha', 'alpha-wt', 'beta']);

  const [alpha, wt, beta] = result.repos;
  assert.strictEqual(alpha.isWorktree, false);
  assert.strictEqual(wt.isWorktree, true);
  assert.strictEqual(alpha.branch, 'main');
  assert.strictEqual(wt.branch, 'feature');
  assert.strictEqual(alpha.remote, 'https://example.com/alpha.git');
  assert.strictEqual(beta.remote, '');
  assert.strictEqual(alpha.commonDir, wt.commonDir);
  assert.notStrictEqual(alpha.commonDir, beta.commonDir);
  assert.ok(path.isAbsolute(alpha.path));

  assert.strictEqual(result.groups.length, 2);
  const group = result.groups.find((g) => g.repos.length === 2);
  assert.strictEqual(group.name, 'alpha');
  assert.strictEqual(group.remote, 'https://example.com/alpha.git');
  assert.deepStrictEqual(group.repos.map((r) => r.relPath), ['alpha', 'alpha-wt']);
});

test('경로 자체가 저장소면 탐색하지 않고 단일 저장소로 돌려준다', async () => {
  const result = await discoverGitRepos(path.join(root, 'beta'));
  assert.strictEqual(result.ok, true);
  assert.strictEqual(result.single, true);
  assert.strictEqual(result.repos.length, 1);
  assert.strictEqual(result.repos[0].relPath, '.');
  assert.strictEqual(result.repos[0].name, 'beta');
  assert.strictEqual(result.groups.length, 1);
});

test('maxRepos를 넘으면 잘라내고 truncated를 알린다', async () => {
  const result = await discoverGitRepos(root, { maxRepos: 2 });
  assert.strictEqual(result.truncated, true);
  assert.deepStrictEqual(result.repos.map((r) => r.relPath), ['alpha', 'alpha-wt']);
});

test('경로가 없거나 저장소가 없으면 알맞게 돌려준다', async () => {
  assert.strictEqual((await discoverGitRepos('')).ok, false);
  const missing = await discoverGitRepos(path.join(root, 'no-such-dir'));
  assert.strictEqual(missing.ok, false);
  assert.match(missing.error, /찾을 수 없습니다/);
  const empty = await discoverGitRepos(path.join(root, 'plain'));
  assert.deepStrictEqual({ ok: empty.ok, repos: empty.repos, groups: empty.groups }, { ok: true, repos: [], groups: [] });
});

test('applyExcludes는 relPath로 저장소를 뺀다', async () => {
  const { repos } = await discoverGitRepos(root);
  assert.deepStrictEqual(applyExcludes(repos, ['beta']).map((r) => r.relPath), ['alpha', 'alpha-wt']);
  assert.strictEqual(applyExcludes(repos).length, 3);
  assert.strictEqual(applyExcludes(repos, ['없는폴더']).length, 3);
});

test('기간 로그에 전체 해시가 함께 실린다', async () => {
  const log = await readGitPeriodLog({ folderPath: path.join(root, 'beta'), since: '2026-11-13', until: '2026-11-19' });
  assert.strictEqual(log.ok, true);
  assert.match(log.commits[0].fullHash, /^[0-9a-f]{40}$/);
  assert.ok(log.commits[0].fullHash.startsWith(log.commits[0].hash));
});

test('다중 저장소 로그를 합치고 worktree의 공통 커밋은 한 번만 센다', async () => {
  const result = await readProjectGitActivity({ projectPath: root, since: '2026-11-13', until: '2026-11-19', onlyMine: true });
  assert.strictEqual(result.ok, true);
  assert.strictEqual(result.single, false);
  assert.deepStrictEqual(result.authorFiltersMissing, []);
  assert.strictEqual(result.authorFilterRequested, true);
  assert.deepStrictEqual(result.commits.map((c) => c.message), ['feat: worktree 커밋', 'fix: 베타 수정', 'feat: 공통 커밋']);
  assert.deepStrictEqual(result.commits.map((c) => [c.repo, c.branch]), [['alpha-wt', 'feature'], ['beta', 'main'], ['alpha', 'main']]);
  assert.ok(result.commits.every((c) => /^[0-9a-f]{40}$/.test(c.fullHash)));
  assert.deepStrictEqual(result.repos.map((r) => [r.relPath, r.commitCount]), [['alpha', 1], ['alpha-wt', 1], ['beta', 1]]);

  const excluded = await readProjectGitActivity({ projectPath: root, excludes: ['alpha', 'alpha-wt'], since: '2026-11-13', until: '2026-11-19' });
  assert.deepStrictEqual(excluded.commits.map((c) => c.repo), ['beta']);

  const none = await readProjectGitActivity({ projectPath: path.join(root, 'plain'), since: '2026-11-13', until: '2026-11-19' });
  assert.strictEqual(none.ok, false);
  assert.strictEqual(none.error, '프로젝트 경로와 하위 폴더에서 Git 저장소를 찾지 못했습니다.');
});
