// 렌더러의 localStorage 워크스페이스를 디스크에 미러링합니다.
// 앱 밖(MCP 서버)에서 프로젝트 목록과 TODO 폴더 경로를 알 수 있게 하는 것이 목적입니다.
// 진실의 원본은 여전히 렌더러이고, 이 파일은 읽기 전용 사본으로만 씁니다.
const path = require('path');
const fs = require('fs/promises');
const { workspaceFilePath } = require('../shared/workspace-path');

// 미러에 담지 않는 값입니다. 메모리에만 의미가 있거나 사본에 두기엔 큽니다.
const OMITTED_FILE_KEYS = new Set(['content', 'lineCommits']);

// 파일 본문과 Git blame 결과를 걷어낸 가벼운 사본을 만듭니다.
// 본문은 Markdown 파일 자체가 원본이므로 MCP 서버가 디스크에서 직접 읽습니다.
function slimWorkspace(data) {
  return {
    savedAt: new Date().toISOString(),
    selectedProjectId: data?.selectedProjectId || null,
    vaultPath: data?.vaultPath || '',
    projects: (data?.projects || []).map((p) => ({
      id: p.id,
      name: p.name,
      description: p.description || '',
      color: p.color || '',
      projectPath: p.projectPath || '',
      folderPath: p.folderPath || '',
      closed: Boolean(p.closed),
      gitRepoExcludes: Array.isArray(p.gitRepoExcludes) ? p.gitRepoExcludes : [],
      notes: Array.isArray(p.notes) ? p.notes : [],
      files: (p.files || []).map((file) => {
        const slim = {};
        Object.keys(file || {}).forEach((key) => {
          if (!OMITTED_FILE_KEYS.has(key)) slim[key] = file[key];
        });
        // TODO도 본문 줄 원본은 빼고 메모 연결 정보만 남깁니다.
        slim.todos = (file.todos || []).map((todo) => ({
          title: todo.title,
          status: todo.status,
          priority: todo.priority,
          estimate: todo.estimate || '',
          due: todo.due || '',
          lineIndex: todo.lineIndex,
          notePath: todo.notePath || '',
          statusChangedAt: todo.statusChangedAt || ''
        }));
        return slim;
      })
    }))
  };
}

// 렌더러가 이미 직렬화한 JSON 문자열을 받아 가벼운 사본으로 다시 써 둡니다.
async function saveWorkspace(serialized) {
  try {
    const parsed = typeof serialized === 'string' ? JSON.parse(serialized) : serialized;
    const target = workspaceFilePath();
    await fs.mkdir(path.dirname(target), { recursive: true });
    // 쓰다가 앱이 꺼져도 기존 사본이 깨지지 않도록 임시 파일에 쓰고 바꿉니다.
    const temp = `${target}.tmp`;
    await fs.writeFile(temp, JSON.stringify(slimWorkspace(parsed), null, 2), 'utf8');
    await fs.rename(temp, target);
    return { ok: true, path: target };
  } catch (error) {
    return { ok: false, error: error?.message || '워크스페이스 사본을 저장하지 못했습니다.' };
  }
}

async function readWorkspace() {
  const target = workspaceFilePath();
  try {
    return { ok: true, path: target, workspace: JSON.parse(await fs.readFile(target, 'utf8')) };
  } catch (error) {
    if (error?.code === 'ENOENT') {
      return {
        ok: false,
        path: target,
        error: `워크스페이스 사본이 없습니다 (${target}). VibeTodo 앱을 한 번 실행하면 만들어집니다.`
      };
    }
    return { ok: false, path: target, error: error?.message || '워크스페이스 사본을 읽지 못했습니다.' };
  }
}

module.exports = { slimWorkspace, saveWorkspace, readWorkspace };
