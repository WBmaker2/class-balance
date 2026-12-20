# ⚖️ ClassBalance (`class-balance`) — 학년말 진급 반 편성 다목적 균형 배정 시뮬레이터 구현 계획서

> [!NOTE]
> **프로젝트 개요**: Google AI Studio 무료 API 키(BYOK)와 **`gemini-3.5-flash-lite`** 모델의 **자연어 편성 원칙 파싱 + `Code Execution`(학년 전체 100~300명 다목적 균형 최적화 Python 알고리즘)**을 **브라우저 로컬 Zero-PII 익명화 게이트 및 결정론적 2차 검증기**와 결합하여, 매년 2월 학년말 진급 반 편성 시 **동명이인·쌍둥이·갈등 학생 분리, 성비·학력·생활지도·리더 균등 분산, 특수교육대상자 배치 반 정원 감축, 이전 반 친구 최소 유지** 조건을 위반 0건으로 만족하는 후보안 3종을 산출하고 **나이스 진급용 CSV 및 결재용 반 편성 보고서(`.hwpx`)**로 출력하는 **Vite + React + TypeScript 기반 학년 업무 웹앱**입니다.
>
> * **영어 프로젝트명**: `ClassBalance`
> * **권장 프로젝트 폴더명**: `class-balance`

> [!CAUTION]
> **학년말 반 편성 기초자료 Zero-PII(절대 익명화) 및 오프라인 단독 모드 설계**
> * 반 편성 기초자료에는 **학생 실명, 성적·기초학력 수준, 생활지도 주의 사항, 특수교육·다문화·쌍둥이 여부, 교우 갈등 관계** 등 최고 수준의 민감 정보가 포함됩니다.
> * 본 앱은 CSV 업로드 직후 브라우저 메모리(`LocalGradeRoster`)에서만 실명을 **`S001 ~ S300` 익명 ID**로 치환해 보관하고, **동명이인도 실명을 전송하지 않고 로컬에서 자동 검출해 익명 그룹 코드(`HOMONYM_01: ["S014", "S102"]`)로만 변환**합니다.
> * 민감 서술 텍스트 대신 추상 가중치(`academicTier: 1~5`, `behaviorWeight: 0~3`, `supportReduction: 0~2`, `leadFlag: boolean`)만 API에 전달하며, **API 키 없이도 브라우저 로컬 시뮬레이티드 어닐링 솔버(`localBalanceSolver.ts`)만으로 완전 오프라인 반 편성**을 수행할 수 있습니다.

---

## 1. 기획 목표 및 현장 업무 해결 가치

* **대상 사용자**: 학년부장, 교무기획부장, 전 학년 담임교사(2월 진급 반 편성 협의회)
* **해결하는 현장 Pain Point**:
  1. **며칠 밤을 새우는 수작업 카드 편성 해소**: 100~300명 학생 기초자료 카드를 테이블에 늘어놓고 성비·학력·생활지도·동명이인·분리·친한 친구 조건을 수동으로 맞추다 보면 한쪽을 고치면 다른 반 균형이 무너지는 악순환 반복.
  2. **객관적·투명한 균형 근거 확보**: 학년말 반 편성 후 "특정 반에 생활지도 주의 학생이나 기초학력 미달 학생이 몰렸다"는 불만을 예방하기 위해 **반별 성비·학력 평균/표준편차·생활지도 총점·리더 수·정원 감축 반영 결과**를 수치와 그래프로 투명하게 검증.
  3. **협의회 실시간 수동 미세조정 지원**: AI가 만든 3가지 후보안 중 하나를 고른 뒤, 담임 협의회에서 특정 학생 2명을 드래그로 맞바꿀 때마다 **제약 위반 여부와 반별 균형 지수가 0.001초 만에 실시간 재계산**되어 합의 시간을 대폭 단축.

---

## 2. 시스템 아키텍처 및 기술 스택 (Vite + React + TypeScript)

