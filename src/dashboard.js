// 주간 작업 현황판입니다.
// 화면에 뜨는 항목의 원본은 각 프로젝트의 메인 TODO 파일(00-project-main.md)이고,
// data.dashboardItems는 일시가 있는 메인 TODO를 요일별로 배치하기 위한 캐시입니다.

function dashboardTypeLabel(type) {
  return { common: '공통', development: '개발', personal: '개인', meeting: '회의', other: '기타' }[type] || '기타';
}

// 전체 프로젝트의 메인 TODO를 {project, file, todo} 형태로 모읍니다.
function mainTodoRows() {
  return data.projects.flatMap((p) => {
    const file = mainFile(p);
    return file ? (file.todos || []).map((todo) => ({ project: p, file, todo })) : [];
  });
}

// 메인 TODO 파일을 가진 프로젝트만 추립니다. (일정을 넣을 수 있는 프로젝트)
function projectsWithMainTodo() {
  return data.projects.filter((p) => !p.closed && mainFile(p));
}

// 대시보드 항목이 가리키는 메인 TODO를 찾습니다. 원본이 사라졌으면 null입니다.
function linkedMainTodo(item) {
  if (!item?.mainTodoId || !item.projectId) return null;
  const p = data.projects.find((entry) => entry.id === item.projectId);
  const file = mainFile(p);
  const todo = file?.todos.find((entry) => entry.id === item.mainTodoId);
  return p && file && todo ? { project: p, file, todo } : null;
}

// 메인 TODO(일시 있음) <-> 대시보드 항목을 맞춥니다.
// - 일시가 생긴 메인 TODO는 대시보드 항목을 새로 만들고
// - 일시가 사라졌으면 자동 생성된 항목을 지우고
// - 제목·상태·날짜는 항상 메인 TODO 쪽을 따릅니다.
function syncLinkedDashboardItems() {
  let changed = false;
  if (!Array.isArray(data.dashboardItems)) data.dashboardItems = [];

  mainTodoRows().forEach(({ project: p, todo }) => {
    const date = todoDueDate(todo);
    if (!date) return;
    const item = data.dashboardItems.find((entry) => entry.projectId === p.id && entry.mainTodoId === todo.id);
    if (!item) {
      data.dashboardItems.push({
        id: uid(),
        projectId: p.id,
        mainTodoId: todo.id,
        date,
        type: 'development',
        memo: '',
        status: todo.status,
        title: todo.title,
        mainTodoAuto: true,
        mainTodoDateLinked: true
      });
      changed = true;
    } else if (!item.mainTodoDateLinked) {
      item.mainTodoDateLinked = true;
      changed = true;
    }
  });

  data.dashboardItems = data.dashboardItems.filter((item) => {
    const linked = linkedMainTodo(item);
    // 원본 메인 TODO가 사라진 항목은 독립 항목으로 남깁니다.
    if (item.mainTodoId && !linked) {
      delete item.mainTodoId;
      delete item.mainTodoAuto;
      changed = true;
      return true;
    }
    if (!linked) return true;

    const dueDate = todoDueDate(linked.todo);
    if ((item.mainTodoAuto || item.mainTodoDateLinked) && !dueDate) {
      changed = true;
      return false;
    }

    const values = {
      title: linked.todo.title,
      status: linked.todo.status,
      type: 'development',
      projectId: linked.project.id,
      ...(dueDate ? { date: dueDate } : {})
    };
    Object.entries(values).forEach(([key, value]) => {
      if (item[key] !== value) {
        item[key] = value;
        changed = true;
      }
    });
    return true;
  });

  return changed;
}

// 전주 금요일부터 이번 주 목요일까지를 한 주로 봅니다. (주간 보고 기준)
function weekDays() {
  const now = new Date();
  // 오늘 포함 가장 최근 금요일이 주의 시작입니다. (금요일이면 그날부터 새 주)
  const daysSinceFriday = (now.getDay() + 2) % 7;
  const friday = new Date(now);
  friday.setDate(now.getDate() - daysSinceFriday);
  friday.setHours(0, 0, 0, 0);

  return [
    { offset: 0, label: '금요일' },
    { offset: 3, label: '월요일' },
    { offset: 4, label: '화요일' },
    { offset: 5, label: '수요일' },
    { offset: 6, label: '목요일' },
    // 업무 기준(목요일 마감) 밖이지만 주의 끝까지 보이도록 금요일을 덧붙입니다.
    { offset: 7, label: '금요일', preview: true }
  ].map(({ offset, label, preview }) => {
    const date = new Date(friday);
    date.setDate(friday.getDate() + offset);
    return { key: dateKey(date), label, date, preview: Boolean(preview) };
  });
}

