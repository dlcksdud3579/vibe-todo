// Vault 안의 메모 파일을 읽고 씁니다. electron 모듈에 기대지 않아 Node로 테스트할 수 있습니다.
const path = require('path');
const fs = require('fs/promises');
const { resolveNotePath, toRelativeNotePath, projectFolder } = require('./note-paths');

// Node의 원시 오류 대신 무엇을 해야 하는지 알 수 있는 메시지를 돌려줍니다.
function describeNoteError(error, { vaultPath = '', relativePath = '' } = {}) {
  if (error?.code === 'ENOENT') return `메모 파일을 찾을 수 없습니다: ${relativePath}`;
  if (error?.code === 'ENOTDIR') return `Vault 경로가 폴더가 아닙니다 (${vaultPath}). 설정에서 Vault 경로를 다시 지정해주세요.`;
  if (error?.code === 'EACCES' || error?.code === 'EPERM') return `메모 파일에 접근할 권한이 없습니다: ${relativePath || vaultPath}`;
  if (error?.code === 'EBUSY') return `다른 프로그램이 메모 파일을 사용 중입니다: ${relativePath}`;
  return error?.message || '메모를 처리하지 못했습니다.';
}

async function readNote({ vaultPath, relativePath } = {}) {
  try {
    const target = resolveNotePath(vaultPath, relativePath);
    const [content, stat] = await Promise.all([fs.readFile(target, 'utf8'), fs.stat(target)]);
    return { ok: true, exists: true, content, relativePath, modifiedAt: stat.mtime.toISOString() };
  } catch (error) {
    // 아직 만들지 않은 메모는 오류가 아니라 '빈 메모'로 다룹니다.
    if (error?.code === 'ENOENT') return { ok: true, exists: false, content: '', relativePath };
    return { ok: false, error: describeNoteError(error, { vaultPath, relativePath }) };
  }
}

// 앱이 읽은 뒤 Obsidian에서 파일이 바뀌었는지 확인합니다.
// base* 값은 읽을 때 받은 상태이고, 지금 파일 상태와 다르면 덮어쓰지 않고 충돌로 알립니다.
async function detectConflict(target, { baseModifiedAt, baseExists }) {
  if (baseModifiedAt === undefined && baseExists === undefined) return null;

  let current = null;
  try {
    const [content, stat] = await Promise.all([fs.readFile(target, 'utf8'), fs.stat(target)]);
    current = { content, modifiedAt: stat.mtime.toISOString() };
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error;
  }

  if (!current) {
    // 앱이 읽을 때 있던 파일이 사라졌습니다. (Obsidian에서 삭제·이동)
    return baseExists ? { reason: 'deleted', current: null } : null;
  }
  if (!baseExists) return { reason: 'created', current };
  if (baseModifiedAt && current.modifiedAt !== baseModifiedAt) return { reason: 'modified', current };
  return null;
}

async function writeNote({ vaultPath, relativePath, content = '', baseModifiedAt, baseExists, force = false } = {}) {
  try {
    const target = resolveNotePath(vaultPath, relativePath);
    if (!force) {
      const conflict = await detectConflict(target, { baseModifiedAt, baseExists });
      if (conflict) return { ok: false, conflict: conflict.reason, current: conflict.current, relativePath };
    }
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, content, 'utf8');
    const stat = await fs.stat(target);
    return { ok: true, relativePath, modifiedAt: stat.mtime.toISOString() };
  } catch (error) {
    return { ok: false, error: describeNoteError(error, { vaultPath, relativePath }) };
  }
}

async function deleteNote({ vaultPath, relativePath } = {}) {
  try {
    await fs.unlink(resolveNotePath(vaultPath, relativePath));
    return { ok: true };
  } catch (error) {
    if (error?.code === 'ENOENT') return { ok: true };
    return { ok: false, error: describeNoteError(error, { vaultPath, relativePath }) };
  }
}

// 프로젝트 폴더 안의 메모를 모읍니다. Obsidian에서 직접 만든 노트도 함께 보입니다.
async function listNotes({ vaultPath, projectName } = {}) {
  if (!vaultPath) return { ok: false, error: 'Obsidian Vault 경로가 설정되지 않았습니다.' };
  try {
    const folder = path.resolve(vaultPath, projectFolder(projectName));
    const entries = await fs.readdir(folder, { withFileTypes: true });
    const notes = [];
    for (const entry of entries.filter((item) => item.isFile() && item.name.toLowerCase().endsWith('.md'))) {
      const filePath = path.join(folder, entry.name);
      const [content, stat] = await Promise.all([fs.readFile(filePath, 'utf8'), fs.stat(filePath)]);
      notes.push({
        name: entry.name.replace(/\.md$/i, ''),
        relativePath: toRelativeNotePath(vaultPath, filePath),
        content,
        modifiedAt: stat.mtime.toISOString()
      });
    }
    notes.sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt));
    return { ok: true, notes };
  } catch (error) {
    // 아직 메모를 하나도 만들지 않은 프로젝트입니다.
    if (error?.code === 'ENOENT') return { ok: true, notes: [] };
    return { ok: false, error: describeNoteError(error, { vaultPath }) };
  }
}

module.exports = { readNote, writeNote, deleteNote, listNotes, describeNoteError };
