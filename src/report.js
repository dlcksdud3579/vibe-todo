// 보고 기간(목요일 마감)별 Git 활동 조회입니다.

// 가장 최근에 지난 목요일을 기간의 끝으로 잡고, 거기서 7일을 한 기간으로 봅니다.
// offset 1은 직전 보고 기간입니다.
function reportPeriod(offset = 0) {
  const now = new Date();
  const day = now.getDay();
  const daysBack = day === 4 ? 0 : (day + 7 - 4) % 7 || 7;
  const end = new Date(now);
  end.setDate(now.getDate() - daysBack - offset * 7);
  end.setHours(0, 0, 0, 0);
  const start = new Date(end);
  start.setDate(end.getDate() - 6);
  return { start: dateKey(start), end: dateKey(end) };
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
function recentPeriod(days) {
  const end = new Date();
  end.setHours(0, 0, 0, 0);
  const start = new Date(end);
  start.setDate(end.getDate() - (days - 1));
  return { start: dateKey(start), end: dateKey(end) };
}

// offset 0은 이번 달, 1은 지난달입니다. (해당 월의 1일 ~ 말일)
function monthPeriod(offset = 0) {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth() - offset, 1);
  const end = new Date(now.getFullYear(), now.getMonth() - offset + 1, 0);
  return { start: dateKey(start), end: dateKey(end) };
}

function presetPeriod(key) {
  const reportMatch = /^period-(\d+)$/.exec(key);
  if (reportMatch) return reportPeriod(Number(reportMatch[1]));
  if (key === 'last-7') return recentPeriod(7);
  if (key === 'last-30') return recentPeriod(30);
  if (key === 'this-month') return monthPeriod(0);
  if (key === 'last-month') return monthPeriod(1);
  return null;
}

function projectActivityMarkup(p, result) {
  if (!result.ok) {
    return `<section class="report-project-activity"><h3>${escapeHtml(p.name)} <small>Git 미연결</small></h3><div class="activity-muted">${escapeHtml(result.error)}</div></section>`;
  }
  // 저장소에 user.email이 없으면 내 계정만 골라낼 수 없으므로 전체 커밋임을 알립니다.
  const notice = result.authorFilterRequested && !result.authorFilter
    ? '<div class="activity-muted">이 저장소에 Git user.email이 설정되어 있지 않아 전체 커밋을 표시합니다.</div>'
    : '';
  if (!result.commits.length) {
    return `<section class="report-project-activity"><h3>${escapeHtml(p.name)} <small>변경 없음</small></h3>${notice}<div class="activity-muted">해당 기간 내 계정 커밋이 없습니다.</div></section>`;
  }
  // 수정 파일 정보는 표시하지 않고 커밋 내용만 보여줍니다.
  const commits = result.commits
    .map((commit) => `<div class="report-commit"><span>${escapeHtml(commit.date)}</span><b>${escapeHtml(commit.message)}</b><small>${escapeHtml(commit.hash)}</small></div>`)
    .join('');
  return `<section class="report-project-activity"><h3>${escapeHtml(p.name)} <small>${result.commits.length}개 커밋</small></h3>${notice}${commits}</section>`;
}

// Conventional Commits 접두사를 기준으로 커밋 유형을 나눕니다. 접두사가 없으면 기타로 봅니다.
const COMMIT_TYPE_LABELS = { feat: '기능', fix: '수정', docs: '문서', style: '스타일', refactor: '리팩터링', perf: '성능', test: '테스트', chore: '기타 작업', build: '빌드', ci: 'CI' };

function commitType(message) {
  const match = /^\s*\[?([a-zA-Z]+)\]?\s*[:：]/.exec(message);
  const key = match ? match[1].toLowerCase() : '';
  return COMMIT_TYPE_LABELS[key] || '기타';
}

// 프로젝트별 조회 결과를 기간 전체 요약으로 압축합니다.
function activitySummary(period, visible) {
  const withCommits = visible.filter(({ result }) => result.ok && result.commits.length);
  const total = withCommits.reduce((sum, { result }) => sum + result.commits.length, 0);
  const typeCounts = {};
  withCommits.forEach(({ result }) => result.commits.forEach((commit) => {
    const type = commitType(commit.message);
    typeCounts[type] = (typeCounts[type] || 0) + 1;
  }));
  const days = new Set();
  withCommits.forEach(({ result }) => result.commits.forEach((commit) => days.add(commit.date)));
  return { period, total, projectCount: withCommits.length, typeCounts, activeDays: days.size, projects: withCommits };
}

