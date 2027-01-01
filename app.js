"use strict";

// 주소 형식: #/섹션 · #/섹션/문서id · #/섹션/문서id/소제목id
// 비공개 문서는 섹션이 secret/au-if, secret/r19라서 #/secret/r19/문서id가 된다.
// data/archive.json을 한 번만 불러온 뒤 메모리에서 바로 그린다.

const SITE = "추억의 일기장";
const SECTIONS = [
  { key: "characters", label: "인물 도감", sub: "캐릭터" },
  { key: "relations", label: "인연의 실타래", sub: "관계" },
  { key: "timeline", label: "서리 속의 연대기", sub: "사건" },
  { key: "au-if", label: "다른 세계의 책갈피", sub: "AU/IF" },
  { key: "secret", label: "토토디의 금서고 🔒", sub: "비공개" },
];
const SECRET_TABS = [
  { key: "secret/au-if", label: "AU/IF" },
  { key: "secret/r19", label: "R-19" },
];
const SECRET_URL = "data/secret.enc.json";
const SESSION_KEY = "unending-journey-secret";
const BACKLINKS = [
  { key: "relations", label: "속한 조합" },
  { key: "timeline", label: "관련 사건", sub: "서리 속의 연대기" },
  { key: "au-if", label: "관련 AU/IF", sub: "다른 세계의 책갈피" },
  { key: "mentions", label: "언급한 문서" },
];
const CATEGORIES = [ // 인물 도감의 세부 분류 (표시 순서)
  { key: "main", label: "주요 인물" },
  { key: "sub", label: "주변 인물" },
  { key: "external", label: "외부 인연" },
];
const DEFAULT_COLOR = "#999999"; // 테마색이 없는 인물의 도트·바 색. 프로필의 대표색은 비워 둔다.
const NEUTRAL = "#000000"; // 테마색이 없는 문서의 바 색

const $ = (id) => document.getElementById(id);
const docs = new Map(); // id → 문서
const sections = {}; // 섹션 → 문서 목록
let eras = []; // 연대기의 시간대 (표시 순서)
const SHOW_GRAPH = false; // 관계도(graph.js)는 미완성이라 숨겨 둔다. true로 바꾸면 보기 전환 토글이 나온다.
let relationsAsGraph = false; // 인연의 실타래를 관계도로 보는지 여부. 다른 문서에 다녀와도 유지한다.
let majorOnly = false; // 연대기에서 주요 사건만 보는지 여부. 다른 문서에 다녀와도 유지한다.
let current = null; // 현재 그려진 경로
let secretState = "locked"; // locked → opening → open

// --- 도우미 ---------------------------------------------------------------

function h(tag, props, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(props || {})) {
    if (value === undefined || value === false) continue;
    if (key in el) el[key] = value;
    else el.setAttribute(key, value);
  }
  el.append(...children.flat(Infinity).filter((c) => c !== null && c !== undefined));
  return el;
}

const sub = (text) => h("span", { className: "sub" }, text);
const link = (section, id, heading) =>
  "#/" + [...section.split("/"), id, heading].filter(Boolean).map(encodeURIComponent).join("/");
const normalize = (text) => text.normalize("NFC").toLowerCase();

function parseRoute() {
  const parts = location.hash.replace(/^#\/?/, "").split("/").map((part) => {
    try { return decodeURIComponent(part); } catch { return part; }
  });
  const menu = parts.shift() || "characters";
  // 비공개는 주소가 한 단계 깊다. 탭이 없으면 첫 탭을 연다.
  const section = menu === "secret" ? `secret/${parts.shift() || "au-if"}` : menu;
  return { menu, section, id: parts[0] || "", heading: parts[1] || "" };
}

const menuOf = (doc) => SECTIONS.find((s) => s.key === doc.section.split("/")[0]);

