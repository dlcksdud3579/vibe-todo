// 문자열·날짜 관련 공용 헬퍼입니다.

function escapeHtml(s = '') {
  return String(s).replace(/[&<>'"]/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    "'": '&#39;',
    '"': '&quot;'
  }[c]));
}

function dateKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function todayKey() {
  return dateKey(new Date());
}

function formatModifiedDate(value) {
  return value ? String(value).replace('T', ' ').slice(0, 16) : '수정일 없음';
}

// TODO의 due 값에서 날짜 부분만 꺼냅니다. (예: 2026-08-28T09:30 -> 2026-08-28)
function todoDueDate(todo) {
  return todo?.due?.match(/^\d{4}-\d{2}-\d{2}/)?.[0] || '';
}

// 시간은 유지한 채 날짜만 교체합니다. 날짜가 비면 일시 자체를 지웁니다.
function setTodoDueDate(todo, date) {
  if (!date) {
    todo.due = '';
    return;
  }
  const time = todo?.due?.match(/T(\d{2}:\d{2})/)?.[1] || '09:00';
  todo.due = `${date}T${time}`;
}

// 일시 입력 폼에 채울 값을 만듭니다. 업무 시간(09~17시, 00/30분)으로 맞춥니다.
function dueInputParts(value = '') {
  const match = String(value).match(/^(\d{4}-\d{2}-\d{2})(?:T(\d{2}):(\d{2}))?/);
  const hour = Math.min(17, Math.max(9, Number(match?.[2] || 9)));
  const minute = Number(match?.[3] || 0) >= 15 ? '30' : '00';
  return { date: match?.[1] || '', hour: String(hour).padStart(2, '0'), minute };
}

// 일시 입력 폼(날짜 + 시 + 분) 마크업을 만듭니다.
function dueFieldMarkup(due) {
  const hourOptions = Array.from({ length: 9 }, (_, index) => String(index + 9).padStart(2, '0'))
    .map((hour) => `<option value="${hour}" ${due.hour === hour ? 'selected' : ''}>${hour}시</option>`)
    .join('');
  return `<div class="form-field"><label>일시</label><div class="due-time-grid"><input id="m-due-date" type="date" value="${escapeHtml(due.date)}" /><select id="m-due-hour" aria-label="시간">${hourOptions}</select><select id="m-due-minute" aria-label="분"><option value="00" ${due.minute === '00' ? 'selected' : ''}>00분</option><option value="30" ${due.minute === '30' ? 'selected' : ''}>30분</option></select></div><div class="due-holiday-warning" id="m-due-warning" hidden></div></div>`;
}

// 날짜가 비어 있으면 시/분 선택을 비활성화합니다.
function bindDueField() {
  const dueDate = document.querySelector('#m-due-date');
  const dueHour = document.querySelector('#m-due-hour');
  const dueMinute = document.querySelector('#m-due-minute');
  if (!dueDate) return;
  const warning = document.querySelector('#m-due-warning');
  const toggleDueTime = () => {
    const disabled = !dueDate.value;
    dueHour.disabled = disabled;
    dueMinute.disabled = disabled;
    if (!warning) return;
    // 휴일에 일정을 잡으면 알려만 주고 저장은 막지 않습니다.
    const label = dueDate.value ? holidayLabel(dueDate.value) : '';
    warning.textContent = label ? `휴일입니다 — ${label}` : '';
    warning.hidden = !label;
  };
  dueDate.onchange = toggleDueTime;
  toggleDueTime();
}

// 일시 입력 폼에서 due 문자열을 읽습니다.
function readDueField() {
  const date = document.querySelector('#m-due-date').value;
  if (!date) return '';
  return `${date}T${document.querySelector('#m-due-hour').value}:${document.querySelector('#m-due-minute').value}`;
}

const STATUS_ORDER = { doing: 0, todo: 1, hold: 2, done: 3 };

function statusRank(status) {
  return STATUS_ORDER[status] ?? 1;
}

function statusLabel(status) {
  return { todo: '예정', doing: '진행 중', hold: '보류', done: '완료' }[status] || '예정';
}

function priorityLabel(priority) {
  return { high: '높음', medium: '보통', low: '낮음' }[priority] || '보통';
}
