"""content/의 마크다운을 정적 사이트용 JSON으로 변환한다.

    pip install -r scripts/requirements.txt
    python scripts/build.py

출력
    data/archive.json     공개 데이터
    data/secret_raw.json  비공개 원본. 암호화 전 임시 파일이며 .gitignore 대상이다.

공개 데이터는 공개 문서만으로 만든다. 비공개 문서는 공개 문서의 역참조에도
나타나지 않으며, 공개 문서에서 비공개 문서로 이어지는 링크나 표시가 있으면
빌드를 중단한다. 비공개 문서는 공개 문서를 링크할 수 있다.
status가 draft인 문서는 어느 쪽 데이터에도 넣지 않는다.
오류가 하나라도 있으면 어떤 파일도 쓰지 않는다.
"""

import json
import re
import sys
import unicodedata
import xml.etree.ElementTree as etree
from pathlib import Path

try:
    import markdown
    import yaml
    from markdown.extensions import Extension
    from markdown.extensions.toc import TocExtension, slugify_unicode
    from markdown.inlinepatterns import InlineProcessor
    from markdown.preprocessors import Preprocessor
except ModuleNotFoundError as exc:
    sys.exit(f"{exc.name} 모듈이 없습니다. 먼저 실행하세요: "
             "python -m pip install -r scripts/requirements.txt")

ROOT = Path(__file__).resolve().parent.parent
CONTENT = ROOT / "content"
ORDER_PATH = CONTENT / "order.yaml"  # 섹션별 문서 순서
COLORS_PATH = CONTENT / "colors.yaml"  # 인물 id → 테마색 코드와 색상명
ARCHIVE_PATH = ROOT / "data" / "archive.json"
SECRET_PATH = ROOT / "data" / "secret_raw.json"

PUBLIC_SECTIONS = ("characters", "relations", "timeline", "au-if")
SECRET_SECTIONS = ("secret/au-if", "secret/r19")

REQUIRED = {
    "characters": ("id", "name", "category"),
    "relations": ("id", "title", "members", "type"),
    "timeline": ("era", "title", "members"),
    "au-if": ("type", "title", "members"),
    "secret/au-if": ("id", "category", "type", "title", "members"),
    "secret/r19": ("id", "category", "title", "members"),
}
STATUSES = ("active", "draft")  # active만 사이트에 나온다. 모든 문서의 필수 필드다.
CHARACTER_CATEGORIES = ("main", "sub", "external")  # 인물 도감의 표시 순서
ERAS = (  # 연대기의 시간대. 적힌 순서대로 모두 표시하며, 화면에는 archive.json으로 전달한다.
    "고대",
    "신생 이전",
    "신생 에오르제아",
    "창천의 이슈가르드",
    "홍련의 해방자",
    "칠흑의 반역자",
    "효월의 종언",
    "황금의 유산",
    "백은의 탐구자",
)
ALLOWED = {
    "characters": {"category": CHARACTER_CATEGORIES},
    "relations": {"type": ("pair", "group")},
    "timeline": {"era": ERAS},
    "au-if": {"type": ("if", "au")},
    "secret/au-if": {"type": ("if", "au"), "category": ("au-if",)},
    "secret/r19": {"category": ("r19",)},
}

FRONTMATTER = re.compile(r"\A---[ \t]*\n(.*?)^---[ \t]*(?:\n|\Z)(.*)\Z", re.S | re.M)
THEME_COLOR = re.compile(r"(#[0-9A-Fa-f]{6})(?:\s+(\S.*?))?\s*")  # 코드와 색상명
SECRET_HREF = re.compile(r"""href\s*=\s*["']?[^"'\s>]*#/?secret\b""", re.I)
WIKILINK = r"\[\[([^\[\]\n]+)\]\]"

ORDERED_SECTIONS = ("characters", "relations", "timeline")

errors = []
warnings = []
orders = {s: {} for s in ORDERED_SECTIONS}  # 섹션 → {id: 순서}. load_orders()가 채운다.
colors = {}  # 인물 id → (코드, 색상명). load_colors()가 채운다.


