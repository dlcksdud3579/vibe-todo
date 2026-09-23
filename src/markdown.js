// Markdown 체크박스 TODO의 파싱과 직렬화를 담당합니다.
// 원본 파일의 줄 위치(lineIndex)와 목록 기호(prefix)를 보존해서, 저장할 때 해당 줄만 교체합니다.

const TODO_LINE = /^(\s*[-*+]\s+)\[([ xX>])\]\s+(.*)$/;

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

function parseMarkdown(content) {
  const todos = [];
  content.split(/\r?\n/).forEach((line, lineIndex) => {
    const match = line.match(TODO_LINE);
    if (!match) return;

    let title = match[3].trim();

    let priority = 'medium';
    const priorityMatch = title.match(/^\[(high|medium|low)\]/i);
    if (priorityMatch) {
      priority = priorityMatch[1].toLowerCase();
      title = title.replace(/^\[(high|medium|low)\]\s*/i, '');
    }

    const due = title.match(/\s+\[due:([^\]]+)\]\s*$/i)?.[1]?.trim() || '';
    if (due) title = title.replace(/\s+\[due:[^\]]+\]\s*$/i, '');

    const estimate = title.match(/\s+\(([^)]+)\)$/)?.[1] || '';
    if (estimate) title = title.replace(/\s+\([^)]+\)$/, '');

    todos.push({
      id: uid(),
      title,
      status: markerToStatus(match[2]),
      priority,
      estimate,
      due,
      lineIndex,
      prefix: match[1],
      originalLine: line
    });
  });
  return todos;
}

function markdownLine(todo) {
  const estimate = todo.estimate ? ` (${todo.estimate})` : '';
  const due = todo.due ? ` [due:${todo.due}]` : '';
  return `${todo.prefix || '- '}[${statusToMarker(todo.status)}] [${todo.priority}] ${todo.title}${estimate}${due}`;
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
    const marker = lines[todo.lineIndex]?.match(/^\s*[-*+]\s+\[([ xX>])\]/)?.[1];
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