function addDocs(newSections) {
  Object.assign(sections, newSections);
  for (const doc of Object.values(newSections).flat()) {
    doc.searchTitle = normalize([doc.title, doc.id, ...(doc.meta.aliases || [])].join(" "));
    doc.searchText = normalize(`${doc.searchTitle} ${doc.meta.summary || ""} ${decodeEntities(doc.html)}`);
    if (!docs.has(doc.id)) docs.set(doc.id, doc);
  }
}

// --- 테마색: 원본 Hex를 배경색·테두리색에만 쓴다 -----------------------------

const colorOf = (character) => character.meta.theme_color || DEFAULT_COLOR;

function colorsOf(doc) {
  if (doc.section === "characters") return [colorOf(doc)];
  if (doc.section === "relations" && doc.meta.members.length) return doc.meta.members.map((id) => colorOf(docs.get(id)));
  return [NEUTRAL];
}

function colorBar(className, colors) {
  const bar = h("span", { className: `bar ${className}`, "aria-hidden": "true" });
  for (const color of colors) {
    const part = h("span");
    part.style.backgroundColor = color;
    bar.append(part);
  }
  return bar;
}

function dot(character) {
  const el = h("span", { className: "dot", "aria-hidden": "true" });
  el.style.backgroundColor = colorOf(character);
  return el;
}

// 암호화한 뒤 공개 문서가 지워졌을 수 있으므로, 없는 문서는 id만 보여 준다.
const refLink = (id) => (docs.has(id) ? docLink(docs.get(id)) : h("span", {}, id));

function docLink(doc) {
  const isCharacter = doc.section === "characters";
  return h("a", { href: link(doc.section, doc.id), className: isCharacter ? "character-link" : "" },
    isCharacter ? dot(doc) : null, doc.title);
}

// --- 사이드바 --------------------------------------------------------------

function navLink(href, colors, isCurrent, ...children) {
  return h("a", { className: "nav-link", href, "aria-current": isCurrent && "page" },
    isCurrent ? colorBar("bar-active", colors) : null, ...children);
}

function renderMenu(route) {
  $("menu").replaceChildren(h("ul", {}, SECTIONS.map((section) => {
    const isOpen = section.key === route.menu;
    const item = navLink(link(section.key), [NEUTRAL], isOpen && !route.id,
      section.label, " ", sub(section.sub));
    item.classList.toggle("open", isOpen);
    const list = isOpen ? sections[route.section] || [] : [];
    return h("li", {}, item, list.length
      ? h("ul", {}, list.map((doc) =>
          h("li", {}, navLink(link(doc.section, doc.id), colorsOf(doc), doc.id === route.id, doc.title))))
      : null);
  })));
}

function search(query) {
  const words = normalize(query).split(/\s+/).filter(Boolean);
  const inTitle = [];
  const inBody = [];
  for (const doc of docs.values()) {
    if (words.every((w) => doc.searchTitle.includes(w))) inTitle.push(doc);
    else if (words.every((w) => doc.searchText.includes(w))) inBody.push(doc);
  }
  return inTitle.concat(inBody);
}

function renderSearch() {
  const query = $("search").value.trim();
  $("menu").hidden = Boolean(query);
  $("search-results").hidden = !query;
  if (!query) return;
  const found = search(query);
  $("search-results").replaceChildren(
    h("p", { className: "muted", role: "status" }, found.length ? `검색 결과 ${found.length}개` : "검색 결과가 없습니다."),
    h("ul", {}, found.map((doc) => h("li", {}, navLink(link(doc.section, doc.id), [], false,
      doc.title, " ", sub(menuOf(doc).sub))))));
}

function closeSidebar() {
  $("search").value = "";
  renderSearch();
  setMenuOpen(false);
}

function setMenuOpen(open) {
  document.body.classList.toggle("menu-open", open);
  $("menu-toggle").setAttribute("aria-expanded", String(open));
  $("menu-toggle").textContent = open ? "닫기" : "메뉴";
}

// --- 본문 ------------------------------------------------------------------