# --- 읽기와 검증 ---------------------------------------------------------

def read_settings(path, example):
    """여러 문서의 값을 한곳에서 관리하는 YAML 파일을 읽는다."""
    file = path.relative_to(ROOT).as_posix()
    try:
        data = yaml.safe_load(path.read_text(encoding="utf-8-sig"))
    except FileNotFoundError:
        errors.append(f"{file}: 파일이 없습니다.")
    except yaml.YAMLError as exc:
        errors.append(f"{file}: 문법 오류: {exc}")
    else:
        if isinstance(data, dict):
            return file, data
        errors.append(f"{file}: {example} 형식이어야 합니다.")
    return file, {}


def load_orders():
    """문서 순서를 한 파일에서 읽는다. 위에서 아래로 적은 차례가 곧 순서다."""
    file, data = read_settings(ORDER_PATH, "'섹션: 목록'")
    for section, ids in data.items():
        if section not in orders:
            errors.append(f"{file}: '{section}'은 쓸 수 없습니다. {', '.join(ORDERED_SECTIONS)}만 적을 수 있습니다.")
        elif ids is not None and not (isinstance(ids, list) and all(isinstance(i, str) for i in ids)):
            errors.append(f"{file}: {section} 아래에는 '- id'를 한 줄에 하나씩 적어야 합니다.")
        else:
            for number, doc_id in enumerate(ids or [], 1):
                if doc_id in orders[section]:
                    errors.append(f"{file}: {section}에 '{doc_id}'가 두 번 있습니다.")
                orders[section][doc_id] = number


def check_unused_orders(docs):
    for section, order in orders.items():
        ids = {d["id"] for d in docs if d["section"] == section}
        for doc_id in order:
            if doc_id not in ids:
                warnings.append(f"{ORDER_PATH.relative_to(ROOT).as_posix()}: {section}의 '{doc_id}'에 해당하는 문서가 없습니다.")


def load_colors():
    """인물 테마색을 한 파일에서 읽는다. 인물 문서에는 색을 적지 않는다."""
    file, data = read_settings(COLORS_PATH, "'id: \"#RRGGBB 색상명\"'")
    for cid, color in data.items():
        match = THEME_COLOR.fullmatch(color) if isinstance(color, str) else None
        colors[cid] = match.groups() if match else (None, None)
        if not match and color is not None:  # 값을 비워 두면 색이 없는 인물이다.
            errors.append(f"{file}: '{cid}' 값은 \"#RRGGBB 색상명\" 형식이어야 합니다. 따옴표로 감쌌는지 확인하세요.")


def check_unused_colors(characters):
    for cid in colors.keys() - {d["id"] for d in characters}:
        warnings.append(f"{COLORS_PATH.relative_to(ROOT).as_posix()}: '{cid}'에 해당하는 인물 문서가 없습니다.")


def load_section(section, drafts):
    """공개할 문서를 돌려주고, 작성 중인 문서는 drafts에 모은다."""
    docs = []
    for path in sorted((CONTENT / section).glob("*.md")):
        doc = load_doc(path, section)
        if doc:
            (drafts if doc["meta"]["status"] == "draft" else docs).append(doc)
    if section == "characters":
        docs.sort(key=lambda d: group_key(d, CHARACTER_CATEGORIES, "category"))
    if section == "relations":
        docs.sort(key=order_key)
    if section == "timeline":
        docs.sort(key=lambda d: group_key(d, ERAS, "era"))
    return docs


def order_key(doc):
    """order.yaml에 적힌 순서대로 둔다. 적히지 않은 문서는 뒤에 id 순으로 온다."""
    order = doc["meta"].get("order")
    return order is None, order or 0, doc["id"]


def group_key(doc, groups, field):
    """분류·시간대 순서대로, 그 안에서는 order.yaml 순서대로 둔다."""
    return groups.index(doc["meta"][field]), *order_key(doc)