function dashboardItemMarkup(item) {
  const projectName = data.projects.find((p) => p.id === item.projectId)?.name;
  return `<div class="dashboard-item ${item.status === 'done' ? 'completed' : ''} ${item.status === 'hold' ? 'on-hold' : ''}"><button class="dashboard-check ${item.status === 'done' ? 'done' : ''}" data-dashboard-toggle="${item.id}">${item.status === 'done' ? '✓' : ''}</button><div class="dashboard-item-main"><div class="dashboard-item-title">${escapeHtml(item.title)}</div><div class="todo-meta"><span class="dashboard-type ${item.type}">${dashboardTypeLabel(item.type)}</span>${projectName ? `<span>·</span><span>${escapeHtml(projectName)}</span>` : ''}${item.memo ? `<span>·</span><span>${escapeHtml(item.memo)}</span>` : ''}</div></div><span class="dashboard-status ${item.status}">${statusLabel(item.status)}</span>${noteButtonMarkup(`data-note-item="${item.id}"`, Boolean(item.notePath))}<button class="row-action" data-dashboard-edit="${item.id}">편집</button><button class="row-action" data-dashboard-delete="${item.id}">삭제</button></div>`;
}

function bindDashboardItemActions() {
  document.querySelectorAll('[data-note-item]').forEach((b) => {
    const item = (data.dashboardItems || []).find((entry) => entry.id === b.dataset.noteItem);
    b.onclick = () => openNoteEditor({ kind: 'meeting', projectId: item?.projectId, itemId: b.dataset.noteItem });
  });
  document.querySelectorAll('[data-dashboard-toggle]').forEach((b) => {
    b.onclick = () => toggleDashboardItem(b.dataset.dashboardToggle);
  });
  document.querySelectorAll('[data-dashboard-edit]').forEach((b) => {
    b.onclick = () => editDashboardItem(b.dataset.dashboardEdit);
  });
  document.querySelectorAll('[data-dashboard-delete]').forEach((b) => {
    b.onclick = () => deleteDashboardItem(b.dataset.dashboardDelete);
  });
}

function renderWeekBoard() {
  const days = weekDays();
  // 집계는 업무 기준(전주 금요일~이번 주 목요일)만 쓰고, 금요일 칸은 보기용입니다.
  const countedKeys = new Set(days.filter((day) => !day.preview).map((day) => day.key));
  const items = (data.dashboardItems || []).filter((item) => countedKeys.has(item.date));
  const allItems = (data.dashboardItems || []).filter((item) => days.some((day) => day.key === item.date));
  const done = items.filter((item) => item.status === 'done').length;

  document.querySelector('#breadcrumb-project').textContent = '이번 주 대시보드';
  const countedDays = days.filter((day) => !day.preview);
  const lastCounted = countedDays[countedDays.length - 1];
  document.querySelector('#dashboard-date').textContent = `${days[0].key.replaceAll('-', '.')} — ${lastCounted.key.replaceAll('-', '.')} · 전주 금요일부터 이번 주 목요일까지 (금요일은 참고 표시)`;
  document.querySelector('#dashboard-stats').innerHTML = `<div class="stat-card"><div class="stat-label">이번 주 전체</div><div class="stat-value">${items.length}<small>items</small></div></div><div class="stat-card"><div class="stat-label">완료</div><div class="stat-value">${done}<small>/ ${items.length}</small></div></div><div class="stat-card"><div class="stat-label">진행 중</div><div class="stat-value">${items.filter((item) => item.status === 'doing').length}<small>active</small></div></div><div class="stat-card"><div class="stat-label">보류</div><div class="stat-value">${items.filter((item) => item.status === 'hold').length}<small>held</small></div></div>`;
  document.querySelector('#dashboard-today-count').textContent = `${done}/${items.length} 완료`;

  document.querySelector('#dashboard-items').innerHTML = days
    .map((day) => {
      const dayItems = allItems
        .filter((item) => item.date === day.key)
        .sort((a, b) => statusRank(a.status) - statusRank(b.status));
      const body = dayItems.length
        ? dayItems.map(dashboardItemMarkup).join('')
        : '<div class="weekday-empty">등록된 작업 없음</div>';
      const note = day.preview ? '<span class="weekday-note">집계 제외</span>' : '';
      const holiday = holidayLabel(day.key);
      const holidayBadge = holiday ? `<span class="weekday-holiday">${escapeHtml(holiday)}</span>` : '';
      const classes = ['weekday-group', day.preview ? 'preview' : '', holiday ? 'holiday' : ''].filter(Boolean).join(' ');
      return `<section class="${classes}"><div class="weekday-heading"><strong>${day.label}</strong><span>${day.key.replaceAll('-', '.')}</span>${holidayBadge}${note}<em>${dayItems.length}개</em></div>${body}</section>`;
    })
    .join('');

  bindDashboardItemActions();
}