function people(ids) {
  return h("div", { className: "people" }, ids.map(refLink));
}

function infoRows(doc) {
  const { meta } = doc;
  if (doc.section === "characters") {
    const swatch = h("span", { className: "swatch", "aria-hidden": "true" });
    swatch.style.backgroundColor = meta.theme_color;
    return [
      ["이름", meta.name],
      ["분류", CATEGORIES.find((c) => c.key === meta.category).label],
      ["대표색", meta.theme_color && h("span", {}, swatch, ...(meta.theme_color_name
        ? [meta.theme_color_name, " ", sub(meta.theme_color)] : [meta.theme_color]))],
    ];
  }
  if (doc.section === "relations") {
    return [["유형", meta.type === "pair" ? "페어" : "다인 조합"], ["참여 인물", people(meta.members)]];
  }
  if (doc.section === "timeline") {
    return [["시기", String(meta.era)], ...(meta.when ? [["시점", meta.when]] : []), ["등장 인물", people(meta.members)]];
  }
  if (doc.section === "secret/r19") {
    return [
      ["등장 인물", people(meta.members)],
      ...(meta.linked_public ? [["관련 문서", refLink(meta.linked_public)]] : []),
    ];
  }
  return [
    ["유형", meta.type.toUpperCase()],
    ...(meta.branch_from ? [["분기점", refLink(meta.branch_from)]] : []),
    ["등장 인물", people(meta.members)],
  ];
}

function infobox(doc) {
  const box = h("div", { className: "infobox" },
    colorBar("bar-infobox", colorsOf(doc)),
    h("table", {}, h("tbody", {}, infoRows(doc).map(([name, value]) =>
      h("tr", {}, h("th", { scope: "row" }, name), h("td", {}, value))))));
  if (doc.section === "characters") {
    // 대표 이미지는 assets/images/문서id.webp가 있을 때만 보인다.
    const image = h("img", { className: "infobox-image", alt: `${doc.title} 대표 이미지` });
    const src = `assets/images/${encodeURIComponent(doc.id)}.webp`;
    image.onload = () => { if (!image.isConnected) box.firstChild.after(image); };
    if (reserveSize(image, src)) box.firstChild.after(image);
    image.src = src;
  }
  return box;
}

// 한 번 불러온 이미지의 크기를 기억해, 다시 그릴 때 자리를 미리 잡는다.
// 이미지가 늦게 떠도 뒤로 가기의 스크롤 위치가 어긋나지 않는다.
const imageSizes = new Map(); // 주소 → [너비, 높이]

function reserveSize(image, src) {
  const size = imageSizes.get(src);
  if (size) [image.width, image.height] = size;
  image.addEventListener("load", () => {
    imageSizes.set(src, [image.naturalWidth, image.naturalHeight]);
    image.removeAttribute("width");
    image.removeAttribute("height");
  }, { once: true });
  return Boolean(size);
}

// 이미지만 있는 문단을 배치한다. 1장은 본문 폭의 일부, 2장은 2열, 3장 이상은 3열이다.
function layoutImages(el) {
  for (const p of el.querySelectorAll("p")) {
    const images = [...p.children].filter((child) => child.tagName === "IMG");
    const others = [...p.children].some((child) => !["IMG", "BR"].includes(child.tagName));
    if (!images.length || others || p.textContent.trim()) continue;
    const figures = images.map((image) => {
      const caption = image.title; // ![설명](주소 "캡션")
      image.removeAttribute("title");
      reserveSize(image, image.getAttribute("src"));
      const button = h("button", { type: "button", className: "zoom", "aria-label": `${image.alt || caption || "이미지"} 크게 보기` }, image);
      button.addEventListener("click", () => openLightbox(image, caption));
      return h("figure", {}, button, caption ? h("figcaption", {}, caption) : null);
    });
    p.replaceWith(h("div", { className: `images images-${Math.min(images.length, 3)}` }, figures));
  }
}

