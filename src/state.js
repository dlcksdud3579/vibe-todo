// 앱 전역 상태와 localStorage 저장/복원을 담당합니다.

const STORAGE_KEY = 'vibetodo-workspace-v1';

const uid = () => Math.random().toString(36).slice(2, 9);

const demoData = {
  selectedProjectId: 'p1',
  projects: [
    {
      id: 'p1',
      name: 'vibetodo',
      description: '여러 프로젝트의 바이브 코딩 흐름을 한 곳에서 관리합니다.',
      color: '#b9f56b',
      notes: ['한 번에 하나의 TODO만 진행하기', '기능 구현 후 바로 검증하기'],
      files: [
        {
          id: 'f1',
          name: 'MVP 출시',
          fileName: null,
          todos: [
            { id: 't1', title: '프로젝트 대시보드 레이아웃 구성', status: 'done', priority: 'high', estimate: '1h' },
            { id: 't2', title: '프로젝트별 TODO 파일 모델 만들기', status: 'done', priority: 'high', estimate: '1.5h' },
            { id: 't3', title: '진행률과 다음 TODO 카드 연결', status: 'doing', priority: 'high', estimate: '1h' },
            { id: 't4', title: 'JSON 백업 / 복원 기능 추가', status: 'todo', priority: 'medium', estimate: '1h' }
          ]
        },
        {
          id: 'f2',
          name: '다음 개선',
          fileName: null,
          todos: [
            { id: 't5', title: '키보드 단축키 지원', status: 'todo', priority: 'low', estimate: '30m' },
            { id: 't6', title: '마감일과 알림 추가', status: 'todo', priority: 'medium', estimate: '2h' }
          ]
        }
      ]
    }
  ]
};

// 프로젝트 경로와 TODO 경로를 하나의 folderPath로 쓰던 예전 데이터를 분리합니다.
function separateProjectPaths(result) {
  const migrating = result.pathModelVersion !== 2;
  (result.projects || []).forEach((p) => {
    if (!p.projectPath || (migrating && p.projectPath === p.folderPath)) p.projectPath = '';
    if (p.fileTabsHidden && p.fileTabsCompact === undefined) p.fileTabsCompact = true;
    delete p.fileTabsHidden;
    // 예전 버전이 저장해 둔 조회 중 플래그를 걷어냅니다.
    delete p.gitStatusChecking;
    // 하위 저장소 제외 목록(사용자 설정, 저장·백업 대상)과 마지막 탐색 결과 캐시입니다.
    // 백업 가져오기도 이 함수를 거치므로 여기서 기본값을 채웁니다.
    p.gitRepoExcludes = Array.isArray(p.gitRepoExcludes)
      ? [...new Set(p.gitRepoExcludes.filter((item) => typeof item === 'string' && item).map((item) => item.replace(/\\/g, '/').replace(/\/+$/, '')))]
      : [];
    if (!Array.isArray(p.gitRepos)) p.gitRepos = [];
  });
  result.pathModelVersion = 2;
  return result;
}

function withDefaults(result) {
  if (!Array.isArray(result.dashboardItems)) result.dashboardItems = [];
  // Obsidian Vault 경로입니다. 비어 있으면 메모 연동이 꺼진 상태입니다.
  if (typeof result.vaultPath !== 'string') result.vaultPath = '';
  // 프로젝트에 속하지 않는 공통 메모입니다.
  if (!Array.isArray(result.commonNotes)) result.commonNotes = [];
  // 예전 버전에서 저장한 주간 보고서는 백업 호환을 위해 그대로 보존합니다.
  if (!Array.isArray(result.weeklyReports)) result.weeklyReports = [];
  return separateProjectPaths(result);
}

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
    return withDefaults(saved || structuredClone(demoData));
  } catch {
    return withDefaults(structuredClone(demoData));
  }
}

let data = load();
let activeFileId = null;
let filter = 'all';
let todoSort = 'status';
let viewMode = 'dashboard';

// Git 조회 중 플래그처럼 실행 중에만 의미가 있는 값은 저장하지 않습니다.
// 저장되면 다음 실행에서 조회가 영구히 건너뛰어집니다.
const TRANSIENT_KEYS = new Set(['gitStatusChecking']);

// 워크스페이스 사본을 디스크에 남기는 간격입니다. 저장이 잦아 묶어서 씁니다.
const MIRROR_DELAY_MS = 500;
let mirrorTimer = null;

// 앱 밖(MCP 서버)에서 프로젝트 목록과 TODO 폴더 경로를 읽을 수 있게 사본을 남깁니다.
// 실패해도 앱 동작에는 영향이 없으므로 조용히 넘어갑니다.
function mirrorWorkspace(serialized) {
  if (!window.electronAPI?.saveWorkspaceState) return;
  clearTimeout(mirrorTimer);
  mirrorTimer = setTimeout(() => {
    Promise.resolve(window.electronAPI.saveWorkspaceState(serialized)).catch((error) => {
      console.warn('워크스페이스 사본 저장 실패', error);
    });
  }, MIRROR_DELAY_MS);
}

function persist() {
  const serialized = JSON.stringify(data, (key, value) => (TRANSIENT_KEYS.has(key) ? undefined : value));
  localStorage.setItem(STORAGE_KEY, serialized);
  mirrorWorkspace(serialized);
}

function save() {
  persist();
  document.querySelector('#save-status').textContent = '자동 저장됨 · 방금';
}

function project() {
  return data.projects.find((p) => p.id === data.selectedProjectId) || data.projects[0];
}

function allTodos(p) {
  return p.files.flatMap((f) => f.todos || []);
}

function activeFile(p) {
  return p.files.find((f) => f.id === activeFileId) || p.files[0];
}

// 프로젝트의 메인 TODO 파일(00-project-main.md)을 찾습니다.
function mainFile(p) {
  return p?.files.find((file) => file.isMain) || null;
}
