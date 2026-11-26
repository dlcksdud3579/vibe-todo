// 프로젝트 화면(사이드바, 통계, 파일 탭, 진행 현황, Git 상태, 메모) 렌더링입니다.

function renderProject() {
  const p = project();
  if (!p) return;

  const file = activeFile(p);
  if (file) activeFileId = file.id;

  const todos = allTodos(p);
  // 보류 항목은 진행률 계산에서 제외합니다.
  const progressTodos = todos.filter((t) => t.status !== 'hold');
  const done = progressTodos.filter((t) => t.status === 'done').length;
  const doing = todos.filter((t) => t.status === 'doing').length;
  const progress = progressTodos.length ? Math.round((done / progressTodos.length) * 100) : 0;

  document.querySelector('#breadcrumb-project').textContent = p.name;
  document.querySelector('#project-title').textContent = p.name;
  document.querySelector('#project-description').textContent = p.description || '설명이 없습니다.';

  const projectPath = document.querySelector('#project-path');
  projectPath.textContent = p.projectPath ? `프로젝트 · ${p.projectPath}` : '프로젝트 경로가 설정되지 않았습니다.';
  projectPath.title = p.projectPath || '';

  const todoPath = document.querySelector('#todo-path');
  todoPath.textContent = p.folderPath ? `TODO · ${p.folderPath}` : 'TODO 경로가 설정되지 않았습니다.';
  todoPath.title = p.folderPath || '';

  const gitStatus = document.querySelector('#project-git-status');
  gitStatus.textContent = `● ${p.projectPath ? gitStatusLabel(p) : '프로젝트 경로 미연결'}`;
  gitStatus.className = `git-project-status ${p.gitStatus || 'unknown'}`;
  document.querySelector('#project-closed-badge').hidden = !p.closed;

  document.querySelector('#open-vscode').disabled = !p.projectPath;

  renderNav();
  document.querySelector('#stats-grid').innerHTML = `<div class="stat-card"><div class="stat-label">전체 TODO</div><div class="stat-value">${todos.length}<small>items</small></div></div><div class="stat-card"><div class="stat-label">완료</div><div class="stat-value">${done}<small>/ ${progressTodos.length}</small></div></div><div class="stat-card"><div class="stat-label">진행 중</div><div class="stat-value">${doing}<small>active</small></div></div><div class="stat-card"><div class="stat-label">TODO 파일</div><div class="stat-value">${p.files.length}<small>files</small></div></div>`;

  renderFocus(todos);
  renderFiles(p, file);
  renderTodos(file);
  renderHealth(todos, progress, p.files);
  renderGitStatus(p);
  renderNotes(p);
}

// 사이드바에 보일 프로젝트입니다. 종료된 프로젝트는 숨기되,
// "종료된 프로젝트 보기"를 켰거나 지금 열어 둔 프로젝트면 그대로 보여줍니다.
function navProjects() {
  return data.projects.filter(
    (p) => !p.closed || data.showClosedProjects || (viewMode === 'project' && p.id === data.selectedProjectId)
  );
}

function renderNav() {
  const visible = navProjects();
  document.querySelector('#project-nav').innerHTML = visible
    .map((p) => {
      const active = viewMode === 'project' && p.id === data.selectedProjectId;
      const remaining = allTodos(p).filter((t) => t.status !== 'done').length;
      const badge = p.closed
        ? '<span class="closed-badge">종료</span>'
        : `<span class="git-badge ${p.gitStatus || 'unknown'}">${gitStatusLabel(p)}</span>`;
      return `<button class="project-item ${active ? 'active' : ''} ${p.closed ? 'closed' : ''}" data-project="${p.id}"><i class="project-dot" style="background:${p.color || 'var(--accent-2)'}"></i><span class="project-name">${escapeHtml(p.name)}</span>${badge}<span class="project-count">${remaining}</span></button>`;
    })
    .join('');

  const closedCount = data.projects.filter((p) => p.closed).length;
  const toggle = document.querySelector('#toggle-closed-projects');
  toggle.hidden = closedCount === 0;
  toggle.textContent = `${data.showClosedProjects ? '종료된 프로젝트 숨기기' : '종료된 프로젝트 보기'} (${closedCount})`;

  // 종료된 프로젝트는 Git 상태를 자동으로 조회하지 않습니다. (열면 그때 조회합니다)
  visible.filter((p) => !p.closed).forEach((p) => checkGitStatus(p));

  document.querySelectorAll('[data-project]').forEach((b) => {
    b.onclick = async () => {
      data.selectedProjectId = b.dataset.project;
      viewMode = 'project';
      activeFileId = null;
      const p = project();
      if (p.folderPath && !p.folderLoaded) await refreshFolder(p, false);
      await checkGitStatus(p);
      save();
      render();
    };
  });
}

