// 기간별 Git 커밋 조회 공용 모듈입니다.
// Electron 메인 프로세스(주간 Git 활동 화면)와 MCP 서버가 같은 기준으로 조회하도록 여기에 모았습니다.
// electron 모듈에 기대지 않아 Node로 그대로 테스트할 수 있습니다.
const { execFile } = require('child_process');

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

function runGit(folderPath, args, options = {}) {
  return new Promise((resolve) => {
    execFile('git', ['-C', folderPath, ...args], { windowsHide: true, maxBuffer: 8 * 1024 * 1024, ...options }, (error, stdout, stderr) =>
      resolve({ error, stdout: String(stdout || ''), stderr: String(stderr || '') })
    );
  });
}

// `git log --name-only` 출력(해시\t날짜\t메시지 + 파일 줄)을 커밋 목록으로 바꿉니다.
function parsePeriodLog(stdout) {
  const commits = [];
  const files = new Set();
  let current = null;
  String(stdout || '').split(/\r?\n/).forEach((line) => {
    if (!line.trim()) return;
    if (/^\S+\t\d{4}-\d{2}-\d{2}\t/.test(line)) {
      const [hash, date, ...message] = line.split('\t');
      current = { hash, date, message: message.join('\t'), files: [] };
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
    '--pretty=format:%h%x09%ad%x09%s',
    '--name-only'
  ]);
  if (log.error) return { ok: false, error: log.stderr.trim() || 'Git 저장소가 아니거나 Git 로그를 읽을 수 없습니다.' };

  return { ok: true, ...parsePeriodLog(log.stdout), authorFilter, authorFilterRequested: Boolean(onlyMine) };
}

module.exports = { readGitPeriodLog, parsePeriodLog };