function openLightbox(image, caption) {
  const dialog = h("dialog", { className: "lightbox", "aria-label": image.alt || caption || "이미지" },
    h("button", { type: "button" }, "닫기"),
    h("img", { src: image.src, alt: image.alt }));
  dialog.addEventListener("click", () => dialog.close());
  dialog.addEventListener("close", () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
}

function body(doc) {
  const el = h("div", { className: "doc-body" });
  el.innerHTML = doc.html;
  for (const a of el.querySelectorAll('a.wikilink[data-section="characters"]')) {
    a.classList.add("character-link");
    if (docs.has(a.dataset.id)) a.prepend(dot(docs.get(a.dataset.id)));
  }
  for (const missing of el.querySelectorAll(".wikilink-missing")) missing.title = "아직 없는 문서";
  // 본문에서 직접 쓴 [글](#소제목) 링크를 주소 형식에 맞춘다.
  for (const a of el.querySelectorAll('a[href^="#"]:not([href^="#/"])')) {
    let heading = a.getAttribute("href").slice(1);
    try { heading = decodeURIComponent(heading); } catch { /* 그대로 사용 */ }
    a.setAttribute("href", link(doc.section, doc.id, heading));
  }
  for (const table of el.querySelectorAll("table")) {
    const wrap = h("div", { className: "table-wrap" });
    table.replaceWith(wrap);
    wrap.append(table);
  }
  layoutImages(el);
  return el;
}

function backlinks(doc) {
  const groups = BACKLINKS.filter(({ key }) => doc.backlinks?.[key].length);
  if (!groups.length) return null;
  return h("section", { className: "backlinks" }, h("h2", {}, "연결된 문서"),
    groups.map(({ key, label, sub: note }) => [
      h("h3", {}, label, note ? sub(note) : null),
      h("ul", { className: "doc-list" }, doc.backlinks[key].map(({ id }) => h("li", {}, docLink(docs.get(id))))),
    ]));
}

function renderDoc(doc) {
  const article = h("article", {},
    doc.section.startsWith("secret/") ? secretTabs(doc.section) : null,
    colorBar("bar-title", colorsOf(doc)),
    h("h1", {}, doc.title),
    infobox(doc), body(doc), backlinks(doc));
  if (doc.section === "characters") article.style.setProperty("--accent", colorOf(doc));
  return article;
}

function renderSection(menu, sectionKey) {
  const heading = [h("h1", {}, menu.label, sub(menu.sub)), menu.key === "secret" ? secretTabs(sectionKey) : null];
  const list = sections[sectionKey];
  if (sectionKey === "timeline") return renderTimelinePage(heading, list);
  if (sectionKey === "relations" && SHOW_GRAPH) return renderRelationsPage(heading, list);
  if (!list.length) return h("article", {}, heading, h("p", { className: "muted" }, "아직 문서가 없습니다."));
  if (sectionKey !== "characters") return h("article", {}, heading, docList(list));
  // 인물은 분류별로 나누며, 문서가 없는 분류는 표시하지 않는다.
  return h("article", {}, heading, CATEGORIES.map(({ key, label }) => {
    const group = list.filter((doc) => doc.meta.category === key);
    return group.length ? h("section", { className: "category" }, h("h2", {}, label), docList(group)) : null;
  }));
}

// 제목 오른쪽에 둘 중 하나를 고르는 토글이 있는 화면. draw(값)이 아래 내용을 그린다.
function togglePage(heading, label, options, initial, draw) {
  const content = h("div");
  const buttons = options.map(([value, text]) => {
    const button = h("button", { type: "button" }, text);
    button.addEventListener("click", () => update(value));
    return [value, button];
  });
  function update(current) {
    for (const [value, button] of buttons) button.setAttribute("aria-pressed", String(value === current));
    content.replaceChildren(...[draw(current)].flat());
  }
  update(initial);
  return h("article", {}, h("div", { className: "page-head" }, heading,
    h("div", { className: "toggle", role: "group", "aria-label": label }, buttons.map(([, button]) => button))), content);
}

function renderTimelinePage(heading, list) {
  return togglePage(heading, "사건 필터", [[false, "전체"], [true, "주요 사건"]], majorOnly, (value) => {
    majorOnly = value;
    return renderTimeline(value ? list.filter((doc) => doc.meta.major) : list);
  });
}

function renderRelationsPage(heading, list) {
  return togglePage(heading, "보기 방식", [[false, "목록 보기"], [true, "관계도 보기"]], relationsAsGraph, (value) => {
    relationsAsGraph = value;
    destroyGraph();
    if (value) return renderGraphView();
    return list.length ? docList(list) : h("p", { className: "muted" }, "아직 문서가 없습니다.");
  });
}

// 시간대마다 순서(content/order.yaml)가 있는 사건은 세로선 위에, 없는 사건은 그 아래 목록에 둔다.
// 사건이 없는 시간대도 표시한다. 사건의 순서는 빌드가 정해 둔 그대로 쓴다.
function renderTimeline(list) {
  const isOrdered = (doc) => Number.isInteger(doc.meta.order);
  return eras.map((era) => {
    const events = list.filter((doc) => doc.meta.era === era);
    const ordered = events.filter(isOrdered);
    const others = events.filter((doc) => !isOrdered(doc));
    return h("section", { className: "era" }, h("h2", {}, era),
      ordered.length ? h("ol", { className: "timeline" }, ordered.map((doc) => h("li", {},
        h("span", { className: "event-when" }, doc.meta.when),
        h("span", { className: `event-node${doc.meta.major ? " major" : ""}`, "aria-hidden": "true" }),
        eventInfo(doc)))) : null,
      others.length ? h("ul", { className: "event-list" }, others.map((doc) => h("li", {}, eventInfo(doc)))) : null);
  });
}

function eventInfo(doc) {
  return h("div", { className: "event-info" }, docLink(doc),
    doc.meta.summary ? h("p", {}, doc.meta.summary) : null,
    memberDots(doc));
}

// 이름 없이 테마색 도트만 나열한다. 마우스를 올리면 이름이 나온다.
function memberDots(doc) {
  const members = doc.meta.members.map((id) => docs.get(id));
  if (!members.length) return null;
  const names = members.map((member) => member.title).join(", ");
  return h("div", { className: "member-dots", role: "img", "aria-label": `인물: ${names}`, title: names }, members.map(dot));
}

function docList(list) {
  return h("ul", { className: "doc-list" }, list.map((doc) => {
    const type = doc.meta.type?.toUpperCase();
    const note = { "au-if": type, "secret/au-if": type }[doc.section];
    return h("li", {}, docLink(doc), doc.section === "relations" ? memberDots(doc) : null, note ? sub(String(note)) : null);
  }));
}

function renderToc(doc) {
  $("toc").replaceChildren(...(doc?.toc.length ? [
    h("p", {}, "목차"),
    h("ul", {}, doc.toc.map((item) => h("li", { className: `level-${item.level}` },
      h("a", { href: link(doc.section, doc.id, item.id) }, decodeEntities(item.title))))),
  ] : []));
}

// 빌드가 만든 목차 제목에는 &amp; 같은 HTML 엔티티가 들어 있다.
function decodeEntities(text) {
  return new DOMParser().parseFromString(text, "text/html").body.textContent;
}

// --- 비공개 문서 -----------------------------------------------------------
// scripts/encrypt.py와 같은 방식(PBKDF2-SHA256 → AES-256-GCM)으로 복호화한다.
// sessionStorage에는 비밀번호 대신 파생된 키를 두며, 탭을 닫으면 사라진다.

const toBytes = (base64) => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
const toBase64 = (bytes) => btoa(String.fromCharCode(...bytes));

class SecretError extends Error {} // 화면에 그대로 보여 줄 수 있는 오류

async function fetchSecret() {
  const response = await fetch(SECRET_URL, { cache: "no-cache" }).catch(() => null);
  if (response?.status === 404) throw new SecretError("아직 등록된 비공개 문서가 없습니다.");
  if (!response?.ok) throw new SecretError("비공개 문서를 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.");
  return response.json();
}

async function deriveKey(password, payload) {
  const material = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(password.normalize("NFC")), "PBKDF2", false, ["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: toBytes(payload.salt), iterations: payload.iterations }, material, 256));
}

async function decryptSecret(payload, keyBytes) {
  const key = await crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, ["decrypt"]);
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: toBytes(payload.iv) }, key, toBytes(payload.ciphertext));
  return JSON.parse(new TextDecoder().decode(plain)).sections;
}