def load_doc(path, section):
    file = path.relative_to(ROOT).as_posix()
    # utf-8-sig: 메모장 등이 붙이는 BOM을 허용한다.
    match = FRONTMATTER.match(path.read_text(encoding="utf-8-sig"))
    if not match:
        errors.append(f"{file}: 맨 위에 ---로 감싼 Frontmatter가 없습니다.")
        return None
    try:
        meta = yaml.safe_load(match[1])
    except yaml.YAMLError as exc:
        errors.append(f"{file}: Frontmatter 문법 오류: {exc}")
        return None
    if not isinstance(meta, dict):
        errors.append(f"{file}: Frontmatter는 '필드: 값' 형식이어야 합니다.")
        return None

    problems = validate(meta, section)
    if section == "characters":
        if "theme_color" in meta:
            problems.append("'theme_color'는 인물 문서에 쓰지 않습니다. 줄을 지우고 content/colors.yaml에 적으세요.")
        else:  # 색이 없으면 필드를 넣지 않는다. 화면이 기본 회색을 쓴다.
            color, name = colors.get(meta.get("id"), (None, None))
            if color:
                meta["theme_color"] = color
            if name:
                meta["theme_color_name"] = name
    if meta.get("status") == "draft":
        # 아직 덜 쓴 문서가 빌드를 막지 않도록, 빠진 값이 있어도 알려 주기만 한다.
        warnings.extend(f"{file} (작성 중): {p}" for p in problems)
        return {
            "id": str(meta.get("id") or path.stem),
            "section": section,
            "file": file,
            "title": str(meta.get("name") or meta.get("title") or path.stem),
            "meta": meta,
        }
    if problems:
        errors.extend(f"{file}: {p}" for p in problems)
        return None

    doc_id = meta.get("id", path.stem)
    if doc_id in orders.get(section, {}):
        meta["order"] = orders[section][doc_id]
    return {
        "id": doc_id,  # timeline과 au-if는 파일명이 id다.
        "section": section,
        "file": file,
        "title": meta.get("name") or meta["title"],
        "meta": meta,
        "markdown": match[2].strip(),
    }


def valid_aliases(meta):
    aliases = meta.get("aliases")
    return isinstance(aliases, list) and all(isinstance(a, str) and a.strip() for a in aliases)


def link_problems(links):
    if not isinstance(links, list) or not all(isinstance(item, dict) for item in links):
        return ["'links'는 '- target: id' 형식의 목록이어야 합니다."]
    problems = []
    for number, item in enumerate(links, 1):
        for field in ("target", "label"):
            if not isinstance(item.get(field), str) or not item[field].strip():
                problems.append(f"links {number}번째 항목의 '{field}' 값이 없거나 문자열이 아닙니다.")
        if not isinstance(item.get("note"), (str, type(None))):
            problems.append(f"links {number}번째 항목의 'note' 값은 문자열이어야 합니다. 따옴표로 감싸세요.")
        for field in item.keys() - {"target", "label", "note"}:
            problems.append(f"links {number}번째 항목의 '{field}'는 쓸 수 없는 필드입니다.")
    return problems


def validate(meta, section):
    problems = []
    for field in (*REQUIRED[section], "status"):
        if meta.get(field) in (None, "", []):
            problems.append(f"'{field}' 값이 없습니다.")
    for field in ("id", "name", "title", "branch_from", "linked_public", "when", "summary"):
        if meta.get(field) is not None and not isinstance(meta[field], str):
            problems.append(f"'{field}' 값은 문자열이어야 합니다. 따옴표로 감싸세요.")
    for field, allowed in {**ALLOWED.get(section, {}), "status": STATUSES}.items():
        if meta.get(field) is not None and meta[field] not in allowed:
            problems.append(f"'{field}' 값은 {' 또는 '.join(allowed)}여야 합니다.")
    members = meta.get("members")
    if members and not (isinstance(members, list) and all(isinstance(m, str) for m in members)):
        problems.append("'members'는 [id, id] 형식의 목록이어야 합니다.")
    if "order" in meta:
        problems.append("'order'는 문서에 쓰지 않습니다. 줄을 지우고 content/order.yaml에서 순서를 정하세요.")
    if section == "timeline" and not isinstance(meta.get("major"), (bool, type(None))):
        problems.append("'major' 값은 true 또는 false여야 합니다.")
    if section in PUBLIC_SECTIONS and "secret_exists" in meta:
        problems.append("'secret_exists'는 더 이상 쓰지 않습니다. 공개 문서에는 비공개 문서가 있다는 표시를 남기지 않으니 줄을 지우세요.")
    if "aliases" in meta:
        if section != "characters":
            problems.append("'aliases'는 인물 문서에만 쓸 수 있습니다.")
        elif not valid_aliases(meta):
            problems.append("'aliases'는 [별칭, 별칭] 형식의 목록이어야 합니다.")
    if meta.get("links") is not None:
        if section != "characters":
            problems.append("'links'는 인물 문서에만 쓸 수 있습니다.")
        else:
            problems.extend(link_problems(meta["links"]))
    return problems


