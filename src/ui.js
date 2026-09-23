// 모달, 토스트, 폴더 선택처럼 화면 전반에서 쓰는 UI 조각입니다.

function modal(title, body, submit) {
  document.querySelector('#modal-root').innerHTML = `<div class="modal-backdrop"><div class="modal"><h2>${title}</h2>${body}<div class="modal-actions"><button class="cancel" id="modal-cancel">취소</button><button class="confirm" id="modal-submit">저장</button></div></div></div>`;
  document.querySelector('#modal-cancel').onclick = closeModal;
  document.querySelector('#modal-submit').onclick = submit;
  document.querySelector('.modal-backdrop').onclick = (e) => {
    if (e.target.classList.contains('modal-backdrop')) closeModal();
  };
}

function closeModal() {
  document.querySelector('#modal-root').innerHTML = '';
}

// 저장 버튼 없이 내용만 보여주는 모달로 바꿉니다.
function makeModalReadOnly(closeLabel = '닫기') {
  document.querySelector('#modal-submit').style.display = 'none';
  document.querySelector('#modal-cancel').textContent = closeLabel;
}

function toast(message) {
  const el = document.querySelector('#toast');
  el.textContent = message;
  el.classList.add('show');
  setTimeout(() => el.classList.remove('show'), 2200);
}

function pathField(kind, label, value = '', placeholder = '') {
  return `<div class="form-field"><label>${label}</label><div class="path-input-row"><input id="m-${kind}-path" value="${escapeHtml(value)}" placeholder="${escapeHtml(placeholder)}" /><button id="m-browse-${kind}" type="button">폴더 선택</button></div></div>`;
}

function bindPathPicker(kind) {
  const button = document.querySelector(`#m-browse-${kind}`);
  if (!button) return;
  button.onclick = async () => {
    if (!window.electronAPI?.chooseFolder) return toast('폴더 선택은 Electron 앱에서 사용할 수 있습니다.');
    const input = document.querySelector(`#m-${kind}-path`);
    const folder = await window.electronAPI.chooseFolder({ defaultPath: input.value.trim() || undefined });
    if (folder) input.value = folder;
  };
}

function bindPathPickers() {
  bindPathPicker('project');
  bindPathPicker('todo');
}

async function validatedFolderPath(value) {
  const folderPath = value.trim();
  if (!folderPath) return { ok: true, path: '' };
  if (!window.electronAPI?.validateFolder) return { ok: true, path: folderPath };
  return window.electronAPI.validateFolder(folderPath);
}

// 상태/우선순위처럼 반복되는 select 폼 필드를 만듭니다.
function selectField(id, label, options, selected) {
  const markup = options
    .map(([value, text]) => `<option value="${escapeHtml(value)}" ${selected === value ? 'selected' : ''}>${escapeHtml(text)}</option>`)
    .join('');
  return `<div class="form-field"><label>${label}</label><select id="${id}">${markup}</select></div>`;
}

const STATUS_OPTIONS = [['todo', '예정'], ['doing', '진행 중'], ['hold', '보류'], ['done', '완료']];
const PRIORITY_OPTIONS = [['high', '높음'], ['medium', '보통'], ['low', '낮음']];