```mermaid
flowchart TD
    subgraph Client["🖥️ class-balance (Vite + React + TypeScript Zero-PII BYOK SPA)"]
        Import["📥 학년 기초자료 CSV/엑셀 업로드 (100~300명)<br/>이전 반·번호·성명·성별·학력·생활지도·리더·지원·분리페어"]
        Anon["🔐 로컬 익명화 & 동명이인 자동 검출 (gradeAnonymizer.ts)<br/>실명 → S001~S300 · 동명이인 → HOMONYM_xx · 민감라벨 추상화"]
        RuleIn["💬 자연어 편성 원칙 + 목표 학급 수 설정<br/>'특수교육 배치 반 2명 감축, 동명이인·쌍둥이 분리, 이전반 친구 최소 2명'"]
        LocalSolver["⚙️ 오프라인 로컬 솔버 (localBalanceSolver.ts)<br/>시뮬레이티드 어닐링 · API 없이 완전 로컬 배정 지원"]
        Verify["✅ 결정론적 균형·제약 검증기 (balanceVerifier.ts)<br/>Hard 제약 위반 0건 검산 · 반별 분산/표준편차 계산"]
        Board["📊 반 편성 비교 보드 & 드래그 맞교환 UI<br/>후보안 A/B/C 균형 차트 · 반 간 드래그 스왑(실시간 재검증)"]
        Export["📦 최종 결과 출력 엔진<br/>실명 재결합 나이스 진급 CSV · 결재용 반 편성 결과·균형 보고서 .hwpx"]
        DB[("💾 IndexedDB & localStorage<br/>API 키 · 편성 시뮬레이션 스냅샷 · 학년별 가중치 프리셋")]
    end

    subgraph Gemini["⚡ Gemini 3.5 Flash-Lite 2단계 제약 파싱 & 다목적 균형 최적화 파이프라인"]
        S1["Stage 1: 자연어 편성 원칙 → 구조화 제약 JSON<br/>response_format: JSON Schema · thinking: minimal<br/>Hard 제약(분리·동명이인·정원감축) vs Soft 목표(분산 최소화·친구유지)"]
        S2["Stage 2: Python 다목적 균형 최적화 실행<br/>tools: code_execution · thinking: medium/high<br/>후보안 3종(균형 최우선 / 친구유지 강화 / 생활지도 분산 강화) 산출"]
    end

    Import --> Anon
    RuleIn -->|"익명 ID·추상 가중치만 전송"| S1
    Anon --> S2
    S1 -->|"교사 확인된 Constraint JSON"| S2
    S2 -->|"후보안 3종 JSON"| Verify --> Board
    Anon -.->|"오프라인 모드"| LocalSolver --> Verify
    Anon -.->|"화면 토글·내보내기 시에만 브라우저 로컬 실명 결합"| Board
    Board --> Export
```

### 핵심 기술 스택

| 영역 | 기술 / 라이브러리 | 선정 이유 |
| :--- | :--- | :--- |
| **프레임워크 / 빌드** | **Vite 6 + React 19 + TypeScript** | 300명 다중 학급 칸반/테이블 드래그 성능, 엄격한 타입 검증, GitHub Pages 배포 |
| **스타일링 / 차트** | **Tailwind CSS v4** + `lucide-react` + SVG 차트 | 반별 성비·학력·생활지도 균형 비교 차트 및 제약 위반 실시간 경고 배지 |
| **Gemini API 연동** | **`@google/genai` (최신 Interactions API)** | `gemini-3.5-flash-lite` `code_execution` 다목적 최적화 + `response_format` JSON |
| **CSV / 스키마 / 저장** | **`papaparse`** + **Zod** + **`idb` (IndexedDB)** | 학년 기초자료 CSV(UTF-8/EUC-KR) 파싱, 스키마 검증, 협의회 중 시뮬레이션 스냅샷 보관 |
| **로컬 최적화 / 출력** | **TS 시뮬레이티드 어닐링 솔버** + **`jszip` (`.hwpx`)** | 오프라인 단독 배정 지원 + 교감·교장 결재용 **반 편성 결과·균형 검증 보고서 `.hwpx`** 생성 |
| **테스트** | **Vitest** + **Playwright** | 동명이인 자동 검출, Zero-PII 단언, 정원 감축·분리·분산 검산, HWPX 빌더 검증 |

