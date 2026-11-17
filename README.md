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

`npm run build:win` 은 `dist/VibeTodo-Setup-<버전>.exe` 설치 파일을 만듭니다.
설치하면 사용자 계정에 설치되고(관리자 권한 불필요) 바탕화면·시작 메뉴 바로가기가 생깁니다.

### 시작 시 실행

설치본은 처음 실행할 때 Windows 시작 프로그램에 등록되어 컴퓨터를 켜면 자동으로
실행됩니다(작업 표시줄에 최소화된 상태). 사이드바 아래 **컴퓨터 시작 시 실행** 체크박스로
끄고 켤 수 있고, 끈 설정은 다음 실행에도 유지됩니다. 개발 모드(`npm start`)에서는 등록하지 않습니다.

### 업데이트 배포

설치본은 시작 15초 뒤와 6시간마다 GitHub Releases(`dlcksdud3579/vibe-todo`)에서
새 버전을 확인하고, 받으면 재시작 여부를 묻습니다. 사이드바 **업데이트 확인**으로 바로 확인할 수도 있습니다.
"나중에"를 고르면 앱을 종료할 때 설치됩니다.

새 버전을 배포하려면:

1. `package.json` 의 `version` 을 올립니다(예: `0.1.0` → `0.2.0`). 버전이 같으면 업데이트로 인식하지 않습니다.
2. `repo` 권한이 있는 GitHub 토큰을 `GH_TOKEN` 환경 변수로 설정합니다.
3. `npm run release:win` 을 실행합니다. 설치 파일·`latest.yml`·blockmap이 GitHub Release로 올라갑니다.

코드 서명 인증서가 없어서 처음 설치할 때 SmartScreen 경고가 뜰 수 있습니다(추가 정보 → 실행).

Python 기능은 `python/dist`에 PyInstaller 실행 파일을 추가한 뒤 Electron IPC로 호출할 수 있습니다.

프로젝트 진행 TODO는 [`todo/project-progress.md`](todo/project-progress.md)에서 관리합니다.
