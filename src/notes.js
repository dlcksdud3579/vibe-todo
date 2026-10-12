// Obsidian Vault와 연동되는 메모 기능입니다.
// - 메모의 원본은 Vault 안의 마크다운 파일이고, 앱은 열 때마다 파일을 다시 읽습니다. (양방향)
// - 앱이 아는 정보(프로젝트·상태·일시)는 frontmatter로 적고, 본문은 사용자가 쓴 그대로 둡니다.

// 메모를 붙인 대상은 Vault 기준 상대 경로만 기억합니다. 제목이 바뀌어도 같은 파일을 계속 씁니다.
function vaultPath() {
  return data.vaultPath || '';
}

function notesReady() {
  return Boolean(vaultPath() && window.electronAPI?.readNote);
}

// 메모 기능을 쓸 수 없는 이유를 알려줍니다. 쓸 수 있으면 빈 문자열입니다.
function notesBlockedReason() {
  if (!window.electronAPI?.readNote) return '메모 연동은 Electron 앱에서 사용할 수 있습니다.';
  if (!vaultPath()) return 'Obsidian Vault 경로를 먼저 설정해주세요. (사이드바 ◇ Obsidian 연동)';
  return '';
}

const NOTE_KIND_LABEL = { todo: 'TODO', meeting: '회의', project: '관리사항', common: '공통' };

// --- frontmatter ---

function escapeYamlValue(value) {
  const text = String(value ?? '').replace(/\r?\n/g, ' ').trim();
  if (!text) return '""';
  // YAML 평문 스칼라가 깨지는 경우(': ', ' #', 특수문자로 시작 등)만 따옴표로 감쌉니다.
  // 'due: 2026-10-13T09:00'처럼 값 안에 붙어 있는 콜론은 그대로 둬도 안전합니다.
  const needsQuote = /: |\s#|^[#\-?:,[\]{}&*!|>'"%@`]/.test(text) || /[:#]$/.test(text);
  return needsQuote ? JSON.stringify(text) : text;
}

// 앱이 아는 메타데이터로 frontmatter를 만듭니다. Obsidian에서 속성·태그로 보입니다.
function composeNote(meta, body) {
  const tags = ['vibetodo', meta.kind || 'todo'].filter(Boolean);
  const lines = [
    '---',
    `project: ${escapeYamlValue(meta.projectName)}`,
    `type: ${meta.kind || 'todo'}`,
    `title: ${escapeYamlValue(meta.title)}`,
    ...(meta.status ? [`status: ${escapeYamlValue(statusLabel(meta.status))}`] : []),
    ...(meta.due ? [`due: ${escapeYamlValue(meta.due)}`] : []),
    `tags: [${tags.join(', ')}]`,
    `updated: ${new Date().toISOString().slice(0, 16)}`,
    '---',
    ''
  ];
  const text = String(body ?? '').replace(/\s+$/, '');
  return `${lines.join('\n')}\n${text}\n`;
}

// 파일에서 본문만 떼어냅니다. frontmatter가 없으면 전체가 본문입니다.
function noteBody(content) {
  const text = String(content ?? '');
  const match = text.match(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/);
  return (match ? text.slice(match[0].length) : text).replace(/^\s*\n/, '').replace(/\s+$/, '');
}