async function unlock(password) {
  if (!globalThis.crypto?.subtle) throw new SecretError("https 또는 localhost 주소에서만 열람할 수 있습니다.");
  const payload = await fetchSecret();
  const key = await deriveKey(password, payload);
  let secretSections;
  try {
    secretSections = await decryptSecret(payload, key);
  } catch {
    throw new SecretError("비밀번호가 맞지 않습니다.");
  }
  try {
    sessionStorage.setItem(SESSION_KEY, JSON.stringify({ salt: payload.salt, key: toBase64(key) }));
  } catch { /* 저장소가 막힌 브라우저에서는 새로고침할 때 다시 묻는다. */ }
  openSecret(secretSections);
}

function readSession() {
  try { return JSON.parse(sessionStorage.getItem(SESSION_KEY)); } catch { return null; }
}

async function restoreSession(session) {
  try {
    const payload = await fetchSecret();
    // 다시 암호화해 배포했다면 salt가 달라지므로 비밀번호를 새로 받는다.
    if (payload.salt !== session.salt) throw new Error("salt changed");
    openSecret(await decryptSecret(payload, toBytes(session.key)));
  } catch (error) {
    if (!(error instanceof SecretError)) sessionStorage.removeItem(SESSION_KEY);
    secretState = "locked";
    if (parseRoute().menu === "secret") render(true);
  }
}

