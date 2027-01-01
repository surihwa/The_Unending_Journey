"use strict";

// 인연의 실타래의 관계도. 노드와 화살표는 Cytoscape.js가, 조합 영역은 SVG가 그린다.
// Cytoscape는 한 노드를 여러 묶음에 넣을 수 없어서 조합 영역을 따로 그려 화면 이동·확대에 맞춘다.
// h, docs, sections 등 공용 함수와 데이터는 app.js에 있다.

const CYTOSCAPE = {
  src: "https://cdn.jsdelivr.net/npm/cytoscape@3.35.1/dist/cytoscape.min.js",
  integrity: "sha384-pT6fKPailJifTmIa6GL1xAvPlHg4V4qSyBkIqkm+5COPhcCegbxvDjXt81Pgm3uU",
};
const HUB = "surihwa"; // 중앙에 두는 인물
const GROUP_PAD = 14; // 조합 테두리와 노드 사이 여백
const GRAPH_FONT = '"Pretendard Variable", Pretendard, "Malgun Gothic", "Apple SD Gothic Neo", sans-serif';

// 다른 문서에 다녀와도 유지하는 상태. 새로고침하면 처음으로 돌아간다.
const graphState = { selected: null, allLabels: false, positions: new Map() };
let destroyGraph = () => {}; // 화면을 떠날 때 app.js가 부른다.

let cytoscapeLoading = null;
function loadCytoscape() {
  cytoscapeLoading ??= new Promise((resolve, reject) => {
    const script = h("script", { src: CYTOSCAPE.src, integrity: CYTOSCAPE.integrity, crossOrigin: "anonymous" });
    script.onload = () => resolve(globalThis.cytoscape);
    script.onerror = () => { cytoscapeLoading = null; script.remove(); reject(new Error("Cytoscape.js를 불러오지 못했습니다.")); };
    document.head.append(script);
  });
  return cytoscapeLoading;
}

function svg(tag, attributes, ...children) {
  const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [key, value] of Object.entries(attributes || {})) el.setAttribute(key, value);
  el.append(...children);
  return el;
}

// --- 데이터 ----------------------------------------------------------------

function graphData() {
  const people = sections.characters;
  const arrows = people.flatMap((doc) => (doc.meta.links || []).map((item) => ({ ...item, source: doc.id })));
  arrows.forEach((arrow, i) => { arrow.id = `arrow-${i}`; });
  // 작성 중인 인물이 빠져 한 명만 남은 조합은 묶을 수 없다.
  const groups = sections.relations.filter((doc) => doc.meta.members.length >= 2);
  return { people, arrows, groups };
}

// 허브를 가운데, 나머지를 타원 위에 둔다. 같은 조합이나 화살표로 이어진 인물이 이웃하도록 자리를 바꿔 본다.
function layoutPositions({ people, arrows, groups }, sizes, isNarrow) {
  const ring = people.map((doc) => doc.id).filter((id) => id !== HUB);
  const ties = [
    ...groups.flatMap((doc) => pairs(doc.meta.members).map(([a, b]) => [a, b, 3])),
    ...arrows.map((arrow) => [arrow.source, arrow.target, 1]),
  ].filter(([a, b]) => a !== HUB && b !== HUB);
  const cost = () => {
    const index = new Map(ring.map((id, i) => [id, i]));
    return ties.reduce((sum, [a, b, weight]) => {
      const gap = Math.abs(index.get(a) - index.get(b));
      return sum + weight * Math.min(gap, ring.length - gap);
    }, 0);
  };
  let best = cost();
  for (let improved = true; improved;) {
    improved = false;
    for (let i = 0; i < ring.length; i++) {
      for (let j = i + 1; j < ring.length; j++) {
        [ring[i], ring[j]] = [ring[j], ring[i]];
        const next = cost();
        if (next < best) { best = next; improved = true; } else [ring[i], ring[j]] = [ring[j], ring[i]];
      }
    }
  }
  const radius = Math.max(190, ring.length * 30);
  const [rx, ry] = isNarrow ? [radius * 0.8, radius * 1.25] : [radius * 1.5, radius];
  const gaps = ringGaps(ring, groups);
  const place = (start) => {
    const positions = new Map([[HUB, { x: 0, y: 0 }]]);
    let angle = start;
    ring.forEach((id, i) => {
      positions.set(id, { x: rx * Math.cos(angle), y: ry * Math.sin(angle) });
      angle += gaps[i];
    });
    return positions;
  };
  // 돌려 보면서, 속하지 않은 인물이 조합 영역에 가장 적게 걸리는 각도를 고른다.
  let chosen = null;
  let fewest = Infinity;
  for (let step = 0; step < 24 && fewest > 0; step++) {
    const positions = place(-Math.PI / 6 + (step * Math.PI) / 12);
    const count = countOutsiders(people, groups, (id) => ({ ...positions.get(id), ...sizes.get(id) }));
    if (count < fewest) [chosen, fewest] = [positions, count];
  }
  return chosen;
}