// 목록에서 보여줄 한 줄 미리보기입니다. (제목 머리말과 빈 줄은 건너뜁니다)
function notePreview(content, limit = 60) {
  const rows = noteBody(content)
    .split(/\r?\n/)
    .map((row) => row.trim())
    .filter((row) => row.length);
  // 제목 줄(# ...)은 파일 이름과 겹치므로 본문 첫 줄을 먼저 찾고, 없으면 제목을 씁니다.
  const line = (rows.find((row) => !row.startsWith('#')) || rows[0] || '').replace(/^#+\s*/, '');
  if (!line) return '';
  return line.length > limit ? `${line.slice(0, limit)}…` : line;
}

// --- 메모 대상 ---

// 메모를 붙일 대상(TODO/일정/프로젝트)을 공통 형태로 풀어냅니다.
// ref는 { kind, projectId, todoId, itemId } 형태입니다.
function noteTarget(ref) {
  // 공통 메모는 프로젝트에 속하지 않고 Vault 최상단 VibeTodo 폴더에 둡니다.
  if (ref.kind === 'common') {
    return { owner: data, project: { name: '' }, kind: 'common', title: '공통 메모', status: '', due: '' };
  }

  const p = data.projects.find((entry) => entry.id === ref.projectId) || project();
  if (!p) return null;

  if (ref.kind === 'project') {
    return { owner: p, project: p, kind: 'project', title: `${p.name} 관리사항`, status: '', due: '' };
  }
  if (ref.kind === 'meeting') {
    const item = (data.dashboardItems || []).find((entry) => entry.id === ref.itemId);
    return item ? { owner: item, project: p, kind: 'meeting', title: item.title, status: item.status, due: item.date } : null;
  }
  const todo = allTodos(p).find((entry) => entry.id === ref.todoId);
  return todo ? { owner: todo, project: p, kind: 'todo', title: todo.title, status: todo.status, due: todo.due || '' } : null;
}

// 대상에 이미 붙은 메모 경로를 쓰고, 없으면 제목·날짜로 새로 만듭니다.
function noteRelativePathFor(target) {
  if (target.owner.notePath) return target.owner.notePath;
  return buildNoteRelativePath({
    projectName: target.project.name,
    kind: target.kind,
    title: target.title,
    date: target.due
  });
}

// electron/note-paths.js와 같은 규칙입니다. (렌더러에서도 경로를 미리 계산해야 해서 함께 둡니다)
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

function buildNoteRelativePath({ projectName, kind = 'todo', title = '', date = '' } = {}) {
  if (kind === 'common') return 'VibeTodo/공통 메모.md';
  const folder = `VibeTodo/${sanitizeNoteName(projectName, '프로젝트')}`;
  if (kind === 'project') return `${folder}/${sanitizeNoteName(`${projectName} 관리사항`, '관리사항')}.md`;
  const day = String(date || '').match(/^\d{4}-\d{2}-\d{2}/)?.[0] || '';
  const base = sanitizeNoteName(title, kind === 'meeting' ? '회의' : 'TODO');
  return `${folder}/${day ? `${day} ` : ''}${base}.md`;
}

// --- 파일 입출력 ---

async function readNoteFile(relativePath) {
  const result = await window.electronAPI.readNote({ vaultPath: vaultPath(), relativePath });
  if (!result.ok) {
    toast(result.error);
    return null;
  }
  return result;
}

// base는 모달을 열 때 읽은 파일 상태입니다. 그 사이 Obsidian에서 파일이 바뀌면 덮어쓰지 않고 충돌을 돌려받습니다.
async function writeNoteFile(relativePath, content, base = {}, force = false) {
  const result = await window.electronAPI.writeNote({
    vaultPath: vaultPath(),
    relativePath,
    content,
    baseModifiedAt: base.modifiedAt,
    baseExists: base.exists,
    force
  });
  if (!result.ok && !result.conflict) toast(result.error);
  return result;
}

const CONFLICT_MESSAGE = {
  modified: 'Obsidian에서 이 메모가 수정됐습니다. 지금 저장하면 그 수정이 사라집니다.',
  created: 'Obsidian에서 같은 이름의 메모가 새로 만들어졌습니다. 지금 저장하면 그 내용이 사라집니다.',
  deleted: 'Obsidian에서 이 메모가 지워졌거나 옮겨졌습니다.'
};

// 충돌을 사용자에게 알리고 어떻게 할지 고르게 합니다. 고르기 전에는 아무것도 쓰지 않습니다.
function openNoteConflictModal({ relativePath, conflict, current, onOverwrite, onReload }) {
  const obsidianText = current ? noteBody(current.content) : '';
  modal(
    '메모가 바뀌었습니다',
    `<p class="modal-hint">${CONFLICT_MESSAGE[conflict] || CONFLICT_MESSAGE.modified}</p>` +
      (current
        ? `<div class="form-field"><label>Obsidian의 현재 내용</label><textarea class="note-editor" readonly>${escapeHtml(obsidianText)}</textarea></div>`
        : '') +
      `<p class="note-path">${escapeHtml(relativePath)}</p><div class="conflict-actions"><button type="button" id="m-conflict-reload" class="secondary-button">Obsidian 내용 불러오기</button><button type="button" id="m-conflict-overwrite" class="secondary-button danger-button">내 내용으로 덮어쓰기</button></div>`,
    () => closeModal()
  );
  makeModalReadOnly('취소');
  document.querySelector('#m-conflict-reload').onclick = onReload;
  document.querySelector('#m-conflict-overwrite').onclick = onOverwrite;
}

// --- 편집 중 실시간 감지 ---

// 편집 모달이 열려 있는 동안만 파일을 지켜봅니다. 모달이 닫히면 감시도 끝냅니다.
let noteChangeUnsubscribe = null;
let noteModalObserver = null;

function stopNoteWatch() {
  noteChangeUnsubscribe?.();
  noteChangeUnsubscribe = null;
  noteModalObserver?.disconnect();
  noteModalObserver = null;
  void window.electronAPI?.unwatchNote?.();
}

function startNoteWatch(relativePath, onChange) {
  if (!window.electronAPI?.watchNote) return;
  stopNoteWatch();
  void window.electronAPI.watchNote({ vaultPath: vaultPath(), relativePath });
  noteChangeUnsubscribe = window.electronAPI.onNoteChanged((change) => {
    if (change?.relativePath === relativePath) onChange(change);
  });

  // 모달이 사라지면(저장·취소·바깥 클릭) 감시를 정리합니다.
  const root = document.querySelector('#modal-root');
  noteModalObserver = new MutationObserver(() => {
    if (!root.querySelector('#m-note-body') && !root.querySelector('#m-conflict-overwrite')) stopNoteWatch();
  });
  noteModalObserver.observe(root, { childList: true, subtree: true });
}

// --- 설정 ---

function openVaultModal() {
  modal(
    'Obsidian 연동',
    `<p class="modal-hint">메모는 Vault 안 <code>VibeTodo/&lt;프로젝트&gt;/</code> 폴더에 마크다운으로 저장됩니다. Obsidian에서 고친 내용도 앱에서 다시 읽어옵니다.</p>${pathField('vault', 'Obsidian Vault 경로', vaultPath(), '예: D:\\obsidian\\my-vault')}`,
    async () => {
      const input = document.querySelector('#m-vault-path').value;
      if (!input.trim()) {
        data.vaultPath = '';
        save();
        closeModal();
        render();
        return toast('Obsidian 연동을 해제했습니다.');
      }
      const validation = await validatedFolderPath(input);
      if (!validation.ok) return toast(validation.error);
      data.vaultPath = validation.path;
      save();
      closeModal();
      render();
      toast('Obsidian Vault를 연결했습니다.');
    }
  );
  bindPathPicker('vault');
}

// --- 메모 편집 ---

async function openNoteEditor(ref) {
  const blocked = notesBlockedReason();
  if (blocked) return toast(blocked);

  const target = noteTarget(ref);
  if (!target) return toast('메모를 붙일 대상을 찾지 못했습니다.');

  const relativePath = noteRelativePathFor(target);
  const file = await readNoteFile(relativePath);
  if (!file) return;

  const kindLabel = NOTE_KIND_LABEL[target.kind] || '메모';
  modal(
    `${kindLabel} 메모`,
    `<p class="modal-hint">${escapeHtml(target.title)}</p><div class="note-alert" id="m-note-alert" hidden></div><div class="form-field"><label>메모 (마크다운)</label><textarea id="m-note-body" class="note-editor" placeholder="회의 내용, 결정 사항, 다음 할 일...">${escapeHtml(file.content ? noteBody(file.content) : '')}</textarea></div><p class="note-path">${escapeHtml(relativePath)}${file.exists ? '' : ' · 저장하면 새로 만들어집니다'}</p><button type="button" id="m-open-obsidian" class="secondary-button" ${file.exists ? '' : 'disabled'}>Obsidian에서 열기</button>`,
    async () => {
      const body = document.querySelector('#m-note-body').value;
      const meta = { projectName: target.project.name || '공통', kind: target.kind, title: target.title, status: target.status, due: target.due };
      if (!body.trim() && !file.exists) {
        closeModal();
        return toast('내용이 없어 저장하지 않았습니다.');
      }

      const finish = () => {
        target.owner.notePath = relativePath;
        save();
        closeModal();
        render();
        toast('메모를 Vault에 저장했습니다.');
      };

      const result = await writeNoteFile(relativePath, composeNote(meta, body), file);
      if (result.ok) return finish();
      if (!result.conflict) return;

      openNoteConflictModal({
        relativePath,
        conflict: result.conflict,
        current: result.current,
        // 내 내용으로 덮어쓰기: 사용자가 Obsidian 내용을 확인한 뒤에만 실행됩니다.
        onOverwrite: async () => {
          const forced = await writeNoteFile(relativePath, composeNote(meta, body), file, true);
          if (!forced.ok) return;
          finish();
        },
        // Obsidian 내용 불러오기: 내 수정은 버리고 편집기를 파일 내용으로 다시 엽니다.
        onReload: () => {
          closeModal();
          toast('Obsidian의 내용을 다시 불러왔습니다.');
          void openNoteEditor(ref);
        }
      });
    }
  );

  document.querySelector('#m-open-obsidian').onclick = async () => {
    const result = await window.electronAPI.openInObsidian({ vaultPath: vaultPath(), relativePath });
    if (!result.ok) toast(result.error);
  };

  // 편집하는 동안 Obsidian이 같은 파일을 고치면 바로 알립니다.
  // 입력 중인 내용은 건드리지 않고, 불러올지는 사용자가 고릅니다.
  startNoteWatch(relativePath, (change) => {
    const alert = document.querySelector('#m-note-alert');
    if (!alert) return;
    alert.innerHTML = change.exists
      ? '<span>Obsidian에서 이 메모가 바뀌었습니다.</span><button type="button" id="m-note-reload">불러오기</button>'
      : '<span>Obsidian에서 이 메모가 지워졌거나 옮겨졌습니다.</span>';
    alert.hidden = false;

    const reload = document.querySelector('#m-note-reload');
    if (reload) {
      reload.onclick = () => {
        closeModal();
        void openNoteEditor(ref);
      };
    }
  });
}

// 메모가 붙어 있는지 표시하는 버튼 마크업입니다.
function noteButtonMarkup(dataAttribute, hasNote) {
  return `<button class="row-action note-action ${hasNote ? 'has-note' : ''}" ${dataAttribute} title="${hasNote ? '메모 보기' : '메모 추가'}">${hasNote ? '✎ 메모' : '메모'}</button>`;
}
