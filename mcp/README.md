# VibeTodo MCP 서버

VibeTodo가 관리하는 Markdown TODO와 Obsidian 메모를 MCP 도구로 노출하는 stdio 서버입니다.
Claude Code나 Claude Desktop 같은 MCP 클라이언트에서 TODO를 읽고 고칠 수 있습니다.

## 동작 방식

- **프로젝트 목록**은 앱이 남기는 워크스페이스 사본에서 읽습니다.
  앱의 원본 데이터는 렌더러 `localStorage`에 있어 앱 밖에서는 읽을 수 없으므로,
  저장할 때마다 메인 프로세스가 가벼운 사본을 디스크에 써 둡니다.
  - Windows: `%APPDATA%\VibeTodo\workspace.json`
  - macOS: `~/Library/Application Support/VibeTodo/workspace.json`
  - Linux: `$XDG_CONFIG_HOME/VibeTodo/workspace.json` (없으면 `~/.config/VibeTodo/...`)
  - `VIBETODO_WORKSPACE_FILE` 환경 변수로 다른 위치를 가리킬 수 있습니다.
- **TODO 내용**은 사본이 아니라 항상 디스크의 Markdown 파일에서 새로 읽습니다.
  그래서 앱이 꺼져 있어도 동작하고, 앱이 켜져 있어도 최신 상태를 봅니다.
- 파싱과 직렬화는 앱과 같은 코드(`src/markdown.js`)를 씁니다.

사본은 앱을 한 번이라도 실행해야 만들어집니다. 없으면 그렇게 안내하는 오류가 돌아옵니다.

## 등록

Claude Code:

```bash
claude mcp add vibetodo -- node D:/project/vibe_todo/mcp/server.js
```

직접 설정 파일에 적을 때:

```json
{
  "mcpServers": {
    "vibetodo": {
      "command": "node",
      "args": ["D:/project/vibe_todo/mcp/server.js"]
    }
  }
}
```

로컬에서 바로 띄워 볼 때는 `npm run mcp` 를 씁니다.

## 도구

| 도구 | 설명 |
| --- | --- |
| `list_projects` | 등록된 프로젝트와 TODO 폴더·소스 경로 |
| `list_todos` | TODO 목록 (파일·상태·우선순위·제목 필터) |
| `project_summary` | 진행률, 상태별 개수, 다음 할 일 후보, 메모 |
| `add_todo` | TODO 파일 끝에 한 줄 추가 |
| `set_todo_status` | 상태 변경 |
| `update_todo` | 제목·우선순위·예상 시간·기한·상태 수정 |
| `delete_todo` | TODO 줄 삭제 |
| `list_notes` | Obsidian Vault의 프로젝트 메모 목록 |
| `read_note` / `write_note` | 메모 읽기·쓰기 |
| `git_activity` | 기간별 Git 커밋(프로젝트별)·요약·기한이 걸친 TODO 일정. 앱의 "주간 Git 활동 확인"과 같은 기준 |

`git_activity` 는 `project` 를 생략하면 모든 프로젝트를 봅니다. 기본값은 현재 보고 기간(목요일 마감 7일),
내 커밋만(저장소 `user.email` 기준), 병합 커밋 제외입니다. `period` 프리셋(`period-0`~`period-2`, `last-7`,
`last-30`, `this-month`, `last-month`) 또는 `start`/`end` 로 기간을 정합니다. 앱 대시보드에만 있는 일정은
앱 밖에서 읽을 수 없어 TODO 파일의 기한(due)만 일정으로 싣습니다.

`project` 를 생략하면 앱에서 마지막으로 선택했던 프로젝트를 씁니다.

### TODO 참조(ref)

앱 안의 TODO id는 파일을 읽을 때마다 새로 만들어져 프로세스 사이에서 쓸 수 없습니다.
그래서 MCP는 `파일이름.md#줄번호` 형식의 `ref` 를 씁니다. `list_todos` 가 돌려줍니다.

`ref` 와 함께 `title` 을 주면 그 줄의 내용이 그대로인지 확인한 뒤에만 고칩니다.
다른 쪽에서 파일을 고쳐 줄이 밀렸을 때 엉뚱한 줄을 건드리지 않기 위한 장치입니다.
`ref` 대신 `title` 만 줄 수도 있으며, 부분 일치로 하나만 걸릴 때 동작합니다.

## 알아둘 점

- **`doing`(진행 중) 상태는 쓸 수 없습니다.** Markdown 체크박스는 `[ ]`, `[x]`, `[>]`
  세 가지만 표현할 수 있어 `doing` 은 파일에 남지 않습니다. (앱에서도 파일을 다시 읽으면
  `todo` 로 돌아옵니다.) MCP는 이를 조용히 잃지 않도록 `todo`, `hold`, `done` 만 받습니다.
- **수정은 해당 줄만 다시 씁니다.** 앱은 저장할 때 파일 전체를 재직렬화해 손대지 않은 줄의
  형식(`[medium]` 자동 삽입 등)까지 바꾸지만, MCP는 변경 범위를 좁혔습니다.
- **앱이 켜진 채로 MCP가 파일을 고치면** 앱 화면은 자동으로 갱신되지 않습니다.
  앱의 `↻ 동기화` 를 누르면 반영됩니다.
- `write_note` 는 기존 내용을 덮어씁니다. 먼저 `read_note` 로 읽어 합쳐주세요.

## 테스트

```bash
npm test
```

`test/todo-service.test.js` 와 `test/mcp-server.test.js` 는 임시 폴더와
`VIBETODO_WORKSPACE_FILE` 을 써서 실제 앱 데이터를 건드리지 않습니다.
