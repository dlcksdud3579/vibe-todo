// Markdown 체크박스 TODO의 파싱과 직렬화를 담당합니다.
// 원본 파일의 줄 위치(lineIndex)와 목록 기호(prefix)를 보존해서, 저장할 때 해당 줄만 교체합니다.
// 목록(- [ ]) 외에 표 행(| [ ] ID | 작업 | ... |) 형태의 체크박스도 TODO로 읽습니다.

const TODO_LINE = /^(\s*[-*+]\s+)\[([ xX>])\]\s+(.*)$/;
const TABLE_ROW = /^(\s*)\|(.*)\|\s*$/;
const TABLE_CELL_TODO = /^\[([ xX>])\]\s*(.*)$/;

// 브라우저에서는 state.js의 uid를, Node(MCP 서버)에서는 자체 생성기를 씁니다.
function todoUid() {
  return typeof uid === 'function' ? uid() : Math.random().toString(36).slice(2, 9);
}

function markerToStatus(marker) {
  if (marker.toLowerCase() === 'x') return 'done';
  if (marker === '>') return 'hold';
  return 'todo';
}

function statusToMarker(status) {
  if (status === 'done') return 'x';
  if (status === 'hold') return '>';
  return ' ';
}

// 이스케이프된 \| 는 칸 구분자로 보지 않습니다.
function splitTableCells(inner) {
  const cells = [];
  let buffer = '';
  for (let i = 0; i < inner.length; i += 1) {
    if (inner[i] === '\\' && inner[i + 1] === '|') {
      buffer += '\\|';
      i += 1;
      continue;
    }
    if (inner[i] === '|') {
      cells.push(buffer);
      buffer = '';
      continue;
    }
    buffer += inner[i];
  }
  cells.push(buffer);
  return cells;
}

// 제목 문자열에서 우선순위·기한·예상 시간을 떼어 냅니다. estimatePattern은 형식별로 다릅니다.
function extractTodoFields(rawTitle, estimatePattern) {
  let title = rawTitle.trim();

  let priority = 'medium';
  const priorityMatch = title.match(/^\[(high|medium|low)\]/i);
  if (priorityMatch) {
    priority = priorityMatch[1].toLowerCase();
    title = title.replace(/^\[(high|medium|low)\]\s*/i, '');
  }

  const due = title.match(/\s+\[due:([^\]]+)\]\s*$/i)?.[1]?.trim() || '';
  if (due) title = title.replace(/\s+\[due:[^\]]+\]\s*$/i, '');

  const estimate = title.match(estimatePattern)?.[1]?.trim() || '';
  if (estimate) title = title.replace(estimatePattern, '');

  return { title: title.trim(), priority, due, estimate };
}

function parseListTodo(line, lineIndex) {
  const match = line.match(TODO_LINE);
  if (!match) return null;

  // 목록형 예상 시간은 제목 끝의 괄호입니다. 예: 작업 (30분)
  const fields = extractTodoFields(match[3], /\s+\(([^)]+)\)$/);
  return {
    id: todoUid(),
    ...fields,
    status: markerToStatus(match[2]),
    lineIndex,
    prefix: match[1],
    originalLine: line
  };
}

function parseTableTodo(line, lineIndex) {
  const rowMatch = line.match(TABLE_ROW);
  if (!rowMatch) return null;

  const cells = splitTableCells(rowMatch[2]);
  const cellMatch = cells[0].trim().match(TABLE_CELL_TODO);
  if (!cellMatch) return null;

  // 첫 칸은 보통 상태와 ID만 담고, 작업 이름은 두 번째 칸에 있습니다.
  // 칸이 하나뿐이면 첫 칸 자체가 작업 이름입니다.
  const unescape = (text) => text.replace(/\\\|/g, '|');
  const head = unescape(cellMatch[2].trim());
  const titleCellIndex = cells.length > 1 ? 1 : 0;
  const label = titleCellIndex === 1 ? head : '';
  const body = titleCellIndex === 1 ? unescape(cells[1].trim()) : head;
  // 표형 예상 시간은 작업 칸 끝의 "/ 1~2시간" 형태(숫자를 포함한 경우)만 인정합니다.
  const fields = extractTodoFields(body, /\s*\/\s*([^/]*\d[^/]*)$/);

  const title = [label, fields.title].filter(Boolean).join(' ');
  return {
    id: todoUid(),
    ...fields,
    title,
    status: markerToStatus(cellMatch[1]),
    lineIndex,
    prefix: rowMatch[1],
    kind: 'table',
    cells,
    tableLabel: label,
    titleCellIndex,
    originalLine: line
  };
}