function summaryMarkup(summary) {
  if (!summary.total) {
    return `<section class="report-summary"><h3>요약</h3><div class="activity-muted">${escapeHtml(summary.period.start)} ~ ${escapeHtml(summary.period.end)} 기간에 내 계정 커밋이 없습니다.</div></section>`;
  }
  const types = Object.entries(summary.typeCounts)
    .sort((a, b) => b[1] - a[1])
    .map(([type, count]) => `<span class="report-summary-chip">${escapeHtml(type)} ${count}</span>`)
    .join('');
  const projects = summary.projects
    .map(({ project, result }) => `<span class="report-summary-chip">${escapeHtml(project.name)} ${result.commits.length}</span>`)
    .join('');
  return `<section class="report-summary"><h3>요약 <small>${escapeHtml(summary.period.start)} ~ ${escapeHtml(summary.period.end)}</small></h3><p class="report-summary-line">총 ${summary.total}개 커밋 · 프로젝트 ${summary.projectCount}개 · 작업일 ${summary.activeDays}일</p><div class="report-summary-chips">${projects}</div><div class="report-summary-chips">${types}</div></section>`;
}


// 선택한 기간 안에 들어오는 TODO 일정을 모읍니다.
// 주간 대시보드 항목이 우선이고, 대시보드에 올라오지 않은 TODO는 일시(due)로 끌어옵니다.
function periodScheduleRows(period) {
  const inPeriod = (date) => Boolean(date) && date >= period.start && date <= period.end;
  const rows = [];
  const linkedKeys = new Set();

  (data.dashboardItems || []).forEach((item) => {
    if (item.mainTodoId && item.projectId) linkedKeys.add(`${item.projectId}|${item.mainTodoId}`);
    if (!inPeriod(item.date)) return;
    rows.push({
      date: item.date,
      title: item.title,
      type: item.type || 'other',
      typeLabel: dashboardTypeLabel(item.type),
      status: item.status,
      projectName: data.projects.find((p) => p.id === item.projectId)?.name || '',
      memo: item.memo || ''
    });
  });

  data.projects.forEach((p) => {
    (p.files || []).forEach((file) => {
      (file.todos || []).forEach((todo) => {
        // 대시보드 항목으로 이미 올라온 메인 TODO는 중복으로 싣지 않습니다.
        if (linkedKeys.has(`${p.id}|${todo.id}`)) return;
        const date = todoDueDate(todo);
        if (!inPeriod(date)) return;
        rows.push({ date, title: todo.title, type: 'development', typeLabel: '개발', status: todo.status, projectName: p.name, memo: file.name || '' });
      });
    });
  });

  return rows.sort((a, b) => a.date.localeCompare(b.date) || statusRank(a.status) - statusRank(b.status));
}

const WEEKDAY_NAMES = ['일', '월', '화', '수', '목', '금', '토'];

function weekdayName(dateText) {
  const date = new Date(`${dateText}T00:00`);
  return Number.isNaN(date.getTime()) ? '' : WEEKDAY_NAMES[date.getDay()];
}

// 날짜별로 묶은 [{date, rows}] 목록입니다.
function groupScheduleByDate(rows) {
  const groups = [];
  rows.forEach((row) => {
    const last = groups[groups.length - 1];
    if (last && last.date === row.date) last.rows.push(row);
    else groups.push({ date: row.date, rows: [row] });
  });
  return groups;
}

function scheduleMarkup(period, rows) {
  const head = `<h3>TODO 일정 <small>${escapeHtml(period.start)} ~ ${escapeHtml(period.end)}</small></h3>`;
  if (!rows.length) {
    return `<section class="report-schedule">${head}<div class="activity-muted">해당 기간에 등록된 TODO 일정이 없습니다.</div></section>`;
  }
  const done = rows.filter((row) => row.status === 'done').length;
  const body = groupScheduleByDate(rows)
    .map((group) => {
      const holiday = holidayLabel(group.date);
      const items = group.rows
        .map((row) => `<div class="report-schedule-item ${row.status === 'done' ? 'completed' : ''}"><span class="dashboard-type ${row.type}">${escapeHtml(row.typeLabel)}</span><b>${escapeHtml(row.title)}</b>${row.projectName ? `<span class="report-schedule-project">${escapeHtml(row.projectName)}</span>` : ''}<span class="dashboard-status ${row.status}">${statusLabel(row.status)}</span></div>`)
        .join('');
      return `<div class="report-schedule-day"><div class="report-schedule-date">${escapeHtml(group.date)} (${escapeHtml(weekdayName(group.date))})${holiday ? ` <em>${escapeHtml(holiday)}</em>` : ''}<span>${group.rows.length}개</span></div>${items}</div>`;
    })
    .join('');
  return `<section class="report-schedule">${head}<p class="report-summary-line">총 ${rows.length}건 · 완료 ${done}건 · 남음 ${rows.length - done}건</p>${body}</section>`;
}

