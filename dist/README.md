# Usual Saviors 웹게임

**Usual Saviors(이형업무록 일상편)** 정적 웹게임이에요.
빌드 과정이 없어서 폴더를 그대로 아무 정적 호스팅에 올리면 돼요.

## 들어 있는 것

- 타이틀 · 오프닝 문구 · 이름 입력 · 프롤로그
- 로비: 로비 배경+포즈, 머리/몸 터치 대사, 호감도 대사
- 영입: 배너별 가챠, SSR/SR 확률·천장, 픽업 50% (놓치면 다음 SSR 픽업 확정), 10회 SR 이상 확정, 첫 10회 SSR 확정, 영입 기록
- 사원: 정보·스킬·고유기장, 연수(레벨), 직급승진(상한+10, 첫 승진 시 승진 CG), 고유기장 강화, 호감도, 대사 모음, 인사비망록(중복 영입으로 해금), 갤러리
- 출격: 메인 스토리(전 스토리 → 전투 → 후 스토리), 반복 보상, 상시정리(재료 던전, 하루 3회)
- 2D 실시간 SD 픽셀 전장 & 「存」 결재 인장 개입: 최대 4인의 SD 픽셀 사원이 거리·역할(집행수·방벽수·조율수)에 맞춰 실시간 교전하며, 속성 상성(신앙→망각→해석→신앙, 유리 시 피해 1.3배)과 적 브레이크 게이지가 작동해요. 게이지가 차면 사원 카드를 눌러 페르소나풍 컷인과 함께 고유 필살기를 발동하고(상시 패시브인 진조 혈통, 반동 치유, 광역 출혈·공포·매료·조준 등), 관리관의 「存」 결재 인장으로 아군 보호막·화력 강화와 동시에 적 전체의 '빈자리'를 노출해 브레이크를 걸 수 있어요. 기본 AUTO ON 및 x1/x2/x3 배속, 편성 인원에 맞춘 스토리 난이도 보정을 지원해요.
- 사내메신저 비트: 스테이지 클리어로 열림, 채팅 연출, 선택지 분기
- 현장파견(실시간), 우편, 보급관(상점), 일일 임무, 근태패스(월간)
- 기록실(세계관, 스토리 다시 보기), 설정(이름, 소리, 글자 속도, 세이브 내보내기/불러오기/초기화)

스토리 스크립트 문법:
`[배경: ]` `[음악: ]` `[음악 끝]` `[효과음: ]` `[효과: 흔들림/플래시/암전]` `[소품: ]` `[소품 끝]` `[톡: 이름]` … `[톡 끝]` `[CG: ]` `[CG 끝]` `[장소 텍스트]` `선택: A | B` `1) …` `2) …` `이름: 대사` `이름 [표정]: 대사` `\지문` (`\`로 시작하면 뒤 글자를 그대로 지문으로 보여 줘요)

메인 스토리 원고(md)는 `python3 scripts/import_story.py 원고.md`로 `data/game.json`에 한 번에 옮겨요. 원고의 `[BG]` `[BGM]` `[SFX]` `[FX]` 태그를 지금 있는 배경·음악·효과음으로 바꾸는 표, 전투 적 편성 표가 이 스크립트 안에 있어요.

## 게임 데이터

캐릭터 · 스토리 · 적 · 배너 같은 게임 데이터는 `data/game.json` 하나에 들어 있고, 그림과 소리는 `data/img`, `data/audio`에 있어요.
데이터를 고치면 이 파일을 직접 고쳐요. 플레이어 진행 상황은 브라우저에 따로 저장돼서 그대로 남아요.

## 소리 넣기

`data/audio/`에 정해진 이름으로 파일을 넣으면 그 소리가 나요 (mp3 권장, ogg·m4a·wav도 돼요). 이름 목록은 `js/util.js`의 `BGM_FILES`, `SFXNAME`에 있어요.

- 배경음: `bgm_title` 타이틀 · `bgm_lobby` 로비 · `bgm_daily` 일상 · `bgm_tension` 긴장 · `bgm_battle` 전투 · `bgm_boss` 보스전 · `bgm_gacha` 계약 · `bgm_emotional` 감성
- 효과음: `sfx_` + `btn` `ok` `noti` `touch` `up` `hit` `skill` `ult` `heal` `break` `flash` `win` `lose` `seal` `card` `ssr` `fall`
- 파일이 없으면 배경음은 조용하고 효과음은 합성음이 나요. 배포할 때 `scripts/audio_list.py`가 `data/audio/files.json`(있는 파일 목록)을 새로 만들어요. 로컬에서 확인할 때는 `python3 scripts/audio_list.py`를 한 번 돌려요.
- 설정 화면에서 배경음·효과음 볼륨을 따로 조절해요.

## 실행 · 배포

- 로컬 확인: 이 폴더에서 `python3 -m http.server 8000` → http://localhost:8000
  (파일을 더블클릭해서 `file://`로 열면 모듈이 막혀서 안 돌아가요)
- GitHub Pages: main에 머지되면 `.github/workflows/pages.yml`이 자동으로 배포해요 (https://qkaxod2.github.io/usual-saviors-web/).
  배포할 때 `scripts/build_pages.py`가 PNG를 전부 webp로 바꿔서 올리고, 원본 PNG는 레포에만 남아요.
- 예전 주소(GPT Sites)로 들어오면 새 주소로 옮기라는 안내가 뜨고, 진행 상황도 같이 넘어가요 (`js/move.js`).
- 한 번 접속하면 서비스 워커가 파일을 저장해 둬서, 다음부터는 인터넷 없이도 열려요. 폰에서 "홈 화면에 추가"하면 앱처럼 써요.
- 나중에 APK로 만들고 싶으면 이 폴더를 Capacitor(`npx cap init` → `www`에 복사 → `npx cap add android`)로 감싸면 돼요.

## 파일 구조

```
index.html            앱 껍데기
css/*.css             화면 스타일 (battle.css: 전투 타임라인 · 컷인)
js/main.js            시작
js/data.js            게임 데이터 로딩 · 그림 찾기 · 속성 상성
js/state.js           세이브 · 성장 공식 · 임무/패스 · 보상
js/screens.js         로비 · 영입 · 사원 · 출격 · 메신저 · 파견 · 우편 · 상점 · 임무 · 기록 · 설정
js/story.js           스토리 재생기
js/battle.js          타임라인 턴제 전투
js/gacha.js           영입 확률 · 연출
js/util.js            공용 도구 · 효과음(소리 파일이 없으면 합성음)
sw.js                 오프라인 캐시
data/                 게임 데이터 (game.json · 그림 · 소리)
```

## 숫자 조절하기

- 가챠 확률·천장: `data/game.json`의 `prog.settings` ssr/sr/pity. 가격은 `js/gacha.js`의 `COST1`, `COST10`.
- 성장 공식·재료 비용: `js/state.js`의 `stats`, `lvCost`, `limitCost`, `wCost`.
- 임무·패스 보상: `js/state.js`의 `MISSIONS`, `PASS`.
- 상점 품목: `js/screens.js`의 `shopItems`. 상시정리 보상·적: `farmReward`, `farmEnemies`.
- 전투 공식: `js/battle.js`의 `dealDmg`, 역할 스킬은 `allyAct`, 필살기는 `doUlt`, 적 패턴은 `AI` · `INTENT`.