// 일시가 없어서 요일별 판에 안 올라간 메인 TODO를 따로 보여줍니다.
function renderDashboardMainTodos() {
  const today = todayKey();
  const rows = mainTodoRows()
    .filter(({ project: p, todo }) => {
      // 종료된 프로젝트의 메인 TODO는 대시보드에서 숨깁니다.
      if (p.closed) return false;
      // 보류 항목은 대시보드에서 숨깁니다.
      if (todo.status === 'hold') return false;
      if (todo.status !== 'done') return true;
      return Boolean(todo.statusChangedAt) && dateKey(new Date(todo.statusChangedAt)) === today;
    })
    .sort((a, b) => statusRank(a.todo.status) - statusRank(b.todo.status));

  document.querySelector('#dashboard-main-todos').innerHTML = rows.length
    ? rows
        .map(({ project: p, todo }) => {
          const check = todo.status === 'done' ? '✓' : todo.status === 'hold' ? '›' : '';
          return `<div class="dashboard-item ${todo.status === 'done' ? 'completed' : ''} ${todo.status === 'hold' ? 'on-hold' : ''}"><button class="dashboard-check ${todo.status === 'done' ? 'done' : ''}" data-main-toggle="${p.id}|${todo.id}">${check}</button><div class="dashboard-item-main"><div class="dashboard-item-title">${escapeHtml(todo.title)}</div><div class="todo-meta"><span class="dashboard-type development">개발</span><span>·</span><span>${escapeHtml(p.name)}</span><span>·</span><span>${statusLabel(todo.status)}</span>${todo.due ? `<span>·</span><span class="todo-due">${escapeHtml(todo.due.replace('T', ' '))}</span>` : ''}</div></div>${noteButtonMarkup(`data-note-main="${p.id}|${todo.id}"`, Boolean(todo.notePath))}<button class="row-action" data-main-edit="${p.id}|${todo.id}">편집</button><button class="row-action" data-main-project="${p.id}">프로젝트 열기</button></div>`;
        })
        .join('')
    : '<div class="empty">진행할 프로젝트 메인 TODO가 없습니다.</div>';

  document.querySelectorAll('[data-main-toggle]').forEach((b) => {
    b.onclick = () => toggleMainTodo(b.dataset.mainToggle);
  });
  document.querySelectorAll('[data-note-main]').forEach((b) => {
    const [projectId, todoId] = b.dataset.noteMain.split('|');
    b.onclick = () => openNoteEditor({ kind: 'todo', projectId, todoId });
  });
  document.querySelectorAll('[data-main-edit]').forEach((b) => {
    b.onclick = () => openMainTodoModal(b.dataset.mainEdit);
  });
  document.querySelectorAll('[data-main-project]').forEach((b) => {
    b.onclick = () => {
      data.selectedProjectId = b.dataset.mainProject;
      viewMode = 'project';
      activeFileId = null;
      save();
      render();
    };
  });
}