---

## 3. `gemini-3.5-flash-lite` 2단계 제약 파싱 & 다목적 최적화 파이프라인

> [!IMPORTANT]
> **대규모(100~300명) 학년 반 편성 최적화 핵심 설계**
> 1. **목적 함수(Multi-Objective Loss) 명시화**: Stage 2의 `code_execution` Python 알고리즘이 단순 무작위 배정이 아니라 다음 수학적 목적 함수를 최소화하도록 지시합니다.
>    $$\mathcal{L} = W_{\text{gender}}\,\sigma^2_{\text{남녀비}} + W_{\text{acad}}\,\sigma^2_{\text{학력평균}} + W_{\text{behav}}\,\sigma^2_{\text{생활지도합}} + W_{\text{lead}}\,\sigma^2_{\text{리더수}} + W_{\text{prev}}\,\sigma^2_{\text{이전반편중}} + W_{\text{friend}}\,\text{Penalty}_{\text{친구미유지}}$$
>    * 단, 모든 **Hard 제약**(동명이인 분리, 쌍둥이 분리, 지정 분리 페어, 특수교육 배치 반 정원 감축 준수, 반별 최대 정원 초과 금지)은 `assert violations == 0`을 반드시 통과한 해만 반환합니다.
> 2. **전략별 3종 후보안 동시 비교**: 가중치 조합을 달리해 **안 A(전 지표 균형 최우선)**, **안 B(생활지도·지원 균등 강화)**, **안 C(이전 반 친구 적응 유지 강화)** 3가지를 한 번에 제시해 학년 협의회에서 데이터 기반으로 선택합니다.
> 3. **구형 파라미터 제거**: `temperature`, `top_p`, `top_k`를 제거하고 `generation_config.thinking_level`만 단계별로 제어합니다.

### 3.1. 단계별 API 호출 시퀀스

```mermaid
sequenceDiagram
    autonumber
    actor Lead as 학년부장·담임 협의회
    participant App as class-balance 앱 (Zero-PII)
    participant S1 as Stage 1: 편성 원칙 파싱<br/>(minimal + JSON)
    participant S2 as Stage 2: Python 다목적 최적화<br/>(code_execution + medium/high)

    Lead->>App: 학년 기초자료 CSV(240명) 업로드 + 목표 학급 수(8개 반) + 자연어 원칙 입력
    App->>App: 로컬 실명 분리(S001~S240) + 동명이인 자동 검출(HOMONYM_01~) + 추상 가중치화
    App->>S1: 익명화된 편성 원칙 텍스트 전달 → 구조화 Hard/Soft 제약 JSON 추출
    S1-->>App: 제약 규칙 및 가중치 프리셋 JSON
    App-->>Lead: 추출된 제약 요약표 표시 (교사 확인·가중치 슬라이더 조정)
    Lead->>App: [⚖️ 균형 반 편성 실행] 클릭
    App->>S2: 익명 학생 벡터 240건 + 확정 제약 JSON + code_execution (Python 최적화)
    S2-->>App: 위반 0건 후보안 A/B/C JSON (불가 시 모순 제약 및 정원 조정안 진단)
    App->>App: balanceVerifier.ts 100% 결정론적 재검산 (분산·제약 0건 확인)
    App-->>Lead: 8개 반 균형 비교 대시보드 + 드래그 수동 맞교환 + 나이스 CSV / 결재용 .hwpx
```

