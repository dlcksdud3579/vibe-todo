// Obsidian Vault 안에서 메모 파일 경로를 만들고 검증합니다.
// electron 모듈에 기대지 않아 Node로 그대로 테스트할 수 있습니다.
const path = require('path');

// Vault 안에서 VibeTodo 메모가 모이는 최상위 폴더입니다.
const NOTE_ROOT = 'VibeTodo';

// 파일 이름에 쓸 수 없는 문자와 Obsidian에서 의미를 갖는 문자를 걸러냅니다.
function sanitizeNoteName(name, fallback = '메모') {
  const cleaned = String(name || '')
    .replace(/[\\/:*?"<>|#^[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '')
    .replace(/\.+$/, '')
    .slice(0, 80)
    .trim();
  return cleaned || fallback;
}

// 프로젝트 메모가 들어갈 Vault 내부 폴더입니다. (예: VibeTodo/vibetodo)
function projectFolder(projectName) {
  return `${NOTE_ROOT}/${sanitizeNoteName(projectName, '프로젝트')}`;
}

// 메모 파일의 Vault 기준 상대 경로를 만듭니다.
// - todo/meeting: '2026-10-13 한솔제지 회의.md'처럼 날짜를 앞에 둡니다.
// - project: 프로젝트당 하나인 관리사항 노트입니다.
// - common: 프로젝트에 속하지 않는 공통 메모 노트 하나입니다.
function noteRelativePath({ projectName, kind = 'todo', title = '', date = '' } = {}) {
  if (kind === 'common') return `${NOTE_ROOT}/공통 메모.md`;
  const folder = projectFolder(projectName);
  if (kind === 'project') return `${folder}/${sanitizeNoteName(`${projectName} 관리사항`, '관리사항')}.md`;
  const day = String(date || '').match(/^\d{4}-\d{2}-\d{2}/)?.[0] || '';
  const base = sanitizeNoteName(title, kind === 'meeting' ? '회의' : 'TODO');
  return `${folder}/${day ? `${day} ` : ''}${base}.md`;
}

// Vault 밖으로 나가는 경로와 .md가 아닌 파일을 막습니다.
function resolveNotePath(vaultPath, relativePath) {
  if (!vaultPath) throw new Error('Obsidian Vault 경로가 설정되지 않았습니다.');
  const raw = String(relativePath || '').trim();
  if (!raw) throw new Error('메모 경로가 비어 있습니다.');
  if (path.isAbsolute(raw) || /^[a-zA-Z]:/.test(raw)) throw new Error('허용되지 않은 메모 경로입니다.');

  const root = path.resolve(vaultPath);
  const target = path.resolve(root, raw);
  const inside = target === root ? false : target.startsWith(root + path.sep);
  if (!inside || !target.toLowerCase().endsWith('.md')) throw new Error('허용되지 않은 메모 경로입니다.');
  return target;
}

// 파일 시스템 경로를 Vault 기준 상대 경로(슬래시 구분)로 되돌립니다.
function toRelativeNotePath(vaultPath, absolutePath) {
  return path.relative(path.resolve(vaultPath), absolutePath).split(path.sep).join('/');
}

module.exports = { NOTE_ROOT, sanitizeNoteName, projectFolder, noteRelativePath, resolveNotePath, toRelativeNotePath };