// 프로젝트에 속하지 않는 공통 메모입니다. 짧은 메모는 앱에, 긴 내용은 Vault 노트에 둡니다.
function renderCommonNotes() {
  const notes = data.commonNotes || [];
  document.querySelector('#common-notes').innerHTML = notes.length
    ? notes.map((note, index) => `<div class="note">${escapeHtml(note)}<button data-common-note="${index}">×</button></div>`).join('')
    : '<div class="empty">아직 공통 메모가 없습니다.</div>';

  document.querySelectorAll('[data-common-note]').forEach((b) => {
    b.onclick = () => {
      data.commonNotes.splice(+b.dataset.commonNote, 1);
      save();
      render();
    };
  });
}

function renderDashboard() {
  renderNav();
  renderWeekBoard();
  renderDashboardMainTodos();
  renderCommonNotes();
  renderPeriodHistory();
}

// "프로젝트|TODO" 형식의 키로 메인 TODO를 찾습니다.
function findMainTodo(key) {
  const [projectId, todoId] = String(key || '').split('|');
  const p = data.projects.find((entry) => entry.id === projectId);
  const file = mainFile(p);
  const todo = file?.todos.find((entry) => entry.id === todoId);
  return p && file && todo ? { project: p, file, todo } : null;
}

// 프로젝트 메인 TODO 추가/편집 모달입니다.
// 대시보드의 "＋ 메인 TODO 추가"는 항상 이 모달로 열리고,
// 저장하면 해당 프로젝트의 00-project-main.md에 바로 기록됩니다.
function openMainTodoModal(key = null) {
  const target = key ? findMainTodo(key) : null;
  if (key && !target) return toast('메인 TODO를 찾을 수 없습니다.');

  const candidates = projectsWithMainTodo();
  if (!target && !candidates.length) {
    return toast('메인 TODO 파일이 있는 프로젝트가 없습니다. TODO 폴더를 연결하고 동기화해주세요.');
  }

  const selectedProjectId = target?.project.id || (candidates.find((p) => p.id === data.selectedProjectId) || candidates[0]).id;
  const projectOptions = (target ? [target.project] : candidates).map((p) => [p.id, p.name]);
  const due = dueInputParts(target?.todo.due || `${todayKey()}T09:00`);

  modal(
    target ? '메인 TODO 편집' : '프로젝트 메인 TODO 추가',
    selectField('m-main-project', '프로젝트', projectOptions, selectedProjectId) +
      `<div class="form-field"><label>할 일</label><input id="m-main-title" value="${escapeHtml(target?.todo.title || '')}" placeholder="예: 주간 보고서 정리" autofocus /></div>` +
      selectField('m-status', '상태', STATUS_OPTIONS, target?.todo.status || 'todo') +
      selectField('m-priority', '우선순위', PRIORITY_OPTIONS, target?.todo.priority || 'medium') +
      dueFieldMarkup(due),
    async () => {
      const title = document.querySelector('#m-main-title').value.trim();
      if (!title) return toast('할 일을 입력해주세요.');

      const status = document.querySelector('#m-status').value;
      const priority = document.querySelector('#m-priority').value;
      const dueValue = readDueField();

      if (target) {
        const { project: p, file, todo } = target;
        const previous = { title: todo.title, status: todo.status, priority: todo.priority, due: todo.due, statusChangedAt: todo.statusChangedAt };
        todo.title = title;
        todo.priority = priority;
        todo.due = dueValue;
        setTodoStatus(todo, status);
        if (!(await persistFile(p, file))) {
          revertFile(file, () => Object.assign(todo, previous));
          return;
        }
      } else {
        const p = data.projects.find((entry) => entry.id === document.querySelector('#m-main-project').value);
        const file = mainFile(p);
        if (!file) return toast('선택한 프로젝트에 메인 TODO 파일이 없습니다.');

        const todo = { id: uid(), title, status, priority, estimate: '', due: dueValue, lineIndex: null, prefix: '- ' };
        if (p.folderPath && file.fileName) {
          appendTodoLine(file, todo);
          const result = await window.electronAPI.writeMarkdown({ folderPath: p.folderPath, fileName: file.fileName, content: file.content });
          if (!result.ok) return toast(`파일 저장 실패: ${result.error}`);
        }
        file.todos.push(todo);
      }

      syncLinkedDashboardItems();
      save();
      closeModal();
      render();
      toast(target ? '메인 TODO를 수정했습니다.' : '프로젝트 메인 TODO에 추가했습니다.');
    }
  );

  bindDueField();
}

