# FlyWindow — 자체 심사 기록 (R0 → R3)

대회: **SLAY HACKS 2026** (Devpost, https://slayy-hacks.devpost.com/) · 프로젝트 #1347703
마감: 2026-12-26 07:00 KST (Devpost 카운트다운 실측) — Devpost 편집화면 리마인더 원문: "deadline: December 25, 2026 17:00PM EST. Any changes you make after the deadline will be reflected in the portfolio, but not your submission."

## 0. 점수 기준

대회 페이지의 두 가지 표기를 모두 대조했다. 본문 "How Projects Will Be Evaluated"는 5항목(25/25/20/15/15), 하단 "Judging Criteria"는 4항목 100점 만점이다. 최종 심사는 4항목 표기를 따르되, 5항목 표기의 논점(AI 통합·책임 있는 사용)은 4항목 안에 흡수해 평가했다.

| 공식 항목 | 배점 |
| --- | --- |
| Innovation & Creativity — 독창성, 참신한 관점 | 30 |
| Technical Execution & Complexity — 기능성·구조·견고성, API/알고리즘 활용 | 30 |
| Design & User Experience — 직관성·반응형·완성도 | 20 |
| Presentation & Impact — 영상·설명의 명료성, 실제 배포·실용성 | 20 |

## 1. 5개 관점 (각각 독립 채점, 한 관점이 100점)

| 관점 | 무엇을 보는가 |
| --- | --- |
| 기술 전문가 (Tech) | 코드 구조, 알고리즘 정확성, 테스트, 오류 경로, 접근성 구현 |
| 투자자 (Investor) | 문제의 크기, 차별성, 확장성, 배포 가능성 |
| 디자이너 (Design) | 시각 위계, 색·타이포, 반응형, 모바일 완성도, 상태 표현 |
| 심사위원 (Judge) | 공식 배점표 그대로, 30초 안에 가치가 보이는가 |
| 실제 사용자 (Pilot) | 조종사가 6시에 실제로 쓸 수 있는가, 믿을 수 있는가 |

## 2. 회차별 점수

### R0 — 손대기 전 (2026-12-15 01:00 실측)

근거: `tools/audit.py` 1회차 실행 결과(아래 "실측 증거" R0 열), 라이브 페이지 실주행, `tests/test_flywindow.py` 31검사.

| 항목 | Tech | Investor | Design | Judge | Pilot | 평균 |
| --- | --- | --- | --- | --- | --- | --- |
| Innovation (30) | 25 | 26 | 24 | 24 | 27 | **25.2** |
| Technical (30) | 23 | 20 | 19 | 22 | 23 | **21.4** |
| Design/UX (20) | 13 | 15 | 12 | 14 | 15 | **13.8** |
| Presentation (20) | 14 | 16 | 15 | 15 | 16 | **15.2** |
| **합계** | **75** | **77** | **70** | **75** | **81** | **75.6** |

탈락 사유 TOP3 (R0):
1. **색만으로 판정을 전달하는 48시간 바** — 193개 셀이 div, 키보드 0개 도달, aria-label 0개, 패턴 없음. WCAG 1.4.1/2.1.1 위반. (실측: `segFocusable:0, segAriaLabels:0, segPatterned:0`)
2. **오답을 말하는 문장** — 실주행에서 "Precipitation likely (4%)"로 GROUND 처리(강수확률 4%, 실제 트리거는 강수량 0.06 mm). 창 라벨도 07:15–08:15 창을 카드에는 07:15–08:00으로 표기(끝 = 마지막 스텝의 시작). 심사위원이 5초 만에 발견할 수 있는 종류의 오류.
3. **휴대폰에서 360px 가로 스크롤** — `scroll 380 vs client 360`. 그리고 폼 마지막 항목이 sticky 버튼에 가려짐.

### R1 — 정확성 (수정: 창 끝 라벨, 강수 문구, 목적/체크리스트, 입력 검증, ft 표기)

| 항목 | Tech | Investor | Design | Judge | Pilot | 평균 |
| --- | --- | --- | --- | --- | --- | --- |
| Innovation | 25 | 26 | 24 | 24 | 27 | 25.2 |
| Technical | 26 | 22 | 20 | 25 | 25 | 23.6 |
| Design/UX | 14 | 16 | 13 | 15 | 16 | 14.8 |
| Presentation | 15 | 16 | 15 | 16 | 16 | 15.6 |
| **합계** | **80** | **80** | **72** | **80** | **84** | **79.2** |

올린 근거: (a) 창 끝 = 마지막 15분의 끝(07:15–08:15)로 카드와 브리프가 일치, (b) 강수 문구가 "0.06 mm/4% → trace(CAUTION)", "0.38 mm → BLOCK 'Forecast rain 0.38 mm'", "55% → BLOCK"로 실제 트리거를 말함, (c) 목적 칩이 죽은 UI가 아니라 브리프·체크리스트에 반영, (d) windLimit 0 → 1로 클램프 + 6초 안내, `NaN` 0건, (e) 90 m AGL · 295 ft 병기. 검사 31 → 47.

### R2 — 접근성 (48시간 바 버튼화·키보드, 패턴 인코딩, 대화상자, 라이브 알림, 대비, 360px, 인쇄)

| 항목 | Tech | Investor | Design | Judge | Pilot | 평균 |
| --- | --- | --- | --- | --- | --- | --- |
| Innovation | 25 | 26 | 25 | 24 | 27 | 25.4 |
| Technical | 28 | 24 | 24 | 27 | 27 | 26.0 |
| Design/UX | 17 | 18 | 17 | 18 | 18 | 17.6 |
| Presentation | 16 | 17 | 17 | 17 | 17 | 16.8 |
| **합계** | **86** | **85** | **83** | **86** | **89** | **85.8** |

올린 근거(전부 실측): `segFocusable 0→1(로빙 tabindex), segAriaLabels 0→193, segPatterned 0→193, bandRole group, sheetRole dialog + aria-modal + Escape + 포커스 반환, liveRegions 1, focus-visible 규칙 있음, skip link 있음, muted/paper-2 대비 4.07→4.64, watch/watch-soft 4.02→5.47, 360px 스크롤 380→360, 인쇄 시 폼 숨김`. 휴대폰은 193칸을 16px 셀로 두고 가로 스크롤(2px 셀은 탭 불가).

### R3 — 재현·행동 (열린 확인 카드, 창 목록, 공유 링크, 복사/인쇄, 출처·시각, 기기 위치)

| 항목 | Tech | Investor | Design | Judge | Pilot | 평균 |
| --- | --- | --- | --- | --- | --- | --- |
| Innovation (30) | 27 | 27 | 26 | 26 | 28 | **26.8** |
| Technical (30) | 29 | 26 | 26 | 28 | 28 | **27.4** |
| Design/UX (20) | 19 | 19 | 19 | 19 | 19 | **19.0** |
| Presentation (20) | 19 | 18 | 18 | 19 | 19 | **18.6** |
| **합계** | **94** | **90** | **89** | **92** | **94** | **91.8** |

올린 근거:
- **열린 확인 카드**: READ 4건을 카드 안에서 바로 답하면 같은 예보를 재판정(실측: 4 open → FLY, "ALL CLEARED"). 답할 수 없는 항목(예보 결측)은 "cannot be resolved here", 하드 리밋이 걸린 시간은 "blocked"로 표기 — 초록 "cleared"가 GROUND 위에 절대 뜨지 않음(검사 추가).
- **창 목록**: 45분 이상 FLY 구간을 시간·길이·gust margin으로 나열, 클릭하면 그 구간 첫 15분으로 이동.
- **공유 링크**: 위치·기종한계·고도·목적·룰팩·선언 6개를 hash에 담아 복원. 새 탭에서 판정·시각·선언이 동일함을 검사로 확인(심사위원 재현성).
- **복사/인쇄**: 브리프 복사, 인쇄 시 폼 제외(인쇄 CSS).
- **출처·시각**: "Open-Meteo forecast fetched HH:MM · hourly values from …" / 캐시·샘플 캡처 구분 문구.
- **기기 위치**: "Here" 버튼 → geolocation(권한 허용 시), 실패 시 정직한 안내. 테스트는 권한 허용 + 좌표 주입으로 검증.
- 검사 31 → **77개**, 도구 `tools/audit.py`로 회차별 실측 JSON 보관(`quality/audit-r3.json`).

## 3. 남은 감점 (95 미만인 이유, 정직하게)

| 감점 | 어느 관점 | 왜 지금 못 고쳤나 |
| --- | --- | --- |
| 데모 영상이 이전 UI(카드 이전)로 촬영됨 | Judge, Investor (각 -1~2) | 영상 교체는 새 YouTube 업로드가 필요 — 이번 작업 범위에서 제외(사용자 직접 업로드 필요). 설명문에서 갱신 사실을 명시. |
| 공역/노탐 실시간 피드 없음 | Pilot, Tech (-1) | 의도된 한계(READ). 실제 API(LAANC/DroneZone)는 계정·승인 필요. |
| 지상풍만 모델링(상층풍 없음) | Pilot (-1) | Open-Meteo 무료 범위 밖. README/UI에 명시. |
| 실조종사 사용성 테스트 없음 | Judge (-1) | 실제 사용자 검증은 사람이 필요. |
| 영어 UI(한국 룰팩만 한국어) | Design (-1) | 대회 공용어가 영어. 한국어 로케일은 다음 단계. |

즉 92점대가 근거 있는 상한이며, 95는 영상 교체·실사용자 검증이 있어야 정직하게 넘는다. 점수를 올리기 위해 근거 없는 항목 상향은 하지 않았다.

## 4. 실측 증거

- `quality/audit-r3.json` — R3 시점 전체 측정값(대비 10쌍, 구조, 키보드, 대화상자, 인쇄, 타이밍, 5개 폭 레이아웃)
- `tests/test_flywindow.py` — 77검사 (실행: `python3 tests/test_flywindow.py`)
- `screens/01~08` — R3 UI 실제 캡처
- R0/R1/R2 수치는 각 회차 `tools/audit.py` 실행 출력을 그대로 옮긴 것 (R2: `segFocusable 1 / segAriaLabels 193 / segPatterned 193 / 360px scroll 360`, R1: `NaN 0`, 창 라벨 일치).