function countOutsiders(people, groups, boxOf) {
  return groups.reduce((sum, doc) => {
    const polygon = convexHull(doc.meta.members.flatMap((id) => roundedPoints(boxOf(id), GROUP_PAD)));
    return sum + people.filter(({ id }) => {
      if (doc.meta.members.includes(id)) return false;
      const box = boxOf(id);
      return [...roundedPoints(box, 0), [box.x, box.y]].some(([x, y]) => isInside(polygon, { x, y }));
    }).length;
  }, 0);
}

// 이웃한 인물 사이의 각도. 같은 조합이면 80도 이내로 모아, 조합 영역이 중앙의 허브를 지나지 않게 한다.
function ringGaps(ring, groups) {
  const together = ring.map((id, i) => {
    const next = ring[(i + 1) % ring.length];
    return groups.some((doc) => doc.meta.members.includes(id) && doc.meta.members.includes(next));
  });
  const even = (2 * Math.PI) / ring.length;
  const apart = together.filter((value) => !value).length;
  if (!apart) return ring.map(() => even);
  const close = Math.min(even * 0.8, (80 * Math.PI) / 180);
  const wide = (2 * Math.PI - close * (ring.length - apart)) / apart;
  return together.map((value) => (value ? close : wide));
}

const pairs = (list) => list.flatMap((a, i) => list.slice(i + 1).map((b) => [a, b]));

// 구성원을 함께 나누는 조합끼리는 여백을 달리해 테두리가 겹쳐 보이지 않게 한다.
function groupLevels(groups) {
  const levels = new Map();
  for (const doc of [...groups].sort((a, b) => a.meta.members.length - b.meta.members.length)) {
    const used = new Set(groups.filter((other) => levels.has(other.id)
      && other.meta.members.some((id) => doc.meta.members.includes(id))).map((other) => levels.get(other.id)));
    let level = 0;
    while (used.has(level)) level++;
    levels.set(doc.id, level);
  }
  return levels;
}

// --- 도형 ------------------------------------------------------------------

// 노드 사각형을 pad만큼 둥글게 넓힌 점들
function roundedPoints({ x, y, w, h: height }, pad) {
  const points = [];
  for (const [sx, sy, start] of [[1, 1, 0], [-1, 1, 1], [-1, -1, 2], [1, -1, 3]]) {
    for (let i = 0; i <= 6; i++) {
      const angle = (start + i / 6) * (Math.PI / 2);
      points.push([x + (sx * w) / 2 + pad * Math.cos(angle), y + (sy * height) / 2 + pad * Math.sin(angle)]);
    }
  }
  return points;
}

function convexHull(points) {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list) => {
    const out = [];
    for (const p of list) {
      while (out.length >= 2) {
        const [a, b] = out.slice(-2);
        if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 0) break;
        out.pop();
      }
      out.push(p);
    }
    return out.slice(0, -1);
  };
  return [...half(sorted), ...half(sorted.reverse())];
}

function isInside(polygon, { x, y }) {
  let inside = false;
  polygon.forEach(([x1, y1], i) => {
    const [x2, y2] = polygon.at(i - 1);
    if ((y1 > y) !== (y2 > y) && x < ((x2 - x1) * (y - y1)) / (y2 - y1) + x1) inside = !inside;
  });
  return inside;
}