def check_references(public, secret, drafts):
    """id 중복과 다른 문서를 가리키는 Frontmatter 필드를 검사한다.

    작성 중인 문서를 가리키는 값은 경고하고 출력에서 뺀다.
    """
    seen = {}
    for doc in public + secret:
        if doc["id"] in seen:
            errors.append(f"{doc['file']}: id '{doc['id']}'가 {seen[doc['id']]}와 중복됩니다.")
        seen.setdefault(doc["id"], doc["file"])

    ids = {s: {d["id"] for d in public if d["section"] == s} for s in PUBLIC_SECTIONS}
    public_ids = set().union(*ids.values())
    draft_ids = {s: {d["id"] for d in drafts if d["section"] == s} for s in PUBLIC_SECTIONS}
    all_draft_ids = set().union(*draft_ids.values())

    def is_draft(doc, field, target, known, known_drafts):
        if target in known or target not in known_drafts:
            return False
        warnings.append(f"{doc['file']}: {field}의 '{target}'는 작성 중인 문서라서 표시하지 않습니다.")
        return True

    for doc in public + secret:
        meta = doc["meta"]
        if "members" in meta:
            meta["members"] = [m for m in meta["members"] or []
                               if not is_draft(doc, "members", m, ids["characters"], draft_ids["characters"])]
        if meta.get("links"):
            meta["links"] = [item for item in meta["links"]
                             if not is_draft(doc, "links", item["target"], ids["characters"], draft_ids["characters"])]
            for item in meta["links"]:
                if item["target"] == doc["id"]:
                    errors.append(f"{doc['file']}: links의 target에 자기 자신을 적을 수 없습니다.")
                elif item["target"] not in ids["characters"]:
                    errors.append(f"{doc['file']}: links의 '{item['target']}'에 해당하는 인물 문서가 없습니다.")
        if is_draft(doc, "branch_from", meta.get("branch_from"), ids["timeline"], draft_ids["timeline"]):
            del meta["branch_from"]
        if is_draft(doc, "linked_public", meta.get("linked_public"), public_ids, all_draft_ids):
            del meta["linked_public"]
        for member in meta.get("members") or []:
            if member not in ids["characters"]:
                errors.append(f"{doc['file']}: members의 '{member}'에 해당하는 인물 문서가 없습니다.")
        branch = meta.get("branch_from")
        if branch and branch not in ids["timeline"]:
            errors.append(f"{doc['file']}: branch_from '{branch}'에 해당하는 사건 문서가 없습니다.")
        linked = meta.get("linked_public")
        if linked and linked not in public_ids:
            errors.append(f"{doc['file']}: linked_public '{linked}'에 해당하는 공개 문서가 없습니다.")


def check_unread_files(docs_dirs):
    for path in sorted(CONTENT.rglob("*.md")):
        if path.parent.relative_to(CONTENT).as_posix() not in docs_dirs:
            warnings.append(f"{path.relative_to(ROOT).as_posix()}: 섹션 폴더 바로 아래가 아니라서 제외했습니다.")


# --- 위키링크와 본문 변환 ------------------------------------------------