### 3.2. 핵심 Interactions API 요청 코드 스니펫

```typescript
// Stage 1: 학년 편성 원칙 자연어 → 구조화 제약 JSON (thinking_level: minimal)
const stage1Response = await ai.interactions.create({
  model: "gemini-3.5-flash-lite",
  input: `총 학생 수: ${students.length}명 / 목표 신설 학급 수: ${targetClassCount}개 반 (1반~${targetClassCount}반)
로컬 자동 검출 동명이인 그룹 수: ${homonymGroups.length}개
아래 학년 부장의 자연어 반 편성 원칙을 구조화 JSON으로 변환해줘.
지원 제약 유형:
- SEPARATE_HOMONYMS (동명이인 전원 다른 반 배치)
- SEPARATE_PAIRS (쌍둥이·갈등 지정 쌍 다른 반 배치)
- REDUCE_CAP_FOR_SUPPORT (supportTier >= 2 학생 배치 반 정원 1~2명 감축)
- MAX_PER_CLASS (특정 속성 학생 반당 최대 인원 제한)
- MIN_PREV_CLASSMATES (이전 반 친구 최소 k명 이상 같은 반 유지)
- BALANCE_WEIGHTS (성비·학력·생활지도·리더 분산 최소화 가중치)

편성 원칙(익명화 완료):
"${anonymizedPolicyText}"`,
  response_format: {
    type: "text",
    mime_type: "application/json",
    schema: gradePolicyJsonSchema,
  },
  generation_config: { thinking_level: "minimal" },
});
```

```typescript
// Stage 2: Python Code Execution 다목적 균형 최적화 3종 후보안 생성
const stage2Response = await ai.interactions.create({
  model: "gemini-3.5-flash-lite",
  input: `반드시 Python code_execution으로 계층적 초기 배정 + 다중 재시작 지역 탐색(Simulated Annealing / Swap Search) 알고리즘을 실행해,
모든 HARD 제약 위반이 정확히 0건이면서 반별 성비·학력평균·생활지도 가중치 합·리더 수의 분산을 최소화하는 3가지 후보안(balanced, behaviorFirst, friendFirst)을 생성해줘.
실행 코드 내에서 모든 HARD 제약 assert 검사와 반별 통계 요약을 직접 계산해 JSON으로 반환해줘.
만약 동명이인 그룹 크기 > 학급 수 등 수학적 모순으로 해가 불가하면 feasible: false와 정확한 충돌 원인을 보고해줘.

입력 데이터(익명 학생 벡터 & 제약):
${JSON.stringify({ targetClassCount, anonymizedStudents, hardConstraints, softWeights })}`,
  tools: [{ type: "code_execution" }],
  response_format: {
    type: "text",
    mime_type: "application/json",
    schema: classBalanceSolutionsJsonSchema,
  },
  generation_config: {
    thinking_level: config.deepOptimization ? "high" : "medium",
  },
});
```

---

## 4. 핵심 데이터 모델 및 결정론적 검증기 (`balanceVerifier.ts`)

| 데이터 모델 | 주요 필드 | 역할 |
| :--- | :--- | :--- |
| **`AnonymizedStudent`** | `anonId`(`S001`), `prevClass`, `gender`(`M`\|`F`), `academicScore`, `behaviorWeight`(`0~3`), `supportTier`(`0~2`), `leadFlag`, `homonymGroupId?`, `separateWith[]`, `keepWith[]` | API 및 로컬 솔버 입력용 무식별 벡터 |
| **`ClassBalanceStats`** | `classNo`, `totalCount`, `effectiveCapacity`, `maleCount`, `femaleCount`, `academicMean`, `academicStd`, `behaviorSum`, `supportCount`, `leaderCount`, `prevClassSpread` | 반별 균형 지표 비교표 & 차트 데이터 |
| **`GradeAssignmentPlan`** | `planId`, `strategyLabel`, `classAssignments: Record<classNo, anonId[]>`, `hardViolations[]`, `globalBalanceScore`(`0~100`) | 후보안 A/B/C 및 협의회 수정 상태 |
| **`LocalGradeRoster`** | `Record<anonId, { name, prevClass, prevNo }>` | **오직 브라우저 메모리(`localStorage` 선택)**에만 보관, API 전송 금지 |