function parseMarkdown(content) {
  const todos = [];
  content.split(/\r?\n/).forEach((line, lineIndex) => {
    const todo = parseListTodo(line, lineIndex) || parseTableTodo(line, lineIndex);
    if (todo) todos.push(todo);
  });
  return todos;
}

// 표 행은 원본의 나머지 칸(선행·완료 조건 등)을 그대로 두고 상태·제목 칸만 다시 씁니다.
function tableMarkdownLine(todo) {
  const cells = (todo.cells || ['', '']).slice();
  const label = todo.tableLabel || '';
  let body = todo.title || '';
  // 앱에서 제목을 고쳐 ID 접두사가 사라졌다면 제목 전체를 작업 칸에 씁니다.
  if (label && body === label) body = '';
  else if (label && body.startsWith(`${label} `)) body = body.slice(label.length + 1);

  const priority = todo.priority && todo.priority !== 'medium' ? `[${todo.priority}] ` : '';
  const estimate = todo.estimate ? ` / ${todo.estimate}` : '';
  const due = todo.due ? ` [due:${todo.due}]` : '';
  const escape = (text) => text.replace(/\\\|/g, '|').replace(/\|/g, '\\|');

  const titleCellIndex = Number.isInteger(todo.titleCellIndex) ? todo.titleCellIndex : 0;
  const titleCell = `${priority}${escape(body)}${estimate}${due}`.trim();
  if (titleCellIndex === 0) {
    cells[0] = ` [${statusToMarker(todo.status)}]${titleCell ? ` ${titleCell}` : ''} `;
  } else {
    cells[0] = ` [${statusToMarker(todo.status)}]${label ? ` ${escape(label)}` : ''} `;
    cells[titleCellIndex] = ` ${titleCell} `;
  }
  return `${todo.prefix || ''}|${cells.join('|')}|`;
}

function markdownLine(todo) {
  if (todo.kind === 'table') return tableMarkdownLine(todo);
  const estimate = todo.estimate ? ` (${todo.estimate})` : '';
  const due = todo.due ? ` [due:${todo.due}]` : '';
  return `${todo.prefix || '- '}[${statusToMarker(todo.status)}] [${todo.priority}] ${todo.title}${estimate}${due}`;
}

// 줄에서 현재 체크박스 표식을 읽습니다. 목록형과 표형을 모두 지원합니다.
function lineStatusMarker(line) {
  if (typeof line !== 'string') return '';
  const listMarker = line.match(/^\s*[-*+]\s+\[([ xX>])\]/)?.[1];
  if (listMarker) return listMarker;
  const rowMatch = line.match(TABLE_ROW);
  if (!rowMatch) return '';
  return splitTableCells(rowMatch[2])[0]?.trim().match(TABLE_CELL_TODO)?.[1] || '';
}

// 메모리 상의 TODO 상태를 file.content의 해당 줄에 반영합니다.
function syncFileContent(file) {
  const lines = (file.content || '').split(/\r?\n/);
  file.todos.forEach((todo) => {
    if (Number.isInteger(todo.lineIndex)) lines[todo.lineIndex] = markdownLine(todo);
  });
  file.content = lines.join('\n');
}

// 파일에 쓰기 직전, 실제로 상태가 바뀐 TODO에만 변경 시각을 남깁니다.
function markChangedTodoStatuses(file) {
  const lines = (file.content || '').split(/\r?\n/);
  (file.todos || []).forEach((todo) => {
    if (!Number.isInteger(todo.lineIndex)) return;
    const marker = lineStatusMarker(lines[todo.lineIndex]);
    if (!marker) return;
    if (markerToStatus(marker) !== todo.status) todo.statusChangedAt = new Date().toISOString();
  });
}

function setTodoStatus(todo, status) {
  if (todo.status === status) return;
  todo.status = status;
  todo.statusChangedAt = new Date().toISOString();
}

// 파일 끝에 TODO 한 줄을 덧붙이고, 새 줄의 lineIndex를 채워 반환합니다.
function appendTodoLine(file, todo) {
  file.content = `${(file.content || '').replace(/\s*$/, '')}\n${markdownLine(todo)}\n`;
  todo.lineIndex = file.content.split(/\r?\n/).length - 2;
  return todo;
}

// Node에서 require할 수 있게 내보냅니다. 브라우저에서는 module이 없어 건너뜁니다.
if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    parseMarkdown,
    markdownLine,
    lineStatusMarker,
    syncFileContent,
    markChangedTodoStatuses,
    setTodoStatus,
    appendTodoLine,
    markerToStatus,
    statusToMarker
  };
}
