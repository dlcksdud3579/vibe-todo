// 기간별 Git 커밋 조회 공용 모듈입니다.
// Electron 메인 프로세스(주간 Git 활동 화면)와 MCP 서버가 같은 기준으로 조회하도록 여기에 모았습니다.
// electron 모듈에 기대지 않아 Node로 그대로 테스트할 수 있습니다.
const { execFile } = require('child_process');
const { discoverGitRepos, applyExcludes } = require('./git-repos');

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function runGit(folderPath, args, options = {}) {
  return new Promise((resolve) => {
    execFile('git', ['-C', folderPath, ...args], { windowsHide: true, maxBuffer: 8 * 1024 * 1024, ...options }, (error, stdout, stderr) =>
      resolve({ error, stdout: String(stdout || ''), stderr: String(stderr || '') })
    );
  });
}

// 커밋 헤더 줄: '짧은해시[ 전체해시]\t날짜\t메시지'. 전체 해시가 없는 옛 형식도 받습니다.
const HEADER_PATTERN = /^(\S+?)(?: ([0-9a-f]{40,64}))?\t(\d{4}-\d{2}-\d{2})\t(.*)$/;

// `git log --name-only` 출력(해시\t날짜\t메시지 + 파일 줄)을 커밋 목록으로 바꿉니다.
// hash는 표시용 짧은 해시, fullHash는 중복 제거용 전체 해시(옛 형식이면 빈 문자열)입니다.
function parsePeriodLog(stdout) {
  const commits = [];
  const files = new Set();
  let current = null;
  String(stdout || '').split(/\r?\n/).forEach((line) => {
    if (!line.trim()) return;
    const header = line.match(HEADER_PATTERN);
    if (header) {
      current = { hash: header[1], fullHash: header[2] || '', date: header[3], message: header[4], files: [] };
      commits.push(current);
    } else if (current) {
      current.files.push(line.trim());
      files.add(line.trim());
    }
  });
  return { commits, files: [...files] };
}

// since~until(YYYY-MM-DD, 양 끝 포함) 사이의 커밋을 읽습니다.
// onlyMine이면 저장소에 설정된 내 계정(user.email)의 커밋만 봅니다.
// 이메일이 설정되어 있지 않으면 필터 없이 전체를 돌려주고 authorFilter를 비워 알립니다.
// noMerges면 병합 커밋을 뺍니다. 병합은 작업 내용이 아니라 통합 기록이기 때문입니다.
async function readGitPeriodLog({ folderPath, since, until, onlyMine = false, noMerges = false } = {}) {
  if (!folderPath || !since || !until) return { ok: false, error: 'Git 조회 조건이 부족합니다.' };
  if (!DATE_PATTERN.test(since) || !DATE_PATTERN.test(until)) return { ok: false, error: '날짜는 YYYY-MM-DD 형식이어야 합니다.' };
  if (since > until) return { ok: false, error: '시작일이 종료일보다 늦습니다.' };

  let authorFilter = '';
  if (onlyMine) {
    const email = await runGit(folderPath, ['config', 'user.email']);
    authorFilter = email.error ? '' : email.stdout.trim();
  }
  const authorArgs = authorFilter ? [`--author=${authorFilter}`] : [];
  const mergeArgs = noMerges ? ['--no-merges'] : [];

  const log = await runGit(folderPath, [
    'log',
    `--since=${since} 00:00`,
    `--until=${until} 23:59`,
    ...authorArgs,
    ...mergeArgs,
    '--date=short',
    '--pretty=format:%h %H%x09%ad%x09%s',
    '--name-only'
  ]);
  if (log.error) return { ok: false, error: log.stderr.trim() || 'Git 저장소가 아니거나 Git 로그를 읽을 수 없습니다.' };

  return { ok: true, ...parsePeriodLog(log.stdout), authorFilter, authorFilterRequested: Boolean(onlyMine) };
}

// 항목마다 worker를 돌리되 동시에 limit개까지만 실행합니다. 결과 순서는 입력 순서를 따릅니다.
async function mapLimit(items, limit, worker) {
  const results = new Array(items.length);
  let next = 0;
  const run = async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await worker(items[index], index);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, run));
  return results;
}

// 프로젝트 경로(단일 저장소 또는 하위 저장소를 담은 폴더)의 기간 커밋을 합칩니다.
// worktree는 객체 DB를 공유해 같은 커밋이 여러 번 나오므로 전체 해시로 중복을 제거합니다(먼저 나온 것 유지).
async function readProjectGitActivity({ projectPath, excludes = [], since, until, onlyMine = false, noMerges = false } = {}) {
  const base = { single: false, truncated: false, repos: [], commits: [], authorFilterRequested: Boolean(onlyMine), authorFiltersMissing: [] };
  const discovered = await discoverGitRepos(projectPath);
  if (!discovered.ok) return { ok: false, error: discovered.error, ...base };
  const targets = applyExcludes(discovered.repos, excludes);
  if (!targets.length) {
    return { ok: false, error: '프로젝트 경로와 하위 폴더에서 Git 저장소를 찾지 못했습니다.', ...base, single: discovered.single, truncated: discovered.truncated };
  }

  const logs = await mapLimit(targets, 3, (repo) => readGitPeriodLog({ folderPath: repo.path, since, until, onlyMine, noMerges }));

  const seen = new Set();
  const merged = [];
  const repos = [];
  const authorFiltersMissing = [];
  let firstError = '';
  targets.forEach((repo, index) => {
    const log = logs[index] || { ok: false, error: 'Git 로그를 읽지 못했습니다.' };
    if (!log.ok) {
      if (!firstError) firstError = log.error;
      repos.push({ relPath: repo.relPath, name: repo.name, branch: repo.branch, ok: false, error: log.error || '', commitCount: 0 });
      return;
    }
    if (onlyMine && !log.authorFilter) authorFiltersMissing.push(repo.relPath);
    let count = 0;
    log.commits.forEach((commit) => {
      const key = commit.fullHash || commit.hash;
      if (seen.has(key)) return;
      seen.add(key);
      count += 1;
      merged.push({ ...commit, repo: repo.relPath, branch: repo.branch });
    });
    repos.push({ relPath: repo.relPath, name: repo.name, branch: repo.branch, ok: true, error: '', commitCount: count });
  });

  // 날짜 내림차순. 같은 날짜는 원래 순서(저장소 순서 → 저장소 안 로그 순서)를 유지합니다(안정 정렬).
  const commits = merged
    .map((commit, order) => ({ commit, order }))
    .sort((a, b) => (a.commit.date === b.commit.date ? a.order - b.order : a.commit.date < b.commit.date ? 1 : -1))
    .map((item) => item.commit);

  const anyOk = repos.some((repo) => repo.ok);
  return {
    ok: anyOk,
    error: anyOk ? '' : firstError || 'Git 로그를 읽을 수 없습니다.',
    single: discovered.single,
    truncated: discovered.truncated,
    repos,
    commits,
    authorFilterRequested: Boolean(onlyMine),
    authorFiltersMissing
  };
}

module.exports = { readGitPeriodLog, parsePeriodLog, readProjectGitActivity };
