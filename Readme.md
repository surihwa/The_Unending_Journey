# 추억의 일기장 (The Unending Journey)

파이널 판타지 XIV 기반 오리지널 캐릭터 **서리화**를 중심으로 설정과 서사를 정리하는 위키 아카이브입니다. 마크다운(`.md`) 파일을 직접 편집해 관리하며, GitHub Pages로 배포합니다.

이 문서는 사이트의 **내용을 편집하는 사람**을 위한 안내서입니다.

## 한눈에 보는 작업 순서

```bash
python scripts/build.py                       # 1. 문서를 사이트 데이터로 변환
python scripts/encrypt.py                     # 2. 비공개 문서를 고쳤을 때만: 암호화
python -m http.server --bind 127.0.0.1        # 3. http://localhost:8000 에서 확인
git add . && git commit -m "수정 내용"        # 4. 저장
git push                                      # 5. 배포
```

처음이라면 [처음 한 번만 하는 준비](#처음-한-번만-하는-준비)와 [GitHub Pages 배포하기](#github-pages-배포하기)를 먼저 보세요. Windows PowerShell 5.1에서는 `&&`를 쓸 수 없으니 4번을 두 줄로 나눠 실행합니다.

## 어디에 무엇을 쓰나요?

| 쓰고 싶은 내용 | 섹션 | 폴더 |
| :--- | :--- | :--- |
| 한 인물의 프로필, 성격, 말투, 개인 연대기 | 인물 도감 | `content/characters/` |
| 두 명 이상의 관계, 호칭, 감정선 변화 | 인연의 실타래 | `content/relations/` |
| 전체 흐름을 바꾸는 굵직한 사건 | 서리 속의 연대기 | `content/timeline/` |
| 분기점 기반 IF, 다른 세계관 AU | 다른 세계의 책갈피 | `content/au-if/` |
| 비공개 AU/IF | 토토디의 금서고 | `content/secret/au-if/` |
| 비공개 R-19 설정 | 토토디의 금서고 | `content/secret/r19/` |

같은 사건을 여러 문서에 반복해서 쓰지 않습니다.

- **사건의 전체 내용**은 `timeline`에 한 번만 씁니다.
- **인물에게 남은 변화**는 `characters`에 한 줄로 쓰고 `[[사건 제목]]`으로 연결합니다.
- **두 사람 사이의 감정선**은 `relations`에 씁니다.

## 새 문서 추가하기

1. 위 표에서 알맞은 폴더를 고릅니다.
2. 폴더 안에 `.md` 파일을 만듭니다. 파일명은 영문 소문자, 숫자, 하이픈(`-`)으로 짓습니다.
3. 파일 맨 위에 아래 양식을 복사해 넣고 값을 바꿉니다.
4. 양식 아래에 본문을 씁니다. 소제목은 `##`, `###`을 사용합니다.

`members`에는 이름이 아니라 인물 문서의 `id`를 적습니다. 예를 들어 서리화는 `surihwa`입니다.

### 작성 중인 문서 숨기기

모든 문서에 `status`를 적습니다. 이 값은 사이트 화면에 표시되지 않습니다.

| 값 | 뜻 |
| :--- | :--- |
| `active` | 사이트에 나옵니다. |
| `draft` | 작성 중입니다. 목록, 검색, 연결된 문서 어디에도 나오지 않습니다. |

- 값을 바꾼 뒤에는 다시 빌드해야 적용됩니다. 비공개 문서라면 암호화도 다시 합니다.
- 다른 문서에서 `draft` 문서를 연결하면 경고가 나오고, 사이트에는 링크 없이 글자만 보입니다. `members` 등에 적은 `draft` 문서는 표시되지 않습니다.
- **`draft`는 사이트에서만 숨깁니다.** 공개 폴더의 `.md` 파일을 커밋하면 GitHub 저장소에서는 누구나 원본을 볼 수 있습니다. 보이면 안 되는 내용은 완성할 때까지 커밋하지 마세요.

### 인물

파일명 예: `surihwa.md` (`id`와 같게)

```yaml
---
id: surihwa
name: 서리화
category: main
theme_color: "#5B7DB1"
status: active
---
```

`category`는 인물 도감에서 묶일 칸을 정합니다. 아래 순서대로 표시되며, 인물이 없는 칸은 나타나지 않습니다.

| 값 | 화면 표기 |
| :--- | :--- |
| `main` | 주요 인물 |
| `sub` | 주변 인물 |
| `external` | 외부 인연 |

`theme_color`는 `#`이 주석으로 처리되지 않도록 반드시 따옴표로 감쌉니다.

### 관계

파일명 예: `surihwa-ystola.md` (`id`와 같게)

```yaml
---
id: surihwa-ystola
title: 서리화 & 야슈톨라
members: [surihwa, ystola]
type: pair
status: active
---
```

- `type`: 두 명이면 `pair`, 세 명 이상이면 `group`

### 사건

파일명 예: `01-first-meeting.md` (앞 숫자를 `order`와 맞춤)

```yaml
---
order: 1
era: 신생
title: 첫 만남
members: [surihwa, ystola]
status: active
---
```

### AU/IF

파일명 예: `if-first-meeting.md`

```yaml
---
type: if
title: 만나지 않았다면
branch_from: 01-first-meeting
members: [surihwa, ystola]
status: active
---
```

- `type`: 분기점에서 갈라진 이야기는 `if`, 다른 세계관은 `au`
- `branch_from`: `if`일 때만 쓰며, 갈라져 나온 사건의 파일명을 `.md` 없이 적습니다.

### 비공개 AU/IF

파일명 예: `secret-au-01.md` (`id`와 같게)

```yaml
---
id: secret-au-01
category: au-if
type: au
title: 문서 제목
members: [surihwa, ystola]
status: active
---
```

`type: if`라면 `branch_from`도 추가합니다.

### 비공개 R-19

파일명 예: `secret-r19-01.md` (`id`와 같게)

```yaml
---
id: secret-r19-01
category: r19
title: 문서 제목
members: [surihwa, ystola]
linked_public: surihwa-ystola
status: active
---
```

`linked_public`은 연결할 공개 관계 문서의 `id`이며, 필요할 때만 씁니다.

## 본문 작성법

### 다른 문서로 연결하기

인물 이름, 문서 제목 또는 `id`를 대괄호 두 개로 감쌉니다. 문서의 `name`, `title`, `id` 중 하나와 글자가 같아야 합니다. 사건과 AU/IF의 `id`는 `.md`를 뺀 파일명입니다.

비공개 문서에서는 공개 문서를 연결할 수 있지만, 공개 문서에서는 비공개 문서를 연결할 수 없습니다. 연결하면 빌드가 중단됩니다.

```markdown
[[서리화]]는 [[첫 만남]] 이후 달라졌다.
```

인물 문서 하단의 관련 관계·사건·AU/IF 목록은 빌드할 때 자동으로 만들어지므로 직접 쓰지 않습니다.

### 긴 내용 접어 두기

`<summary>` 줄 다음과 `</details>` 줄 앞은 한 줄씩 비웁니다.

```markdown
<details>
<summary>세부 내용</summary>

접어 둘 내용을 여기에 씁니다.

</details>
```

### 이미지 넣기

이미지는 `.webp`로 변환해 `assets/images/`에 넣고, 파일명은 문서 `id`를 기준으로 짓습니다. 예: `surihwa.webp`

이 폴더는 공개되므로 비공개 문서용 이미지는 넣지 마세요.

**인물 대표 이미지**는 인물 문서의 `id`와 같은 이름(`surihwa.webp`)으로 넣기만 하면 프로필 표 위에 나타납니다.

**본문 이미지**는 글과 빈 줄로 떼어 따로 적습니다. 따옴표 안의 글은 이미지 아래 캡션이 되며, 필요 없으면 생략합니다.

```markdown
![설원에 선 서리화](assets/images/surihwa-01.webp "설원에서")
```

2~3장을 나란히 놓으려면 빈 줄 없이 이어 적습니다. 칸에 맞춰 가장자리가 잘려 보일 수 있습니다.

```markdown
![앞모습](assets/images/surihwa-02.webp)
![뒷모습](assets/images/surihwa-03.webp)
```

본문 이미지를 누르면 원본 크기로 열립니다. 참고용 이미지는 [접어 두기](#긴-내용-접어-두기) 안에 넣으세요.

## 비공개 문서 주의사항

- `content/secret/`은 `.gitignore`에 등록되어 GitHub에 올라가지 않습니다. **이 PC에만 있으므로 따로 백업하세요.**
- `git add -f`로 비공개 파일을 강제로 추가하지 마세요. 한 번 올라간 내용은 지워도 기록에 남습니다.
- 공개 문서의 제목, 본문, 파일명에 비공개 내용을 적지 마세요.
- 비공개 문서는 암호화된 `data/secret.enc.json`만 배포됩니다. 이 파일은 누구나 내려받을 수 있으므로 안전성은 비밀번호에 달려 있습니다. 숫자 4자리처럼 짧은 비밀번호는 가볍게 가려 두는 용도이며, 작정하고 모든 조합을 대입하면 금방 풀립니다. 절대 알려지면 안 되는 내용은 올리지 않거나 긴 비밀번호를 쓰세요.
- **비밀번호를 바꿔도 이미 배포한 옛 암호문은 Git 기록에 남아** 옛 비밀번호로 열 수 있습니다. 비밀번호가 새어 나갔다면 그때까지 올린 내용도 노출된 것으로 보세요.
- 비밀번호는 어디에도 저장되지 않아 찾을 수 없습니다. 잊었다면 원본(`content/secret/`)을 새 비밀번호로 다시 암호화하세요.

## 처음 한 번만 하는 준비

Python 3.10 이상이 필요합니다. 저장소 맨 위 폴더에서 필요한 모듈을 설치합니다.

```bash
python -m pip install -r scripts/requirements.txt
```

## 데이터 빌드하기

문서를 고친 뒤에는 저장소 맨 위 폴더에서 빌드합니다.

```bash
python scripts/build.py
```

- `data/archive.json`: 공개 문서 데이터입니다. 문서와 함께 커밋합니다. 직접 고치지 않습니다.
- `data/secret_raw.json`: **암호화되지 않은** 비공개 문서 데이터입니다. GitHub에 올라가지 않으며, 다른 곳에도 올리지 마세요.
- `[경고]`가 나오면 빌드는 되지만 연결되지 않은 링크 등이 있다는 뜻입니다.
- `[오류]`가 나오면 파일을 쓰지 않습니다. 안내된 문서를 고친 뒤 다시 빌드하세요.

## 비공개 문서 암호화하기

비공개 문서를 고쳤다면 빌드한 다음 암호화합니다. 이 단계를 빼먹으면 사이트에는 이전 내용이 그대로 남습니다.

```bash
python scripts/encrypt.py
```

- 사이트에서 입력할 비밀번호를 두 번 묻습니다. 길이 제한은 없으며, 입력하는 글자는 화면에 보이지 않습니다.
- 실행할 때마다 그때 입력한 비밀번호가 새 비밀번호가 됩니다. 그대로 유지하려면 같은 비밀번호를 입력하세요.
- 결과물인 `data/secret.enc.json`은 커밋합니다.
- 다시 암호화해 배포하면 이미 열어 둔 탭도 새로고침할 때 비밀번호를 다시 묻습니다.

## 로컬에서 사이트 확인하기

빌드한 뒤 저장소 맨 위 폴더에서 실행합니다.

```bash
python -m http.server --bind 127.0.0.1
```

브라우저에서 <http://localhost:8000>을 엽니다. 문서를 고쳤다면 다시 빌드하고 새로고침하세요. 끝낼 때는 `Ctrl+C`를 누릅니다. `index.html`을 직접 더블클릭해서 열면 데이터를 불러올 수 없습니다.

배포하기 전에 확인할 것:

- 고친 문서가 제대로 보이는지
- 왼쪽 메뉴의 `토토디의 금서고`를 눌렀을 때 비밀번호 입력 화면이 나오는지
- 비밀번호를 입력하면 `AU/IF`, `R-19` 탭이 열리는지

## GitHub Pages 배포하기

### 처음 배포할 때

1. 빌드하고, 비공개 문서가 있다면 암호화까지 마칩니다.
2. 올라갈 파일을 확인합니다.

   ```bash
   git add .
   git status
   ```

   목록에 `content/secret/`, `data/secret_raw.json`, `Memo/`가 **없어야** 합니다. 보이면 커밋하지 말고 `.gitignore`를 확인하세요.
3. 커밋하고 올립니다.

   ```bash
   git commit -m "사이트 첫 배포"
   git push origin main
   ```
4. GitHub 저장소에서 **Settings → Pages**로 들어갑니다.
5. **Source**는 `Deploy from a branch`, **Branch**는 `main`과 `/ (root)`를 고르고 **Save**를 누릅니다.
6. 몇 분 뒤 같은 화면에 표시되는 사이트 주소로 접속합니다. 진행 상황은 저장소의 **Actions** 탭에서 볼 수 있습니다.

GitHub 무료 요금제에서는 저장소가 Public이어야 Pages를 쓸 수 있습니다.

### 내용을 고친 뒤 다시 배포할 때

빌드(필요하면 암호화)하고 커밋한 뒤 `git push`하면 자동으로 다시 배포됩니다.

```bash
git add .
git status
git commit -m "서리화 프로필 수정"
git push
```

바뀐 내용이 바로 보이지 않으면 몇 분 기다린 뒤 새로고침하세요.