function openSecret(secretSections) {
  addDocs(secretSections);
  secretState = "open";
  if (parseRoute().menu === "secret") render(true);
}

function secretTabs(currentKey) {
  return h("nav", { className: "tabs", "aria-label": "비공개 분류" }, SECRET_TABS.map(({ key, label }) =>
    h("a", { href: link(key), "aria-current": key === currentKey && "page" }, label)));
}

function renderLocked(menu) {
  const heading = h("h1", {}, menu.label, sub(menu.sub));
  if (secretState === "opening") return h("article", {}, heading, h("p", { className: "muted" }, "여는 중"));

  const input = h("input", { type: "password", id: "password", autocomplete: "current-password", required: true });
  const button = h("button", { type: "submit" }, "열기");
  const message = h("p", { className: "form-message", role: "alert" });
  const form = h("form", { className: "password-form" },
    h("label", { htmlFor: "password" }, "비밀번호"), h("div", {}, input, button), message);
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (button.disabled) return;
    button.disabled = true;
    button.textContent = "확인 중";
    message.textContent = "";
    try {
      await unlock(input.value);
    } catch (error) {
      if (!(error instanceof SecretError)) console.error(error);
      message.textContent = error instanceof SecretError ? error.message : "비공개 문서를 열지 못했습니다.";
      input.select();
    }
    button.disabled = false;
    button.textContent = "열기";
  });
  return h("article", {}, heading, form);
}

// --- 이동 ------------------------------------------------------------------

const positions = new Map(); // 주소 → 스크롤 위치 (뒤로 가기용)
const openDetails = new Map(); // 주소 → 접이식 토글마다 펼쳤는지 여부 (뒤로 가기용)
let followedLink = false;

