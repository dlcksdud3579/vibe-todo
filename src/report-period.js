// 주간 Git 활동의 조회 기간과 커밋 유형 분류입니다.
// 앱 화면(src/report.js)과 MCP 서버(mcp/todo-service.js)가 같은 기준을 쓰도록 분리했습니다.
// 브라우저에서는 <script>로, Node에서는 require로 읽습니다.

function periodDateKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

// 보고 기간(목요일 마감)입니다.
// 가장 최근에 지난 목요일(오늘이 목요일이면 오늘)을 기간의 끝으로 잡고, 거기서 7일을 한 기간으로 봅니다.
// offset 1은 직전 보고 기간입니다.
function reportPeriod(offset = 0, now = new Date()) {
  const day = now.getDay();
  const daysBack = day === 4 ? 0 : (day + 7 - 4) % 7 || 7;
  const end = new Date(now);
  end.setDate(now.getDate() - daysBack - offset * 7);
  end.setHours(0, 0, 0, 0);
  const start = new Date(end);
  start.setDate(end.getDate() - 6);
  return { start: periodDateKey(start), end: periodDateKey(end) };
}

// 팝업에서 고를 수 있는 기간 프리셋입니다. custom은 날짜를 직접 지정하는 경우입니다.
const REPORT_PRESETS = [
  ['period-0', '현재 보고 기간'],
  ['period-1', '직전 보고 기간'],
  ['period-2', '2주 전 보고 기간'],
  ['last-7', '최근 7일'],
  ['last-30', '최근 30일'],
  ['this-month', '이번 달'],
  ['last-month', '지난달'],
  ['custom', '직접 지정']
];

// 오늘을 끝으로 하는 최근 N일 구간입니다.
function recentPeriod(days, now = new Date()) {
  const end = new Date(now);
  end.setHours(0, 0, 0, 0);
  const start = new Date(end);
  start.setDate(end.getDate() - (days - 1));
  return { start: periodDateKey(start), end: periodDateKey(end) };
}

// offset 0은 이번 달, 1은 지난달입니다. (해당 월의 1일 ~ 말일)
function monthPeriod(offset = 0, now = new Date()) {
  const start = new Date(now.getFullYear(), now.getMonth() - offset, 1);
  const end = new Date(now.getFullYear(), now.getMonth() - offset + 1, 0);
  return { start: periodDateKey(start), end: periodDateKey(end) };
}

function presetPeriod(key, now = new Date()) {
  const reportMatch = /^period-(\d+)$/.exec(key);
  if (reportMatch) return reportPeriod(Number(reportMatch[1]), now);
  if (key === 'last-7') return recentPeriod(7, now);
  if (key === 'last-30') return recentPeriod(30, now);
  if (key === 'this-month') return monthPeriod(0, now);
  if (key === 'last-month') return monthPeriod(1, now);
  return null;
}

// Conventional Commits 접두사를 기준으로 커밋 유형을 나눕니다. 접두사가 없으면 기타로 봅니다.
const COMMIT_TYPE_LABELS = { feat: '기능', fix: '수정', docs: '문서', style: '스타일', refactor: '리팩터링', perf: '성능', test: '테스트', chore: '기타 작업', build: '빌드', ci: 'CI' };

function commitType(message) {
  const match = /^\s*\[?([a-zA-Z]+)\]?\s*[:：]/.exec(message);
  const key = match ? match[1].toLowerCase() : '';
  return COMMIT_TYPE_LABELS[key] || '기타';
}

// Node에서 require할 수 있게 내보냅니다. 브라우저에서는 module이 없어 건너뜁니다.
if (typeof module !== 'undefined' && module.exports) {
  module.exports = { REPORT_PRESETS, reportPeriod, recentPeriod, monthPeriod, presetPeriod, COMMIT_TYPE_LABELS, commitType, periodDateKey };
}
