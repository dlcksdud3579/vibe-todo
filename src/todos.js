// 프로젝트 화면의 TODO 목록 렌더링과 추가·수정·삭제입니다.

function todoSourceOrder(todo, index) {
  return Number.isInteger(todo.lineIndex) ? todo.lineIndex : index;
}

function sortTodos(todos) {
  return todos
    .map((todo, index) => ({ todo, index }))
    .sort((a, b) => {
      const sourceDiff = todoSourceOrder(a.todo, a.index) - todoSourceOrder(b.todo, b.index);
      if (todoSort === 'status') return statusRank(a.todo.status) - statusRank(b.todo.status) || sourceDiff;
      if (todoSort === 'due-asc' || todoSort === 'due-desc') {
        const aTime = a.todo.due ? new Date(a.todo.due).getTime() : NaN;
        const bTime = b.todo.due ? new Date(b.todo.due).getTime() : NaN;
        // 일시가 없는 항목은 항상 뒤로 보냅니다.
        if (Number.isNaN(aTime) || Number.isNaN(bTime)) {
          if (Number.isNaN(aTime) === Number.isNaN(bTime)) return sourceDiff;
          return Number.isNaN(aTime) ? 1 : -1;
        }
        return (todoSort === 'due-asc' ? aTime - bTime : bTime - aTime) || sourceDiff;
      }
      return sourceDiff;
    })
    .map(({ todo }) => todo);
}

function todoRowMarkup(file, t) {
  const commit = file?.lineCommits?.[t.lineIndex];
  const changeInfo = commit
    ? `변경 ${formatModifiedDate(commit.date)} · ${commit.hash}`
    : `파일 변경 ${formatModifiedDate(file?.gitModifiedAt || file?.modifiedAt)}`;
  const commitTitle = commit ? `${commit.author} · ${commit.message}` : '파일 수정일 기준';
  const check = t.status === 'done' ? '✓' : t.status === 'hold' ? '›' : '';

  return `<div class="todo-row ${t.status === 'done' ? 'completed' : ''} ${t.status === 'hold' ? 'on-hold' : ''}" data-todo-row="${t.id}"><button class="check ${t.status === 'done' ? 'done' : ''} ${t.status === 'hold' ? 'hold' : ''}" data-toggle="${t.id}">${check}</button><div><div class="todo-title">${escapeHtml(t.title)}</div><div class="todo-meta"><span class="priority ${t.priority}">${priorityLabel(t.priority)}</span><span>·</span><span>${escapeHtml(t.estimate || '예상 시간 미정')}</span>${t.due ? `<span>·</span><span class="todo-due">${escapeHtml(t.due.replace('T', ' '))}</span>` : ''}<span>·</span><span>${statusLabel(t.status)}</span><span>·</span><span class="todo-modified" title="${escapeHtml(commitTitle)}">${escapeHtml(changeInfo)}</span></div></div><div class="todo-actions">${noteButtonMarkup(`data-note-todo="${t.id}"`, Boolean(t.notePath))}<button class="row-action" data-edit="${t.id}">편집</button><button class="row-action" data-delete="${t.id}">삭제</button></div></div>`;
}

function renderTodos(file) {
  const list = sortTodos((file?.todos || []).filter((t) => filter === 'all' || t.status === filter));
  document.querySelector('#todo-list').innerHTML = list.length
    ? list.map((t) => todoRowMarkup(file, t)).join('')
    : '<div class="empty">이 필터에 해당하는 TODO가 없습니다.</div>';

  document.querySelectorAll('[data-toggle]').forEach((b) => {
    b.onclick = (e) => {
      e.stopPropagation();
      toggleTodo(b.dataset.toggle);
    };
  });
  document.querySelectorAll('[data-edit]').forEach((b) => {
    b.onclick = (e) => {
      e.stopPropagation();
      openTodoModal(b.dataset.edit);
    };
  });
  document.querySelectorAll('[data-delete]').forEach((b) => {
    b.onclick = (e) => {
      e.stopPropagation();
      deleteTodo(b.dataset.delete);
    };
  });
  document.querySelectorAll('[data-note-todo]').forEach((b) => {
    b.onclick = (e) => {
      e.stopPropagation();
      openNoteEditor({ kind: 'todo', projectId: project().id, todoId: b.dataset.noteTodo });
    };
  });
  document.querySelectorAll('[data-todo-row]').forEach((row) => {
    row.onclick = () => openTodoActionMenu(row.dataset.todoRow);
  });
}

function findTodo(p, id) {
  const file = p?.files.find((item) => item.todos.some((todo) => todo.id === id));
  return { file, todo: file?.todos.find((item) => item.id === id) };
}