function render(force = false) {
  const route = parseRoute();
  const menu = SECTIONS.find((s) => s.key === route.menu);
  const isLocked = route.menu === "secret" && secretState !== "open";
  const doc = route.id ? (sections[route.section] || []).find((d) => d.id === route.id) : null;
  const samePage = !force && current && current.section === route.section && current.id === route.id;
  const isFirst = !current;
  if (current) openDetails.set(current.hash, [...$("main").querySelectorAll("details")].map((el) => el.open));
  document.querySelector(".lightbox")?.close();
  current = { ...route, hash: location.hash };

  if (!samePage) {
    let page;
    if (isLocked) page = renderLocked(menu);
    else if (doc) page = renderDoc(doc);
    else if (menu && sections[route.section] && !route.id) page = renderSection(menu, route.section);
    else page = h("article", {}, h("h1", {}, "문서를 찾을 수 없습니다"), h("p", {}, h("a", { href: "#/" }, "인물 도감으로 이동")));
    if (!page.querySelector(".graph-view")) destroyGraph();
    $("main").replaceChildren(page);
    renderMenu(route);
    renderToc(doc);
    document.title = `${page.querySelector("h1").firstChild.textContent} - ${SITE}`;
    if (!isFirst) {
      const title = page.querySelector("h1");
      title.tabIndex = -1;
      (page.querySelector("#password") || title).focus({ preventScroll: true });
    }
  }
  closeSidebar();

  const saved = positions.get(location.hash);
  if (!followedLink && !samePage) {
    // 토글을 먼저 펼쳐야 문서 길이가 같아져 스크롤 위치가 맞는다.
    const opened = openDetails.get(location.hash) || [];
    $("main").querySelectorAll("details").forEach((el, i) => { if (i in opened) el.open = opened[i]; });
  }
  if (!followedLink && saved !== undefined) scrollTo(0, saved);
  else scrollToRoute(route);
  followedLink = false;
}

function scrollToRoute(route) {
  const target = route.heading && $("main").querySelector(`#${CSS.escape(route.heading)}`);
  if (!target) return scrollTo(0, 0);
  for (let el = target.closest("details"); el; el = el.parentElement.closest("details")) el.open = true;
  target.scrollIntoView();
}

function bindEvents() {
  history.scrollRestoration = "manual";
  addEventListener("hashchange", () => render());
  addEventListener("scroll", () => positions.set(current.hash, scrollY), { passive: true });

  document.addEventListener("click", (event) => {
    const a = event.target.closest('a[href^="#"]');
    if (!a || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
    if (a.hash === location.hash) { // 주소가 같으면 hashchange가 일어나지 않는다.
      event.preventDefault();
      closeSidebar();
      scrollToRoute(parseRoute());
    } else {
      followedLink = true;
    }
  });

  $("search").addEventListener("input", renderSearch);
  $("search").addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.isComposing) $("search-results").querySelector("a")?.click();
  });
  $("menu-toggle").addEventListener("click", () => setMenuOpen(!document.body.classList.contains("menu-open")));
  addEventListener("keydown", (event) => {
    if (event.key === "Escape" && document.body.classList.contains("menu-open")) {
      closeSidebar();
      $("menu-toggle").focus();
    }
  });
}

async function start() {
  try {
    const response = await fetch("data/archive.json");
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    eras = data.eras;
    addDocs(data.sections);
  } catch (error) {
    console.error(error);
    $("main").replaceChildren(h("h1", {}, "데이터를 불러오지 못했습니다"), h("p", {}, location.protocol === "file:"
      ? "파일을 직접 열면 볼 수 없습니다. 저장소 폴더에서 python -m http.server를 실행한 뒤 http://localhost:8000 으로 접속하세요."
      : "잠시 후 새로고침해 주세요."));
    return;
  }
  const session = readSession();
  if (session) secretState = "opening";
  bindEvents();
  render();
  if (session) restoreSession(session);
}

start();
