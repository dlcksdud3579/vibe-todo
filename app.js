// 진입점: 화면 전환, 상단/사이드바 이벤트 연결, 시작 시 동기화를 담당합니다.
// 실제 기능은 src/ 아래 모듈에 나뉘어 있고, index.html에서 순서대로 로드됩니다.

function render() {
  // 메인 TODO의 일시 변경을 대시보드 항목에 먼저 반영합니다.
  // 저장 상태 문구가 깜빡이지 않도록 save() 대신 조용히 저장합니다.
  if (syncLinkedDashboardItems()) persist();

  document.querySelector('#project-view').hidden = viewMode === 'dashboard';
  document.querySelector('#dashboard-view').hidden = viewMode !== 'dashboard';
  document.querySelector('#dashboard-nav').classList.toggle('active', viewMode === 'dashboard');

  if (viewMode === 'dashboard') renderDashboard();
  else renderProject();
}

function openNoteModal() {
  modal(
    '새 메모',
    '<div class="form-field"><label>메모</label><textarea id="m-note" placeholder="기억해둘 내용이나 다음에 확인할 점"></textarea></div>',
    () => {
      const note = document.querySelector('#m-note').value.trim();
      if (!note) return toast('메모 내용을 입력해주세요.');
      project().notes.push(note);
      save();
      closeModal();
      render();
    }
  );
}

function openCommonNoteModal() {
  modal(
    '새 공통 메모',
    '<div class="form-field"><label>메모</label><textarea id="m-note" placeholder="프로젝트와 상관없이 기억해둘 내용"></textarea></div>',
    () => {
      const note = document.querySelector('#m-note').value.trim();
      if (!note) return toast('메모 내용을 입력해주세요.');
      data.commonNotes.push(note);
      save();
      closeModal();
      render();
    }
  );
}

function downloadJson(filename, payload) {
  const blob = new Blob([payload], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  URL.revokeObjectURL(a.href);
}

function exportBackup() {
  downloadJson(`vibetodo-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(data, null, 2));
  toast('백업 파일을 내보냈습니다.');
}

function importBackup(event) {
  const file = event.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const restored = JSON.parse(reader.result);
      if (!Array.isArray(restored.dashboardItems)) restored.dashboardItems = [];
      if (!Array.isArray(restored.weeklyReports)) restored.weeklyReports = [];
      data = separateProjectPaths(restored);
      activeFileId = null;
      save();
      render();
      toast('백업을 복원했습니다.');
    } catch {
      toast('올바른 JSON 백업 파일이 아닙니다.');
    }
  };
  reader.readAsText(file);
}

function toggleFileTabs() {
  const p = project();
  if (!p) return;
  p.fileTabsCompact = !p.fileTabsCompact;
  save();
  render();
  toast(p.fileTabsCompact ? 'TODO 파일 탭을 한 줄로 표시합니다.' : 'TODO 파일 탭을 전체 표시합니다.');
}

function bindEvents() {
  // 대시보드
  document.querySelector('#dashboard-nav').onclick = () => {
    viewMode = 'dashboard';
    render();
  };
  document.querySelector('#new-dashboard-item').onclick = () => openMainTodoModal();
  document.querySelector('#weekly-report').onclick = () => openReportComposer(0);
  document.querySelector('#add-common-note').onclick = openCommonNoteModal;
  document.querySelector('#common-note').onclick = () => openNoteEditor({ kind: 'common' });

  // 프로젝트
  document.querySelector('#new-project').onclick = newProject;
  document.querySelector('#edit-project').onclick = openProjectModal;
  document.querySelector('#open-vscode').onclick = openProjectInVSCode;
  document.querySelector('#add-note').onclick = openNoteModal;
  document.querySelector('#project-note').onclick = () => openNoteEditor({ kind: 'project', projectId: project()?.id });
  document.querySelector('#obsidian-settings').onclick = openVaultModal;
  document.querySelector('#refresh-git-status').onclick = () => checkGitStatus(project(), true);

  // TODO 목록
  document.querySelector('#new-file').onclick = openFileModal;
  document.querySelector('#sync-files').onclick = syncFiles;
  document.querySelector('#toggle-file-tabs').onclick = toggleFileTabs;
  document.querySelector('#new-todo').onclick = () => {
    if (!activeFile(project())) return toast('먼저 TODO 파일을 선택해주세요.');
    openTodoModal();
  };
  document.querySelector('#status-filter').onchange = (e) => {
    filter = e.target.value;
    render();
  };
  document.querySelector('#todo-sort').onchange = (e) => {
    todoSort = e.target.value;
    render();
  };

  // 백업
  document.querySelector('#export-data').onclick = exportBackup;
  document.querySelector('#import-data').onchange = importBackup;
}

function showRuntimeBadge() {
  if (!window.electronAPI) return;
  window.electronAPI.getAppInfo().then((info) => {
    const badge = document.querySelector('#runtime-badge');
    if (badge) badge.textContent = `ELECTRON ${info.version}`;
  });
}

bindEvents();
showRuntimeBadge();
render();
// 앱을 켜기만 해도 MCP 서버가 읽을 워크스페이스 사본이 생기도록 한 번 저장합니다.
persist();
void syncSelectedProjectOnStartup();