// 보고서에 붙일 TODO 일정 평문입니다.
function schedulePlainText(period, rows) {
  const lines = [`■ TODO 일정 (${period.start} ~ ${period.end})`];
  if (!rows.length) {
    lines.push('- 해당 기간에 등록된 TODO 일정 없음');
    return lines.join('\n');
  }
  const done = rows.filter((row) => row.status === 'done').length;
  lines.push(`- 총 ${rows.length}건 · 완료 ${done}건 · 남음 ${rows.length - done}건`);
  groupScheduleByDate(rows).forEach((group) => {
    lines.push('', `[${group.date} (${weekdayName(group.date)})]`);
    group.rows.forEach((row) => {
      const project = row.projectName ? ` (${row.projectName})` : '';
      lines.push(`- [${statusLabel(row.status)}] ${row.title}${project}`);
    });
  });
  return lines.join('\n');
}
// 보고서에 그대로 붙여 넣을 수 있는 평문을 만듭니다. (파일 정보는 제외)
function activityPlainText(summary) {
  const lines = [`■ Git 활동 (${summary.period.start} ~ ${summary.period.end})`];
  if (!summary.total) {
    lines.push('- 해당 기간 내 계정 커밋 없음');
    return lines.join('\n');
  }
  lines.push(`- 총 ${summary.total}개 커밋 · 프로젝트 ${summary.projectCount}개 · 작업일 ${summary.activeDays}일`);
  summary.projects.forEach(({ project, result }) => {
    lines.push('', `[${project.name}] ${result.commits.length}개 커밋`);
    result.commits.forEach((commit) => lines.push(`- ${commit.date} ${commit.message}`));
  });
  return lines.join('\n');
}

async function copyActivityText(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast('Git 활동 내용을 복사했습니다.');
  } catch (error) {
    // 클립보드 권한이 막힌 경우를 위한 대체 경로입니다.
    const area = document.createElement('textarea');
    area.value = text;
    document.body.appendChild(area);
    area.select();
    const copied = document.execCommand('copy');
    area.remove();
    toast(copied ? 'Git 활동 내용을 복사했습니다.' : `복사에 실패했습니다. (${error.message})`);
  }
}

// 기간 선택으로 여러 번 조회하므로, 늦게 도착한 이전 요청이 화면을 덮지 않도록 순번을 둡니다.
let activityRequestId = 0;

async function loadAllProjectActivity(period) {
  const target = document.querySelector('#report-activity');
  if (!target) return;
  const requestId = ++activityRequestId;

  const label = document.querySelector('#report-period-label');
  if (label) label.textContent = `${period.start} ~ ${period.end}`;
  const copyButton = document.querySelector('#report-copy');
  if (copyButton) {
    copyButton.disabled = true;
    copyButton.onclick = null;
  }

  // TODO 일정은 로컬 데이터라 Git 조회를 기다리지 않고 먼저 그려 둡니다.
  const scheduleRows = periodScheduleRows(period);
  const schedule = scheduleMarkup(period, scheduleRows);
  target.innerHTML = `${schedule}<div class="activity-muted">프로젝트별 Git 활동을 확인하는 중…</div>`;

  const rows = await Promise.all(
    data.projects.map(async (p) => {
      if (!p.projectPath || !window.electronAPI?.getGitPeriodLog) return { project: p, skip: true };
      const result = await window.electronAPI.getGitPeriodLog({ folderPath: p.projectPath, since: period.start, until: period.end, onlyMine: true, noMerges: true });
      return { project: p, result };
    })
  );
  // 조회 중에 기간이 다시 바뀌었으면 이 결과는 버립니다.
  if (requestId !== activityRequestId) return;

  const visible = rows.filter((row) => !row.skip);
  if (!visible.length) {
    target.innerHTML = `${schedule}<div class="activity-muted">프로젝트 경로가 연결된 항목이 없습니다.</div>`;
    if (copyButton) {
      copyButton.disabled = false;
      copyButton.onclick = () => copyActivityText(schedulePlainText(period, scheduleRows));
    }
    return;
  }
  const summary = activitySummary(period, visible);
  target.innerHTML = schedule + summaryMarkup(summary) + visible.map(({ project: p, result }) => projectActivityMarkup(p, result)).join('');

  if (copyButton) {
    copyButton.disabled = false;
    copyButton.onclick = () => copyActivityText(`${schedulePlainText(period, scheduleRows)}

${activityPlainText(summary)}`);
  }
}