const overlaps = (a, b) => Math.abs(a.x - b.x) * 2 < a.w + b.w && Math.abs(a.y - b.y) * 2 < a.h + b.h;

// --- 화면 ------------------------------------------------------------------

function renderGraphView() {
  const canvas = h("div", { className: "graph-canvas" }, h("p", { className: "muted" }, "관계도를 불러오는 중"));
  const panel = h("aside", { className: "graph-panel", "aria-label": "관계 요약" });
  const labels = h("button", { type: "button", "aria-pressed": String(graphState.allLabels) }, "화살표 라벨 전체 보기");
  const zoomOut = h("button", { type: "button", "aria-label": "축소" }, "−");
  const zoomIn = h("button", { type: "button", "aria-label": "확대" }, "+");
  const reset = h("button", { type: "button" }, "처음 배치로");
  const view = h("div", { className: "graph-view" },
    h("div", { className: "graph-tools" }, h("div", { className: "toggle" }, labels),
      h("div", { className: "toggle" }, zoomOut, zoomIn, reset)),
    h("div", { className: "graph-body" }, canvas, panel));
  startGraph({ canvas, panel, labels, zoomOut, zoomIn, reset }).catch((error) => {
    console.error(error);
    canvas.replaceChildren(h("p", { className: "muted" }, "관계도를 불러오지 못했습니다. 인터넷 연결을 확인한 뒤 새로고침해 주세요."));
  });
  return view;
}