def normalize(text):
    return unicodedata.normalize("NFC", text).strip()


def alias_keys(doc):
    # 작성 중인 문서는 형식이 틀린 채로 들어올 수 있다.
    return {normalize(a) for a in doc["meta"]["aliases"]} if valid_aliases(doc["meta"]) else set()


class LinkIndex:
    """위키링크 대상을 id 또는 이름·제목·별칭으로 찾는다. id가 우선한다."""

    def __init__(self, docs):
        self.by_id = {normalize(d["id"]): d for d in docs}
        self.by_title = {}
        for doc in docs:
            for name in {normalize(doc["title"]), *alias_keys(doc)}:
                self.by_title.setdefault(name, []).append(doc)

    def find(self, target):
        key = normalize(target)
        if key in self.by_id:
            return [self.by_id[key]]
        return self.by_title.get(key, [])


class WikiLinkProcessor(InlineProcessor):
    def __init__(self, md, doc, index, draft_index, secret_index):
        super().__init__(WIKILINK, md)
        self.doc = doc
        self.index = index
        self.draft_index = draft_index
        self.secret_index = secret_index
        self.links = []

    def handleMatch(self, m, data):
        target = m[1].strip()
        found = self.index.find(target)
        file = self.doc["file"]
        if len(found) == 1:
            dest = found[0]
            if dest["id"] != self.doc["id"] and dest["id"] not in self.links:
                self.links.append(dest["id"])
            el = etree.Element("a", {
                "class": "wikilink",
                "href": f"#/{dest['section']}/{dest['id']}",
                "data-id": dest["id"],
                "data-section": dest["section"],
            })
            # 별칭으로 적은 링크는 적은 그대로 보여 준다.
            el.text = target if normalize(target) in alias_keys(dest) else dest["title"]
            return el, m.start(0), m.end(0)

        if found:
            errors.append(f"{file}: [[{target}]]와 이름이 같은 문서가 여러 개입니다. id로 적으세요: "
                          + ", ".join(d["id"] for d in found))
        elif self.secret_index and self.secret_index.find(target):
            errors.append(f"{file}: 공개 문서에서 비공개 문서 [[{target}]]를 링크했습니다.")
        elif self.draft_index.find(target):
            warnings.append(f"{file}: [[{target}]]는 작성 중인 문서라서 링크하지 않습니다.")
        else:
            warnings.append(f"{file}: [[{target}]]에 해당하는 문서가 없습니다.")
        el = etree.Element("span", {"class": "wikilink-missing"})
        el.text = target
        return el, m.start(0), m.end(0)


class DetailsPreprocessor(Preprocessor):
    """<details> 안의 마크다운도 변환되도록 md_in_html용 속성을 붙인다."""

    def run(self, lines):
        text = "\n".join(lines)
        text = re.sub(r"^<details(?![^>]*\bmarkdown=)(?=[\s>])", '<details markdown="block"', text, flags=re.M)
        text = re.sub(r"^<summary(?![^>]*\bmarkdown=)(?=[\s>])", '<summary markdown="span"', text, flags=re.M)
        return text.split("\n")


class ArchiveExtension(Extension):
    def __init__(self, doc, index, draft_index, secret_index):
        super().__init__()
        self.args = (doc, index, draft_index, secret_index)

    def extendMarkdown(self, md):
        self.wikilinks = WikiLinkProcessor(md, *self.args)
        # 인라인 코드(190)보다 늦고 일반 링크(160)보다 먼저 처리한다.
        md.inlinePatterns.register(self.wikilinks, "wikilink", 175)
        # 코드 블록(25)보다 늦고 HTML 블록(20)보다 먼저 처리한다.
        md.preprocessors.register(DetailsPreprocessor(md), "details", 22)


