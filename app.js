/* Market Desk — 정적 사이트. 데이터는 data/*.json (publish/build.py 가 생성). */
"use strict";

// ---- 색 · 공통 ------------------------------------------------------------------
const C = {
  up: "#e5383b", down: "#1e6fd9", flat: "#8b8f97", ink: "#1f2328", ink2: "#4b5563", muted: "#8b8f97",
  grid: "#eef0f3", axis: "#d5d9e0",
  series: ["#1e6fd9", "#f08c00", "#12a37f", "#7048e8", "#d6336c"],
  ma: { 5: "#f08c00", 20: "#12a37f", 60: "#7048e8", 120: "#495057" },
  inv: { "개인": "#1e6fd9", "외국인": "#f08c00", "기관계": "#12a37f" },
};
const FONT = "Pretendard, system-ui, -apple-system, 'Segoe UI', 'Malgun Gothic', sans-serif";
// 섹터 색: 하락 파랑 · 0 회색 · 상승 빨강
// 트레이딩뷰 히트맵 톤 (0 = 회색, 범위의 27% · 64% · 100% 에서 단계적으로 진해짐) — 방향은 한국식.
// 로컬 views/sector.py 의 SCALE 과 같은 값: [위치(-1~1), 색]
const HEAT = [[-1, "#163f8c"], [-0.64, "#2f6fe8"], [-0.27, "#7aa7f5"], [0, "#c1c4cd"], [0.27, "#f77c80"], [0.64, "#f23645"], [1, "#991f29"]];
const PERIODS = ["1일", "1주", "1개월", "3개월", "6개월", "1년"];
const COLOR_CAP = { "1일": 3, "1주": 6, "1개월": 10, "3개월": 20, "6개월": 30, "1년": 60 };
const INVESTORS = ["개인", "외국인", "기관계", "금융투자", "투신", "연기금", "사모펀드", "보험", "은행", "기타법인"];

const $ = (s, r = document) => r.querySelector(s);
function h(tag, attrs = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === "class") el.className = v;
    else if (k === "html") el.innerHTML = v;
    else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "style" && typeof v === "object") Object.assign(el.style, v);
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) el.append(c.nodeType ? c : document.createTextNode(c));
  return el;
}
const isNum = (v) => typeof v === "number" && isFinite(v);
const sgn = (v) => (!isNum(v) || v === 0 ? "flat" : v > 0 ? "up" : "down");
const arrow = (v) => (!isNum(v) || v === 0 ? "–" : v > 0 ? "△" : "▽");  // 전일 대비 상승 △(빨강) · 하락 ▽(파랑)
/** 전일 대비 등락률 표시 (카드 제목 옆·종목 머리) */
const chgSpan = (v) => h("span", { class: "c " + sgn(v) }, isNum(v) ? `${arrow(v)} ${pct(v)}` : "");
const fmt = (v, d = 0) => (isNum(v) ? v.toLocaleString("ko-KR", { minimumFractionDigits: d, maximumFractionDigits: d }) : "–");
const pct = (v, d = 2) => (isNum(v) ? (v > 0 ? "+" : "") + v.toFixed(d) + "%" : "–");
const signed = (v, d = 0) => (isNum(v) ? (v > 0 ? "+" : "") + fmt(v, d) : "–");
const eok = (v) => (!isNum(v) ? "–" : Math.abs(v) >= 1e4 ? (v > 0 ? "+" : "") + (v / 1e4).toFixed(2) + "조" : signed(v) + "억");
const jo = (won) => (isNum(won) ? fmt(won / 1e12, 2) : "–");
const eokWon = (won) => (isNum(won) ? fmt(won / 1e8) : "–");
const ymd = (s) => (s && s.length === 8 ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6)}` : s || "");

// ---- 데이터 ---------------------------------------------------------------------
let META = null;
const cache = {};
async function get(name) {
  if (!cache[name]) {
    const ver = META ? encodeURIComponent(META.generated) : Date.now();
    cache[name] = fetch(`data/${name}?v=${ver}`, { cache: "no-store" }).then((r) => (r.ok ? r.json() : null)).catch(() => null)
      .then((d) => (name === "stocks.json" ? applyRS(d) : d));
  }
  return cache[name];
}
// RS 기간 (1·2주, 1·3·6개월). stocks.json 에 기간별 값(RS_21 · RS_63 · RS_126 …)이 다 있고, 고른 기간을 RS 열로 쓴다.
const RS_PERIODS = [["5", "1주"], ["10", "2주"], ["21", "1개월"], ["63", "3개월"], ["126", "6개월"]];
const rsPeriod = () => { const p = UI.get("rs.p", "63"); return RS_PERIODS.some((x) => x[0] === p) ? p : "63"; };
const rsLabel = () => RS_PERIODS.find((x) => x[0] === rsPeriod())[1];
function applyRS(rows) {
  const n = rsPeriod();
  for (const r of rows || []) {
    if (!(`RS_${n}` in r)) continue;
    r.RS = r[`RS_${n}`]; r["1주전 RS"] = r[`RS1w_${n}`]; r["4주전 RS"] = r[`RS4w_${n}`];
    r["RS변화1주"] = isNum(r.RS) && isNum(r["1주전 RS"]) ? r.RS - r["1주전 RS"] : null;
  }
  return rows;
}
function setRSPeriod(p) { UI.set("rs.p", p); (cache["stocks.json"] || Promise.resolve(null)).then(applyRS).then(route); }

const chartCache = {};
/** 종목 차트 자료. long=true 면 과거 파일(작년 1월 1일 이전, 최대 5년)까지 이어 붙인다.
 *  과거 파일은 그 구간 마지막 날 기준 수정주가라 최근 파일의 k 로 맞춘다 (가격 × k, 거래량 ÷ k). */
async function getChart(code, long = false) {
  const key = code + (long ? ":long" : "");
  if (!chartCache[key]) {
    chartCache[key] = (async () => {
      const recent = await fetch(`data/charts/${code}.json?v=${META ? META.krx_dd : ""}`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
      if (!recent || !long || !recent.arch) return recent;
      const old = await fetch(`data/charts_arch/${code}.json?v=${META ? META.arch : ""}`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
      if (!old) return recent;
      const k = recent.k || 1, pad = Array(old.d.length).fill(null), px = (a) => a.map((x) => (x == null ? null : +(x * k).toFixed(2)));
      const out = { ...recent, d: old.d.concat(recent.d), o: px(old.o).concat(recent.o), h: px(old.h).concat(recent.h), l: px(old.l).concat(recent.l),
        c: px(old.c).concat(recent.c), v: old.v.map((x) => (x == null ? null : Math.round(x / k))).concat(recent.v), a: old.a.concat(recent.a) };
      for (const n of ["21", "63", "126"]) out[`rs${n}`] = recent[`rs${n}`]?.length ? pad.concat(recent[`rs${n}`]) : [];
      return out;
    })();
  }
  return chartCache[key];
}
async function stockMap() {
  const [stocks, snap, etfs] = await Promise.all([get("stocks.json"), get("snapshot.json"), get("etfs.json")]);
  const m = new Map();
  for (const e of etfs || []) m.set(e["종목코드"], { code: e["종목코드"], ...e, 시장: "ETF" });
  for (const s of snap || []) m.set(s["종목코드"], { code: s["종목코드"], ...s });
  for (const s of stocks || []) m.set(s.code, { ...(m.get(s.code) || {}), ...s, code: s.code });
  return m;
}

// ---- 관심종목 (이 브라우저에만 저장) -----------------------------------------------------
const WL = {
  key: "md.watchlist",
  all() { try { return JSON.parse(localStorage.getItem(this.key) || "[]"); } catch { return []; } },
  save(a) { try { localStorage.setItem(this.key, JSON.stringify(a)); } catch { /* 저장 불가 환경 */ } },
  has(code) { return this.all().some((x) => x.code === code); },
  toggle(code, name, price) {
    const a = this.all();
    const i = a.findIndex((x) => x.code === code);
    if (i >= 0) a.splice(i, 1); else a.push({ code, name, price, added: new Date().toISOString().slice(0, 10) });
    this.save(a);
    return i < 0;
  },
};
const UI = { get(k, d) { try { return JSON.parse(sessionStorage.getItem("md." + k)) ?? d; } catch { return d; } },
             set(k, v) { try { sessionStorage.setItem("md." + k, JSON.stringify(v)); } catch { /* */ } } };

// ---- 차트 -----------------------------------------------------------------------
let charts = [];
function disposeCharts() { charts.forEach((c) => c.dispose()); charts = []; }
window.addEventListener("resize", () => charts.forEach((c) => c.resize()));
function chart(el, option, height) {
  el.style.height = height + "px";
  const c = echarts.init(el, null, { renderer: "canvas" });
  c.setOption({
    textStyle: { fontFamily: FONT, color: C.ink },
    animation: false,
    tooltip: { trigger: "axis", backgroundColor: "rgba(255,255,255,.97)", borderColor: "#e3e5e8", borderRadius: 8, padding: [8, 11],
               extraCssText: "box-shadow:0 6px 18px rgba(15,23,41,.10);", textStyle: { color: C.ink, fontSize: 12 },
               axisPointer: { type: "line", lineStyle: { color: "#9aa0a6", type: "dashed" } } },
    ...option,
  });
  charts.push(c);
  if (height >= 140 && !(el.nextElementSibling && el.nextElementSibling.classList.contains("dl")))  // 모든 차트 데이터 내려받기
    el.after(dlBar(() => chartTable(c.getOption()), el.closest(".card")?.querySelector(".card-h .t")?.textContent || "chart"));
  return c;
}
const axisX = (extra = {}) => ({ type: "category", boundaryGap: false, axisLine: { lineStyle: { color: C.axis } },
  axisTick: { show: false }, axisLabel: { color: C.muted, fontSize: 11.5, hideOverlap: true }, ...extra });
const axisY = (extra = {}) => ({ type: "value", scale: true, position: "right", splitLine: { lineStyle: { color: C.grid, type: [2, 3] } },
  axisLabel: { color: C.muted, fontSize: 11.5 }, ...extra });
const alpha = (hex, a) => `rgba(${parseInt(hex.slice(1, 3), 16)},${parseInt(hex.slice(3, 5), 16)},${parseInt(hex.slice(5, 7), 16)},${a})`;
/** 선 아래 옅은 그라데이션 면 */
const areaFill = (color) => ({ origin: "start", color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [{ offset: 0, color: alpha(color, 0.18) }, { offset: 1, color: alpha(color, 0) }]) });
/** 값 축 범위를 자료 최저·최고에 딱 맞춤 (여백 4%) */
const tightMin = (r) => +(r.min - (r.max - r.min) * 0.04).toPrecision(6);
const tightMax = (r) => +(r.max + (r.max - r.min) * 0.04).toPrecision(6);
const shortDate = (d) => (d.length >= 10 ? d.slice(2, 7).replace("-", ".") : d);
/** 날짜 범주축 눈금: 기간이 짧으면 주 단위(월/일), 길면 달이 바뀌는 첫 거래일에만 (yy.mm) */
function dateTicks(dates) {
  const span = dates.length > 1 ? (new Date(dates[dates.length - 1].slice(0, 10)) - new Date(dates[0].slice(0, 10))) / 864e5 : 0;
  const key = (d) => (span <= 100 ? Math.floor(new Date(d.slice(0, 10)) / (7 * 864e5)) : d.slice(0, 7));
  const every = span > 800 ? 3 : 1;  // 3년이면 분기마다
  let shown = 0;
  const marks = dates.map((d, i) => i > 0 && key(d) !== key(dates[i - 1]) && (span > 800 ? shown++ % every === 0 : true));
  return { interval: (i) => marks[i], formatter: (d) => (span <= 100 ? d.slice(5, 10).replace("-", "/") : shortDate(d)), hideOverlap: true };
}

/** 날짜 선 그래프. 선이 하나면 아래에 그라데이션 면. left=true 면 축을 왼쪽에 두고 끝값 라벨·오른쪽 여백 없이 꽉 차게. */
// 그래프에 쓰는 한국 지수 이름 (데이터 키는 한글 그대로)
const DISPLAY = { "코스피": "KOSPI", "코스닥": "KOSDAQ", "코스피 현물": "KOSPI 현물", "코스닥 현물": "KOSDAQ 현물", "코스피200 선물": "KOSPI200 선물" };
const dname = (n) => DISPLAY[n] || n;
/** 카드 제목 옆 현재 값 (이미 있으면 그대로) */
function cardValue(el, text, change = null) {
  const head = el.closest(".card")?.querySelector(".card-h");
  if (!head || head.querySelector(".v")) return;
  const t = head.querySelector(".t");
  t.after(h("span", { class: "v" }, text));
  if (isNum(change)) head.querySelector(".v").after(chgSpan(change));
}
function lastDot(s, color) {
  const i = s.v.findLastIndex(isNum);
  return i < 0 ? undefined : { silent: true, symbol: "circle", symbolSize: 7, label: { show: false }, itemStyle: { color }, data: [{ coord: [s.d[i], s.v[i]] }] };
}
function lineChart(el, seriesMap, { height = 300, unit = "", digits = 2, colors = {}, zero = false, ref = null, left = false, area = null, prefix = "", change = false, gaps = [], dots = false } = {}) {
  // gaps = 빠진 달을 잇지 않고 끊을 계열 · dots = 마지막 값에 점 (앞 달이 비면 선만으로는 안 보인다)
  seriesMap = Object.fromEntries(Object.entries(seriesMap).map(([k, s]) => [dname(k), s]));
  colors = Object.fromEntries(Object.entries(colors).map(([k, c]) => [dname(k), c]));
  gaps = gaps.map(dname);
  const names = Object.keys(seriesMap);
  if (names.length === 1) {
    const vv = seriesMap[names[0]].v, lv = vv[vv.length - 1], pv = vv[vv.length - 2];
    if (isNum(lv)) cardValue(el, prefix + fmt(lv, digits) + unit, change && isNum(pv) && pv ? (lv / pv - 1) * 100 : null);  // change = 지수·종목: 전일 대비
  }
  const dates = names.length === 1 ? seriesMap[names[0]].d : [...new Set(names.flatMap((n) => seriesMap[n].d))].sort();
  const align = (s) => { if (names.length === 1) return s.v; const m = new Map(s.d.map((d, i) => [d, s.v[i]])); return dates.map((d) => (m.has(d) ? m.get(d) : null)); };
  const fill = area ?? names.length === 1;
  const series = names.map((n, i) => {
    const color = colors[n] || C.series[i % C.series.length];
    return {
      name: n, type: "line", showSymbol: false, connectNulls: !gaps.includes(n), data: align(seriesMap[n]), lineStyle: { width: 2 }, color,
      markPoint: dots ? lastDot(seriesMap[n], color) : undefined,
      areaStyle: fill ? areaFill(color) : undefined,
      endLabel: left ? undefined : { show: true, formatter: (p) => fmt(p.value, digits) + unit, color: "#fff", backgroundColor: color, padding: [2, 5], borderRadius: 3, fontSize: 11 },
      markLine: i === 0 && (zero || ref != null) ? { silent: true, symbol: "none", label: { show: ref != null && !left, formatter: ref != null ? `${ref}${unit}` : "", color: C.ink2 },
                                                    lineStyle: { color: zero ? C.axis : C.muted, type: zero ? "solid" : "dotted" }, data: [{ yAxis: zero ? 0 : ref }] } : undefined,
    };
  });
  const withRef = (f) => (ref == null ? f : (x) => f({ min: Math.min(x.min, ref), max: Math.max(x.max, ref) }));  // 기준선이 축 밖으로 빠지지 않게
  const yLabel = { color: C.muted, fontSize: 11.5, formatter: (v) => (+v.toFixed(4)).toLocaleString("ko-KR", { maximumFractionDigits: 4 }) + unit };
  return chart(el, {
    grid: left ? { left: 4, right: 10, top: names.length > 1 ? 30 : 8, bottom: 4, containLabel: true }
               : { left: 8, right: 76, top: names.length > 1 ? 32 : 14, bottom: 24 },
    legend: names.length > 1 ? { top: 0, left: 0, icon: "roundRect", itemWidth: 14, itemHeight: 4, textStyle: { color: C.ink2 } } : undefined,
    xAxis: axisX({ data: dates, axisLabel: { color: C.muted, fontSize: 11.5, ...dateTicks(dates) } }),
    yAxis: axisY({ position: left ? "left" : "right", axisLabel: { ...yLabel, showMinLabel: !left, showMaxLabel: !left }, ...(left ? { min: withRef(tightMin), max: withRef(tightMax) } : {}) }),
    tooltip: { trigger: "axis", valueFormatter: (v) => fmt(v, digits) + unit },
    series,
  }, height);
}

/** 장중 시간 축 선 그래프. curve = { day: "YYYYMMDD"?, t: ["09:01", …], 이름: [값, …] } · 15:30 장 마감 점선. */
function intradayChart(el, curve, names, { day, height = 300, colors = {}, unit = "억" } = {}) {
  const d = ymd(day);
  const ts = curve.t.map((t) => new Date(`${d}T${t}:00`).getTime());
  const start = new Date(`${d}T09:00:00`).getTime(), close = new Date(`${d}T15:30:00`).getTime();
  const end = Math.max(ts[ts.length - 1], close);
  const series = names.map((n, i) => ({
    name: n, type: "line", showSymbol: false, data: ts.map((t, j) => [t, curve[n][j]]), lineStyle: { width: 2 },
    color: colors[n] || C.series[i % C.series.length],
    endLabel: { show: true, formatter: (p) => eok(p.value[1]), color: "#fff", backgroundColor: colors[n] || C.series[i % C.series.length], padding: [2, 5], borderRadius: 3, fontSize: 11 },
    markLine: i === 0 ? { silent: true, symbol: "none", label: { show: false },
      data: [{ yAxis: 0, lineStyle: { color: C.axis, type: "solid" } }, ...(ts[ts.length - 1] > close ? [{ xAxis: close, lineStyle: { color: C.muted, type: "dotted" }, label: { show: true, formatter: "장 마감", position: "insideEndTop", color: C.muted, fontSize: 11 } }] : [])] } : undefined,
  }));
  const hm = (v) => { const x = new Date(v); return `${String(x.getHours()).padStart(2, "0")}:${String(x.getMinutes()).padStart(2, "0")}`; };
  return chart(el, {
    grid: { left: 8, right: 76, top: 32, bottom: 24 },
    legend: { top: 0, left: 0, icon: "roundRect", itemWidth: 14, itemHeight: 4, textStyle: { color: C.ink2 } },
    xAxis: { type: "time", min: start, max: end, interval: 3600e3, axisLine: { lineStyle: { color: C.axis } }, axisTick: { show: false }, splitLine: { show: false },
             axisLabel: { color: C.muted, fontSize: 11.5, formatter: hm, hideOverlap: true } },
    yAxis: axisY({ scale: false, axisLabel: { color: C.muted, fontSize: 11.5, formatter: (v) => fmt(v) + unit } }),
    tooltip: { trigger: "axis", formatter: (ps) => `${hm(ps[0].value[0])}<br>` + ps.map((p) => `${p.marker}${p.seriesName} <b>${eok(p.value[1])}</b>`).join("<br>") },
    series,
  }, height);
}

function divergeColor(v, cap) {
  if (!isNum(v)) return "#c1c4cd";
  const t = Math.max(-1, Math.min(1, v / cap));
  const i = Math.max(0, HEAT.findIndex((s) => s[0] >= t) - 1), [p0, a] = HEAT[i], [p1, b] = HEAT[i + 1], f = (t - p0) / (p1 - p0);
  const mix = (p) => Math.round(parseInt(a.substr(p, 2), 16) * (1 - f) + parseInt(b.substr(p, 2), 16) * f);
  return `rgb(${mix(1)},${mix(3)},${mix(5)})`;
}
const textOn = () => "#fff";  // 트레이딩뷰처럼 칸 글자는 늘 흰색

// ---- UI 조각 --------------------------------------------------------------------
/** 카드. value = 제목 옆 굵은 현재 값 (안 주면 카드 안에 선이 하나인 lineChart 를 그릴 때 그 마지막 값이 자동으로 들어간다). */
function card(title, sub, src, value = null) {
  const body = h("div");
  const el = h("section", { class: "card" }, title ? h("div", { class: "card-h" }, h("span", { class: "t" }, title), value ? h("span", { class: "v" }, value) : null, sub ? h("span", { class: "s" }, sub) : null) : null, body,
    src ? h("div", { class: "src" }, src) : null);
  return { el, body };
}
function kpi(label, value, { delta = null, dtext = "", sub = "", tone = null, small = false } = {}) {
  const v = h("div", { class: "v" + (small ? " sm" : "") + (tone != null ? " " + sgn(tone) : "") }, value);
  return h("div", { class: "kpi" }, h("div", { class: "k" }, label), v,
    h("div", { class: "d " + sgn(delta) }, delta == null ? "" : `${arrow(delta)} ${dtext}`), h("div", { class: "s" }, sub));
}
function seg(options, value, onChange) {
  const el = h("div", { class: "seg" });
  for (const o of options) {
    const [val, label] = Array.isArray(o) ? o : [o, o];
    el.append(h("button", { class: val === value ? "on" : "", onclick: () => onChange(val) }, label));
  }
  return el;
}
function chips(options, selected, onChange) {
  const el = h("div", { class: "chips" });
  for (const o of options) {
    const [val, label] = Array.isArray(o) ? o : [o, o];
    el.append(h("button", { class: "chip" + (selected.includes(val) ? " on" : ""),
      onclick: () => onChange(selected.includes(val) ? selected.filter((x) => x !== val) : [...selected, val]) }, label));
  }
  return el;
}
const ctl = (label, el) => h("div", { class: "ctl" }, h("span", { class: "lbl" }, label), el);
const ph = (title, sub) => h("div", { class: "ph" }, h("h1", {}, title), h("div", { class: "sub" }, sub));
const liveSrc = () => META?.live_src || "키움";  // 실시간 시세를 받은 곳 (키움 IP 미등록이면 DB증권)
const isDB = () => liveSrc() === "DB증권";
const usDaily = () => (isDB() ? "DB증권 해외주식 일차트" : "키움 usa06012");  // 미국 일봉 출처 (키움 막히면 DB증권)  // 그때는 수급도 DB증권 (프로그램·업종·급변 종목은 DB증권 API 에 없어 키움 때만)
const KIWOOM_ONLY = " · DB증권 API 에 없는 자료라 키움이 연결될 때만 갱신";
const basisLabel = () => (META ? `${ymd(META.bas_dd)} · ${META.live ? META.basis : "KRX 공식 종가"} · ${META.generated} 업데이트` : "");

/** 정렬되는 표. cols: {k, t, f(row), cls(row), l(왼쪽 정렬), v(row)=정렬값} */
function table(rows, cols, { sortKey = null, desc = true, onRow = null, star = false, limit = 300, maxH = 620, hint = null } = {}) {
  const wrap = h("div");
  let key = sortKey, dir = desc;
  const draw = () => {
    wrap.innerHTML = "";
    const val = (r, c) => (c.v ? c.v(r) : r[c.k]);
    const sorted = key ? [...rows].sort((a, b) => {
      const c = cols.find((x) => x.k === key), x = val(a, c), y = val(b, c);
      if (x == null) return 1; if (y == null) return -1;
      return (x > y ? 1 : x < y ? -1 : 0) * (dir ? -1 : 1);
    }) : rows;
    // 첫 칸(종목 이름)과 ★ 칸은 가로 스크롤 때 왼쪽에 고정 (style.css .pin)
    const pinCls = (i) => (i === 0 ? ` pin edge ${star ? "pin1" : "pin0"}` : "");
    const thead = h("tr", {}, star ? h("th", { class: "l pin pin0 starcol", style: { cursor: "default" } }, "") : null,
      cols.map((c, i) => h("th", { class: (c.l ? "l" : "") + pinCls(i), onclick: () => { if (key === c.k) dir = !dir; else { key = c.k; dir = !c.l; } draw(); } },
        c.t, key === c.k ? h("span", { class: "arrow" }, dir ? "▼" : "▲") : null)));
    const body = sorted.slice(0, limit).map((r) => {
      const tr = h("tr", { class: onRow ? "click" : "", onclick: onRow ? () => onRow(r) : null });
      if (star) {
        const on = WL.has(r.code);
        tr.append(h("td", { class: "l pin pin0 starcol" }, h("button", { class: "star" + (on ? " on" : ""), title: on ? "관심종목에서 빼기" : "관심종목에 추가",
          onclick: (e) => { e.stopPropagation(); const added = WL.toggle(r.code, r["종목명"], r["종가"]); e.target.classList.toggle("on", added); toast(added ? `${r["종목명"]} 관심종목 추가` : `${r["종목명"]} 관심종목에서 뺌`); } }, "★")));
      }
      for (const [i, c] of cols.entries()) {
        const td = h("td", { class: (c.l ? "l " : "") + (c.cls ? c.cls(r) : "") + pinCls(i) });
        const out = c.f ? c.f(r) : r[c.k];
        td.append(out?.nodeType ? out : document.createTextNode(out ?? "–"));
        tr.append(td);
      }
      return tr;
    });
    wrap.append(h("div", { class: "tbl-wrap", style: { maxHeight: maxH + "px" } }, h("table", { class: "tbl" }, h("thead", {}, thead), h("tbody", {}, body))));
    const raw = (r, c) => { const x = c.v ? c.v(r) : r[c.k]; return x && typeof x === "object" ? (x.textContent ?? "") : x; };
    wrap.append(h("div", { class: "tbl-foot" }, h("span", {}, rows.length > limit ? `상위 ${limit}개 표시 / 전체 ${fmt(rows.length)}개` : `${fmt(rows.length)}개`),
      h("span", {}, hint ?? (onRow ? "행을 누르면 종목 분석 · ★ 관심종목" : "")),
      dlBar(() => ({ header: cols.map((c) => c.t), rows: sorted.map((r) => cols.map((c) => raw(r, c) ?? null)) }),
            wrap.closest(".card")?.querySelector(".card-h .t")?.textContent || "table")));
  };
  draw();
  return wrap;
}
const nameCol = { k: "종목명", t: "종목", l: true, f: (r) => h("span", {}, h("span", { class: "name" }, r["종목명"] || r.name), h("span", { class: "code" }, r.code || r["종목코드"])) };
const pctCol = (k, t = k, d = 1) => ({ k, t, f: (r) => pct(r[k], d), cls: (r) => sgn(r[k]) });
const rsCol = { k: "RS", t: "RS", f: (r) => (isNum(r.RS) ? h("span", {}, h("span", { class: "bar" }, h("i", { style: { width: r.RS + "%" } })), String(r.RS)) : "–") };
const openStock = (r) => { location.hash = `#stock/${r.code || r["종목코드"]}`; };

let toastTimer;
function toast(msg) {
  let el = $("#toast");
  if (!el) { el = h("div", { id: "toast", style: { position: "fixed", bottom: "22px", left: "50%", transform: "translateX(-50%)", background: "#0f1729",
    color: "#fff", padding: "9px 16px", borderRadius: "10px", fontSize: "13px", zIndex: 50, boxShadow: "0 4px 14px rgba(0,0,0,.18)" } }); document.body.append(el); }
  el.textContent = msg; el.style.display = "block";
  clearTimeout(toastTimer); toastTimer = setTimeout(() => (el.style.display = "none"), 2200);
}

// ---- 섹터 계산 (시총 가중) ---------------------------------------------------------
function sectorAgg(stocks, period, market, order) {
  const groups = new Map();
  for (const s of stocks) {
    if (!s["중분류"] || (market !== "전체" && s["시장"] !== market && s[market] !== true)) continue;
    if (!groups.has(s["중분류"])) groups.set(s["중분류"], []);
    groups.get(s["중분류"]).push(s);
  }
  const out = [];
  for (const [name, g] of groups) {
    const row = { 중분류: name, 대분류: g[0]["대분류"], 종목수: g.length, 시가총액: g.reduce((a, s) => a + (s["시가총액"] || 0), 0), members: g };
    for (const p of PERIODS) {
      let end = 0, start = 0;
      for (const s of g) if (isNum(s[p]) && isNum(s["시가총액"])) { end += s["시가총액"]; start += s["시가총액"] / (1 + s[p] / 100); }
      row[p] = start > 0 ? (end / start - 1) * 100 : null;
    }
    row["상승비율"] = g.filter((s) => isNum(s["1일"]) && s["1일"] > 0).length / g.length * 100;
    out.push(row);
  }
  const idx = new Map(order.map((n, i) => [n, i]));
  return out.sort((a, b) => (idx.get(a["중분류"]) ?? 99) - (idx.get(b["중분류"]) ?? 99));
}

// =================================================================================
// 페이지
// =================================================================================
async function renderMarket(v) {
  const [market, sector, stocks, snap] = await Promise.all([get("market.json"), get("sector.json"), get("stocks.json"), get("snapshot.json")]);
  v.append(ph("시장 개요", basisLabel()));
  const period = UI.get("mk.period", "6개월");
  const days = { "1개월": 31, "3개월": 92, "6개월": 183, "1년": 366, "3년": 1100 }[period];
  v.append(h("div", { class: "stack" }, seg(["1개월", "3개월", "6개월", "1년", "3년"], period, (p) => { UI.set("mk.period", p); route(); })));
  const g = h("div", { class: "grid g2 stack" });
  for (const key of ["KOSPI", "KOSDAQ"]) {
    const label = key;
    const s = market?.index?.[key];
    if (!s || !s.d.length) continue;
    const cutoff = new Date(Date.now() - days * 864e5).toISOString().slice(0, 10);
    const i0 = s.d.findIndex((d) => d >= cutoff);
    const d = s.d.slice(i0), val = s.v.slice(i0);
    const chg = (val[val.length - 1] / val[0] - 1) * 100;
    const c = card(label, `${period} ${pct(chg, 1)}`, "출처 한국은행 ECOS" + (META?.live ? ` · 오늘은 ${liveSrc()} 실시간` : ""));
    g.append(c.el);
    requestAnimationFrame(() => lineChart(c.body.appendChild(h("div", { class: "chart" })), { [label]: { d, v: val } }, { height: 290, colors: { [label]: C.series[0] }, change: true }));
  }
  v.append(g);

  // 상승·하락
  const b = market?.breadth || {};
  const c1 = card("상승·하락 종목 수", "거래가 있었던 종목 기준", `출처 ${META?.live ? liveSrc() + " 실시간 (KRX)" : "KRX"} · ${basisLabel()}`);
  v.append(c1.el);
  const mk = ["KOSPI", "KOSDAQ"].filter((m) => b[m]);
  const tot = (m) => b[m]["상승"] + b[m]["보합"] + b[m]["하락"];
  const bar = (k, color) => ({ name: k, type: "bar", stack: "a", barWidth: 30, itemStyle: { color, borderColor: "#fff", borderWidth: 2 },
    label: { show: true, color: "#fff", fontSize: 13, formatter: (p) => (b[p.name][k] / tot(p.name) > 0.07 ? `${k} ${fmt(b[p.name][k])}` : "") },
    data: mk.map((m) => b[m][k]) });
  chart(c1.body.appendChild(h("div", { class: "chart" })), {
    grid: { left: 70, right: 16, top: 26, bottom: 6 }, legend: { top: 0, left: 0, textStyle: { color: C.ink2 } },
    tooltip: { trigger: "item", formatter: (p) => `${p.name} ${p.seriesName} ${fmt(p.value)}종목 (${(p.value / tot(p.name) * 100).toFixed(1)}%)` },
    xAxis: { type: "value", show: false }, yAxis: { type: "category", data: mk, inverse: true, axisLine: { show: false }, axisTick: { show: false }, axisLabel: { color: C.ink, fontSize: 13 } },
    series: [bar("상승", C.up), bar("보합", C.flat), bar("하락", C.down)],
  }, 130);

  renderHealth(v, market);

  // 섹터 등락
  const order = (sector?.rows || []).map((r) => r["중분류"]);
  const sec = sectorAgg(stocks || [], "1일", "전체", order).sort((a, b) => (b["1일"] ?? -99) - (a["1일"] ?? -99));
  const c2 = card("섹터 등락", "1일 · WICS 중분류 27개 · 시가총액 가중", "자세히는 섹터 메뉴에서");
  v.append(c2.el);
  if (window.innerWidth < 900) {  // 좁은 화면: 이름이 겹치지 않게 가로 막대
    const asc = sec.slice().reverse();
    chart(c2.body.appendChild(h("div", { class: "chart" })), {
      grid: { left: 4, right: 46, top: 4, bottom: 4, containLabel: true }, tooltip: { trigger: "item", formatter: (p) => `${p.name}: ${pct(p.value)}` },
      xAxis: { type: "value", show: false }, yAxis: { type: "category", data: asc.map((s) => s["중분류"]), axisTick: { show: false }, axisLine: { show: false }, axisLabel: { color: C.ink, fontSize: 11.5 } },
      series: [{ type: "bar", data: asc.map((s) => ({ value: s["1일"] == null ? null : +s["1일"].toFixed(2), itemStyle: { color: s["1일"] >= 0 ? C.up : C.down, borderRadius: 3 } })),
                 label: { show: true, position: "right", formatter: (p) => pct(p.value, 1), color: C.ink2, fontSize: 10.5 } }],
    }, 22 * asc.length + 16);
  } else chart(c2.body.appendChild(h("div", { class: "chart" })), {
    grid: { left: 8, right: 8, top: 20, bottom: 8, containLabel: true }, tooltip: { trigger: "item", formatter: (p) => `${p.name}: ${pct(p.value)}` },
    xAxis: { type: "category", data: sec.map((s) => s["중분류"]), axisLabel: { rotate: 40, color: C.ink, fontSize: 11.5, interval: 0 }, axisTick: { show: false }, axisLine: { lineStyle: { color: C.axis } } },
    yAxis: { type: "value", axisLabel: { formatter: (x) => x + "%", color: C.ink2 }, splitLine: { lineStyle: { color: C.grid } } },
    series: [{ type: "bar", data: sec.map((s) => ({ value: s["1일"] == null ? null : +s["1일"].toFixed(2), itemStyle: { color: s["1일"] >= 0 ? C.up : C.down, borderRadius: 3 } })),
               label: { show: true, position: "top", formatter: (p) => (p.value > 0 ? "+" : "") + p.value.toFixed(1), color: C.ink2, fontSize: 10.5 } }],
  }, 330);

  // 섹터·테마 ETF
  const etf = await get("etf.json");
  if (etf?.length) {
    const ce = card("섹터·테마 ETF 등락률", `대표 ETF ${etf.length}종`, `출처 KRX ETF 일별 시세${META?.live ? ` · 오늘은 ${liveSrc()} 실시간` : ""} · ${basisLabel()} · 기간 등락률은 종가 기준 (분배금 미반영)`);
    v.append(ce.el);
    const EP = ["1일", "1주", "1개월", "3개월", "6개월"];
    const ep = EP.includes(UI.get("mk.etf", "1일")) ? UI.get("mk.etf", "1일") : "1일";
    ce.body.append(h("div", { class: "controls stack" }, ctl("기간", seg(EP, ep, (x) => { UI.set("mk.etf", x); route(); }))));
    const grid = h("div", { class: "grid g-2-3" });
    const chartBox = h("div", { class: "chart" });
    grid.append(chartBox, table(etf, [{ k: "테마", t: "테마", l: true }, { k: "종목명", t: "종목명", l: true, f: (r) => h("span", {}, h("span", { class: "name" }, r["종목명"]), h("span", { class: "code" }, r["종목코드"])) },
      { k: "현재가", t: META?.live ? "현재가" : "종가", f: (r) => fmt(r["현재가"]) }, ...EP.map((k) => pctCol(k, k, 2)),
      { k: "거래대금", t: "거래대금(억)", f: (r) => eokWon(r["거래대금"]) }], { sortKey: ep, maxH: 900, limit: 100 }));
    ce.body.append(grid);
    const asc = etf.filter((r) => isNum(r[ep])).sort((a, b) => a[ep] - b[ep]);
    requestAnimationFrame(() => chart(chartBox, {
      grid: { left: 4, right: 58, top: 4, bottom: 4, containLabel: true }, tooltip: { trigger: "item", formatter: (p) => `${p.name} · ${asc[p.dataIndex]["종목명"]}: ${pct(p.value)}` },
      xAxis: { type: "value", show: false }, yAxis: { type: "category", data: asc.map((r) => r["테마"]), axisTick: { show: false }, axisLine: { show: false }, axisLabel: { color: C.ink, fontSize: 12 } },
      series: [{ type: "bar", data: asc.map((r) => ({ value: +r[ep].toFixed(2), itemStyle: { color: r[ep] >= 0 ? C.up : C.down, borderRadius: 3 } })),
                 label: { show: true, position: "right", formatter: (p) => pct(p.value), color: C.ink2, fontSize: 11 } }],
    }, 26 * asc.length + 16));
  }

  // 종목 순위
  const c3 = card("종목 순위", "", `출처 ${META?.live ? liveSrc() + " 실시간 (KRX)" : "KRX"} · 행을 누르면 종목 분석, ★ 로 관심종목 추가`);
  // DB증권 실시간(키움 IP 미등록 환경)은 당일 거래량·거래대금이 없다 → 필터·정렬은 직전 거래일 거래대금으로
  const noVal = (snap || []).length > 0 && (snap || []).every((r) => !isNum(r["거래대금"])) && (snap || []).some((r) => isNum(r["전일거래대금"]));
  const vk = noVal ? "전일거래대금" : "거래대금";
  v.append(c3.el);
  const st = { m: UI.get("mk.m", "전체"), kind: UI.get("mk.kind", "거래대금"), minv: UI.get("mk.minv", 10) };
  const box = h("div");
  const draw = () => {
    box.innerHTML = "";
    const [k, desc] = { "상승률": ["등락률", true], "하락률": ["등락률", false], "거래대금": [vk, true], "시가총액": ["시가총액", true] }[st.kind];
    let rows = (snap || []).filter((r) => (noVal || r["거래량"] > 0) && (st.m === "전체" || r["시장"] === st.m) && r[vk] >= st.minv * 1e8)
      .map((r) => ({ ...r, code: r["종목코드"] }));
    rows.sort((a, b) => (desc ? b[k] - a[k] : a[k] - b[k]));
    rows = rows.slice(0, 30);
    box.append(h("div", { class: "controls stack" },
      ctl("시장", seg(["전체", "KOSPI", "KOSDAQ"], st.m, (x) => { st.m = x; UI.set("mk.m", x); draw(); })),
      ctl("순위", seg(["상승률", "하락률", "거래대금", "시가총액"], st.kind, (x) => { st.kind = x; UI.set("mk.kind", x); draw(); })),
      ctl("최소 거래대금", seg([[0, "제한 없음"], [10, "10억"], [100, "100억"]], st.minv, (x) => { st.minv = x; UI.set("mk.minv", x); draw(); }))));
    if (noVal) box.append(h("p", { class: "hint" }, "DB증권 시세에는 당일 거래대금이 없어, 거래대금 필터·순위는 직전 거래일 기준입니다."));
    box.append(table(rows, [nameCol, { k: "시장", t: "시장", l: true }, { k: "종가", t: META?.live ? "현재가" : "종가", f: (r) => fmt(r["종가"]) },
      pctCol("등락률", "등락률", 2), { k: "거래대금", t: "거래대금(억)", f: (r) => eokWon(r["거래대금"]) }, { k: "시가총액", t: "시총(조)", f: (r) => jo(r["시가총액"]) }],
      { onRow: openStock, star: true, maxH: 560 }));
  };
  draw();
  c3.body.append(box);
}

