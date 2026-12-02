#!/usr/bin/env node
// VibeTodo MCP 서버 (stdio).
// 앱이 관리하는 Markdown TODO와 Obsidian 메모를 MCP 도구로 노출합니다.
// 프로젝트 목록은 앱이 남기는 워크스페이스 사본(shared/workspace-path.js)에서 읽고,
// TODO 본문은 항상 디스크의 Markdown 파일에서 새로 읽습니다. 앱이 꺼져 있어도 동작합니다.
const { Server } = require('@modelcontextprotocol/sdk/server/index.js');
const { StdioServerTransport } = require('@modelcontextprotocol/sdk/server/stdio.js');
const { ListToolsRequestSchema, CallToolRequestSchema } = require('@modelcontextprotocol/sdk/types.js');

const service = require('./todo-service');
const { workspaceFilePath } = require('../shared/workspace-path');
const pkg = require('../package.json');

const PROJECT_PROPERTY = {
  type: 'string',
  description: '프로젝트 이름 또는 id. 생략하면 앱에서 마지막으로 선택한 프로젝트를 씁니다.'
};

const REF_PROPERTY = {
  type: 'string',
  description: 'list_todos가 돌려준 TODO 참조 ("파일이름.md#줄번호").'
};

const TITLE_LOOKUP_PROPERTY = {
  type: 'string',
  description: 'ref 대신 제목으로 찾을 때 씁니다. 부분 일치하며, 여러 개가 걸리면 오류로 알려줍니다. ref와 함께 주면 줄 내용이 그대로인지 확인하는 용도로 쓰입니다.'
};