// 다음 작업 카드는 현재 화면에서 숨겨 둡니다. (#next-todo-card를 다시 넣으면 그대로 동작합니다)
function renderFocus(todos) {
  const card = document.querySelector('#next-todo-card');
  if (!card) return;
  const next = todos.find((t) => t.status === 'doing') || todos.find((t) => t.status === 'todo');
  card.innerHTML = next
    ? `<div class="focus-content"><div class="focus-icon">→</div><div><p class="eyebrow">NEXT UP · ${next.priority.toUpperCase()} PRIORITY</p><h3>${escapeHtml(next.title)}</h3><p>예상 ${escapeHtml(next.estimate || '미정')}</p></div><span class="focus-tag">${next.status === 'doing' ? '진행 중' : '다음 작업'}</span></div>`
    : '<div class="focus-content"><div class="focus-icon">✓</div><div><p class="eyebrow">ALL CLEAR</p><h3>TODO를 모두 완료했습니다.</h3><p>새 TODO를 추가해보세요.</p></div></div>';
}

function fileProgress(file) {
  const eligible = file?.todos.filter((t) => t.status !== 'hold') || [];
  const total = eligible.length;
  const done = eligible.filter((t) => t.status === 'done').length;
  return { total, done, percent: total ? Math.round((done / total) * 100) : 0 };
}

function renderFiles(p, file) {
  const tabs = document.querySelector('#file-tabs');
  const tabsCompact = !!p.fileTabsCompact;
  tabs.hidden = false;
  tabs.classList.toggle('is-compact', tabsCompact);
  tabs.innerHTML = p.files.length
    ? p.files
        .map((f) => `<button class="file-tab ${f.id === file?.id ? 'active' : ''}" data-file="${f.id}">${f.isMain ? '★ ' : ''}${escapeHtml(f.name)}<span>${f.todos.length} · ${formatModifiedDate(f.gitModifiedAt || f.modifiedAt)}</span></button>`)
        .join('')
    : '<div class="empty">연결된 폴더에 Markdown 파일이 없습니다.</div>';

  const toggleButton = document.querySelector('#toggle-file-tabs');
  toggleButton.textContent = tabsCompact ? '탭 전체 표시' : '탭 한 줄 보기';
  toggleButton.setAttribute('aria-pressed', String(tabsCompact));

  document.querySelectorAll('[data-file]').forEach((b) => {
    b.onclick = () => {
      activeFileId = b.dataset.file;
      render();
    };
  });

  const stats = fileProgress(file);
  const commit = file?.latestCommit;
  const commitInfo = commit
    ? ` · 마지막 커밋 <span class="commit-info" title="${escapeHtml(`${commit.author} · ${commit.message}`)}">${escapeHtml(commit.hash)} · ${escapeHtml(commit.message)}</span>`
    : file
      ? ` · 파일 수정 ${formatModifiedDate(file.modifiedAt)}`
      : '';
  document.querySelector('#file-meta').innerHTML = `${file?.isMain ? '메인 TODO · ' : ''}${file?.name || 'TODO 파일'} · ${stats.done}/${stats.total}개 완료 · ${stats.percent}%${commitInfo}`;
}