/** 시장 체력 — 이평선 위 종목 비율 · 52주 신고가/신저가 · 등락 누적선 (보통주 전 종목, 로컬 views/market.py 와 같은 계산) */
function renderHealth(v, market) {
  const H = market?.health;
  if (!H?.["전체"]?.d?.length) return;
  const m = ["전체", "KOSPI", "KOSDAQ"].includes(UI.get("mk.hm", "전체")) ? UI.get("mk.hm", "전체") : "전체";
  const s = H[m], L = s.d.length - 1, P = Math.max(0, L - 5);
  const label = (x) => (x >= 60 ? "강세" : x < 40 ? "약세" : "중립");
  const c = card("시장 체력", "보통주 전 종목 기준 · 지수가 아니라 종목 대다수가 어떤 상태인지",
    `출처 KRX (수정주가 계산) · ${basisLabel()} · 체력 점수 = 20·50·200일선 위 종목 비율의 평균, 60 이상 강세 · 40 미만 약세`);
  v.append(c.el);
  c.body.append(h("div", { class: "controls stack" }, ctl("시장", seg(["전체", "KOSPI", "KOSDAQ"], m, (x) => { UI.set("mk.hm", x); route(); }))));
  const d1 = (k) => s[k][L] - s[k][P];
  const net = s["신고가"][L] - s["신저가"][L];
  c.body.append(h("div", { class: "grid g5 stack" },
    kpi(`체력 점수 · ${label(s["체력점수"][L])}`, fmt(s["체력점수"][L]), { delta: d1("체력점수"), dtext: signed(d1("체력점수")), sub: "1주 전 대비" }),
    ...["20일선 위", "50일선 위", "200일선 위"].map((k) => kpi(`${k} 종목`, fmt(s[k][L]) + "%", { delta: d1(k), dtext: signed(d1(k)) + "%p", sub: "1주 전 대비" })),
    kpi("52주 신고가 / 신저가", `${fmt(s["신고가"][L])} / ${fmt(s["신저가"][L])}`, { tone: net, sub: `차이 ${signed(net)}종목` })));
  const g = h("div", { class: "grid g2 stack" });
  c.body.append(g);
  const b1 = h("div", {}, h("div", { class: "sub-h" }, "이평선 위 종목 비율")), ch1 = b1.appendChild(h("div", { class: "chart" }));
  const b2 = h("div", {}, h("div", { class: "sub-h" }, "52주 신고가 · 신저가 종목 수")), ch2 = b2.appendChild(h("div", { class: "chart" }));
  g.append(b1, b2);
  const b3 = h("div", {}, h("div", { class: "sub-h" }, "등락 누적선 (ADL)"),
    h("div", { class: "src", style: { marginTop: "0" } }, "매일 (상승 종목 수 − 하락 종목 수) 를 더한 선. 지수는 오르는데 이 선이 내려가면 소수 대형주만 오르는 '속 빈 상승'입니다."));
  const ch3 = b3.appendChild(h("div", { class: "chart" }));
  c.body.append(b3);
  const HC = { "20일선 위": C.series[1], "50일선 위": C.series[2], "200일선 위": C.series[0] };
  requestAnimationFrame(() => {
    const lc = lineChart(ch1, Object.fromEntries(Object.keys(HC).map((k) => [k, { d: s.d, v: s[k] }])), { height: 300, unit: "%", digits: 0, colors: HC, ref: 50 });
    lc.setOption({ yAxis: { min: 0, max: 100 } });
    const i0 = s["신고가"].findIndex((x) => x != null), dd = s.d.slice(i0);
    chart(ch2, {
      grid: { left: 8, right: 56, top: 30, bottom: 24 }, legend: { top: 0, left: 0, icon: "roundRect", itemWidth: 14, itemHeight: 4, textStyle: { color: C.ink2 } },
      xAxis: axisX({ data: dd, boundaryGap: true, axisLabel: { color: C.muted, fontSize: 11.5, ...dateTicks(dd) } }),
      yAxis: axisY({ scale: false, axisLabel: { color: C.muted, fontSize: 11.5, formatter: (x) => fmt(Math.abs(x)) } }),
      tooltip: { trigger: "axis", valueFormatter: (x) => fmt(Math.abs(x)) + "종목" },
      series: [{ name: "신고가", type: "bar", stack: "hl", data: s["신고가"].slice(i0), itemStyle: { color: C.up, borderRadius: 2 } },
               { name: "신저가", type: "bar", stack: "hl", data: s["신저가"].slice(i0).map((x) => (x == null ? null : -x)), itemStyle: { color: C.down, borderRadius: 2 } }],
    }, 300);
    const ix = market?.index?.[m === "KOSDAQ" ? "KOSDAQ" : "KOSPI"], im = new Map((ix?.d || []).map((d, i) => [d, ix.v[i]]));
    const iname = m === "KOSDAQ" ? "KOSDAQ" : "KOSPI";
    chart(ch3, {
      grid: { left: 8, right: 8, top: 30, bottom: 24, containLabel: true }, legend: { top: 0, left: 0, icon: "roundRect", itemWidth: 14, itemHeight: 4, textStyle: { color: C.ink2 } },
      xAxis: axisX({ data: s.d, axisLabel: { color: C.muted, fontSize: 11.5, ...dateTicks(s.d) } }),
      yAxis: [axisY({ position: "left", axisLabel: { color: C.muted, fontSize: 11.5, formatter: (x) => fmt(x) } }),
              axisY({ position: "right", splitLine: { show: false }, axisLabel: { color: C.muted, fontSize: 11.5, formatter: (x) => fmt(x) } })],
      tooltip: { trigger: "axis", valueFormatter: (x) => fmt(x, 0) },
      series: [{ name: "등락 누적선", type: "line", showSymbol: false, data: s["ADL"], color: C.series[3], lineStyle: { width: 2 } },
               { name: iname, type: "line", showSymbol: false, yAxisIndex: 1, connectNulls: true, data: s.d.map((d) => im.get(d) ?? null), color: C.muted, lineStyle: { width: 1.6, type: "dotted" } }],
    }, 280);
  });
}

/** 업종 로테이션 맵 (RRG 방식) — sector.json 의 rotation (build.py, analytics.sector_rotation 과 같은 계산) */
const QUAD = { 주도: [C.up, "rgba(229,56,59,.06)", "시장보다 강하고 더 강해지는 중"], 약화: [C.series[1], "rgba(240,140,0,.06)", "아직 강하지만 힘이 빠지는 중"],
  소외: [C.down, "rgba(30,111,217,.06)", "시장보다 약하고 더 약해지는 중"], 개선: [C.series[2], "rgba(18,163,127,.06)", "아직 약하지만 좋아지는 중"] };
/** 겹치는 번호 배지를 화면 픽셀 기준 minPx 이상 떨어지게 조금씩 밀어낸 위치 (축 0~100, 그림 w×h px).
 *  로컬 ui.spread_points 와 같은 계산. */
function spreadPoints(pts, w, h, minPx = 23) {
  const sx = w / 100, sy = h / 100, pad = minPx / 2;
  const p = pts.map(([x, y]) => [x * sx, y * sy]);
  for (let it = 0; it < 300; it++) {
    let moved = false;
    for (let i = 0; i < p.length; i++) for (let j = i + 1; j < p.length; j++) {
      let dx = p[j][0] - p[i][0], dy = p[j][1] - p[i][1], d = Math.hypot(dx, dy);
      if (d >= minPx) continue;
      if (d < 1e-6) { const a = ((i * 7 + j * 13) % 360) * Math.PI / 180; dx = Math.cos(a); dy = Math.sin(a); d = 1; }
      const push = (minPx - d) / 2 + 0.1, ux = dx / d, uy = dy / d;
      p[i][0] -= ux * push; p[i][1] -= uy * push; p[j][0] += ux * push; p[j][1] += uy * push; moved = true;
    }
    for (const q of p) { q[0] = Math.min(Math.max(q[0], pad), 100 * sx - pad); q[1] = Math.min(Math.max(q[1], pad), 100 * sy - pad); }
    if (!moved) break;
  }
  return p.map(([x, y]) => [x / sx, y / sy]);
}

/** 업종 로테이션 맵 (RRG) — 두 축 0~100, 50 = 시장과 같음. 점 위에 이름 대신 번호 배지, 옆(휴대폰은 아래)에 번호 목록. */
function renderRotation(v, R, rows, onPick, membersBox, o = {}) {
  if (!R?.sectors) return;
  const { key = "sec", label = "업종", cls = "WICS 중분류", src = "KRX 수정주가로 계산한 업종 시가총액 가중 지수 ÷ 분류된 전 종목 지수" } = o;
  const L = R.d.length - 1, md = R.d[L].slice(5).replace("-", "/");
  const tails = UI.get(key + ".tail", false);
  const names = Object.keys(R.sectors).sort((a, b) => R.sectors[b].ratio[L] - R.sectors[a].ratio[L]);  // 번호 = RS-Ratio 높은 순
  const num = new Map(names.map((n, i) => [n, i + 1]));
  const c = card(`${label} 로테이션 맵 (RRG)`, `${cls} · 두 축 0~100, 50 = 시장과 같음 · ${md} 기준`,
    `${src} · 원 RS-Ratio = 100 × 상대강도 ÷ ${R.n}일 평균, 원 RS-Momentum = 100 × 원 RS-Ratio ÷ ${R.m}일 전 값 (RRG 공개 근사식) · 0~100 점수 = 원점수를 최근 1년 표준편차로 표준화해 정규분포 누적확률로 바꾼 값, 50 = 시장과 같음 · 업종은 보통 주도 → 약화 → 소외 → 개선 → 주도 순서로 시계 방향으로 돕니다`);
  v.append(c.el);
  c.body.append(h("div", { class: "controls stack" }, ctl("꼬리 (최근 4주 궤적, 5거래일 간격)", seg([[false, "끄기"], [true, "켜기"]], tails, (x) => { UI.set(key + ".tail", x); route(); })),
    h("div", { class: "src", style: { marginTop: 0, paddingBottom: "8px" } }, "점의 번호는 목록·표의 번호와 같습니다. 점·목록·표를 누르면 맵 바로 아래에 그 업종 구성 종목이 나옵니다. 겹치는 점은 조금 떨어뜨려 그리고 실제 위치를 가는 선으로 잇습니다.")));
  const g = h("div", { class: "grid g-3-2" });
  c.body.append(g);
  const box = h("div", { class: "chart" }), list = h("div", { class: "rrg-list" });
  g.append(box, list);
  // 번호 목록 — 구역별
  for (const q of ["주도", "개선", "약화", "소외"]) {
    const items = names.filter((n) => R.sectors[n].q[L] === q);
    if (!items.length) continue;
    list.append(h("div", { class: "rrg-q", style: { color: QUAD[q][0] } }, q, h("span", {}, ` ${QUAD[q][2]} · ${items.length}`)));
    for (const n of items) list.append(h("div", { class: "rrg-i", style: { cursor: "pointer" }, onclick: () => onPick?.(n, "목록") }, h("b", { style: { background: QUAD[q][0] } }, String(num.get(n))), h("span", { class: "nm" }, n),
      h("span", { class: "sc" }, `${fmt(R.sectors[n].ratio[L])} · ${fmt(R.sectors[n].momentum[L])}`)));
  }
  const H = Math.min(620, Math.max(400, window.innerWidth * 0.42));
  requestAnimationFrame(() => {
    const W = box.clientWidth, grid = { left: 44, right: 14, top: 10, bottom: 46 };
    const spread = spreadPoints(names.map((n) => [R.sectors[n].ratio[L], R.sectors[n].momentum[L]]), W - grid.left - grid.right, H - grid.top - grid.bottom, W < 500 ? 21 : 23);
    const area = (name, x0, x1, y0, y1) => [{ coord: [x0, y0], itemStyle: { color: QUAD[name][1] }, label: { show: true, formatter: name, color: QUAD[name][0], fontWeight: 700, fontSize: 13,
      position: x1 > 50 ? (y1 > 50 ? "insideTopRight" : "insideBottomRight") : (y1 > 50 ? "insideTopLeft" : "insideBottomLeft") } }, { coord: [x1, y1] }];
    const series = [{ type: "line", data: [], markArea: { silent: true, data: [area("주도", 50, 100, 50, 100), area("약화", 50, 100, 0, 50), area("소외", 0, 50, 0, 50), area("개선", 0, 50, 50, 100)] },
      markLine: { silent: true, symbol: "none", label: { show: false }, lineStyle: { color: C.axis, type: "solid" }, data: [{ xAxis: 50 }, { yAxis: 50 }] } }];
    names.forEach((n, i) => {
      const s = R.sectors[n], col = QUAD[s.q[L]][0], x = s.ratio[L], y = s.momentum[L], [bx, by] = spread[i];
      if (tails) series.push({ type: "line", silent: true, data: s.ratio.map((r, k) => [r, s.momentum[k]]), color: col, lineStyle: { width: 1.2, opacity: 0.55 }, symbolSize: 4, itemStyle: { opacity: 0.55 } });
      if (Math.abs(bx - x) + Math.abs(by - y) > 0.3) {
        series.push({ type: "line", silent: true, data: [[x, y], [bx, by]], color: col, lineStyle: { width: 1 }, symbol: "none" });
        series.push({ type: "scatter", silent: true, data: [[x, y]], symbolSize: 5, itemStyle: { color: col } });
      }
      series.push({ name: n, type: "scatter", data: [{ value: [bx, by], real: [x, y], raw: s.raw?.[L] }], symbolSize: W < 500 ? 19 : 21, z: 5,
        itemStyle: { color: col, borderColor: "#fff", borderWidth: 1.5 }, label: { show: true, formatter: String(num.get(n)), color: "#fff", fontSize: 10.5, fontWeight: 700 } });
    });
    chart(box, {
      grid: { ...grid, containLabel: false },
      xAxis: { type: "value", min: 0, max: 100, interval: 10, name: "RS-Ratio (시장 대비 강도) →", nameLocation: "middle", nameGap: 26, nameTextStyle: { color: C.ink2 },
               axisLabel: { color: C.muted, formatter: (x) => fmt(x) }, splitLine: { lineStyle: { color: C.grid, type: [2, 3] } } },
      yAxis: { type: "value", min: 0, max: 100, interval: 10, name: "RS-Momentum (강도 변화) →", nameLocation: "middle", nameGap: 30, nameTextStyle: { color: C.ink2 },
               axisLabel: { color: C.muted, formatter: (x) => fmt(x) }, splitLine: { lineStyle: { color: C.grid, type: [2, 3] } } },
      tooltip: { trigger: "item", formatter: (p) => (p.data?.real ? `<b>${num.get(p.seriesName)}. ${p.seriesName}</b><br>RS-Ratio ${p.data.real[0].toFixed(1)} · RS-Momentum ${p.data.real[1].toFixed(1)}${p.data.raw ? `<br>원점수 ${p.data.raw[0]} · ${p.data.raw[1]}` : ""}` : "") },
      series,
    }, H).on("click", (p) => { if (p.seriesType === "scatter" && p.data?.real) onPick?.(p.seriesName, "맵"); });
    list.style.maxHeight = W < 500 ? "" : H + "px";
  });
  const ret = new Map((rows || []).map((r) => [r["중분류"], r]));
  const order = { 주도: 0, 개선: 1, 약화: 2, 소외: 3 };
  const trows = names.map((n) => ({ no: num.get(n), 업종: n, 구역: R.sectors[n].q[L], 전: R.sectors[n].q[0], ratio: R.sectors[n].ratio[L], momentum: R.sectors[n].momentum[L],
    "1주": ret.get(n)?.["1주"], "1개월": ret.get(n)?.["1개월"], ord: order[R.sectors[n].q[L]] * 1000 - R.sectors[n].ratio[L] }));
  if (membersBox) v.append(membersBox);  // RRG 바로 아래에 구성 종목
  const tc = card(`${label} RRG 표`, "행을 누르면 위에 구성 종목이 나옵니다 · # = 맵의 번호");
  v.append(tc.el);
  tc.body.append(h("div", {}, table(trows, [{ k: "no", t: "#", f: (r) => String(r.no) }, { k: "업종", t: label, l: true }, { k: "구역", t: "구역", l: true, f: (r) => h("b", { style: { color: QUAD[r.구역][0] } }, r.구역) },
    { k: "전", t: "4주 전", l: true }, { k: "ratio", t: "RS-Ratio (0~100)", f: (r) => r.ratio.toFixed(1) }, { k: "momentum", t: "RS-Momentum (0~100)", f: (r) => r.momentum.toFixed(1) },
    pctCol("1주", "1주"), pctCol("1개월", "1개월"), { k: "ord", t: "설명", l: true, f: (r) => QUAD[r.구역][2] }], { sortKey: "ord", desc: false, maxH: 34 * names.length + 60, onRow: (r) => onPick?.(r.업종, "RRG 표"), hint: "행을 누르면 맵 아래에 구성 종목" })));
  return names[0];
}

async function renderSector(v) {
  const [stocks, sector] = await Promise.all([get("stocks.json"), get("sector.json")]);
  v.append(ph("섹터", `WICS 중분류 27개 · 시가총액 가중 수익률 · 수정주가 · ${basisLabel()}`));
  renderSectorView(v, { stocks, sector });
}