const TOOLS = [
  {
    name: 'list_projects',
    description: 'VibeTodo에 등록된 프로젝트 목록과 각 프로젝트의 TODO 폴더·소스 경로를 돌려줍니다.',
    inputSchema: { type: 'object', properties: {} },
    handler: () => service.listProjects()
  },
  {
    name: 'list_todos',
    description: '프로젝트의 TODO를 디스크의 Markdown 파일에서 새로 읽어 돌려줍니다. 각 TODO에는 수정에 쓸 ref가 붙습니다.',
    inputSchema: {
      type: 'object',
      properties: {
        project: PROJECT_PROPERTY,
        file: { type: 'string', description: 'TODO 파일 이름. 생략하면 모든 파일을 봅니다.' },
        status: { type: 'string', enum: ['todo', 'hold', 'done'], description: '상태 필터.' },
        priority: { type: 'string', enum: ['high', 'medium', 'low'], description: '우선순위 필터.' },
        query: { type: 'string', description: '제목 부분 일치 필터.' },
        includeDone: { type: 'boolean', description: 'false면 완료 항목을 뺍니다. 기본값 true.' }
      }
    },
    handler: (args) => service.listTodos(args)
  },
  {
    name: 'project_summary',
    description: '프로젝트의 진행률, 상태별 개수, 다음에 할 TODO 후보와 메모를 돌려줍니다.',
    inputSchema: { type: 'object', properties: { project: PROJECT_PROPERTY } },
    handler: (args) => service.projectSummary(args)
  },
  {
    name: 'add_todo',
    description: 'TODO 파일 끝에 새 TODO 한 줄을 추가합니다.',
    inputSchema: {
      type: 'object',
      properties: {
        project: PROJECT_PROPERTY,
        file: { type: 'string', description: 'TODO 파일 이름. 생략하면 메인 TODO 파일(00-project-main.md)에 씁니다.' },
        title: { type: 'string', description: '할 일 내용.' },
        status: { type: 'string', enum: ['todo', 'hold', 'done'], description: '기본값 todo.' },
        priority: { type: 'string', enum: ['high', 'medium', 'low'], description: '기본값 medium.' },
        estimate: { type: 'string', description: '예상 시간. 예: 1h, 30m.' },
        due: { type: 'string', description: '기한. 예: 2026-11-10 또는 2026-11-10T14:00.' }
      },
      required: ['title']
    },
    handler: (args) => service.addTodo(args)
  },
  {
    name: 'set_todo_status',
    description: 'TODO의 상태를 바꿉니다. 해당 줄만 다시 씁니다.',
    inputSchema: {
      type: 'object',
      properties: {
        project: PROJECT_PROPERTY,
        ref: REF_PROPERTY,
        title: TITLE_LOOKUP_PROPERTY,
        status: { type: 'string', enum: ['todo', 'hold', 'done'], description: '바꿀 상태.' }
      },
      required: ['status']
    },
    handler: (args) => service.setTodoStatus(args)
  },
  {
    name: 'update_todo',
    description: 'TODO의 제목·우선순위·예상 시간·기한·상태를 고칩니다. 준 값만 바뀝니다.',
    inputSchema: {
      type: 'object',
      properties: {
        project: PROJECT_PROPERTY,
        ref: REF_PROPERTY,
        title: TITLE_LOOKUP_PROPERTY,
        newTitle: { type: 'string', description: '바꿀 제목.' },
        priority: { type: 'string', enum: ['high', 'medium', 'low'] },
        estimate: { type: 'string' },
        due: { type: 'string' },
        status: { type: 'string', enum: ['todo', 'hold', 'done'] }
      }
    },
    handler: (args) => service.updateTodo(args)
  },
  {
    name: 'delete_todo',
    description: 'TODO 한 줄을 파일에서 지웁니다.',
    inputSchema: {
      type: 'object',
      properties: { project: PROJECT_PROPERTY, ref: REF_PROPERTY, title: TITLE_LOOKUP_PROPERTY }
    },
    handler: (args) => service.deleteTodo(args)
  },
  {
    name: 'list_notes',
    description: 'Obsidian Vault에 있는 해당 프로젝트의 메모 목록을 돌려줍니다.',
    inputSchema: { type: 'object', properties: { project: PROJECT_PROPERTY } },
    handler: (args) => service.listNotes(args)
  },
  {
    name: 'read_note',
    description: 'Obsidian 메모를 읽습니다. relativePath를 주면 그 파일을, 아니면 kind로 경로를 만듭니다.',
    inputSchema: {
      type: 'object',
      properties: {
        project: PROJECT_PROPERTY,
        relativePath: { type: 'string', description: 'Vault 기준 상대 경로. 예: VibeTodo/vibetodo/메모.md' },
        kind: { type: 'string', enum: ['project', 'todo', 'meeting', 'common'], description: '기본값 project(프로젝트 관리사항 노트).' },
        title: { type: 'string', description: 'kind가 todo/meeting일 때 메모 제목.' },
        date: { type: 'string', description: 'kind가 todo/meeting일 때 앞에 붙는 날짜. 예: 2026-11-06' }
      }
    },
    handler: (args) => service.readNote(args)
  },
  {
    name: 'write_note',
    description: 'Obsidian 메모를 저장합니다. 기존 내용은 덮어쓰므로 먼저 read_note로 읽어 합쳐주세요.',
    inputSchema: {
      type: 'object',
      properties: {
        project: PROJECT_PROPERTY,
        relativePath: { type: 'string', description: 'Vault 기준 상대 경로.' },
        kind: { type: 'string', enum: ['project', 'todo', 'meeting', 'common'], description: '기본값 project.' },
        title: { type: 'string' },
        date: { type: 'string' },
        content: { type: 'string', description: '저장할 전체 내용.' }
      },
      required: ['content']
    },
    handler: (args) => service.writeNote(args)
  },
  {
    name: 'git_activity',
    description:
      '앱의 "주간 Git 활동 확인"과 같은 기준으로 기간별 Git 커밋을 프로젝트별로 모아 돌려줍니다. 기본은 모든 프로젝트, 현재 보고 기간(직전 금요일~목요일), 내 커밋만, 병합 제외입니다. 프로젝트 경로가 여러 저장소를 담은 폴더면 하위 저장소(깊이 1, gitRepoExcludes 제외)의 커밋을 합치고 worktree 공통 커밋은 한 번만 세며, 각 커밋에 repo·branch를 붙입니다. 기간 안에 기한이 있는 TODO 일정도 함께 줍니다. 주간 보고 작성에 씁니다.',
    inputSchema: {
      type: 'object',
      properties: {
        project: { type: 'string', description: '프로젝트 이름 또는 id. 생략하면 모든 프로젝트를 봅니다.' },
        period: {
          type: 'string',
          enum: ['period-0', 'period-1', 'period-2', 'last-7', 'last-30', 'this-month', 'last-month'],
          description: '기간 프리셋. period-0 현재 보고 기간, period-1 직전 보고 기간, period-2 2주 전 보고 기간(보고 기간은 목요일 마감 7일). 기본값 period-0.'
        },
        start: { type: 'string', description: '직접 지정 시작일(YYYY-MM-DD). end와 함께 주면 period보다 우선합니다.' },
        end: { type: 'string', description: '직접 지정 종료일(YYYY-MM-DD, 포함).' },
        onlyMine: { type: 'boolean', description: '저장소 user.email 기준 내 커밋만. 기본값 true.' },
        noMerges: { type: 'boolean', description: '병합 커밋 제외. 기본값 true.' },
        includeFiles: { type: 'boolean', description: '커밋별 변경 파일 목록 포함. 기본값 false.' },
        includeSchedule: { type: 'boolean', description: '기간 안에 기한(due)이 있는 TODO 일정 포함. 기본값 true.' }
      }
    },
    handler: ({ project, period, start, end, onlyMine, noMerges, includeFiles, includeSchedule }) =>
      service.gitActivityReport({ project, period, start, end, onlyMine, noMerges, includeFiles, includeSchedule })
  }
];

const TOOL_BY_NAME = new Map(TOOLS.map((tool) => [tool.name, tool]));

function textResult(payload, isError = false) {
  return { content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }], isError };
}

function createServer() {
  const server = new Server(
    { name: 'vibetodo', version: pkg.version },
    { capabilities: { tools: {} } }
  );

  server.setRequestHandler(ListToolsRequestSchema, async () => ({
    tools: TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema }))
  }));

  server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const tool = TOOL_BY_NAME.get(request.params.name);
    if (!tool) return textResult({ error: '알 수 없는 도구입니다: ' + request.params.name }, true);

    try {
      return textResult(await tool.handler(request.params.arguments || {}));
    } catch (error) {
      // 사용자가 고칠 수 있는 오류(경로 미설정 등)는 메시지만, 예상 못한 오류는 종류까지 알립니다.
      const known = error instanceof service.ServiceError;
      return textResult(
        {
          error: error?.message || '알 수 없는 오류가 발생했습니다.',
          workspaceFile: known ? undefined : workspaceFilePath(),
          kind: known ? undefined : error?.name
        },
        true
      );
    }
  });

  return server;
}

async function main() {
  const server = createServer();
  await server.connect(new StdioServerTransport());
}

if (require.main === module) {
  main().catch((error) => {
    process.stderr.write('VibeTodo MCP 서버를 시작하지 못했습니다: ' + (error?.message || error) + '\n');
    process.exit(1);
  });
}

module.exports = { TOOLS, createServer };