function renderHealth(todos, progress, files = []) {
  const fileRows = files.length
    ? files
        .map((file) => {
          const stats = fileProgress(file);
          return `<button class="file-progress-row" data-file="${file.id}"><span class="file-progress-name">${file.isMain ? '★ ' : ''}${escapeHtml(file.name)}</span><span class="file-progress-track"><i style="width:${stats.percent}%"></i></span><span class="file-progress-value">${stats.percent}% <small>${stats.done}/${stats.total}</small></span></button>`;
        })
        .join('')
    : '<div class="empty">연결된 TODO 파일이 없습니다.</div>';

  const remaining = todos.filter((t) => t.status !== 'done' && t.status !== 'hold').length;
  document.querySelector('#health-content').innerHTML = `<div class="health-ring" style="--progress:${progress}%"><div><strong>${progress}%</strong><span>전체 완료율</span></div></div><div class="health-lines"><div class="health-line"><span>완료</span><b>${todos.filter((t) => t.status === 'done').length}</b></div><div class="health-line"><span>진행 중</span><b>${todos.filter((t) => t.status === 'doing').length}</b></div><div class="health-line"><span>남은 항목</span><b>${remaining}</b></div></div><div class="file-progress-list"><div class="file-progress-heading">파일별 진행률</div>${fileRows}</div>`;

  document.querySelectorAll('.file-progress-row').forEach((b) => {
    b.onclick = () => {
      activeFileId = b.dataset.file;
      render();
    };
  });
}

function renderGitStatus(p) {
  const target = document.querySelector('#git-content');
  if (!target) return;

  if (!p?.projectPath) {
    target.innerHTML = '<div class="empty git-empty">프로젝트 경로를 먼저 연결해주세요.</div>';
    return;
  }
  if (!p.gitStatus || p.gitStatus === 'unknown') {
    target.innerHTML = '<div class="activity-muted">Git 상태를 확인하는 중…</div>';
    return;
  }
  if (p.gitStatus === 'disconnected') {
    target.innerHTML = `<div class="empty git-empty">${escapeHtml(p.gitStatusError || 'Git 저장소가 아닙니다.')}</div>`;
    return;
  }

  const meta = p.gitStatusDetails || {};
  const files = meta.files || [];
  const fileList = files.length
    ? `<div class="git-file-list">${files
        .slice(0, 6)
        .map((file) => {
          const state = file.untracked ? 'untracked' : file.staged ? 'staged' : 'modified';
          const marker = file.untracked ? '??' : file.staged ? 'S' : 'M';
          return `<div class="git-file-row"><span class="git-file-state ${state}">${marker}</span><span title="${escapeHtml(file.path)}">${escapeHtml(file.path)}</span></div>`;
        })
        .join('')}${files.length > 6 ? `<div class="git-more">외 ${files.length - 6}개 파일</div>` : ''}</div>`
    : '<div class="git-clean">변경 사항 없음</div>';

  target.innerHTML = `<div class="git-summary"><div><span>브랜치</span><b>${escapeHtml(meta.branch || '확인 안 됨')}</b></div><div><span>원격</span><b title="${escapeHtml(meta.remote || '원격 없음')}">${escapeHtml(meta.remote || '원격 없음')}</b></div><div><span>변경 파일</span><b>${meta.changedCount || 0}개</b></div><div><span>Staged</span><b>${meta.stagedCount || 0}개</b></div></div>${fileList}`;
}

function renderNotes(p) {
  document.querySelector('#notes-list').innerHTML = p.notes?.length
    ? p.notes.map((n, i) => `<div class="note">${escapeHtml(n)}<button data-note="${i}">×</button></div>`).join('')
    : '<div class="empty">아직 메모가 없습니다.</div>';

  document.querySelectorAll('[data-note]').forEach((b) => {
    b.onclick = () => {
      p.notes.splice(+b.dataset.note, 1);
      save();
      render();
    };
  });
}

function openFileModal() {
  const p = project();
  if (!p.folderPath) return toast('먼저 TODO 폴더를 연결해주세요.');

  modal(
    '새 TODO 파일',
    '<div class="form-field"><label>파일 이름</label><input id="m-name" placeholder="예: 2차 개선, 버그 수정" autofocus /></div>',
    async () => {
      let name = document.querySelector('#m-name').value.trim();
      if (!name) return toast('파일 이름을 입력해주세요.');
      if (!name.toLowerCase().endsWith('.md')) name += '.md';

      const result = await window.electronAPI.createMarkdown({ folderPath: p.folderPath, fileName: name, content: '# TODO\n\n' });
      if (!result.ok) return toast(`파일 생성 실패: ${result.error}`);
      closeModal();
      await refreshFolder(p);
      toast('Markdown TODO 파일을 만들었습니다.');
    }
  );
}