function openTodoActionMenu(id) {
  const { todo } = findTodo(project(), id);
  if (!todo) return;

  modal(
    'TODO 메뉴',
    `<div class="todo-action-menu"><button class="menu-action" data-menu-status="todo">예정으로 변경</button><button class="menu-action" data-menu-status="doing">진행 중으로 변경</button><button class="menu-action" data-menu-status="hold">보류 처리</button><button class="menu-action" data-menu-status="done">완료 처리</button><button class="menu-action" data-menu-edit="${todo.id}">편집</button><button class="menu-action danger" data-menu-delete="${todo.id}">삭제</button></div>`,
    () => closeModal()
  );
  makeModalReadOnly();

  document.querySelectorAll('[data-menu-status]').forEach((button) => {
    button.onclick = () => updateTodoStatus(todo.id, button.dataset.menuStatus);
  });
  document.querySelector('[data-menu-edit]').onclick = () => {
    closeModal();
    openTodoModal(todo.id);
  };
  document.querySelector('[data-menu-delete]').onclick = () => {
    closeModal();
    deleteTodo(todo.id);
  };
}

async function updateTodoStatus(id, status) {
  const p = project();
  const { file, todo } = findTodo(p, id);
  if (!todo) return;
  const previous = { status: todo.status, statusChangedAt: todo.statusChangedAt };
  setTodoStatus(todo, status);
  closeModal();
  if (!(await persistFile(p, file))) {
    revertFile(file, () => Object.assign(todo, previous));
    return;
  }
  save();
  render();
  toast(`TODO를 ${statusLabel(status)} 상태로 변경했습니다.`);
}

async function toggleTodo(id) {
  const p = project();
  const { file, todo } = findTodo(p, id);
  if (!todo) return;
  const previous = { status: todo.status, statusChangedAt: todo.statusChangedAt };
  setTodoStatus(todo, todo.status === 'done' ? 'todo' : 'done');
  if (!(await persistFile(p, file))) {
    revertFile(file, () => Object.assign(todo, previous));
    return;
  }
  save();
  render();
  toast(todo.status === 'done' ? 'TODO 완료 및 파일 저장' : 'TODO를 예정으로 변경');
}

async function deleteTodo(id) {
  const p = project();
  const file = p.files.find((item) => item.todos.some((t) => t.id === id));
  if (!file) return;

  const index = file.todos.findIndex((t) => t.id === id);
  const removed = file.todos[index];
  file.todos.splice(index, 1);
  // 삭제한 줄보다 아래에 있던 TODO의 줄 번호를 하나씩 당깁니다.
  if (Number.isInteger(removed?.lineIndex)) {
    file.todos.forEach((t) => {
      if (Number.isInteger(t.lineIndex) && t.lineIndex > removed.lineIndex) t.lineIndex--;
    });
  }

  if (p.folderPath && file.fileName && Number.isInteger(removed?.lineIndex)) {
    const lines = (file.content || '').split(/\r?\n/);
    lines.splice(removed.lineIndex, 1);
    file.content = lines.join('\n');
    const result = await window.electronAPI.writeMarkdown({
      folderPath: p.folderPath,
      fileName: file.fileName,
      content: file.content
    });
    if (!result.ok) return toast(`파일 저장 실패: ${result.error}`);
  }

  save();
  render();
  toast('TODO를 삭제했습니다.');
}

function openTodoModal(id = null) {
  const p = project();
  const file = activeFile(p);
  const old = file?.todos.find((t) => t.id === id);

  modal(
    id ? 'TODO 편집' : '새 TODO',
    `<div class="form-field"><label>할 일</label><input id="m-title" value="${escapeHtml(old?.title || '')}" placeholder="예: API 에러 처리 추가" autofocus /></div>` +
      selectField('m-status', '상태', STATUS_OPTIONS, old?.status || 'todo') +
      selectField('m-priority', '우선순위', PRIORITY_OPTIONS, old?.priority || 'medium') +
      `<div class="form-field"><label>예상 시간</label><input id="m-estimate" value="${escapeHtml(old?.estimate || '')}" placeholder="예: 1h, 30m" /></div>` +
      dueFieldMarkup(dueInputParts(old?.due)),
    async () => {
      const title = document.querySelector('#m-title').value.trim();
      if (!title) return toast('TODO 내용을 입력해주세요.');

      const item = old || { id: uid(), status: 'todo', lineIndex: null, prefix: '- ' };
      item.title = title;
      item.status = document.querySelector('#m-status').value;
      item.priority = document.querySelector('#m-priority').value;
      item.estimate = document.querySelector('#m-estimate').value.trim();
      item.due = readDueField();

      if (old) {
        if (!(await persistFile(p, file))) return;
      } else {
        if (p.folderPath && file.fileName) {
          appendTodoLine(file, item);
          const result = await window.electronAPI.writeMarkdown({
            folderPath: p.folderPath,
            fileName: file.fileName,
            content: file.content
          });
          if (!result.ok) return toast(`파일 저장 실패: ${result.error}`);
        }
        file.todos.push(item);
      }

      save();
      closeModal();
      render();
      toast(id ? 'TODO를 수정했습니다.' : 'TODO를 추가했습니다.');
    }
  );

  bindDueField();
}