---

## 5. 출력 엔진 설계 (나이스 진급용 CSV & 결재용 반 편성 보고서 `.hwpx`)

* **나이스 진급 작업용 CSV (`promotionCsvExporter.ts`)**: 확정된 `S001~S300` 배정 결과를 브라우저 로컬 `LocalGradeRoster`와 재결합해 `신설 반 | 가번호(가나다순 자동 정렬) | 성명 | 성별 | 이전 반·번호` 형식의 UTF-8 BOM CSV로 내려받습니다.
* **교감·교장 결재용 학년말 반 편성 결과 및 균형 검증 보고서 `.hwpx` (`balanceReportHwpxBuilder.ts`)**:
  * `JSZip` + `mimetype` 무압축(`STORE`) 최우선 기록, A4 공문 여백, XML 엔티티 이스케이프 준수.
  * ① 반 편성 기본 원칙 및 제약 충족 검증 요약(동명이인·분리·정원 감축 **위반 0건** 확인 표), ② **신설 반별 균형 통계 비교표(`<hp:tbl>`: 정원·성비·학력 평균·생활지도 지수·리더 수·반 간 표준편차)**, ③ 페이지 나누기 후 신설 반별 가나다순 명렬표 수록.

---

## 6. UI/UX 화면 구성 명세 및 프로젝트 디렉토리 구조 (`class-balance/`)

### 화면 레이아웃
* **상단 요약 & 모드 바**: `[🔌 오프라인 로컬 모드]` / `[⚡ Gemini AI 최적화 모드]` 전환, 후보안 A/B/C 비교 탭, `[📥 나이스 진급 CSV]` · `[📄 결재용 보고서 .hwpx]`
* **상단 반별 균형 비교 대시보드 (35%)**: 1반~N반 정원·성비·학력 평균·생활지도 합계·리더 수 막대 차트 + 반 간 편차 점수(`균형 지수 97.4 / 100`)
* **하단 학급 칸반 드래그 보드 (65%)**: 각 신설 반을 컬럼 카드로 배치하고 학생 칩(번호 / 로컬 실명 토글, 성별·지원·리더 아이콘)을 드래그해 반 간 맞교환 시 **위반 발생 칩 즉시 빨간 테두리 경고 + 상단 균형 차트 실시간 업데이트**

### 프로젝트 디렉토리 구조

