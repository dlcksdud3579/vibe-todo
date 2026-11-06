// TODO 폴더의 Markdown 파일을 읽고 쓰는 공용 모듈입니다.
// Electron 메인 프로세스와 MCP 서버가 같은 규칙을 쓰도록 여기에 모았습니다.
// electron 모듈에 기대지 않아 Node로 그대로 테스트할 수 있습니다.
const path = require('path');
const fs = require('fs/promises');

// 프로젝트마다 반드시 하나 있는 메인 TODO 파일입니다.
const MAIN_FILE_NAME = '00-project-main.md';

const MAIN_FILE_TEMPLATE =
  '# 프로젝트 메인 TODO\n\n## 목표\n\n프로젝트의 전체 목표와 방향을 작성하세요.\n\n## 핵심 TODO\n\n- [ ] 프로젝트 목표 정리\n- [ ] 다음 개발 단계 결정\n\n## 메모\n\n';

// 목록형 체크박스가 하나라도 있는 파일만 TODO 파일로 봅니다.
const LIST_TODO_PROBE = /^\s*[-*+]\s+\[[ xX>]\]\s+.+$/m;

// Node의 원시 오류(ENOENT 등) 대신 무엇을 해야 하는지 알 수 있는 메시지를 돌려줍니다.
function describeFsError(error, { folderPath = '', fileName = '', action = 'write' } = {}) {
  const where = folderPath ? ` (${folderPath})` : '';
  if (error?.code === 'ENOENT') {
    if (action === 'delete') return `파일을 찾을 수 없습니다: ${fileName}`;
    return `TODO 폴더를 찾을 수 없습니다${where}. 폴더가 옮겨졌거나 이름이 바뀌었는지 확인한 뒤 프로젝트 설정에서 TODO 경로를 다시 지정해주세요.`;
  }
  if (error?.code === 'ENOTDIR') return `TODO 경로가 폴더가 아닙니다${where}. 프로젝트 설정에서 TODO 경로를 다시 지정해주세요.`;
  if (error?.code === 'EEXIST') return `같은 이름의 파일이 이미 있습니다: ${fileName}`;
  if (error?.code === 'EACCES' || error?.code === 'EPERM') return `파일에 접근할 권한이 없습니다: ${fileName || folderPath}`;
  if (error?.code === 'EBUSY') return `다른 프로그램이 파일을 사용 중입니다: ${fileName || folderPath}`;
  return error?.message || '알 수 없는 오류가 발생했습니다.';
}

// TODO 폴더 바로 아래의 .md 파일만 허용합니다. 하위 폴더나 상위로 빠져나가는 경로는 막습니다.
function safeMarkdownPath(folderPath, fileName) {
  const root = path.resolve(folderPath);
  const target = path.resolve(root, fileName);
  if (path.dirname(target) !== root || !target.toLowerCase().endsWith('.md')) {
    throw new Error('허용되지 않은 Markdown 파일 경로입니다.');
  }
  return target;
}

// 메인 TODO 파일이 없으면 기본 틀로 만들어 둡니다.
async function ensureMainFile(folderPath) {
  const mainFilePath = path.join(folderPath, MAIN_FILE_NAME);
  try {
    await fs.access(mainFilePath);
  } catch {
    await fs.writeFile(mainFilePath, MAIN_FILE_TEMPLATE, 'utf8');
  }
}

// TODO 폴더의 Markdown 파일 목록을 읽습니다.
// 일반 문서나 README는 제외하되, 프로젝트 메인 TODO는 설명만 있어도 항상 포함합니다.
async function readTodoFolder(folderPath) {
  if (!folderPath) return { ok: false, error: 'TODO 폴더가 지정되지 않았습니다.' };
  try {
    await ensureMainFile(folderPath);
    const entries = await fs.readdir(folderPath, { withFileTypes: true });
    const files = [];
    for (const entry of entries.filter((item) => item.isFile() && item.name.toLowerCase().endsWith('.md'))) {
      const filePath = path.join(folderPath, entry.name);
      const content = await fs.readFile(filePath, 'utf8');
      const stat = await fs.stat(filePath);
      const isMain = entry.name.toLowerCase() === MAIN_FILE_NAME;
      if (!isMain && !LIST_TODO_PROBE.test(content)) continue;
      files.push({
        name: entry.name.replace(/\.md$/i, ''),
        fileName: entry.name,
        isMain,
        content,
        modifiedAt: stat.mtime.toISOString()
      });
    }
    files.sort((a, b) => Number(b.isMain) - Number(a.isMain) || a.name.localeCompare(b.name));
    return { ok: true, files };
  } catch (error) {
    return { ok: false, error: describeFsError(error, { folderPath, action: 'read' }) };
  }
}

async function writeMarkdownFile({ folderPath, fileName, content }) {
  try {
    await fs.writeFile(safeMarkdownPath(folderPath, fileName), content, 'utf8');
    return { ok: true };
  } catch (error) {
    return { ok: false, error: describeFsError(error, { folderPath, fileName, action: 'write' }) };
  }
}

// 이미 있는 파일은 덮어쓰지 않습니다. (flag: 'wx')
async function createMarkdownFile({ folderPath, fileName, content = '' }) {
  try {
    await fs.writeFile(safeMarkdownPath(folderPath, fileName), content, { encoding: 'utf8', flag: 'wx' });
    return { ok: true };
  } catch (error) {
    return { ok: false, error: describeFsError(error, { folderPath, fileName, action: 'create' }) };
  }
}

async function deleteMarkdownFile({ folderPath, fileName }) {
  try {
    await fs.unlink(safeMarkdownPath(folderPath, fileName));
    return { ok: true };
  } catch (error) {
    return { ok: false, error: describeFsError(error, { folderPath, fileName, action: 'delete' }) };
  }
}

module.exports = {
  MAIN_FILE_NAME,
  MAIN_FILE_TEMPLATE,
  describeFsError,
  safeMarkdownPath,
  readTodoFolder,
  writeMarkdownFile,
  createMarkdownFile,
  deleteMarkdownFile
};