function openProjectModal() {
  const p = project();
  modal(
    '프로젝트 편집',
    `<div class="form-field"><label>프로젝트 이름</label><input id="m-name" value="${escapeHtml(p.name)}" autofocus /></div><div class="form-field"><label>설명</label><textarea id="m-description">${escapeHtml(p.description || '')}</textarea></div>${pathField('project', '프로젝트 경로', p.projectPath, '예: D:\\project\\my-app')}${pathField('todo', 'TODO 경로', p.folderPath, '예: D:\\project\\my-app\\todo')}<label class="toggle-field"><input id="m-closed" type="checkbox" ${p.closed ? 'checked' : ''} /><span>종료된 프로젝트<small>사이드바와 대시보드에서 숨깁니다.</small></span></label>`,
    async () => {
      const name = document.querySelector('#m-name').value.trim();
      if (!name) return toast('프로젝트 이름을 입력해주세요.');

      const [projectValidation, todoValidation] = await Promise.all([
        validatedFolderPath(document.querySelector('#m-project-path').value),
        validatedFolderPath(document.querySelector('#m-todo-path').value)
      ]);
      if (!projectValidation.ok) return toast(`프로젝트 경로: ${projectValidation.error}`);
      if (!todoValidation.ok) return toast(`TODO 경로: ${todoValidation.error}`);

      const todoPathChanged = p.folderPath !== todoValidation.path;
      p.name = name;
      p.description = document.querySelector('#m-description').value.trim();
      p.projectPath = projectValidation.path;
      p.folderPath = todoValidation.path;
      const closed = document.querySelector('#m-closed').checked;
      if (closed !== Boolean(p.closed)) p.closedAt = closed ? new Date().toISOString() : null;
      p.closed = closed;
      p.gitStatus = null;
      p.gitStatusCheckedPath = null;
      if (todoPathChanged) p.folderLoaded = false;
      closeModal();

      if (todoPathChanged && p.folderPath) {
        await refreshFolder(p);
        toast('프로젝트 정보와 TODO 경로를 저장했습니다.');
        return;
      }
      if (todoPathChanged) {
        p.files = [];
        activeFileId = null;
      }
      save();
      render();
      toast('프로젝트 정보를 저장했습니다.');
    }
  );
  bindPathPickers();
}

function newProject() {
  modal(
    '새 프로젝트',
    `<div class="form-field"><label>프로젝트 이름</label><input id="m-name" placeholder="예: habit-tracker" autofocus /></div><div class="form-field"><label>설명</label><textarea id="m-description" placeholder="이 프로젝트에서 만들고 있는 것"></textarea></div>${pathField('project', '프로젝트 경로', '', '예: D:\\project\\my-app')}${pathField('todo', 'TODO 경로', '', '예: D:\\project\\my-app\\todo')}`,
    async () => {
      const name = document.querySelector('#m-name').value.trim();
      if (!name) return toast('프로젝트 이름을 입력해주세요.');

      const [projectValidation, todoValidation] = await Promise.all([
        validatedFolderPath(document.querySelector('#m-project-path').value),
        validatedFolderPath(document.querySelector('#m-todo-path').value)
      ]);
      if (!projectValidation.ok) return toast(`프로젝트 경로: ${projectValidation.error}`);
      if (!todoValidation.ok) return toast(`TODO 경로: ${todoValidation.error}`);

      const p = {
        id: uid(),
        name,
        description: document.querySelector('#m-description').value.trim(),
        projectPath: projectValidation.path,
        folderPath: todoValidation.path,
        color: '#70d5c2',
        notes: [],
        files: []
      };
      data.projects.push(p);
      data.selectedProjectId = p.id;
      activeFileId = null;
      closeModal();

      if (p.folderPath) {
        await refreshFolder(p);
        toast('새 프로젝트와 TODO 경로를 추가했습니다.');
        return;
      }
      save();
      render();
      toast('새 프로젝트를 추가했습니다.');
    }
  );
  bindPathPickers();
}