async function startGraph({ canvas, panel, labels, zoomOut, zoomIn, reset }) {
  const data = graphData();
  const { people, arrows, groups } = data;
  // 글자 폭을 재기 전에 글꼴을 준비한다. 글꼴이 늦거나 없어도 관계도는 그린다.
  const names = people.map((doc) => doc.title).join("");
  const [cytoscape] = await Promise.all([loadCytoscape(), Promise.race([
    Promise.all([600, 700].map((weight) => document.fonts.load(`${weight} 14px "Pretendard Variable"`, names))).catch(() => {}),
    new Promise((resolve) => { setTimeout(resolve, 1500); }),
  ])]);
  if (!canvas.isConnected) return; // 불러오는 사이에 다른 화면으로 이동했다.

  const pen = document.createElement("canvas").getContext("2d");
  const textWidth = (text, font) => { pen.font = `${font} ${GRAPH_FONT}`; return pen.measureText(text).width; };

  const shapes = svg("g");
  const titles = svg("g");
  const under = svg("svg", { class: "graph-groups", "aria-hidden": "true" }, shapes);
  const over = svg("svg", { class: "graph-names", "aria-hidden": "true" }, titles);
  const stage = h("div", { className: "graph-stage", "aria-hidden": "true" });
  canvas.replaceChildren(under, stage, over);

  const sizes = new Map(people.map((doc) => {
    const isHub = doc.id === HUB;
    return [doc.id, { w: Math.ceil(textWidth(doc.title, isHub ? "700 18px" : "600 14px")) + (isHub ? 54 : 42), h: isHub ? 52 : 36 }];
  }));
  let positions = layoutPositions(data, sizes, canvas.clientWidth < 500);
  const sameDirection = new Map(); // 같은 방향 화살표가 여러 개면 더 크게 휘게 한다.
  const cy = cytoscape({
    container: stage,
    elements: [
      ...people.map((doc) => ({
        data: { id: doc.id, label: doc.title, dot: dotImage(colorOf(doc)), ...sizes.get(doc.id) },
        position: { ...(graphState.positions.get(doc.id) || positions.get(doc.id)) },
        classes: `${doc.meta.category}${doc.id === HUB ? " hub" : ""}`,
      })),
      ...arrows.map((arrow) => {
        const key = `${arrow.source} ${arrow.target}`;
        const count = sameDirection.get(key) || 0;
        sameDirection.set(key, count + 1);
        return { data: { id: arrow.id, source: arrow.source, target: arrow.target, label: arrow.label, curve: 46 + count * 44 } };
      }),
    ],
    layout: { name: "preset" },
    style: graphStyle(),
    minZoom: 0.3,
    maxZoom: 2.5,
    autounselectify: true,
    boxSelectionEnabled: false,
  });

  // --- 조합 영역 ---
  const levels = groupLevels(groups);
  const clusters = groups.map((doc) => {
    const path = svg("path", { class: "group-area" });
    const name = svg("text", { class: "group-name" }, doc.title);
    shapes.append(path);
    titles.append(name);
    const cluster = { doc, path, name, width: textWidth(doc.title, "600 13px"), polygon: [] };
    name.addEventListener("click", () => select({ kind: "relation", id: doc.id }));
    name.addEventListener("pointerenter", () => hover(cluster));
    name.addEventListener("pointerleave", () => hover(null));
    return cluster;
  });
  const nodeBox = (id) => ({ ...cy.getElementById(id).position(), ...sizes.get(id) });

  function drawClusters() {
    const taken = people.map((doc) => nodeBox(doc.id)); // 이름표가 피해야 할 자리
    const center = docs.has(HUB) ? nodeBox(HUB) : { x: 0, y: 0 };
    for (const cluster of clusters) {
      const members = cluster.doc.meta.members.map(nodeBox);
      const pad = GROUP_PAD + levels.get(cluster.doc.id) * 9;
      const polygon = convexHull(members.flatMap((box) => roundedPoints(box, pad)));
      cluster.polygon = polygon;
      cluster.area = Math.abs(polygon.reduce((sum, [x, y], i) => {
        const [px, py] = polygon.at(i - 1);
        return sum + px * y - x * py;
      }, 0));
      cluster.path.setAttribute("d", `M${polygon.map((p) => p.map((n) => n.toFixed(1)).join()).join("L")}Z`);
      // 중심에서 먼 모서리부터, 노드나 다른 이름표와 겹치지 않는 자리를 고른다.
      const middle = { x: members.reduce((s, b) => s + b.x, 0) / members.length, y: members.reduce((s, b) => s + b.y, 0) / members.length };
      const spots = [...polygon]
        .sort((a, b) => Math.hypot(b[0] - center.x, b[1] - center.y) - Math.hypot(a[0] - center.x, a[1] - center.y))
        .map(([x, y]) => {
          const angle = Math.atan2(y - middle.y, x - middle.x);
          return { x: x + (cluster.width / 2 + 2) * Math.cos(angle), y: y + 8 * Math.sin(angle), w: cluster.width + 8, h: 20 };
        });
      const spot = spots.find((box) => !taken.some((other) => overlaps(box, other))) || spots[0];
      taken.push(spot);
      cluster.name.setAttribute("x", spot.x);
      cluster.name.setAttribute("y", spot.y);
    }
  }

  function followViewport() {
    const { x, y } = cy.pan();
    const transform = `translate(${x} ${y}) scale(${cy.zoom()})`;
    shapes.setAttribute("transform", transform);
    titles.setAttribute("transform", transform);
  }

  // 조합 영역과 이름표까지 모두 보이게 맞춘다.
  function fit() {
    const boxes = [shapes, titles].filter((g) => g.childNodes.length).map((g) => g.getBBox())
      .map((b) => ({ x1: b.x, y1: b.y, x2: b.x + b.width, y2: b.y + b.height }));
    boxes.push(cy.elements().boundingBox());
    const x1 = Math.min(...boxes.map((b) => b.x1)), x2 = Math.max(...boxes.map((b) => b.x2));
    const y1 = Math.min(...boxes.map((b) => b.y1)), y2 = Math.max(...boxes.map((b) => b.y2));
    const zoom = Math.max(0.3, Math.min(1.2, (cy.width() - 24) / (x2 - x1), (cy.height() - 24) / (y2 - y1)));
    cy.viewport({ zoom, pan: { x: cy.width() / 2 - ((x1 + x2) / 2) * zoom, y: cy.height() / 2 - ((y1 + y2) / 2) * zoom } });
  }

  // --- 선택과 강조 ---
  let hovered = null;
  const clusterAt = (point) => clusters.filter((c) => isInside(c.polygon, point)).sort((a, b) => a.area - b.area)[0] || null;

  function hover(cluster) {
    if (hovered === cluster) return;
    hovered = cluster;
    stage.style.cursor = cluster ? "pointer" : "";
    paint();
  }

  function paint() {
    const { selected, allLabels } = graphState;
    const person = selected?.kind === "person" ? selected.id : null;
    const near = new Set(clusters.filter((c) => person && c.doc.meta.members.includes(person)));
    cy.batch(() => {
      cy.elements().removeClass("faded near chosen");
      cy.edges().toggleClass("labeled", allLabels);
      if (!person) return;
      const node = cy.getElementById(person);
      const edges = node.connectedEdges();
      const keep = node.union(edges).union(edges.connectedNodes());
      const members = new Set([...near].flatMap((c) => c.doc.meta.members));
      cy.elements().not(keep).filter((el) => !members.has(el.id())).addClass("faded");
      edges.addClass("near labeled");
      node.addClass("chosen");
    });
    for (const cluster of clusters) {
      const isActive = cluster === hovered || (selected?.kind === "relation" && selected.id === cluster.doc.id);
      for (const el of [cluster.path, cluster.name]) {
        el.classList.toggle("active", isActive);
        el.classList.toggle("near", near.has(cluster));
        el.classList.toggle("faded", Boolean(person) && !near.has(cluster) && !isActive);
      }
    }
  }

  function select(next) {
    graphState.selected = next;
    paint();
    panel.replaceChildren(...panelContent(data, next, select));
  }

  cy.on("tap", "node", (event) => select({ kind: "person", id: event.target.id() }));
  cy.on("tap", (event) => {
    if (event.target !== cy) return;
    const cluster = clusterAt(event.position);
    select(cluster && { kind: "relation", id: cluster.doc.id });
  });
  cy.on("mousemove", (event) => hover(event.target === cy ? clusterAt(event.position) : null));
  cy.on("mouseover", "node", () => { stage.style.cursor = "pointer"; });
  cy.on("mouseout", "node", () => { stage.style.cursor = ""; });
  cy.on("mouseover", "edge", (event) => event.target.addClass("labeled"));
  cy.on("mouseout", "edge", (event) => {
    if (!graphState.allLabels && !event.target.hasClass("near")) event.target.removeClass("labeled");
  });
  stage.addEventListener("pointerleave", () => hover(null));
  cy.on("position", "node", drawClusters);
  cy.on("dragfree", "node", (event) => graphState.positions.set(event.target.id(), { ...event.target.position() }));
  cy.on("viewport", followViewport);

  labels.addEventListener("click", () => {
    graphState.allLabels = !graphState.allLabels;
    labels.setAttribute("aria-pressed", String(graphState.allLabels));
    paint();
  });
  const zoomBy = (ratio) => cy.zoom({ level: cy.zoom() * ratio, renderedPosition: { x: cy.width() / 2, y: cy.height() / 2 } });
  zoomIn.addEventListener("click", () => zoomBy(1.25));
  zoomOut.addEventListener("click", () => zoomBy(0.8));
  reset.addEventListener("click", () => {
    graphState.positions.clear();
    positions = layoutPositions(data, sizes, canvas.clientWidth < 500);
    cy.batch(() => cy.nodes().forEach((node) => { node.position({ ...positions.get(node.id()) }); }));
    drawClusters();
    fit();
  });

  const resize = new ResizeObserver(() => { cy.resize(); fit(); });
  destroyGraph = () => { resize.disconnect(); cy.destroy(); destroyGraph = () => {}; };
  drawClusters();
  select(graphState.selected);
  resize.observe(canvas);
}

