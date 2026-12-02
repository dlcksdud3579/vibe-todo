// 하위 Git 저장소 탐색 공용 모듈입니다.
// 프로젝트 경로가 저장소가 아니라 여러 저장소를 담은 상위 폴더일 때, 바로 아래(깊이 1) 폴더에서 저장소를 찾습니다.
// 같은 저장소의 worktree는 git-common-dir 기준으로 묶습니다. Electron 메인 프로세스와 MCP 서버가 함께 씁니다.
const { execFile } = require('child_process');
const fs = require('fs/promises');
const path = require('path');

const DEFAULT_MAX_REPOS = 20;
const SKIP_DIRS = new Set(['node_modules']);

function runGit(folderPath, args) {
  return new Promise((resolve) => {
    execFile('git', ['-C', folderPath, ...args], { windowsHide: true, maxBuffer: 1024 * 1024 }, (error, stdout, stderr) =>
      resolve({ error, stdout: String(stdout || ''), stderr: String(stderr || '') })
    );
  });
}

// 비교 가능한 경로 키: 절대경로 + 구분자 '/' + 소문자(Windows는 대소문자 구분 없음).
function normalizeDirKey(dirPath) {
  return path.resolve(dirPath).replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
}

function toRelPath(projectPath, repoPath) {
  const rel = path.relative(projectPath, repoPath).replace(/\\/g, '/');
  return rel || '.';
}

async function describeRepo(projectPath, repoPath, isWorktree) {
  const [common, branch, remote] = await Promise.all([
    runGit(repoPath, ['rev-parse', '--git-common-dir']),
    runGit(repoPath, ['branch', '--show-current']),
    runGit(repoPath, ['remote', 'get-url', 'origin'])
  ]);
  const commonRaw = common.error ? '' : common.stdout.trim();
  // --git-common-dir은 상대경로(예: '.git')로 나올 수 있어 저장소 폴더 기준으로 절대경로화합니다.
  const commonDir = commonRaw ? normalizeDirKey(path.resolve(repoPath, commonRaw)) : normalizeDirKey(path.join(repoPath, '.git'));
  return {
    path: path.resolve(repoPath),
    relPath: toRelPath(projectPath, repoPath),
    name: path.basename(path.resolve(repoPath)),
    commonDir,
    branch: (branch.error ? '' : branch.stdout.trim()) || '(detached HEAD)',
    remote: remote.error ? '' : remote.stdout.trim(),
    isWorktree: Boolean(isWorktree)
  };
}

function groupRepos(repos) {
  const groups = [];
  const byKey = new Map();
  repos.forEach((repo) => {
    let group = byKey.get(repo.commonDir);
    if (!group) {
      group = { commonDir: repo.commonDir, name: '', remote: '', repos: [] };
      byKey.set(repo.commonDir, group);
      groups.push(group);
    }
    group.repos.push(repo);
  });
  groups.forEach((group) => {
    const main = group.repos.find((repo) => !repo.isWorktree) || group.repos[0];
    group.name = main.name;
    group.remote = main.remote || (group.repos.find((repo) => repo.remote) || {}).remote || '';
  });
  return groups;
}

// 프로젝트 경로에서 Git 저장소를 찾습니다.
// 경로 자체가 저장소면 single:true로 그 저장소 하나만, 아니면 깊이 1 하위 폴더를 훑습니다.
async function discoverGitRepos(projectPath, { maxRepos = DEFAULT_MAX_REPOS } = {}) {
  const empty = { single: false, truncated: false, repos: [], groups: [] };
  if (!projectPath) return { ok: false, error: '프로젝트 경로가 지정되지 않았습니다.', ...empty };
  const root = path.resolve(String(projectPath));
  try {
    const stat = await fs.stat(root);
    if (!stat.isDirectory()) return { ok: false, error: `프로젝트 경로가 폴더가 아닙니다: ${root}`, ...empty };
  } catch {
    return { ok: false, error: `프로젝트 경로를 찾을 수 없습니다: ${root}`, ...empty };
  }

  const inside = await runGit(root, ['rev-parse', '--is-inside-work-tree']);
  if (!inside.error && inside.stdout.trim() === 'true') {
    let isWorktree = false;
    try {
      isWorktree = (await fs.stat(path.join(root, '.git'))).isFile();
    } catch {
      isWorktree = false;
    }
    const repo = await describeRepo(root, root, isWorktree);
    return { ok: true, error: '', single: true, truncated: false, repos: [repo], groups: groupRepos([repo]) };
  }

  let entries;
  try {
    entries = await fs.readdir(root, { withFileTypes: true });
  } catch (error) {
    return { ok: false, error: `프로젝트 폴더를 읽을 수 없습니다: ${error.message}`, ...empty };
  }

  const names = entries
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.') && !SKIP_DIRS.has(entry.name))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b));

  const found = [];
  for (const name of names) {
    const dir = path.join(root, name);
    try {
      const gitStat = await fs.stat(path.join(dir, '.git'));
      if (gitStat.isDirectory() || gitStat.isFile()) found.push({ dir, isWorktree: gitStat.isFile() });
    } catch {
      // .git이 없거나 읽을 수 없는 폴더는 건너뜁니다.
    }
  }

  const limit = Number.isInteger(maxRepos) && maxRepos > 0 ? maxRepos : DEFAULT_MAX_REPOS;
  const truncated = found.length > limit;
  const repos = await Promise.all(found.slice(0, limit).map((item) => describeRepo(root, item.dir, item.isWorktree)));
  return { ok: true, error: '', single: false, truncated, repos, groups: groupRepos(repos) };
}

// relPath가 제외 목록에 있는 저장소를 뺍니다. 구분자는 '/'로 맞춰 비교합니다.
function applyExcludes(repos, excludes = []) {
  const list = Array.isArray(repos) ? repos : [];
  const excluded = new Set((Array.isArray(excludes) ? excludes : []).map((item) => String(item).replace(/\\/g, '/').replace(/\/+$/, '')));
  if (!excluded.size) return list.slice();
  return list.filter((repo) => !excluded.has(repo.relPath));
}

module.exports = { discoverGitRepos, applyExcludes };