// 예전 버전에서 만든 독립 일정 항목(메인 TODO와 연결되지 않은 항목) 편집용입니다.
function openLegacyItemModal(item) {
  modal(
    '일정 편집',
    `<p class="report-period">메인 TODO와 연결되지 않은 예전 항목입니다. 앱에만 저장되고 Markdown 파일에는 기록되지 않습니다.</p><div class="form-field"><label>내용</label><input id="m-legacy-title" value="${escapeHtml(item.title || '')}" autofocus /></div><div class="form-field"><label>날짜</label><input id="m-legacy-date" type="date" value="${escapeHtml(item.date || todayKey())}" /></div>` +
      selectField('m-status', '상태', STATUS_OPTIONS, item.status || 'todo') +
      `<div class="form-field"><label>메모</label><input id="m-legacy-memo" value="${escapeHtml(item.memo || '')}" placeholder="선택 사항" /></div>`,
    () => {
      const title = document.querySelector('#m-legacy-title').value.trim();
      if (!title) return toast('내용을 입력해주세요.');
      item.title = title;
      item.date = document.querySelector('#m-legacy-date').value || todayKey();
      item.status = document.querySelector('#m-status').value;
      item.memo = document.querySelector('#m-legacy-memo').value.trim();
      save();
      closeModal();
      render();
      toast('일정을 수정했습니다.');
    }
  );
}

function editDashboardItem(id) {
  const item = (data.dashboardItems || []).find((entry) => entry.id === id);
  if (!item) return;
  const linked = linkedMainTodo(item);
  if (linked) return openMainTodoModal(`${linked.project.id}|${linked.todo.id}`);
  openLegacyItemModal(item);
}

async function toggleDashboardItem(id) {
  const item = data.dashboardItems.find((entry) => entry.id === id);
  if (!item) return;

  const oldStatus = item.status;
  const nextStatus = oldStatus === 'done' ? 'todo' : 'done';
  const linked = linkedMainTodo(item);
  item.status = nextStatus;

  if (linked) {
    const previous = { status: linked.todo.status, statusChangedAt: linked.todo.statusChangedAt };
    setTodoStatus(linked.todo, nextStatus);
    if (!(await persistFile(linked.project, linked.file))) {
      item.status = oldStatus;
      revertFile(linked.file, () => Object.assign(linked.todo, previous));
      return;
    }
  }

  save();
  render();
}

// 연결된 메인 TODO는 지우지 않고 일시만 비워서 요일별 판에서 내립니다.
async function deleteDashboardItem(id) {
  const index = data.dashboardItems.findIndex((item) => item.id === id);
  if (index < 0) return;

  const item = data.dashboardItems[index];
  const linked = linkedMainTodo(item);
  const message = linked ? '요일별 작업에서 제거하고 메인 TODO의 일시도 비울까요?' : '이 일정을 삭제할까요?';
  if (!confirm(message)) return;

  if (linked) {
    const oldDue = linked.todo.due;
    linked.todo.due = '';
    if (!(await persistFile(linked.project, linked.file))) {
      revertFile(linked.file, () => {
        linked.todo.due = oldDue;
      });
      return;
    }
  }

  data.dashboardItems.splice(index, 1);
  save();
  render();
  toast(linked ? '요일별 작업과 메인 TODO 일시를 해제했습니다.' : '일정을 삭제했습니다.');
}

async function toggleMainTodo(key) {
  const target = findMainTodo(key);
  if (!target) return;

  const { project: p, file, todo } = target;
  const previous = { status: todo.status, statusChangedAt: todo.statusChangedAt };
  setTodoStatus(todo, todo.status === 'done' ? 'todo' : 'done');
  if (!(await persistFile(p, file))) {
    revertFile(file, () => Object.assign(todo, previous));
    return;
  }

  syncLinkedDashboardItems();
  save();
  render();
  toast(todo.status === 'done' ? '메인 TODO를 완료했습니다.' : '메인 TODO를 예정으로 변경했습니다.');
}