/** 섹터 화면 (국내 = stocks.json · sector.json / 미국 = us.json sector, us: true). 시가총액 맵 · 히트맵 · 표 · RRG · 구성 종목. */
function renderSectorView(v, { stocks, sector, us = false }) {
  const K = us ? "ussec" : "sec";
  const st = { p: UI.get(K + ".p", "1일"), m: UI.get(K + ".m", "전체"), size: UI.get(K + ".size", "제곱근"), n: UI.get(K + ".n", 15) };
  const set = (k, x) => { st[k] = x; UI.set(K + "." + k, x); route(); };
  const mkts = us ? ["전체", "S&P500", "나스닥100"] : ["전체", "KOSPI", "KOSDAQ"];
  if (!mkts.includes(st.m)) st.m = "전체";
  const capTxt = (x) => (us ? `$${fmt(x / 1e9)}B` : `${jo(x)}조`);
  const top3 = (r) => r?.members?.slice().sort((a, b) => b["시가총액"] - a["시가총액"]).slice(0, 3).map((s) => s["종목명"]).join(" · ");
  v.append(h("section", { class: "card" }, h("div", { class: "controls" },
    ctl("기간", seg(PERIODS, st.p, (x) => set("p", x))), ctl(us ? "지수" : "시장", seg(mkts, st.m, (x) => set("m", x))),
    ctl("칸 크기", seg(["제곱근", "시가총액"], st.size, (x) => set("size", x))),
    ctl("섹터별 종목 수", seg([5, 10, 15, 25], st.n, (x) => set("n", x))))));
  const order = us ? sector?.order || [] : (sector?.rows || []).map((r) => r["중분류"]);
  const rows = sectorAgg(stocks || [], st.p, st.m, order);
  const valid = rows.filter((r) => isNum(r[st.p]));
  const best = valid.reduce((a, b) => (b[st.p] > a[st.p] ? b : a), valid[0]);
  const worst = valid.reduce((a, b) => (b[st.p] < a[st.p] ? b : a), valid[0]);
  v.append(h("div", { class: "grid g4 stack" },
    kpi(`강한 섹터 · ${st.p}`, best?.["중분류"] ?? "–", { delta: best?.[st.p], dtext: pct(best?.[st.p]), sub: us ? top3(best) : best?.["대분류"] }),
    kpi(`약한 섹터 · ${st.p}`, worst?.["중분류"] ?? "–", { delta: worst?.[st.p], dtext: pct(worst?.[st.p]), sub: us ? top3(worst) : worst?.["대분류"] }),
    kpi("상승 섹터", `${valid.filter((r) => r[st.p] > 0).length} / ${rows.length}`, { sub: `${st.p} 시총 가중 수익률 기준` }),
    us ? kpi("기준일 (미국 종가)", sector?.asof || "–", { sub: `${fmt(rows.reduce((a, r) => a + r["종목수"], 0))}종목 · GICS 11개 섹터` })
       : kpi("분류 기준일", ymd(sector?.asof), { sub: `${fmt(rows.reduce((a, r) => a + r["종목수"], 0))}종목 · 우선주·스팩 등 미분류 제외` })));

  // 트리맵
  const cap = COLOR_CAP[st.p];
  const size = (x) => (st.size === "제곱근" ? Math.sqrt(x) : x);
  const tm = card("시가총액 맵", `크기 = ${st.size === "제곱근" ? "시가총액 제곱근" : "시가총액"} · 색 = ${st.p} 수익률 · 섹터를 누르면 확대`,
    us ? `출처 ${usDaily()} 일봉(수정주가) · GICS 섹터 SSGA 섹터 SPDR ETF 보유 종목 · 시가총액 나스닥 종목 검색 자료 · 색 범위 ±${cap}%`
       : `출처 KRX · 키움 · WICS 분류 FnGuide (${ymd(sector?.asof)}) · 색 범위 ±${cap}%`);
  v.append(tm.el);
  const data = rows.map((r) => ({
    name: r["중분류"], value: r.members.slice().sort((a, b) => b["시가총액"] - a["시가총액"]).slice(0, st.n).reduce((a, s) => a + size(s["시가총액"] || 0), 0),
    // 섹터 = 흰 바탕 머리띠 + 이름 · 섹터 등락 (트레이딩뷰처럼). 종목 칸만 등락 색.
    ret: r[st.p], itemStyle: { color: "#fff", borderColor: "#fff" },
    upperLabel: { show: true, height: 22, color: C.ink, fontSize: 12.5, fontWeight: 700, padding: [0, 4],
      formatter: `{n|${r["중분류"]} ›}  {${sgn(r[st.p])}|${pct(r[st.p])}}`,
      rich: { n: { color: C.ink, fontWeight: 700, fontSize: 12.5 }, up: { color: C.up, fontWeight: 700 }, down: { color: C.down, fontWeight: 700 }, flat: { color: C.ink2, fontWeight: 700 } } },
    children: r.members.slice().sort((a, b) => b["시가총액"] - a["시가총액"]).slice(0, st.n).map((s) => ({
      name: s["종목명"], code: s.code, value: size(s["시가총액"] || 0), ret: s[st.p], cap: s["시가총액"], price: s["종가"],
      itemStyle: { color: divergeColor(s[st.p], cap) },
      label: { color: textOn(s[st.p], cap) },
    })),
  }));
  const tmc = chart(tm.body.appendChild(h("div", { class: "chart" })), {
    tooltip: { trigger: "item", formatter: (p) => p.data.code ? `<b>${p.name}</b> ${p.data.code}<br>${st.p} ${pct(p.data.ret)}<br>${us ? `종가 $${fmt(p.data.price, 2)}` : `현재가 ${fmt(p.data.price)}원`} · 시총 ${capTxt(p.data.cap)}`
      : `<b>${p.name}</b><br>${st.p} ${pct(p.data.ret)} · 시총 가중` },
    series: [{ type: "treemap", name: "전체", data, roam: false, nodeClick: "zoomToNode", breadcrumb: { show: true, bottom: 4, itemStyle: { color: "#eef0f3", textStyle: { color: C.ink } } },
      top: 4, left: 2, right: 2, bottom: 34, visibleMin: 300, leafDepth: 2,
      label: { show: true, fontFamily: FONT, fontSize: 12.5, fontWeight: 600, formatter: (p) => (p.data && "ret" in p.data ? `{n|${p.name}}\n${pct(p.data.ret)}` : ""), rich: { n: { fontWeight: 700, fontSize: 12.5 } } },
      upperLabel: { show: true, height: 22 },
      levels: [{ itemStyle: { borderWidth: 0, gapWidth: 6 } }, { itemStyle: { borderColor: "#fff", borderWidth: 2, gapWidth: 1 }, upperLabel: { show: true } }] }],
  }, Math.min(720, Math.max(460, window.innerWidth * 0.5)));
  if (!us) tmc.on("dblclick", (p) => p.data?.code && openStock(p.data));

  // 히트맵 + 표
  const g = h("div", { class: "grid g-2-3 stack" });
  const hm = card("기간별 섹터 수익률", "색 진하기는 기간별 범위에 맞춤");
  const tb = card("섹터 표", "행을 누르면 아래에 구성 종목");
  g.append(hm.el, tb.el); v.append(g);
  const ys = rows.map((r) => r["중분류"]);
  chart(hm.body.appendChild(h("div", { class: "chart" })), {
    grid: { left: 8, right: 8, top: 26, bottom: 4, containLabel: true }, tooltip: { trigger: "item", formatter: (p) => `${ys[p.value[1]]} · ${PERIODS[p.value[0]]}: ${pct(p.data.raw)}` },
    xAxis: { type: "category", data: PERIODS, position: "top", axisTick: { show: false }, axisLine: { show: false }, axisLabel: { color: C.ink, fontSize: 12 } },
    yAxis: { type: "category", data: ys, inverse: true, axisTick: { show: false }, axisLine: { show: false }, axisLabel: { color: C.ink, fontSize: 12 } },
    series: [{ type: "heatmap", data: rows.flatMap((r, y) => PERIODS.map((p, x) => ({ value: [x, y, r[p]], raw: r[p],
      itemStyle: { color: divergeColor(r[p], COLOR_CAP[p]), borderColor: "#fff", borderWidth: 2 },
      label: { show: true, formatter: () => (isNum(r[p]) ? (r[p] > 0 ? "+" : "") + r[p].toFixed(1) + "%" : "–"), color: textOn(r[p], COLOR_CAP[p]), fontSize: 11.5, fontWeight: 600 } }))) }],
  }, 30 * rows.length + 40);
  const membersBox = h("div");
  const showMembers = (r, how = "", scroll = false) => {
    membersBox.innerHTML = "";
    const c = card(`${r["중분류"]} 구성 종목`, `${us ? "GICS" : r["대분류"]} · ${r["종목수"]}종목 · 시가총액 순${how ? ` · ${how}에서 고름` : " · 맵의 점이나 표의 행을 누르면 바뀝니다"}`);
    c.body.append(us ? table(r.members, [nameCol, { k: "업종", t: "업종", l: true }, { k: "시장", t: "지수", l: true }, { k: "종가", t: "종가 ($)", f: (x) => fmt(x["종가"], 2) },
      ...PERIODS.map((p) => pctCol(p, p)), { ...rsCol, t: "RS 3개월" }, { k: "시가총액", t: "시총($B)", f: (x) => fmt(x["시가총액"] / 1e9) }], { sortKey: "시가총액", maxH: 480, hint: "" })
      : table(r.members, [nameCol, { k: "시장", t: "시장", l: true }, { k: "종가", t: META?.live ? "현재가" : "종가", f: (x) => fmt(x["종가"]) },
      ...PERIODS.map((p) => pctCol(p, p)), rsCol, { k: "시가총액", t: "시총(조)", f: (x) => jo(x["시가총액"]) }], { sortKey: "시가총액", onRow: openStock, star: true, maxH: 480 }));
    membersBox.append(c.el);
    if (scroll) membersBox.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  tb.body.append(table(rows, [{ k: "중분류", t: "섹터", l: true, f: (r) => h("span", { class: "name" }, r["중분류"]) }, { k: "종목수", t: "종목" },
    { k: "시가총액", t: us ? "시총($B)" : "시총(조)", f: (r) => (us ? fmt(r["시가총액"] / 1e9) : fmt(r["시가총액"] / 1e12, 1)) }, ...PERIODS.slice(0, 5).map((p) => pctCol(p, p)),
    { k: "상승비율", t: "당일 상승", f: (r) => fmt(r["상승비율"]) + "%" }], { onRow: (r) => showMembers(r, "섹터 표", true), maxH: 30 * rows.length + 60, hint: "행을 누르면 RRG 아래에 구성 종목" }));
  // 구성 종목은 RRG 맵 바로 아래 — 맵의 점 · RRG 표의 행 · 위 섹터 표의 행 어느 것을 눌러도 바뀐다
  const byName = new Map(rows.map((r) => [r["중분류"], r]));
  const pick = (name, how) => { const r = byName.get(name); if (r) showMembers(r, how, true); };
  const first = renderRotation(v, sector?.rotation, rows, pick, membersBox, us ? { key: "ussec", label: "섹터", cls: "GICS 섹터",
    src: `${liveSrc()} 수정주가로 계산한 섹터 시가총액 가중 지수 ÷ 전체(S&P 500 + 나스닥100) 지수 (주식 수 일정 가정)` } : {});
  if (byName.has(first)) showMembers(byName.get(first)); else if (best) showMembers(best);
}

async function renderFlow(v) {
  const [flow, stocks] = await Promise.all([get("flow.json"), get("stocks.json")]);
  v.append(ph("수급", `투자자별 순매수 · ${liveSrc()} · KRX 거래분 · 단위 억원 · ${basisLabel()}`));
  const st = { m: UI.get("fl.m", "KOSPI"), n: UI.get("fl.n", 20), inv: UI.get("fl.inv", "외국인"), w: UI.get("fl.w", "5"), rk: UI.get("fl.rk", "5"), tm: UI.get("fl.tm", "KOSPI") };
  const set = (k, x) => { st[k] = x; UI.set("fl." + k, x); route(); };
  renderFlowToday(v, flow?.today, stocks, st, set);
  renderSurge(v, flow?.surge, stocks);
  v.append(h("div", { class: "controls stack" }, ctl("시장", seg(["KOSPI", "KOSDAQ"], st.m, (x) => set("m", x))),
    ctl("기간", seg([[20, "20일"], [60, "60일"]], st.n, (x) => set("n", x)))));
  const f = flow?.[st.m];
  if (!f?.daily) { v.append(h("div", { class: "note" }, "수급 데이터가 없습니다.")); return; }
  const n = st.n, d = f.daily.d.slice(-n), col = (k) => f.daily[k].slice(-n), last = d.length - 1;
  v.append(h("div", { class: "grid g4 stack" }, ["개인", "외국인", "기관계", "연기금"].map((k) => {
    const s = col(k), sum = s.reduce((a, x) => a + x, 0);
    return kpi(`${k} · ${d[last].slice(5).replace("-", "/")}`, eok(s[last]), { tone: s[last], sub: `${n}거래일 누적 ${eok(sum)}` });
  })));
  const g = h("div", { class: "grid g-3-2 stack" });
  const c1 = card(`${st.m} 누적 순매수`, `최근 ${n}거래일`, `${isDB() ? "출처 DB증권 U05 (그날 장중 기록의 마지막 값) · 그 전은 키움 ka10051 저장분" : "출처 키움 ka10051"} · ${d[0]} ~ ${d[last]}`);
  const c2 = card("일별 순매수", "억원");
  g.append(c1.el, c2.el); v.append(g);
  const cum = (k) => col(k).reduce((a, x) => (a.push((a.length ? a[a.length - 1] : 0) + x), a), []);
  requestAnimationFrame(() => {
    lineChart(c1.body.appendChild(h("div", { class: "chart" })), Object.fromEntries(["개인", "외국인", "기관계"].map((k) => [k, { d, v: cum(k) }])),
      { height: 360, unit: "억", digits: 0, colors: C.inv, zero: true });
    const grids = ["개인", "외국인", "기관계"];
    chart(c2.body.appendChild(h("div", { class: "chart" })), {
      grid: grids.map((_, i) => ({ left: 8, right: 64, top: 18 + i * 115, height: 88 })),
      title: grids.map((k, i) => ({ text: k, left: 4, top: i * 115, textStyle: { fontSize: 12, color: C.ink2, fontWeight: 500 } })),
      xAxis: grids.map((_, i) => axisX({ gridIndex: i, data: d, boundaryGap: true, axisLabel: { show: i === 2, color: C.ink2, fontSize: 11, ...dateTicks(d) } })),
      yAxis: grids.map((_, i) => axisY({ gridIndex: i, scale: false, splitNumber: 2, axisLabel: { color: C.ink2, fontSize: 10.5, formatter: (x) => fmt(x) } })),
      tooltip: { trigger: "axis", valueFormatter: (x) => eok(x) },
      series: grids.map((k, i) => ({ name: k, type: "bar", xAxisIndex: i, yAxisIndex: i, data: col(k).map((x) => ({ value: x, itemStyle: { color: x >= 0 ? C.up : C.down, borderRadius: 3 } })) })),
    }, 370);
  });

  renderSpotFutures(v, flow?.spotfut, n);

  // 프로그램 매매 — 시간대별(오늘, 장 전이면 직전 거래일) · 최근 n거래일 누적
  const PG = ["차익", "비차익", "합계"], PGC = { 차익: C.series[3], 비차익: C.series[1], 합계: C.ink };
  const pg = f.program || {};
  const gp = h("div", { class: "grid g-3-2 stack" });
  v.append(gp);
  if (pg.tm?.t?.length) {
    const L = pg.tm.t.length - 1, pd = pg.tm.day, wd = "일월화수목금토"[new Date(`${ymd(pd)}T00:00:00`).getDay()];
    const cp = card(`${st.m} 프로그램 매매 · ${pd.slice(4, 6)}/${pd.slice(6)} (${wd})`, `시간대별 누적 순매수 · ${pg.tm.t[L]} 기준`,
      "출처 키움 ka90005 (1분 단위) · 차익 = 선물·현물 가격차를 노린 바스켓 매매, 비차익 = 그 밖의 바스켓 매매 (주로 외국인·기관의 대량 주문) · 단위 억원" + (isDB() ? KIWOOM_ONLY : ""));
    gp.append(cp.el);
    cp.body.append(h("div", { class: "grid g3 stack" }, PG.map((k) => kpi(k, eok(pg.tm[k][L]), { tone: pg.tm[k][L], small: true }))));
    const box = cp.body.appendChild(h("div", { class: "chart" }));
    requestAnimationFrame(() => intradayChart(box, pg.tm, PG, { day: pd, height: 330, colors: PGC }));
  } else gp.append(card(`${st.m} 프로그램 매매`, "데이터 없음").el);
  if (pg.daily?.d?.length) {
    const dn = pg.daily.d.slice(-n), cumP = (k) => pg.daily[k].slice(-n).reduce((a, x) => (a.push((a.length ? a[a.length - 1] : 0) + x), a), []);
    const cd = card("프로그램 매매 누적", `최근 ${n}거래일`, `출처 키움 ka90010 · ${dn[0]} ~ ${dn[dn.length - 1]}${isDB() ? KIWOOM_ONLY : ""}`);
    gp.append(cd.el);
    const box = cd.body.appendChild(h("div", { class: "chart" }));
    requestAnimationFrame(() => lineChart(box, Object.fromEntries(PG.map((k) => [k, { d: dn, v: cumP(k) }])), { height: 404, unit: "억", digits: 0, colors: PGC, zero: true }));
  }

  // 업종별
  const c3 = card("업종별 순매수", "", (isDB() ? "출처 DB증권 [실시간]업종별투자자 U05 · KRX 업종 분류 · 로컬 대시보드가 켜져 있던 날만 기록" : "출처 키움 ka10051 · 키움 업종 분류") + " · 겹치는 집계 업종 제외");
  v.append(c3.el);
  c3.body.append(h("div", { class: "controls stack" }, ctl("투자자", seg(["외국인", "기관계", "개인", "연기금", "투신", "금융투자"], st.inv, (x) => set("inv", x))),
    ctl("합산 기간", seg([["1", "1일"], ["5", "5일"], ["20", "20일"]], st.w, (x) => set("w", x)))));
  const sec = f.sector?.[st.w];
  if (sec) {
    const pairs = sec["업종"].map((u, i) => [u, sec[st.inv][i]]).sort((a, b) => a[1] - b[1]);
    chart(c3.body.appendChild(h("div", { class: "chart" })), {
      grid: { left: 8, right: 70, top: 4, bottom: 4, containLabel: true }, tooltip: { trigger: "item", formatter: (p) => `${p.name}: ${eok(p.value)}` },
      xAxis: { type: "value", show: false }, yAxis: { type: "category", data: pairs.map((p) => p[0]), axisTick: { show: false }, axisLine: { show: false }, axisLabel: { color: C.ink, fontSize: 12 } },
      series: [{ type: "bar", data: pairs.map((p) => ({ value: p[1], itemStyle: { color: p[1] >= 0 ? C.up : C.down, borderRadius: 3 } })),
                 label: { show: true, position: "right", formatter: (p) => eok(p.value), color: C.ink2, fontSize: 11 } }],
    }, 24 * pairs.length + 20);
  }

  // 순매수 상위
  const c4 = card("기관·외국인 순매수 상위", "합산 순매수 순 · ETF 제외", `${isDB() ? "출처 DB증권 일별종목별투자자 · 시가총액 상위 200종목 중" : "출처 키움 ka10131"} · 연속은 연속 순매수 일수 (음수는 연속 순매도)`);
  v.append(c4.el);
  c4.body.append(h("div", { class: "controls stack" }, ctl("기간", seg([["1", "1일"], ["5", "5일"], ["20", "20일"]], st.rk, (x) => set("rk", x)))));
  const known = new Map((stocks || []).map((s) => [s.code, s]));
  const rows = (f.rank?.[st.rk] || []).filter((r) => known.has(r["종목코드"])).map((r) => ({ ...r, code: r["종목코드"], RS: known.get(r["종목코드"]).RS, 종가: known.get(r["종목코드"])["종가"] }));
  c4.body.append(table(rows.slice(0, 30), [nameCol, pctCol("기간등락률", "기간 등락률", 2),
    { k: "합계", t: "합계(억)", f: (r) => signed(r["합계"]), cls: (r) => sgn(r["합계"]) }, { k: "외국인", t: "외국인(억)", f: (r) => signed(r["외국인"]), cls: (r) => sgn(r["외국인"]) },
    { k: "기관", t: "기관(억)", f: (r) => signed(r["기관"]), cls: (r) => sgn(r["기관"]) },
    { k: "외국인연속", t: "외국인 연속", f: (r) => `${fmt(r["외국인연속"])}일`, cls: (r) => sgn(r["외국인연속"]) },
    { k: "기관연속", t: "기관 연속", f: (r) => `${fmt(r["기관연속"])}일`, cls: (r) => sgn(r["기관연속"]) }, rsCol],
    { sortKey: "합계", onRow: openStock, star: true }));
}

/** 장중 수급 급변 — 프로그램·외국인·기관계 순매수가 최근 약 30분 사이 크게 늘거나 줄어든 종목 (build.py build_surge) */
function renderSurge(v, S, stocks) {
  if (!S) return;
  const st = { m: UI.get("fl.sgm", "KOSPI"), k: UI.get("fl.sgk", "프로그램") };
  const c = card("장중 수급 급변 종목", "최근 약 30분 사이 순매수가 크게 늘거나 줄어든 종목 · 단위 억원",
    "출처 키움 ka90003 (프로그램 순매수 상위) · ka10065 (장중 외국인·기관계 잠정 순매수 상위) · 업데이트 때마다 상위·하위 목록을 기록해 비교 · 외국인·기관계는 증권사 잠정 집계라 확정치와 다를 수 있음" + (isDB() ? KIWOOM_ONLY : ""));
  v.append(c.el);
  c.body.append(h("div", { class: "controls stack" }, ctl("시장", seg(["KOSPI", "KOSDAQ"], st.m, (x) => { UI.set("fl.sgm", x); route(); })),
    ctl("주체", seg(["프로그램", "외국인", "기관계"], st.k, (x) => { UI.set("fl.sgk", x); route(); }))));
  const d = S[st.m]?.[st.k];
  if (!d) { c.body.append(h("div", { class: "empty" }, "데이터가 없습니다.")); return; }
  const hasChg = d.rows.some((r) => isNum(r.chg)), key = hasChg ? "chg" : "net";
  c.body.append(h("div", { class: "src", style: { marginTop: 0 } }, hasChg ? `${d.t0} → ${d.t} 사이 변화` : d.t ? `${d.t} 기록 1회뿐 — 다음 업데이트부터 변화가 나옵니다.` : "오늘 장중 기록이 없어 '변화' 없이 마지막 누적 순매수 순위만 보여 줍니다."));
  const known = new Map((stocks || []).map((s) => [s.code, s]));
  const rows = d.rows.map((r) => ({ ...r, 등락률: known.get(r.code)?.["등락률"], 종가: known.get(r.code)?.["종가"] }));
  const g = h("div", { class: "grid g2" });
  c.body.append(g);
  for (const [up, label] of [[true, hasChg ? "순매수 급증" : "누적 순매수 상위"], [false, hasChg ? "순매도 급증" : "누적 순매도 상위"]]) {
    const top = rows.filter((r) => isNum(r[key]) && (up ? r[key] > 0 : r[key] < 0)).sort((a, b) => (up ? b[key] - a[key] : a[key] - b[key])).slice(0, 15);
    g.append(h("div", {}, h("div", { class: "sub-h" }, label), table(top, [nameCol, pctCol("등락률", "등락률", 2),
      { k: "chg", t: "30분 변화(억)", f: (r) => (isNum(r.chg) ? signed(r.chg, 1) : "–"), cls: (r) => sgn(r.chg) },
      { k: "net", t: "당일 누적(억)", f: (r) => signed(r.net, 1), cls: (r) => sgn(r.net) }], { sortKey: key, desc: up, onRow: openStock, star: true, maxH: 600 })));
  }
}

/** 현물 · 선물 수급 — 같은 투자자의 현물(코스피·코스닥)과 코스피200 선물 순매수 (build.py build_spot_futures, 다음 금융) */
function renderSpotFutures(v, S, n) {
  if (!S?.times) return;
  const inv = ["외국인", "기관계", "개인"].includes(UI.get("fl.sfi", "외국인")) ? UI.get("fl.sfi", "외국인") : "외국인";
  const COL = { "코스피 현물": C.series[0], "코스닥 현물": C.series[2], "코스피200 선물": C.series[4] };
  const md = `${S.day.slice(4, 6)}/${S.day.slice(6)}`;
  const c = card("현물 · 선물 수급", "같은 투자자의 현물(KOSPI·KOSDAQ)과 KOSPI200 선물 순매수 · 단위 억원",
    "출처 다음 금융 투자주체별 매매동향 (KRX 집계, 공식 API 아님) · 선물은 KOSPI200 선물 (KOSDAQ150 선물 투자자별 자료는 공개 출처 없음) · 선물 금액 = 약정대금 기준 순매수 · 현물·선물을 같은 방향으로 사면 방향성 베팅, 반대로 하면 헤지(위험 상쇄) 성격이 강합니다");
  v.append(c.el);
  c.body.append(h("div", { class: "controls stack" }, ctl("투자자", seg(["외국인", "기관계", "개인"], inv, (x) => { UI.set("fl.sfi", x); route(); }))));
  const last = (k) => { const s = S.times[k]; return s ? s[inv][s[inv].length - 1] : null; };
  const lt = (k) => (S.times[k] ? S.times[k].t[S.times[k].t.length - 1] + " 기준" : "자료 없음");
  const ks = last("코스피 현물"), kf = last("코스피200 선물");
  const both = isNum(ks) && isNum(kf) ? ks + kf : null;
  c.body.append(h("div", { class: "grid g4 stack" }, ...Object.keys(COL).map((k) => kpi(`${inv} ${dname(k)} · ${md}`, eok(last(k)), { tone: last(k), sub: lt(k) })),
    kpi(`${inv} KOSPI 현물 + 선물`, eok(both), { tone: both, sub: both == null ? "" : (ks > 0) === (kf > 0) ? "현물·선물 같은 방향 (방향성)" : "현물·선물 반대 방향 (헤지 성격)" })));
  const g = h("div", { class: "grid g-3-2 stack" });
  c.body.append(g);
  const b1 = h("div", {}, h("div", { class: "sub-h" }, `${inv} 당일 시간대별 누적 순매수`)), ch1 = b1.appendChild(h("div", { class: "chart" }));
  const b2 = h("div", {}, h("div", { class: "sub-h" }, `${inv} 최근 ${n}거래일 누적 순매수 (KOSPI 현물 vs KOSPI200 선물)`)), ch2 = b2.appendChild(h("div", { class: "chart" }));
  g.append(b1, b2);
  // 시간대별: 세 시계열의 시각이 달라(현물 2분 · 선물 1분) 시각 합집합 위에 각자 마지막 값으로 잇는다
  const names = Object.keys(COL).filter((k) => S.times[k]);
  const ts = [...new Set(names.flatMap((k) => S.times[k].t))].sort();
  const curve = { t: ts };
  for (const k of names) { const m = new Map(S.times[k].t.map((t, i) => [t, S.times[k][inv][i]])); let prev = null; curve[k] = ts.map((t) => (m.has(t) ? (prev = m.get(t)) : (t <= S.times[k].t[S.times[k].t.length - 1] ? prev : null))); }
  const D = S.days;
  requestAnimationFrame(() => {
    intradayChart(ch1, curve, names, { day: S.day, height: 340, colors: COL });
    if (D?.d?.length) {
      const dn = D.d.slice(-n), cum = (a) => a.slice(-n).reduce((x, y) => (x.push((x.length ? x[x.length - 1] : 0) + y), x), []);
      lineChart(ch2, { "코스피 현물": { d: dn, v: cum(D[`${inv}_s`]) }, "코스피200 선물": { d: dn, v: cum(D[`${inv}_f`]) } }, { height: 340, unit: "억", digits: 0, colors: COL, zero: true });
    }
  });
  if (D?.d?.length) {
    const rows = D.d.map((d, i) => ({ d, s: D[`${inv}_s`][i], f: D[`${inv}_f`][i], sum: D[`${inv}_s`][i] + D[`${inv}_f`][i] })).reverse().slice(0, 10);
    const money = (k, t) => ({ k, t, f: (r) => signed(r[k]), cls: (r) => sgn(r[k]) });
    c.body.append(table(rows, [{ k: "d", t: "일자", l: true, f: (r) => r.d.slice(5).replace("-", "/") }, money("s", "KOSPI 현물(억)"), money("f", "KOSPI200 선물(억)"), money("sum", "현물+선물(억)")], { sortKey: "d", maxH: 420 }));
  }
}

function renderFlowToday(v, t, stocks, st, set) {
  if (!t?.day) return;
  const shown = t.shown || t.day;
  const dd = new Date(`${ymd(shown)}T00:00:00`), md = `${shown.slice(4, 6)}/${shown.slice(6)}`, wd = "일월화수목금토"[dd.getDay()];
  const lastT = Object.values(t.intraday || {}).map((x) => x.t[x.t.length - 1]).sort().pop();
  const c = card(t.live ? `당일 수급 · ${md} (${wd}) · ${lastT} 기준` : `${t.is_today ? "당일" : "직전 거래일"} 수급 · ${md} (${wd})`,
    t.live ? "장중 잠정치 · 장 마감 후 확정" : t.is_today ? `장 마감 후 ${liveSrc()} 집계` : "장중에는 이 자리에 오늘 수급 추이가 표시됩니다",
    isDB() ? "출처 DB증권 [실시간]업종별투자자 U05 (시장 전체 투자자별, 장중 약 1분마다 받아 쌓은 기록) · 일별종목별투자자 (외국인+기관 합산 순매수·순매도 상위, 시가총액 상위 200종목 중) · KRX 거래분 · 단위 억원"
           : "출처 키움 ka10051 (시장 전체 투자자별, 장중엔 주기적으로 받아 추이로 쌓음) · ka10131 (외국인+기관 합산 순매수·순매도 상위, ETF 제외) · KRX 거래분 · 단위 억원");
  v.append(c.el);
  const g = h("div", { class: "grid g2" });
  c.body.append(g);
  for (const m of ["KOSPI", "KOSDAQ"]) {
    const inv = t.investors?.[m];
    if (!inv) continue;
    const box = h("div");
    box.append(h("div", { class: "grid g3 stack" }, ["개인", "외국인", "기관계"].map((k) => kpi(`${m} ${k}`, eok(inv[k]), { tone: inv[k], small: true }))));
    const chartBox = h("div", { class: "chart" });
    box.append(chartBox);
    g.append(box);
    const curve = t.intraday?.[m];
    if (curve?.t?.length >= 2) {
      requestAnimationFrame(() => intradayChart(chartBox, curve, ["개인", "외국인", "기관계"], { day: shown, height: 300, colors: C.inv }));
      continue;
    }
    box.append(h("div", { class: "src" }, "장중 추이 그래프는 PC가 켜져 있는 장중(09:00~15:30)에 기록한 날만 나옵니다."));
    const pairs = INVESTORS.filter((k) => isNum(inv[k])).map((k) => [k, inv[k]]).sort((a, b) => a[1] - b[1]);
    const lo = Math.min(0, ...pairs.map((p) => p[1])), hi = Math.max(0, ...pairs.map((p) => p[1])), pad = (hi - lo) * 0.22 || 1;
    requestAnimationFrame(() => chart(chartBox, {
      grid: { left: 4, right: 8, top: 4, bottom: 4, containLabel: true }, tooltip: { trigger: "item", formatter: (p) => `${m} ${p.name}: ${eok(p.value)}` },
      xAxis: { type: "value", show: false, min: lo < 0 ? lo - pad : 0, max: hi > 0 ? hi + pad : 0 },
      yAxis: { type: "category", data: pairs.map((p) => p[0]), axisTick: { show: false }, axisLine: { show: false }, axisLabel: { color: C.ink, fontSize: 12 } },
      series: [{ type: "bar", data: pairs.map((p) => ({ value: p[1], itemStyle: { color: p[1] >= 0 ? C.up : C.down, borderRadius: 3 }, label: { position: p[1] >= 0 ? "right" : "left" } })),
                 label: { show: true, formatter: (p) => eok(p.value), color: C.ink2, fontSize: 11 } }],
    }, 24 * pairs.length + 16));
  }
  if (t.live) c.body.append(h("div", { class: "src", style: { marginTop: "10px" } }, `아래 순위는 직전 거래일(${t.day.slice(4, 6)}/${t.day.slice(6)}) 확정 기준입니다.`));
  c.body.append(h("div", { class: "controls stack", style: { marginTop: "12px" } }, ctl("순위 시장", seg(["KOSPI", "KOSDAQ"], st.tm, (x) => set("tm", x)))));
  const known = new Map((stocks || []).map((s) => [s.code, s]));
  const g2 = h("div", { class: "grid g2" });
  c.body.append(g2);
  for (const [side, label] of [["buy", "외국인+기관 순매수 상위"], ["sell", "외국인+기관 순매도 상위"]]) {
    const rows = (t[side]?.[st.tm] || []).filter((r) => known.has(r["종목코드"])).slice(0, 10)
      .map((r) => ({ ...r, code: r["종목코드"], 종가: known.get(r["종목코드"])["종가"] }));
    const money = (k, title) => ({ k, t: title, f: (r) => signed(r[k]), cls: (r) => sgn(r[k]) });
    g2.append(h("div", {}, h("div", { class: "sub-h" }, label), table(rows, [nameCol, pctCol("기간등락률", "등락률", 2), money("합계", "합계(억)"),
      money("외국인", "외국인(억)"), money("기관", "기관(억)")], { sortKey: "합계", desc: side === "buy", onRow: openStock, star: true, maxH: 460 })));
  }
}

/** 하이퍼스케일러 분기 FCF·설비투자 — macro.json hyperscalers (build.py, SEC EDGAR) */
function renderHyperscalers(v, H) {
  if (!H || !Object.keys(H).length) return;
  const COL = { MSFT: C.series[0], AMZN: C.series[1], GOOGL: C.series[2], META: C.series[3], ORCL: C.series[4] };
  const ts = Object.keys(H);
  v.append(h("div", { class: "sub-h", style: { marginTop: "18px" } }, "하이퍼스케일러 분기 현금흐름 · SEC 공시"));
  const usd = (x, sign = false) => (isNum(x) ? `${sign && x > 0 ? "+" : x < 0 ? "-" : ""}$${fmt(Math.abs(x), 1)}B` : "–");
  v.append(h("div", { class: "grid g5 stack" }, ts.map((t) => {
    const e = H[t], L = e.q.length - 1, ttm = e.FCF.slice(-4).reduce((a, x) => a + x, 0);
    const yoy = L >= 4 ? (e["설비투자"][L] / e["설비투자"][L - 4] - 1) * 100 : null;
    return kpi(`${e.name} · ${e.q[L]}`, usd(e.FCF[L], true), { tone: e.FCF[L], sub: `최근 4분기 FCF ${usd(ttm, true)} · 설비투자 ${usd(e["설비투자"][L])}${isNum(yoy) ? ` (${pct(yoy, 0)} YoY)` : ""}` });
  })));
  const qs = [...new Set(ts.flatMap((t) => H[t].q))].sort().slice(-12);
  const at = (t, k) => { const m = new Map(H[t].q.map((q, i) => [q, H[t][k][i]])); return qs.map((q) => (m.has(q) ? m.get(q) : null)); };
  const g = h("div", { class: "grid g2 stack" }); v.append(g);
  const c1 = card("분기 설비투자 (5개사 합계)", "십억 달러 · 쌓은 막대 · 숫자는 5개사가 모두 공시한 분기의 합계"), c2 = card("분기 FCF", "영업현금흐름 − 설비투자 · 십억 달러");
  g.append(c1.el, c2.el);
  const totals = qs.map((_, i) => ts.reduce((a, t) => a + (at(t, "설비투자")[i] || 0), 0));
  const full = qs.map((_, i) => ts.every((t) => isNum(at(t, "설비투자")[i])));  // 5개사가 다 공시한 분기만 합계
  const base = { grid: { left: 8, right: 8, top: 30, bottom: 24, containLabel: true }, legend: { top: 0, left: 0, icon: "roundRect", itemWidth: 14, itemHeight: 6, textStyle: { color: C.ink2 } },
    xAxis: { type: "category", data: qs, axisTick: { show: false }, axisLine: { lineStyle: { color: C.axis } }, axisLabel: { color: C.muted, fontSize: 11 } },
    tooltip: { trigger: "axis", valueFormatter: (x) => usd(x, true) } };
  requestAnimationFrame(() => {
    chart(c1.body.appendChild(h("div", { class: "chart" })), { ...base, legend: { ...base.legend, data: ts.map((t) => H[t].name) }, tooltip: { trigger: "axis", valueFormatter: (x) => usd(x) },
      yAxis: axisY({ position: "right", scale: false, axisLabel: { color: C.muted, formatter: (x) => `$${x}B` } }),
      series: [...ts.map((t) => ({ name: H[t].name, type: "bar", stack: "c", data: at(t, "설비투자"), color: COL[t], barWidth: "55%" })),
        { name: "합계", type: "scatter", symbolSize: 0, data: totals, label: { show: true, position: "top", formatter: (p) => (full[p.dataIndex] ? `$${fmt(p.value)}B` : "일부 공시"), color: C.ink2, fontSize: 11 }, tooltip: { show: false } }] }, 360);
    chart(c2.body.appendChild(h("div", { class: "chart" })), { ...base,
      yAxis: axisY({ position: "right", scale: false, axisLabel: { color: C.muted, formatter: (x) => `$${x}B` } }),
      series: ts.map((t, i) => ({ name: H[t].name, type: "line", data: at(t, "FCF"), color: COL[t], lineStyle: { width: 2 }, symbolSize: 5,
        markLine: i === 0 ? { silent: true, symbol: "none", label: { show: false }, lineStyle: { color: C.axis, type: "solid" }, data: [{ yAxis: 0 }] } : undefined })) }, 360);
  });
  const pick = ts.includes(UI.get("mc.hs", ts[0])) ? UI.get("mc.hs", ts[0]) : ts[0];
  const e = H[pick];
  const rows = e.q.map((q, i) => ({ q, end: e.end[i], ocf: e["영업현금흐름"][i], capex: e["설비투자"][i], fcf: e.FCF[i] })).reverse().slice(0, 8);
  const tc = card(`${e.name} 분기 현금흐름`, "십억 달러");
  v.append(tc.el);
  tc.body.append(h("div", { class: "controls stack" }, seg(ts.map((t) => [t, H[t].name]), pick, (x) => { UI.set("mc.hs", x); route(); })),
    table(rows, [{ k: "q", t: "분기", l: true }, { k: "end", t: "분기말", l: true }, { k: "ocf", t: "영업현금흐름", f: (r) => usd(r.ocf) },
      { k: "capex", t: "설비투자", f: (r) => usd(r.capex) }, { k: "fcf", t: "FCF", f: (r) => usd(r.fcf, true), cls: (r) => sgn(r.fcf) }], { sortKey: "end", maxH: 380 }));
  v.append(h("div", { class: "src" }, "출처 미국 SEC EDGAR (10-Q·10-K XBRL) · 분기 값은 누적 공시값의 차이 (4분기 = 연간 − 9개월) · 설비투자 = 유형자산 취득 현금지출 (아마존은 PaymentsToAcquireProductiveAssets, 금융리스는 제외 — 회사 발표 FCF 와 다를 수 있음) · 회계연도가 달라 분기는 그 분기가 끝난 달력 분기로 맞춤 (MSFT 6월 결산, ORCL 5월 결산이라 한 달 어긋남)"));
}

/** 한국·미국·일본 기준금리 — macro.json policy (build.py). 미국은 목표 범위, 비교·차트는 상단. 로컬 views/macro.py _policy 와 같은 모양 */
const movedOn = (d) => (Date.now() - new Date(d) < 365 * 864e5 ? d.slice(5).replace("-", "/") : d.slice(2).replaceAll("-", "."));  // 변경일 — 1년이 넘었으면 연도까지
const lastV = (s) => (s?.v?.length ? s.v[s.v.length - 1] : null);
/** 한 나라의 지금 기준금리: 값 글자 · 마지막 변경 폭(bp) · 변경일 */
function policyNow(P, c) {
  const s = P?.[c], x = lastV(s);
  if (x == null) return null;
  let i = s.v.length - 1;
  while (i > 0 && Math.abs(s.v[i] - s.v[i - 1]) < 1e-6) i--;  // 마지막으로 바뀐 날
  const d = i > 0 ? Math.round((x - s.v[i - 1]) * 100) : null, low = c === "미국" ? lastV(P["미국하단"]) : null;
  return { x, text: `${low != null ? low.toFixed(2) + "~" : ""}${x.toFixed(2)}%`, range: low != null, d, dtext: d == null ? "" : `${d > 0 ? "+" : ""}${d}bp (${movedOn(s.d[i])})` };
}
function renderPolicy(v, macro, cut, draw, period) {
  const P = macro?.policy;
  if (!P) { v.append(h("div", { class: "note" }, "기준금리 데이터가 없습니다.")); return; }
  const kr = lastV(P["한국"]);
  const box = h("div", { class: "grid g-policy stack" }), left = h("div", { class: "grid policy-k" });
  v.append(box); box.append(left);
  for (const c of ["한국", "미국", "일본"]) {
    const s = P[c], n = policyNow(P, c);
    if (!n) { left.append(kpi(`${c} 기준금리`, "–")); continue; }
    const gap = c !== "한국" && kr != null ? `한국보다 ${n.x - kr >= 0 ? "+" : ""}${(n.x - kr).toFixed(2)}%p` : "";
    left.append(kpi(`${c} 기준금리 · ${s.d[s.d.length - 1].replaceAll("-", ".")}`, n.text,
      { delta: n.d, dtext: n.dtext, sub: gap }));
  }
  draw(box, "한국·미국·일본 기준금리", `연 % · ${period} · 미국은 목표 범위 상단 · 카드의 bp 는 마지막 변경 폭(변경일)`, Object.fromEntries(["한국", "미국", "일본"].map((c) => [c, cut(P[c])])),
    { height: 250, unit: "%", left: true, colors: { 한국: C.series[0], 미국: C.series[1], 일본: C.series[2] } },
    "출처 한국은행 ECOS · FRED (미 연준 목표 범위) · 일본은행 (기준대출금리 − 0.25%p, 2024년 7월까지는 ECOS 월별 값)");
}

async function renderMacro(v) {
  const macro = await get("macro.json");
  v.append(ph("매크로", "기준금리 · 국채 금리(한국·미국·일본) · 환율 · 유가 · 물가 — 미국 지수·하이퍼스케일러는 '미국주식' 메뉴로"));
  const st = { tab: UI.get("mc.tab", "기준금리"), p: UI.get("mc.p", "1년") };
  const set = (k, x) => { st[k] = x; UI.set("mc." + k, x); route(); };
  if (!["기준금리", "국채 금리", "환율", "유가", "물가"].includes(st.tab)) st.tab = "기준금리";
  v.append(h("div", { class: "controls stack" }, ctl("구분", seg(["기준금리", "국채 금리", "환율", "유가", "물가"], st.tab, (x) => set("tab", x))),
    st.tab !== "물가" ? ctl("기간", seg(["3개월", "6개월", "1년", "3년"], st.p, (x) => set("p", x))) : null));
  const days = { "3개월": 92, "6개월": 183, "1년": 366, "3년": 1100 }[st.p];
  const cutoff = new Date(Date.now() - days * 864e5).toISOString().slice(0, 10);
  const cut = (s) => { if (!s?.d?.length) return null; const i = s.d.findIndex((d) => d >= cutoff); return { d: s.d.slice(i), v: s.v.slice(i) }; };
  const draw = (box, title, sub, map, opts, src) => {
    const ok = Object.fromEntries(Object.entries(map).filter(([, s]) => s && s.d.length));
    const c = card(title, sub, src); box.append(c.el);
    if (!Object.keys(ok).length) { c.body.append(h("div", { class: "empty" }, "데이터 없음")); return; }
    requestAnimationFrame(() => lineChart(c.body.appendChild(h("div", { class: "chart" })), ok, opts));
  };
  if (st.tab === "기준금리") {
    renderPolicy(v, macro, cut, draw, st.p);
  } else if (st.tab === "국채 금리") {
    renderBonds(v, macro, cut, st.p);
  } else if (st.tab === "환율") {
    const fx = macro?.fx || {};
    const KRW = ["달러/원", "100엔/원", "유로/원", "위안/원", "파운드/원"], GLB = ["달러/엔", "달러/위안", "달러/유로", "달러/파운드"];
    const UNIT = { "달러/원": ["1달러", "원"], "100엔/원": ["100엔", "원"], "유로/원": ["1유로", "원"], "위안/원": ["1위안", "원"], "파운드/원": ["1파운드", "원"],
      "달러/엔": ["1달러", "엔"], "달러/위안": ["1달러", "위안"], "달러/유로": ["1달러", "유로"], "달러/파운드": ["1달러", "파운드"] };
    const dg = (n) => (["달러/유로", "달러/파운드", "달러/위안"].includes(n) ? 4 : 2);
    const note = (n) => { const s = fx[n]; return s?.v?.length ? `${UNIT[n][0]} = ${fmt(s.v[s.v.length - 1], dg(n))}${UNIT[n][1]}` : ""; };
    for (const group of [KRW, GLB]) {
      v.append(h("div", { class: "grid g5 stack" }, group.map((n) => {
        const s = fx[n];
        if (!s?.v?.length) return kpi(n, "–");
        const L = s.v.length - 1, chg = (s.v[L] / s.v[L - 1] - 1) * 100;
        return kpi(`${n} · ${s.d[L].slice(5).replace("-", "/")}`, fmt(s.v[L], dg(n)), { delta: chg, dtext: pct(chg), sub: note(n) });
      })));
    }
    const idx = Object.fromEntries(KRW.map((n) => { const s = cut(fx[n]); return [n, s && s.v.length ? { d: s.d, v: s.v.map((x) => +(x / s.v[0] * 100).toFixed(2)) } : null]; }));
    draw(v, "원화 대비 주요 통화", `${st.p} 시작 = 100 · 오르면 그 통화 대비 원화 약세`, idx, { height: 340, digits: 1, ref: 100, left: true }, "출처 한국은행 ECOS (서울외국환중개 매매기준율)");
    for (const group of [KRW, GLB]) {
      const g = h("div", { class: `grid ${group.length === 5 ? "g5" : "g4"} stack` }); v.append(g);
      for (const n of group) draw(g, n, note(n), { [n]: cut(fx[n]) }, { height: 250, digits: dg(n), left: true },
        "출처 한국은행 ECOS" + (n === "달러/위안" ? " · 달러/원 ÷ 위안/원" : n === "달러/유로" ? " · 1 ÷ 유로/달러" : n === "달러/파운드" ? " · 1 ÷ 파운드/달러" : ""));
    }
  } else if (st.tab === "유가") {
    renderOil(v, macro, cut, st.p);
  } else {
    renderPrices(v, macro, draw);
  }
}

// 매크로 '물가' — 로컬 views/macro.py 의 PRICE_CHARTS 와 같은 구성: 나라 → 줄마다 [제목, 설명, 지표들, 기준선]
const PRICE_SRC = { 미국: "출처 FRED", 한국: "출처 한국은행 ECOS" };
const PRICE_CHARTS = {
  미국: [[["목표 물가", "전년동월비 · 점선 = 연준 목표(PCE) 2%", ["PCE", "Core PCE", "CPI", "Core CPI"], 2]],
    [["기조·서비스 물가", "전년동월비 · 주거비 제외 서비스에는 에너지 서비스 포함", ["절사평균 PCE (댈러스 연은)", "주거비 제외 서비스 CPI"]],
      ["파이프라인", "최종수요 PPI 전년동월비 · Core 는 식품·에너지 제외", ["PPI", "Core PPI"]]],
    [["임금", "전년동기비 · ECI 는 분기", ["시간당 평균임금", "ECI (민간 임금·급여)"]],
      ["시장 기대인플레이션", "BEI · 5y5y, 일별", ["BEI 5년", "BEI 10년", "5y5y"]],
      ["미시간대 1년 기대인플레이션", "가계 설문, 월별", ["미시간대 1년"]]]],
  한국: [[["목표 물가", "전년동월비 · 점선 = 물가안정목표 2%", ["소비자물가", "근원 (식료품·에너지 제외)", "근원 (농산물·석유류 제외)"], 2]],
    [["기조·서비스 물가", "전년동월비", ["개인서비스", "외식"]],
      ["수입물가", "전년동월비 · 두 선의 차이가 환율 효과", ["수입물가 (원화)", "수입물가 (계약통화)"]]],
    [["생산자·국내공급물가", "전년동월비", ["생산자물가", "국내공급물가"]],
      ["기대인플레이션", "소비자동향조사, 향후 1년", ["향후 1년 기대인플레이션"]]]],
};

function renderPrices(v, macro, draw) {
  const country = UI.get("mc.pc", "미국"), period = UI.get("mc.pp", "3년"), us = country === "미국";
  const set = (k, x) => { UI.set(k, x); route(); };
  v.append(h("div", { class: "controls stack" }, ctl("국가", seg(Object.keys(PRICE_CHARTS), country, (x) => set("mc.pc", x))),
    ctl("기간", seg(["1년", "3년", "5년"], period, (x) => set("mc.pp", x)))));
  const P = macro?.prices?.[country];
  if (!P?.rows?.length) { v.append(h("div", { class: "note" }, `${country} 물가 데이터가 없습니다.`)); return; }
  const cpi = P.rows.find((r) => r["지표"] === "소비자물가"), rate = macro?.ecos?.["기준금리"];
  if (cpi) {
    const box = h("div", { class: "grid g4 stack" }, kpi(`소비자물가 상승률 · ${cpi["기준"]}`, pc1(cpi["최신"]), { delta: cpi["직전 대비"], dtext: ppt(cpi["직전 대비"]), sub: "전년동월비" }));
    if (rate?.v?.length) {
      const s = P.series["소비자물가"], i = s.v.findLastIndex(isNum), m = s.d[i].slice(0, 7);  // 물가와 같은 달의 기준금리로
      const real = rate.v[rate.d.findLastIndex((d) => d.slice(0, 7) <= m)] - s.v[i];
      if (isNum(real)) box.append(kpi("실질 기준금리", `${real > 0 ? "+" : ""}${real.toFixed(2)}%p`, { sub: "기준금리 − 물가 · 양수면 긴축적" }));
    }
    v.append(box);
  }
  const diff = (k) => ({ k, t: k, f: (r) => (isNum(r[k]) ? `${arrow(r[k])} ${ppt(Math.abs(r[k]))}` : "—"), cls: (r) => (isNum(r[k]) ? sgn(r[k]) : "") });
  const rate1 = (k) => ({ k, t: k, f: (r) => pc1(r[k]) });
  const t = card(`${country} 물가 요약`, "★ = 운용에서 보는 중요도", `${PRICE_SRC[country]} · ` + (us
    ? "물가·임금은 전년동기비 · BEI·5y5y 의 직전은 전월 말 · ECI 는 분기라 직전과 3개월 전이 같음 · CPI 계열은 2025년 10월 지수가 없어 2026년 10월 전년비가 빈칸"
    : "전년동월비 · 계절조정 전 지수라 3개월 연율은 내지 않음"));
  t.el.classList.add("stack"); v.append(t.el);
  t.body.append(table(P.rows, [{ k: "지표", t: "지표", l: true }, { k: "묶음", t: "묶음", l: true }, { k: "중요도", t: "중요도", l: true, f: (r) => "★".repeat(r["중요도"]) },
    rate1("최신"), rate1("직전"), diff("직전 대비"), diff("3개월 전 대비"), ...(us ? [rate1("3개월 연율")] : []), { k: "기준", t: "기준" }]));
  const cutoff = new Date(Date.now() - { "1년": 366, "3년": 1096, "5년": 1826 }[period] * 864e5).toISOString().slice(0, 10);
  const cut = (s) => { const i = s ? s.d.findIndex((d) => d >= cutoff) : -1; return i < 0 ? null : { d: s.d.slice(i), v: s.v.slice(i) }; };
  for (const row of PRICE_CHARTS[country]) {
    const g = h("div", { class: `grid stack${row.length > 1 ? ` g${row.length}` : ""}` }); v.append(g);
    for (const [title, sub, names, ref = null] of row) {
      const map = Object.fromEntries(names.map((n) => [n, cut(P.series[n])]));
      const zero = ref == null && Object.values(map).some((s) => s?.v.some((x) => isNum(x) && x < 0));
      draw(g, title, sub, map, { height: row.length > 1 ? 260 : 320, unit: "%", left: true, ref, zero, dots: true, gaps: names.filter((n) => !n.startsWith("ECI")),
        colors: Object.fromEntries(names.map((n, i) => [n, C.series[i]])) }, PRICE_SRC[country]);
    }
  }
}
const pc1 = (x) => (isNum(x) ? `${x.toFixed(1)}%` : "—"), ppt = (x) => (isNum(x) ? `${x.toFixed(1)}%p` : "");

// ---- 스크리너 ----------------------------------------------------------------------
const gt = (a, b) => isNum(a) && isNum(b) && a > b;
const ge = (a, b) => isNum(a) && a >= b, le = (a, b) => isNum(a) && a <= b;  // 값이 없으면(null) 탈락
const PRESETS = {
  "트렌드 템플릿 (미너비니)": ["장기 상승 추세가 확인된 주도주 후보. 마크 미너비니의 8가지 조건.", [
    ["종가 > 150일선, 200일선", (d) => d["MA150이격"] > 0 && d["MA200이격"] > 0], ["150일선 > 200일선", (d) => gt(d._ma150, d._ma200)],
    ["200일선 1개월 이상 상승", (d) => d["MA200상승"] === true], ["50일선 > 150일선, 200일선", (d) => gt(d._ma50, d._ma150) && gt(d._ma50, d._ma200)],
    ["종가 > 50일선", (d) => d["MA50이격"] > 0], ["52주 저점 대비 +30% 이상", (d) => d["52주저점대비"] >= 30],
    ["52주 고점 대비 -25% 이내", (d) => d["52주고점대비"] >= -25], ["RS 70 이상", (d) => d.RS >= 70]]],
  "52주 신고가 근접 강세주": ["1년 고점 부근에서 버티는 상대강도 상위 종목.", [
    ["52주 고점 대비 -5% 이내", (d) => d["52주고점대비"] >= -5], ["RS 80 이상", (d) => d.RS >= 80], ["종가 > 50일선", (d) => d["MA50이격"] > 0]]],
  "거래량 급증 돌파": ["평소의 2배 넘는 거래량으로 20일 고점을 넘어선 종목.", [
    ["거래량 20일 평균의 2배 이상", (d) => d["거래량배수"] >= 2], ["20일 신고가", (d) => d["20일신고가"] === true], ["당일 상승", (d) => d["등락률"] > 0]]],
  "상승 추세 속 눌림목": ["이평선 정배열 상승 추세에서 20일선 부근까지 쉬어 간 종목.", [
    ["정배열 (20일 > 60일 > 120일)", (d) => gt(d._ma20, d._ma60) && gt(d._ma60, d._ma120)], ["RS 70 이상", (d) => d.RS >= 70],
    ["20일선 대비 -2% ~ +3%", (d) => d["MA20이격"] >= -2 && d["MA20이격"] <= 3], ["RSI 40 ~ 60", (d) => d.RSI >= 40 && d.RSI <= 60]]],
  "장기 상승 중 과매도": ["200일선 위 장기 추세는 살아 있는데 단기로 과하게 밀린 종목.", [
    ["종가 > 200일선", (d) => d["MA200이격"] > 0], ["RSI 30 이하", (d) => d.RSI <= 30]]],
  "실적 성장 주도주 (CAN SLIM 근사)": ["이익이 크게 늘면서 주가도 시장을 이끄는 종목. 윌리엄 오닐의 CAN SLIM 중 실적(C·A)과 주도주(L) 조건.", [
    ["최근 분기 영업이익 전년 대비 +25% 이상", (d) => ge(d["영업이익YoY"], 25)], ["최근 분기 매출 전년 대비 +10% 이상", (d) => ge(d["매출YoY"], 10)],
    ["ROE 10% 이상", (d) => ge(d.ROE, 10)], ["RS 80 이상", (d) => d.RS >= 80], ["52주 고점 대비 -15% 이내", (d) => d["52주고점대비"] >= -15]]],
  "저평가 우량주": ["이익을 잘 내는데(ROE) 이익·자산 대비 주가가 싼 종목. 하락 추세는 거른다.", [
    ["PER 12 이하 (흑자)", (d) => le(d.PER, 12)], ["PBR 1.5 이하", (d) => le(d.PBR, 1.5)], ["ROE 10% 이상", (d) => ge(d.ROE, 10)],
    ["최근 분기 영업이익 전년 대비 증가", (d) => gt(d["영업이익YoY"], 0)], ["종가 > 200일선", (d) => d["MA200이격"] > 0]]],
};
const MA_RULES = {
  "종가 > 20일선": (d) => d["MA20이격"] > 0, "종가 > 50일선": (d) => d["MA50이격"] > 0, "종가 > 200일선": (d) => d["MA200이격"] > 0,
  "정배열 (20>60>120)": (d) => gt(d._ma20, d._ma60) && gt(d._ma60, d._ma120), "200일선 상승 중": (d) => d["MA200상승"] === true,
};
const STOCK_COLS = () => [nameCol, { k: "시장", t: "시장", l: true }, { k: "종가", t: META?.live ? "현재가" : "종가", f: (r) => fmt(r["종가"]) },
  pctCol("등락률", "등락률", 2), rsCol, { k: "RS변화1주", t: "RS 1주", f: (r) => signed(r["RS변화1주"]), cls: (r) => sgn(r["RS변화1주"]) },
  pctCol("52주고점대비", "52주 고점비"), pctCol("MA20이격", "20일선 이격"), pctCol("MA200이격", "200일선 이격"),
  { k: "거래량배수", t: "거래량 배수", f: (r) => (isNum(r["거래량배수"]) ? r["거래량배수"].toFixed(1) + "배" : "–") }, { k: "RSI", t: "RSI", f: (r) => fmt(r.RSI) },
  pctCol("20일", "20일"), pctCol("영업이익YoY", "영업익 YoY", 0), { k: "ROE", t: "ROE", f: (r) => (isNum(r.ROE) ? fmt(r.ROE, 1) + "%" : "–") },
  { k: "PER", t: "PER", f: (r) => (isNum(r.PER) ? fmt(r.PER, 1) : "–") },
  { k: "평균거래대금20", t: "평균 거래대금(억)", f: (r) => eokWon(r["평균거래대금20"]) }, { k: "시가총액", t: "시총(조)", f: (r) => jo(r["시가총액"]) }];

async function renderScreener(v) {
  const [stocks, flow] = await Promise.all([get("stocks.json"), get("flow.json")]);
  v.append(ph("스크리너", `보통주 전 종목 · ${basisLabel()} · 수정주가`));
  const st = { mode: UI.get("sc.mode", "프리셋 전략"), m: UI.get("sc.m", "전체"), val: UI.get("sc.val", 10), cap: UI.get("sc.cap", 1000),
               preset: UI.get("sc.preset", Object.keys(PRESETS)[0]), rs: UI.get("sc.rs", 70), dd: UI.get("sc.dd", 25),
               rsiLo: UI.get("sc.rsiLo", 0), rsiHi: UI.get("sc.rsiHi", 100), ma: UI.get("sc.ma", ["종가 > 50일선"]), vol: UI.get("sc.vol", 0),
               nh: UI.get("sc.nh", false), flow: UI.get("sc.flow", false), opg: UI.get("sc.opg", null), roe: UI.get("sc.roe", null), per: UI.get("sc.per", null), fs: UI.get("sc.fs", 0), is: UI.get("sc.is", 0) };
  const streaks = st.mode === "프리셋 전략" ? [] : [["외국인", st.fs], ["기관", st.is]].filter(([, n]) => n > 0);
  const set = (k, x) => { st[k] = x; UI.set("sc." + k, x); route(); };
  const c = card();
  v.append(c.el);
  c.body.append(h("div", { class: "controls stack" }, ctl("방식", seg(["프리셋 전략", "직접 설정"], st.mode, (x) => set("mode", x))),
    ctl("시장", seg(["전체", "KOSPI", "KOSDAQ"], st.m, (x) => set("m", x))),
    ctl("20일 평균 거래대금", seg([[0, "제한 없음"], [10, "10억+"], [30, "30억+"], [100, "100억+"]], st.val, (x) => set("val", x))),
    ctl("시가총액", seg([[0, "제한 없음"], [1000, "1천억+"], [3000, "3천억+"], [10000, "1조+"]], st.cap, (x) => set("cap", x)))));
  let rules = [];
  if (st.mode === "프리셋 전략") {
    c.body.append(ctl("전략", seg(Object.keys(PRESETS), st.preset, (x) => set("preset", x))));
    c.body.append(h("div", { class: "src", style: { fontSize: "12.5px" } }, PRESETS[st.preset][0]));
    rules = PRESETS[st.preset][1];
  } else {
    const range = (label, k, min, max, suffix, help) => {
      const out = h("b", {}, `${st[k]}${suffix}`);
      const input = h("input", { type: "range", min, max, value: st[k], oninput: (e) => (out.textContent = e.target.value + suffix), onchange: (e) => set(k, +e.target.value) });
      return ctl(`${label} `, h("div", {}, input, " ", out, help ? h("div", { class: "src" }, help) : null));
    };
    c.body.append(h("div", { class: "controls stack" }, range("RS 최소", "rs", 0, 99, "", "0 이면 조건 없음"),
      range("52주 고점 대비 최대 하락폭", "dd", 0, 100, "%", "100 이면 조건 없음"),
      range("RSI 하한", "rsiLo", 0, 100, ""), range("RSI 상한", "rsiHi", 0, 100, ""),
      ctl("거래량 (20일 평균 대비)", seg([[0, "조건 없음"], [1.5, "1.5배+"], [2, "2배+"], [3, "3배+"]], st.vol, (x) => set("vol", x))),
      range("외국인 연속 순매수", "fs", 0, 30, "일 이상", "0 이면 조건 없음"), range("기관 연속 순매수", "is", 0, 30, "일 이상", "0 이면 조건 없음")));
    c.body.append(h("div", { class: "controls stack" }, ctl("이동평균 조건", chips(Object.keys(MA_RULES), st.ma, (x) => set("ma", x))),
      ctl("기타", chips([["nh", "20일 신고가"], ["flow", "5일 기관·외국인 순매수 상위"]], [st.nh ? "nh" : null, st.flow ? "flow" : null].filter(Boolean),
        (x) => { st.nh = x.includes("nh"); st.flow = x.includes("flow"); UI.set("sc.nh", st.nh); UI.set("sc.flow", st.flow); route(); }))));
    c.body.append(h("div", { class: "controls stack" },
      ctl("최근 분기 영업이익 (전년 대비)", seg([[null, "조건 없음"], [0, "증가"], [25, "+25%+"], [50, "+50%+"], [100, "+100%+"]], st.opg, (x) => set("opg", x))),
      ctl("ROE (최근 4분기)", seg([[null, "조건 없음"], [5, "5%+"], [10, "10%+"], [15, "15%+"], [20, "20%+"]], st.roe, (x) => set("roe", x))),
      ctl("PER (흑자만)", seg([[null, "조건 없음"], [8, "8 이하"], [12, "12 이하"], [20, "20 이하"], [30, "30 이하"]], st.per, (x) => set("per", x)))));
    if (st.opg != null) rules.push([st.opg ? `영업이익 YoY +${st.opg}% 이상` : "영업이익 YoY 증가", (d) => (st.opg ? ge(d["영업이익YoY"], st.opg) : gt(d["영업이익YoY"], 0))]);
    if (st.roe != null) rules.push([`ROE ${st.roe}% 이상`, (d) => ge(d.ROE, st.roe)]);
    if (st.per != null) rules.push([`PER ${st.per} 이하`, (d) => le(d.PER, st.per)]);
    if (st.rs) rules.push([`RS ${st.rs} 이상`, (d) => d.RS >= st.rs]);
    if (st.dd < 100) rules.push([`52주 고점 대비 -${st.dd}% 이내`, (d) => d["52주고점대비"] >= -st.dd]);
    if (st.rsiLo > 0 || st.rsiHi < 100) rules.push([`RSI ${st.rsiLo}~${st.rsiHi}`, (d) => d.RSI >= st.rsiLo && d.RSI <= st.rsiHi]);
    for (const k of st.ma) rules.push([k, MA_RULES[k]]);
    if (st.vol) rules.push([`거래량 ${st.vol}배 이상`, (d) => d["거래량배수"] >= st.vol]);
    if (streaks.length) {
      if (META?.flow_dd) for (const [who, n] of streaks) rules.push([`${who} ${n}일 이상 연속 순매수`, (d) => ge(d[who + "연속"], n)]);
      else c.body.append(h("div", { class: "src" }, "외국인·기관 수급 자료가 아직 없어 연속 순매수 조건을 적용하지 않았습니다."));
    }
    if (st.nh) rules.push(["20일 신고가", (d) => d["20일신고가"] === true]);
    if (st.flow) {
      const top = new Set([...(flow?.KOSPI?.rank?.["5"] || []), ...(flow?.KOSDAQ?.rank?.["5"] || [])].map((r) => r["종목코드"]));
      rules.push(["5일 기관·외국인 순매수 상위", (d) => top.has(d.code)]);
    }
  }
  let pool = (stocks || []).filter((d) => (st.m === "전체" || d["시장"] === st.m) && (d["평균거래대금20"] || 0) >= st.val * 1e8 && (d["시가총액"] || 0) >= st.cap * 1e8);
  const funnel = [["기본 필터", pool.length]];
  for (const [label, fn] of rules) { pool = pool.filter((d) => { try { return fn(d); } catch { return false; } }); funnel.push([label, pool.length]); }
  v.append(h("div", { class: "funnel", html: funnel.map(([l, n]) => `${l} <b>${fmt(n)}</b>`).join(" → ") }));
  const fsOn = streaks.length && META?.flow_dd;
  const r = card(`결과 ${fmt(pool.length)}종목`, "RS 높은 순", `KRX 일별 시세 + 키움 당일 시세로 계산 · ${basisLabel()} · 보통주(우선주·스팩 제외)${fsOn ? ` · 연속 순매수는 ${ymd(META.flow_dd)}까지 (DB증권)` : ""}`);
  v.append(r.el);
  const cols = STOCK_COLS();
  if (fsOn) cols.splice(4, 0, ...streaks.map(([who]) => ({ k: who + "연속", t: who + " 연속", f: (r) => `${fmt(r[who + "연속"])}일`, cls: (r) => sgn(r[who + "연속"]) })));
  r.body.append(pool.length ? table(pool, cols, { sortKey: "RS", onRow: openStock, star: true }) : h("div", { class: "empty" }, "조건에 맞는 종목이 없습니다. 조건을 완화해 보세요."));
}

async function renderRS(v) {
  const stocks = await get("stocks.json");
  v.append(ph("RS 점수", `고른 기간의 주가 흐름을 전 종목과 비교한 백분위(1~99) · 기간을 4등분해 최근 구간에 2배 가중 (0.4×최근 1/4 + 0.2×2/4 + 0.2×3/4 + 0.2×전체 기간 수익률) · 수정주가 · 보통주(상장 기간이 RS 기간보다 짧으면 제외) · ${basisLabel()}`));
  v.append(h("div", { class: "controls stack" }, ctl("RS 기간", seg(RS_PERIODS, rsPeriod(), setRSPeriod)),
    h("span", { class: "hint" }, "고른 기간은 스크리너·수급·종목 분석·관심종목의 RS 에도 똑같이 쓰입니다.")));
  const st = { m: UI.get("rs.m", "전체"), min: UI.get("rs.min", 80), val: UI.get("rs.val", 10), cap: UI.get("rs.cap", 0), tab: UI.get("rs.tab", "상위"), q: "" };
  const set = (k, x) => { st[k] = x; UI.set("rs." + k, x); route(); };
  const q = h("input", { type: "search", placeholder: "종목명 검색", value: UI.get("rs.q", ""), onchange: (e) => set("q", e.target.value) });
  st.q = UI.get("rs.q", "");
  const minOut = h("b", {}, String(st.min));
  v.append(h("section", { class: "card" }, h("div", { class: "controls" }, ctl("시장", seg(["전체", "KOSPI", "KOSDAQ"], st.m, (x) => set("m", x))),
    ctl("최소 RS ", h("div", {}, h("input", { type: "range", min: 1, max: 99, value: st.min, oninput: (e) => (minOut.textContent = e.target.value), onchange: (e) => set("min", +e.target.value) }), " ", minOut)),
    ctl("20일 평균 거래대금", seg([[0, "제한 없음"], [10, "10억+"], [50, "50억+"], [100, "100억+"]], st.val, (x) => set("val", x))),
    ctl("시가총액", seg([[0, "제한 없음"], [1000, "1천억+"], [3000, "3천억+"], [10000, "1조+"], [50000, "5조+"]], st.cap, (x) => set("cap", x))), ctl("검색", q))));
  const pool = (stocks || []).filter((d) => isNum(d.RS) && (st.m === "전체" || d["시장"] === st.m) && (d["평균거래대금20"] || 0) >= st.val * 1e8 && (d["시가총액"] || 0) >= st.cap * 1e8);
  const news = pool.filter((d) => d.RS >= 80 && isNum(d["1주전 RS"]) && d["1주전 RS"] < 80);
  v.append(h("div", { class: "grid g4 stack" }, kpi("분석 대상", `${fmt(pool.length)}종목`, { sub: `${st.m} · 거래대금·시총 조건 적용 · RS ${rsLabel()}` }),
    kpi("RS 80 이상", `${fmt(pool.filter((d) => d.RS >= 80).length)}종목`, { sub: "상위 약 20%" }),
    kpi("이번 주 RS 80 신규 진입", `${fmt(news.length)}종목`, { sub: "1주 전 80 미만 → 현재 80 이상" }),
    kpi("기준일", ymd(META?.bas_dd), { sub: `RS ${rsLabel()} · ${META?.live ? META.basis : "KRX 공식 종가"}` })));
  const view = st.q ? pool.filter((d) => (d["종목명"] || "").includes(st.q)) : pool.filter((d) => d.RS >= st.min);
  v.append(h("div", { class: "stack" }, seg([["상위", st.q ? `검색 결과 · ${view.length}` : `RS ${st.min} 이상 · ${fmt(view.length)}`], ["신규", `신규 진입 · ${news.length}`]], st.tab, (x) => set("tab", x))));
  const cols = [nameCol, { k: "시장", t: "시장", l: true }, rsCol, { k: "RS변화1주", t: "RS 1주", f: (r) => signed(r["RS변화1주"]), cls: (r) => sgn(r["RS변화1주"]) },
    { k: "RS변화4주", t: "RS 4주", v: (r) => (isNum(r["4주전 RS"]) ? r.RS - r["4주전 RS"] : null), f: (r) => (isNum(r["4주전 RS"]) ? signed(r.RS - r["4주전 RS"]) : "–"), cls: (r) => sgn(r.RS - r["4주전 RS"]) },
    { k: "종가", t: META?.live ? "현재가" : "종가", f: (r) => fmt(r["종가"]) }, pctCol("1개월"), pctCol("3개월"), pctCol("6개월"), pctCol("1년", "12개월"),
    pctCol("52주고점대비", "52주 고점비"), { k: "평균거래대금20", t: "평균 거래대금(억)", f: (r) => eokWon(r["평균거래대금20"]) }, { k: "시가총액", t: "시총(조)", f: (r) => jo(r["시가총액"]) }];
  v.append(table(st.tab === "신규" ? news : view, cols, { sortKey: st.tab === "신규" ? "RS변화1주" : "RS", onRow: openStock, star: true }));
}

// ---- 관심종목 ---------------------------------------------------------------------
function sparkline(values) {
  if (!values?.length) return h("span", { class: "flat" }, "–");
  const w = 110, hh = 26, min = Math.min(...values), max = Math.max(...values), span = max - min || 1;
  const pts = values.map((x, i) => `${(i / (values.length - 1)) * w},${hh - ((x - min) / span) * (hh - 4) - 2}`).join(" ");
  const color = values[values.length - 1] >= values[0] ? C.up : C.down;
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("width", w); svg.setAttribute("height", hh); svg.innerHTML = `<polyline fill="none" stroke="${color}" stroke-width="1.5" points="${pts}"/>`;
  return svg;
}
async function renderWatch(v) {
  const map = await stockMap();
  v.append(ph("관심종목", "이 브라우저에만 저장됩니다 · 다른 기기나 다른 사람과 공유되지 않습니다"));
  const list = WL.all();
  const input = h("input", { type: "search", list: "stock-list", placeholder: "종목명·ETF 이름이나 코드 입력" });
  const add = () => {
    const code = (input.value.match(/\((\d{6}|[0-9A-Z]{6})\)\s*$/) || [])[1] || input.value.trim();
    const s = map.get(code);
    if (!s) { toast("목록에서 종목을 고르세요"); return; }
    if (!WL.has(code)) WL.toggle(code, s["종목명"], s["종가"]);
    route();
  };
  v.append(h("section", { class: "card" }, h("div", { class: "search-row" }, input, h("button", { class: "btn primary", onclick: add }, "추가"),
    h("span", { class: "src" }, "목록·검색 결과의 ★ 로도 추가할 수 있습니다"))));
  if (!list.length) { v.append(h("div", { class: "empty" }, "관심종목이 없습니다.")); return; }
  const rows = list.map((w) => {
    const s = map.get(w.code) || {};
    return { ...s, code: w.code, 종목명: w.name, added: w.added, addPrice: w.price, 추가후: isNum(s["종가"]) && isNum(w.price) ? (s["종가"] / w.price - 1) * 100 : null };
  });
  const up = rows.filter((r) => r["등락률"] > 0).length, down = rows.filter((r) => r["등락률"] < 0).length;
  const avg = rows.reduce((a, r) => a + (r["등락률"] || 0), 0) / rows.length;
  v.append(h("div", { class: "grid g3 stack" }, kpi("관심종목", `${rows.length}종목`, { sub: `상승 ${up} · 하락 ${down}` }),
    kpi("평균 등락률", pct(avg), { tone: avg, sub: "단순 평균" }), kpi("시세 기준", META?.live ? META.basis : "KRX 종가", { sub: `${META?.generated ?? ""} 업데이트`, small: true })));
  const sparks = {};
  const c = card("관심종목 시세", "행을 누르면 종목 분석", "현재가·등락률은 마지막 업데이트 기준 (10분 간격) · 추이는 KRX 일별 수정주가 60일");
  v.append(c.el);
  const tableEl = () => table(rows, [nameCol, { k: "시장", t: "시장", l: true }, { k: "종가", t: META?.live ? "현재가" : "종가", f: (r) => fmt(r["종가"]) },
    pctCol("등락률", "등락률", 2), { k: "spark", t: "60일 추이", f: (r) => sparkline(sparks[r.code]) }, { k: "거래대금", t: "거래대금(억)", f: (r) => eokWon(r["거래대금"]) },
    rsCol, pctCol("MA20이격", "20일선 이격"), pctCol("52주고점대비", "52주 고점비"), pctCol("추가후", "추가 후"), { k: "added", t: "추가일" }],
    { onRow: openStock, star: true });
  c.body.append(tableEl());
  await Promise.all(rows.map(async (r) => { const ch = await getChart(r.code); if (ch) sparks[r.code] = ch.c.slice(-60); }));
  c.body.innerHTML = ""; c.body.append(tableEl());
}

// ---- 종목 분석 --------------------------------------------------------------------
// 차트 아래 '지표 설명' — 지금 켠 지표만
const GUIDE = {
  "이동평균": ["최근 N개 봉 종가의 평균선 (일봉이면 5·20·60·120일, 주봉이면 주, 월봉이면 월).", "추세 방향을 봅니다. 주가가 선 위면 상승 추세, 아래면 하락 추세. 짧은 선이 긴 선 위로 차례로 놓이면(정배열) 강한 상승 추세입니다."],
  "볼린저밴드": ["20일 평균선 ± 2 표준편차의 띠. 주가의 약 95%가 이 안에서 움직입니다.", "띠가 좁아지면 큰 움직임이 다가온다는 신호, 상단을 뚫고 머물면 강한 상승, 하단 근처는 과매도 구간으로 봅니다."],
  "거래량": ["하루 동안 거래된 주식 수. 회색 선은 20일 평균.", "가격 움직임의 신뢰도를 봅니다. 평균보다 큰 거래량을 동반한 돌파는 믿을 만하고, 거래량 없는 상승은 약합니다."],
  "거래대금": ["하루 거래된 금액 (억원). 회색 선은 20일 평균.", "거래량보다 종목 간 비교가 쉽습니다. 돈이 몰리는 종목(관심 집중)을 찾을 때 씁니다."],
  "RSI": ["최근 14일 상승폭과 하락폭의 비율을 0~100으로 나타낸 값 (Wilder 방식).", "70 이상은 과열(과매수), 30 이하는 침체(과매도)로 봅니다. 강한 상승장에서는 70 이상이 오래 유지되기도 합니다."],
  "MACD": ["12일·26일 지수이동평균의 차이(MACD선)와 그 9일 평균(시그널선). 막대는 둘의 차이.", "MACD선이 시그널선을 위로 뚫으면 매수 신호, 아래로 뚫으면 매도 신호로 봅니다. 막대가 커지면 추세에 힘이 붙는 중입니다."],
  "RS 점수": ["RS 점수 페이지와 같은 점수(1~99)를 날짜별로 다시 계산한 추이. 기간은 RS 점수 페이지에서 고른 값을 씁니다.", "전 종목 중 이 종목 주가 흐름의 순위입니다. 80 이상(음영)이면 상위 20% 주도주, 점수가 오르는 중이면 시장 내 위상이 좋아지는 중입니다."],
  "Mansfield RS": ["(종목 주가 ÷ 시장 지수)를 그 1년(252거래일) 평균과 비교한 값, %. 지수는 소속 시장(KOSPI/KOSDAQ).", "0 위(빨강)면 지난 1년 평균보다 시장 대비 강하고, 0 아래(파랑)면 약합니다. 0선을 아래에서 위로 뚫는 시점을 강세 전환 신호로 봅니다 (스탠 와인스타인)."],
};
function guideTable(keys) {
  const rows = keys.filter((k) => GUIDE[k]).map((k) => h("tr", {}, h("th", {}, k), h("td", {}, GUIDE[k][0]), h("td", {}, GUIDE[k][1])));
  if (!rows.length) return h("div");
  return h("div", { class: "guide" }, h("div", { class: "guide-h" }, "지표 설명 — 지금 차트에 켠 지표"),
    h("table", {}, h("thead", {}, h("tr", {}, h("th", {}, "지표"), h("th", {}, "무엇인가"), h("th", {}, "어떻게 보나"))), h("tbody", {}, rows)),
    h("div", { class: "guide-f" }, "지표는 참고 도구일 뿐 단독으로 매매 신호가 되지는 않습니다. 여러 지표가 같은 방향을 가리킬 때 신뢰도가 높아집니다."));
}

async function renderStock(v, param) {
  const [map, market, dart] = await Promise.all([stockMap(), get("market.json"), get("dart.json")]);
  const code = param || UI.get("stock.last", "005930");
  UI.set("stock.last", code);
  const s = map.get(code);
  const input = h("input", { type: "search", list: "stock-list", placeholder: "종목명·ETF 이름이나 코드 입력", value: s ? `${s["종목명"]} (${code})` : code });
  const go = () => { const m = input.value.match(/\(([0-9A-Z]{6})\)/); const c = m ? m[1] : input.value.trim(); if (map.has(c)) location.hash = `#stock/${c}`; else toast("목록에서 종목을 고르세요"); };
  input.addEventListener("change", go);
  const star = h("button", { class: "btn" + (WL.has(code) ? "" : " primary"), onclick: () => { const on = WL.toggle(code, s?.["종목명"], s?.["종가"]); toast(on ? "관심종목에 추가" : "관심종목에서 뺌"); route(); } },
    WL.has(code) ? "★ 관심종목" : "☆ 관심종목 추가");
  v.append(h("section", { class: "card" }, h("div", { class: "search-row" }, input, h("button", { class: "btn", onclick: go }, "보기"), star)));
  if (!s) { v.append(h("div", { class: "note" }, "종목을 찾을 수 없습니다.")); return; }
  const head = ph(s["종목명"], `${code} · ${s["시장"] ?? ""}${s["중분류"] ? " · " + s["중분류"] : ""} · ${basisLabel()}`);
  head.querySelector("h1").append(h("span", { class: "pv" }, `${fmt(s["종가"])}원`), chgSpan(s["등락률"]));  // 현재가 · 전일 대비
  v.append(head);
  const isETF = s["시장"] === "ETF";
  const rank = [...map.values()].filter((x) => x["시장"] !== "ETF" && isNum(x["시가총액"]) && x["시가총액"] > s["시가총액"]).length + 1;
  const ch = await getChart(code, true);
  if (isETF && ch) {  // ETF 는 지표 파일이 없어 차트에서 52주 고점 대비를 계산
    const c252 = ch.c.slice(-252).filter(isNum), last = META?.live ? s["종가"] : ch.c[ch.c.length - 1];
    s["52주고점대비"] = c252.length ? (last / Math.max(...c252, last) - 1) * 100 : null;
  }
  v.append(h("div", { class: "grid g5 stack" },
    kpi(META?.live ? "현재가" : "종가", `${fmt(s["종가"])}원`, { delta: s["등락률"], dtext: pct(s["등락률"]), sub: META?.live ? META.basis : "KRX 공식 종가" }),
    kpi("시가총액", `${jo(s["시가총액"])}조원`, { sub: isETF ? `ETF · ${s["기초지수"] || ""}` : `전체 ${fmt(rank)}위` }),
    kpi("거래대금", `${eokWon(s["거래대금"])}억원`, { sub: `거래량 ${fmt(s["거래량"])}주` }),
    kpi("52주 고점 대비", pct(s["52주고점대비"], 1), { tone: s["52주고점대비"], sub: isETF ? "최근 252거래일 종가 기준" : `20일선 이격 ${pct(s["MA20이격"], 1)}` }),
    kpi(`RS 점수 · ${rsLabel()}`, isNum(s.RS) ? String(s.RS) : "–", { delta: s["RS변화1주"], dtext: signed(s["RS변화1주"]), sub: isNum(s.RS) ? "1주 전 대비 · 1~99" : isETF ? "ETF 는 RS 점수 없음" : `보통주·상장 ${rsLabel()} 이상만` })));

  const c = card();
  v.append(c.el);
  if (!ch) { c.body.append(h("div", { class: "empty" }, "이 종목은 차트 자료가 없습니다 (우선주·스팩 등은 보통주 차트만 제공).")); }
  else {
    const PANELS = ["거래량", "거래대금", "RSI", "MACD", "RS 점수", "Mansfield RS"];
    const st = { iv: UI.get("ta.iv", "일"), p: UI.get("ta.p2", "6개월"), ma: UI.get("ta.ma", [20, 60, 120]), bb: UI.get("ta.bb", false),
                 panels: UI.get("ta.panels2", ["거래량", "RS 점수"]).filter((x) => PANELS.includes(x)) };
    const KEY = { iv: "ta.iv", p: "ta.p2", ma: "ta.ma", bb: "ta.bb", panels: "ta.panels2" };
    const set = (k, x) => { st[k] = x; UI.set(KEY[k], x); route(); };
    c.body.append(h("div", { class: "controls stack" }, ctl("봉", seg([["일", "일봉"], ["주", "주봉"], ["월", "월봉"]], st.iv, (x) => set("iv", x))),
      ctl("처음 보이는 기간", seg(["3개월", "6개월", "1년", "3년", "5년"], st.p, (x) => set("p", x))),
      ctl("이동평균", chips([5, 20, 60, 120].map((n) => [n, `${n}${st.iv}`]), st.ma, (x) => set("ma", x.sort((a, b) => a - b)))),
      ctl("밴드", chips([["bb", "볼린저 (20, 2σ)"]], st.bb ? ["bb"] : [], (x) => set("bb", x.includes("bb")))),
      ctl("하단 지표", chips(PANELS, st.panels, (x) => set("panels", x)))));
    c.body.append(h("div", { class: "hint-row" }, "차트 위에서 마우스 휠을 아래로 굴리면 더 긴 기간(최대 5년), 위로 굴리면 확대 · 끌면 좌우 이동 · 아래 막대로도 범위 조절"));
    const bmk = s["시장"] === "KOSDAQ" ? "KOSDAQ" : "KOSPI";
    const liveToday = META?.live && META.bas_dd > String(ch.d[ch.d.length - 1]);
    const data = { ...ch, rs: ch[`rs${rsPeriod()}`]?.length ? ch[`rs${rsPeriod()}`] : null, bench: market?.index?.[bmk], benchName: bmk,
      live: liveToday ? { date: META.bas_dd, c: s["종가"], v: s["거래량"], a: isNum(s["거래대금"]) ? s["거래대금"] / 1e8 : null, rs: isNum(s.RS) ? s.RS : null } : null };
    const box = c.body.appendChild(h("div", { class: "chart" }));
    const res = MDChart.render(box, data, { interval: st.iv, window: st.p, ma: st.ma, bb: st.bb, panels: st.panels });
    charts.push(res.chart);
    const missing = [];
    if (res.missing.includes("RS 점수")) missing.push(isETF ? "RS 점수 (ETF 제외)" : `RS 점수 (보통주·상장 ${rsLabel()} 이상)`);
    if (res.missing.includes("Mansfield RS")) missing.push("Mansfield RS (상장 1년 이상)");
    if (missing.length) c.body.append(h("div", { class: "note" }, `이력이 부족해 표시할 수 없음: ${missing.join(" · ")}`));
    c.body.append(guideTable([...(st.ma.length ? ["이동평균"] : []), ...(st.bb ? ["볼린저밴드"] : []), ...st.panels]));
    c.el.append(h("div", { class: "src" }, `출처 KRX 공식 일별 시세 · 수정주가 · 이력 ${res.first || ""}부터 · RS 점수 추이는 최근 약 1년 반 · 지표는 표시 구간 이전 이력까지 포함해 계산${liveToday ? " · 마지막 봉은 오늘 현재가 (시가·고가·저가 없음)" : ""}`));
  }
  if (!isETF) await renderEarnings(v, code, s);
  await renderSupply(v, code, s);
  const mine = (dart || []).filter((r) => r["종목코드"] === code);
  const dc = card("최근 공시", `${mine.length}건`, "출처 OpenDART");
  v.append(dc.el);
  dc.body.append(mine.length ? table(mine.map((r) => ({ ...r })), [{ k: "접수일", t: "접수일", l: true }, { k: "보고서", t: "보고서", l: true },
    { k: "제출인", t: "제출인", l: true }, { k: "rcept_no", t: "원문", f: (r) => h("a", { href: `https://dart.fss.or.kr/dsaf001/main.do?rcpNo=${r.rcept_no}`, target: "_blank", rel: "noopener" }, "열기") }],
    { sortKey: "접수일" }) : h("div", { class: "empty" }, "최근 공시가 없습니다."));
}

/** 실적 · 밸류에이션 — data/fin.json (분기 실적, 억원) + stocks.json 의 PER·PBR·ROE 등 (build.py, analytics.valuation) */
async function renderEarnings(v, code, s) {
  const fin = await get("fin.json");
  const c = card("실적 · 밸류에이션", "분기 실적 · 연결 우선",
    "출처 OpenDART 주요계정 (분기·반기·사업보고서, 4분기 = 연간 − 1~3분기) · PER·ROE 는 최근 4분기 순이익 합 (지배·비지배 합계라 근사치) · PBR 은 최근 분기말 자본총계");
  v.append(c.el);
  const f = fin?.[code];
  if (!f) { c.body.append(h("div", { class: "empty" }, "DART 실적이 없습니다 (금융사처럼 계정 이름이 다르거나 최근 상장 등).")); return; }
  const n1 = (x, d = 1, suf = "") => (isNum(x) ? fmt(x, d) + suf : "–");
  c.body.append(h("div", { class: "grid g6 stack" },
    kpi("PER", n1(s.PER, 1, "배"), { sub: isNum(s.PER) ? "최근 4분기 순이익" : "적자 또는 자료 없음" }),
    kpi("PBR", n1(s.PBR, 2, "배"), { sub: `${s["최근분기"] || ""} 자본 기준` }),
    kpi("ROE", n1(s.ROE, 1, "%"), { sub: "최근 4분기" }), kpi("영업이익률", n1(s["영업이익률"], 1, "%"), { sub: "최근 4분기" }),
    kpi(`매출 YoY · ${s["최근분기"] || ""}`, isNum(s["매출YoY"]) ? pct(s["매출YoY"], 1) : "–", { tone: s["매출YoY"], sub: "전년 같은 분기 대비" }),
    kpi(`영업이익 YoY · ${s["최근분기"] || ""}`, isNum(s["영업이익YoY"]) ? pct(s["영업이익YoY"], 1) : "–", { tone: s["영업이익YoY"],
      sub: s["영업이익연속증가"] ? `${s["영업이익연속증가"]}분기 연속 증가` : "전년 같은 분기 대비" })));
  const box = c.body.appendChild(h("div", { class: "chart" }));
  const margin = f.q.map((_, i) => (isNum(f["영업이익"][i]) && f["매출액"][i] ? +(f["영업이익"][i] / f["매출액"][i] * 100).toFixed(1) : null));
  requestAnimationFrame(() => chart(box, {
    grid: { left: 8, right: 8, top: 30, bottom: 24, containLabel: true }, legend: { top: 0, left: 0, icon: "roundRect", itemWidth: 14, itemHeight: 6, textStyle: { color: C.ink2 } },
    xAxis: { type: "category", data: f.q, axisTick: { show: false }, axisLine: { lineStyle: { color: C.axis } }, axisLabel: { color: C.muted, fontSize: 11.5 } },
    yAxis: [axisY({ position: "left", scale: false, axisLabel: { color: C.muted, fontSize: 11.5, formatter: (x) => fmt(x) + "억" } }),
            axisY({ position: "right", scale: false, splitLine: { show: false }, axisLabel: { color: C.muted, fontSize: 11.5, formatter: (x) => x + "%" } })],
    tooltip: { trigger: "axis", formatter: (ps) => `${ps[0].axisValue}<br>` + ps.map((p) => `${p.marker}${p.seriesName} <b>${p.seriesName === "영업이익률" ? n1(p.value, 1, "%") : n1(p.value, 0, "억")}</b>`).join("<br>") },
    series: [{ name: "매출액", type: "bar", data: f["매출액"], itemStyle: { color: "#c9d6ea", borderRadius: 3 } },
             { name: "영업이익", type: "bar", color: C.up, data: f["영업이익"].map((x) => ({ value: x, itemStyle: { color: (x ?? 0) >= 0 ? C.up : C.down, borderRadius: 3 } })) },
             { name: "영업이익률", type: "line", yAxisIndex: 1, data: margin, color: C.ink, lineStyle: { width: 1.8 }, symbolSize: 6 }],
  }, 330));
  const sd = (await get("segments/index.json"))?.[code] ? await getSeg(code) : null;   // 커버 기업만 (data/segments/)
  if (sd) v.append(segCard(sd, { title: "사업부문별 실적" }).el);
}

/** 공매도 · 신용 · 대차 (시가총액 상위 종목만, 하루 한 번 생성 — build.py build_supply) */
async function renderSupply(v, code, s) {
  const c = card("공매도 · 신용 · 대차", "최근 약 6개월 · 일별",
    "출처 키움 ka10014 (공매도) · ka10013 (신용융자, 결제일 기준이라 하루 늦음) · ka20068 (대차거래) · 기준값은 경험칙 (신용잔고율 5%, 공매도 비중 10%, 대차잔고 20일 ±10%) · 하루 한 번 갱신");
  v.append(c.el);
  const d = await fetch(`data/supply/${code}.json?v=${META ? META.bas_dd : ""}`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
  if (!d) { c.body.append(h("div", { class: "empty" }, "공개 사이트에서는 시가총액 상위 200종목만 제공합니다.")); return; }
  const m = d.m, f1 = (x, dd = 1, suf = "") => (isNum(x) ? fmt(x, dd) + suf : "–");
  const vsAvg = isNum(m["공매도평균가20"]) && isNum(s["종가"]) ? (s["종가"] / m["공매도평균가20"] - 1) * 100 : null;
  c.body.append(h("div", { class: "grid g4 stack" },
    kpi("공매도 비중 · 최근일", f1(m["공매도비중"], 1, "%"), { sub: `20일 평균 ${f1(m["공매도비중20"], 1, "%")} · 거래량 대비` }),
    kpi("20일 공매도 평균단가", f1(m["공매도평균가20"], 0, "원"), { sub: vsAvg != null ? `현재가는 ${pct(vsAvg, 1)}` : "" }),
    kpi("신용잔고율", f1(m["신용잔고율"], 2, "%"), { sub: `잔고 ${eok(m["신용잔고금액"]).replace("+", "")} · 20일 ${isNum(m["신용변화20"]) ? pct(m["신용변화20"], 0) : "–"}` }),
    kpi("대차잔고", isNum(m["대차잔고금액"]) ? eok(m["대차잔고금액"]).replace("+", "") : "–",
      { sub: `${isNum(m["대차비율"]) ? `상장주식의 ${fmt(m["대차비율"], 1)}% · ` : ""}20일 ${isNum(m["대차변화20"]) ? pct(m["대차변화20"], 0) : "–"}` })));
  const ST = { warn: ["주의", C.up, "#fff1f1"], good: ["우호", C.down, "#eef5ff"], info: ["참고", C.ink2, "#f3f4f6"] };
  for (const [lv, text] of d.signals || []) c.body.append(h("div", { style: { background: ST[lv][2], borderRadius: "8px", padding: "7px 11px", margin: "6px 0", fontSize: "13.5px" } },
    h("b", { style: { color: ST[lv][1] } }, ST[lv][0]), "  " + text));
  const box = c.body.appendChild(h("div", { class: "chart" }));
  const avg20 = d["공매도비중"].map((_, i, a) => { const w = a.slice(Math.max(0, i - 19), i + 1).filter(isNum); return w.length >= 5 ? +(w.reduce((x, y) => x + y, 0) / w.length).toFixed(2) : null; });
  const rows = [["공매도 비중 (%)", [{ name: "공매도 비중", type: "bar", data: d["공매도비중"], itemStyle: { color: C.series[4], borderRadius: 2 } },
                                  { name: "20일 평균", type: "line", showSymbol: false, data: avg20, color: C.ink2, lineStyle: { width: 1.4 } }], (x) => fmt(x, 2) + "%"],
    ["신용잔고 (억원)", [{ name: "신용잔고", type: "line", showSymbol: false, connectNulls: true, data: d["신용잔고금액"] || [], color: C.series[1], lineStyle: { width: 2 } }], (x) => fmt(x) + "억"],
    ["대차잔고 (만주)", [{ name: "대차잔고", type: "line", showSymbol: false, connectNulls: true, data: (d["대차잔고"] || []).map((x) => (isNum(x) ? Math.round(x / 1e4) : null)), color: C.series[0], lineStyle: { width: 2 } }], (x) => fmt(x) + "만주"]];
  const H = 140, G = 30;
  requestAnimationFrame(() => chart(box, {
    title: rows.map(([t], i) => ({ text: t, left: 4, top: i * (H + G), textStyle: { fontSize: 12, color: C.ink2, fontWeight: 500 } })),
    grid: rows.map((_, i) => ({ left: 8, right: 64, top: 20 + i * (H + G), height: H - 24 })),
    xAxis: rows.map((_, i) => axisX({ gridIndex: i, data: d.d, boundaryGap: true, axisLabel: { show: i === rows.length - 1, color: C.muted, fontSize: 11, ...dateTicks(d.d) } })),
    yAxis: rows.map((_, i) => axisY({ gridIndex: i, splitNumber: 2, axisLabel: { color: C.muted, fontSize: 10.5, formatter: (x) => fmt(x) } })),
    axisPointer: { link: [{ xAxisIndex: "all" }] },
    tooltip: { trigger: "axis" },
    series: rows.flatMap(([, ss, vf], i) => ss.map((x) => ({ ...x, xAxisIndex: i, yAxisIndex: i, tooltip: { valueFormatter: vf } }))),
  }, rows.length * (H + G) + 10));
}

// ---- 내 투자 (매매 일지 · 포지션 관리) — 계산은 journal.js, 로컬 views/journal_page.py 와 같은 형식 ------------
async function renderJournal(v) {
  const J = window.MDJournal, map = await stockMap();
  const doc = J.store.load(), acc = doc.account;
  const prices = {}; for (const [k, s] of map) if (isNum(s["종가"])) prices[k] = s["종가"];
  const save = () => { if (!J.store.save(doc)) toast("이 브라우저에 저장할 수 없습니다 (사생활 보호 모드 등)"); route(); };
  const won = (x, sg = false) => (isNum(x) ? (sg && x > 0 ? "+" : "") + fmt(x) + "원" : "–");
  v.append(ph("내 투자", `매매 일지 · 포지션 관리 · 이 브라우저에만 저장 · 시세 ${basisLabel()}`));
  const pos = J.positions(doc, prices), perf = J.performance(doc);
  const value = pos.reduce((a, p) => a + (isNum(p.value) ? p.value : 0), 0), cost = pos.reduce((a, p) => a + p.qty * p.avg, 0), pnl = value - cost;
  const risk = pos.reduce((a, p) => a + (isNum(p.risk) ? p.risk : 0), 0), noStop = pos.filter((p) => !p.stop).length;
  v.append(h("div", { class: "grid g5 stack" },
    kpi("보유 평가금액", won(value), { sub: `${pos.length}종목 · 투자금의 ${fmt(value / acc.capital * 100)}%` }),
    kpi("평가손익", won(pnl, true), { tone: pnl, sub: cost ? `${pct(pnl / cost * 100)} (매수원가 대비)` : "" }),
    kpi("실현손익 누계", won(perf.realized, true), { tone: perf.realized, sub: `청산 ${perf.n}건` }),
    kpi("손절 시 총 손실", risk ? won(-risk, true) : "–", { tone: risk ? -risk : null, sub: `투자금의 ${fmt(risk / acc.capital * 100, 1)}%${noStop ? ` · 손절가 없는 종목 ${noStop}` : ""}` }),
    kpi("승률 · 손익비", isNum(perf.win_rate) ? `${fmt(perf.win_rate)}%${isNum(perf.payoff) ? " · " + perf.payoff.toFixed(2) : ""}` : "–", { sub: "청산한 매매 기준" })));
  const TABS = ["보유 포지션", "포지션 크기 계산", "매매 기록", "성과", "설정 · 백업"];
  const tab = TABS.includes(UI.get("jr.tab", TABS[0])) ? UI.get("jr.tab", TABS[0]) : TABS[0];
  v.append(h("div", { class: "stack" }, seg(TABS, tab, (x) => { UI.set("jr.tab", x); route(); })));
  const c = card(); v.append(c.el);
  const B = c.body;
  const picker = (onPick) => {
    const input = h("input", { type: "search", list: "stock-list", placeholder: "종목명·ETF 이름이나 코드 입력" });
    input.addEventListener("change", () => { const code = (input.value.match(/\(([0-9A-Z]{6})\)/) || [])[1] || input.value.trim(); if (map.has(code)) onPick(code, map.get(code)); });
    return input;
  };
  const numIn = (val, attrs = {}) => h("input", { type: "number", value: val ?? "", step: "any", min: "0", style: { width: "140px" }, ...attrs });
  const field = (label, el) => h("label", { class: "ctl" }, h("span", { class: "lbl" }, label), el);
  const nameOf = { k: "name", t: "종목", l: true, f: (r) => h("span", {}, h("span", { class: "name" }, r.name), h("span", { class: "code" }, r.code)) };

  if (tab === "보유 포지션") {
    if (!pos.length) B.append(h("div", { class: "empty" }, "보유 종목이 없습니다. '매매 기록' 탭에서 매수를 기록하세요."));
    for (const p of pos.filter((x) => x.below_stop)) B.append(h("div", { class: "note" }, `${p.name} 현재가 ${fmt(p.price)}원이 손절가 ${fmt(p.stop)}원 이하입니다.`));
    if (pos.length) {
      B.append(table(pos, [nameOf, { k: "qty", t: "수량", f: (r) => fmt(r.qty) }, { k: "avg", t: "평균단가", f: (r) => fmt(r.avg) }, { k: "price", t: "현재가", f: (r) => fmt(r.price) },
        { k: "value", t: "평가금액", f: (r) => fmt(r.value) }, { k: "pnl", t: "손익", f: (r) => signed(r.pnl), cls: (r) => sgn(r.pnl) }, pctCol("pnl_pct", "수익률", 2),
        { k: "weight", t: "비중", f: (r) => fmt(r.weight, 1) + "%" }, { k: "stop", t: "손절가", f: (r) => (r.stop ? fmt(r.stop) : "–") }, pctCol("to_stop", "손절까지", 1),
        { k: "risk", t: "손절 시 손실", f: (r) => (isNum(r.risk) ? signed(-r.risk) : "–"), cls: (r) => sgn(-r.risk) }, { k: "target", t: "목표가", f: (r) => (r.target ? fmt(r.target) : "–") },
        pctCol("to_target", "목표까지", 1), { k: "days", t: "보유일", f: (r) => r.days + "일" }], { sortKey: "value", onRow: openStock }));
      B.append(h("div", { class: "src" }, "손절 시 손실 = 지금 손절가에 모두 팔면 현재 평가금액에서 줄어드는 금액 · 비중·위험은 '설정' 탭의 투자금 기준"));
      const sel = h("select", {}, pos.map((p) => h("option", { value: p.code }, `${p.name} (${p.code})`)));
      const sIn = numIn(doc.meta[pos[0].code]?.stop), tIn = numIn(doc.meta[pos[0].code]?.target);
      sel.addEventListener("change", () => { sIn.value = doc.meta[sel.value]?.stop ?? ""; tIn.value = doc.meta[sel.value]?.target ?? ""; });
      B.append(h("div", { class: "sub-h", style: { marginTop: "14px" } }, "손절가 · 목표가 설정"),
        h("div", { class: "controls" }, field("종목", sel), field("손절가 (원, 비우면 없음)", sIn), field("목표가 (원, 비우면 없음)", tIn),
          h("button", { class: "btn primary", onclick: () => { const m = {}; if (+sIn.value > 0) m.stop = +sIn.value; if (+tIn.value > 0) m.target = +tIn.value; doc.meta[sel.value] = m; save(); } }, "저장")));
    }
  } else if (tab === "포지션 크기 계산") {
    B.append(h("div", { class: "src", style: { fontSize: "13px", marginBottom: "10px" } }, "매수가와 손절가를 정하면, 손절됐을 때 투자금의 몇 %까지만 잃을지에 맞춰 살 수량을 계산합니다. (수량 = 투자금 × 허용 손실% ÷ (매수가 − 손절가), 종목당 최대 비중을 넘으면 줄임)"));
    const st = UI.get("jr.size", {});
    const s = map.get(st.code) || map.get("005930");
    const entry = numIn(st.entry ?? s?.["종가"]), stop = numIn(st.stop ?? Math.round((s?.["종가"] || 0) * 0.92 / 10) * 10);
    const rk = numIn(st.risk ?? acc.risk_pct, { max: "10" }), mw = numIn(st.maxw ?? acc.max_weight, { max: "100" });
    const out = h("div");
    const calc = () => {
      UI.set("jr.size", { code: s?.code, entry: +entry.value, stop: +stop.value, risk: +rk.value, maxw: +mw.value });
      const r = J.positionSize(acc.capital, +rk.value, +entry.value, +stop.value, +mw.value);
      out.replaceChildren();
      if (!r.ok) { out.append(h("div", { class: "note" }, "손절가는 0보다 크고 매수가보다 낮아야 합니다.")); return; }
      out.append(h("div", { class: "grid g4 stack" }, kpi("살 수량", `${fmt(r.qty)}주`, { sub: `투자금 ${fmt(acc.capital)}원 기준` }),
        kpi("매수 금액", won(r.amount), { sub: `투자금의 ${fmt(r.weight, 1)}%${r.capped ? " · 비중 한도로 줄임" : ""}` }),
        kpi("손절 시 손실", won(-r.loss, true), { tone: -r.loss, sub: `투자금의 ${fmt(r.loss_pct, 2)}%` }), kpi("손절폭", `${fmt(r.stop_pct, 1)}%`, { sub: "매수가 대비" })),
        h("button", { class: "btn primary", disabled: r.qty <= 0 || !s, onclick: () => {
          doc.trades.push(J.newTrade(s.code, s["종목명"], "buy", J.today(), +entry.value, r.qty)); doc.meta[s.code] = { ...(doc.meta[s.code] || {}), stop: +stop.value };
          UI.set("jr.tab", "매매 기록"); save(); toast("매매 기록에 추가했습니다"); } }, `${s?.["종목명"] ?? ""} ${fmt(r.qty)}주 매수로 기록`));
    };
    [entry, stop, rk, mw].forEach((x) => x.addEventListener("input", calc));
    B.append(h("div", { class: "controls stack" }, field("종목", picker((code, x) => { UI.set("jr.size", { code, entry: x["종가"], stop: Math.round(x["종가"] * 0.92 / 10) * 10 }); route(); })),
      h("div", { class: "src" }, s ? `${s["종목명"]} (${s.code}) · 현재 ${fmt(s["종가"])}원` : "")),
      h("div", { class: "controls stack" }, field("매수가 (원)", entry), field("손절가 (원)", stop), field("1회 허용 손실 (%)", rk), field("종목당 최대 비중 (%)", mw)), out);
    calc();
  } else if (tab === "매매 기록") {
    let pick = null;
    const name = h("span", { class: "src" }, "종목을 고르세요");
    const side = { v: "buy" }, sideSeg = h("div");
    const drawSide = () => sideSeg.replaceChildren(seg([["buy", "매수"], ["sell", "매도"]], side.v, (x) => { side.v = x; drawSide(); }));
    drawSide();
    const date = h("input", { type: "date", value: J.today(), max: J.today() }), price = numIn(""), qty = numIn(""), fee = numIn(0), stop = numIn("");
    const memo = h("input", { type: "text", maxlength: "200", placeholder: "매매 이유 (선택)", style: { width: "320px" } });
    B.append(h("div", { class: "controls stack" }, field("종목", picker((code, x) => { pick = { code, name: x["종목명"] }; name.textContent = `${x["종목명"]} (${code}) · 현재 ${fmt(x["종가"])}원`; price.value = x["종가"]; })), name),
      h("div", { class: "controls stack" }, field("구분", sideSeg), field("날짜", date), field("가격 (원)", price), field("수량 (주)", qty), field("수수료·세금 (원)", fee)),
      h("div", { class: "controls stack" }, field("손절가 (매수 때, 선택)", stop), field("메모", memo),
        h("button", { class: "btn primary", onclick: () => {
          if (!pick) return toast("종목을 고르세요");
          if (!(+price.value > 0 && +qty.value > 0)) return toast("가격과 수량을 입력하세요");
          doc.trades.push(J.newTrade(pick.code, pick.name, side.v, date.value || J.today(), +price.value, +qty.value, +fee.value || 0, memo.value));
          if (side.v === "buy" && +stop.value > 0) doc.meta[pick.code] = { ...(doc.meta[pick.code] || {}), stop: +stop.value };
          save(); } }, "기록 추가")));
    if (!doc.trades.length) B.append(h("div", { class: "empty" }, "아직 기록이 없습니다."));
    else B.append(table(doc.trades.slice().reverse(), [{ k: "date", t: "날짜", l: true }, { k: "name", t: "종목", l: true }, { k: "side", t: "구분", f: (r) => (r.side === "buy" ? "매수" : "매도"), cls: (r) => (r.side === "buy" ? "up" : "down") },
      { k: "price", t: "가격", f: (r) => fmt(r.price) }, { k: "qty", t: "수량", f: (r) => fmt(r.qty) }, { k: "amt", t: "금액", v: (r) => r.price * r.qty, f: (r) => fmt(r.price * r.qty) },
      { k: "fee", t: "수수료", f: (r) => fmt(r.fee) }, { k: "memo", t: "메모", l: true }, { k: "del", t: "", f: (r) => h("button", { class: "btn", onclick: (e) => { e.stopPropagation(); if (confirm(`${r.date} ${r.name} ${r.side === "buy" ? "매수" : "매도"} 기록을 지울까요?`)) { doc.trades = doc.trades.filter((x) => x.id !== r.id); save(); } } }, "삭제") }],
      { limit: 1000 }));
  } else if (tab === "성과") {
    if (!perf.n) B.append(h("div", { class: "empty" }, "청산(매도)한 매매가 아직 없습니다."));
    else {
      B.append(h("div", { class: "grid g4 stack" }, kpi("평균 이익", isNum(perf.avg_win) ? pct(perf.avg_win, 1) : "–", { sub: "이긴 매매 평균" }),
        kpi("평균 손실", isNum(perf.avg_loss) ? pct(perf.avg_loss, 1) : "–", { sub: "진 매매 평균" }), kpi("기대값", pct(perf.expectancy), { tone: perf.expectancy, sub: "1회 매매 평균 수익률" }),
        kpi("평균 보유", `${fmt(perf.avg_days)}일`, { sub: "첫 매수 ~ 매도" })));
      const byDay = new Map(); for (const x of perf.closed) byDay.set(x.date, (byDay.get(x.date) || 0) + x.pnl);
      const ds = [...byDay.keys()].sort(); let run = 0; const cum = ds.map((d) => (run += byDay.get(d)));
      if (ds.length >= 2) { const box = B.appendChild(h("div", { class: "chart" })); requestAnimationFrame(() => lineChart(box, { 실현손익: { d: ds, v: cum } }, { height: 260, unit: "원", digits: 0, zero: true })); }
      B.append(table(perf.closed.slice().reverse(), [{ k: "date", t: "매도일", l: true }, { k: "name", t: "종목", l: true }, { k: "qty", t: "수량", f: (r) => fmt(r.qty) },
        { k: "buy", t: "평균 매수가", f: (r) => fmt(r.buy) }, { k: "sell", t: "매도가", f: (r) => fmt(r.sell) }, { k: "pnl", t: "손익", f: (r) => signed(r.pnl), cls: (r) => sgn(r.pnl) },
        pctCol("pnl_pct", "수익률", 2), { k: "days", t: "보유일", f: (r) => r.days + "일" }], { limit: 1000 }));
    }
  } else {
    const cap = numIn(acc.capital, { step: "1000000" }), rk = numIn(acc.risk_pct, { max: "10" }), mw = numIn(acc.max_weight, { max: "100" });
    B.append(h("div", { class: "controls stack" }, field("투자금 (원)", cap), field("1회 허용 손실 (%) · 보통 0.5~2", rk), field("종목당 최대 비중 (%)", mw),
      h("button", { class: "btn primary", onclick: () => { doc.account = { capital: +cap.value || acc.capital, risk_pct: +rk.value || acc.risk_pct, max_weight: +mw.value || acc.max_weight }; save(); toast("저장했습니다"); } }, "저장")));
    const file = h("input", { type: "file", accept: "application/json,.json", style: { display: "none" } });
    file.addEventListener("change", async () => {
      try { const d = J.normalize(JSON.parse(await file.files[0].text())); if (confirm(`매매 기록 ${d.trades.length}건으로 지금 기록을 바꿀까요?`)) { J.store.save(d); route(); toast("가져왔습니다"); } }
      catch { toast("JSON 파일을 읽지 못했습니다"); }
    });
    const exp = () => { const blob = new Blob([JSON.stringify(J.normalize(doc), null, 1)], { type: "application/json" }); const a = h("a", { href: URL.createObjectURL(blob), download: `market-desk-journal-${J.today().replace(/-/g, "")}.json` }); a.click(); URL.revokeObjectURL(a.href); };
    B.append(h("div", { class: "sub-h", style: { marginTop: "8px" } }, "백업 · 옮기기"),
      h("div", { class: "src", style: { fontSize: "13px" } }, "기록은 이 브라우저에만 있습니다. 브라우저 데이터를 지우면 사라지니 가끔 내보내 두세요. 로컬 대시보드의 '내 투자'와 같은 형식이고, 나중에 로그인 사이트로 옮길 때도 이 파일을 씁니다."),
      h("div", { class: "controls", style: { marginTop: "8px" } }, h("button", { class: "btn", onclick: exp }, "내보내기 (JSON)"), h("button", { class: "btn", onclick: () => file.click() }, "가져오기 (지금 기록을 바꿔치기)"), file));
  }
  v.append(h("div", { class: "src" }, "이 기능은 기록·계산 도구이며 투자 권유가 아닙니다. 현재가는 마지막 업데이트 시세입니다."));
}

// ---- 포트폴리오 제안 — 계산은 portfolio.py (publish/build.py → data/portfolio.json), 로컬 views/portfolio_page.py 와 같은 내용 ----
async function renderPortfolio(v) {
  const P = await get("portfolio.json");
  v.append(ph("포트폴리오 제안", `버핏(품질·가치) + 미너비니(추세·실적 가속) · 운용 가이드라인 한도 · ${basisLabel()}`));
  if (!P) { v.append(h("div", { class: "empty" }, "포트폴리오 자료가 아직 없습니다.")); return; }
  const R = P.regime, Q = P.proposal, M = P.model || {}, S = M.summary;
  v.append(h("div", { class: "grid g4 stack" },
    kpi("시장 국면", R.label, { sub: `조건 ${R.n}/3 충족` }),
    kpi("목표 주식 비중", `${fmt(Q.stock, 1)}%`, { sub: `국면 기준 ${fmt(R.equity)}% · ${Q.rows.length}종목` }),
    kpi("목표 현금", `${fmt(Q.cash, 1)}%`, { sub: "10~50%, 가급적 낮게" }),
    kpi("모델 수익률", S ? pct(S.ret) : "–", { tone: S ? S.ret : null, sub: S ? `KOSPI ${pct(S.kospi)} · 초과 ${isNum(S.excess) ? (S.excess > 0 ? "+" : "") + S.excess.toFixed(2) + "%p" : "–"}` : "기록 시작 전" })));
  // 매매 시간 안내 (한국 시간 기준)
  const kst = new Date(Date.now() + (new Date().getTimezoneOffset() + 540) * 60000), hm = kst.getHours() * 60 + kst.getMinutes();
  const win = P.rules.windows.map(([a, b]) => [a, b, +a.slice(0, 2) * 60 + +a.slice(3), +b.slice(0, 2) * 60 + +b.slice(3)]);
  const market = await get("market.json");
  const extreme = (market?.ticker || []).some((t) => t.fmt === "idx" && Math.abs(t.chg) >= P.rules.extreme);
  const inWin = kst.getDay() > 0 && kst.getDay() < 6 && win.some((w) => hm >= w[2] && hm < w[3]);
  const wins = win.map((w) => `${w[0]}–${w[1]}`).join(" · ");
  v.append(h("div", { class: "note stack" }, extreme ? `오늘은 KOSPI·KOSDAQ 중 하나가 ±${P.rules.extreme}% 이상 움직였습니다 → 가이드라인상 언제든 매매 가능합니다.`
    : inWin ? `지금은 매매 권장 시간입니다 (${wins}).` : `매매 권장 시간: ${wins} (KOSPI·KOSDAQ 하루 ±${P.rules.extreme}% 이상이면 언제든).`));

  const TABS = ["제안 비중", "후보 점수", "모델 포트폴리오", "백테스트", "규칙"];
  const tab = TABS.includes(UI.get("pf.tab", TABS[0])) ? UI.get("pf.tab", TABS[0]) : TABS[0];
  v.append(h("div", { class: "stack" }, seg(TABS, tab, (x) => { UI.set("pf.tab", x); route(); })));
  const n0 = (x) => (isNum(x) ? fmt(x) : "–");
  const scoreCols = [{ k: "점수", t: "점수", f: (r) => n0(r["점수"]) }, { k: "품질", t: "품질", f: (r) => n0(r["품질"]) }, { k: "가치", t: "가치", f: (r) => n0(r["가치"]) },
    { k: "성장", t: "성장", f: (r) => n0(r["성장"]) }, { k: "추세", t: "추세", f: (r) => n0(r["추세"]) }, { k: "트렌드", t: "트렌드 템플릿", f: (r) => `${r["트렌드"] ?? "–"}/8` },
    { k: "RS", t: "RS", f: (r) => n0(r.RS) }, { k: "ROE", t: "ROE", f: (r) => (isNum(r.ROE) ? fmt(r.ROE, 1) + "%" : "–") }, { k: "PER", t: "PER", f: (r) => (isNum(r.PER) ? fmt(r.PER, 1) : "–") },
    pctCol("영업이익YoY", "영업이익 YoY", 0)];

  if (tab === "제안 비중") {
    const c = card("목표 비중", `점수 상위 종목 · 한도 안에서 점수 비례 · 현금 ${fmt(Q.cash, 1)}%`, "삼성전자·SK하이닉스는 시장 비중 × 점수 기울기(0.5~1.5배) × 주식 비중 · 나머지는 점수 비례, 한도에 막힌 몫은 다음 순위 종목 → 현금");
    v.append(c.el);
    if (!Q.rows.length) c.body.append(h("div", { class: "empty" }, "관문을 모두 통과한 종목이 없어 이번엔 전부 현금입니다."));
    else c.body.append(table(Q.rows, [nameCol, { k: "대분류", t: "업종", l: true },
      { k: "비중", t: "목표 비중", f: (r) => h("span", {}, h("span", { class: "bar" }, h("i", { style: { width: Math.min(100, r["비중"] / 15 * 100) + "%" } })), fmt(r["비중"], 1) + "%") },
      { k: "한도", t: "한도", f: (r) => fmt(r["한도"]) + "%" }, ...scoreCols, { k: "근거", t: "근거", l: true }], { sortKey: "비중", onRow: openStock, maxH: 520 }));
    const g = h("div", { class: "grid g-3-2 stack" });
    v.append(g);
    const sc = card("업종 비중과 상한", "WICS 대분류 · 시장 비중은 KOSPI+KOSDAQ 시가총액 기준");
    sc.body.append(table(Q.sectors, [{ k: "업종", t: "업종", l: true }, { k: "시장비중", t: "시장 비중", f: (r) => fmt(r["시장비중"], 1) + "%" },
      { k: "상한", t: "포트폴리오 상한", f: (r) => fmt(r["상한"], 1) + "%" },
      { k: "포트폴리오", t: "포트폴리오", f: (r) => h("span", {}, h("span", { class: "bar" }, h("i", { style: { width: Math.min(100, r["포트폴리오"] / Math.max(r["상한"], 1) * 100) + "%" } })), fmt(r["포트폴리오"], 1) + "%") }],
      { sortKey: "시장비중", maxH: 420, hint: "막대 = 상한 대비 사용량" }));
    const ck = card("가이드라인 점검");
    for (const x of Q.checks) ck.body.append(h("div", { class: "pf-check" }, h("b", { class: x["지킴"] ? "ok" : "bad" }, x["지킴"] ? "지킴" : "위반"), h("span", {}, x["규칙"]), h("span", { class: "v" }, x["값"])));
    ck.body.append(h("div", { class: "pf-sub" }, `시장 국면: ${R.label} → 주식 ${fmt(R.equity)}% · 현금 ${fmt(R.cash)}%`));
    for (const x of R.checks) ck.body.append(h("div", { class: "pf-check" }, h("b", { class: x["충족"] ? "ok" : "bad" }, x["충족"] ? "충족" : "미충족"), h("span", {}, x["조건"]), h("span", { class: "v" }, x["값"])));
    g.append(sc.el, ck.el);
  } else if (tab === "후보 점수") {
    const gates = P.gates || {};
    const c = card("관문 통과 종목 점수 상위 40", ["통과", "추세", "실적", "유동성"].map((k) => `${k} ${fmt(gates[k] || 0)}`).join(" · "),
      `관문: 유동성(시총 ${fmt(P.rules.min_cap / 1e8)}억·거래대금 ${fmt(P.rules.min_value / 1e8)}억) → 실적(순이익 흑자·ROE 8%·부채비율 200%) → 추세(200일선 위·52주 고점 −35% 이내) · 점수는 관문 통과 종목끼리 백분위`);
    v.append(c.el);
    c.body.append(table(P.candidates, [nameCol, { k: "대분류", t: "업종", l: true }, { k: "시가총액", t: "시총(조)", f: (r) => jo(r["시가총액"]) }, ...scoreCols,
      { k: "PBR", t: "PBR", f: (r) => (isNum(r.PBR) ? fmt(r.PBR, 2) : "–") }, { k: "부채비율", t: "부채비율", f: (r) => (isNum(r["부채비율"]) ? fmt(r["부채비율"]) + "%" : "–") }],
      { sortKey: "점수", onRow: openStock, star: true }));
    const mc = card("삼성전자 · SK하이닉스", "예외 한도 40% · 30% — 관문을 통과할 때만 시장 비중 기준으로 담습니다");
    v.append(mc.el);
    mc.body.append(table(P.mega, [nameCol, { k: "관문", t: "관문", l: true }, { k: "점수", t: "점수", f: (r) => n0(r["점수"]) },
      pctCol("MA200이격", "200일선 대비"), pctCol("52주고점대비", "52주 고점 대비"), { k: "트렌드", t: "트렌드 템플릿", f: (r) => `${r["트렌드"] ?? "–"}/8` },
      { k: "RS", t: "RS", f: (r) => n0(r.RS) }, { k: "ROE", t: "ROE", f: (r) => (isNum(r.ROE) ? fmt(r.ROE, 1) + "%" : "–") }], { onRow: openStock }));
  } else if (tab === "모델 포트폴리오") {
    if (!S) { v.append(h("div", { class: "empty" }, "모델 포트폴리오 기록이 아직 없습니다. 장 마감 뒤 첫 업데이트에서 시작합니다.")); return; }
    v.append(h("div", { class: "grid g5 stack" },
      kpi("모델 수익률", pct(S.ret), { tone: S.ret, sub: `${ymd(S.start)} 시작 · 1억 원 기준` }),
      kpi("KOSPI", pct(S.kospi), { tone: S.kospi, sub: "같은 기간" }),
      kpi("초과 수익", isNum(S.excess) ? (S.excess > 0 ? "+" : "") + S.excess.toFixed(2) + "%p" : "–", { tone: S.excess, sub: "모델 − KOSPI" }),
      kpi("최대 낙폭", `${S.mdd.toFixed(2)}%`, { tone: S.mdd < 0 ? S.mdd : null, sub: "고점 대비" }),
      kpi("현금 비중", `${fmt(S.cash, 1)}%`, { sub: `매매 ${S.n_trades}건` })));
    const nc = card("누적 수익률 — 모델 vs 지수", "%, 시작일 = 0", `모델: ${P.rules.rebalance === "month" ? "월간" : "주간"} 리밸런싱(다음 거래일 시가 체결) · 손절 −8% · 수수료·세금 근사 반영`);
    v.append(nc.el);
    if (S.series.d.length >= 2) {
      const box = h("div", { class: "chart" }); nc.body.append(box);
      const ser = {}; for (const k of ["모델", "코스피", "코스닥"]) ser[k] = { d: S.series.d, v: S.series[k] };
      requestAnimationFrame(() => lineChart(box, ser, { height: 300, unit: "%", digits: 2, zero: true, colors: { 모델: "#e5383b", 코스피: "#1e6fd9", 코스닥: "#8b8f97" } }));
    } else nc.body.append(h("div", { class: "empty" }, "이틀 이상 쌓이면 그립니다."));
    if (M.holdings?.length) {
      const hc = card("보유 종목"); v.append(hc.el);
      hc.body.append(table(M.holdings, [nameCol, { k: "비중", t: "비중", f: (r) => fmt(r["비중"], 1) + "%" }, { k: "매수가", t: "매수가", f: (r) => fmt(r["매수가"]) },
        { k: "현재가", t: "현재가", f: (r) => fmt(r["현재가"]) }, pctCol("수익률", "수익률", 2), { k: "편입일", t: "편입일", l: true, f: (r) => ymd(r["편입일"]) }], { sortKey: "비중", onRow: openStock }));
    }
    if (M.pending?.orders?.length) {
      const pc = card("다음 거래일 시가 주문", `${ymd(M.pending.from)} 장 마감 기준`); v.append(pc.el);
      pc.body.append(table(M.pending.orders, [{ k: "name", t: "종목", l: true, f: (r) => h("span", { class: "name" }, r.name) },
        { k: "side", t: "구분", l: true, f: (r) => h("b", { class: r.side === "buy" ? "up" : "down" }, r.side === "buy" ? "매수" : "매도") },
        { k: "pct", t: "규모", f: (r) => (r.side === "buy" ? `${fmt(r.pct, 1)}%` : `보유의 ${fmt(r.frac * 100)}%`) }, { k: "why", t: "이유", l: true }], { hint: "" }));
    }
    if (M.trades?.length) {
      const tc = card("매매 기록", "최근 60건"); v.append(tc.el);
      tc.body.append(table(M.trades, [{ k: "date", t: "날짜", l: true, f: (r) => ymd(r.date) }, { k: "name", t: "종목", l: true, f: (r) => h("span", { class: "name" }, r.name) },
        { k: "side", t: "구분", l: true, f: (r) => h("b", { class: r.side === "매수" ? "up" : "down" }, r.side) }, { k: "price", t: "가격", f: (r) => fmt(r.price) },
        { k: "amount", t: "금액", f: (r) => fmt(r.amount) }, { k: "why", t: "이유", l: true }], { hint: "" }));
    }
  } else if (tab === "백테스트") {
    const B = P.backtest;
    if (!B) { v.append(h("div", { class: "empty" }, "백테스트 결과가 아직 없습니다.")); return; }
    const m = B.stats["모델"], k = B.stats["코스피"];
    v.append(h("div", { class: "src stack" }, `${B.start} ~ ${B.end} · 같은 규칙(관문·점수·한도·국면·손절·리밸런싱 주기)을 그날 알 수 있던 자료로 다시 계산 · ${B.generated} 계산`));
    v.append(h("div", { class: "grid g5 stack" },
      kpi("모델 누적", pct(m.total, 1), { tone: m.total, sub: `연 ${pct(m.cagr, 1)}` }),
      kpi("KOSPI 누적", pct(k.total, 1), { tone: k.total, sub: `연 ${pct(k.cagr, 1)}` }),
      kpi("연 초과 수익", (m.cagr - k.cagr > 0 ? "+" : "") + (m.cagr - k.cagr).toFixed(1) + "%p", { tone: m.cagr - k.cagr, sub: `KOSPI보다 앞선 날 ${fmt(B.beat_kospi_days)}%` }),
      kpi("최대 낙폭", `${m.mdd.toFixed(1)}%`, { tone: m.mdd, sub: `KOSPI ${k.mdd.toFixed(1)}%` }),
      kpi("샤프 지수", m.sharpe.toFixed(2), { sub: `KOSPI ${k.sharpe.toFixed(2)} · 평균 현금 ${fmt(B.avg_cash)}%` })));
    const nc = card("누적 수익률 — 모델 vs 지수", "%, 시작일 = 0", "체결은 다음 날 시가 · 수수료·세금 근사 · KOSPI는 배당 제외 가격 지수");
    v.append(nc.el);
    const box = h("div", { class: "chart" }); nc.body.append(box);
    const ser = {}; for (const n of ["모델", "코스피", "코스닥"]) ser[n] = { d: B.series.d, v: B.series[n] };
    requestAnimationFrame(() => lineChart(box, ser, { height: 340, unit: "%", digits: 1, zero: true, colors: { 모델: "#e5383b", 코스피: "#1e6fd9", 코스닥: "#8b8f97" } }));
    const g = h("div", { class: "grid g-3-2 stack" }); v.append(g);
    const yc = card("연도별 수익률", "%");
    yc.body.append(table(B.yearly.map((r) => ({ ...r, 초과: r["모델"] - r["코스피"] })), [{ k: "연도", t: "연도", l: true }, pctCol("모델", "모델"), pctCol("코스피", "KOSPI"),
      pctCol("코스닥", "KOSDAQ"), { k: "초과", t: "초과(KOSPI)", f: (r) => (r["초과"] > 0 ? "+" : "") + r["초과"].toFixed(1) + "%p", cls: (r) => sgn(r["초과"]) }], { sortKey: "연도", desc: false, hint: "" }));
    const T = B.trades, tc = card("매매", `매매 ${fmt(T.n)}건 · 매도 ${fmt(T.sells)}건`);
    if (isNum(T.win_rate)) tc.body.append(h("div", { class: "pf-sub" }, `승률 ${fmt(T.win_rate)}% · 평균 이익 ${pct(T.avg_win, 1)} · 평균 손실 ${pct(T.avg_loss, 1)}`));
    for (const [why, n] of Object.entries(T.reasons || {})) tc.body.append(h("div", { class: "pf-check" }, h("span", {}, why), h("span", { class: "v" }, `${fmt(n)}건`)));
    g.append(yc.el, tc.el);
    if (B.variants?.length) {
      const years = Object.keys(B.variants[0]).filter((k) => /^\d{4}$/.test(k));
      const vc = card("규칙 비교 — 같은 자료로 7가지", "연수익률 · 최대 낙폭 · 연도별 수익률 % · 채택: G",
        "A 처음 규칙(주간) → B 보유 30위 안 유지 → C 월간 리밸런싱 (D~G 는 모두 월간) → D 시총 5,000억·거래대금 50억 → E 삼성전자·SK하이닉스 추세 관문 예외 → F 손절 −12% / G 추세 점수 45% · 같은 자료에서 가장 좋은 것을 골랐으므로 실제 기대치는 이보다 낮게 볼 것");
      v.append(vc.el);
      vc.body.append(table(B.variants, [{ k: "규칙", t: "규칙", l: true, f: (r) => h("b", {}, r["규칙"]) }, pctCol("연수익률", "연수익률"),
        { k: "최대낙폭", t: "최대 낙폭", f: (r) => fmt(r["최대낙폭"], 1) + "%" }, { k: "샤프", t: "샤프", f: (r) => (isNum(r["샤프"]) ? r["샤프"].toFixed(2) : "–") },
        ...years.map((y) => pctCol(y, y, 0))], { hint: "" }));
    }
    v.append(h("div", { class: "src" }, "한계: WICS 업종 분류는 현재 것 · 그 사이 상장폐지된 회사는 DART 실적을 찾지 못해 후보에서 빠짐(결과가 다소 좋게 나올 수 있음) · 과거 성과가 미래 수익을 보장하지 않습니다."));
  } else {
    const c = card("규칙"); v.append(c.el);
    const W = P.rules.weights;
    c.body.append(h("div", { class: "pf-rules", html: `
<h4>운용 가이드라인 (사용자 지정)</h4><ul>
<li>종목당 15% 이하 · 예외: 삼성전자 40%, SK하이닉스 30% (2026-07-01부터). 두 종목은 <b>시장 비중 × 점수 기울기(0.5~1.5배) × 주식 비중</b>으로만 담아 근거 없는 큰 비중을 피함</li>
<li>WICS 대분류 업종 비중 ≤ 시장 비중 × 3 · 시장 비중 5% 이하 업종은 10%까지</li>
<li>시가총액 1조 미만 합계 30% 이하 · 1,000억 미만 편입 금지</li>
<li>현금 10~50% (가급적 낮게) · 매매는 ${wins} (지수 ±${P.rules.extreme}% 날은 언제든)</li>
<li>투자전략·기업분석 리포트는 참고만 하고, 리포트만 보고 매매하지 않음 (리포트 메모는 운영자 PC 에만 두고 이 사이트엔 올리지 않음)</li></ul>
<h4>시장 국면 → 주식 비중</h4><ul><li>KOSPI &gt; 200일선 · 50일선 상승 · 시장 체력 50 이상 — 3개 충족 90%, 2개 75%, 1개 60%, 0개 50%</li></ul>
<h4>G 규칙 (2026-10-21 백테스트 7종 비교 후 채택 — '백테스트' 탭)</h4>
<h4>관문 (하나라도 걸리면 신규 편입 안 함)</h4><ol>
<li>유동성 — 시가총액 ${fmt(P.rules.min_cap / 1e8)}억 이상, 20일 평균 거래대금 ${fmt(P.rules.min_value / 1e8)}억 이상, 관리·투자주의환기·스팩 제외 (가이드라인 1,000억보다 엄격)</li>
<li>실적(버핏) — 최근 4분기 순이익 흑자, ROE 8% 이상, 금융 외에는 영업이익 흑자·부채비율 200% 이하</li>
<li>추세(미너비니) — 종가 &gt; 200일선, 52주 고점 대비 −35% 이내${P.rules.mega_trend ? "" : " · 삼성전자·SK하이닉스는 이 관문 예외 (실적만 맞으면 시장 비중 근처로)"}</li></ol>
<h4>점수 (0~100, 관문 통과 종목끼리 백분위)</h4><ul>
<li>품질 ${Math.round(W["품질"] * 100)}% (ROE · 영업이익률 · 영업이익 연속 증가) · 가치 ${Math.round(W["가치"] * 100)}% (이익수익률 · 1/PBR)</li>
<li>성장 ${Math.round(W["성장"] * 100)}% (분기 영업이익·매출 전년 대비) · 추세 ${Math.round(W["추세"] * 100)}% (트렌드 템플릿 충족 수 · RS)</li>
<li>비중: 점수 상위 12종목에 점수 비례 (이미 보유한 종목은 ${P.rules.hold_rank}위 안이면 유지), 한도에 막힌 몫은 다음 순위 → 현금</li></ul>
<h4>모델 포트폴리오 매매 규칙 (1억 원으로 시작한 것으로 기록)</h4><ul>
<li>${P.rules.rebalance === "month" ? "월간" : "주간"} 리밸런싱: 그 ${P.rules.rebalance === "month" ? "달" : "주"} 첫 장 마감 뒤 목표를 정하고 다음 거래일 시가에 체결, 목표와 ${P.rules.band}%p 넘게 다를 때만 · 현금이 55%를 넘으면 바로 다시 채움</li>
<li>손절: 매수가 −${P.rules.stop}% · 추세 이탈: 50일선 아래 + 거래량 1.5배 · 관문(유동성·실적) 탈락 → 다음 날 시가 매도</li>
<li>이익 실현: +${P.rules.trim}%에서 1/3 (한 번) · 수수료·세금 근사 반영</li></ul>
<h4>다음 단계</h4><ul><li>현금흐름(영업현금흐름·설비투자·FCF) 관문과 5년 ROE 안정성 — DART 전체 재무제표를 모아 붙일 예정</li></ul>` }));
  }
  v.append(h("div", { class: "src" }, "공개된 투자 원칙을 규칙으로 옮긴 계산이며 투자 권유가 아닙니다. 최종 판단과 주문은 직접 하세요."));
}

async function renderDart(v) {
  const dart = await get("dart.json");
  v.append(ph("공시", "OpenDART 최근 공시"));
  const st = { m: UI.get("dt.m", ["유가", "코스닥"]), q: UI.get("dt.q", "") };
  const set = (k, x) => { st[k] = x; UI.set("dt." + k, x); route(); };
  v.append(h("section", { class: "card" }, h("div", { class: "controls" }, ctl("시장", chips(["유가", "코스닥", "코넥스", "기타"], st.m, (x) => set("m", x))),
    ctl("검색", h("input", { type: "search", placeholder: "회사명 또는 보고서명 (예: 유상증자, 자기주식)", value: st.q, style: { width: "320px" }, onchange: (e) => set("q", e.target.value) })))));
  const rows = (dart || []).filter((r) => (!st.m.length || st.m.includes(r["시장"])) && (!st.q || (r["회사"] + r["보고서"]).includes(st.q)));
  const c = card(`${fmt(rows.length)}건`, `전체 ${fmt((dart || []).length)}건 중`, "출처 OpenDART");
  v.append(c.el);
  c.body.append(table(rows, [{ k: "접수일", t: "접수일", l: true }, { k: "시장", t: "시장", l: true }, { k: "회사", t: "회사", l: true, f: (r) => h("span", { class: "name" }, r["회사"]) },
    { k: "종목코드", t: "코드", l: true }, { k: "보고서", t: "보고서", l: true }, { k: "제출인", t: "제출인", l: true },
    { k: "rcept_no", t: "원문", f: (r) => h("a", { href: `https://dart.fss.or.kr/dsaf001/main.do?rcpNo=${r.rcept_no}`, target: "_blank", rel: "noopener", onclick: (e) => e.stopPropagation() }, "열기") }],
    { onRow: (r) => r["종목코드"] && openStock({ code: r["종목코드"] }), limit: 500 }));
}

// ---- 매크로: 국채 금리 (한국 · 미국 · 일본) — 로컬 views/macro.py _bonds 와 같은 구성 ------------------------------
const TENORS = ["1년", "2년", "3년", "5년", "10년", "30년"];
const COUNTRY_COL = { 한국: C.series[0], 미국: C.series[1], 일본: C.series[2] };
/** 두 시계열의 같은 날짜끼리 a − b */
function diffSeries(a, b) {
  if (!a?.d?.length || !b?.d?.length) return null;
  const m = new Map(b.d.map((d, i) => [d, b.v[i]]));
  const d = [], v = [];
  a.d.forEach((x, i) => { if (m.has(x) && isNum(a.v[i]) && isNum(m.get(x))) { d.push(x); v.push(+(a.v[i] - m.get(x)).toFixed(4)); } });
  return d.length ? { d, v } : null;
}
/** days_ago 일 전(그날 또는 직전 영업일)의 값 [날짜, 값] */
function valueAgo(s, daysAgo) {
  if (!s?.d?.length) return null;
  const end = new Date(s.d[s.d.length - 1]); end.setDate(end.getDate() - daysAgo);
  const lim = end.toISOString().slice(0, 10);
  for (let i = s.d.length - 1; i >= 0; i--) if (s.d[i] <= lim && isNum(s.v[i])) return [s.d[i], s.v[i]];
  return null;
}
function renderBonds(v, macro, cut, period) {
  const B = macro?.bonds;
  if (!B) { v.append(h("div", { class: "note" }, "국채 금리 데이터가 없습니다.")); return; }
  const policy = { 한국: ["기준금리", macro.ecos?.["기준금리"]], 미국: ["기준금리(실효)", macro.fred?.["미 기준금리(실효)"]], 일본: [null, null] };
  const NOTE = { 한국: "출처 한국은행 ECOS (국고채 유통수익률, 금융투자협회 최종호가)", 미국: "출처 FRED (미 재무부 국채 고정만기 수익률)", 일본: "출처 일본 재무성 (JGB 국채 금리, 일별)" };
  for (const country of ["한국", "미국", "일본"]) {
    const T = TENORS.filter((t) => B[country]?.[t]?.d?.length > 1);
    if (!T.length) continue;
    v.append(h("div", { class: "sub-h", style: { marginTop: "14px" } }, `${country} 국채`));
    const now = policyNow(macro.policy, country);  // 맨 왼쪽 = 지금 기준금리 (bp 는 마지막 변경 폭)
    const first = now ? [kpi("기준금리", now.text, { delta: now.d, dtext: now.dtext, small: now.range })] : [];
    v.append(h("div", { class: `grid ${first.length ? "g7" : "g6"} stack` }, first, T.map((t) => {
      const s = B[country][t], L = s.v.length - 1, d = (s.v[L] - s.v[L - 1]) * 100;
      return kpi(`${t} · ${s.d[L].slice(5).replace("-", "/")}`, `${s.v[L].toFixed(3)}%`, { delta: d, dtext: `${d > 0 ? "+" : ""}${d.toFixed(1)}bp` });
    })));
    const g = h("div", { class: "grid g-3-2 stack" }); v.append(g);
    const lines = Object.fromEntries(T.map((t) => [t, cut(B[country][t])]));
    const [pn, ps] = policy[country];
    if (ps) lines[pn] = cut(ps);
    const c1 = card(`${country} 국채 금리 추이`, `연 % · ${period}`, NOTE[country]);
    const c2 = card(`${country} 수익률 곡선`, "x = 만기 · 오늘 · 1개월 전 · 1년 전");
    g.append(c1.el, c2.el);
    requestAnimationFrame(() => {
      lineChart(c1.body.appendChild(h("div", { class: "chart" })), Object.fromEntries(Object.entries(lines).filter(([, s]) => s?.d?.length)), { height: 320, unit: "%", digits: 2, left: true });
      const series = [["오늘", 0, "solid"], ["1개월 전", 30, "dotted"], ["1년 전", 365, "dashed"]].map(([lab, ago, ty]) => {
        const pts = T.map((t) => valueAgo(B[country][t], ago));
        const when = pts.find(Boolean)?.[0];
        return { name: `${lab}${when ? ` (${when.slice(2).replaceAll("-", ".")})` : ""}`, type: "line", data: pts.map((x) => (x ? +x[1].toFixed(3) : null)), symbolSize: 6, connectNulls: true,
                 lineStyle: { type: ty, width: ago ? 1.5 : 2.4 }, color: ago ? C.ink2 : COUNTRY_COL[country] };
      });
      chart(c2.body.appendChild(h("div", { class: "chart" })), {
        grid: { left: 8, right: 12, top: 30, bottom: 8, containLabel: true }, legend: { top: 0, left: 0, textStyle: { color: C.ink2 } },
        xAxis: axisX({ data: T, boundaryGap: false }), yAxis: axisY({ position: "left", axisLabel: { color: C.muted, formatter: (x) => x.toFixed(2) + "%" } }),
        tooltip: { trigger: "axis", valueFormatter: (x) => (isNum(x) ? x.toFixed(3) + "%" : "–") }, series,
      }, 320);
    });
  }
  v.append(h("div", { class: "sub-h", style: { marginTop: "14px" } }, "3개국 비교"));
  const g3 = h("div", { class: "grid g3 stack" }); v.append(g3);
  const countries = ["한국", "미국", "일본"].filter((c) => B[c]);
  for (const t of ["2년", "10년"]) {
    const c = card(`${t}물 금리`, "연 %"); g3.append(c.el);
    const m = Object.fromEntries(countries.map((k) => [k, cut(B[k][t])]).filter(([, s]) => s?.d?.length));
    requestAnimationFrame(() => lineChart(c.body.appendChild(h("div", { class: "chart" })), m, { height: 280, unit: "%", digits: 2, colors: COUNTRY_COL, left: true }));
  }
  const cs = card("장단기 금리차 (10년 − 2년)", "%p · 0 아래 = 역전 (경기 둔화 신호로 봄)"); g3.append(cs.el);
  const sp = Object.fromEntries(countries.map((k) => [k, cut(diffSeries(B[k]["10년"], B[k]["2년"]))]).filter(([, s]) => s?.d?.length));
  requestAnimationFrame(() => lineChart(cs.body.appendChild(h("div", { class: "chart" })), sp, { height: 280, unit: "%p", digits: 2, colors: COUNTRY_COL, zero: true, left: true }));
  v.append(h("div", { class: "src" }, "bp = 0.01%p · 한국 국고채 2년물은 2021년 3월부터 · 일본은 재무성 발표가 하루 늦을 수 있음"));
}

// ---- 매크로: 유가 (WTI · 브렌트 · 두바이) ---------------------------------------------------------------
const OIL_COL = { WTI: C.series[0], 브렌트유: C.series[1], 두바이유: C.series[2] };
const OIL_NOTE = { WTI: "미국 서부텍사스산 · 뉴욕 NYMEX 최근월 선물", 브렌트유: "북해산 · 런던 ICE 최근월 선물", 두바이유: "중동산 · 한국 원유 수입의 기준 (현물)" };
function renderOil(v, macro, cut, period) {
  const O = macro?.oil || {};
  const names = Object.keys(OIL_COL).filter((n) => O[n]?.v?.length > 1);
  if (!names.length) { v.append(h("div", { class: "note" }, "유가 데이터가 없습니다.")); return; }
  const sp = diffSeries(O["브렌트유"], O["두바이유"]);
  v.append(h("div", { class: "grid g4 stack" }, ...names.map((n) => {
    const s = O[n], L = s.v.length - 1, chg = (s.v[L] / s.v[L - 1] - 1) * 100, yr = valueAgo(s, 365);
    return kpi(`${n} · ${s.d[L].slice(5).replace("-", "/")}`, "$" + fmt(s.v[L], 2), { delta: chg, dtext: pct(chg), sub: yr ? `1년 전 대비 ${pct((s.v[L] / yr[1] - 1) * 100, 1)}` : OIL_NOTE[n] });
  }), sp && sp.v.length > 1 ? kpi(`브렌트 − 두바이 · ${sp.d[sp.d.length - 1].slice(5).replace("-", "/")}`, `$${sp.v[sp.v.length - 1] > 0 ? "+" : ""}${fmt(sp.v[sp.v.length - 1], 2)}`,
    { delta: sp.v[sp.v.length - 1] - sp.v[sp.v.length - 2], dtext: signed(sp.v[sp.v.length - 1] - sp.v[sp.v.length - 2], 2), sub: "양수 = 중동산이 상대적으로 쌈" }) : null));
  const lines = Object.fromEntries(names.map((n) => [n, cut(O[n])]));
  const c = card("국제 유가 비교", `달러/배럴 · ${period}`, "출처 네이버 증권 (Refinitiv) · 일별 종가 · WTI·브렌트는 최근월 선물 연결"); v.append(c.el);
  requestAnimationFrame(() => lineChart(c.body.appendChild(h("div", { class: "chart" })), lines, { height: 340, digits: 2, colors: OIL_COL, left: true }));
  const g = h("div", { class: "grid g3 stack" }); v.append(g);
  for (const n of names) {
    const cc = card(n, OIL_NOTE[n], "출처 네이버 증권"); g.append(cc.el);
    requestAnimationFrame(() => lineChart(cc.body.appendChild(h("div", { class: "chart" })), { [n]: lines[n] }, { height: 250, digits: 2, colors: OIL_COL, left: true, prefix: "$" }));
  }
  if (names.length === 3) {
    const cs = card("유종 간 가격 차", "달러/배럴 · 브렌트 − WTI · 브렌트 − 두바이"); v.append(cs.el);
    requestAnimationFrame(() => lineChart(cs.body.appendChild(h("div", { class: "chart" })),
      { "브렌트 − WTI": diffSeries(lines["브렌트유"], lines["WTI"]), "브렌트 − 두바이": diffSeries(lines["브렌트유"], lines["두바이유"]) }, { height: 260, digits: 2, zero: true, left: true }));
  }
}

// ---- 미국주식 ----------------------------------------------------------------------------------------
const US_TABS = ["RS 점수", "지수 · ETF", "섹터", "하이퍼스케일러", "CDS 프리미엄"];
async function renderUS(v) {
  const [us, macro] = await Promise.all([get("us.json"), get("macro.json")]);
  v.append(ph("미국주식", "지수 · ETF · 섹터 · RS 점수 (S&P 500 + 나스닥100) · 하이퍼스케일러 · 빅테크 CDS"));
  let tab = UI.get("us.tab", US_TABS[0]);
  if (!US_TABS.includes(tab)) tab = US_TABS[0];
  v.append(h("div", { class: "controls stack" }, ctl("구분", seg(US_TABS, tab, (x) => { UI.set("us.tab", x); route(); }))));
  if (tab === "RS 점수") renderUSRS(v, us?.rs);
  else if (tab === "지수 · ETF") renderUSIndex(v, macro);
  else if (tab === "섹터") {
    if (us?.sector?.rows?.length) renderSectorView(v, { stocks: us.sector.rows, sector: us.sector, us: true });
    else v.append(h("div", { class: "note" }, "미국 섹터 자료가 아직 없습니다."));
  } else if (tab === "하이퍼스케일러") renderHyperscalers(v, macro?.hyperscalers);
  else renderCDS(v, us?.cds);
}
const median = (a) => { const x = a.filter(isNum).sort((p, q) => p - q); return x.length ? (x.length % 2 ? x[(x.length - 1) / 2] : (x[x.length / 2 - 1] + x[x.length / 2]) / 2) : null; };
function renderUSRS(v, R) {
  if (!R?.rows?.length) { v.append(h("div", { class: "note" }, "미국 일봉이 아직 없습니다.")); return; }
  const st = { idx: UI.get("usrs.idx", "전체"), sort: UI.get("usrs.sort", "RS 3개월"), q: UI.get("usrs.q", "") };
  const set = (k, x) => { st[k] = x; UI.set("usrs." + k, x); route(); };
  v.append(h("div", { class: "src", style: { marginTop: 0, marginBottom: "10px" } },
    `S&P 500 + 나스닥100 · ${fmt(R.rows.length)}종목 · 기준일 ${R.asof} (미국 종가) — RS = 이 종목들 사이 순위 1~99 (국내와 같은 식: 기간을 4등분해 최근 구간에 무게)`));
  const input = h("input", { type: "search", class: "search", placeholder: "티커·이름", value: st.q });
  input.addEventListener("change", () => set("q", input.value.trim()));
  v.append(h("section", { class: "card" }, h("div", { class: "controls" }, ctl("지수", seg(["전체", "S&P500", "나스닥100"], st.idx, (x) => set("idx", x))),
    ctl("정렬", seg(["RS 1개월", "RS 3개월", "RS 6개월"], st.sort, (x) => set("sort", x))), ctl("검색", input))));
  let rows = R.rows.filter((r) => st.idx === "전체" || r[st.idx] === true).map((r) => ({ ...r, 종목명: r["이름"], code: r["티커"] }));
  if (st.q) { const q = st.q.toUpperCase(); rows = rows.filter((r) => r.code.includes(q) || (r["이름"] || "").toUpperCase().includes(q)); }
  const m3 = median(rows.map((r) => r["3개월"]));
  v.append(h("div", { class: "grid g4 stack" },
    kpi("RS 80 이상", `${fmt(rows.filter((r) => r["RS 3개월"] >= 80).length)}종목`, { sub: "3개월 기준" }),
    kpi("200일선 위", `${fmt(rows.filter((r) => r["MA200이격"] > 0).length / Math.max(1, rows.length) * 100)}%`, { sub: "보이는 종목 중" }),
    kpi("트렌드 템플릿 8/8", `${fmt(rows.filter((r) => r["트렌드"] === 8).length)}종목`, { sub: "미너비니 조건 전부" }),
    kpi("3개월 수익 중앙값", pct(m3, 1), { tone: m3 })));
  const rsc = (k) => ({ k, t: k, f: (r) => (isNum(r[k]) ? h("span", {}, h("span", { class: "bar" }, h("i", { style: { width: r[k] + "%" } })), String(r[k])) : "–") });
  const c = card("", "", `출처: 일봉 ${usDaily()} (수정주가) · 종목 목록 SSGA SPY 보유 종목(S&P 500)과 나스닥 공식 나스닥100 목록 · 섹터·업종·시가총액 나스닥 종목 검색 자료 · 기준일 = 끝난 마지막 미국 거래일 · 점(.) 표기 종목(BRK.B·BF.B)은 빠짐 · 하락장에서는 '덜 빠졌을 뿐인' 종목도 RS 가 높게 나오니 200일선·52주 고점 대비와 함께 보세요`);
  v.append(c.el);
  c.body.append(table(rows, [nameCol, { k: "섹터", t: "섹터", l: true }, { k: "시가총액", t: "시총($B)", f: (r) => fmt(r["시가총액"] / 1e9) }, rsc("RS 1개월"), rsc("RS 3개월"), rsc("RS 6개월"),
    pctCol("1주"), pctCol("1개월"), pctCol("3개월"), pctCol("6개월"), pctCol("1년"), pctCol("52주고점대비", "52주 고점비"), pctCol("MA200이격", "200일선 대비"),
    { k: "트렌드", t: "트렌드", f: (r) => `${r["트렌드"]}/8` }, { k: "종가", t: "종가 ($)", f: (r) => fmt(r["종가"], 2) }], { sortKey: st.sort, limit: 600, hint: "" }));
}
function renderUSIndex(v, macro) {
  const p = UI.get("us.p", "1년");
  v.append(h("div", { class: "controls stack" }, ctl("기간", seg(["3개월", "6개월", "1년", "3년"], p, (x) => { UI.set("us.p", x); route(); }))));
  const days = { "3개월": 92, "6개월": 183, "1년": 366, "3년": 1100 }[p];
  const cutoff = new Date(Date.now() - days * 864e5).toISOString().slice(0, 10);
  const cut = (s) => { if (!s?.d?.length) return null; const i = s.d.findIndex((d) => d >= cutoff); return i < 0 ? null : { d: s.d.slice(i), v: s.v.slice(i) }; };
  const f = macro?.fred || {};
  const g = h("div", { class: "grid g3 stack" }); v.append(g);
  for (const n of ["S&P 500", "나스닥 종합", "VIX"]) {
    const s = cut(f[n]);
    const c = card(n, s ? `${s.d[s.d.length - 1]} 종가` : "", "출처 FRED"); g.append(c.el);
    if (s) requestAnimationFrame(() => lineChart(c.body.appendChild(h("div", { class: "chart" })), { [n]: s }, { height: 260, digits: 2, left: true, change: true }));
  }
  const E = macro?.us_etf || {};
  if (!Object.keys(E).length) return;
  const asof = Object.values(E)[0].asof;
  v.append(h("div", { class: "sub-h", style: { marginTop: "18px" } }, `지수 추종 ETF · ${liveSrc()}`),
    h("div", { class: "src", style: { marginTop: 0, marginBottom: "10px" } }, `증권사 REST API(키움·DB증권)에는 미국 지수 시세가 없어 지수를 따라가는 ETF 로 보여 줍니다. SPY = S&P 500, QQQ = 나스닥100 (나스닥 종합과 다름), DIA = 다우존스 산업. 단위 USD · 현재가는 ${asof} 업데이트 기준`));
  const ge = h("div", { class: "grid g3 stack" }); v.append(ge);
  for (const [code, e] of Object.entries(E)) {
    const q = e.quote || {};
    const box = h("div");
    box.append(kpi(`${code} · ${e.label}`, isNum(q["현재가"]) ? "$" + fmt(q["현재가"], 2) : "–", { delta: q["등락률"], dtext: pct(q["등락률"]),
      sub: isNum(q["52주고가대비"]) ? `52주 고가 대비 ${pct(q["52주고가대비"], 1)} · 당일 ${fmt(q["저가"], 2)}–${fmt(q["고가"], 2)}` : "" }));
    ge.append(box);
    const c = card(`${code} 일봉 종가`, q["이름"] || e.label, `출처 ${usDaily()} (미국주식 일 차트, 수정주가)`); box.append(c.el);
    const s = cut(e.daily);
    if (s) requestAnimationFrame(() => lineChart(c.body.appendChild(h("div", { class: "chart" })), { [code]: s }, { height: 240, digits: 2, left: true, prefix: "$", change: true }));
  }
}

// ---- 미국주식: 빅테크 5년 CDS 프리미엄 (us.json cds — build.py ← cds.py, DTCC 공개 체결) ----------------------------
function renderCDS(v, D) {
  if (!D?.series) { v.append(h("div", { class: "note" }, "CDS 자료가 아직 없습니다.")); return; }
  const P = ["3개월", "6개월"].includes(UI.get("uscds.p", "6개월")) ? UI.get("uscds.p", "6개월") : "6개월";
  v.append(h("div", { class: "controls stack" }, ctl("기간", seg(["3개월", "6개월"], P, (x) => { UI.set("uscds.p", x); route(); }))));
  v.append(h("div", { class: "cds-lead" }, h("b", {}, "기업 부도 위험에 대한 보험료"), ` — 오를수록 시장이 보는 신용위험이 커진 것 · 일별 · 최근 ${P} · ${D.asof.replaceAll("-", ".")} 기준 (미국 체결일)`));
  const cutoff = new Date(Date.now() - (P === "3개월" ? 92 : 183) * 864e5).toISOString().slice(0, 10);
  const g = h("div", { class: "grid g4 stack cds-grid" }); v.append(g);
  const sb = (x) => (isNum(x) ? `${x > 0 ? "+" : ""}${fmt(x)}bp` : "–");
  for (const t of Object.keys(D.names)) {
    const S = D.series[t];
    if (!S) continue;
    const i0 = Math.max(0, S.d.findIndex((d) => d >= cutoff));
    const d = S.d.slice(i0), med = S.med.slice(i0), lo = S.lo.slice(i0), hi = S.hi.slice(i0), n = S.n.slice(i0);
    if (!d.length) continue;
    const L = d.length - 1, last = med[L], top = Math.max(...med), bot = Math.min(...med);
    const s = { d, v: med }, w = valueAgo(s, 7), m = valueAgo(s, 30);
    const dw = w ? last - w[1] : null, dm = m ? last - m[1] : null;
    const stale = d[L] < D.asof ? ` (${d[L].slice(5).replace("-", "/")})` : "";
    const c = card(`${D.names[t]} (${t})`, `${P[0]}M 고 ${fmt(top)} · 저 ${fmt(bot)}`, null, `${fmt(last)}bp`);
    g.append(c.el);
    c.body.append(h("div", { class: "cds-chg " + sgn(dw) }, `${fmt(last)}bp${stale}  1주 ${sb(dw)} · 1개월 ${sb(dm)}`));
    const box = c.body.appendChild(h("div", { class: "chart" }));
    requestAnimationFrame(() => chart(box, {
      grid: { left: 4, right: 8, top: 8, bottom: 4, containLabel: true },
      xAxis: axisX({ data: d, axisLabel: { color: C.muted, fontSize: 11, interval: (i) => i > 0 && d[i].slice(5, 7) !== d[i - 1].slice(5, 7), formatter: (x) => +x.slice(5, 7) + "월" } }),
      yAxis: axisY({ position: "left", min: (r) => Math.floor(r.min * 0.95), max: (r) => Math.ceil(r.max * 1.03), axisLabel: { color: C.muted, fontSize: 11, formatter: (x) => fmt(x) } }),
      tooltip: { trigger: "axis", formatter: (ps) => { const i = ps[0].dataIndex; return `${d[i]}<br><b>${fmt(med[i])}bp</b> · 범위 ${fmt(lo[i])}~${fmt(hi[i])} · ${n[i]}건`; } },
      series: [
        { type: "line", data: lo, stack: "band", symbol: "none", lineStyle: { opacity: 0 }, silent: true },
        { type: "line", data: hi.map((x, i) => +(x - lo[i]).toFixed(1)), stack: "band", symbol: "none", lineStyle: { opacity: 0 }, areaStyle: { color: alpha(C.series[0], 0.12) }, silent: true },
        { type: "line", data: med, symbol: "circle", symbolSize: 3, color: C.series[0], lineStyle: { width: 2 },
          markLine: { silent: true, symbol: "none", label: { show: false }, data: [{ yAxis: top, lineStyle: { color: C.up, type: "dashed", opacity: 0.6 } }, { yAxis: bot, lineStyle: { color: C.down, type: "dashed", opacity: 0.6 } }] },
          markPoint: { symbol: "circle", symbolSize: 9, label: { show: false }, data: [{ coord: [L, last], itemStyle: { color: dw > 0 ? C.up : C.down, borderColor: "#fff", borderWidth: 1.5 } }] } },
      ],
    }, 230));
  }
  g.append(h("section", { class: "card cds-guide" }, h("div", { class: "card-h" }, h("span", { class: "t" }, "읽는 법")),
    h("ul", {}, ...["5년 만기 CDS 프리미엄(bp), 일별 체결 중앙값", "옅은 띠 = 그날 체결 최저~최고", "빨강·파랑 점선 = 기간 최고·최저", "끝 점 빨강 = 1주 전보다 상승, 파랑 = 하락",
      "체결이 없는 날은 비어 있고, 마지막 체결일이 기준일보다 앞서면 날짜를 괄호로 표시"].map((x) => h("li", {}, x)))));
  v.append(h("div", { class: "src" }, "출처: DTCC 공개 체결 자료(SEC 증권기반스와프 보고분)로 계산 · 선순위 · 표준 5년물(3/20·9/20 롤)만 · 표준 쿠폰 100bp(코어위브 500bp) 계약의 선지급금을 스프레드로 환산 — 회수율 40% · 할인율 4% 평평한 곡선 근사, 공시 금액에 경과 쿠폰을 더해 순수 선지급금으로 되돌림 · 선지급금은 부호가 공시되지 않아 스프레드로 직접 공시된 체결을 기준점으로, 그 밖에는 전날 값에 가까운 쪽을 택함 · 명목 '5,000,000+' 는 같은 날 정확한 금액 체결에 맞춰 배수 추정 · 체결 2건 이하로 40% 넘게 튄 날과 앞뒤 7거래일 중앙값에서 30% 넘게 벗어난 날은 제외 · 취소된 체결 제외"));
}

// ---- 사이버 흡연장 (이스터에그) — 메뉴에 없음. 폭락한 날 시세 띠 아래 버튼 · 바닥글 🚬 · 주소 #smoke ----------------------
// 담배를 누르면 3분 동안 이 탭의 자동 업데이트를 화면에서 가린다: 시세 띠는 '흡연 중'과 남은 시간만, 1분마다 새 데이터를 다시 그리는 것도 멈춤.
const SMOKE_SEC = 180, CRASH_PCT = -3;
const smokeLeft = () => { const u = +(sessionStorage.getItem("md.smokeUntil") || 0); return Math.max(0, Math.ceil((u - Date.now()) / 1000)); };
const mmss = (r) => `${Math.floor(r / 60)}:${String(r % 60).padStart(2, "0")}`;
async function crashMoves() {
  const market = await get("market.json");
  return (market?.ticker || []).filter((t) => t.fmt === "idx" && isNum(t.chg) && t.chg <= CRASH_PCT).map((t) => [dname(t.name), t.chg]);
}
async function renderSmokeDoor() {
  $("#smoke-door")?.remove();
  if (smokeLeft() > 0 || location.hash.startsWith("#smoke")) return;
  const crash = await crashMoves();
  $("#smoke-door")?.remove();  // 기다리는 사이 다른 호출이 먼저 붙였을 수 있다
  if (!crash.length || smokeLeft() > 0 || location.hash.startsWith("#smoke")) return;
  $("#ticker").after(h("a", { id: "smoke-door", class: "smoke-door", href: "#smoke" }, `🚬 ${crash[0][0]} ${crash[0][1].toFixed(1)}%… 잠깐 쉬어 가기`));
}
let smokeTimer = null;
function renderSmokingTicker() {
  const el = $("#ticker");
  const r = smokeLeft();
  el.innerHTML = "";
  el.append(h("div", { class: "it" }, h("div", { class: "k" }, "🚬 흡연 중"), h("div", { class: "v" }, "자동 업데이트를 가려 두었습니다")),
    h("div", { class: "it" }, h("div", { class: "k" }, "남은 시간"), h("div", { class: "v", id: "smoke-left" }, mmss(r))));
  clearInterval(smokeTimer);
  smokeTimer = setInterval(() => {
    const x = smokeLeft();
    const t = $("#smoke-left");
    if (t) t.textContent = mmss(x);
    if (x <= 0) { clearInterval(smokeTimer); smokeTimer = null; smokeEnded(); }
  }, 1000);
}
/** 다 피움 → 시세 띠를 되살리고, 가려 둔 동안 새 데이터가 올라왔으면 반영 */
async function smokeEnded() {
  const m = await loadMeta();
  if (m && META && m.generated !== META.generated) {
    if (m.krx_dd !== META.krx_dd) for (const k of Object.keys(chartCache)) delete chartCache[k];
    META = m;
    for (const k of Object.keys(cache)) delete cache[k];
    if (!location.hash.startsWith("#smoke")) { route.keepScroll = true; await route(); }
    toast(`새 데이터 반영 (${m.generated})`);
  }
  await renderTicker();
}
async function renderSmoke(v) {
  const crash = await crashMoves();
  const mood = crash.map(([n, c]) => `오늘 ${n} ${c > 0 ? "+" : ""}${c.toFixed(2)}%`).join(" · ") || "오늘도 수고 많으셨습니다";
  const room = h("div", { class: "smoke-room" }, h("span", { class: "sign" }, "CYBER SMOKING AREA · 사이버 흡연장"), h("h2", {}, "잠깐 쉬어 가는 곳"),
    h("div", { class: "sub" }, `${mood} — 차트는 도망가지 않습니다`));
  v.append(room);
  const stage = h("div", { class: "smoke-stage" }); room.append(stage);
  const r = smokeLeft();
  if (r <= 0) {
    stage.append(h("button", { class: "cig unlit", title: "3분간 자동 업데이트를 화면에서 가립니다", onclick: () => {
      sessionStorage.setItem("md.smokeUntil", String(Date.now() + SMOKE_SEC * 1000));
      renderTicker(); route();
    } }, h("span", { class: "filter" }), h("span", { class: "paper" }, "눌러서 불 붙이기")),
      h("div", { class: "fine" }, "실제 흡연은 건강에 해롭습니다 · 여기 담배는 0 mg 입니다"));
  } else {
    const burned = SMOKE_SEC - r;
    const body = h("span", { class: "paper burning", style: { animationDelay: `-${burned}s`, animationDuration: `${SMOKE_SEC}s` } },
      h("i", { class: "ash" }), h("i", { class: "ember" }), h("span", { class: "smoke" }, h("i"), h("i"), h("i"), h("i")));
    const msg = h("div", { class: "msg" }, "3분간 자동 업데이트를 가려둡니다. 한 숨 돌리고 오세요");
    const left = h("div", { class: "left" }, mmss(r));
    const sub = h("div", { class: "fine" }, "시세는 계속 받고 있어요 — 화면에만 안 보일 뿐");
    stage.append(h("div", { class: "cig lit" }, h("span", { class: "filter" }), body), msg, left, sub);
    const tick = setInterval(() => {
      if (!left.isConnected) { clearInterval(tick); return; }
      const x = smokeLeft();
      left.textContent = mmss(x);
      if (x <= 0) {
        clearInterval(tick);
        stage.querySelector(".ember")?.remove(); stage.querySelector(".smoke")?.remove();
        msg.textContent = "다 피웠습니다. 다시 전장으로."; sub.textContent = "자동 업데이트가 돌아왔어요";
      }
    }, 1000);
  }
  room.append(h("a", { class: "smoke-exit", href: "#market" }, "흡연장 나가기"));
}


// ---- ETF — 국내 상장 ETF 수익률 순위 (대분류 › 중분류 › 소분류) · 종목으로 ETF 찾기 (로컬 views/etf_page.py 와 같은 구성) ----------
const ETF_P = ["1일", "1주", "1개월", "3개월", "6개월", "1년"];
const ETF_LABEL = ["자산", "투자국가", "지수", "섹터", "테마·전략", "트렌드"];
function etfRows(E) {
  if (E._rows) return E._rows;
  const T = new Map(E.tax.map((t) => [t["소분류코드"], t]));
  const pick = (codes, groups) => codes.map((c) => T.get(c)).filter((t) => t && groups.includes(t["대분류"])).map((t) => t["소분류"]);
  E._rows = E.etfs.map((r) => ({ ...r, code: r["종목코드"], 분류: [...new Set(pick(r["테마"] || [], ETF_LABEL))].join(" · "),
    배율: pick(r["테마"] || [], ["배율"])[0] || "–", 운용사: pick(r["테마"] || [], ["운용사"])[0] || "–" }));
  return E._rows;
}
const etfCols = (extra = []) => [{ k: "종목명", t: "ETF", l: true, f: (r) => h("span", {}, h("span", { class: "name" }, r["종목명"]), h("span", { class: "code" }, r.code)) },
  ...extra, { k: "분류", t: "분류", l: true }, { k: "배율", t: "배율", l: true }, { k: "현재가", t: "현재가", f: (r) => fmt(r["현재가"]) },
  ...ETF_P.map((p) => pctCol(p, p, 2)), { k: "순자산", t: "순자산(억)", f: (r) => fmt(r["순자산"] / 1e8) }, { k: "보수", t: "보수(%)", f: (r) => (isNum(r["보수"]) ? r["보수"].toFixed(3) : "–") },
  { k: "운용사", t: "운용사", l: true }];
async function renderETF(v) {
  const E = await get("etf_rank.json");
  v.append(ph("ETF", "국내 상장 ETF 수익률 순위 · 대분류 › 중분류 › 소분류 · 종목으로 ETF 찾기"));
  if (!E?.etfs?.length) { v.append(h("div", { class: "note" }, "ETF 자료가 없습니다.")); return; }
  const tab = ["수익률 순위", "종목으로 ETF 찾기"].includes(UI.get("etf.tab", "수익률 순위")) ? UI.get("etf.tab", "수익률 순위") : "수익률 순위";
  v.append(h("div", { class: "controls stack" }, ctl("구분", seg(["수익률 순위", "종목으로 ETF 찾기"], tab, (x) => { UI.set("etf.tab", x); route(); }))));
  if (tab === "수익률 순위") renderETFRank(v, E); else renderETFSearch(v, E);
}
function renderETFRank(v, E) {
  const rows = etfRows(E), T = E.tax;
  const st = { g: UI.get("etf.g", "전체"), m: UI.get("etf.m", "전체"), s: UI.get("etf.s", "전체"), p: UI.get("etf.p", "1일"), side: UI.get("etf.side", "상위"), aum: UI.get("etf.aum", 0) };
  const set = (k, x) => { st[k] = x; UI.set("etf." + k, x); if (k === "g") { UI.set("etf.m", "전체"); UI.set("etf.s", "전체"); } if (k === "m") UI.set("etf.s", "전체"); route(); };
  const sel = (opts, val, onChange, fmtOpt = (o) => o) => { const el = h("select", { onchange: (e) => onChange(e.target.value) }, ...opts.map((o) => h("option", { value: o, ...(o === val ? { selected: true } : {}) }, fmtOpt(o)))); return el; };
  const groups = ["전체", ...E.groups.filter((g) => T.some((t) => t["대분류"] === g))];
  if (!groups.includes(st.g)) st.g = "전체";
  const mids = st.g === "전체" ? ["전체"] : ["전체", ...new Set(T.filter((t) => t["대분류"] === st.g).map((t) => t["중분류"]))];
  if (!mids.includes(st.m)) st.m = "전체";
  const subs = T.filter((t) => t["대분류"] === st.g && (st.m === "전체" || t["중분류"] === st.m));
  const smalls = st.g === "전체" ? ["전체"] : ["전체", ...subs.map((t) => t["소분류"])];
  if (!smalls.includes(st.s)) st.s = "전체";
  const cnt = new Map(subs.map((t) => [t["소분류"], t["종목수"]]));
  v.append(h("section", { class: "card" }, h("div", { class: "controls" },
    ctl("대분류", sel(groups, st.g, (x) => set("g", x))), ctl("중분류", sel(mids, st.m, (x) => set("m", x))),
    ctl("소분류", sel(smalls, st.s, (x) => set("s", x), (o) => (o === "전체" ? o : `${o} (${cnt.get(o)})`))),
    ctl("최소 순자산(억)", seg([0, 50, 100, 500, 1000], st.aum, (x) => set("aum", x)))),
    h("div", { class: "controls", style: { marginTop: "8px" } }, ctl("수익률 기간", seg(ETF_P, st.p, (x) => set("p", x))), ctl("순서", seg(["상위", "하위"], st.side, (x) => set("side", x))))));
  const codes = st.g === "전체" ? null : new Set((st.s === "전체" ? subs : subs.filter((t) => t["소분류"] === st.s)).map((t) => t["소분류코드"]));
  let pool = rows.filter((r) => (!codes || (r["테마"] || []).some((c) => codes.has(c))) && (r["순자산"] || 0) / 1e8 >= st.aum && isNum(r[st.p]));
  pool.sort((a, b) => (st.side === "상위" ? b[st.p] - a[st.p] : a[st.p] - b[st.p]));
  pool = pool.map((r, i) => ({ ...r, 순위: i + 1 }));
  const where = [st.g, st.m, st.s].filter((x) => x !== "전체").join(" › ") || "전체";
  const up = pool.filter((r) => r[st.p] > 0).length, avg = pool.reduce((a, r) => a + r[st.p], 0) / Math.max(1, pool.length);
  const top = pool.reduce((a, r) => (!a || r[st.p] > a[st.p] ? r : a), null), bot = pool.reduce((a, r) => (!a || r[st.p] < a[st.p] ? r : a), null);
  v.append(h("div", { class: "grid g4 stack" }, kpi("ETF 수", `${fmt(pool.length)}개`, { sub: where }),
    kpi(`${st.p} 상승 비율`, pool.length ? `${fmt(up / pool.length * 100)}%` : "–", { sub: pool.length ? `평균 ${pct(avg)}` : "" }),
    kpi(`최고 · ${st.p}`, top?.["종목명"] ?? "–", { delta: top?.[st.p], dtext: pct(top?.[st.p]), small: true }),
    kpi(`최저 · ${st.p}`, bot?.["종목명"] ?? "–", { delta: bot?.[st.p], dtext: pct(bot?.[st.p]), small: true })));
  const box = h("div");
  const showHold = (r) => {
    box.innerHTML = "";
    const c = card(`${r["종목명"]} 보유 상위 10종목`, `${r.code} · ${r["유형"]} · ${r["운용사"]}`, null, `${fmt(r["현재가"])}원`);
    c.el.querySelector(".card-h .v")?.after(chgSpan(r["1일"]));
    const H = E.holdings?.[r.code] || [];
    c.body.append(H.length ? table(H.map(([code, name, w, kind]) => ({ code, 종목명: name, 비중: w, 구분: kind })),
      [{ k: "종목명", t: "보유 종목", l: true, f: (x) => h("span", {}, h("span", { class: "name" }, x["종목명"]), h("span", { class: "code" }, x.code)) }, { k: "구분", t: "구분", l: true },
       { k: "비중", t: "비중", f: (x) => h("span", {}, h("span", { class: "bar" }, h("i", { style: { width: Math.min(100, x["비중"] || 0) + "%" } })), `${fmt(x["비중"], 2)}%`) }], { sortKey: "비중", hint: "" })
      : h("div", { class: "empty" }, "공개된 보유 종목 자료가 없습니다 (채권·파생형 등)."));
    box.append(c.el);
    box.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const c = card(`국내 상장 ETF 수익률 순위 · ${st.p} ${st.side}`, `${where} · 행을 누르면 아래에 보유 상위 10종목`,
    `출처 Npay 증권 ETF (KRX 시세, ${E.asof} 업데이트) · 1일 = 전일 대비 등락률, 1주~1년 = 기간 수익률 · 분류는 Npay 테마를 3단계로 묶음 (한 ETF 가 여러 분류에 속할 수 있음) · 보수 = 총보수(연 %)`);
  v.append(c.el, box);
  c.body.append(table(pool, etfCols([{ k: "순위", t: "#", f: (r) => String(r["순위"]) }]), { sortKey: st.p, desc: st.side === "상위", onRow: showHold, limit: 400, hint: "행을 누르면 보유 상위 10종목" }));
}
function renderETFSearch(v, E) {
  const rows = etfRows(E), byCode = new Map(rows.map((r) => [r.code, r]));
  const st = { q: UI.get("etf.q", ""), sort: UI.get("etf.qs", "1일"), pick: UI.get("etf.qpick", null) };
  const set = (k, x) => { st[k] = x; UI.set("etf." + k, x); if (k === "q") UI.set("etf.qpick", null); route(); };
  const input = h("input", { type: "search", class: "search", style: { width: "300px" }, placeholder: "예: 삼성전자 · 005930 · 애플 · AAPL", value: st.q });
  input.addEventListener("change", () => set("q", input.value.trim()));
  v.append(h("section", { class: "card" }, h("div", { class: "controls" }, ctl("종목 검색 (한국·미국 상장 개별 종목)", input),
    ctl("정렬", seg(["1일", "1개월", "1년", "편입비중"], st.sort, (x) => set("sort", x))))));
  if (!st.q) { v.append(h("div", { class: "note" }, "종목 이름이나 코드(미국은 티커)를 넣으면 그 종목을 담은 국내 상장 ETF 가 나옵니다.")); return; }
  const q = st.q.toUpperCase(), cand = new Map();
  for (const [etf, H] of Object.entries(E.holdings || {})) for (const [code, name, w] of H) {
    const c = String(code).toUpperCase();
    if (c === q || c.startsWith(q + ".") || String(name).toUpperCase().includes(q)) { const k = code; if (!cand.has(k)) cand.set(k, { code, name, n: 0 }); cand.get(k).n++; }
  }
  const list = [...cand.values()].sort((a, b) => b.n - a.n);
  if (!list.length) { v.append(h("div", { class: "note" }, `'${st.q}' 를 보유 상위 10종목에 담은 ETF 가 없습니다.`)); return; }
  const chosen = list.find((x) => x.code === st.pick) || list[0];
  if (list.length > 1) v.append(h("div", { class: "controls stack" }, ctl("찾은 종목", h("select", { onchange: (e) => set("qpick", e.target.value) },
    ...list.slice(0, 50).map((x) => h("option", { value: x.code, ...(x.code === chosen.code ? { selected: true } : {}) }, `${x.name} (${x.code}) · ETF ${x.n}개`))))));
  const held = [];
  for (const [etf, H] of Object.entries(E.holdings || {})) for (const [code, , w] of H) if (code === chosen.code && byCode.has(etf)) held.push({ ...byCode.get(etf), 비중: w });
  const key = st.sort === "편입비중" ? "비중" : st.sort;
  held.sort((a, b) => (b[key] ?? -1e9) - (a[key] ?? -1e9));
  const avgW = held.reduce((a, r) => a + (r["비중"] || 0), 0) / Math.max(1, held.length);
  const topW = held.reduce((a, r) => (!a || r["비중"] > a["비중"] ? r : a), null), best = held.filter((r) => isNum(r["1일"])).reduce((a, r) => (!a || r["1일"] > a["1일"] ? r : a), null);
  v.append(h("div", { class: "grid g4 stack" }, kpi("담은 ETF", `${fmt(held.length)}개`, { sub: `${chosen.name} · 보유 상위 10위 안` }),
    kpi("평균 편입비중", `${avgW.toFixed(1)}%`), kpi("가장 많이 담은 ETF", topW?.["종목명"] ?? "–", { sub: topW ? `편입비중 ${fmt(topW["비중"], 1)}%` : "", small: true }),
    kpi("1일 수익률 1위", best?.["종목명"] ?? "–", { delta: best?.["1일"], dtext: pct(best?.["1일"]), small: true })));
  const c = card(`${chosen.name} 을(를) 담은 ETF`, `${held.length}개 · 정렬 ${st.sort}`,
    "출처 Npay 증권 ETF · ETF 마다 비중 상위 10종목까지만 공개되어, 그 안에 든 ETF 만 나옵니다 (전체 구성종목은 KRX 로그인 필요) · 편입비중 = ETF 순자산 대비 %");
  v.append(c.el);
  c.body.append(table(held, etfCols([{ k: "비중", t: "편입비중", f: (r) => h("span", {}, h("span", { class: "bar" }, h("i", { style: { width: Math.min(100, r["비중"] || 0) + "%" } })), `${fmt(r["비중"], 2)}%`) }]),
    { sortKey: key, limit: 400, hint: "" }));
}

// =================================================================================
// 뼈대: 메뉴 · 시세 띠 · 라우팅 · 자동 갱신
// =================================================================================
// ---- 리서치: 품목 → HS코드 → 5년 월별 수출입 (로컬 views/research.py 의 읽기 전용판) ---------------------------
// 데이터: data/research/index.json (매핑 품목) · data/research/trade/<hs>.json. 검색·엑셀·잠정치 입력은 로컬 앱에서만.
const RS_MODES = ["수출입 금액", "수출 단가", "12개월 누적 YoY"];
const usdM = (v) => (isNum(v) ? "$" + fmt(v / 1e6, 1) + "M" : "–");
const ratioPct = (v, d = 1) => (isNum(v) ? pct(v * 100, d) : "–");
function researchCSV(d) {
  const cols = [["ym", "연월"], ["status", "상태"], ["exp_usd", "수출금액(달러)"], ["exp_kg", "수출중량(kg)"], ["exp_price", "수출단가(달러/kg)"],
    ["imp_usd", "수입금액(달러)"], ["imp_kg", "수입중량(kg)"], ["imp_price", "수입단가(달러/kg)"], ["bal", "무역수지(달러)"],
    ["exp_yoy", "수출 전년동월비"], ["imp_yoy", "수입 전년동월비"], ["exp_12m", "수출 12개월 누적"], ["exp_12m_yoy", "수출 12개월 누적 YoY"],
    ["imp_12m", "수입 12개월 누적"], ["imp_12m_yoy", "수입 12개월 누적 YoY"]];
  const lines = [cols.map((c) => c[1]).join(",")].concat(d.months.map((m) => cols.map(([k]) => (m[k] == null ? "" : m[k])).join(",")));
  return "﻿" + lines.join("\n") + "\n";
}
/** 국가 지정: data/research/trade/<hs>__cty.json(상위 국가별 원자료)에서 고른 국가를 합산해 로컬 앱(derive.build)과 같은 지표를 다시 계산한다.
 *  base(전 세계 합계)의 마지막 '미공표' 달은 그대로 이어 붙인다. */
function rsDerive(ct, base, codes) {
  const idx = codes.map((c) => ct.data[c]).filter(Boolean);
  const lastYm = ct.months[ct.months.length - 1];
  const rows = ct.months.map((ym, i) => {
    let a = null;
    for (const dd of idx) { const x = dd[i]; if (x) { a = a || [null, null, null, null]; for (let j = 0; j < 4; j++) if (x[j] != null) a[j] = (a[j] || 0) + x[j]; } }
    const r = { ym, exp_usd: a?.[0] ?? null, exp_kg: a?.[1] ?? null, imp_usd: a?.[2] ?? null, imp_kg: a?.[3] ?? null, status: a ? "확정" : "자료 없음" };
    r.bal = r.exp_usd == null && r.imp_usd == null ? null : (r.exp_usd || 0) - (r.imp_usd || 0);
    return r;
  });
  for (const m of base.months) if (m.ym > lastYm) rows.push({ ym: m.ym, exp_usd: null, exp_kg: null, imp_usd: null, imp_kg: null, bal: null, status: "미공표" });
  const ratio = (a, b) => (a != null && b ? a / b : null);
  const growth = (c, p) => (c != null && p != null && p > 0 ? c / p - 1 : null);
  rows.forEach((r, i) => {
    r.exp_price = ratio(r.exp_usd, r.exp_kg); r.imp_price = ratio(r.imp_usd, r.imp_kg);
    const p = i >= 12 ? rows[i - 12] : null;
    r.exp_yoy = growth(r.exp_usd, p?.exp_usd); r.imp_yoy = growth(r.imp_usd, p?.imp_usd);
    for (const [k, o] of [["exp_usd", "exp_12m"], ["imp_usd", "imp_12m"]]) {
      const win = rows.slice(Math.max(0, i - 11), i + 1).map((x) => x[k]);
      r[o] = i >= 11 && win.every((v) => v != null) ? win.reduce((s, v) => s + v, 0) : null;
    }
  });
  rows.forEach((r, i) => {
    const p = i >= 12 ? rows[i - 12] : null;
    r.exp_12m_yoy = growth(r.exp_12m, p?.exp_12m); r.imp_12m_yoy = growth(r.imp_12m, p?.imp_12m);
  });
  const shown = rows.slice(-base.months.length);
  const last = [...shown].reverse().find((m) => m.status === "확정");
  const nm = codes.map((c) => ct.countries.find((x) => x.cty === c)?.name || c);
  return { ...base, months: shown, latest_month: last ? last.ym : base.latest_month, countries: codes,
    notes: [`국가 지정: ${nm.join(", ")} — 해당 국가와의 수출입만 합산 (거래액 상위 ${ct.countries.length}개국 중에서 선택)`],
    source: "관세청 품목별 국가별 수출입실적(GW) — 수출 FOB·수입 CIF, 미 달러, 순중량 kg", fetched_at: ct.fetched_at };
}
// ---- 리서치: 10일 단위 수출입 잠정치 (읽기 전용 — 입력은 로컬 앱·CLI) ---------------------------------------
const FL_BADGE = { api: "API", file: "파일", news: "뉴스" };
const flEnd = (lab) => (lab.endsWith("월간") ? 32 : +lab.split("~")[1].replace("일", ""));
function flashProxyCard(fl, hs) {
  const rule = (fl?.proxy || []).filter((r) => hs.startsWith(r.hs_prefix)).sort((a, b) => b.hs_prefix.length - a.hs_prefix.length)[0];
  if (!rule) return null;
  const rows = (fl.records || []).filter((r) => r.item === rule.group && r.flow === rule.flow)
    .sort((a, b) => (a.period_label.slice(0, 7) + String(flEnd(a.period_label)).padStart(2, "0")).localeCompare(b.period_label.slice(0, 7) + String(flEnd(b.period_label)).padStart(2, "0"))).slice(-6).reverse();
  if (!rows.length) return null;
  const c = card(`품목군 대용치 · ${rule.group} ${rule.flow} (10일 단위 잠정치)`, "HS 10자리 데이터가 아닌 품목군 대용치", `${rule.note} · 출처 관세청 10일 단위 잠정치`);
  c.body.append(table(rows, [{ k: "period_label", t: "기간", l: true }, { k: "amount_usd_k", t: "금액(백만$)", f: (r) => fmt(r.amount_usd_k / 1e3) },
    { k: "yoy_pct", t: "전년동기비", f: (r) => pct(r.yoy_pct, 1), cls: (r) => sgn(r.yoy_pct) }, { k: "basis", t: "기준", l: true },
    { k: "source_type", t: "출처", l: true, f: (r) => FL_BADGE[r.source_type] }], { sortKey: null, limit: 10 }));
  return c.el;
}
function flTrendCard(recs, flow) {
  const span = UI.get("fl.span", "1~20일");
  const items = ["총계", ...[...new Set(recs.filter((r) => r.flow === flow && r.item !== "총계" && isNum(r.amount_usd_k)).map((r) => r.item))].sort()];
  let item = UI.get("fl.item." + flow, "총계");
  if (!items.includes(item)) item = "총계";
  const rows = recs.filter((r) => r.flow === flow && r.item === item && r.period_label.endsWith(span)).sort((a, b) => a.period_label.localeCompare(b.period_label));
  const c = card(`${flow} ${item} · ${span} 누계 추이`, rows.length ? `${rows[0].period_label.slice(0, 7)} ~ ${rows[rows.length - 1].period_label.slice(0, 7)} · 막대 = 금액, 선 = 전년동기비` : "",
    "출처 관세청 10일 단위 잠정치. 지난달까지의 월간 값은 현행화 뒤 받은 「확정」");
  c.body.append(h("div", { class: "controls stack" }, ctl("누계 구간", seg(["1~10일", "1~20일", "월간"], span, (x) => { UI.set("fl.span", x); route(); })),
    ctl("항목", h("select", { onchange: (e) => { UI.set("fl.item." + flow, e.target.value); route(); } }, ...items.map((x) => h("option", { value: x, selected: x === item ? true : null }, x))))));
  const el = h("div");
  c.body.append(el);
  if (!rows.length) return c.el;
  chart(el, { legend: { top: 0, left: 0 }, grid: { left: 8, right: 8, top: 32, bottom: 20, containLabel: true },
    xAxis: { type: "category", data: rows.map((r) => r.period_label.slice(2, 7).replace("-", ".")), axisLine: { lineStyle: { color: C.axis } }, axisTick: { show: false }, axisLabel: { color: C.muted, hideOverlap: true } },
    yAxis: [axisY({ position: "left", scale: false, axisLabel: { color: C.muted, formatter: (x) => fmt(x) + "억$" } }),
            axisY({ position: "right", splitLine: { show: false }, axisLabel: { color: C.muted, formatter: (x) => pct(x, 0) } })],
    tooltip: { trigger: "axis" },
    series: [{ name: `${span} 누계`, type: "bar", data: rows.map((r) => (isNum(r.amount_usd_k) ? +(r.amount_usd_k / 1e5).toFixed(1) : null)), itemStyle: { color: flow === "수출" ? C.series[0] : C.series[1], borderRadius: 2 },
               tooltip: { valueFormatter: (x) => fmt(x, 1) + "억$" } },
             { name: "전년동기비", type: "line", yAxisIndex: 1, data: rows.map((r) => r.yoy_pct), lineStyle: { color: C.ink2, width: 1.5 }, itemStyle: { color: C.ink2 }, symbolSize: 4,
               tooltip: { valueFormatter: (x) => pct(x, 1) } }] }, 300);
  return c.el;
}

async function renderFlashSection(v) {
  const fl = await get("research/flash.json");
  v.append(h("h2", { style: { margin: "26px 0 6px", fontSize: "18px" } }, "10일 단위 수출입 잠정치"));
  if (!fl?.records?.length) { v.append(h("div", { class: "note" }, "저장된 잠정치가 없습니다.")); return; }
  v.append(h("div", { class: "note" }, "공개 사이트는 정적 호스팅이라 파일 업로드·URL 입력이 안 됩니다. 입력·갱신은 로컬 앱(리서치 › 10일 잠정치)이나 python -m research flash 로 하고, 승인된 릴리스의 빌드 때 반영됩니다."));
  const recs = fl.records;
  const months = [...new Set(recs.map((r) => r.period_label.slice(0, 7)))].sort().reverse();
  const st = { ym: UI.get("fl.ym", months[0]), flow: UI.get("fl.flow", "수출") };
  if (!months.includes(st.ym)) st.ym = months[0];
  const set = (k, x) => { st[k] = x; UI.set("fl." + k, x); route(); };
  v.append(h("section", { class: "card" }, h("div", { class: "controls stack" }, ctl("월", h("select", { onchange: (e) => set("ym", e.target.value) }, ...months.map((m) => h("option", { value: m, selected: m === st.ym ? true : null }, m)))), ctl("구분", seg(["수출", "수입"], st.flow, (x) => set("flow", x))))));
  const mrec = recs.filter((r) => r.period_label.startsWith(st.ym));
  const tot = mrec.filter((r) => r.item === "총계" && r.flow === st.flow).sort((a, b) => flEnd(a.period_label) - flEnd(b.period_label));
  if (!tot.length) { v.append(h("div", { class: "note" }, "이 달의 총계가 없습니다.")); return; }
  const L = tot[tot.length - 1];
  const bal = mrec.find((r) => r.flow === "무역수지" && r.period_label === L.period_label);
  v.append(h("div", { class: "grid g4 stack" },
    kpi(`${st.flow} ${L.period_label.slice(8)} 누계`, `${fmt(L.amount_usd_k / 1e5, 1)}억$`, { delta: L.yoy_pct, dtext: pct(L.yoy_pct, 1), sub: "전년동기비" }),
    kpi("일평균 (조업일수 조정)", isNum(L.daily_avg_usd_k) ? `${fmt(L.daily_avg_usd_k / 1e5, 2)}억$` : "확인 불가",
      { sub: isNum(L.workdays) ? `조업일수 ${L.workdays}일${isNum(L.workdays_prev) ? ` (전년 ${L.workdays_prev}일)` : ""}` : "조업일수 확인 불가" }),
    kpi("무역수지", bal ? `${signed(bal.amount_usd_k / 1e5, 1)}억$` : "–", { sub: L.period_label, tone: bal?.amount_usd_k }),
    kpi("출처 · 기준", FL_BADGE[L.source_type], { sub: `${L.basis} · 입력 ${String(L.ingested_at).slice(0, 16).replace("T", " ")}` })));
  const c = card(`${st.ym} ${st.flow} 누계 vs 전년 동기`, "전년 동기 = 금액 ÷ (1 + 증감률)", "출처 관세청 10일 단위 잠정치 (API · 보도자료 · 기사). 잠정치는 이후 정정될 수 있음");
  v.append(c.el);
  const el = h("div");
  c.body.append(el);
  const xs = tot.map((r) => r.period_label.slice(8));
  chart(el, { legend: { top: 0, left: 0 }, grid: { left: 8, right: 16, top: 32, bottom: 20, containLabel: true },
    xAxis: { type: "category", data: xs, axisLine: { lineStyle: { color: C.axis } }, axisTick: { show: false }, axisLabel: { color: C.muted } },
    yAxis: axisY({ position: "left", scale: false, axisLabel: { color: C.muted, formatter: (x) => fmt(x) + "억$" } }),
    tooltip: { trigger: "axis", valueFormatter: (x) => fmt(x, 1) + "억$" },
    series: [{ name: "전년 동기", type: "bar", data: tot.map((r) => (isNum(r.yoy_pct) ? +(r.amount_usd_k / (1 + r.yoy_pct / 100) / 1e5).toFixed(1) : null)), itemStyle: { color: "#c9d6ea", borderRadius: 3 } },
             { name: st.ym.slice(0, 4) + "년", type: "bar", data: tot.map((r) => +(r.amount_usd_k / 1e5).toFixed(1)), itemStyle: { color: st.flow === "수출" ? C.series[0] : C.series[1], borderRadius: 3 },
               label: { show: true, position: "top", color: C.ink2, fontSize: 11, formatter: (p) => pct(tot[p.dataIndex].yoy_pct, 1) } }] }, 300);
  v.append(flTrendCard(recs, st.flow));
  for (const kind of ["품목군", "국가"]) {
    const rows = mrec.filter((r) => r.period_label === L.period_label && r.item_type === kind && r.flow === st.flow).sort((a, b) => (b.amount_usd_k ?? -1) - (a.amount_usd_k ?? -1));
    if (!rows.length) continue;
    const t = card(`${L.period_label} · 주요 ${kind} (${st.flow})`, "금액이 비어 있으면 그 소스에 금액이 없었던 것 (확인 불가)");
    v.append(t.el);
    t.body.append(table(rows, [{ k: "item", t: kind, l: true }, { k: "amount_usd_k", t: "금액(백만$)", f: (r) => (isNum(r.amount_usd_k) ? fmt(r.amount_usd_k / 1e3) : "확인 불가") },
      { k: "yoy_pct", t: "전년동기비", f: (r) => pct(r.yoy_pct, 1), cls: (r) => sgn(r.yoy_pct) }, { k: "basis", t: "기준", l: true },
      { k: "source_type", t: "출처", l: true, f: (r) => FL_BADGE[r.source_type] }], { sortKey: null, limit: 20 }));
  }
}

// ---- 리서치: HS 코드 찾기 (로컬 research/trade/hsmap.navigate · tree 와 같은 규칙) ---------------------------------
// 데이터: data/research/hs_codes.json (관세청 HS부호 단위별 품목명 + 동의어 사전). 결과는 모두 후보(미검증).
const hsSrch = (s) => String(s || "").replace(/\([^)]*[一-鿿][^)]*\)/g, "").toLowerCase().replace(/[\s\[\]()ㆍ·,./\-]/g, "").replace(/의/g, "");
const hsNorm = (s) => String(s || "").replace(/\s+/g, "").toLowerCase();
function hsName(H, code) {
  if (code.length === 10) return H.codes[code]?.[0] || "";
  return H.parents[code] || H.parents[code.slice(0, code.length - 1)] || "";
}
function hsNavigate(H, query) {
  const toks = query.split(/\s+/).filter(Boolean).map((tok) => {
    const t = hsNorm(tok), terms = new Set([hsSrch(tok)]), heads = [];
    for (const e of H.synonyms || []) if (e.words.includes(t)) { e.terms.forEach((x) => terms.add(hsSrch(x))); e.headings.forEach((x) => { if (!heads.includes(x)) heads.push(x); }); }
    return { tok, terms: [...terms].filter(Boolean), heads };
  });
  if (!toks.length) return { groups: [], toks };
  const cache = {};
  const txt = (c) => (cache[c] ??= hsSrch(hsName(H, c)) + "|" + String((H.codes[c] || [])[1] || "").toLowerCase().replace(/\s/g, ""));
  const groups = {};
  for (const c of Object.keys(H.codes)) {
    const up = [c.slice(0, 8), c.slice(0, 6), c.slice(0, 4)];
    let ok = true, own = false, head = false, syn = false, rank = 99;
    for (const t of toks) {
      const ranks = t.heads.map((h, i) => (c.startsWith(h) ? i : 99)).filter((i) => i < 99);
      const inOwn = t.terms.some((x) => txt(c).includes(x));
      const inUp = up.some((l) => t.terms.some((x) => txt(l).includes(x)));
      if (!ranks.length && !inOwn && !inUp) { ok = false; break; }
      own ||= inOwn; head ||= t.terms.some((x) => txt(c.slice(0, 4)).includes(x)); syn ||= ranks.length > 0;
      rank = Math.min(rank, ...ranks);
    }
    if (!ok) continue;
    const g = (groups[c.slice(0, 4)] ??= { hs4: c.slice(0, 4), name: hsName(H, c.slice(0, 4)), codes: [], syn: false, head: false, own: 0, rank: 99 });
    g.codes.push({ code: c, name: H.codes[c][0], own }); g.syn ||= syn; g.head ||= head; g.own += own ? 1 : 0; g.rank = Math.min(g.rank, rank);
  }
  const out = Object.values(groups).map((g) => {
    g.codes.sort((a, b) => (b.own - a.own) || a.code.localeCompare(b.code));
    const subs = {};
    g.codes.forEach((x) => { subs[x.code.slice(0, 6)] = (subs[x.code.slice(0, 6)] || 0) + 1; });
    g.subs = Object.entries(subs).sort().map(([k, n]) => ({ hs6: k, name: hsName(H, k), n }));
    g.why = g.syn ? "동의어가 가리킨 호" : g.head ? "호 이름에 일치" : "품목명에 일치";
    return g;
  });
  const key = (g) => [g.syn ? 1 : 0, -g.rank, g.head ? 1 : 0, g.own, g.codes.length];
  out.sort((a, b) => { const x = key(a), y = key(b); for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return y[i] - x[i]; return 0; });
  return { groups: out, toks };
}
function hsTree(H, prefix) {
  const next = { 0: 2, 2: 4, 4: 6, 6: 10 }[prefix.length];
  if (!next) return [];
  const cnt = {};
  for (const c of Object.keys(H.codes)) if (c.startsWith(prefix)) cnt[c.slice(0, next)] = (cnt[c.slice(0, next)] || 0) + 1;
  return Object.entries(cnt).sort().map(([code, n]) => ({ code, n, name: hsName(H, code) }));
}
async function hsFinderCard(idx, openMapped) {
  const c = card("HS 코드 찾기", "품목명(예: 자동차 · D램 · 배터리 · 휴대폰)이나 트리로 HS코드를 찾습니다 — 결과는 후보(미검증)",
    "출처 관세청 HS부호 단위별 품목명 (공공데이터포털 15130660, 공공누리 제1유형) · 매핑에 없는 코드의 수출입 조회는 API 키가 필요해 로컬 앱에서");
  const mapped = {};
  for (const p of idx?.products || []) for (const cd of p.candidates) mapped[cd.hs] = p;
  const st = { q: UI.get("rs.hsq", ""), mode: UI.get("rs.hsm", "검색"), tree: UI.get("rs.hst", "") };
  const set = (k, x) => { st[k] = x; UI.set({ q: "rs.hsq", mode: "rs.hsm", tree: "rs.hst" }[k], x); route(); };
  c.body.append(h("div", { class: "controls stack" }, seg(["검색", "트리"], st.mode, (x) => set("mode", x)),
    st.mode === "검색" ? h("input", { type: "search", placeholder: "예: 자동차, D램, 전기차, 리튬이온배터리", value: st.q, style: { width: "300px" }, onchange: (e) => set("q", e.target.value) }) : null));
  const H = await get("research/hs_codes.json");
  if (!H?.codes) { c.body.append(h("div", { class: "note" }, "HS부호 데이터가 아직 없습니다.")); return c.el; }
  const codeRow = (code, name) => {
    const p = mapped[code];
    return h("div", { style: { display: "flex", gap: "10px", alignItems: "baseline", padding: "3px 0", fontSize: "13.5px" } },
      h("code", {}, code), h("span", { style: { flex: "1" } }, name),
      p ? h("button", { class: "btn", onclick: () => openMapped(p, code) }, `${p.company} · ${p.name} 보기`)
        : code.length >= 4 ? h("span", { style: { color: C.muted, fontSize: "12px" } }, "수출입 조회는 로컬 앱에서") : null);
  };
  if (st.mode === "트리") {
    const crumbs = [["", "전체"]];
    for (const n of [2, 4, 6]) if (st.tree.length >= n) crumbs.push([st.tree.slice(0, n), st.tree.slice(0, n)]);
    c.body.append(h("div", { class: "controls" }, ...crumbs.map(([k, lab], i) => h("a", { href: "javascript:void 0", style: { marginRight: "8px" }, onclick: () => set("tree", k) }, (i ? "› " : "") + lab))));
    if (st.tree) c.body.append(h("div", { style: { fontWeight: 600, margin: "4px 0 8px" } }, `${st.tree} ${hsName(H, st.tree)}`));
    const kids = hsTree(H, st.tree);
    const list = h("div", { style: { maxHeight: "420px", overflow: "auto" } });
    for (const k of kids) {
      if (k.code.length === 10) list.append(codeRow(k.code, k.name));
      else list.append(h("div", { style: { padding: "3px 0", fontSize: "13.5px", cursor: "pointer" }, onclick: () => set("tree", k.code) },
        h("code", {}, k.code), " ", k.name, h("span", { style: { color: C.muted } }, ` (${k.n})`)));
    }
    c.body.append(list);
    return c.el;
  }
  if (!st.q.trim()) return c.el;
  const r = hsNavigate(H, st.q);
  c.body.append(h("div", { style: { color: C.muted, fontSize: "12.5px", margin: "4px 0 8px" } },
    "검색: " + r.toks.map((t) => `${t.tok} → ${t.terms.join(", ")}${t.heads.length ? ` (호 ${t.heads.join(", ")})` : ""}`).join(" · ") + ` · 호 ${r.groups.length}개`));
  if (!r.groups.length) { c.body.append(h("div", { class: "note" }, `'${st.q}' — 관세청 HS부호 품목명에 맞는 것이 없습니다. 기업명으로는 코드를 찾지 않습니다 — 품목명으로 찾거나 「트리」를 쓰세요.`)); return c.el; }
  for (const [i, g] of r.groups.slice(0, 10).entries()) {
    const d = h("details", { open: i === 0 ? true : null, style: { borderTop: "1px solid var(--border)", padding: "6px 0" } },
      h("summary", { style: { cursor: "pointer", fontSize: "14px" } }, h("code", {}, g.hs4), ` ${g.name} `, h("span", { style: { color: C.muted, fontSize: "12px" } }, `${g.why} · 코드 ${g.codes.length}개`)));
    const own = g.codes.filter((x) => x.own).slice(0, 12);
    if (own.length) { d.append(h("div", { style: { fontSize: "12px", color: C.muted, marginTop: "4px" } }, "품목명에 바로 맞은 코드")); own.forEach((x) => d.append(codeRow(x.code, x.name))); }
    d.append(h("div", { style: { fontSize: "12px", color: C.muted, marginTop: "6px" } }, "소호(6자리) — 눌러서 트리로 보기"));
    g.subs.forEach((s) => d.append(h("div", { style: { fontSize: "13.5px", padding: "2px 0", cursor: "pointer" }, onclick: () => { st.tree = s.hs6; UI.set("rs.hst", s.hs6); set("mode", "트리"); } },
      h("code", {}, s.hs6), ` ${s.name} `, h("span", { style: { color: C.muted } }, `(${s.n})`))));
    c.body.append(d);
  }
  if (r.groups.length > 10) c.body.append(h("div", { style: { color: C.muted, fontSize: "12.5px" } }, `… 호 ${r.groups.length - 10}개 더`));
  return c.el;
}

async function renderResearch(v) {
  v.append(ph("리서치 · 품목 수출입", "기업 품목 → HS코드 → 최근 5년 월별 수출입 (관세청). 매핑된 품목만 — 검색·엑셀·잠정치 입력은 로컬 앱에서"));
  const idx = await get("research/index.json");
  if (!idx?.products?.length) { v.append(h("div", { class: "note" }, "리서치 데이터가 아직 없습니다.")); return; }
  const st = { q: UI.get("rs.q", ""), p: UI.get("rs.p", null), hs: UI.get("rs.hs", null), mode: UI.get("rs.mode", RS_MODES[0]) };
  const set = (k, x) => { st[k] = x; UI.set("rs." + k, x); route(); };
  const norm = (s) => String(s || "").replace(/\s+/g, "").toLowerCase();
  const toks = st.q.split(/\s+/).filter(Boolean).map(norm);
  const list = idx.products.filter((p) => toks.every((t) => [p.company, p.code, p.name, ...(p.aliases || [])].some((f) => norm(f).includes(t))));
  const keyOf = (p) => `${p.company} · ${p.name}`;
  const prod = list.find((p) => keyOf(p) === st.p) || list[0];
  const ctrlRow = h("div", { class: "controls stack" },
    ctl("검색", h("input", { type: "search", placeholder: "기업명 또는 품목 (예: 삼성전기 MLCC, 알루미늄박)", value: st.q, style: { width: "300px" },
      onchange: (e) => { st.p = null; UI.set("rs.p", null); set("q", e.target.value); } })),
    list.length ? ctl("품목", seg(list.map((p) => [keyOf(p), keyOf(p)]), prod && keyOf(prod), (x) => { UI.set("rs.hs", null); st.hs = null; set("p", x); })) : null);
  v.append(h("section", { class: "card" }, ctrlRow));
  v.append(await hsFinderCard(idx, (p, code) => { UI.set("rs.q", ""); st.q = ""; UI.set("rs.hs", code); st.hs = code; set("p", keyOf(p)); }));
  if (!prod) { v.append(h("div", { class: "note" }, `'${st.q}' 와 맞는 품목이 매핑에 없습니다. 매핑에 없는 품목의 HS 후보 검색은 로컬 앱에서 할 수 있습니다.`)); return; }
  const cand = prod.candidates.find((c) => c.hs === st.hs) || prod.candidates[0];
  if (prod.candidates.length > 1) ctrlRow.append(ctl("HS코드 후보", seg(prod.candidates.map((c) => [c.hs, `${c.hs} · ${c.status}`]), cand.hs, (x) => set("hs", x))));
  const ok = cand.status === "검증";
  v.append(h("div", { class: "note", style: { background: ok ? "#e9f7ef" : "#fff6e5", borderColor: ok ? "#bfe5cd" : "#f2d9a6", color: C.ink } },
    h("b", {}, keyOf(prod)), ok ? "의 HS코드는 " : "의 HS코드 후보는 ", h("b", {}, cand.hs), ok ? "입니다." : "입니다 (미검증).",
    h("div", { style: { fontSize: "12.5px", color: C.muted, marginTop: "4px" } }, `${cand.desc} · 근거: ${cand.src} · 검증일 ${cand.checked}${cand.note ? " · " + cand.note : ""}`)));
  let d = await get(`research/trade/${cand.hs}.json`);
  if (!d?.months?.length) { v.append(h("div", { class: "note" }, "이 코드의 수출입 데이터가 아직 없습니다.")); return; }
  const ct = await get(`research/trade/${cand.hs}__cty.json`);
  let codes = [];
  if (ct?.countries?.length) {
    codes = UI.get("rs.cty." + cand.hs, []).filter((c) => ct.data[c]);
    ctrlRow.append(ctl("상대국 (비우면 전 세계)", h("div", { class: "controls" },
      seg([["", "전 세계"]], codes.length ? null : "", () => set("cty." + cand.hs, [])),
      chips(ct.countries.map((c) => [c.cty, c.name]), codes, (x) => set("cty." + cand.hs, x)))));
    if (codes.length) d = rsDerive(ct, d, codes);
  }
  const ctyNames = codes.map((c) => ct.countries.find((x) => x.cty === c)?.name || c);
  for (const n of d.notes || []) v.append(h("div", { class: "note" }, n));
  const pub = d.months.filter((m) => m.status === "확정");
  const L = pub[pub.length - 1];
  v.append(h("div", { class: "grid g4 stack" },
    kpi(`수출 ${L.ym}`, usdM(L.exp_usd), { delta: L.exp_yoy, dtext: ratioPct(L.exp_yoy), sub: "전년동월비" }),
    kpi(`수입 ${L.ym}`, usdM(L.imp_usd), { delta: L.imp_yoy, dtext: ratioPct(L.imp_yoy), sub: "전년동월비" }),
    kpi("수출 단가", isNum(L.exp_price) ? `$${fmt(L.exp_price, 2)}/kg` : "–", { sub: "수출금액 ÷ 수출중량" }),
    kpi("수출 12개월 누적", isNum(L.exp_12m) ? `$${fmt(L.exp_12m / 1e9, 2)}B` : "–", { delta: L.exp_12m_yoy, dtext: ratioPct(L.exp_12m_yoy), sub: "누적 YoY" })));
  const name = Object.values(d.names || {})[0] || "";
  const c = card(`HS ${cand.hs} · ${name}`, `${d.months[0].ym} ~ ${d.months[d.months.length - 1].ym} 월별 · ${codes.length ? ctyNames.join("·") + " 상대 수출입" : "국가 전체 통계"}(회사 실적 아님)`,
    `출처 ${d.source} · 조회 ${String(d.fetched_at).slice(0, 16).replace("T", " ")}`);
  v.append(c.el);
  c.body.append(h("div", { class: "controls" }, seg(RS_MODES, st.mode, (x) => set("mode", x))));
  const el = h("div");
  c.body.append(el);
  const x = d.months.map((m) => m.ym);
  const marks = d.months.filter((m) => m.status !== "확정").map((m) => [{ xAxis: m.ym, name: m.status }, { xAxis: m.ym }]);
  const markArea = marks.length ? { silent: true, itemStyle: { color: "rgba(139,143,151,.12)" }, label: { color: C.muted, fontSize: 10 }, data: marks } : undefined;
  const pick = (k, mul = 1, dg = 2) => d.months.map((m) => (m[k] == null ? null : +(m[k] * mul).toFixed(dg)));
  let series, yfmt;
  if (st.mode === "수출입 금액") {
    series = [{ name: "수출", type: "bar", data: pick("exp_usd", 1e-6), itemStyle: { color: C.series[0], borderRadius: 2 }, markArea },
              { name: "수입", type: "bar", data: pick("imp_usd", 1e-6), itemStyle: { color: C.series[1], borderRadius: 2 } }];
    yfmt = (val) => fmt(val, 1) + "M$";
  } else if (st.mode === "수출 단가") {
    series = [{ name: "수출 단가", type: "line", showSymbol: false, data: pick("exp_price", 1, 3), lineStyle: { width: 2, color: C.series[0] }, itemStyle: { color: C.series[0] }, markArea },
              { name: "수입 단가", type: "line", showSymbol: false, data: pick("imp_price", 1, 3), lineStyle: { width: 1.5, type: "dashed", color: C.series[1] }, itemStyle: { color: C.series[1] } }];
    yfmt = (val) => fmt(val, 2) + " $/kg";
  } else {
    series = [{ name: "수출 12개월 누적 YoY", type: "line", showSymbol: false, data: pick("exp_12m_yoy", 100), lineStyle: { width: 2, color: C.series[0] }, itemStyle: { color: C.series[0] }, markArea,
                markLine: { silent: true, symbol: "none", lineStyle: { color: C.axis }, label: { show: false }, data: [{ yAxis: 0 }] } },
              { name: "수입 12개월 누적 YoY", type: "line", showSymbol: false, data: pick("imp_12m_yoy", 100), lineStyle: { width: 1.5, color: C.series[1] }, itemStyle: { color: C.series[1] } }];
    yfmt = (val) => pct(val, 1);
  }
  chart(el, { legend: { top: 0, left: 0, textStyle: { color: C.ink2 } }, grid: { left: 8, right: 70, top: 32, bottom: 24, containLabel: true },
    xAxis: axisX({ data: x, boundaryGap: st.mode === "수출입 금액", axisLabel: { color: C.muted, fontSize: 11.5, formatter: (s) => s.slice(2).replace("-", "."), hideOverlap: true } }),
    yAxis: axisY({ scale: st.mode !== "수출입 금액", axisLabel: { color: C.muted, fontSize: 11.5, formatter: yfmt } }),
    tooltip: { trigger: "axis", valueFormatter: yfmt }, series }, 380);
  const proxyEl = flashProxyCard(await get("research/flash.json"), cand.hs);
  if (proxyEl) v.append(proxyEl);
  const t = card("월별 표", "최근 달이 위", "CSV 는 단가·증감률까지 포함 (UTF-8 BOM, 엑셀에서 바로 열림)");
  v.append(t.el);
  const blob = new Blob([researchCSV(d)], { type: "text/csv;charset=utf-8" });
  t.body.append(h("div", { class: "controls" }, h("a", { class: "btn", download: `HS${cand.hs}${codes.length ? "_" + codes.join("+") : ""}_수출입_${d.latest_month}.csv`, href: URL.createObjectURL(blob) }, "CSV 다운로드")));
  const rows = d.months.slice().reverse();
  t.body.append(table(rows, [{ k: "ym", t: "연월", l: true }, { k: "status", t: "상태", l: true },
    { k: "exp_usd", t: "수출(천$)", f: (r) => fmt(r.exp_usd / 1e3) }, { k: "exp_kg", t: "수출중량(kg)", f: (r) => fmt(r.exp_kg) },
    { k: "exp_price", t: "수출단가($/kg)", f: (r) => fmt(r.exp_price, 2) }, { k: "exp_yoy", t: "수출 YoY", f: (r) => ratioPct(r.exp_yoy), cls: (r) => sgn(r.exp_yoy) },
    { k: "imp_usd", t: "수입(천$)", f: (r) => fmt(r.imp_usd / 1e3) }, { k: "imp_price", t: "수입단가($/kg)", f: (r) => fmt(r.imp_price, 2) },
    { k: "imp_yoy", t: "수입 YoY", f: (r) => ratioPct(r.imp_yoy), cls: (r) => sgn(r.imp_yoy) }, { k: "bal", t: "무역수지(천$)", f: (r) => fmt(r.bal / 1e3), cls: (r) => sgn(r.bal) },
    { k: "exp_12m_yoy", t: "수출 12M 누적 YoY", f: (r) => ratioPct(r.exp_12m_yoy), cls: (r) => sgn(r.exp_12m_yoy) }], { sortKey: null, limit: 120, maxH: 520 }));
  await renderFlashSection(v);
}


// ---- 내려받기 (모든 차트·표 → CSV · XLSX, 2026-12-01) ------------------------------------------
/** CSV: 엑셀에서 한글이 깨지지 않게 BOM. */
function csvBlob(header, rows) {
  const esc = (v) => { const s = v == null ? "" : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  const text = [header, ...rows].map((r) => r.map(esc).join(",")).join("\r\n");
  return new Blob(["﻿" + text], { type: "text/csv;charset=utf-8" });
}
const CRC_TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(b) { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC_TABLE[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
/** 압축 없이 묶는 최소 zip (XLSX 용) */
function zipStore(files) {
  const enc = new TextEncoder(), parts = [], central = [];
  let off = 0;
  const u16 = (v) => [v & 255, (v >>> 8) & 255], u32 = (v) => [v & 255, (v >>> 8) & 255, (v >>> 16) & 255, (v >>> 24) & 255];
  for (const [name, text] of files) {
    const nb = enc.encode(name), data = enc.encode(text), crc = crc32(data);
    const head = [...u32(0x04034b50), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0), ...u32(crc), ...u32(data.length), ...u32(data.length), ...u16(nb.length), ...u16(0)];
    parts.push(new Uint8Array(head), nb, data);
    central.push(new Uint8Array([...u32(0x02014b50), ...u16(20), ...u16(20), ...u16(0x0800), ...u16(0), ...u16(0), ...u16(0), ...u32(crc), ...u32(data.length), ...u32(data.length),
      ...u16(nb.length), ...u16(0), ...u16(0), ...u16(0), ...u16(0), ...u32(0), ...u32(off)]), nb);
    off += head.length + nb.length + data.length;
  }
  const csize = central.reduce((a, b) => a + b.length, 0);
  const end = new Uint8Array([...u32(0x06054b50), ...u16(0), ...u16(0), ...u16(files.length), ...u16(files.length), ...u32(csize), ...u32(off), ...u16(0)]);
  return new Blob([...parts, ...central, end], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}
// 서식은 로컬 xlsx_style.py (= 리서치 손익계산서 엑셀, research/config/excel_style.yaml 의 DB 그린) 와 같게 맞춘다.
const XLSX_STYLES = (() => {
  const font = (sz, rgb, bold) => `<font>${bold ? "<b/>" : ""}<sz val="${sz}"/><color rgb="FF${rgb}"/><name val="맑은 고딕"/></font>`;
  const fill = (rgb) => `<fill><patternFill patternType="solid"><fgColor rgb="FF${rgb}"/><bgColor indexed="64"/></patternFill></fill>`;
  const bottom = (style, rgb) => `<border><left/><right/><top/><bottom style="${style}"><color rgb="FF${rgb}"/></bottom><diagonal/></border>`;
  const xf = (num, f, fi, bo, align) => `<xf numFmtId="${num}" fontId="${f}" fillId="${fi}" borderId="${bo}" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"${align ? ` applyAlignment="1"><alignment horizontal="${align}" vertical="center"/></xf>` : "/>"}`;
  const fonts = [font(10, "222222"), font(14, "00854A", true), font(9, "7F7F7F"), font(10, "FFFFFF", true), font(10, "222222", true)];
  const fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>', fill("00854A"), fill("E3F2E9")];
  const borders = ["<border><left/><right/><top/><bottom/><diagonal/></border>", bottom("thin", "D9D9D9"), bottom("medium", "00854A")];
  // 0 기본 · 1 제목 · 2 설명 · 3 머리줄 · 4 글자 · 5 정수 · 6 소수 · 7 강조 글자 · 8 강조 정수 · 9 강조 소수 · 10 머리줄(왼쪽)
  const xfs = [xf(0, 0, 0, 0), xf(0, 1, 0, 0), xf(0, 2, 0, 0), xf(0, 3, 2, 2, "center"), xf(0, 0, 0, 1), xf(164, 0, 0, 1), xf(165, 0, 0, 1),
    xf(0, 4, 3, 1), xf(164, 4, 3, 1), xf(165, 4, 3, 1), xf(0, 3, 2, 2, "left")];
  return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
    + '<numFmts count="2"><numFmt numFmtId="164" formatCode="#,##0;[Red]-#,##0;&quot;–&quot;"/><numFmt numFmtId="165" formatCode="#,##0.00;[Red]-#,##0.00;&quot;–&quot;"/></numFmts>'
    + `<fonts count="${fonts.length}">${fonts.join("")}</fonts><fills count="${fills.length}">${fills.join("")}</fills><borders count="${borders.length}">${borders.join("")}</borders>`
    + '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>'
    + `<cellXfs count="${xfs.length}">${xfs.join("")}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
})();
const XLSX_KEY = new Set(["합계", "총계", "계", "전체", "KOSPI", "KOSDAQ", "코스피", "코스닥"]);
function xlsxBlob(header, rows, title = "data", sub = "") {
  const x = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "");
  const col = (i) => { let s = ""; i++; while (i) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };
  const num = (v) => typeof v === "number" && isFinite(v);
  // 열마다 서식: 코드·연도 열은 쉼표 없이, 모두 정수면 정수, 아니면 소수 2자리
  const fmt = header.map((h, j) => (/연도|년도|코드|번호/.test(String(h)) || !rows.some((r) => num(r[j])) ? null : rows.every((r) => !num(r[j]) || Number.isInteger(r[j])) ? 0 : 1));
  const cell = (v, r, c, s) => (num(v) ? `<c r="${col(c)}${r}" s="${s}"><v>${v}</v></c>`
    : v == null || v === "" ? `<c r="${col(c)}${r}" s="${s}"/>` : `<c r="${col(c)}${r}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${x(v)}</t></is></c>`);
  const line = (r, cells, ht) => `<row r="${r}"${ht ? ` ht="${ht}" customHeight="1"` : ""}>${cells}</row>`;
  const body = rows.map((row, i) => {
    const key = XLSX_KEY.has(String(row[0] ?? "").trim());
    return line(i + 5, header.map((_, j) => { const v = row[j]; const s = !num(v) || fmt[j] === null ? (key ? 7 : 4) : (key ? 8 : 5) + fmt[j]; return cell(v, i + 5, j, s); }).join(""));
  }).join("");
  const wide = (v) => [...String(v ?? "")].reduce((a, ch) => a + (ch.charCodeAt(0) > 0x2e7f ? 2 : 1), 0);
  const cols = header.map((h, j) => { const w = Math.max(wide(h), ...rows.slice(0, 500).map((r) => (num(r[j]) ? fmt[j] === 1 ? r[j].toFixed(2).length + 3 : String(Math.round(r[j])).length + 3 : wide(r[j]))));
    return `<col min="${j + 1}" max="${j + 1}" width="${Math.min(Math.max(j ? 11 : 20, w + 2), 48)}" customWidth="1"/>`; }).join("");
  const sheet = line(1, cell(title, 1, 0, 1), 21) + line(2, cell(sub, 2, 0, 2))
    + line(4, header.map((h, j) => cell(h, 4, j, j ? 3 : 10)).join(""), 20) + body;
  const tab = String(title).replace(/[\[\]:*?/\\]/g, " ").trim().slice(0, 31) || "data";
  return zipStore([
    ["[Content_Types].xml", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>'],
    ["_rels/.rels", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
    ["xl/workbook.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${x(tab)}" sheetId="1" r:id="rId1"/></sheets></workbook>`],
    ["xl/_rels/workbook.xml.rels", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>'],
    ["xl/styles.xml", XLSX_STYLES],
    ["xl/worksheets/sheet1.xml", `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView workbookViewId="0" showGridLines="0" zoomScale="90"><pane xSplit="1" ySplit="4" topLeftCell="B5" activePane="bottomRight" state="frozen"/></sheetView></sheetViews><cols>${cols}</cols><sheetData>${sheet}</sheetData><pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/><pageSetup orientation="landscape" fitToWidth="1" fitToHeight="0"/></worksheet>`],
  ]);
}
function saveBlob(blob, name) {
  const a = h("a", { href: URL.createObjectURL(blob), download: name });
  document.body.append(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}
/** 내려받기 버튼 두 개. getData() → { header, rows } 는 누를 때 만든다. */
function dlBar(getData, name = "data") {
  const page = (location.hash.slice(1) || "market").split("/")[0];
  const base = `${page}_${String(name).replace(/[^\w가-힣·-]+/g, "_").slice(0, 40)}`;
  const go = (kind) => { const d = getData(); if (!d || !d.rows.length) { toast("내려받을 데이터가 없습니다"); return; }
    saveBlob(kind === "csv" ? csvBlob(d.header, d.rows) : xlsxBlob(d.header, d.rows, String(name), `내려받은 시각 ${new Date().toLocaleString("ko-KR")}`), `${base}.${kind}`); };
  return h("div", { class: "dl" }, h("button", { onclick: () => go("csv") }, "⬇ CSV"), h("button", { onclick: () => go("xlsx") }, "⬇ XLSX"));
}
/** ECharts 옵션 → 표 (x 범주축 + 이름별 열, 또는 [x, y] 쌍 데이터) */
function chartTable(opt) {
  const series = (opt.series || []).filter((s) => Array.isArray(s.data) && s.data.length && ["line", "bar", "scatter"].includes(s.type));
  if (!series.length) return null;
  const xa = (opt.xAxis || [])[0] || {}, ya = (opt.yAxis || [])[0] || {};
  const cat = xa.type === "category" ? xa.data : ya.type === "category" ? ya.data : null;
  const val = (p) => (p && typeof p === "object" && !Array.isArray(p) ? p.value : p);
  const header = ["x", ...series.map((s, i) => s.name || `계열${i + 1}`)];
  if (cat) {
    return { header, rows: cat.map((x, i) => [typeof x === "object" ? x.value : x, ...series.map((s) => { const v = val(s.data[i]); return Array.isArray(v) ? v[1] : v ?? null; })]) };
  }
  const xs = [...new Set(series.flatMap((s) => s.data.map((p) => (Array.isArray(val(p)) ? val(p)[0] : null))))].filter((x) => x != null);
  const maps = series.map((s) => new Map(s.data.map((p) => { const v = val(p); return Array.isArray(v) ? [v[0], v[1]] : [null, v]; })));
  const isTime = xa.type === "time";
  return { header, rows: xs.map((x) => [isTime ? new Date(x).toISOString().slice(0, 16).replace("T", " ") : x, ...maps.map((m) => m.get(x) ?? null)]) };
}

// ---- 커버 기업 (이차전지·철강 / 조선·방산) — 로컬 views/coverage.py 와 같은 화면 ------------------------
const COV_PERIODS = [["1개월", 21], ["3개월", 63], ["6개월", 126], ["1년", 252], ["3년", 756], ["5년", 1260]];
const COV_COLORS = ["#1e6fd9", "#f08c00", "#12a37f", "#7048e8", "#d6336c", "#0ca5b8", "#8d6e63", "#e5383b", "#5c7cfa"];
const joEok = (v) => (!isNum(v) ? "–" : Math.abs(v) >= 1e4 ? fmt(v / 1e4, 2) + "조" : fmt(v) + "억");  // 억원 값 → 조·억

async function renderCoverage(v) {
  const d = await get("coverage.json");
  v.append(ph("커버 기업", "이차전지·철강 · 조선·방산 — 주가 추이(코스피 대비) · 수주잔고(DART) · 관련 품목 수출입"));
  if (!d) { v.append(h("div", { class: "note" }, "커버 기업 데이터가 아직 없습니다.")); return; }
  const groups = Object.keys(d.groups);
  const st = { g: UI.get("cv.g", groups[0]), tab: UI.get("cv.tab", "주가 추이"), p: UI.get("cv.p", 252), pick: UI.get("cv.pick", null), sp: UI.get("cv.sp", null) };
  if (!groups.includes(st.g)) st.g = groups[0];
  const set = (k, x) => { st[k] = x; UI.set("cv." + k, x); route(); };
  const items = d.groups[st.g];
  v.append(h("div", { class: "controls stack" }, ctl("커버 묶음", seg(groups, st.g, (x) => set("g", x))),
    ctl("보기", seg(["주가 추이", "부문별 실적", "수주잔고", "수출입"], st.tab, (x) => set("tab", x)))));
  v.append(h("div", { class: "hint", style: { margin: "4px 0 10px" } }, items.map((x) => `${x.name}(${x.code})`).join(" · ")));
  const colors = Object.fromEntries(items.map((x, i) => [x.name, COV_COLORS[i % COV_COLORS.length]]));
  if (st.tab === "주가 추이") covPrices(v, d, items, st, set, colors);
  else if (st.tab === "부문별 실적") await covSegments(v, items, st, set);
  else if (st.tab === "수주잔고") covBacklog(v, d, items, st, set, colors);
  else covTrade(v, d, st);
}

function covPrices(v, d, items, st, set, colors) {
  v.append(h("div", { class: "controls stack" }, ctl("기간", seg(COV_PERIODS.map(([l, n]) => [n, l]), st.p, (x) => set("p", x)))));
  const n = st.p, label = COV_PERIODS.find((x) => x[1] === n)?.[0] || "";
  const K = d.kospi || { d: [], v: [] }, kmap = new Map(K.d.map((x, i) => [x, K.v[i]]));
  const cut = {};
  for (const it of items) { const s = d.prices[it.code]; if (s && s.d.length > 1) cut[it.name] = { d: s.d.slice(-(n + 1)), v: s.v.slice(-(n + 1)) }; }
  const names = Object.keys(cut);
  if (!names.length) { v.append(h("div", { class: "note" }, "주가 데이터가 없습니다.")); return; }
  const start = names.map((k) => cut[k].d[0]).sort()[0];
  const kd = K.d.filter((x) => x >= start), kv = kd.map((x) => kmap.get(x));
  const reb = (s) => ({ d: s.d, v: s.v.map((x) => (isNum(x) && isNum(s.v[0]) ? (x / s.v[0]) * 100 : null)) });
  const src = `출처 KRX 일별 시세(수정주가 계산) · KOSPI 한국은행 ECOS${META?.live ? ` · 오늘은 ${liveSrc()} 실시간` : ""} · ${basisLabel()}`;
  const c1 = card(`${d.groups ? "" : ""}주가 추이`, `${label} 전 = 100 · 검은 점선 = KOSPI`, src); v.append(c1.el);
  const box1 = c1.body.appendChild(h("div", { class: "chart" }));
  const m1 = Object.fromEntries(names.map((k) => [k, reb(cut[k])]));
  if (kd.length > 1) m1.KOSPI = reb({ d: kd, v: kv });
  requestAnimationFrame(() => { const ch = lineChart(box1, m1, { height: 460, digits: 1, colors: { ...colors, KOSPI: "#111111" }, ref: 100, left: true });
    ch.setOption({ series: [{ name: "KOSPI", lineStyle: { type: "dashed", width: 3 }, color: "#111111" }] }); });
  // 코스피 대비 상대 강도
  const rel = {};
  for (const k of names) {
    const s = cut[k], r = s.d.map((x, i) => (isNum(s.v[i]) && isNum(kmap.get(x)) ? s.v[i] / kmap.get(x) : null));
    const f = r.find(isNum); if (f) rel[k] = { d: s.d, v: r.map((x) => (isNum(x) ? (x / f) * 100 : null)) };
  }
  const c2 = card("코스피 대비 상대 강도", `(종목 ÷ KOSPI), ${label} 전 = 100 · 100 위 = 코스피보다 강함`, src); v.append(c2.el);
  const box2 = c2.body.appendChild(h("div", { class: "chart" }));
  requestAnimationFrame(() => lineChart(box2, rel, { height: 420, digits: 1, colors, ref: 100, left: true }));
  // 수익률 · 초과 수익률
  const yEnd = `${new Date().getFullYear() - 1}-12-31`;
  const rets = (s) => { const L = s.v.length - 1, r = (k) => (L - k >= 0 && isNum(s.v[L - k]) ? (s.v[L] / s.v[L - k] - 1) * 100 : null);
    const bi = s.d.findLastIndex((x) => x <= yEnd);
    return { "1일": r(1), "1개월": r(21), "3개월": r(63), "6개월": r(126), "1년": r(252), YTD: bi >= 0 ? (s.v[L] / s.v[bi] - 1) * 100 : null }; };
  const kr = K.v.length > 1 ? rets(K) : null;
  const PC = ["1일", "1개월", "3개월", "6개월", "1년", "YTD"];
  const rows = [], ex = [];
  for (const it of items) {
    const s = d.prices[it.code]; if (!s || s.v.length < 2) continue;
    const r = rets(s), hi = Math.max(...s.v.slice(-252).filter(isNum));
    rows.push({ 종목명: it.name, code: it.code, 현재가: s.v[s.v.length - 1], ...r, "52주 고점 대비": (s.v[s.v.length - 1] / hi - 1) * 100 });
    if (kr) ex.push({ 종목명: it.name, code: it.code, ...Object.fromEntries(PC.map((k) => [k, isNum(r[k]) && isNum(kr[k]) ? r[k] - kr[k] : null])) });
  }
  if (kr) rows.push({ 종목명: "KOSPI", code: "지수", 현재가: K.v[K.v.length - 1], ...kr, "52주 고점 대비": (K.v[K.v.length - 1] / Math.max(...K.v.slice(-252).filter(isNum)) - 1) * 100 });
  const c3 = card("수익률", "단위 % · 마지막 줄 = KOSPI"); v.append(c3.el);
  c3.body.append(table(rows, [nameCol, { k: "현재가", t: "현재가", f: (r) => fmt(r["현재가"], r.code === "지수" ? 2 : 0) }, ...PC.map((k) => pctCol(k, k, 1)), pctCol("52주 고점 대비", "52주 고점 대비", 1)],
    { sortKey: null, onRow: (r) => (r.code !== "지수" ? openStock(r) : null), maxH: 520 }));
  if (ex.length) {
    const c4 = card("코스피 대비 초과 수익률", "단위 %p = 종목 수익률 − KOSPI 수익률 · 빨강 = 코스피보다 강함"); v.append(c4.el);
    c4.body.append(table(ex, [nameCol, ...PC.map((k) => ({ k, t: k, f: (r) => (isNum(r[k]) ? (r[k] > 0 ? "+" : "") + r[k].toFixed(1) + "%p" : "–"), cls: (r) => sgn(r[k]) }))],
      { sortKey: null, onRow: openStock, maxH: 520 }));
  }
}

function covBacklog(v, d, items, st, set, colors) {
  v.append(h("div", { class: "hint", style: { marginBottom: "10px" } },
    "DART 정기보고서(사업·반기·분기, 2020년 3월 기 이후) 원문의 '매출 및 수주상황' 표에서 기말 수주잔고를 읽습니다. 같은 기간에 [기재정정]이 있으면 가장 늦은 정정본 값을 쓰고, 정정 전 값과 달라진 기간은 ✎, 원문 단위·숫자 오류를 보정한 기간은 ⚠ 로 표시합니다."));
  const series = {}, sum = [];
  for (const it of items) {
    const rows = (d.backlog[it.code] || []);
    const ok = rows.filter((r) => isNum(r["값"]) && r["통화"] === "KRW");
    if (ok.length) {
      series[it.name] = { d: ok.map((r) => r.d), v: ok.map((r) => r["값"] / 1e4) };
      const last = ok[ok.length - 1], ya = ok.filter((r) => r.d <= `${+last.d.slice(0, 4) - 1}${last.d.slice(4)}`).pop();
      sum.push({ 종목명: it.name, code: it.code, 기간: last["기간"], 값: last["값"], yoy: ya && ya["값"] ? (last["값"] / ya["값"] - 1) * 100 : null,
                 정정: rows.filter((r) => r["정정반영"]).length, 방법: last["방법"] });
    } else sum.push({ 종목명: it.name, code: it.code, 기간: rows.length ? rows[rows.length - 1]["기간"] : "–", 값: null, yoy: null, 정정: 0,
                      방법: "정기보고서에 수주잔고 표를 싣지 않는 회사 (셀·일반 철강은 장기공급계약을 수주잔고로 공시하지 않음)" });
  }
  if (Object.keys(series).length) {
    const c = card("수주잔고 추이", "단위 조원 · 분기말 (각 회사 공시 범위가 달라 회사 간 크기 비교는 주의)", "출처 DART 정기보고서 원문 (OpenDART document.xml) · 마지막 기재정정 반영"); v.append(c.el);
    const box = c.body.appendChild(h("div", { class: "chart" }));
    requestAnimationFrame(() => lineChart(box, series, { height: 440, digits: 1, unit: "조", colors, left: true }));
  }
  const cs = card("최신 수주잔고", "1년 전 대비 = 4개 분기 전과 비교"); v.append(cs.el);
  cs.body.append(table(sum, [nameCol, { k: "기간", t: "최신 기간" }, { k: "값", t: "수주잔고", f: (r) => joEok(r["값"]) },
    pctCol("yoy", "1년 전 대비", 1), { k: "정정", t: "정정 반영 기간", f: (r) => fmt(r["정정"]) }, { k: "방법", t: "읽은 방법", l: true }], { sortKey: "값", maxH: 520 }));
  const names = items.filter((it) => (d.backlog[it.code] || []).length).map((it) => it.name);
  if (!names.length) return;
  const pick = names.includes(st.pick) ? st.pick : names[0], it = items.find((x) => x.name === pick), rows = d.backlog[it.code];
  v.append(h("div", { class: "controls stack", style: { marginTop: "6px" } }, ctl("기업", seg(names, pick, (x) => set("pick", x)))));
  const have = rows.filter((r) => isNum(r["값"]));
  const cb = card(`${pick} 수주잔고`, "기간별 · 단위 억원 · 빨강 = 기재정정으로 값이 바뀐 기간", "출처 DART 정기보고서 원문 · 표의 '기말 수주잔고 금액' 열 × '합계' 행 (없으면 행 합산)"); v.append(cb.el);
  if (have.length) {
    const box = cb.body.appendChild(h("div", { class: "chart" }));
    requestAnimationFrame(() => chart(box, {
      grid: { left: 8, right: 16, top: 26, bottom: 24, containLabel: true },
      xAxis: { type: "category", data: have.map((r) => r["기간"]), axisLabel: { color: C.muted, fontSize: 11.5, hideOverlap: true } },
      yAxis: axisY({ position: "left", scale: false, axisLabel: { color: C.muted, fontSize: 11.5, formatter: (x) => joEok(x) } }),
      tooltip: { trigger: "axis", valueFormatter: (x) => joEok(x) },
      series: [{ name: `${pick} 수주잔고(억원)`, type: "bar", data: have.map((r) => ({ value: r["값"], itemStyle: { color: r["정정반영"] ? C.up : r["단위보정"] ? "#f08c00" : "#3B82F6", borderRadius: [3, 3, 0, 0] } })),
                 label: { show: have.length <= 30, position: "top", formatter: (p) => joEok(p.value), fontSize: 10.5, color: C.ink2 } }],
    }, 380));
  } else cb.body.append(h("div", { class: "note" }, "정기보고서에 수주잔고 표를 싣지 않는 회사입니다."));
  const det = rows.slice().reverse().map((r) => ({ ...r, 정정표시: (r["정정반영"] ? "✎ " : "") + (r["단위보정"] ? "⚠ " : "") + (r["정정횟수"] ? `${r["정정횟수"]}회` : "") }));
  cb.body.append(table(det, [{ k: "기간", t: "기간", l: true }, { k: "보고서", t: "보고서", l: true }, { k: "접수일", t: "접수일", f: (r) => ymd(r["접수일"]) },
    { k: "정정표시", t: "정정", l: true }, { k: "값", t: "수주잔고(억원)", f: (r) => fmt(r["값"]) }, { k: "정정전", t: "정정 전(억원)", f: (r) => (isNum(r["정정전"]) ? fmt(r["정정전"]) : "") },
    { k: "단위", t: "원문 단위", l: true }, { k: "방법", t: "읽은 방법", l: true },
    { k: "접수번호", t: "원문", f: (r) => h("a", { href: `https://dart.fss.or.kr/dsaf001/main.do?rcpNo=${r["접수번호"]}`, target: "_blank", rel: "noopener" }, "DART") }],
    { sortKey: null, maxH: 560, hint: "" }));
}

// ---- 사업부문별 실적 (DART 재무제표 주석 「영업부문」 — build.py build_segments, 커버 기업만 · 하루 한 번) ----
const segCache = {};
const getSeg = (code) => (segCache[code] ??= fetch(`data/segments/${code}.json?v=${META ? encodeURIComponent(META.generated) : Date.now()}`, { cache: "no-store" })
  .then((r) => (r.ok ? r.json() : null)).catch(() => null));

/** 매출액 → 부문들 → 연결조정, 영업이익 → 부문들 → 연결조정, 영업이익률 표 + 부문 매출 누적 막대. 분기·연도 전환은 카드 안에서 다시 그린다. */
function segCard(d, { title = null } = {}) {
  const c = card(title || `${d.name} 사업부문별 실적`, "단위 억원 · 부문 매출은 내부거래 포함 · 연결조정 = 손익계산서 − 부문 합",
    `출처 DART 정기보고서 재무제표 주석 「영업부문」 (분기·반기·사업보고서) · 4분기 = 연간 − 3분기 누적 · 진행 중 연도 = 분기 합 · ${d.asof} 갱신`);
  const draw = () => {
    c.body.innerHTML = "";
    const mode = UI.get("seg.m", "분기"), yr = mode === "연도";
    c.body.append(h("div", { class: "controls stack" }, ctl("기간", seg(["분기", "연도"], mode, (x) => { UI.set("seg.m", x); draw(); }))));
    const per = yr ? d.y : d.q, idx = per.map((_, i) => i).slice(yr ? 0 : -12), labs = idx.map((i) => per[i]);
    const R = yr ? d.rev_y : d.rev, O = d.has_op ? (yr ? d.op_y : d.op) : null;
    const pick = (a) => idx.map((i) => (a ? a[i] ?? null : null));
    const names = d.names.filter((n) => pick(R[n]).some(isNum) || (O && pick(O[n]).some(isNum)));   // 이 기간에 값이 없는 옛 부문은 뺀다
    const adj = (tot, m) => { const t = pick(tot); return t.map((x, j) => { const xs = names.map((n) => pick(m[n])[j]).filter(isNum);
      return isNum(x) && xs.length ? x - xs.reduce((a, b) => a + b, 0) : null; }); };
    const rows = [];
    const add = (label, vals, lv, kind = "won") => rows.push({ 항목: label, lv, kind, ...Object.fromEntries(labs.map((l, j) => [l, vals[j]])) });
    const RI = pick(yr ? d.rev_is_y : d.rev_is), OI = pick(yr ? d.op_is_y : d.op_is);
    add("매출액", RI, 0);
    for (const n of names) add(n, pick(R[n]), 1);
    add("연결조정 (내부거래 제거 등)", adj(yr ? d.rev_is_y : d.rev_is, R), 2);
    if (O) {
      add("영업이익", OI, 0);
      for (const n of names) add(n, pick(O[n]), 1);
      add("연결조정 (본사·내부거래 등)", adj(yr ? d.op_is_y : d.op_is, O), 2);
      const mg = (o, r) => o.map((x, j) => (isNum(x) && isNum(r[j]) && r[j] > 0 ? (x / r[j]) * 100 : null));
      add("영업이익률 (%)", mg(OI, RI), 0, "pct");
      for (const n of names) add(n, mg(pick(O[n]), pick(R[n])), 1, "pct");
    }
    const box = c.body.appendChild(h("div", { class: "chart" }));
    requestAnimationFrame(() => chart(box, {
      grid: { left: 8, right: 8, top: 30, bottom: 24, containLabel: true },
      legend: { top: 0, left: 0, icon: "roundRect", itemWidth: 14, itemHeight: 6, textStyle: { color: C.ink2 } },
      xAxis: { type: "category", data: labs, axisTick: { show: false }, axisLine: { lineStyle: { color: C.axis } }, axisLabel: { color: C.muted, fontSize: 11.5 } },
      yAxis: axisY({ position: "left", scale: false, axisLabel: { color: C.muted, fontSize: 11.5, formatter: (x) => joEok(x) } }),
      tooltip: { trigger: "axis", valueFormatter: (x) => joEok(x) },
      series: [...names.map((n, i) => ({ name: n, type: "bar", stack: "seg", data: pick(R[n]), color: COV_COLORS[i % COV_COLORS.length] })),
               { name: "매출액(손익계산서)", type: "line", data: RI, color: C.ink, lineStyle: { width: 1.8 }, symbolSize: 6 }],
    }, 340));
    const val = (r, l) => (r.kind === "pct" ? (isNum(r[l]) ? fmt(r[l], 1) : "–") : fmt(r[l]));
    c.body.append(table(rows, [
      { k: "항목", t: "항목", l: true, f: (r) => h("span", { style: { paddingLeft: r.lv * 14 + "px", fontWeight: r.lv === 0 ? 600 : 400, color: r.lv === 2 ? C.muted : null } }, r["항목"]) },
      ...labs.map((l) => ({ k: l, t: l, f: (r) => val(r, l), cls: (r) => (isNum(r[l]) && r[l] < 0 ? "down" : "") }))],
      { sortKey: null, limit: 200, maxH: 720, hint: d.notes?.length ? "참고: " + d.notes.join(" · ") : "" }));
  };
  draw();
  return c;
}

async function covSegments(v, items, st, set) {
  const idx = (await get("segments/index.json")) || {};
  const have = items.filter((it) => idx[it.code]);
  v.append(h("div", { class: "hint", style: { marginBottom: "10px" } },
    "DART 정기보고서 재무제표 주석의 「영업부문」 표에서 부문별 매출(내부거래 포함)과 영업이익을 읽습니다. 표 합계를 손익계산서 매출과 맞춰 3개월·누적을 가리고, 4분기는 연간 − 3분기 누적입니다. 회사가 부문을 다시 나누면 그 전 부문은 따로 남습니다. 하루 한 번 갱신."));
  if (!have.length) { v.append(h("div", { class: "note" }, "부문 실적 데이터가 아직 없습니다 (하루 한 번, 장 시간 밖에 만듭니다).")); return; }
  const names = have.map((it) => it.name), pick = names.includes(st.sp) ? st.sp : names[0];
  v.append(h("div", { class: "controls stack" }, ctl("기업", seg(names, pick, (x) => set("sp", x)))));
  const miss = items.filter((it) => !idx[it.code]).map((it) => it.name);
  if (miss.length) v.append(h("div", { class: "hint", style: { margin: "0 0 8px" } }, `부문 표를 못 읽었거나 아직 만들지 않은 회사: ${miss.join(", ")}`));
  const d = await getSeg(have.find((it) => it.name === pick).code);
  v.append(d ? segCard(d).el : h("div", { class: "note" }, "파일을 읽지 못했습니다."));
}

function covTrade(v, d, st) {
  const list = d.trade[st.g] || [];
  v.append(h("div", { class: "hint", style: { marginBottom: "10px" } },
    "관세청 품목별 수출입실적 (HS 코드 기준 국가 전체 통관 실적 — 회사 실적이 아닙니다). 수출 FOB · 수입 CIF, 단위 백만달러. 군수품은 통관 통계에서 일부가 빠지거나 시점이 다를 수 있습니다."));
  const g = h("div", { class: "grid g2 stack" }); v.append(g);
  for (const t of list) {
    const L = t.exp.length - 1, yoy = t.exp_yoy[L];
    const sub = `관련: ${t.who}` + (L >= 0 && isNum(t.exp[L]) ? ` · ${t.d[L].slice(0, 7)} 수출 ${fmt(t.exp[L])}백만달러` + (isNum(yoy) ? ` (전년 대비 ${yoy > 0 ? "+" : ""}${yoy.toFixed(1)}%)` : "") : "");
    const c = card(`${t.label} · HS ${t.hs}`, sub, `출처 관세청 품목별 수출입실적 · ${t.latest} 까지${t.notes.length ? " · " + t.notes.join(" / ").slice(0, 160) : ""}`);
    g.append(c.el);
    const box = c.body.appendChild(h("div", { class: "chart" }));
    requestAnimationFrame(() => lineChart(box, { 수출: { d: t.d, v: t.exp }, 수입: { d: t.d, v: t.imp } }, { height: 260, digits: 0, colors: { 수출: C.up, 수입: "#3B82F6" }, left: true, area: false }));
  }
}

// 상단 메뉴 묶음 (로컬 app.py 의 SECTIONS 와 같게)
const NAV_GROUPS = [["시장", ["market", "sector", "flow", "etf"]], ["글로벌", ["macro", "us"]], ["종목", ["screener", "rs", "stock", "dart"]],
  ["리서치", ["coverage", "research"]], ["내 투자", ["watch", "portfolio", "journal"]]];
function buildNav() {
  const nav = $("#nav"), label = Object.fromEntries(PAGES.map(([id, l]) => [id, l]));
  const close = () => nav.querySelectorAll(".navg.open").forEach((x) => x.classList.remove("open"));
  for (const [g, ids] of NAV_GROUPS) {
    const menu = h("div", { class: "menu" }, ids.filter((id) => label[id]).map((id) => h("a", { href: `#${id}`, "data-page": id, onclick: close }, label[id])));
    const grp = h("div", { class: "navg", "data-group": g }, h("button", { onclick: (e) => { e.stopPropagation(); const o = grp.classList.contains("open"); close(); if (!o) grp.classList.add("open"); } }, g, h("span", { class: "car" }, "▾")), menu);
    nav.append(grp);
  }
  document.addEventListener("click", close);
}

const PAGES = [["market", "시장 개요", renderMarket], ["sector", "섹터", renderSector], ["flow", "수급", renderFlow], ["macro", "매크로", renderMacro], ["us", "미국주식", renderUS], ["etf", "ETF", renderETF],
  ["screener", "스크리너", renderScreener], ["rs", "RS 점수", renderRS], ["watch", "관심종목", renderWatch], ["portfolio", "포트폴리오", renderPortfolio], ["journal", "매매 일지", renderJournal], ["stock", "종목 분석", renderStock], ["dart", "공시", renderDart], ["coverage", "커버 기업", renderCoverage], ["research", "리서치 도구", renderResearch]];

const HIDDEN = [["smoke", "사이버 흡연장", renderSmoke]];  // 메뉴에 없는 페이지 (이스터에그)

async function renderTicker() {
  if (smokeLeft() > 0) { renderSmokingTicker(); renderUpdated(); return; }
  const market = await get("market.json");
  const el = $("#ticker"); el.innerHTML = "";
  for (const t of market?.ticker || []) {
    const val = t.fmt === "idx" ? fmt(t.value, 2) : t.fmt === "fx" ? fmt(t.value, 1) : fmt(t.value, t.name.includes("3년") ? 3 : 2) + "%";
    const d = t.fmt === "idx" ? pct(t.chg) : t.fmt === "fx" ? signed(t.chg, 1) : signed(t.chg, t.name.includes("3년") ? 3 : 2);
    el.append(h("div", { class: "it" }, h("div", { class: "k" }, dname(t.name)), h("div", { class: "v" }, val, h("span", { class: "d " + sgn(t.chg) }, `${arrow(t.chg)} ${d}`))));
  }
  el.append(h("div", { class: "it" }, h("div", { class: "k" }, "기준"), h("div", { class: "basis" }, META ? `${ymd(META.bas_dd)} · ${META.live ? META.basis : "KRX 공식 종가"}` : "")));
  renderUpdated();
  renderSmokeDoor();
}

/** 오른쪽 위 '마지막 업데이트' — 실제 시각과 경과 시간. 자동 갱신은 운영자 PC 가 켜져 있는 평일에만 돌아서
 *  고정된 '10분마다' 대신 지금 데이터가 얼마나 지났는지를 보여 준다 (20분 이내 초록 · 2시간 이내 노랑 · 그 이상 회색). */
function renderUpdated() {
  const el = $("#updated");
  if (!META) { el.innerHTML = ""; return; }
  const t = new Date(META.generated.replace(" ", "T") + ":00+09:00");  // 생성 시각은 한국 시간
  const min = Math.max(0, Math.round((Date.now() - t) / 60000));
  const ago = min < 1 ? "방금" : min < 60 ? `${min}분 전` : min < 1440 ? `${Math.floor(min / 60)}시간 ${min % 60 ? (min % 60) + "분 " : ""}전` : `${Math.floor(min / 1440)}일 전`;
  const state = min <= 20 ? "fresh" : min <= 120 ? "aging" : "stale";
  el.title = "평일 장중(운영자 PC가 켜져 있을 때) 약 10분마다 갱신됩니다. PC가 꺼져 있으면 마지막 업데이트 시점의 데이터가 보입니다.";
  // 시세만 먼저 올린 때(빠른 업데이트) — 수급·매크로·공시는 그 전 전체 업데이트 값이라 시각을 따로 적는다
  const rest = META.full && META.full !== META.generated ? META.full.slice(0, 10) === META.generated.slice(0, 10) ? META.full.slice(11) : META.full.slice(5).replace("-", "/") : null;
  if (rest) el.title += ` 지금은 시세만 새로 올라왔고, 수급·매크로·공시·포트폴리오는 ${rest} 기준입니다.`;
  el.innerHTML = `<span class="dot ${state}"></span><b>${META.generated.slice(5).replace("-", "/")}</b> 업데이트 · ${ago}${rest ? ` · 수급 등 ${rest}` : ""}`;
  $("#foot-meta").textContent = `업데이트 ${META.generated} (${ago})${rest ? ` · 수급·매크로·공시 ${rest} 기준` : ""} · WICS ${ymd(META.wics_dd)}`;  // 휴대폰은 위 표시가 숨겨져 여기서 본다
}

async function stockDatalist() {
  if ($("#stock-list")) return;
  const map = await stockMap();
  const dl = h("datalist", { id: "stock-list" });
  [...map.values()].sort((a, b) => (b["시가총액"] || 0) - (a["시가총액"] || 0)).forEach((s) => dl.append(h("option", { value: `${s["종목명"]} (${s.code})${s["시장"] === "ETF" ? " · ETF" : ""}` })));
  document.body.append(dl);
}

let routing = 0;
async function route() {
  const token = ++routing;
  const [page, param] = (location.hash.slice(1) || "market").split("/");
  const entry = PAGES.find((p) => p[0] === page) || HIDDEN.find((p) => p[0] === page) || PAGES[0];
  renderSmokeDoor();
  document.querySelectorAll("#nav a").forEach((a) => a.classList.toggle("on", a.dataset.page === entry[0]));
  document.querySelectorAll("#nav .navg").forEach((g) => g.classList.toggle("on", !!g.querySelector(`a[data-page="${entry[0]}"]`)));
  const view = $("#view");
  const scroll = window.scrollY;
  disposeCharts();
  // 차트가 제 너비를 잡도록 페이지 영역을 먼저 화면에 붙이고 그린다
  const fresh = h("div", { style: { minHeight: view.offsetHeight + "px" } });
  view.replaceChildren(fresh);
  try { await entry[2](fresh, param); } catch (e) { console.error(e); fresh.append(h("div", { class: "note" }, "화면을 그리는 중 오류가 났습니다: " + e.message)); }
  if (token !== routing) return;
  fresh.style.minHeight = "";
  charts.forEach((c) => c.resize());
  if (route.keepScroll) window.scrollTo(0, scroll);
  route.keepScroll = true;
  document.title = `${entry[1]} · Market Desk`;
}
window.addEventListener("hashchange", () => { route.keepScroll = false; route(); window.scrollTo(0, 0); });

async function loadMeta() {
  try { const r = await fetch(`data/meta.json?t=${Date.now()}`, { cache: "no-store" }); return r.ok ? await r.json() : null; } catch { return null; }
}
async function boot() {
  buildNav();  // 상단 메뉴 = 묶음 5개 (누르면 하위 페이지)
  META = await loadMeta();
  if (!META) { $("#view").innerHTML = '<div class="note">데이터를 불러오지 못했습니다.</div>'; return; }
  await renderTicker();
  route.keepScroll = false;
  await route();
  stockDatalist();
  // 1분마다 새 데이터가 올라왔는지 확인 → 있으면 다시 그린다
  setInterval(async () => {
    renderUpdated();
    if (smokeLeft() > 0) return;  // 흡연장 — 3분 동안 새 데이터를 화면에 띄우지 않는다 (끝나면 smokeEnded 가 반영)
    const m = await loadMeta();
    if (m && m.generated !== META.generated) {
      if (m.krx_dd !== META.krx_dd) for (const k of Object.keys(chartCache)) delete chartCache[k];  // 차트는 KRX 기준일이 바뀔 때만
      META = m;
      for (const k of Object.keys(cache)) delete cache[k];
      await renderTicker();
      await route();
      toast(`새 데이터 반영 (${m.generated})`);
    }
  }, 60000);
}
boot();
