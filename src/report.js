// 보고 기간(목요일 마감)별 Git 활동 조회입니다.
// 기간 계산과 커밋 유형 분류는 MCP 서버와 함께 쓰는 src/report-period.js에 있습니다.

// relPath('.' 또는 'sub/dir')에서 화면에 보일 저장소 폴더명을 꺼냅니다.
function repoLabel(relPath) {
  const text = String(relPath || '');
  if (!text || text === '.') return '';
  const parts = text.split('/').filter(Boolean);
  return parts[parts.length - 1] || text;
}

// 하위 저장소를 합산한 결과인지. 단일 저장소면 기존 화면을 그대로 씁니다.
function isMultiRepo(result) {
  return Boolean(result) && !result.single;
}

function projectActivityMarkup(p, result) {
  const repos = result.repos || [];
  if (!result.ok) {
    return `<section class="report-project-activity"><h3>${escapeHtml(p.name)} <small>Git 미연결</small></h3><div class="activity-muted">${escapeHtml(result.error)}</div></section>`;
  }
  const multi = isMultiRepo(result);
  const notices = [];
  // 저장소에 user.email이 없으면 내 계정만 골라낼 수 없으므로 전체 커밋임을 알립니다.
  const missing = result.authorFiltersMissing || [];
  if (result.authorFilterRequested && missing.length) {
    notices.push(multi
      ? `<div class="activity-muted">Git user.email이 설정되어 있지 않은 저장소(${escapeHtml(missing.map(repoLabel).join(', '))})는 전체 커밋을 표시합니다.</div>`
      : '<div class="activity-muted">이 저장소에 Git user.email이 설정되어 있지 않아 전체 커밋을 표시합니다.</div>');
  }
  // 일부 저장소만 읽지 못한 경우 나머지 결과는 보여주고 실패한 저장소를 알립니다.
  repos.filter((repo) => !repo.ok).forEach((repo) => {
    notices.push(`<div class="activity-muted report-repo-error">${escapeHtml(repoLabel(repo.relPath) || repo.name || repo.relPath)} 저장소를 읽지 못했습니다: ${escapeHtml(repo.error || '알 수 없는 오류')}</div>`);
  });
  const notice = notices.join('');
  const repoCount = repos.filter((repo) => repo.ok).length;
  const repoSuffix = multi ? ` · 저장소 ${repoCount}개` : '';
  if (!result.commits.length) {
    return `<section class="report-project-activity"><h3>${escapeHtml(p.name)} <small>변경 없음${repoSuffix}</small></h3>${notice}<div class="activity-muted">해당 기간 내 계정 커밋이 없습니다.</div></section>`;
  }
  // 수정 파일 정보는 표시하지 않고 커밋 내용만 보여줍니다. 다중 저장소면 저장소·브랜치 라벨을 붙입니다.
  const commits = result.commits
    .map((commit) => {
      const label = multi
        ? `<em class="report-commit-repo">${escapeHtml(repoLabel(commit.repo))}${commit.branch ? ` · ${escapeHtml(commit.branch)}` : ''}</em>`
        : '';
      return `<div class="report-commit"><span>${escapeHtml(commit.date)}</span><b>${label}${escapeHtml(commit.message)}</b><small>${escapeHtml(commit.hash)}</small></div>`;
    })
    .join('');
  return `<section class="report-project-activity"><h3>${escapeHtml(p.name)} <small>${result.commits.length}개 커밋${repoSuffix}</small></h3>${notice}${commits}</section>`;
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
    const multi = isMultiRepo(result);
    result.commits.forEach((commit) => {
      const prefix = multi && repoLabel(commit.repo) ? `[${repoLabel(commit.repo)}] ` : '';
      lines.push(`- ${commit.date} ${prefix}${commit.message}`);
    });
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
      if (!p.projectPath || !window.electronAPI?.getProjectGitPeriodLog) return { project: p, skip: true };
      // 프로젝트 경로 아래 하위 저장소까지 합쳐 읽습니다. worktree 공통 커밋은 한 번만 셉니다.
      try {
        const result = await window.electronAPI.getProjectGitPeriodLog({
          projectPath: p.projectPath,
          excludes: Array.isArray(p.gitRepoExcludes) ? p.gitRepoExcludes : [],
          since: period.start,
          until: period.end,
          onlyMine: true,
          noMerges: true
        });
        return { project: p, result: result || { ok: false, error: 'Git 조회 결과가 없습니다.', commits: [], repos: [] } };
      } catch (error) {
        return { project: p, result: { ok: false, error: error?.message || 'Git 조회에 실패했습니다.', commits: [], repos: [] } };
      }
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
