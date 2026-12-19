---
name: sync-essay
description: >-
  Sync edits made in drafts/essay_오탈자수정_261215.md into the Markdown variants
  (drafts/essay_마크다운 변환_261215.md, drafts/essay_마크다운_줄바꿈추가_261215.md)
  and index.html (EMBEDDED_MARKDOWN), and sync 게시판/표제글.md into 게시판/표제글.html,
  while never modifying drafts/essay_초안_261215.md.
  Use when the user asks to sync, apply, or propagate essay edits across files or invokes /sync-essay.
---

# Sync Essay Edits (`/sync-essay`)

이 스킬은 기준 원고([drafts/essay_오탈자수정_261215.md](../../../drafts/essay_오탈자수정_261215.md))와 게시판 표제글([게시판/표제글.md](../../../게시판/표제글.md))의 수정 내용을 파생 파일들에 일괄 반영합니다.

## 대상 및 제외 파일

* **기준 원본 (Sources):**
  1. `drafts/essay_오탈자수정_261215.md`
  2. `게시판/표제글.md`
* **동기화 대상 (Targets):**
  1. `drafts/essay_마크다운 변환_261215.md` (`#`/`##` 제목, `>` 인용문 유지)
  2. `drafts/essay_마크다운_줄바꿈추가_261215.md` (`##`/`###` 제목, `>` 인용문, `[...]` 이미지 카드, 문단 내 줄 끝 `\` 자동 재계산)
  3. `index.html` (`EMBEDDED_MARKDOWN` JSON 문자열 갱신)
  4. `게시판/표제글.html` (기존 `<style>` 블록 유지, `표제글.md` 내용으로 인라인 스타일 본문 재생성)
* **절대 제외:** `drafts/essay_초안_261215.md` (초안 보존본이므로 수정하지 않음)

## 실행 절차

1. 동기화 스크립트를 실행합니다 (커밋 전/후와 무관하게 멱등하게 동작합니다):
   ```powershell
   node ".agents/skills/sync-essay/scripts/sync_essay.mjs"
   ```
2. 실행 후 `git diff --stat`으로 `drafts/essay_초안_261215.md`가 수정되지 않았는지와 대상 3개 파일의 반영 결과를 확인합니다.
3. 만약 사용자가 기존에 없던 **새 소제목(번호 없는 제목)**을 추가한 경우, 원본에는 제목 기호가 없으므로 파생 마크다운 파일에 `##` / `###`를 붙일지 확인·보정합니다.
4. 반영된 파일과 변경 요약만 간결하게 보고합니다(본문 전체를 채팅창에 출력하지 않습니다).