def render(doc, index, draft_index, secret_index=None):
    extension = ArchiveExtension(doc, index, draft_index, secret_index)
    md = markdown.Markdown(extensions=[
        "tables", "fenced_code", "md_in_html",
        "nl2br",  # 문단 안의 줄바꿈을 적은 그대로 보여 준다.
        TocExtension(slugify=slugify_unicode, toc_depth="2-3"),
        extension,
    ])
    doc["html"] = md.convert(doc["markdown"])
    if secret_index is not None and SECRET_HREF.search(doc["html"]):
        errors.append(f"{doc['file']}: 공개 문서에서 비공개 주소(#/secret)로 링크했습니다.")
    doc["toc"] = flatten_toc(md.toc_tokens)
    doc["links"] = extension.wikilinks.links


def flatten_toc(tokens):
    flat = []
    for token in tokens:
        flat.append({"level": token["level"], "id": token["id"], "title": token["name"]})
        flat.extend(flatten_toc(token["children"]))
    return flat


# --- 역참조 --------------------------------------------------------------

def add_backlinks(public):
    """인물마다 자신을 참조하는 공개 문서를 모은다.

    사건과 AU/IF는 members 또는 본문 링크로 연결된다. 조합은 members만 소속으로
    보고, 본문에서 언급만 한 관계·인물 문서는 mentions에 따로 둔다.
    """
    for character in public:
        if character["section"] != "characters":
            continue
        cid = character["id"]
        backlinks = {"relations": [], "timeline": [], "au-if": [], "mentions": []}
        for doc in public:
            section = doc["section"]
            is_member = cid in (doc["meta"].get("members") or [])
            if not is_member and cid not in doc["links"]:
                continue
            group = section if is_member or section in ("timeline", "au-if") else "mentions"
            backlinks[group].append({"id": doc["id"], "section": section, "title": doc["title"]})
        character["backlinks"] = backlinks


# --- 출력 ----------------------------------------------------------------

def write_json(path, docs, sections, **extra):
    data = {**extra, "sections": {s: [d for d in docs if d["section"] == s] for s in sections}}
    text = json.dumps(data, ensure_ascii=False, indent=2, default=str)
    path.parent.mkdir(exist_ok=True)
    path.write_text(text + "\n", encoding="utf-8", newline="\n")
    print(f"{path.relative_to(ROOT).as_posix()}: 문서 {len(docs)}개")


def main():
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(encoding="utf-8")

    load_orders()
    load_colors()
    public_drafts, secret_drafts = [], []
    public = [d for s in PUBLIC_SECTIONS for d in load_section(s, public_drafts)]
    secret = [d for s in SECRET_SECTIONS for d in load_section(s, secret_drafts)]
    if not errors:  # 읽지 못한 문서가 있으면 그 문서를 가리키는 곳마다 오류가 나므로 건너뛴다.
        check_references(public, secret, public_drafts)
        check_unused_orders(public + public_drafts)
        check_unused_colors([d for d in public + public_drafts if d["section"] == "characters"])
    check_unread_files(PUBLIC_SECTIONS + SECRET_SECTIONS)

    if not errors:
        # 작성 중이더라도 비공개 문서는 공개 문서에서 링크할 수 없다.
        public_index, secret_index = LinkIndex(public), LinkIndex(secret + secret_drafts)
        draft_index = LinkIndex(public_drafts)
        for doc in public:
            render(doc, public_index, draft_index, secret_index)
        all_index = LinkIndex(public + secret)
        all_draft_index = LinkIndex(public_drafts + secret_drafts)
        for doc in secret:
            render(doc, all_index, all_draft_index)
        add_backlinks(public)

    for message in dict.fromkeys(warnings):
        print(f"[경고] {message}", file=sys.stderr)
    if errors:
        for message in dict.fromkeys(errors):
            print(f"[오류] {message}", file=sys.stderr)
        sys.exit("빌드를 중단했습니다. 파일을 쓰지 않았습니다.")

    write_json(ARCHIVE_PATH, public, PUBLIC_SECTIONS, eras=ERAS)
    write_json(SECRET_PATH, secret, SECRET_SECTIONS)
    for doc in public_drafts + secret_drafts:
        print(f"작성 중이라 제외: {doc['file']}")


if __name__ == "__main__":
    main()