function periodPickerMarkup(presetKey, period) {
  const options = REPORT_PRESETS
    .map(([value, text]) => `<option value="${value}" ${value === presetKey ? 'selected' : ''}>${escapeHtml(text)}</option>`)
    .join('');
  return `<div class="report-period-picker"><select id="report-preset" aria-label="조회 기간 선택">${options}</select><div class="report-period-range"><input id="report-start" type="date" value="${escapeHtml(period.start)}" aria-label="시작일" /><span>~</span><input id="report-end" type="date" value="${escapeHtml(period.end)}" aria-label="종료일" /><button id="report-apply" type="button">조회</button></div></div>`;
}

// 날짜 입력 두 칸에서 조회 가능한 기간을 꺼냅니다. 잘못된 값이면 null을 돌려줍니다.
function pickedPeriod() {
  const start = document.querySelector('#report-start').value;
  const end = document.querySelector('#report-end').value;
  if (!start || !end) {
    toast('시작일과 종료일을 모두 선택해주세요.');
    return null;
  }
  if (start > end) {
    toast('시작일이 종료일보다 늦습니다.');
    return null;
  }
  return { start, end };
}

function bindPeriodPicker() {
  const preset = document.querySelector('#report-preset');
  const startInput = document.querySelector('#report-start');
  const endInput = document.querySelector('#report-end');

  preset.onchange = () => {
    const period = presetPeriod(preset.value);
    // 직접 지정은 날짜 칸을 그대로 두고 사용자가 고치기를 기다립니다.
    if (!period) return;
    startInput.value = period.start;
    endInput.value = period.end;
    void loadAllProjectActivity(period);
  };

  const onDateChange = () => {
    preset.value = 'custom';
    const period = pickedPeriod();
    if (period) void loadAllProjectActivity(period);
  };
  startInput.onchange = onDateChange;
  endInput.onchange = onDateChange;

  document.querySelector('#report-apply').onclick = () => {
    const period = pickedPeriod();
    if (period) void loadAllProjectActivity(period);
  };
}

function openReportComposer(offset = 0) {
  const presetKey = `period-${offset}`;
  const period = presetPeriod(presetKey) || reportPeriod(offset);
  modal(
    '기간 활동 확인',
    `${periodPickerMarkup(presetKey, period)}<p class="report-period">확인 기간: <b id="report-period-label">${escapeHtml(period.start)} ~ ${escapeHtml(period.end)}</b><br>내 계정(Git user.email)으로 남긴 커밋만 표시하며, 병합 커밋과 수정 파일 정보는 제외합니다.</p><div class="report-toolbar"><button id="report-copy" type="button" class="secondary-button" disabled>⧉ 내용 복사</button></div><div id="report-activity" class="report-activity"><div class="activity-muted">TODO 일정과 Git 수정 내역을 확인하는 중…</div></div>`,
    () => closeModal()
  );
  makeModalReadOnly();
  bindPeriodPicker();
  void loadAllProjectActivity(period);
}

function renderPeriodHistory() {
  const current = reportPeriod(0);
  const previous = reportPeriod(1);
  document.querySelector('#weekly-report-history').innerHTML = `<button class="weekly-report-entry" data-report-period="0"><span>현재 보고 기간<br><small>${current.start} ~ ${current.end}</small></span><small>활동 확인</small></button><button class="weekly-report-entry" data-report-period="1"><span>직전 보고 기간<br><small>${previous.start} ~ ${previous.end}</small></span><small>활동 확인</small></button>`;

  document.querySelectorAll('[data-report-period]').forEach((button) => {
    button.onclick = () => openReportComposer(Number(button.dataset.reportPeriod));
  });
}
