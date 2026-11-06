# VibeTodo

여러 프로젝트의 바이브 코딩 TODO와 진행 상황을 관리하는 Electron 데스크톱 앱입니다.

## 실행

```bash
npm install
npm start
```

## 기능

- 여러 프로젝트와 프로젝트별 TODO 파일 관리
- 프로젝트 루트 경로와 TODO 경로를 독립적으로 저장·검증
- 저장한 프로젝트를 VS Code에서 바로 열기
- TODO 상태, 우선순위, 예상 시간 관리
- 프로젝트 진행률과 다음 작업 표시
- JSON 백업 및 복원
- Electron IPC 기반 Python 브리지 확장 구조

## 테스트

```bash
npm test
```

## MCP 서버

앱의 TODO와 Obsidian 메모를 MCP 도구로 노출하는 stdio 서버가 `mcp/` 에 있습니다.
설정 방법과 도구 목록은 [`mcp/README.md`](mcp/README.md)를 참고하세요.

```bash
npm run mcp
```

## 빌드

```bash
npm run build:win
npm run build:mac
npm run build:linux
```

Python 기능은 `python/dist`에 PyInstaller 실행 파일을 추가한 뒤 Electron IPC로 호출할 수 있습니다.

프로젝트 진행 TODO는 [`todo/project-progress.md`](todo/project-progress.md)에서 관리합니다.