const dotImage = (color) => `data:image/svg+xml,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16"><circle cx="8" cy="8" r="8" fill="${color}"/></svg>`)}`;

function graphStyle() {
  return [
    { selector: "node", style: {
      shape: "round-rectangle", width: "data(w)", height: "data(h)",
      "background-color": "#FFFFFF", "background-image": "data(dot)", "background-fit": "none",
      "background-width": 8, "background-height": 8, "background-position-x": "14px", "background-position-y": "50%",
      "border-color": "#000000", "border-width": 2, "border-style": "solid",
      label: "data(label)", color: "#000000", "font-family": GRAPH_FONT, "font-size": 14, "font-weight": 600,
      "text-valign": "center", "text-halign": "center", "text-margin-x": 7, "overlay-opacity": 0,
    } },
    { selector: "node.sub", style: { "border-width": 1 } },
    { selector: "node.external", style: { "border-width": 1, "border-style": "dashed" } },
    { selector: "node.hub", style: { "border-width": 4, "font-size": 18, "font-weight": 700, "background-width": 10, "background-height": 10, "background-position-x": "18px", "text-margin-x": 9 } },
    { selector: "node.chosen", style: { "underlay-color": "#000000", "underlay-opacity": 0.12, "underlay-padding": 6 } },
    { selector: "edge", style: {
      width: 1, "line-color": "#777777", "target-arrow-color": "#777777", "target-arrow-shape": "triangle", "arrow-scale": 0.9,
      "curve-style": "unbundled-bezier", "control-point-distances": "data(curve)", "control-point-weights": 0.5, "overlay-opacity": 0,
    } },
    { selector: "edge.near", style: { width: 2, "line-color": "#000000", "target-arrow-color": "#000000" } },
    { selector: "edge.labeled", style: {
      label: "data(label)", color: "#000000", "font-family": GRAPH_FONT, "font-size": 12,
      "text-wrap": "wrap", "text-max-width": 120, "z-index": 10,
      "text-background-color": "#FFFFFF", "text-background-opacity": 1, "text-background-padding": 3,
    } },
    { selector: ".faded", style: { opacity: 0.15 } },
  ];
}

// --- 요약 패널 ---------------------------------------------------------------

function panelContent({ people, arrows, groups }, selected, select) {
  const person = (id) => docs.get(id);
  const pick = (kind, doc) => {
    const button = h("button", { type: "button", className: "graph-pick" }, kind === "person" ? dot(doc) : null, doc.title);
    button.addEventListener("click", () => select({ kind, id: doc.id }));
    return h("li", {}, button);
  };
  const list = (title, items, empty) => [h("h3", {}, title),
    items.length ? h("ul", {}, items) : h("p", { className: "muted" }, empty)];
  const clear = h("button", { type: "button", className: "graph-clear" }, "선택 해제");
  clear.addEventListener("click", () => select(null));

  if (!selected) {
    return [
      h("h2", {}, "관계 요약"),
      h("p", { className: "muted" }, "인물이나 조합을 누르면 관계가 여기에 나옵니다."),
      h("ul", { className: "graph-legend" }, CATEGORIES.map(({ key, label }) => h("li", {}, h("span", { className: `legend ${key}` }), label))),
      ...list("인물", people.map((doc) => pick("person", doc)), "아직 인물이 없습니다."),
      ...list("조합", groups.map((doc) => pick("relation", doc)), "아직 조합이 없습니다."),
    ];
  }
  const doc = person(selected.id);
  if (selected.kind === "relation") {
    return [h("h2", {}, doc.title), h("p", {}, h("a", { href: link(doc.section, doc.id) }, "조합 문서 보기")),
      ...list("참여 인물", doc.meta.members.map((id) => h("li", {}, docLink(person(id)))), ""), clear];
  }
  const arrowItem = (arrow) => h("li", {},
    h("div", {}, docLink(person(arrow.source)), " → ", docLink(person(arrow.target))),
    h("strong", {}, arrow.label), arrow.note ? h("p", {}, arrow.note) : null);
  return [
    h("h2", {}, docLink(doc)),
    ...list("보내는 관계", arrows.filter((a) => a.source === doc.id).map(arrowItem), "없음"),
    ...list("받는 관계", arrows.filter((a) => a.target === doc.id).map(arrowItem), "없음"),
    ...list("속한 조합", groups.filter((g) => g.meta.members.includes(doc.id)).map((g) => h("li", {}, docLink(g))), "없음"),
    clear,
  ];
}