```text
class-balance/
├── index.html
├── package.json                        # react, vite, tailwindcss, @google/genai, zod, papaparse, jszip, idb, lucide-react, vitest
├── vite.config.ts
├── tsconfig.json
└── src/
    ├── main.tsx
    ├── App.tsx
    ├── types/
    │   └── classBalance.ts             # AnonymizedStudent, GradePolicy, ClassBalanceStats, GradeAssignmentPlan
    ├── schemas/
    │   └── balanceSchemas.ts           # Stage 1·2 JSON Schema & Zod 검증기
    ├── services/
    │   ├── privacy/
    │   │   └── gradeAnonymizer.ts      # 실명→S001~S300 분리, 동명이인 자동 검출(HOMONYM_xx), 민감라벨 추상화
    │   ├── solver/
    │   │   ├── balanceVerifier.ts      # Hard 제약 0건 검산 & 반별 분산/표준편차·균형지수 결정론적 계산
    │   │   └── localBalanceSolver.ts   # 오프라인 시뮬레이티드 어닐링 다목적 균형 최적화 폴백 솔버
    │   ├── gemini/
    │   │   ├── geminiClient.ts         # @google/genai 래퍼
    │   │   └── classBalancePipeline.ts # Stage 1 원칙 파싱 → Stage 2 code_execution 3종 후보안 생성
    │   ├── export/
    │   │   ├── promotionCsvExporter.ts # 로컬 실명 재결합 + 신설 반별 가나다순 정렬 UTF-8 BOM CSV
    │   │   ├── balanceReportHwpxBuilder.ts # 결재용 반 편성 결과·균형 검증 보고서 .hwpx 빌더 (mimetype STORE)
    │   │   └── templates/              # containerXml.ts, contentHpf.ts, headerXml.ts, reportSectionXml.ts
    │   └── storage/
    │       └── balanceDb.ts            # IndexedDB 시뮬레이션 스냅샷 보관
    ├── hooks/
    │   └── useClassBalance.ts          # 후보안 비교, 드래그 맞교환, 실시간 재검증, 실행취소(Undo) 훅
    ├── components/
    │   ├── GradeImportPanel.tsx        # CSV 업로드 + 동명이인 검출 리포트 + Zero-PII 확인 게이트
    │   ├── PolicyConfigPanel.tsx       # 자연어 편성 원칙 입력 + 가중치 슬라이더
    │   ├── BalanceMetricsDashboard.tsx # 반별 성비·학력·생활지도 균형 비교 차트
    │   └── ClassKanbanBoard.tsx        # 반 간 드래그 맞교환 보드 + 위반 실시간 하이라이트
    └── __tests__/
        ├── gradeAnonymizer.test.ts     # 동명이인 자동 검출 & API 페이로드 실명 0건 단언 테스트
        ├── balanceVerifier.test.ts     # 정원 감축·분리·동명이인·분산 계산 정확도 테스트
        ├── localBalanceSolver.test.ts  # 200명 8개 반 오프라인 위반 0건 해 생성 테스트
        └── balanceReportHwpxBuilder.test.ts # .hwpx ZIP 구조(mimetype STORE) 및 XML 유효성 테스트
```

---

## 7. 단계별 개발 로드맵 및 검증 체크리스트

```mermaid
flowchart LR
    P1["Phase 1<br/>CSV 파서 · 동명이인 검출 &<br/>Zero-PII 익명화 게이트"] --> P2["Phase 2<br/>결정론적 검증기 &<br/>오프라인 로컬 솔버"]
    P2 --> P3["Phase 3<br/>Stage 1·2 Gemini 원칙파싱 &<br/>code_execution 최적화"]
    P3 --> P4["Phase 4<br/>균형 차트 · 드래그 스왑 &<br/>CSV/결재 보고서 .hwpx"]
    P4 --> P5["Phase 5<br/>Vitest/Playwright 검증 &<br/>배포"]
```

* **자동화 검증 (`npx vitest run` / Playwright)**:
  * `gradeAnonymizer`: 240명 모의 명단 중 동명이인 4쌍을 100% 검출하고 API 전송 JSON에 실명이 단 1건도 없음을 단언 검증.
  * `balanceVerifier`: 특수교육대상자 배치 반 정원 2명 감축 규칙 및 갈등 쌍 분리 위반을 100% 탐지하는지 검증.
  * `balanceReportHwpxBuilder`: `mimetype` 무압축 최우선 기록 및 통계표·명렬표 XML 유효성 검증.
* **수동 실사용 검증**: 210명 7개 반 모의 CSV(동명이인 3쌍, 쌍둥이 2쌍, 갈등 10쌍, 특수교육 3명)를 투입해 ① 후보안 3종 모두 Hard 위반 0건 및 반별 성비·학력 평균 편차가 0.1 이내인지, ② 드래그로 갈등 학생 2명을 같은 반에 넣으면 즉시 경고가 뜨는지, ③ 한컴 한글에서 결재용 `.hwpx` 보고서가 깨짐 없이 열리는지 확인.
