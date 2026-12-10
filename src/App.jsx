import React, { useState, useEffect, useMemo, useRef } from "react";
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend,
  ResponsiveContainer, BarChart, Bar, RadarChart, Radar, PolarGrid,
  PolarAngleAxis, PolarRadiusAxis, Cell,
} from "recharts";
import {
  LayoutDashboard, List, Users, PlusCircle, Upload, Loader2, Download,
  Trash2, Pencil, ChevronLeft, Music4, Save, FileText, PenLine,
  Eraser, RotateCcw, Sparkles, Maximize2, Minimize2,
  Settings, KeyRound, ExternalLink, CloudUpload, ClipboardList,
} from "lucide-react";
import SCORES from "./scores.json";

const SKILL_KEYS = ["리듬", "테크닉", "독보", "표현", "완성도"];
const SKILL_COLORS = ["#d97706", "#0d9488", "#4f46e5", "#e11d48", "#0891b2"];
const LEVELS = ["초급", "중급", "고급"];
const STORAGE_KEY = "lesson_manager_v1";

// local calendar date (toISOString is UTC: before 9 a.m. in Korea it gives yesterday)
const todayLocal = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const emptyEntry = () => ({
  id: crypto.randomUUID(),
  date: todayLocal(),
  academy: "",
  student: "",
  content: "",
  homework: "",
  memo: "",
  skills: null,      // judged by the AI after saving (skillsBy: "ai")
  level: "초급",
  wrist: "",         // wrist-practice tempo: the steady yardstick
  tempos: [],        // [{ song, bpm }] song/book tempos, only when worth noting
});

const SAMPLE = () => {
  const mk = (id, date, academy, student, content, homework, memo, s, level, bpm) => ({
    id, date, academy, student, content, homework, memo,
    skills: { 리듬: s[0], 테크닉: s[1], 독보: s[2], 표현: s[3], 완성도: s[4] },
    level, bpm,
  });
  return [
    mk("s1", "2026-06-05", "온음악학원", "김하늘", "8비트 기본기 / 싱글스트로크 ♩=80", "싱글 ♩=90까지", "그립 경직", [2,2,2,2,2], "초급", 80),
    mk("s2", "2026-06-19", "온음악학원", "김하늘", "8비트 필인 4종 / 싱글 ♩=95", "필인 반복", "손목 이완 좋아짐", [3,2,2,3,2], "초급", 95),
    mk("s3", "2026-07-03", "온음악학원", "김하늘", "16비트 진입 / 패러디들 도입", "패러디들 RLRR", "리듬감 성장", [3,3,3,3,3], "중급", 105),
    mk("s4", "2026-07-17", "온음악학원", "김하늘", "셔플 그루브 / 곡: Rosanna 인트로 분석", "Rosanna 절반 암보", "표현력 눈에 띔", [4,3,3,4,3], "중급", 115),
    mk("s5", "2026-06-12", "리듬스테이션", "박서준", "루디먼트 5종 / 독보 4마디", "더블스트로크 ♩=70", "독보 약함", [3,3,2,2,3], "중급", 90),
    mk("s6", "2026-07-10", "리듬스테이션", "박서준", "재즈 브러시 기초 / 스윙 필", "브러시 원 연습", "표현 성장", [3,4,3,4,3], "중급", 100),
    mk("s7", "2026-06-26", "온음악학원", "이도윤", "메트로놈 4분/8분 전환 / 기본 그루브", "8분 유지 ♩=80", "타이밍 흔들림", [2,2,1,2,2], "초급", 75),
    mk("s8", "2026-07-24", "온음악학원", "이도윤", "8비트 안정화 / 크래시 타이밍", "곡 1절 완주", "많이 안정됨", [3,2,2,3,3], "초급", 90),
  ];
};

/* ---------- storage (localStorage) ---------- */
async function loadData() {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw != null) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return { ok: true, data: parsed };
      return { ok: false, data: [], corrupt: true };
    }
    return { ok: true, data: [] }; // no data yet
  } catch (e) {
    return { ok: false, data: [], corrupt: true };
  }
}
async function saveData(list) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
    return true;
  } catch (e) { console.error("저장 실패", e); return false; }
}

/* ---------- IndexedDB: note images and the unsaved-form draft ---------- */
// localStorage holds only ~5MB, so pictures and drafts live here instead.
let idbPromise = null;
function idb() {
  if (!idbPromise) idbPromise = new Promise((res, rej) => {
    const r = indexedDB.open("lesson_log", 1);
    r.onupgradeneeded = () => { r.result.createObjectStore("notes"); r.result.createObjectStore("misc"); };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return idbPromise;
}
async function idbDo(store, mode, fn) {
  try {
    const db = await idb();
    return await new Promise((res, rej) => {
      const tx = db.transaction(store, mode);
      const req = fn(tx.objectStore(store));
      tx.oncomplete = () => res(req && req.result);
      tx.onerror = () => rej(tx.error);
    });
  } catch (e) { console.error("IndexedDB", e); return undefined; }
}
const idbGet = (store, key) => idbDo(store, "readonly", s => s.get(key));
const idbPut = (store, key, val) => idbDo(store, "readwrite", s => s.put(val, key));
const idbDel = (store, key) => idbDo(store, "readwrite", s => s.delete(key));
const idbAll = (store) => idbDo(store, "readonly", s => s.getAll());

const loadImg = (src) => new Promise((res, rej) => {
  const i = new Image(); i.onload = () => res(i); i.onerror = rej; i.src = src;
});
// Shrinks a note for keeping: handwriting -> pure black/white PNG (compresses to a few
// dozen KB), photo -> small grayscale JPEG.
async function compressNote(src, kind) {
  const img = await loadImg(src);
  const w = Math.min(kind === "draw" ? 760 : 1000, img.width);
  const h = Math.round(img.height * (w / img.width));
  const c = document.createElement("canvas"); c.width = w; c.height = h;
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  const d = ctx.getImageData(0, 0, w, h); const p = d.data;
  for (let i = 0; i < p.length; i += 4) {
    const g = p[i] * 0.3 + p[i + 1] * 0.59 + p[i + 2] * 0.11;
    const v = kind === "draw" ? (g < 190 ? 0 : 255) : g;
    p[i] = p[i + 1] = p[i + 2] = v;
  }
  ctx.putImageData(d, 0, 0);
  return kind === "draw" ? c.toDataURL("image/png") : c.toDataURL("image/jpeg", 0.6);
}
const blobToDataUrl = (blob) => new Promise((res, rej) => {
  const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(blob);
});

// Notes ride inside Drive backups as extra entries (no date/student, so the PC tools skip them).
const NOTE_PREFIX = "__note__";
const isMetaEntry = (x) => x && typeof x.id === "string" && x.id.startsWith("__");
async function withNotes(lessons) {
  const used = new Set(lessons.map(l => l.noteId).filter(Boolean));
  if (!used.size) return [];
  const all = (await idbAll("notes")) || [];
  return all.filter(n => n && used.has(n.id))
    .map(n => ({ id: NOTE_PREFIX + n.id, kind: "note", noteId: n.id, at: n.at, data: n.data }));
}
const DRAFT_KEY = "form_draft";

/* ---------- Anthropic API (direct from browser, user-supplied key) ---------- */
const API_KEY_STORAGE = "lesson_api_key";
const API_MODEL_STORAGE = "lesson_api_model";
const DEFAULT_MODEL = "claude-sonnet-5";

function getApiKey() {
  try { return localStorage.getItem(API_KEY_STORAGE) || ""; } catch { return ""; }
}
function getModel() {
  try { return localStorage.getItem(API_MODEL_STORAGE) || DEFAULT_MODEL; } catch { return DEFAULT_MODEL; }
}

async function callAnthropic(messages, maxTokens) {
  const key = getApiKey();
  if (!key) {
    const e = new Error("NO_API_KEY");
    e.code = "NO_API_KEY";
    throw e;
  }
  if (!navigator.onLine) throw aiError("OFFLINE");
  let resp;
  try {
    resp = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-api-key": key,
        "anthropic-version": "2023-06-01",
        "anthropic-dangerous-direct-browser-access": "true",
      },
      body: JSON.stringify({ model: getModel(), max_tokens: maxTokens, messages }),
    });
  } catch {
    // no answer at all: the connection dropped (or a wifi login page is in the way)
    throw aiError(navigator.onLine ? "NETWORK" : "OFFLINE");
  }
  if (!resp.ok) {
    const t = await resp.text();
    let type = "", msg = "";
    try { const j = JSON.parse(t); type = j?.error?.type || ""; msg = j?.error?.message || ""; } catch {}
    const code =
      resp.status === 401 || type === "authentication_error" ? "BAD_KEY"
      : resp.status === 403 || type === "permission_error" ? "BAD_KEY"
      : /credit balance|billing|purchase credits/i.test(msg) ? "NO_CREDIT"
      : resp.status === 404 || type === "not_found_error" ? "BAD_MODEL"
      : resp.status === 429 || type === "rate_limit_error" ? "RATE"
      : resp.status === 529 || type === "overloaded_error" ? "BUSY"
      : resp.status >= 500 ? "SERVER"
      : resp.status === 413 || type === "request_too_large" ? "TOO_LARGE"
      : "API";
    throw aiError(code, `HTTP ${resp.status} ${msg}`.trim());
  }
  const data = await resp.json();
  recordUsage(data.usage);
  // the model's own thinking also counts toward max_tokens: a cut-off answer is not valid JSON
  if (data.stop_reason === "max_tokens") throw aiError("TRUNCATED");
  return data;
}

function aiError(code, detail = "") {
  const e = new Error(code + (detail ? ": " + detail : ""));
  e.code = code; e.detail = detail;
  return e;
}
// what went wrong, in words the teacher can act on
function aiErrorText(e, what = "AI 기능") {
  const c = e && e.code;
  const m = {
    NO_API_KEY: "AI를 쓰려면 오른쪽 위 '설정'에서 Anthropic API 키를 먼저 입력하세요.",
    OFFLINE: "인터넷에 연결되어 있지 않습니다. 와이파이나 데이터를 켠 뒤 다시 눌러 주세요. 필기는 그대로 남아 있어요.",
    NETWORK: "AI 서버에 연결하지 못했습니다. 인터넷이 불안정하거나 와이파이 로그인 화면이 막고 있을 수 있어요. 연결을 확인하고 다시 눌러 주세요.",
    BAD_KEY: "API 키가 올바르지 않거나 사용이 중지되었습니다. '설정'에서 키를 다시 확인하세요.",
    NO_CREDIT: "Anthropic 계정의 크레딧(잔액)이 부족합니다. console.anthropic.com 의 결제(Billing) 화면에서 충전한 뒤 다시 시도하세요.",
    BAD_MODEL: "'설정'의 모델 이름을 찾을 수 없습니다. 모델 칸을 비우고 저장하면 기본 모델로 돌아갑니다.",
    RATE: "잠깐 사이에 요청이 너무 많았습니다. 1분쯤 뒤 다시 눌러 주세요.",
    BUSY: "AI 서버가 지금 혼잡합니다. 잠시 뒤 다시 눌러 주세요.",
    SERVER: "AI 서버에 일시적인 문제가 있습니다. 잠시 뒤 다시 눌러 주세요.",
    TOO_LARGE: "보낸 이미지가 너무 큽니다. 필기를 나눠서(다음 학생) 읽거나 사진을 작게 찍어 주세요.",
    TRUNCATED: "AI의 답이 너무 길어 중간에 끊겼습니다. 다시 눌러 주세요. 계속되면 필기를 '다음 학생'으로 나눠 읽어 주세요.",
    PARSE: what + "의 결과를 정리하지 못했습니다(글씨를 알아보기 어려웠을 수 있어요). 다시 눌러 보거나 더 또렷하게 써 주세요.",
  }[c];
  return m || `${what}에 실패했습니다.${e?.detail ? " (" + e.detail.slice(0, 120) + ")" : ""} 잠시 뒤 다시 시도하세요.`;
}

/* ---------- API usage counted on this device (the API has no balance lookup) ---------- */
const USAGE_STORAGE = "lesson_api_usage";
function loadUsage() { try { return JSON.parse(localStorage.getItem(USAGE_STORAGE) || "{}"); } catch { return {}; } }
// US$ per million tokens [input, output]; the app sends no cached prompts
const PRICES = { "claude-haiku-5-5": [0.1, 0.5], "claude-sonnet-5": [2, 10], "claude-sonnet-5-5": [2, 10],
  "claude-opus-5": [5, 25], "claude-opus-5-5": [4, 20] };
const priceOf = (model) => PRICES[model] || PRICES[DEFAULT_MODEL];
const costOf = (u, model) => {
  const [pi, po] = priceOf(model);
  const input = (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) * 1.25 + (u.cache_read_input_tokens || 0) * 0.1;
  return (input * pi + (u.output_tokens || 0) * po) / 1e6;
};
// balance the teacher read in the console, minus what this device has spent since
const CREDIT_STORAGE = "lesson_api_credit";
function loadCredit() { try { return JSON.parse(localStorage.getItem(CREDIT_STORAGE) || "null"); } catch { return null; } }
function setCreditBase(amount) {
  localStorage.setItem(CREDIT_STORAGE, JSON.stringify({ base: amount, at: new Date().toISOString(), spent: 0 }));
}
const creditLeft = (c = loadCredit()) => c ? c.base - c.spent : null;
const usd = (n) => `$${n < 0.1 ? n.toFixed(3) : n.toFixed(2)}`;
function recordUsage(u, model = getModel()) {
  if (!u) return;
  try {
    const all = loadUsage(), mo = todayLocal().slice(0, 7);
    const cur = all[mo] || { calls: 0, input: 0, output: 0, cost: 0 };
    const cost = costOf(u, model);
    cur.calls++;
    cur.input += (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0);
    cur.output += u.output_tokens || 0;
    cur.cost = (cur.cost || 0) + cost;
    all[mo] = cur;
    localStorage.setItem(USAGE_STORAGE, JSON.stringify(all));
    const c = loadCredit();
    if (c) { c.spent += cost; localStorage.setItem(CREDIT_STORAGE, JSON.stringify(c)); }
  } catch {}
}

/* ---------- who scores the skill indicators: the PC (free) or the app (API credit) ---------- */
const ASSESS_MODE_STORAGE = "lesson_assess_mode";
const getAssessMode = () => { try { return localStorage.getItem(ASSESS_MODE_STORAGE) || "pc"; } catch { return "pc"; } };
// rough cost of re-scoring lessons with the API (input history + thinking + answer per call of 10)
function estimateAssessCost(lessons, ids) {
  const groups = {};
  lessons.filter(l => ids.has(l.id) && l.student).forEach(l => { (groups[`${l.academy}||${l.student}`] ||= []).push(l); });
  const [pi, po] = priceOf(getModel());
  let cost = 0;
  Object.values(groups).forEach(g => {
    const hist = lessons.filter(l => l.student === g[0].student && l.academy === g[0].academy).length;
    const calls = Math.ceil(g.length / 10);
    cost += calls * ((1500 + hist * 180) * pi + (2500 + 10 * 150) * po) / 1e6;
  });
  return cost;
}

/* ---------- recognition hints: what this teacher's own records say ---------- */
// The model does not learn from use, so each read is sent the teacher's student names,
// frequent terms, and past corrections (AI reading -> what the teacher saved).
const CORRECTIONS_STORAGE = "lesson_ocr_corrections";
const CORRECTION_FIELDS = ["student", "academy", "content", "homework", "memo"];

function loadCorrections() {
  try { const a = JSON.parse(lsGet(CORRECTIONS_STORAGE) || "[]"); return Array.isArray(a) ? a : []; } catch { return []; }
}

// smallest differing word span between what the AI read and what was saved
function diffSpan(a, b) {
  const x = String(a || "").trim().split(/\s+/).filter(Boolean);
  const y = String(b || "").trim().split(/\s+/).filter(Boolean);
  if (!x.length || !y.length) return null;
  let i = 0;
  while (i < x.length && i < y.length && x[i] === y[i]) i++;
  let j = 0;
  while (j < x.length - i && j < y.length - i && x[x.length - 1 - j] === y[y.length - 1 - j]) j++;
  const from = x.slice(i, x.length - j).join(" "), to = y.slice(i, y.length - j).join(" ");
  if (!from || !to || from === to) return null;
  // whole-field rewrites are edits, not misreadings
  if (from.length > 30 || to.length > 30) return null;
  return { from, to };
}

// record AI-read vs saved differences; returns the updated list (most recent first, capped)
function recordCorrections(pairs) {
  if (!pairs.length) return loadCorrections();
  const list = loadCorrections();
  pairs.forEach(p => {
    const hit = list.find(c => c.from === p.from && c.to === p.to);
    if (hit) { hit.count = (hit.count || 1) + 1; hit.at = new Date().toISOString(); }
    else list.push({ ...p, count: 1, at: new Date().toISOString() });
  });
  const kept = list.sort((a, b) => (b.at || "").localeCompare(a.at || "")).slice(0, 80);
  lsSet(CORRECTIONS_STORAGE, JSON.stringify(kept));
  return kept;
}

// Corrections travel inside backups as one extra entry in the lesson array. That keeps
// every backup a plain array (old app versions, the Drive script and the PC tools accept
// it unchanged; the PC tools skip it because it has no date or student).
const OCR_ENTRY_ID = "__ocr_corrections__";
const isOcrEntry = (x) => x && x.id === OCR_ENTRY_ID;
function withCorrections(lessons) {
  const corrections = loadCorrections();
  return corrections.length
    ? [...lessons, { id: OCR_ENTRY_ID, kind: "ocr_corrections", updatedAt: new Date().toISOString(), corrections }]
    : lessons;
}
// union with what is already remembered (same from→to keeps the higher count); returns how many were new
function mergeCorrections(incoming) {
  const list = loadCorrections();
  let added = 0;
  (Array.isArray(incoming) ? incoming : []).forEach(c => {
    if (!c || !c.from || !c.to) return;
    const hit = list.find(x => x.from === c.from && x.to === c.to);
    if (hit) {
      hit.count = Math.max(hit.count || 1, c.count || 1);
      if ((c.at || "") > (hit.at || "")) hit.at = c.at;
    } else { list.push({ field: c.field, from: c.from, to: c.to, count: c.count || 1, at: c.at || "" }); added++; }
  });
  lsSet(CORRECTIONS_STORAGE, JSON.stringify(list.sort((a, b) => (b.at || "").localeCompare(a.at || "")).slice(0, 80)));
  return added;
}

// fingerprint of what a score was made from (same fields as needsAssess; same function on the PC)
function scoreHash(l) {
  const s = [l.date, l.content, l.homework, l.memo, l.wrist].map(v => String(v ?? "")).join("\u0001")
    + "\u0001" + JSON.stringify(l.tempos || []);
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  return h.toString(36);
}
// skill scores made elsewhere (the PC, another device) are taken over for lessons this device
// already has; only the scores move, never what the lesson says
function mergeScores(local, incoming) {
  const byId = new Map(incoming.filter(a => a && a.id && a.skillsBy === "ai" && a.ai).map(a => [a.id, a]));
  let n = 0;
  const next = local.map(l => {
    const r = byId.get(l.id);
    if (!r) return l;
    // made from this exact lesson text: take it unless ours is newer and not waiting
    const fits = r.ai.hash ? r.ai.hash === scoreHash(l) : !l.skillsPending;
    if (!fits) return l;
    if (!l.skillsPending && l.skillsBy === "ai" && l.ai?.at && l.ai.at >= (r.ai.at || "")) return l;
    n++;
    const { skillsPending, skillsTries, ...rest } = l;
    return { ...rest, skills: r.skills, skillsBy: "ai", ai: r.ai };
  });
  return { next, n };
}

function restoreMessage(r) {
  const parts = [];
  if (r.lessons) parts.push(`기록 ${r.lessons}개`);
  if (r.scores) parts.push(`실력 지표 ${r.scores}개`);
  if (r.corrections) parts.push(`필기 인식 수정 ${r.corrections}개`);
  return parts.length ? `${parts.join(", ")}를 복원했습니다.` : "새로 추가된 기록이 없습니다 (이미 있는 기록).";
}

function correctionsFor(original, saved) {
  return CORRECTION_FIELDS.flatMap(f => {
    if (!original || !original[f]) return [];
    const d = f === "student" || f === "academy"
      ? (String(original[f]).trim() !== String(saved[f] || "").trim() && String(saved[f] || "").trim()
          ? { from: String(original[f]).trim(), to: String(saved[f]).trim() } : null)
      : diffSpan(original[f], saved[f]);
    return d ? [{ field: f, ...d }] : [];
  });
}

function buildHints(lessons, academy = "") {
  const byName = {};
  lessons.forEach(l => {
    const n = (l.student || "").trim();
    if (!n) return;
    (byName[n] ||= { n: 0, academies: new Set(), last: "" });
    byName[n].n++;
    if (l.academy) byName[n].academies.add(l.academy);
    if (l.date > byName[n].last) byName[n].last = l.date;
  });
  const students = Object.entries(byName)
    .sort((a, b) => b[1].last.localeCompare(a[1].last))
    .slice(0, 150)
    .map(([n, v]) => v.academies.size ? `${n}(${[...v.academies].join("/")})` : n);
  const academies = [...new Set(lessons.map(l => l.academy).filter(Boolean))];
  // recurring phrases from what was actually written in lessons
  const freq = {};
  lessons.forEach(l => [l.content, l.homework].forEach(t =>
    String(t || "").split(/[\/,·\n]|\s{2,}/).map(s => s.trim()).filter(s => s.length >= 2 && s.length <= 24)
      .forEach(s => { freq[s] = (freq[s] || 0) + 1; })));
  const terms = Object.entries(freq).filter(([, c]) => c >= 2).sort((a, b) => b[1] - a[1]).slice(0, 60).map(([s]) => s);
  const corrections = loadCorrections().sort((a, b) => (b.count || 1) - (a.count || 1)).slice(0, 40);
  // the class being written up: its students are the likeliest names on the page
  const roster = academy ? [...new Set(lessons.filter(l => l.academy === academy).map(l => l.student).filter(Boolean))] : [];
  return { students, academies, terms, corrections, academy, roster };
}

function hintsText(h) {
  if (!h) return "";
  const parts = [];
  if (h.roster && h.roster.length) parts.push(`- 이번 레슨 학원: ${h.academy}. 이 학원 학생: ${h.roster.join(", ")}
  이름은 먼저 이 명단에서 찾으세요.`);
  if (h.students.length) parts.push(`- 이 강사의 학생(학원): ${h.students.join(", ")}\n  노트의 이름이 이 중 하나와 비슷하게 보이면 목록의 표기를 그대로 쓰세요. 처음 오는 학생일 수도 있으니, 확실히 다르면 억지로 맞추지 마세요.`);
  if (h.academies.length) parts.push(`- 학원 이름: ${h.academies.join(", ")}`);
  if (h.terms.length) parts.push(`- 이 강사가 자주 쓰는 용어·곡·과제 표현: ${h.terms.join(" | ")}\n  흘려 쓴 글씨가 이 표현과 비슷하면 이 표기를 우선하세요.`);
  if (h.corrections.length) parts.push(`- 예전에 잘못 읽었다가 강사가 고친 표현 (잘못 읽은 것 → 올바른 것):\n` +
    h.corrections.map(c => `  "${c.from}" → "${c.to}"`).join("\n") + `\n  같은 글씨가 보이면 오른쪽처럼 읽으세요.`);
  return parts.length ? `\n\n참고 정보 (이 강사의 지난 기록에서 모은 것):\n${parts.join("\n")}` : "";
}

/* ---------- tempo: wrist practice is the yardstick, song tempos are kept per song ---------- */
// wrist practice tempo written in a note, e.g. "손목 훈련 Tempo 105→115 / ..." -> 115
function wristFromText(t) {
  const s = String(t || "");
  const i = s.search(/손목\s*(훈련|연습)|hand\s*training/i);
  if (i < 0) return null;
  const seg = s.slice(i).split(/\s*[\/,·\n]\s*|\.\s/)[0]
    .replace(/\(([^)]*)\)/g, (m, x) => (/tempo|템포/i.test(x) ? ` ${x} ` : " ")); // keep "(Tempo 114)", drop "(16Beat)"
  const nums = (seg.match(/\d{2,3}/g) || []).map(Number).filter(n => n >= 40 && n <= 240);
  return nums.length ? Math.max(...nums) : null;
}
// teacher's entry first, then what the AI found, then the note text itself
const wristOf = (e) => Number(e.wrist) || Number(e.ai?.wrist) || wristFromText(e.content) || null;
// "손목 ♩=115 · 붉은 노을 ♩=80" (falls back to the old mixed tempo field)
const tempoText = (e) => {
  const w = wristOf(e);
  const parts = [w ? `손목 ♩=${w}` : "", ...songTemposOf(e).filter(t => t.bpm).map(t => `${t.song} ♩=${t.bpm}`)].filter(Boolean);
  return parts.length ? parts.join(" · ") : (e.bpm ? `♩=${e.bpm}` : "");
};
const songTemposOf = (e) => {
  const own = (e.tempos || []).filter(t => t.song && Number(t.bpm));
  return own.length ? own.map(t => ({ song: t.song, bpm: Number(t.bpm), section: t.section || "" }))
    : (e.ai?.songs || []).filter(t => t.song);
};

/* ---------- score notes (analysed from the score PDFs on the PC) ---------- */
const normTitle = (s) => String(s || "").toLowerCase().replace(/\(.*?\)|\[.*?\]/g, "").replace(/[^0-9a-z가-힣]/g, "");
const SCORE_KEYS = SCORES.map(s => ({ s, k: normTitle(s.title) })).filter(x => x.k.length >= 2);
// scores whose title appears in the text (or equals a song name)
function scoresIn(text) {
  const t = normTitle(text);
  if (!t) return [];
  const hits = SCORE_KEYS.filter(x => t.includes(x.k) || (x.k.includes(t) && t.length >= 3));
  // two arrangements of one song: prefer the artist that is mentioned
  const lowered = String(text).toLowerCase();
  const byArtist = hits.filter(x => x.s.artist && lowered.includes(x.s.artist.toLowerCase()));
  const pick = hits.filter(x => !hits.some(y => y !== x && normTitle(y.s.title) === normTitle(x.s.title)) || byArtist.includes(x) || !byArtist.length);
  return [...new Map(pick.map(x => [x.s.title + x.s.artist, x.s])).values()];
}
const scoreLine = (s) => `${s.title}${s.artist ? " - " + s.artist : ""} (${[s.tempo, s.level].filter(Boolean).join(", ")})`;

const cleanTempos = (arr) => (Array.isArray(arr) ? arr : [])
  .filter(t => t && t.song && Number(t.bpm)).map(t => ({ song: String(t.song).trim(), bpm: Number(t.bpm) }));
// a lesson is (re)scored when it is new or what it says has changed
const needsAssess = (old, e) => !old || !old.skills || old.skillsPending ||
  ["content", "homework", "memo", "wrist", "date"].some(k => String(old[k] ?? "") !== String(e[k] ?? "")) ||
  JSON.stringify(old.tempos || []) !== JSON.stringify(e.tempos || []);

/* ---------- skill scores: judged by the AI from the lesson history ---------- */
const SKILL_RUBRIC = `실력 지표 5가지(각 1~5점)의 기준:
- 리듬: 다루는 리듬의 난이도(8비트 기초 1~2 → 8비트 변형·필인 3 → 16비트·셔플 4 → 변박·복합 리듬 5)와 박자 안정성
- 테크닉: 손목 연습 템포가 핵심 지표(♩=60~80 → 1~2, 90~105 → 3, 110~125 → 4, 130 이상 → 5)에 스트로크 종류(Down·Up·Tap·Full, 모울러), 루디먼트, 통증·경직 여부를 반영
- 독보: 악보 읽기 수준(기초 리듬 읽기 1~2, Benny Greb 등 교재 리딩·곡 리딩 3, 메트로놈 없이 리딩·새 악보 초견 4~5)
- 표현: 다이내믹·악센트·필인 처리·곡의 분위기 표현
- 완성도: 곡 진도(구간을 몇 개 마쳤는지, 전곡 완주 여부)와 원곡 템포 대비 연습 템포
처음 온 학생(OT, 드럼 구조 설명 단계)은 대부분 1~2점입니다. 한 번의 레슨으로 점수가 크게 뛰지 않게, 같은 학생의 앞선 점수에서 0~1점 안에서만 움직이세요(기록에 뚜렷한 근거가 있을 때만 바꾸기). 근거가 없는 항목은 앞선 점수를 그대로 두세요.`;

// returns [{ id, skills, wrist, songs: [{song, section, bpm}], reason }] for the target lessons
async function assessLessons(history, targetIds) {
  const want = new Set(targetIds);
  const lines = history.map(e => {
    const prev = e.skillsBy === "ai" && !want.has(e.id)
      ? ` | 앞선 점수: ${SKILL_KEYS.map(k => `${k}${e.skills?.[k] ?? "-"}`).join(" ")}` : "";
    const own = [e.wrist ? `손목 템포(강사 입력) ${e.wrist}` : "",
      ...(e.tempos || []).filter(t => t.song).map(t => `${t.song} 템포(강사 입력) ${t.bpm}`)].filter(Boolean).join(", ");
    return `${want.has(e.id) ? "[평가]" : "[참고]"} id=${e.id} | ${e.date} | 내용: ${e.content || "-"}` +
      (e.homework ? ` | 과제: ${e.homework}` : "") + (e.memo ? ` | 메모: ${e.memo}` : "") + (own ? ` | ${own}` : "") + prev;
  }).join("\n");
  const scores = scoresIn(history.map(e => e.content).join(" "));
  const prompt = `드럼 강사의 한 학생 레슨 기록입니다(오래된 순). "[평가]" 표시된 레슨마다 그 시점의 실력을 매기고, 기록에서 템포를 정리하세요.

${SKILL_RUBRIC}

템포 정리:
- wrist: 그 레슨의 손목 연습(손목 훈련) 템포. 여러 개면 도달한 가장 높은 값(예: 105→115 → 115). 손목 연습을 안 했으면 null.
- songs: 손목 연습이 아닌 곡·교재 연습 템포와 진도. [{"song": 곡 또는 교재 이름(악보 목록에 있으면 그 표기), "section": 연습한 구간(예: "Intro~V", "8page"), 없으면 "", "bpm": 숫자 또는 null}]. 곡을 다루지 않았으면 [].
- reason: 점수 판단 근거를 한 문장(40자 안팎)으로.
${scores.length ? `\n이 학생이 연습한 곡의 악보 정보: ${scores.map(scoreLine).join("; ")}\n` : ""}
기록:
${lines}

JSON 배열만 출력하세요(설명·마크다운 금지). "[평가]" 레슨마다 객체 하나:
{"id": "...", "skills": {"리듬":n,"테크닉":n,"독보":n,"표현":n,"완성도":n}, "wrist": 숫자 또는 null, "songs": [...], "reason": "..."}`;
  const data = await callAnthropic([{ role: "user", content: prompt }], 16000);
  const text = data.content.filter(c => c.type === "text").map(c => c.text).join("\n")
    .replace(/```json/g, "").replace(/```/g, "").trim();
  let arr;
  try { arr = JSON.parse(text.slice(text.indexOf("["), text.lastIndexOf("]") + 1)); }
  catch { throw aiError("PARSE"); }
  const c5 = (n) => { const v = Math.round(Number(n)); return v >= 1 && v <= 5 ? v : 3; };
  return arr.filter(a => a && want.has(a.id)).map(a => ({
    id: a.id,
    skills: Object.fromEntries(SKILL_KEYS.map(k => [k, c5(a.skills?.[k])])),
    wrist: Number(a.wrist) || null,
    songs: Array.isArray(a.songs) ? a.songs.filter(s => s && s.song)
      .map(s => ({ song: String(s.song), section: String(s.section || ""), bpm: Number(s.bpm) || null })) : [],
    reason: String(a.reason || ""),
  }));
}

// src is either a File, or { base64, mediaType } (from the drawing canvas)
async function parseImage(src, hints, single = false) {
  let base64, mediaType;
  if (src && src.base64) {
    base64 = src.base64; mediaType = src.mediaType || "image/png";
  } else {
    mediaType = src.type;
    base64 = await new Promise((res, rej) => {
      const r = new FileReader();
      r.onload = () => res(r.result.split(",")[1]);
      r.onerror = () => rej(new Error("read fail"));
      r.readAsDataURL(src);
    });
  }
  const data = await callAnthropic([{
    role: "user",
    content: [
      { type: "image", source: { type: "base64", media_type: mediaType, data: base64 } },
      { type: "text", text: `당신은 드럼 레슨 노트를 정리하는 도우미입니다. ${single
        ? "이 이미지는 학생 한 명의 레슨 기록입니다(강사가 학생별로 잘라서 보냈습니다). 객체 하나짜리 배열로 답하세요. 맨 위의 이름이 학생 이름입니다."
        : "이미지에는 여러 학생의 레슨 기록이 함께 적혀 있을 수 있습니다. 학생(또는 날짜)별로 구분해서, 각 기록을 하나의 객체로 만들어 배열(JSON array)로 답하세요. 학생이 한 명이면 객체 하나짜리 배열로 답하세요."} 설명, 마크다운, 코드블록 금지. 오직 JSON 배열만 출력하세요.
각 객체 형식:
{
"date": "YYYY-MM-DD 형식, 노트에 없으면 빈 문자열",
"academy": "학원명, 없으면 빈 문자열",
"student": "학생 이름, 없으면 빈 문자열",
"content": "레슨에서 다룬 내용을 노트에 적힌 그대로 빠짐없이 옮겨 적기",
"homework": "다음 과제 또는 목표를 적힌 그대로",
"memo": "특이사항/코멘트를 적힌 그대로",
"level": "초급 또는 중급 또는 고급 중 하나",
"wrist": 손목 연습(손목 훈련) 템포 숫자. 여러 개면 도달한 가장 높은 값, 없으면 null,
"tempos": [{"song": "곡 또는 교재 이름", "bpm": 숫자}] — 손목 연습이 아닌 곡·교재 연습 템포가 적혀 있을 때만, 없으면 []
}
중요: 이 기록은 다음 레슨 때 무엇을 했는지 정확히 다시 보기 위한 것입니다. 요약하거나 줄이지 마세요. 노트에 적힌 곡명, 섹션(Intro/Verse/Chorus 등), 마디 번호, 템포와 템포 변화(예: 90→100), 교재 이름·페이지·패턴 번호, 연습 방법, 지적·교정한 점, 화살표나 괄호로 적은 보충 설명까지 모두 옮겨 적으세요. 항목이 여러 개면 " / "로 구분하고, 노트의 순서를 지키세요. 읽기 어려운 글자는 문맥상 가장 그럴듯한 단어로 쓰되 없는 내용을 지어내지 마세요.
여러 학생이 같은 학원/날짜를 공유하면 각 객체에 같은 값을 넣으세요.${hintsText(hints)}` },
    ],
  }], 12000);
  const text = data.content.filter(c => c.type === "text").map(c => c.text).join("\n")
    .replace(/```json/g, "").replace(/```/g, "").trim();
  let parsed;
  try { parsed = JSON.parse(text.slice(text.indexOf("["), text.lastIndexOf("]") + 1) || text); }
  catch { throw aiError("PARSE"); }
  return Array.isArray(parsed) ? parsed : [parsed];
}

/* ---------- Google Drive auto-backup (via the user's own Apps Script web app) ---------- */
const DRIVE_URL_STORAGE = "lesson_drive_url";
const DRIVE_KEY_STORAGE = "lesson_drive_key";
const DRIVE_LAST_STORAGE = "lesson_drive_last";
const DRIVE_PENDING_STORAGE = "lesson_drive_pending";

const lsGet = (k) => { try { return localStorage.getItem(k) || ""; } catch { return ""; } };
const lsSet = (k, v) => { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch {} };
const getDriveConfig = () => ({ url: lsGet(DRIVE_URL_STORAGE), key: lsGet(DRIVE_KEY_STORAGE) });
function readDriveLast() {
  try { return JSON.parse(lsGet(DRIVE_LAST_STORAGE) || "null"); } catch { return null; }
}

// POSTs the whole lesson list; the Apps Script saves it into the user's Drive.
// text/plain keeps it a simple request (Apps Script cannot answer CORS preflights).
async function uploadToDrive(lessons) {
  const { url, key } = getDriveConfig();
  if (!url || !key) return null;
  const at = new Date().toISOString();
  const body = JSON.stringify({ key, lessons: [...withCorrections(lessons), ...(await withNotes(lessons))] });
  const headers = { "content-type": "text/plain;charset=utf-8" };
  let result, resp = null;
  try {
    resp = await fetch(url, { method: "POST", headers, body });
  } catch {
    // no readable reply: offline, or the browser hid it (CORS). Only the latter is worth a blind resend.
    if (!navigator.onLine) result = { at, ok: false, error: "인터넷에 연결되어 있지 않습니다" };
    else {
      try {
        await fetch(url, { method: "POST", mode: "no-cors", headers, body });
        result = { at, ok: true, unconfirmed: true, count: lessons.length };
      } catch {
        result = { at, ok: false, error: "네트워크에 연결할 수 없습니다" };
      }
    }
  }
  if (resp) {
    let data = null;
    try { data = await resp.json(); } catch {}
    result = !data ? { at, ok: false, error: `웹 앱 URL의 응답이 올바르지 않습니다 (HTTP ${resp.status})` }
      : data.ok ? { at, ok: true, count: data.count }
      : { at, ok: false, error: data.error === "unauthorized" ? "연동 키가 맞지 않습니다" : (data.error || "드라이브 응답 오류") };
  }
  lsSet(DRIVE_LAST_STORAGE, JSON.stringify(result));
  lsSet(DRIVE_PENDING_STORAGE, result.ok ? "" : "1");
  return result;
}

// "#connect=<base64url JSON {u, k}>" links are produced by the PC setup script
function parseConnect(text) {
  const m = String(text || "").match(/#connect=([\w-]+)/);
  if (!m) return null;
  try {
    const b64 = m[1].replace(/-/g, "+").replace(/_/g, "/");
    const obj = JSON.parse(atob(b64 + "===".slice((b64.length + 3) % 4)));
    return obj && obj.u && obj.k ? obj : null;
  } catch { return null; }
}
const readConnectLink = () => (/^#connect=[\w-]+$/.test(location.hash) ? parseConnect(location.hash) : null);

/* ---------- small ui bits ---------- */
const card = "bg-white rounded-2xl border border-slate-200 shadow-sm";

function StatCard({ label, value, sub }) {
  return (
    <div className={card + " p-5"}>
      <div className="text-slate-500 text-sm">{label}</div>
      <div className="mt-1 text-3xl font-bold text-slate-800 tabular-nums">{value}</div>
      {sub && <div className="text-xs text-slate-400 mt-1">{sub}</div>}
    </div>
  );
}

/* ---------- updates: the home-screen app can keep an old copy; check the live page ---------- */
const BUILD_ID = typeof __BUILD_ID__ === "string" ? __BUILD_ID__ : "dev";
async function liveBuildId() {
  try {
    const html = await fetch(`${location.pathname}?check=${Date.now()}`, { cache: "no-store" }).then(r => r.text());
    return (html.match(/name="app-build" content="([^"]+)"/) || [])[1] || null;
  } catch { return null; }
}
// load the newer page under a fresh address so no cache can hand back the old one
const loadBuild = (id) => location.replace(`${location.pathname}?v=${encodeURIComponent(id)}`);

export default function App() {
  const [lessons, setLessons] = useState([]);
  const [ready, setReady] = useState(false);
  const [tab, setTab] = useState("prep");
  const [selStudent, setSelStudent] = useState(null);
  const [editing, setEditing] = useState(null); // entry being added/edited
  const [flt, setFlt] = useState({ academy: "", student: "" });
  const [saveState, setSaveState] = useState("idle"); // idle | saving | saved | error
  const [loadWarn, setLoadWarn] = useState(false);
  const [driveLast, setDriveLast] = useState(readDriveLast);
  const driveTimer = useRef(null);
  const fileRef = useRef(null);

  const backupToDrive = async (list) => {
    clearTimeout(driveTimer.current);
    const r = await uploadToDrive(list);
    if (r) setDriveLast(r);
    return r;
  };
  // debounce bursts of edits into one upload; the pending flag retries on the next app open
  const scheduleDrive = (list) => {
    if (!getDriveConfig().url) return;
    lsSet(DRIVE_PENDING_STORAGE, "1");
    clearTimeout(driveTimer.current);
    driveTimer.current = setTimeout(() => backupToDrive(list), 3000);
  };

  useEffect(() => {
    loadData().then(async res => {
      setLessons(res.data);
      if (res.corrupt) setLoadWarn(true);
      // bring back a lesson that was being written when the app was closed or reloaded
      const d = await idbGet("misc", DRAFT_KEY);
      const fresh = d && Date.now() - (d.at || 0) < 3 * 24 * 3600 * 1000;
      if (fresh && d.tab === "batch" && Array.isArray(d.batch) && d.batch.length) {
        setBatch(d.batch); setNote(d.note || null); setTab("batch"); setRestored(true);
      } else if (fresh && d.tab === "form" && d.editing &&
                 (d.note || d.editing.content || d.editing.student || d.editing.memo)) {
        setEditing(d.editing); setNote(d.note || null); setTab("form"); setRestored(true);
      }
      setReady(true);
      const hasData = res.ok && !res.corrupt && res.data.length > 0;
      const link = readConnectLink();
      if (link) {
        history.replaceState(null, "", location.pathname + location.search);
        // iOS keeps separate storage for Safari and a home-screen web app; links always open in Safari
        const standalone = navigator.standalone === true || matchMedia("(display-mode: standalone)").matches;
        const hint = standalone ? "" :
          "\n\n※ 홈 화면에 추가한 앱으로 레슨을 기록한다면 사파리와 앱은 기록이 따로 저장됩니다. " +
          "이 링크를 복사해 앱의 [설정 → 구글 드라이브 자동 백업 → 웹 앱 URL] 칸에 붙여넣으세요.";
        if (confirm("구글 드라이브 자동 백업을 연결할까요?\n이 기기의 레슨 기록이 내 구글 드라이브에 저장됩니다." + hint)) {
          lsSet(DRIVE_URL_STORAGE, link.u);
          lsSet(DRIVE_KEY_STORAGE, link.k);
          if (!hasData) { alert("연결했습니다. 레슨을 저장하면 드라이브에 백업됩니다."); return; }
          backupToDrive(res.data).then(r => r && alert(r.ok
            ? `연결했습니다. 구글 드라이브에 ${r.count}개 기록을 백업했습니다.`
            : `연결은 저장했지만 백업에 실패했습니다: ${r.error}`));
          return;
        }
      }
      // retry only this device's unsent saves. Merely opening the app must never upload:
      // another storage (Safari vs. home-screen app) may hold an older, smaller list.
      if (getDriveConfig().url && hasData && lsGet(DRIVE_PENDING_STORAGE)) backupToDrive(res.data);
    });
  }, []);

  const persist = async (list) => {
    setSaveState("saving");
    const ok = await saveData(list);
    setSaveState(ok ? "saved" : "error");
    if (ok) scheduleDrive(list);
  };
  const commit = (next) => { setLessons(next); persist(next); };

  const students = useMemo(() => {
    const m = {};
    lessons.forEach(l => {
      const key = `${l.academy}||${l.student}`;
      if (!l.student) return;
      if (!m[key]) m[key] = { academy: l.academy, student: l.student, entries: [] };
      m[key].entries.push(l);
    });
    return Object.values(m).map(s => ({
      ...s,
      entries: [...s.entries].sort((a, b) => a.date.localeCompare(b.date)),
      count: s.entries.length,
      level: [...s.entries].sort((a, b) => b.date.localeCompare(a.date))[0]?.level,
    }));
  }, [lessons]);

  const academies = useMemo(
    () => [...new Set(lessons.map(l => l.academy).filter(Boolean))], [lessons]);

  /* ---------- add / edit ---------- */
  const startAdd = () => {
    if (tab === "batch" && batch.length &&
        !confirm("작성 중인 단체 기록이 사라집니다. 새 레슨을 추가할까요?")) return;
    if (tab === "form" && editing && (editing.content || editing.student || noteRef.current) &&
        !confirm("작성 중인 레슨 기록과 필기가 사라집니다. 새 레슨을 추가할까요?")) return;
    setBatch([]); setNote(null); setRestored(false);
    setEditing(emptyEntry()); setTab("form");
  };
  const startEdit = (e) => {
    setNote(null); setRestored(false);
    setEditing({ wrist: "", tempos: [], ...e, skills: e.skills ? { ...e.skills } : null });
    setTab("form");
  };
  const startAddFor = (academy, student) => {
    setBatch([]); setNote(null); setRestored(false);
    setEditing({ ...emptyEntry(), academy, student }); setTab("form");
  };
  // what the AI read for each entry (by id), to learn from the teacher's fixes on save
  const aiRead = useRef({});
  const [correctionCount, setCorrectionCount] = useState(() => loadCorrections().length);
  const learnFrom = (saved) => {
    const pairs = saved.flatMap(s => correctionsFor(aiRead.current[s.id], s));
    saved.forEach(s => { delete aiRead.current[s.id]; });
    if (pairs.length) setCorrectionCount(recordCorrections(pairs).length);
  };
  /* ---------- skill scores: the AI judges them from the lesson history ---------- */
  const lessonsRef = useRef(lessons); lessonsRef.current = lessons;
  const assessing = useRef(false);
  const [assessMsg, setAssessMsg] = useState("");
  // scores the given lessons (default: every lesson waiting for one), student by student
  const runAssess = async (list = lessonsRef.current, ids = null, onProgress) => {
    if (!getApiKey()) return { done: 0, failed: 0 };
    if (!ids && getAssessMode() !== "app") return { done: 0, failed: 0 }; // the PC scores them for free
    if (assessing.current) return { done: 0, failed: 0, busy: true };
    lessonsRef.current = list; // the list just committed is newer than the last render
    const targets = list.filter(l => l.student && (ids ? ids.has(l.id) : l.skillsPending && (l.skillsTries || 0) < 2));
    if (!targets.length) return { done: 0, failed: 0 };
    assessing.current = true;
    const groups = {};
    targets.forEach(t => { (groups[`${t.academy}||${t.student}`] ||= []).push(t.id); });
    let done = 0, failed = 0, n = 0, lastError = null, stop = false;
    for (const [key, tids] of Object.entries(groups)) {
      if (stop) { failed += tids.length; continue; }
      onProgress?.(++n, Object.keys(groups).length);
      const [academy, student] = key.split("||");
      const hist = lessonsRef.current.filter(l => l.student === student && l.academy === academy)
        .sort((a, b) => a.date.localeCompare(b.date));
      // whole history when re-scoring; otherwise the recent lessons around the new ones
      const first = hist.findIndex(h => tids.includes(h.id));
      const ctx = ids ? hist : hist.slice(Math.max(0, first - 8));
      for (let i = 0; i < tids.length; i += 10) {
        const part = tids.slice(i, i + 10);
        try {
          const res = await assessLessons(ctx, part);
          const byId = Object.fromEntries(res.map(r => [r.id, r]));
          const at = new Date().toISOString();
          const next = lessonsRef.current.map(l => {
            const r = byId[l.id];
            if (!r) return l;
            const { skillsPending, ...rest } = l;
            return { ...rest, skills: r.skills, skillsBy: "ai",
              ai: { wrist: r.wrist, songs: r.songs, reason: r.reason, at, hash: scoreHash(l) } };
          });
          lessonsRef.current = next; setLessons(next); await persist(next);
          // later lessons in the same window see the fresh scores as "앞선 점수"
          ctx.forEach((w, j) => { if (byId[w.id]) ctx[j] = next.find(x => x.id === w.id); });
          done += res.length; failed += part.length - res.length;
        } catch (e) {
          failed += part.length; lastError = e;
          // no point trying the other students: the same thing will stop them too
          if (e && ["NO_API_KEY", "OFFLINE", "NETWORK", "BAD_KEY", "NO_CREDIT", "BAD_MODEL"].includes(e.code)) { stop = true; break; }
          // a lesson the AI keeps failing on is not retried on every app start (each try costs credit)
          if (!ids) {
            const next = lessonsRef.current.map(l => part.includes(l.id) ? { ...l, skillsTries: (l.skillsTries || 0) + 1 } : l);
            lessonsRef.current = next; setLessons(next); await persist(next);
          }
        }
      }
    }
    assessing.current = false;
    return { done, failed, error: lastError ? aiErrorText(lastError, "실력 지표 매기기") : "" };
  };
  // lessons saved offline (or before a key was set) are scored the next time the app is open
  useEffect(() => {
    if (!ready) return;
    const t = setTimeout(() => {
      if (getAssessMode() === "app") runAssess();
      else pullScoresFromDrive(); // free: scores the PC made since last time
    }, 4000);
    return () => clearTimeout(t);
  }, [ready]);

  const [newBuild, setNewBuild] = useState(null);
  useEffect(() => {
    if (!ready || BUILD_ID === "dev") return;
    const check = async (onOpen) => {
      const live = await liveBuildId();
      if (!live || live === BUILD_ID) return;
      // on opening, nothing is being written yet: switch right away (once per version)
      if (onOpen && sessionStorage.getItem("tried_build") !== live) { sessionStorage.setItem("tried_build", live); loadBuild(live); }
      else setNewBuild(live);
    };
    check(true);
    const onVis = () => { if (document.visibilityState === "visible") check(false); };
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, [ready]);

  const savingRef = useRef(false);
  const saveEntry = async () => {
    if (!editing.student.trim()) { alert("학생 이름을 입력하세요."); return; }
    if (!editing.date) { alert("날짜를 입력하세요."); return; }
    if (savingRef.current) return;
    savingRef.current = true;
    const noteId = await storeNote();
    const old = lessons.find(l => l.id === editing.id);
    const entry = needsAssess(old, editing)
      ? { ...editing, ...(noteId ? { noteId } : {}), skillsPending: true }
      : { ...editing, ...(noteId ? { noteId } : {}) };
    learnFrom([entry]);
    const next = old ? lessons.map(l => l.id === entry.id ? entry : l)
                     : [...lessons, entry];
    commit(next);
    runAssess(next);
    clearDraft(); setNote(null); setRestored(false);
    setEditing(null); setTab("list");
    savingRef.current = false;
  };
  const removeEntry = (id) => {
    if (!confirm("이 레슨 기록을 삭제할까요?")) return;
    commit(lessons.filter(l => l.id !== id));
  };

  const [parsing, setParsing] = useState(false);
  const [parseErr, setParseErr] = useState("");
  const [batch, setBatch] = useState([]);
  // the note (handwriting or photo) last sent for reading; stays visible while the
  // group review is filled in, since the drawing pad itself is gone on that screen
  // { src: data URL, kind: "draw" | "photo" }; kept with the saved lessons as a small picture
  const [note, setNoteState] = useState(null);
  const noteRef = useRef(null);
  const setNote = (n) => { noteRef.current = n; setNoteState(n); };
  const noteImage = note?.src || null;
  const padFlush = useRef(null); // the drawing pad's "hand over what is drawn right now"

  // store the current note once; every lesson saved from it points at the same picture
  const storeNote = async () => {
    padFlush.current?.();
    const n = noteRef.current;
    if (!n) return null;
    try {
      const data = await compressNote(n.src, n.kind);
      const id = crypto.randomUUID();
      await idbPut("notes", id, { id, data, kind: n.kind, at: new Date().toISOString() });
      return id;
    } catch (e) { console.error("필기 저장 실패", e); return null; }
  };

  /* ---------- unsaved-form draft: survives switching apps (iOS may reload the page) ---------- */
  const tabRef = useRef(tab); tabRef.current = tab;
  const editingRef = useRef(editing); editingRef.current = editing;
  const batchRef = useRef(batch); batchRef.current = batch;
  const [restored, setRestored] = useState(false);
  useEffect(() => {
    if (tab !== "form" && tab !== "batch") return;
    const t = setTimeout(saveDraft, 800);
    return () => clearTimeout(t);
  }, [tab, editing, batch, note]);
  const saveDraft = () => {
    const t = tabRef.current;
    if (t !== "form" && t !== "batch") return;
    idbPut("misc", DRAFT_KEY, {
      tab: t, editing: editingRef.current, batch: batchRef.current, note: noteRef.current, at: Date.now(),
    });
  };
  const clearDraft = () => idbDel("misc", DRAFT_KEY);
  useEffect(() => {
    const flush = () => {
      if (document.visibilityState === "hidden") { padFlush.current?.(); saveDraft(); }
    };
    const leave = () => { padFlush.current?.(); saveDraft(); };
    document.addEventListener("visibilitychange", flush);
    window.addEventListener("pagehide", leave);
    return () => {
      document.removeEventListener("visibilitychange", flush);
      window.removeEventListener("pagehide", leave);
    };
  }, []);

  const clamp = (n) => { const v = Number(n); return v >= 1 && v <= 5 ? v : 3; };

  const normalize = (p) => ({
    id: crypto.randomUUID(),
    date: p.date || todayLocal(),
    academy: p.academy || "",
    student: p.student || "",
    content: p.content || "",
    homework: p.homework || "",
    memo: p.memo || "",
    level: LEVELS.includes(p.level) ? p.level : "초급",
    skills: null,
    wrist: Number(p.wrist) || "",
    tempos: cleanTempos(p.tempos),
  });

  // handwriting split with "다음 학생": each piece is one student, read separately (never merged)
  const parseSegments = async (base64, segments, splits) => {
    setParsing(true); setParseErr("");
    setNote({ src: `data:image/png;base64,${base64}`, kind: "draw", splits });
    const base = editing || emptyEntry();
    let lastErr = null;
    try {
      const hints = buildHints(lessons, base.academy);
      const results = await Promise.all(segments.map(seg =>
        parseImage({ base64: seg.split(",")[1], mediaType: "image/png" }, hints, true)
          .then(arr => arr[0] || {}).catch(err => { lastErr = err; return null; })));
      if (results.every(r => r === null)) throw lastErr || aiError("PARSE");
      const date = results.find(r => r?.date)?.date || base.date || todayLocal();
      const academy = base.academy || results.find(r => r?.academy)?.academy || "";
      const original = (p) => Object.fromEntries(CORRECTION_FIELDS.map(f => [f, String(p?.[f] ?? "").trim()]));
      const entries = results.map((r, i) => {
        const e = { ...normalize(r || {}), date, academy, segNote: segments[i] };
        if (i === 0 && base.student && !e.student) e.student = base.student;
        if (r) aiRead.current[e.id] = original(r);
        return e;
      });
      setBatch(entries); setEditing(null); setTab("batch");
      if (results.some(r => r === null))
        alert("일부 학생의 필기를 읽지 못했습니다. 빈 칸으로 둔 학생은 필기를 보며 직접 채워 주세요.\n\n이유: " + aiErrorText(lastErr, "필기 읽기"));
    } catch (e) {
      setParseErr(aiErrorText(e, "필기 읽기"));
    }
    setParsing(false);
  };

  const applyParse = async (src, failMsg) => {
    setParsing(true); setParseErr("");
    if (src && src.base64) setNote({ ...(noteRef.current || {}), src: `data:${src.mediaType || "image/png"};base64,${src.base64}`, kind: "draw" });
    else {
      try { setNote({ src: await compressNote(await blobToDataUrl(src), "photo"), kind: "photo" }); }
      catch { setNote(null); }
    }
    try {
      const arr = await parseImage(src, buildHints(lessons, (editing || {}).academy));
      const original = (p) => Object.fromEntries(CORRECTION_FIELDS.map(f => [f, String(p?.[f] ?? "").trim()]));
      if (arr.length > 1) {
        const entries = arr.map(normalize);
        entries.forEach((e, i) => { aiRead.current[e.id] = original(arr[i]); });
        setBatch(entries);
        setEditing(null);
        setTab("batch");
      } else {
        const p = arr[0] || {};
        aiRead.current[editing.id] = original(p);
        setEditing(cur => ({
          ...cur,
          date: p.date || cur.date,
          academy: p.academy || cur.academy,
          student: p.student || cur.student,
          content: p.content || cur.content,
          homework: p.homework || cur.homework,
          memo: p.memo || cur.memo,
          level: LEVELS.includes(p.level) ? p.level : cur.level,
          wrist: Number(p.wrist) || cur.wrist || "",
          tempos: cleanTempos(p.tempos).length ? cleanTempos(p.tempos) : (cur.tempos || []),
        }));
      }
    } catch (e) {
      setParseErr(e && e.code === "PARSE" ? failMsg : aiErrorText(e, "필기 읽기") +
        (e && e.code === "NO_API_KEY" ? " (키 없이도 아래에 직접 입력해 저장할 수 있어요.)" : ""));
    }
    setParsing(false);
  };
  const onImage = (file) => {
    if (!file) return;
    applyParse(file, "사진에서 내용을 읽지 못했습니다. 더 선명한 사진으로 다시 시도하거나 아래에 직접 입력하세요.");
  };
  const onDrawing = (base64, segments, splits) => {
    if (segments && segments.length > 1) return parseSegments(base64, segments, splits);
    applyParse({ base64, mediaType: "image/png" },
      "필기를 읽지 못했습니다. 더 또렷하게 다시 쓰거나 아래에 직접 입력하세요.");
  };

  const saveBatch = async () => {
    const valid = batch.filter(b => b.student.trim() && b.date);
    if (!valid.length) { alert("저장할 항목이 없습니다. 학생 이름과 날짜를 확인하세요."); return; }
    if (savingRef.current) return;
    savingRef.current = true;
    // a note read piece by piece ("다음 학생") gives each student their own piece
    const shared = valid.some(b => !b.segNote) ? await storeNote() : null;
    const saved = [];
    for (const { segNote, ...b } of valid) {
      let noteId = shared;
      if (segNote) {
        try {
          const data = await compressNote(segNote, "draw");
          noteId = crypto.randomUUID();
          await idbPut("notes", noteId, { id: noteId, data, kind: "draw", at: new Date().toISOString() });
        } catch { noteId = shared; }
      }
      saved.push({ ...b, ...(noteId ? { noteId } : {}), skillsPending: true });
    }
    learnFrom(saved);
    const next = [...lessons, ...saved];
    commit(next);
    runAssess(next);
    clearDraft(); setRestored(false);
    setBatch([]); setNote(null); setTab("list");
    savingRef.current = false;
  };
  // the note had more students than were recognized: turn the single form into a group review
  const formToBatch = () => {
    setBatch([editing, { ...emptyEntry(), date: editing.date, academy: editing.academy }]);
    setEditing(null);
    setTab("batch");
  };

  /* ---------- backup / restore ---------- */
  const buildJSON = () => JSON.stringify(withCorrections(lessons), null, 2);
  const buildCSV = () => {
    const head = ["날짜","학원","학생","레슨내용","다음과제","메모",...SKILL_KEYS,"레벨","손목템포","곡템포","예전BPM"];
    const rows = lessons.map(l => [
      l.date, l.academy, l.student, l.content, l.homework, l.memo,
      ...SKILL_KEYS.map(k => l.skills?.[k] ?? ""), l.level, wristOf(l) ?? "",
      songTemposOf(l).filter(t => t.bpm).map(t => `${t.song} ${t.bpm}`).join(" / "), l.bpm ?? "",
    ].map(c => `"${String(c ?? "").replace(/"/g, '""')}"`).join(","));
    return "﻿" + [head.join(","), ...rows].join("\n");
  };
  const dl = (text, name, type) => {
    try {
      const url = URL.createObjectURL(new Blob([text], { type }));
      const a = document.createElement("a"); a.href = url; a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      return true;
    } catch { return false; }
  };
  // returns number added, or -1 on parse error
  // accepts the app's JSON backup and the Drive file ({ lessons: [...] }).
  // returns { lessons, corrections } counts added, or -1 when unreadable
  const restoreFromText = (text) => {
    try {
      const data = JSON.parse(text);
      const arr = Array.isArray(data) ? data : Array.isArray(data?.lessons) ? data.lessons : null;
      if (!arr) return -1;
      const ocr = arr.find(isOcrEntry);
      const corrections = ocr ? mergeCorrections(ocr.corrections) : 0;
      if (corrections) setCorrectionCount(loadCorrections().length);
      // note pictures saved with the lessons
      arr.filter(a => a && a.kind === "note" && a.noteId && a.data)
        .forEach(n => idbPut("notes", n.noteId, { id: n.noteId, data: n.data, at: n.at || "" }));
      const ids = new Set(lessons.map(l => l.id));
      const add = arr.filter(a => a && a.id && !isMetaEntry(a) && !ids.has(a.id));
      const { next: scored, n: scores } = mergeScores(lessons, arr);
      if (add.length || scores) commit([...scored, ...add]);
      else if (corrections) scheduleDrive(lessons);
      return { lessons: add.length, corrections, scores };
    } catch { return -1; }
  };
  // scores made on the PC are put into the Drive backup; take them over here
  const pullScoresFromDrive = async () => {
    const { url, key } = getDriveConfig();
    if (!url || !key) return "구글 드라이브 자동 백업이 연결되어 있지 않습니다.";
    if (!navigator.onLine) return aiErrorText(aiError("OFFLINE"));
    try {
      const resp = await fetch(`${url}${url.includes("?") ? "&" : "?"}key=${encodeURIComponent(key)}`);
      const data = await resp.json();
      if (data && data.ok === false) return `드라이브 응답 오류: ${data.error}`;
      const arr = Array.isArray(data) ? data : data?.lessons;
      if (!Array.isArray(arr)) return "드라이브 백업을 읽지 못했습니다.";
      const { next, n } = mergeScores(lessonsRef.current, arr);
      if (n) commit(next);
      return n ? `${n}개 레슨의 실력 지표와 템포 정리를 가져왔습니다.` : "가져올 새 실력 지표가 없습니다(이미 최신입니다).";
    } catch { return "드라이브에 연결하지 못했습니다. 인터넷을 확인하고 다시 눌러 주세요."; }
  };
  const importFile = (file) => {
    const r = new FileReader();
    r.onload = () => {
      const res = restoreFromText(String(r.result));
      alert(res === -1 ? "올바른 백업(JSON) 내용이 아닙니다." : restoreMessage(res));
    };
    r.readAsText(file);
  };

  if (!ready) return (
    <div className="min-h-screen grid place-items-center text-slate-400">
      <Loader2 className="animate-spin" />
    </div>
  );

  const NAV = [
    { k: "prep", label: "수업 준비", icon: ClipboardList },
    { k: "dashboard", label: "지표", icon: LayoutDashboard },
    { k: "list", label: "전체 기록", icon: List },
    { k: "students", label: "학생별", icon: Users },
    { k: "report", label: "월별 리포트", icon: FileText },
  ];

  return (
    <div className="min-h-screen bg-slate-50 text-slate-800 select-none"
      style={{ fontFamily: "ui-sans-serif, system-ui, sans-serif", WebkitUserSelect: "none", WebkitTouchCallout: "none" }}>
      <style>{`
        button, canvas, label, .select-none, .select-none * {
          -webkit-user-select: none; user-select: none;
          -webkit-touch-callout: none;
        }
        button, a, canvas { -webkit-user-drag: none; }
        input, textarea, select, [contenteditable="true"] {
          -webkit-user-select: text; user-select: text; -webkit-touch-callout: default;
        }
        /* iPad Safari gives date fields a wide native box that spills into the next column */
        input[type="date"] {
          -webkit-appearance: none; appearance: none;
          display: block; min-width: 0; max-width: 100%; min-height: 2.4rem; background-color: #fff;
        }
        input[type="date"]::-webkit-date-and-time-value { text-align: left; margin: 0; }
        input[type="date"]::-webkit-calendar-picker-indicator { margin: 0; }
      `}</style>
      {/* top bar */}
      {/* the status bar overlays the page (black-translucent): keep the bar's content below it */}
      <header className="sticky top-0 z-20 bg-slate-900 text-white" style={{ paddingTop: "env(safe-area-inset-top)" }}>
        <div className="max-w-6xl mx-auto px-4 h-16 flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-amber-500 grid place-items-center text-slate-900">
            <Music4 size={20} />
          </div>
          <div>
            <div className="font-bold tracking-tight leading-none">레슨 로그</div>
            <div className="text-[11px] text-slate-400 leading-none mt-0.5">드럼 레슨 관리 · 실력 통계 · v{BUILD_ID}</div>
          </div>
          <div className="ml-auto flex items-center gap-2">
            <SaveChip state={saveState} count={lessons.length} drive={driveLast} />
            <button onClick={() => { setTab("settings"); setSelStudent(null); }} className="text-xs px-3 py-2 rounded-lg hover:bg-slate-800 flex items-center gap-1.5 text-slate-300">
              <Settings size={14} /> 설정
            </button>
            <button onClick={() => { setTab("data"); setSelStudent(null); }} className="text-xs px-3 py-2 rounded-lg hover:bg-slate-800 flex items-center gap-1.5 text-slate-300">
              <Download size={14} /> 백업·복원
            </button>
            <button onClick={startAdd}
              className="ml-1 text-sm font-semibold px-4 py-2 rounded-lg bg-amber-500 text-slate-900 hover:bg-amber-400 flex items-center gap-1.5">
              <PlusCircle size={16} /> 레슨 추가
            </button>
          </div>
        </div>
        {tab !== "form" && tab !== "batch" && tab !== "data" && tab !== "settings" && (
          <div className="max-w-6xl mx-auto px-4 flex gap-1">
            {NAV.map(n => (
              <button key={n.k}
                onClick={() => { setTab(n.k); setSelStudent(null); }}
                className={"px-4 py-2.5 text-sm font-medium flex items-center gap-2 border-b-2 -mb-px " +
                  (tab === n.k ? "border-amber-500 text-white" : "border-transparent text-slate-400 hover:text-slate-200")}>
                <n.icon size={15} /> {n.label}
              </button>
            ))}
          </div>
        )}
      </header>
      {newBuild && (
        <div className="bg-amber-100 border-b border-amber-300 text-amber-900 text-sm">
          <div className="max-w-6xl mx-auto px-4 py-2 flex items-center gap-3">
            <span>새 버전(v{newBuild})이 있습니다. 쓰던 내용은 임시 저장됩니다.</span>
            <button onClick={() => loadBuild(newBuild)} className="ml-auto px-3 py-1 rounded-lg bg-amber-500 text-slate-900 font-medium shrink-0">지금 업데이트</button>
          </div>
        </div>
      )}

      <main className="max-w-6xl mx-auto px-4 py-6">
        {loadWarn && (
          <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-700">
            저장된 데이터를 읽는 중 문제가 있었습니다. 새 기록을 저장하기 전에, 백업 파일이 있다면 "백업·복원"에서 복원해 주세요.
            <button onClick={() => setLoadWarn(false)} className="ml-2 underline">닫기</button>
          </div>
        )}
        {restored && (tab === "form" || tab === "batch") && (
          <div className="mb-4 max-w-3xl mx-auto rounded-xl border border-teal-200 bg-teal-50 px-4 py-2.5 text-sm text-teal-800 flex items-center gap-2">
            작성 중이던 기록{note ? "과 필기" : ""}를 복구했습니다. 이어서 작성하세요.
            <button onClick={() => setRestored(false)} className="ml-auto text-xs underline">닫기</button>
          </div>
        )}
        {lessons.length === 0 && ["prep", "dashboard", "list", "students", "report"].includes(tab) && (
          <div className={card + " p-10 text-center"}>
            <div className="text-slate-800 font-semibold text-lg">아직 기록이 없습니다</div>
            <p className="text-slate-500 mt-1 text-sm">레슨 노트 사진을 올려 자동으로 정리하거나, 예시 데이터로 먼저 둘러보세요.</p>
            <div className="mt-5 flex gap-2 justify-center">
              <button onClick={startAdd} className="px-4 py-2 rounded-lg bg-amber-500 text-slate-900 font-semibold text-sm">레슨 추가</button>
              <button onClick={() => commit(SAMPLE())} className="px-4 py-2 rounded-lg border border-slate-300 text-sm">예시 데이터 채우기</button>
            </div>
          </div>
        )}

        {tab === "prep" && lessons.length > 0 &&
          <PrepView students={students} onStart={startAddFor} />}
        {tab === "dashboard" && lessons.length > 0 &&
          <Dashboard lessons={lessons} students={students} />}
        {tab === "list" && lessons.length > 0 &&
          <ListView lessons={lessons} flt={flt} setFlt={setFlt} academies={academies}
            onEdit={startEdit} onDelete={removeEntry} />}
        {tab === "students" && lessons.length > 0 && !selStudent &&
          <StudentGrid students={students} onOpen={setSelStudent} />}
        {tab === "students" && selStudent &&
          <StudentDetail s={students.find(x => x.student === selStudent.student && x.academy === selStudent.academy)}
            onBack={() => setSelStudent(null)} onEdit={startEdit} onDelete={removeEntry}
            onReassess={(ids) => runAssess(lessonsRef.current, new Set(ids))}
            onEstimate={(ids) => estimateAssessCost(lessonsRef.current, new Set(ids))} />}
        {tab === "report" && lessons.length > 0 &&
          <MonthlyReport lessons={lessons} students={students} />}
        {tab === "batch" &&
          <BatchReview batch={batch} setBatch={setBatch} onSaveAll={saveBatch} noteImage={noteImage}
            onCancel={() => {
              if (!confirm("단체 기록을 취소할까요? 입력한 내용과 필기 원본이 사라집니다.")) return;
              clearDraft(); setRestored(false);
              setBatch([]); setNote(null); setTab("list");
            }}
            academies={academies} students={students} />}
        {tab === "form" && editing &&
          <EntryForm editing={editing} setEditing={setEditing} onSave={saveEntry}
            onToBatch={lessons.some(l => l.id === editing.id) ? null : formToBatch}
            onNoteSnapshot={(src, splits) => setNote(src ? { src, kind: "draw", splits } : null)}
            note={note} padFlush={padFlush} restored={restored}
            onCancel={() => {
              const isNew = !lessons.some(l => l.id === editing.id);
              if (isNew && (editing.content || editing.student || noteRef.current) &&
                  !confirm("작성 중인 기록과 필기를 버릴까요?")) return;
              clearDraft(); setRestored(false);
              setEditing(null); setNote(null); setTab("list");
            }}
            onImage={onImage} onDrawing={onDrawing} parsing={parsing} parseErr={parseErr}
            academies={academies} students={students} />}
        {tab === "settings" &&
          <SettingsPage onBack={() => setTab("dashboard")}
            lessons={lessons} driveLast={driveLast} onDriveBackup={backupToDrive}
            correctionCount={correctionCount}
            onPullScores={pullScoresFromDrive}
            onReassessAll={(prog) => runAssess(lessonsRef.current, new Set(lessonsRef.current.map(l => l.id)), prog)}
            onResetCorrections={() => { lsSet(CORRECTIONS_STORAGE, ""); setCorrectionCount(0); scheduleDrive(lessons); }} />}
        {tab === "data" &&
          <DataPage
            jsonText={buildJSON()} csvText={buildCSV()} count={lessons.length}
            onDownload={dl} onRestoreText={restoreFromText} onRestoreFile={importFile}
            onBack={() => setTab("dashboard")} />}
      </main>
    </div>
  );
}

/* ================= Save status chip ================= */
function SaveChip({ state, count, drive }) {
  const map = {
    idle: { t: `${count}개 저장됨`, c: "text-slate-400" },
    saving: { t: "저장 중…", c: "text-amber-300" },
    saved: { t: `저장됨 · ${count}개`, c: "text-emerald-300" },
    error: { t: "저장 실패", c: "text-rose-300" },
  };
  const s = map[state] || map.idle;
  return (
    <span className="text-[11px] flex items-center gap-2">
      <span className={s.c}>{s.t}</span>
      {drive && !drive.ok && getDriveConfig().url && <span className="text-rose-300">드라이브 백업 실패</span>}
    </span>
  );
}

/* ================= Backup / restore (full page) ================= */
function DataPage({ jsonText, csvText, count, onDownload, onRestoreText, onRestoreFile, onBack }) {
  const [copied, setCopied] = useState("");
  const [showManual, setShowManual] = useState(false);
  const [pasteVal, setPasteVal] = useState("");
  const [msg, setMsg] = useState("");
  const fileRef = useRef(null);

  const copy = async (text, label) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(label); setShowManual(false); setTimeout(() => setCopied(""), 2000);
    } catch {
      setShowManual(true);
    }
  };
  const doRestore = () => {
    const r = onRestoreText(pasteVal.trim());
    if (r === -1) setMsg("붙여넣은 내용이 올바른 백업(JSON)이 아닙니다.");
    else { setMsg(restoreMessage(r)); setPasteVal(""); }
  };

  return (
    <div className="space-y-5">
      <button onClick={onBack} className="text-sm text-slate-500 flex items-center gap-1 hover:text-slate-800">
        <ChevronLeft size={16} /> 돌아가기
      </button>
      <div>
        <h2 className="text-2xl font-bold text-slate-800">백업 · 복원</h2>
        <p className="text-slate-500 text-sm mt-1">현재 {count}개 기록. 기기 이동이나 만일에 대비해 가끔 백업해 두세요.</p>
      </div>

      <div className="grid lg:grid-cols-2 gap-5">
        {/* Backup */}
        <div className={card + " p-6 space-y-4"}>
          <div>
            <div className="font-semibold text-slate-800">백업하기</div>
            <p className="text-sm text-slate-500 mt-1">복사한 뒤 메모·메일·파일 앱에 붙여넣어 보관하세요.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button onClick={() => copy(jsonText, "json")}
              className="px-4 py-2.5 rounded-lg bg-slate-900 text-white text-sm font-medium flex items-center gap-1.5">
              <Save size={15} /> {copied === "json" ? "복사됨!" : "백업 복사 (JSON)"}
            </button>
            <button onClick={() => copy(csvText, "csv")}
              className="px-4 py-2.5 rounded-lg border border-slate-300 text-sm flex items-center gap-1.5">
              {copied === "csv" ? "복사됨!" : "표 복사 (CSV)"}
            </button>
            <button onClick={() => { if (!onDownload(jsonText, "레슨기록.json", "application/json")) setShowManual(true); }}
              className="px-4 py-2.5 rounded-lg border border-slate-300 text-sm flex items-center gap-1.5 text-slate-600">
              <Download size={15} /> 파일로 저장
            </button>
          </div>
          <div>
            <div className="flex items-center justify-between mb-1">
              <span className="text-xs font-medium text-slate-500">백업 내용 미리보기</span>
              {!showManual && <button onClick={() => setShowManual(true)} className="text-xs text-slate-400 hover:text-slate-600">직접 복사하기</button>}
            </div>
            <textarea readOnly value={jsonText} onFocus={e => e.target.select()}
              className="w-full h-64 text-[11px] border border-slate-300 rounded-lg p-3 font-mono bg-slate-50" />
            {showManual && <p className="text-xs text-slate-500 mt-1">위 칸을 클릭 → 전체 선택 → 복사해서 보관하세요.</p>}
          </div>
        </div>

        {/* Restore */}
        <div className={card + " p-6 space-y-4"}>
          <div>
            <div className="font-semibold text-slate-800">복원하기</div>
            <p className="text-sm text-slate-500 mt-1">백업해 둔 JSON 내용을 붙여넣고 복원하세요. 같은 기록은 중복 없이 합쳐집니다.</p>
          </div>
          <textarea value={pasteVal} onChange={e => setPasteVal(e.target.value)}
            placeholder="여기에 백업(JSON) 내용을 붙여넣기…"
            className="w-full h-64 text-[11px] border border-slate-300 rounded-lg p-3 font-mono focus:outline-none focus:ring-2 focus:ring-amber-400" />
          <div className="flex flex-wrap gap-2">
            <button onClick={doRestore} disabled={!pasteVal.trim()}
              className="px-4 py-2.5 rounded-lg bg-amber-500 text-slate-900 text-sm font-semibold disabled:opacity-40 flex items-center gap-1.5">
              <Upload size={15} /> 붙여넣기로 복원
            </button>
            <button onClick={() => fileRef.current?.click()}
              className="px-4 py-2.5 rounded-lg border border-slate-300 text-sm text-slate-600">파일에서 복원</button>
            <input ref={fileRef} type="file" accept=".json,application/json,text/plain" className="hidden"
              onChange={e => { if (e.target.files[0]) onRestoreFile(e.target.files[0]); e.target.value = ""; }} />
          </div>
          {msg && <div className="text-sm text-slate-600 bg-slate-50 rounded-lg p-3">{msg}</div>}
        </div>
      </div>
    </div>
  );
}

function Dashboard({ lessons, students }) {
  const thisMonth = new Date().toISOString().slice(0, 7);
  const monthCount = lessons.filter(l => l.date.startsWith(thisMonth)).length;

  const levelData = LEVELS.map(lv => ({
    name: lv, value: students.filter(s => s.level === lv).length,
  }));
  const perStudent = students.map(s => ({ name: s.student, 레슨: s.count }))
    .sort((a, b) => b.레슨 - a.레슨).slice(0, 8);
  const avgSkill = SKILL_KEYS.map(k => {
    const vals = lessons.map(l => l.skills?.[k]).filter(v => v != null);
    return { skill: k, value: vals.length ? +(vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(2) : 0 };
  });

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        <StatCard label="총 레슨 수" value={lessons.length} />
        <StatCard label="수강생" value={students.length} sub={`학원 ${new Set(lessons.map(l=>l.academy).filter(Boolean)).size}곳`} />
        <StatCard label="이번 달 레슨" value={monthCount} sub={thisMonth} />
        <StatCard label="평균 완성도" value={avgSkill.find(a=>a.skill==="완성도")?.value ?? "-"} sub="5점 만점" />
      </div>

      <div className="grid md:grid-cols-2 gap-5">
        <div className={card + " p-5"}>
          <h3 className="font-semibold text-slate-700 mb-3">레벨별 수강생 분포</h3>
          <ResponsiveContainer width="100%" height={230}>
            <BarChart data={levelData}>
              <CartesianGrid strokeDasharray="3 3" stroke="#eee" />
              <XAxis dataKey="name" tick={{ fontSize: 12 }} />
              <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
              <Tooltip />
              <Bar dataKey="value" radius={[6, 6, 0, 0]}>
                {levelData.map((_, i) => <Cell key={i} fill={["#94a3b8","#0d9488","#d97706"][i]} />)}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>

        <div className={card + " p-5"}>
          <h3 className="font-semibold text-slate-700 mb-3">전체 평균 실력</h3>
          <ResponsiveContainer width="100%" height={230}>
            <RadarChart data={avgSkill} outerRadius={85}>
              <PolarGrid />
              <PolarAngleAxis dataKey="skill" tick={{ fontSize: 12 }} />
              <PolarRadiusAxis domain={[0, 5]} tick={{ fontSize: 10 }} />
              <Radar dataKey="value" stroke="#d97706" fill="#d97706" fillOpacity={0.35} />
              <Tooltip />
            </RadarChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className={card + " p-5"}>
        <h3 className="font-semibold text-slate-700 mb-3">수강생별 누적 레슨 수</h3>
        <ResponsiveContainer width="100%" height={260}>
          <BarChart data={perStudent} layout="vertical" margin={{ left: 20 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#eee" />
            <XAxis type="number" allowDecimals={false} tick={{ fontSize: 12 }} />
            <YAxis type="category" dataKey="name" width={70} tick={{ fontSize: 12 }} />
            <Tooltip />
            <Bar dataKey="레슨" fill="#0d9488" radius={[0, 6, 6, 0]} />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}

/* ================= Monthly report ================= */
function MonthlyReport({ lessons, students }) {
  const months = useMemo(
    () => [...new Set(lessons.map(l => l.date.slice(0, 7)))].sort().reverse(), [lessons]);
  const [month, setMonth] = useState(months[0]);
  const [aiText, setAiText] = useState("");
  const [busy, setBusy] = useState(false);

  const rows = lessons.filter(l => l.date.startsWith(month));
  const byStudent = useMemo(() => {
    const m = {};
    rows.forEach(l => { (m[l.student] ||= []).push(l); });
    return Object.entries(m).map(([student, es]) => {
      const sorted = [...es].sort((a, b) => a.date.localeCompare(b.date));
      const sc = sorted.filter(x => x.skills && !x.skillsPending);
      const growth = SKILL_KEYS.map(k => {
        const f = sc[0]?.skills?.[k] ?? 0, la = sc[sc.length - 1]?.skills?.[k] ?? 0;
        return { k, delta: +(la - f) };
      });
      const wr = sorted.map(wristOf).filter(Boolean);
      return {
        student, academy: es[0].academy, count: es.length,
        level: sorted[sorted.length - 1].level, growth,
        bpmFrom: wr[0], bpmTo: wr[wr.length - 1],
      };
    }).sort((a, b) => b.count - a.count);
  }, [rows]);

  // month-over-month trend (lesson counts across all months)
  const trend = [...new Set(lessons.map(l => l.date.slice(0, 7)))].sort().map(mo => ({
    month: mo.slice(2), 레슨: lessons.filter(l => l.date.startsWith(mo)).length,
  }));

  const writeSummary = async () => {
    setBusy(true); setAiText("");
    const facts = byStudent.map(s =>
      `- ${s.student}(${s.academy||"학원미정"}, ${s.count}회, 레벨 ${s.level}): ` +
      s.growth.map(g => `${g.k} ${g.delta >= 0 ? "+" : ""}${g.delta}`).join(", ") +
      (s.bpmFrom && s.bpmTo ? `, 손목 연습 템포 ${s.bpmFrom}→${s.bpmTo}` : "")).join("\n");
    const prompt =
      `${month} 드럼 레슨 월별 리포트를 작성해 주세요. 아래는 학생별 집계입니다(실력은 1~5점 변화량).\n\n${facts}\n\n` +
      "학원 원장이나 학부모가 읽을 수 있는 자연스러운 한국어 문단으로, 이번 달 총평, 성장이 두드러진 학생, 관심이 필요한 학생, 다음 달 지도 방향을 3~4문단으로 정리해 주세요. 마크다운 기호 없이 문단으로만 쓰세요.";
    try {
      const data = await callAnthropic([{ role: "user", content: prompt }], 1500);
      setAiText(data.content.filter(c => c.type === "text").map(c => c.text).join("\n").trim());
    } catch (e) {
      setAiText(aiErrorText(e, "AI 총평"));
    }
    setBusy(false);
  };

  const copyReport = () => {
    const lines = [`${month} 레슨 리포트`, "", `총 ${rows.length}회 · 수강생 ${byStudent.length}명`, ""];
    byStudent.forEach(s => {
      lines.push(`■ ${s.student} (${s.academy}) — ${s.count}회, 레벨 ${s.level}`);
      lines.push("  실력변화: " + s.growth.map(g => `${g.k} ${g.delta >= 0 ? "+" : ""}${g.delta}`).join(", ")
        + (s.bpmFrom && s.bpmTo ? ` · 손목 템포 ${s.bpmFrom}→${s.bpmTo}` : ""));
    });
    if (aiText) { lines.push("", "총평", aiText); }
    navigator.clipboard.writeText(lines.join("\n"));
  };

  const monthSel = "border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white";
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        <select className={monthSel} value={month} onChange={e => { setMonth(e.target.value); setAiText(""); }}>
          {months.map(m => <option key={m} value={m}>{m}</option>)}
        </select>
        <span className="text-sm text-slate-400">{rows.length}회 · 수강생 {byStudent.length}명</span>
        <div className="ml-auto flex gap-2">
          <button onClick={writeSummary} disabled={busy}
            className="px-4 py-2 rounded-lg bg-slate-900 text-white text-sm font-medium flex items-center gap-1.5 disabled:opacity-50">
            {busy ? <Loader2 className="animate-spin" size={15} /> : <Sparkles size={15} />}
            {busy ? "작성 중…" : "AI 총평 작성"}
          </button>
          <button onClick={copyReport} className="px-4 py-2 rounded-lg border border-slate-300 text-sm">복사</button>
        </div>
      </div>

      <div className="grid md:grid-cols-3 gap-3">
        <StatCard label="이번 달 레슨" value={rows.length} sub={month} />
        <StatCard label="수강생" value={byStudent.length} />
        <StatCard label="가장 많이 온 학생" value={byStudent[0]?.student || "-"} sub={byStudent[0] ? `${byStudent[0].count}회` : ""} />
      </div>

      <div className={card + " p-5"}>
        <h3 className="font-semibold text-slate-700 mb-3">월별 레슨 추이</h3>
        <ResponsiveContainer width="100%" height={200}>
          <BarChart data={trend}>
            <CartesianGrid strokeDasharray="3 3" stroke="#eee" />
            <XAxis dataKey="month" tick={{ fontSize: 12 }} />
            <YAxis allowDecimals={false} tick={{ fontSize: 12 }} />
            <Tooltip />
            <Bar dataKey="레슨" radius={[6, 6, 0, 0]}>
              {trend.map((t, i) => <Cell key={i} fill={t.month === month.slice(2) ? "#d97706" : "#cbd5e1"} />)}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>

      <Settlement rows={rows} month={month} />

      {aiText && (
        <div className={card + " p-5"}>
          <h3 className="font-semibold text-slate-700 mb-2 flex items-center gap-1.5"><Sparkles size={15} className="text-amber-500" /> 이번 달 총평</h3>
          <p className="text-sm text-slate-700 whitespace-pre-line leading-relaxed">{aiText}</p>
        </div>
      )}

      <div className={card + " p-5"}>
        <h3 className="font-semibold text-slate-700 mb-3">학생별 성장 요약</h3>
        <div className="space-y-3">
          {byStudent.map(s => (
            <div key={s.student} className="border border-slate-100 rounded-xl p-3">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-semibold text-slate-800">{s.student}</span>
                <span className="text-xs text-slate-400">{s.academy}</span>
                <LevelPill level={s.level} />
                <span className="text-xs text-slate-400">{s.count}회</span>
                {s.bpmFrom && s.bpmTo && <span className="text-xs text-amber-600">손목 ♩ {s.bpmFrom}→{s.bpmTo}</span>}
              </div>
              <div className="flex gap-1.5 mt-2 flex-wrap">
                {s.growth.map(g => (
                  <span key={g.k} className={"text-xs px-2 py-0.5 rounded-full font-medium " +
                    (g.delta > 0 ? "bg-teal-100 text-teal-700" : g.delta < 0 ? "bg-rose-100 text-rose-700" : "bg-slate-100 text-slate-500")}>
                    {g.k} {g.delta > 0 ? "+" : ""}{g.delta}
                  </span>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ================= Per-academy settlement for a month ================= */
function Settlement({ rows, month }) {
  const [copied, setCopied] = useState(false);
  const byAc = useMemo(() => {
    const m = {};
    rows.forEach(l => {
      const a = l.academy || "학원 미정";
      (m[a] ||= { academy: a, lessons: 0, days: new Set(), students: {} });
      m[a].lessons++; m[a].days.add(l.date);
      m[a].students[l.student] = (m[a].students[l.student] || 0) + 1;
    });
    return Object.values(m).map(x => ({ ...x, days: [...x.days].sort() })).sort((a, b) => b.lessons - a.lessons);
  }, [rows]);
  const md = (d) => `${Number(d.slice(5, 7))}/${Number(d.slice(8))}`;
  const copy = () => {
    const out = [`${month} 학원별 레슨 정산`, ""];
    byAc.forEach(a => {
      out.push(`■ ${a.academy} — 출강 ${a.days.length}일 · 레슨 ${a.lessons}회 · 학생 ${Object.keys(a.students).length}명`);
      out.push(`  출강일: ${a.days.map(md).join(", ")}`);
      out.push(`  학생별: ${Object.entries(a.students).sort((x, y) => y[1] - x[1]).map(([n, c]) => `${n} ${c}회`).join(", ")}`);
    });
    navigator.clipboard.writeText(out.join("\n"));
    setCopied(true); setTimeout(() => setCopied(false), 1500);
  };
  return (
    <div className={card + " p-5"}>
      <div className="flex items-center mb-3">
        <h3 className="font-semibold text-slate-700 mr-auto">학원별 정산</h3>
        <button onClick={copy} className="px-3 py-1.5 rounded-lg border border-slate-300 text-sm">{copied ? "복사됨!" : "정산표 복사"}</button>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead><tr className="text-left text-slate-400 border-b border-slate-200">
            <th className="py-2 pr-3 font-medium">학원</th><th className="py-2 pr-3 font-medium text-right">출강일</th>
            <th className="py-2 pr-3 font-medium text-right">레슨</th><th className="py-2 pr-3 font-medium text-right">학생</th>
            <th className="py-2 font-medium">날짜 · 학생별 횟수</th>
          </tr></thead>
          <tbody>
            {byAc.map(a => (
              <tr key={a.academy} className="border-b border-slate-100 align-top">
                <td className="py-2.5 pr-3 font-medium whitespace-nowrap">{a.academy}</td>
                <td className="py-2.5 pr-3 text-right tabular-nums">{a.days.length}일</td>
                <td className="py-2.5 pr-3 text-right tabular-nums">{a.lessons}회</td>
                <td className="py-2.5 pr-3 text-right tabular-nums">{Object.keys(a.students).length}명</td>
                <td className="py-2.5 text-xs text-slate-500">
                  <div>{a.days.map(md).join(", ")}</div>
                  <div className="mt-0.5">{Object.entries(a.students).sort((x, y) => y[1] - x[1]).map(([n, c]) => `${n} ${c}`).join(" · ")}</div>
                </td>
              </tr>
            ))}
          </tbody>
          <tfoot><tr className="font-semibold">
            <td className="py-2.5 pr-3">합계</td>
            <td className="py-2.5 pr-3 text-right tabular-nums">{byAc.reduce((n, a) => n + a.days.length, 0)}일</td>
            <td className="py-2.5 pr-3 text-right tabular-nums">{rows.length}회</td>
            <td className="py-2.5 pr-3 text-right tabular-nums">{byAc.reduce((n, a) => n + Object.keys(a.students).length, 0)}명</td><td />
          </tr></tfoot>
        </table>
      </div>
    </div>
  );
}

/* ================= List ================= */
function ListView({ lessons, flt, setFlt, academies, onEdit, onDelete }) {
  const students = [...new Set(lessons.filter(l => !flt.academy || l.academy === flt.academy).map(l => l.student))];
  const rows = lessons
    .filter(l => (!flt.academy || l.academy === flt.academy) && (!flt.student || l.student === flt.student))
    .sort((a, b) => b.date.localeCompare(a.date));
  const sel = "border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white";
  return (
    <div className={card + " p-5"}>
      <div className="flex flex-wrap gap-2 mb-4">
        <select className={sel} value={flt.academy} onChange={e => setFlt({ academy: e.target.value, student: "" })}>
          <option value="">전체 학원</option>
          {academies.map(a => <option key={a}>{a}</option>)}
        </select>
        <select className={sel} value={flt.student} onChange={e => setFlt({ ...flt, student: e.target.value })}>
          <option value="">전체 학생</option>
          {students.map(s => <option key={s}>{s}</option>)}
        </select>
        <div className="ml-auto text-sm text-slate-400 self-center">{rows.length}건</div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-left text-slate-400 border-b border-slate-200">
              <th className="py-2 pr-3 font-medium">날짜</th>
              <th className="py-2 pr-3 font-medium">학원</th>
              <th className="py-2 pr-3 font-medium">학생</th>
              <th className="py-2 pr-3 font-medium">레슨 내용</th>
              <th className="py-2 pr-3 font-medium">레벨</th>
              <th className="py-2 font-medium"></th>
            </tr>
          </thead>
          <tbody>
            {rows.map(l => (
              <tr key={l.id} className="border-b border-slate-100 align-top hover:bg-slate-50">
                <td className="py-3 pr-3 tabular-nums whitespace-nowrap text-slate-500">{l.date}</td>
                <td className="py-3 pr-3 whitespace-nowrap">{l.academy}</td>
                <td className="py-3 pr-3 whitespace-nowrap font-medium">{l.student}</td>
                <td className="py-3 pr-3 max-w-md text-slate-600">{l.content}</td>
                <td className="py-3 pr-3"><LevelPill level={l.level} /></td>
                <td className="py-3 whitespace-nowrap">
                  <button onClick={() => onEdit(l)} className="p-1.5 text-slate-400 hover:text-amber-600"><Pencil size={15} /></button>
                  <button onClick={() => onDelete(l.id)} className="p-1.5 text-slate-400 hover:text-rose-600"><Trash2 size={15} /></button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function LevelPill({ level }) {
  const c = { 초급: "bg-slate-100 text-slate-600", 중급: "bg-teal-100 text-teal-700", 고급: "bg-amber-100 text-amber-700" }[level] || "bg-slate-100";
  return <span className={"text-xs px-2 py-0.5 rounded-full font-medium " + c}>{level}</span>;
}

/* ================= Student grid ================= */
function StudentGrid({ students, onOpen }) {
  return (
    <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
      {students.sort((a, b) => b.count - a.count).map(s => {
        const latest = s.entries[s.entries.length - 1];
        return (
          <button key={s.academy + s.student} onClick={() => onOpen(s)}
            className={card + " p-4 text-left hover:border-amber-400 hover:shadow-md transition"}>
            <div className="flex items-center justify-between">
              <div className="font-semibold text-slate-800">{s.student}</div>
              <LevelPill level={s.level} />
            </div>
            <div className="text-xs text-slate-400 mt-0.5">{s.academy}</div>
            <div className="flex items-baseline gap-1 mt-3">
              <span className="text-2xl font-bold tabular-nums text-slate-700">{s.count}</span>
              <span className="text-xs text-slate-400">회 레슨</span>
              {(() => { const w = [...s.entries].reverse().map(wristOf).find(Boolean);
                return w ? <span className="ml-auto text-xs text-slate-400">손목 ♩={w}</span> : null; })()}
            </div>
            <div className="text-xs text-slate-400 mt-1 truncate">최근: {latest?.content}</div>
          </button>
        );
      })}
    </div>
  );
}

/* ================= Student detail ================= */
function StudentDetail({ s, onBack, onEdit, onDelete, onReassess, onEstimate }) {
  const [busy, setBusy] = useState("");
  if (!s) return null;
  const scored = s.entries.filter(e => e.skills && !e.skillsPending);
  const trend = scored.map(e => ({ date: e.date.slice(5), ...e.skills }));
  const wristTrend = s.entries.map(e => ({ date: e.date.slice(5), wrist: wristOf(e) })).filter(t => t.wrist);
  const latest = scored[scored.length - 1] || s.entries[s.entries.length - 1];
  const radar = SKILL_KEYS.map(k => ({ skill: k, value: latest.skills?.[k] ?? 0 }));
  const notAi = s.entries.filter(e => e.skillsBy !== "ai").length;
  const reassess = async () => {
    if (!getApiKey()) { alert("설정에서 Anthropic API 키를 먼저 입력하세요."); return; }
    const est = onEstimate(s.entries.map(e => e.id)), left = creditLeft();
    if (!confirm(`${s.student} 학생 레슨 ${s.entries.length}개를 AI로 다시 매깁니다.\n예상 비용: 약 ${usd(est)}${left != null ? ` (추정 잔액 ${usd(left)})` : ""}\n\n크레딧 없이 하려면 PC의 Claude에게 "레슨로그 실력 지표 매겨줘"라고 하세요.\n진행할까요?`)) return;
    setBusy("매기는 중…");
    const r = await onReassess(s.entries.map(e => e.id));
    setBusy("");
    alert(r.busy ? "방금 저장한 레슨을 매기는 중입니다. 잠시 뒤 다시 눌러 주세요."
      : r.failed ? `${r.done}개를 매겼고 ${r.failed}개는 못 매겼습니다.
${r.error}` : `${r.done}개 레슨의 실력 지표를 다시 매겼습니다.`);
  };

  return (
    <div className="space-y-5">
      <button onClick={onBack} className="text-sm text-slate-500 flex items-center gap-1 hover:text-slate-800">
        <ChevronLeft size={16} /> 학생 목록
      </button>
      <div className="flex items-end gap-3 flex-wrap">
        <h2 className="text-2xl font-bold text-slate-800">{s.student}</h2>
        <LevelPill level={s.level} />
        <span className="text-slate-400 text-sm">{s.academy} · 총 {s.count}회</span>
        <button onClick={reassess} disabled={!!busy}
          className="ml-auto text-xs px-3 py-2 rounded-lg border border-slate-300 bg-white flex items-center gap-1.5 disabled:opacity-50">
          {busy ? <Loader2 size={13} className="animate-spin" /> : <Sparkles size={13} className="text-amber-500" />}
          {busy || `AI로 실력 지표 다시 매기기${notAi ? ` (직접 입력 ${notAi}개 포함)` : ""}`}
        </button>
      </div>
      {latest?.ai?.reason && <div className="text-xs text-slate-500 -mt-3">최근 평가 근거: {latest.ai.reason}</div>}

      <div className="grid md:grid-cols-2 gap-5">
        <div className={card + " p-5"}>
          <h3 className="font-semibold text-slate-700 mb-3">실력 변화 추이</h3>
          <ResponsiveContainer width="100%" height={250}>
            <LineChart data={trend}>
              <CartesianGrid strokeDasharray="3 3" stroke="#eee" />
              <XAxis dataKey="date" tick={{ fontSize: 12 }} />
              <YAxis domain={[0, 5]} tick={{ fontSize: 12 }} />
              <Tooltip /><Legend wrapperStyle={{ fontSize: 12 }} />
              {SKILL_KEYS.map((k, i) => (
                <Line key={k} dataKey={k} stroke={SKILL_COLORS[i]} strokeWidth={2} dot={{ r: 2 }} />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </div>
        <div className={card + " p-5"}>
          <h3 className="font-semibold text-slate-700 mb-3">최근 실력 프로필</h3>
          <ResponsiveContainer width="100%" height={250}>
            <RadarChart data={radar} outerRadius={90}>
              <PolarGrid /><PolarAngleAxis dataKey="skill" tick={{ fontSize: 12 }} />
              <PolarRadiusAxis domain={[0, 5]} tick={{ fontSize: 10 }} />
              <Radar dataKey="value" stroke="#0d9488" fill="#0d9488" fillOpacity={0.35} />
            </RadarChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className={card + " p-5"}>
        <h3 className="font-semibold text-slate-700 mb-1">손목 연습 템포</h3>
        <p className="text-xs text-slate-400 mb-3">매 레슨 하는 손목 연습의 템포로 기본기 성장을 봅니다. 곡 템포는 아래 곡 진도표에 따로 모읍니다.</p>
        {wristTrend.length ? (
          <ResponsiveContainer width="100%" height={200}>
            <LineChart data={wristTrend}>
              <CartesianGrid strokeDasharray="3 3" stroke="#eee" />
              <XAxis dataKey="date" tick={{ fontSize: 12 }} />
              <YAxis domain={["dataMin - 10", "dataMax + 10"]} tick={{ fontSize: 12 }} />
              <Tooltip formatter={v => [`♩=${v}`, "손목"]} />
              <Line dataKey="wrist" stroke="#d97706" strokeWidth={2} dot={{ r: 3 }} />
            </LineChart>
          </ResponsiveContainer>
        ) : <div className="text-sm text-slate-400">손목 연습 기록이 아직 없습니다.</div>}
      </div>

      <SongProgress entries={s.entries} />
      <FeedbackBox s={s} />

      <div className={card + " p-5"}>
        <h3 className="font-semibold text-slate-700 mb-3">레슨 기록</h3>
        <div className="space-y-3">
          {[...s.entries].reverse().map(e => (
            <div key={e.id} className="border-l-2 border-amber-300 pl-3 py-1 group">
              <div className="flex items-center gap-2">
                <span className="text-sm font-medium tabular-nums text-slate-500">{e.date}</span>
                {tempoText(e) && <span className="text-xs text-slate-400">{tempoText(e)}</span>}
                <div className="ml-auto opacity-0 group-hover:opacity-100 transition">
                  <button onClick={() => onEdit(e)} className="p-1 text-slate-400 hover:text-amber-600"><Pencil size={14} /></button>
                  <button onClick={() => onDelete(e.id)} className="p-1 text-slate-400 hover:text-rose-600"><Trash2 size={14} /></button>
                </div>
              </div>
              <div className="text-sm text-slate-700 mt-0.5">{e.content}</div>
              {e.homework && <div className="text-xs text-teal-700 mt-0.5">다음 과제 · {e.homework}</div>}
              {e.memo && <div className="text-xs text-slate-400 mt-0.5">{e.memo}</div>}
              {e.skills && !e.skillsPending && <div className="mt-1"><SkillChips skills={e.skills} /></div>}
              {e.noteId && <NoteView key={e.noteId} noteId={e.noteId} />}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}


/* ================= Song progress (per student) ================= */
function SongProgress({ entries }) {
  const songs = useMemo(() => {
    const m = new Map();
    entries.forEach(e => songTemposOf(e).forEach(t => {
      const k = normTitle(t.song);
      if (!k) return;
      if (!m.has(k)) m.set(k, { name: t.song, rows: [] });
      m.get(k).rows.push({ date: e.date, section: t.section || "", bpm: Number(t.bpm) || null });
    }));
    return [...m.values()].sort((a, b) => b.rows[b.rows.length - 1].date.localeCompare(a.rows[a.rows.length - 1].date));
  }, [entries]);
  if (!songs.length) return null;
  return (
    <div className={card + " p-5"}>
      <h3 className="font-semibold text-slate-700 mb-1">곡 진도표</h3>
      <p className="text-xs text-slate-400 mb-3">곡·교재별로 연습한 구간과 템포를 날짜순으로 모았습니다. 악보 분석이 있는 곡은 원곡 템포와 비교합니다.</p>
      <div className="space-y-3">
        {songs.map(sg => {
          const sc = scoresIn(sg.name)[0];
          const orig = sc && Number(String(sc.tempo).match(/\d+/)?.[0]);
          const lastBpm = [...sg.rows].reverse().find(r => r.bpm)?.bpm;
          const pts = sg.rows.filter(r => r.bpm);
          return (
            <div key={sg.name} className="border border-slate-100 rounded-xl p-3">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="font-semibold text-slate-800">{sg.name}</span>
                {sc && <span className="text-xs text-indigo-600">{sc.artist} · 원곡 {sc.tempo} · {sc.level}</span>}
                {orig && lastBpm && (
                  <span className="ml-auto text-xs font-medium text-amber-700">현재 ♩={lastBpm} · 원곡의 {Math.round(lastBpm / orig * 100)}%</span>
                )}
              </div>
              {orig && lastBpm && (
                <div className="h-1.5 rounded-full bg-slate-100 mt-2 overflow-hidden">
                  <div className="h-full bg-amber-400" style={{ width: `${Math.min(100, lastBpm / orig * 100)}%` }} />
                </div>
              )}
              <div className="flex flex-wrap gap-1.5 mt-2">
                {sg.rows.map((r, i) => (
                  <span key={i} className="text-xs px-2 py-0.5 rounded-md bg-slate-50 border border-slate-200 text-slate-600">
                    {r.date.slice(5)}{r.section ? ` ${r.section}` : ""}{r.bpm ? ` ♩=${r.bpm}` : ""}
                  </span>
                ))}
              </div>
              {pts.length >= 2 && (
                <ResponsiveContainer width="100%" height={110}>
                  <LineChart data={pts.map(r => ({ date: r.date.slice(5), bpm: r.bpm }))} margin={{ top: 8, right: 8, left: -20 }}>
                    <XAxis dataKey="date" tick={{ fontSize: 10 }} />
                    <YAxis domain={["dataMin - 10", orig ? Math.max(orig, 0) + 5 : "dataMax + 10"]} tick={{ fontSize: 10 }} />
                    <Tooltip formatter={v => [`♩=${v}`, sg.name]} />
                    <Line dataKey="bpm" stroke="#4f46e5" strokeWidth={2} dot={{ r: 2 }} />
                  </LineChart>
                </ResponsiveContainer>
              )}
              {sc && <details className="mt-1"><summary className="text-xs text-indigo-700 cursor-pointer">악보 지도 포인트</summary><ScoreCard sc={sc} /></details>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ================= Feedback message for the student / parents ================= */
function FeedbackBox({ s }) {
  const months = [...new Set(s.entries.map(e => e.date.slice(0, 7)))].sort().reverse();
  const [month, setMonth] = useState(months[0]);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const write = async () => {
    setBusy(true); setText("");
    const es = s.entries.filter(e => e.date.startsWith(month));
    const before = s.entries.filter(e => e.date < month);
    const lines = es.map(e => `- ${e.date}: ${e.content}${e.homework ? ` (과제: ${e.homework})` : ""}${tempoText(e) ? ` [${tempoText(e)}]` : ""}${e.memo ? ` / 메모: ${e.memo}` : ""}`).join("\n");
    const w0 = [...before].reverse().map(wristOf).find(Boolean), w1 = [...es].reverse().map(wristOf).find(Boolean);
    const prompt = `드럼 강사가 학생(또는 학부모)에게 보낼 ${month.replace("-", "년 ")}월 레슨 피드백 메시지를 써 주세요.
학생: ${s.student} (${s.academy}), 이번 달 ${es.length}회 레슨${w0 && w1 ? `, 손목 연습 템포 ${w0} → ${w1}` : w1 ? `, 손목 연습 템포 ${w1}` : ""}
이번 달 기록:
${lines}

조건: 카카오톡으로 바로 보낼 수 있는 따뜻한 존댓말, 5~7문장. 이번 달 실제로 한 곡·구간·템포 변화를 구체적으로 칭찬하고, 다음 달 목표와 집에서 해 볼 짧은 연습 한 가지를 넣으세요. 기록에 없는 내용은 지어내지 말고, 마크다운이나 이모지 없이 본문만 쓰세요. 첫 줄은 "안녕하세요, ${s.student} 학생 드럼 레슨 강사입니다."로 시작하세요.`;
    try {
      const data = await callAnthropic([{ role: "user", content: prompt }], 1200);
      setText(data.content.filter(c => c.type === "text").map(c => c.text).join("\n").trim());
    } catch (e) {
      setText(aiErrorText(e, "문구 만들기"));
    }
    setBusy(false);
  };
  return (
    <div className={card + " p-5"}>
      <div className="flex items-center gap-2 flex-wrap">
        <h3 className="font-semibold text-slate-700 mr-auto">월간 피드백 문구</h3>
        <select className="border border-slate-300 rounded-lg px-2.5 py-1.5 text-sm bg-white" value={month} onChange={e => { setMonth(e.target.value); setText(""); }}>
          {months.map(m => <option key={m} value={m}>{m}</option>)}
        </select>
        <button onClick={write} disabled={busy}
          className="px-3 py-1.5 rounded-lg bg-slate-900 text-white text-sm flex items-center gap-1.5 disabled:opacity-50">
          {busy ? <Loader2 size={14} className="animate-spin" /> : <Sparkles size={14} />} {busy ? "쓰는 중…" : "문구 만들기"}
        </button>
      </div>
      {text && (
        <>
          <textarea className="mt-3 w-full border border-slate-200 rounded-lg p-3 text-sm leading-relaxed" rows={8} value={text} onChange={e => setText(e.target.value)} />
          <button onClick={() => { navigator.clipboard.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 1500); }}
            className="mt-2 px-3 py-1.5 rounded-lg border border-slate-300 text-sm">{copied ? "복사됨!" : "복사"}</button>
        </>
      )}
    </div>
  );
}

/* ================= Class prep: what to pick up today ================= */
function PrepView({ students, onStart }) {
  const academyOpts = recentAcademies(students);
  const [academy, setAcademy] = useState(academyOpts[0] || "");
  const today = new Date();
  const daysAgo = (d) => Math.round((today - new Date(d + "T00:00:00")) / 86400000);
  const list = students.filter(s => s.academy === academy)
    .sort((a, b) => b.entries[b.entries.length - 1].date.localeCompare(a.entries[a.entries.length - 1].date));
  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2 flex-wrap">
        <select className="border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white" value={academy} onChange={e => setAcademy(e.target.value)}>
          {academyOpts.map(a => <option key={a} value={a}>{a}</option>)}
        </select>
        <span className="text-sm text-slate-400">학생 {list.length}명 · 최근에 온 순서</span>
      </div>
      <div className="grid md:grid-cols-2 gap-3">
        {list.map(s => {
          const last = s.entries[s.entries.length - 1];
          const wr = s.entries.map(wristOf).filter(Boolean).slice(-4);
          const recentSongs = [...new Map(s.entries.slice(-3).flatMap(songTemposOf).map(t => [normTitle(t.song), t])).values()];
          return (
            <div key={s.student} className={card + " p-4 space-y-2"}>
              <div className="flex items-center gap-2">
                <span className="font-semibold text-slate-800 text-lg">{s.student}</span>
                <LevelPill level={s.level} />
                <span className="text-xs text-slate-400">{s.count}회</span>
                <span className="ml-auto text-xs text-slate-500">지난 레슨 {last.date.slice(5)} ({daysAgo(last.date)}일 전)</span>
              </div>
              {last.homework && <div className="rounded-lg bg-teal-50 border border-teal-100 px-3 py-2 text-sm text-teal-800"><b>지난 과제</b> · {last.homework}</div>}
              <div className="text-sm text-slate-600"><span className="text-xs text-slate-400">지난 내용 · </span>{last.content || "-"}</div>
              {last.memo && <div className="text-xs text-slate-500">메모 · {last.memo}</div>}
              <div className="flex flex-wrap gap-1.5 text-xs">
                {wr.length > 0 && <span className="px-2 py-0.5 rounded-md bg-amber-50 border border-amber-200 text-amber-800">손목 ♩ {wr.join("→")}</span>}
                {recentSongs.map(t => <span key={t.song} className="px-2 py-0.5 rounded-md bg-indigo-50 border border-indigo-100 text-indigo-700">{t.song}{t.section ? ` ${t.section}` : ""}{t.bpm ? ` ♩=${t.bpm}` : ""}</span>)}
              </div>
              <ScoreLinks text={s.entries.slice(-3).map(e => e.content).join(" ") + " " + recentSongs.map(t => t.song).join(" ")} />
              {last.noteId && <NoteView key={last.noteId} noteId={last.noteId} />}
              <button onClick={() => onStart(s.academy, s.student)}
                className="w-full mt-1 px-3 py-2 rounded-lg bg-amber-500 text-slate-900 text-sm font-semibold flex items-center justify-center gap-1.5">
                <PlusCircle size={15} /> 오늘 레슨 기록하기
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

/* ================= Batch review (multi-student photo) ================= */
function BatchReview({ batch, setBatch, onSaveAll, onCancel, noteImage, academies, students }) {
  const [openId, setOpenId] = useState(null);
  const [noteSize, setNoteSize] = useState("normal"); // small | normal | large
  const inp = "border border-slate-300 rounded-lg px-2.5 py-1.5 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-amber-400";
  const academyOpts = recentAcademies(students);
  const upd = (id, k, v) => setBatch(batch.map(b => b.id === id ? { ...b, [k]: v } : b));
  const remove = (id) => setBatch(batch.filter(b => b.id !== id));
  // a group lesson shares one date and one place: entered once, applied to everyone
  const shared = {
    date: batch.find(b => b.date)?.date || "",
    academy: batch.find(b => b.academy)?.academy || "",
  };
  const updAll = (k, v) => setBatch(batch.map(b => ({ ...b, [k]: v })));
  const addStudent = () => {
    const n = { ...emptyEntry(), date: shared.date || todayLocal(), academy: shared.academy };
    setBatch([...batch, n]);
    setOpenId(n.id);
    setTimeout(() => {
      const el = document.getElementById("batch-" + n.id);
      el?.scrollIntoView({ behavior: "smooth", block: "center" });
      el?.querySelector("input")?.focus();
    }, 50);
  };
  const noteH = { small: "18vh", normal: "34vh", large: "60vh" }[noteSize];
  useEffect(() => {
    if (batch.some(b => b.date !== shared.date || b.academy !== shared.academy)) {
      setBatch(batch.map(b => ({ ...b, date: shared.date, academy: shared.academy })));
    }
  }, []);

  return (
    <div className="max-w-3xl mx-auto space-y-4">
      <button onClick={onCancel} className="text-sm text-slate-500 flex items-center gap-1 hover:text-slate-800">
        <ChevronLeft size={16} /> 취소
      </button>
      {noteImage && (
        <div className={card + " p-3 sticky z-10"} style={{ top: "calc(env(safe-area-inset-top) + 72px)" }}>
          <div className="flex items-center gap-2 mb-2">
            <PenLine size={14} className="text-amber-600" />
            <span className="text-xs font-semibold text-slate-600 mr-auto">필기 원본 — 보면서 빠진 학생을 추가하세요</span>
            {[["small", "작게"], ["normal", "보통"], ["large", "크게"]].map(([k, label]) => (
              <button key={k} onClick={() => setNoteSize(k)}
                className={"text-xs px-2.5 py-1 rounded-md " + (noteSize === k ? "bg-slate-900 text-white" : "text-slate-500 border border-slate-200")}>
                {label}
              </button>
            ))}
          </div>
          <div className="overflow-auto rounded-lg border border-slate-200 bg-white" style={{ maxHeight: noteH }}>
            <img src={noteImage} alt="필기 원본" className="w-full block" draggable={false} />
          </div>
        </div>
      )}
      <div className={card + " p-5 bg-amber-50/50 border-amber-200"}>
        <div className="font-semibold text-slate-800">단체 레슨 — {batch.length}명</div>
        <p className="text-sm text-slate-500 mt-1">날짜와 학원은 아래에서 한 번만 정하면 모두에게 적용됩니다. 인식되지 않은 학생은 맨 아래 "학생 추가"로 넣고, 각 학생을 확인·수정한 뒤 한 번에 저장하세요.</p>
        <div className="grid grid-cols-2 gap-2 mt-3">
          <label className="block min-w-0">
            <div className="text-xs font-medium text-slate-500 mb-1">날짜 (공통)</div>
            <input type="date" className={inp + " w-full"} value={shared.date} onChange={e => updAll("date", e.target.value)} />
          </label>
          <label className="block min-w-0">
            <div className="text-xs font-medium text-slate-500 mb-1">학원 (공통)</div>
            <NamePicker className={inp + " w-full"} value={shared.academy} options={academyOpts}
              onChange={v => updAll("academy", v)} placeholder="학원" newLabel="새 학원 직접 입력" />
          </label>
        </div>
      </div>

      {batch.map((b, idx) => (
        <div key={b.id} id={"batch-" + b.id} className={card + " p-4"}>
          <div className="flex items-center gap-2 mb-3">
            <span className="w-6 h-6 rounded-full bg-slate-900 text-white text-xs grid place-items-center shrink-0">{idx + 1}</span>
            <div className="flex-1 min-w-0">
              <NamePicker className={inp + " w-full font-medium"} value={b.student}
                // names already given to another student in this group are left out
                options={namesAt(students, shared.academy).filter(n => n === b.student || !batch.some(o => o.id !== b.id && o.student === n))}
                onChange={v => upd(b.id, "student", v)} placeholder="학생" newLabel="새 학생 직접 입력" />
            </div>
            <button onClick={() => remove(b.id)} className="p-1.5 text-slate-400 hover:text-rose-600 shrink-0"><Trash2 size={16} /></button>
          </div>
          <div className="grid grid-cols-2 gap-2 mb-2">
            <select className={inp} value={b.level} onChange={e => upd(b.id, "level", e.target.value)}>
              {LEVELS.map(l => <option key={l}>{l}</option>)}
            </select>
            <input type="number" inputMode="numeric" className={inp} value={b.wrist ?? ""} onChange={e => upd(b.id, "wrist", e.target.value)} placeholder="손목 연습 템포" />
          </div>
          {b.segNote && (
            <div className="mb-2 overflow-auto rounded-lg border border-amber-200 bg-white" style={{ maxHeight: "22vh" }}>
              <img src={b.segNote} alt={`${idx + 1}번 학생 필기`} className="w-full block" draggable={false} />
            </div>
          )}
          <textarea className={inp + " w-full"} rows={4} value={b.content}
            onChange={e => upd(b.id, "content", e.target.value)} placeholder="레슨 내용" />
          <PrevLessons compact entries={priorLessons(students, b.student, b.academy, b.id)} />

          <button onClick={() => setOpenId(openId === b.id ? null : b.id)}
            className="text-xs text-slate-500 mt-2 hover:text-slate-800">
            {openId === b.id ? "간단히 접기" : "과제·메모·곡 템포 펼치기"}
          </button>
          {openId === b.id && (
            <div className="mt-2 space-y-2">
              <div className="grid grid-cols-2 gap-2">
                <textarea className={inp + " w-full"} rows={2} value={b.homework} onChange={e => upd(b.id, "homework", e.target.value)} placeholder="다음 과제/목표" />
                <textarea className={inp + " w-full"} rows={2} value={b.memo} onChange={e => upd(b.id, "memo", e.target.value)} placeholder="메모" />
              </div>
              <TempoFields compact inp={inp} wrist={b.wrist} tempos={b.tempos}
                songHints={songNamesOf(students, b.student)}
                onWrist={v => upd(b.id, "wrist", v)} onTempos={v => upd(b.id, "tempos", v)} />
              <div className="text-[11px] text-slate-400">실력 지표는 저장하면 AI가 지난 기록과 비교해 자동으로 매깁니다.</div>
            </div>
          )}
        </div>
      ))}

      <button onClick={addStudent}
        className="w-full rounded-2xl border-2 border-dashed border-slate-300 py-3 text-sm text-slate-600 hover:border-amber-400 flex items-center justify-center gap-1.5">
        <PlusCircle size={16} /> 학생 추가
      </button>

      <div className="flex gap-2 justify-end sticky bottom-3">
        <button onClick={onCancel} className="px-4 py-2.5 rounded-lg border border-slate-300 bg-white text-sm">취소</button>
        <button onClick={onSaveAll} disabled={!batch.length}
          className="px-5 py-2.5 rounded-lg bg-amber-500 text-slate-900 font-semibold text-sm flex items-center gap-1.5 shadow-lg disabled:opacity-40">
          <Save size={16} /> {batch.length}명 모두 저장
        </button>
      </div>
    </div>
  );
}


/* ================= Tempo fields / skill view / score notes ================= */
// song names this student has practised (for quick picking)
function songNamesOf(students, name) {
  const set = new Set();
  students.filter(s => s.student === name).forEach(s => s.entries.forEach(e => songTemposOf(e).forEach(t => set.add(t.song))));
  return [...set];
}

function TempoFields({ inp, wrist, tempos = [], legacy, songHints = [], onWrist, onTempos, compact = false }) {
  const list = tempos || [];
  const upd = (i, k, v) => onTempos(list.map((t, j) => j === i ? { ...t, [k]: v } : t));
  return (
    <div className={compact ? "space-y-2" : "space-y-3"}>
      <label className="block min-w-0">
        <div className="text-xs font-medium text-slate-500 mb-1">손목 연습 템포 <span className="text-slate-400 font-normal">— 실력 변화의 기준</span></div>
        <input type="number" inputMode="numeric" className={inp + (compact ? " w-full" : "")} value={wrist ?? ""}
          onChange={e => onWrist(e.target.value)} placeholder="예: 115 (안 했으면 비워 두기)" />
        {legacy && !wrist && <div className="text-[11px] text-slate-400 mt-1">예전 템포 칸 값: ♩={legacy} (손목·곡 구분 없이 적던 값)</div>}
      </label>
      <div>
        <div className="text-xs font-medium text-slate-500 mb-1">곡·교재 템포 <span className="text-slate-400 font-normal">— 필요할 때만</span></div>
        {list.map((t, i) => (
          <div key={i} className="flex gap-1.5 mb-1.5 min-w-0">
            <input className={inp + " flex-1 min-w-0"} list="song-hints" value={t.song} placeholder="곡 또는 교재 (예: 붉은 노을)"
              onChange={e => upd(i, "song", e.target.value)} />
            <input type="number" inputMode="numeric" className={inp + " w-24 shrink-0"} value={t.bpm} placeholder="♩="
              onChange={e => upd(i, "bpm", e.target.value)} />
            <button type="button" onClick={() => onTempos(list.filter((_, j) => j !== i))}
              className="px-2 text-slate-400 hover:text-rose-600 shrink-0"><Trash2 size={15} /></button>
          </div>
        ))}
        <datalist id="song-hints">{[...new Set([...songHints, ...SCORES.map(s => s.title)])].map(n => <option key={n} value={n} />)}</datalist>
        <button type="button" onClick={() => onTempos([...list, { song: "", bpm: "" }])}
          className="text-xs px-3 py-1.5 rounded-lg border border-dashed border-slate-300 text-slate-600 hover:border-amber-400">
          ＋ 곡 템포 추가
        </button>
      </div>
    </div>
  );
}

function SkillChips({ skills }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {SKILL_KEYS.map((k, i) => (
        <span key={k} className="text-xs px-2 py-0.5 rounded-full border" style={{ color: SKILL_COLORS[i], borderColor: SKILL_COLORS[i] + "55" }}>
          {k} <b className="tabular-nums">{skills?.[k] ?? "-"}</b>
        </span>
      ))}
    </div>
  );
}

function SkillView({ e }) {
  return (
    <div className="rounded-xl bg-slate-50 border border-slate-200 p-3">
      <div className="text-xs font-medium text-slate-500 mb-1.5 flex items-center gap-1"><Sparkles size={12} className="text-amber-500" /> 실력 지표 (AI 자동)</div>
      {e.skills && !e.skillsPending ? (
        <>
          <SkillChips skills={e.skills} />
          <div className="text-[11px] text-slate-400 mt-1.5">
            {e.skillsBy === "ai" ? (e.ai?.reason || "지난 기록과 비교해 AI가 매긴 값") : "예전에 직접 입력한 값"} · 내용을 고쳐 저장하면 다시 매깁니다.
          </div>
        </>
      ) : (
        <div className="text-xs text-slate-500">
          저장하면 곡 수준·진도·손목 템포를 지난 기록과 비교해 AI가 자동으로 매깁니다.
          {!getApiKey() && " (설정에 API 키가 있어야 합니다)"}
        </div>
      )}
    </div>
  );
}

// score notes for songs mentioned in the text
function ScoreLinks({ text, defaultOpen = false }) {
  const hits = useMemo(() => scoresIn(text), [text]);
  const [open, setOpen] = useState(defaultOpen ? 0 : -1);
  if (!hits.length) return null;
  return (
    <div className="rounded-xl border border-indigo-100 bg-indigo-50/50 p-3">
      <div className="text-xs font-medium text-indigo-700 mb-1.5 flex items-center gap-1"><FileText size={12} /> 악보 정보</div>
      <div className="flex flex-wrap gap-1.5">
        {hits.map((sc, i) => (
          <button type="button" key={sc.title + sc.artist} onClick={() => setOpen(open === i ? -1 : i)}
            className={"text-xs px-2.5 py-1 rounded-full border " + (open === i ? "bg-indigo-600 text-white border-indigo-600" : "bg-white border-indigo-200 text-indigo-700")}>
            {sc.title}{sc.artist ? ` · ${sc.artist}` : ""} {sc.tempo}
          </button>
        ))}
      </div>
      {open >= 0 && hits[open] && <ScoreCard sc={hits[open]} />}
    </div>
  );
}

function ScoreCard({ sc }) {
  return (
    <div className="mt-2 text-xs text-slate-600 space-y-1 bg-white rounded-lg border border-indigo-100 p-2.5">
      <div><b>원곡 템포</b> {sc.tempo || "-"} · {sc.time} · 난이도 {sc.level || "-"}</div>
      {sc.sections.length > 0 && <div><b>구성</b> {sc.sections.join(" - ")}</div>}
      {sc.summary && <div>{sc.summary}</div>}
      {sc.techniques.length > 0 && <div><b>핵심 기술</b> {sc.techniques.join(" / ")}</div>}
      {sc.points.length > 0 && (
        <div><b>지도 포인트</b>
          <ul className="list-disc pl-4 mt-0.5">{sc.points.map((p, i) => <li key={i}>{p}</li>)}</ul>
        </div>
      )}
    </div>
  );
}

/* ================= Previous lessons of a student ================= */
// entries of the student with this name (same academy first if several share the name)
function priorLessons(students, name, academy, excludeId) {
  const n = (name || "").trim();
  if (!n) return [];
  const matches = students.filter(s => s.student === n);
  const pick = matches.find(s => s.academy === academy) || matches[0];
  return pick ? pick.entries.filter(e => e.id !== excludeId).slice().reverse() : [];
}

// academies, most recently taught first
function recentAcademies(students) {
  const last = {};
  students.forEach(s => {
    if (!s.academy) return;
    const d = s.entries[s.entries.length - 1]?.date || "";
    if (!last[s.academy] || d > last[s.academy]) last[s.academy] = d;
  });
  return Object.keys(last).sort((a, b) => last[b].localeCompare(last[a]));
}
// student names taught at an academy (all when none is chosen), most recent first
function namesAt(students, academy) {
  const last = {};
  students.filter(s => !academy || s.academy === academy).forEach(s => {
    const d = s.entries[s.entries.length - 1]?.date || "";
    if (!last[s.student] || d > last[s.student]) last[s.student] = d;
  });
  return Object.keys(last).sort((a, b) => last[b].localeCompare(last[a]));
}

// choose from a list (native picker on iPad) or type a new name
function NamePicker({ value, onChange, options, placeholder, newLabel, className }) {
  const [typing, setTyping] = useState(false);
  const known = options.includes(value);
  if (typing || options.length === 0 || (value && !known)) {
    return (
      <div className="flex gap-1.5 min-w-0">
        <input className={className + " flex-1 min-w-0"} value={value} placeholder={placeholder}
          autoFocus={typing && !value} onChange={e => onChange(e.target.value)} />
        {options.length > 0 && (
          <button type="button" onClick={() => { setTyping(false); if (!known) onChange(""); }}
            className="text-xs px-2.5 rounded-lg border border-slate-300 text-slate-500 shrink-0 bg-white">목록</button>
        )}
      </div>
    );
  }
  return (
    <select className={className} value={known ? value : ""}
      onChange={e => { if (e.target.value === "__new__") { setTyping(true); onChange(""); } else onChange(e.target.value); }}>
      <option value="">{placeholder} 선택</option>
      {options.map(o => <option key={o} value={o}>{o}</option>)}
      <option value="__new__">＋ {newLabel}</option>
    </select>
  );
}

// a note picture saved with a lesson (kept on this device; restored from the Drive backup)
function NoteView({ noteId, startOpen = false }) {
  const [open, setOpen] = useState(startOpen);
  const [src, setSrc] = useState(undefined);
  useEffect(() => {
    if (open && src === undefined) idbGet("notes", noteId).then(n => setSrc(n?.data || null));
  }, [open, noteId]);
  return (
    <div className="mt-1">
      <button type="button" onClick={() => setOpen(o => !o)} className="text-xs text-amber-700 hover:underline flex items-center gap-1">
        <PenLine size={12} /> {open ? "필기 원본 접기" : "필기 원본 보기"}
      </button>
      {open && (src === undefined ? <div className="text-xs text-slate-400 mt-1">불러오는 중…</div>
        : src ? <img src={src} alt="필기 원본" draggable={false} className="mt-1 w-full max-w-xl rounded-lg border border-slate-200 bg-white" />
        : <div className="text-xs text-slate-400 mt-1">이 기기에는 필기 원본이 없습니다. 백업·복원에서 드라이브 백업을 복원하면 볼 수 있어요.</div>)}
    </div>
  );
}

function PrevLessons({ entries, compact = false }) {
  const [more, setMore] = useState(false);
  if (!entries.length) return null;
  if (compact) {
    const e = entries[0];
    return (
      <div className="text-xs text-slate-500 bg-slate-50 rounded-lg px-2.5 py-1.5 mt-2">
        <span className="font-medium text-slate-600">지난 레슨 {e.date.slice(5)}</span>
        {tempoText(e) ? ` · ${tempoText(e)}` : ""} · {e.content || "-"}
        {e.homework && <span className="text-teal-700"> · 과제: {e.homework}</span>}
        {e.noteId && <NoteView key={e.noteId} noteId={e.noteId} />}
      </div>
    );
  }
  const shown = more ? entries.slice(0, 10) : entries.slice(0, 3);
  return (
    <div className="rounded-xl border border-teal-200 bg-teal-50/50 p-3">
      <div className="text-xs font-semibold text-teal-800 mb-2">이전 레슨 (총 {entries.length}회)</div>
      <div className="space-y-2">
        {shown.map(e => (
          <div key={e.id} className="border-l-2 border-teal-300 pl-2.5">
            <div className="text-xs text-slate-500 tabular-nums">
              {e.date}{e.level ? ` · ${e.level}` : ""}{tempoText(e) ? ` · ${tempoText(e)}` : ""}
            </div>
            <div className="text-sm text-slate-700">{e.content || "-"}</div>
            {e.homework && <div className="text-xs text-teal-700">과제 · {e.homework}</div>}
            {e.memo && <div className="text-xs text-slate-500">메모 · {e.memo}</div>}
            {e.noteId && <NoteView key={e.noteId} noteId={e.noteId} />}
          </div>
        ))}
      </div>
      {entries.length > 3 && (
        <button onClick={() => setMore(m => !m)} className="text-xs text-teal-700 mt-2 hover:underline">
          {more ? "접기" : `더 보기 (최근 ${Math.min(10, entries.length)}회)`}
        </button>
      )}
    </div>
  );
}

/* ================= Entry form ================= */
function EntryForm({ editing, setEditing, onSave, onCancel, onToBatch, onNoteSnapshot, note, padFlush, onImage, onDrawing, parsing, parseErr, academies, students }) {
  const set = (k, v) => setEditing({ ...editing, [k]: v });
  const inp = "w-full border border-slate-300 rounded-lg px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-amber-400";
  const imgRef = useRef(null);
  const [mode, setMode] = useState(note?.kind === "draw" ? "draw" : "photo"); // photo | draw
  const academyOpts = recentAcademies(students);
  const nameOpts = namesAt(students, editing.academy);

  return (
    <div className="max-w-2xl mx-auto space-y-5">
      <button onClick={onCancel} className="text-sm text-slate-500 flex items-center gap-1 hover:text-slate-800">
        <ChevronLeft size={16} /> 취소
      </button>

      {/* auto-fill: photo or draw */}
      <div className={card + " p-5 border-dashed border-2 border-amber-200 bg-amber-50/40"}>
        <div className="flex items-center gap-2 mb-3">
          <div className="font-semibold text-slate-800 text-sm mr-auto">노트로 자동 채우기</div>
          <div className="inline-flex rounded-lg border border-amber-200 overflow-hidden text-xs">
            <button onClick={() => setMode("photo")}
              className={"px-3 py-1.5 flex items-center gap-1 " + (mode === "photo" ? "bg-amber-500 text-slate-900 font-medium" : "text-slate-500")}>
              <Upload size={13} /> 사진
            </button>
            <button onClick={() => setMode("draw")}
              className={"px-3 py-1.5 flex items-center gap-1 " + (mode === "draw" ? "bg-amber-500 text-slate-900 font-medium" : "text-slate-500")}>
              <PenLine size={13} /> 직접 필기
            </button>
          </div>
        </div>

        {mode === "photo" ? (
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-500 grid place-items-center text-white shrink-0">
              {parsing ? <Loader2 className="animate-spin" size={20} /> : <Upload size={20} />}
            </div>
            <div className="flex-1 text-xs text-slate-500">사진을 올리면 날짜·학생·내용·실력 지표를 자동으로 읽어 채웁니다. 한 장에 여러 학생이 있으면 학생별로 나눠 정리합니다.</div>
            <button onClick={() => imgRef.current?.click()} disabled={parsing}
              className="px-4 py-2 rounded-lg bg-slate-900 text-white text-sm font-medium disabled:opacity-50 whitespace-nowrap">
              {parsing ? "읽는 중…" : "사진 선택"}
            </button>
            <input ref={imgRef} type="file" accept="image/*" className="hidden"
              onChange={e => { onImage(e.target.files[0]); e.target.value = ""; }} />
          </div>
        ) : (
          <DrawPad onRead={onDrawing} onSnapshot={onNoteSnapshot} parsing={parsing}
            initialImage={note?.kind === "draw" ? note.src : null} initialSplits={note?.kind === "draw" ? note.splits : null}
            flushRef={padFlush} />
        )}
        {mode === "photo" && note?.kind === "photo" && (
          <img src={note.src} alt="노트 사진" draggable={false} className="mt-3 w-full max-h-80 object-contain rounded-lg border border-slate-200 bg-white" />
        )}
        {parseErr && <div className="text-xs text-rose-600 mt-2">{parseErr}</div>}
        {editing.noteId && !note && <NoteView noteId={editing.noteId} />}
      </div>

      <div className={card + " p-5 space-y-4"}>
        <div className="grid grid-cols-2 gap-3">
          <Field label="날짜"><input type="date" className={inp} value={editing.date} onChange={e => set("date", e.target.value)} /></Field>
          <Field label="레벨">
            <select className={inp} value={editing.level} onChange={e => set("level", e.target.value)}>
              {LEVELS.map(l => <option key={l}>{l}</option>)}
            </select>
          </Field>
          <Field label="학원">
            <NamePicker className={inp} value={editing.academy} options={academyOpts}
              onChange={v => setEditing({ ...editing, academy: v,
                // a student who never studied at the newly chosen academy is cleared
                student: v && editing.student && !namesAt(students, v).includes(editing.student) &&
                  namesAt(students, "").includes(editing.student) ? "" : editing.student })}
              placeholder="학원" newLabel="새 학원 직접 입력" />
          </Field>
          <Field label="학생">
            <NamePicker className={inp} value={editing.student} options={nameOpts}
              onChange={v => set("student", v)} placeholder="학생" newLabel="새 학생 직접 입력" />
          </Field>
        </div>
        <PrevLessons entries={priorLessons(students, editing.student, editing.academy, editing.id)} />
        <Field label="레슨 내용">
          <textarea className={inp} rows={6} value={editing.content} onChange={e => set("content", e.target.value)} placeholder="곡 / 패턴 / 루디먼트 등" />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="다음 과제/목표"><textarea className={inp} rows={3} value={editing.homework} onChange={e => set("homework", e.target.value)} /></Field>
          <Field label="메모/특이사항"><textarea className={inp} rows={3} value={editing.memo} onChange={e => set("memo", e.target.value)} /></Field>
        </div>
        <TempoFields inp={inp} wrist={editing.wrist} tempos={editing.tempos}
          legacy={editing.bpm} songHints={songNamesOf(students, editing.student)}
          onWrist={v => set("wrist", v)} onTempos={v => set("tempos", v)} />
        <ScoreLinks text={editing.content + " " + (editing.tempos || []).map(t => t.song).join(" ")} />
        <SkillView e={editing} />
      </div>

      <div className="flex gap-2 justify-end flex-wrap">
        {onToBatch && (
          <button onClick={onToBatch}
            className="mr-auto px-4 py-2.5 rounded-lg border border-slate-300 text-sm text-slate-600 flex items-center gap-1.5">
            <Users size={15} /> 학생 추가 (단체 레슨)
          </button>
        )}
        <button onClick={onCancel} className="px-4 py-2.5 rounded-lg border border-slate-300 text-sm">취소</button>
        <button onClick={onSave} className="px-5 py-2.5 rounded-lg bg-amber-500 text-slate-900 font-semibold text-sm flex items-center gap-1.5">
          <Save size={16} /> 저장
        </button>
      </div>
    </div>
  );
}

/* ================= Drawing canvas ================= */
// Fixed logical writing surface. The backing store is created ONCE and never
// resized, so nothing is ever cropped when toggling fullscreen. On screen the
// canvas is CSS-scaled to the container width (aspect kept via aspect-ratio),
// and pointer coords are mapped rect -> logical, so pen and ink always align.
const LOGICAL_W = 1000;
const LOGICAL_H = 2000;
const PAD_H = 460;       // inline viewport height
const NOSEL = { WebkitUserSelect: "none", userSelect: "none", WebkitTouchCallout: "none" };

// PNG data URL of the written area only (blank bottom trimmed -> better AI reading)
function exportPng(c, maxY) {
  const scale = c.width / LOGICAL_W; // backing px per logical px
  const cropH = Math.round(Math.min(LOGICAL_H, Math.max(400, maxY + 60)) * scale);
  const t = document.createElement("canvas");
  t.width = c.width; t.height = cropH;
  const tc = t.getContext("2d");
  tc.fillStyle = "#ffffff"; tc.fillRect(0, 0, t.width, t.height);
  tc.drawImage(c, 0, 0, c.width, cropH, 0, 0, t.width, cropH);
  return t.toDataURL("image/png");
}

// PNG data URL of one horizontal band (logical y0..y1) of the pad
function exportRange(c, y0, y1) {
  const scale = c.width / LOGICAL_W;
  const top = Math.round(Math.max(0, y0) * scale), h = Math.round((Math.min(LOGICAL_H, y1) - Math.max(0, y0)) * scale);
  const t = document.createElement("canvas");
  t.width = c.width; t.height = h;
  const tc = t.getContext("2d");
  tc.fillStyle = "#ffffff"; tc.fillRect(0, 0, t.width, h);
  tc.drawImage(c, 0, top, c.width, h, 0, 0, t.width, h);
  return t.toDataURL("image/png");
}
const CIRCLED = "①②③④⑤⑥⑦⑧⑨⑩⑪⑫⑬⑭⑮";

// onSnapshot receives the handwriting shortly after each stroke and when the pad goes away,
// so it can be kept (draft, saved note) and stay visible elsewhere. initialImage puts a
// kept drawing back on the pad; flushRef.current() hands over a pending snapshot at once.
function DrawPad({ onRead, onSnapshot, parsing, initialImage, initialSplits, flushRef }) {
  const snapRef = useRef(onSnapshot);
  snapRef.current = onSnapshot;
  const initialRef = useRef(initialImage);
  // "다음 학생" dividers (logical y); the pad is read piece by piece when there are any
  const splitsRef = useRef(Array.isArray(initialSplits) ? initialSplits.slice() : []);
  const [splitCount, setSplitCount] = useState(splitsRef.current.length);
  const snapTimer = useRef(null);
  const snapNow = () => {
    clearTimeout(snapTimer.current); snapTimer.current = null;
    if (cvs.current && dirtyRef.current && snapRef.current) snapRef.current(exportPng(cvs.current, maxYRef.current), splitsRef.current.slice());
  };
  const scheduleSnap = () => {
    clearTimeout(snapTimer.current);
    snapTimer.current = setTimeout(snapNow, 1200);
  };
  useEffect(() => {
    if (!flushRef) return;
    flushRef.current = () => { if (snapTimer.current) snapNow(); };
    return () => { flushRef.current = null; };
  }, []);
  const cvs = useRef(null);
  const wrapRef = useRef(null);      // clip/pan container (both modes)
  const drawing = useRef(false);
  const toolRef = useRef("pen");
  const dirtyRef = useRef(false);
  const maxYRef = useRef(0);         // lowest logical y drawn (for cropped export)
  const panning = useRef(false);
  const lastPanY = useRef(null);
  const offsetRef = useRef(0);       // current pan offset (display px)
  const [offset, setOffset] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [tool, setTool] = useState("pen"); // pen | eraser
  const [full, setFull] = useState(false);
  useEffect(() => { toolRef.current = tool; }, [tool]);

  const markDirty = () => {
    if (!dirtyRef.current) { dirtyRef.current = true; setDirty(true); }
  };

  const setupCtx = () => {
    const ctx = cvs.current.getContext("2d");
    ctx.lineCap = "round"; ctx.lineJoin = "round";
    // widths are in logical units (surface is 1000 wide)
    if (toolRef.current === "eraser") { ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 36; }
    else { ctx.strokeStyle = "#1e293b"; ctx.lineWidth = 3.2; }
  };

  // client coords -> logical canvas coords (correct under any CSS scale/transform)
  const pos = (e) => {
    const r = cvs.current.getBoundingClientRect();
    return {
      x: (e.clientX - r.left) * (LOGICAL_W / r.width),
      y: (e.clientY - r.top) * (LOGICAL_H / r.height),
    };
  };

  // finger touches only (ignore Apple Pencil so palm/pen don't trigger pan)
  const fingers = (e) => [...e.touches].filter(t => t.touchType !== "stylus");
  const avgY = (list) => list.reduce((a, t) => a + t.clientY, 0) / list.length;

  useEffect(() => {
    const c = cvs.current;
    // one-time backing store init — never recreated afterwards
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    c.width = LOGICAL_W * dpr; c.height = LOGICAL_H * dpr;
    const ictx = c.getContext("2d");
    ictx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ictx.fillStyle = "#ffffff"; ictx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);
    if (initialRef.current) {
      loadImg(initialRef.current).then(img => {
        const h = Math.min(LOGICAL_H, img.height * (LOGICAL_W / img.width));
        ictx.drawImage(img, 0, 0, LOGICAL_W, h);
        maxYRef.current = Math.max(maxYRef.current, h - 60); // exportPng adds the margin back
        markDirty();
      }).catch(() => {});
    }

    // fingers never draw (palm/finger marks); only Apple Pencil (or a mouse on desktop)
    const penId = { current: null };
    const down = (e) => {
      e.preventDefault();
      if (e.pointerType === "touch" || penId.current != null) return;
      penId.current = e.pointerId;
      drawing.current = true;
      try { c.setPointerCapture(e.pointerId); } catch {}
      setupCtx();
      const ctx = c.getContext("2d"); const p = pos(e);
      maxYRef.current = Math.max(maxYRef.current, p.y);
      ctx.beginPath(); ctx.moveTo(p.x, p.y);
    };
    const move = (e) => {
      if (!drawing.current || e.pointerId !== penId.current) return;
      e.preventDefault();
      const ctx = c.getContext("2d");
      // coalesced events = every intermediate pencil sample -> smoother, truer strokes
      const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
      for (const ev of (evs.length ? evs : [e])) {
        const p = pos(ev);
        maxYRef.current = Math.max(maxYRef.current, p.y);
        ctx.lineTo(p.x, p.y);
      }
      ctx.stroke(); markDirty();
    };
    const up = (e) => {
      if (e.pointerId !== penId.current) return;
      penId.current = null;
      drawing.current = false;
      try { c.releasePointerCapture(e.pointerId); } catch {}
      if (dirtyRef.current) scheduleSnap();
    };
    c.addEventListener("pointerdown", down, { passive: false });
    c.addEventListener("pointermove", move, { passive: false });
    c.addEventListener("pointerup", up);
    c.addEventListener("pointercancel", up);
    c.addEventListener("pointerleave", up);

    // touch gesture arbitration: pen/1 finger = draw, 2 fingers = pan.
    // preventDefault unconditionally so Safari never scrolls/selects/zooms on the pad.
    const tStart = (e) => {
      e.preventDefault();
      const f = fingers(e);
      // a resting palm must not cut off a pencil stroke in progress
      if (f.length >= 2 && !drawing.current) { panning.current = true; lastPanY.current = avgY(f); }
    };
    const tMove = (e) => {
      e.preventDefault();
      const f = fingers(e);
      if (panning.current && f.length >= 2) {
        const y = avgY(f);
        if (lastPanY.current != null) {
          const dy = y - lastPanY.current;
          const wrapH = wrapRef.current ? wrapRef.current.clientHeight : 0;
          const max = Math.max(0, c.clientHeight - wrapH);
          let next = offsetRef.current - dy;
          next = Math.max(0, Math.min(max, next));
          offsetRef.current = next; setOffset(next);
        }
        lastPanY.current = y;
      }
    };
    const tEnd = (e) => {
      const f = fingers(e);
      if (f.length < 2) { panning.current = false; lastPanY.current = null; }
    };
    c.addEventListener("touchstart", tStart, { passive: false });
    c.addEventListener("touchmove", tMove, { passive: false });
    c.addEventListener("touchend", tEnd);
    c.addEventListener("touchcancel", tEnd);

    return () => {
      c.removeEventListener("pointerdown", down);
      c.removeEventListener("pointermove", move);
      c.removeEventListener("pointerup", up);
      c.removeEventListener("pointercancel", up);
      c.removeEventListener("pointerleave", up);
      c.removeEventListener("touchstart", tStart);
      c.removeEventListener("touchmove", tMove);
      c.removeEventListener("touchend", tEnd);
      c.removeEventListener("touchcancel", tEnd);
      clearTimeout(snapTimer.current);
      if (dirtyRef.current && snapRef.current) snapRef.current(exportPng(c, maxYRef.current), splitsRef.current.slice());
    };
  }, []);

  // entering/leaving fullscreen: lock page scroll, reset pan.
  // The canvas itself is untouched — content is fully preserved.
  useEffect(() => {
    document.body.style.overflow = full ? "hidden" : "";
    offsetRef.current = 0; setOffset(0);
    return () => { document.body.style.overflow = ""; };
  }, [full]);

  const clearAll = () => {
    const ctx = cvs.current.getContext("2d");
    ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, LOGICAL_W, LOGICAL_H);
    dirtyRef.current = false; setDirty(false); maxYRef.current = 0;
    splitsRef.current = []; setSplitCount(0);
    clearTimeout(snapTimer.current); snapTimer.current = null;
    snapRef.current?.(null);
  };

  const drawDivider = (ctx, y, n) => {
    ctx.save();
    ctx.strokeStyle = "#f59e0b"; ctx.lineWidth = 5; ctx.setLineDash([]);
    ctx.beginPath(); ctx.moveTo(60, y); ctx.lineTo(LOGICAL_W - 12, y); ctx.stroke();
    ctx.fillStyle = "#f59e0b"; ctx.beginPath(); ctx.arc(32, y, 20, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#ffffff"; ctx.font = "bold 24px sans-serif"; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText(String(n), 32, y + 1);
    ctx.restore();
  };
  // start the next student's part below what is written, and scroll there
  const nextStudent = () => {
    const last = splitsRef.current[splitsRef.current.length - 1] || 0;
    if (maxYRef.current < last + 30) { alert("먼저 지금 학생의 내용을 쓴 뒤 눌러 주세요."); return; }
    const y = Math.max(maxYRef.current + 45, last + 120);
    if (y > LOGICAL_H - 160) { alert("필기 칸이 거의 찼습니다. 지금까지 쓴 내용을 먼저 '필기 읽기'로 읽어 주세요."); return; }
    const ctx = cvs.current.getContext("2d");
    splitsRef.current = [...splitsRef.current, y];
    drawDivider(ctx, y, splitsRef.current.length + 1);
    setSplitCount(splitsRef.current.length);
    maxYRef.current = y + 25;
    markDirty(); scheduleSnap();
    const c = cvs.current, scale = c.clientWidth / LOGICAL_W;
    const max = Math.max(0, c.clientHeight - (wrapRef.current?.clientHeight || 0));
    const next = Math.max(0, Math.min(max, (y - 60) * scale));
    offsetRef.current = next; setOffset(next);
  };
  // take back the last divider (only its band is wiped)
  const undoDivider = () => {
    const y = splitsRef.current[splitsRef.current.length - 1];
    if (y == null) return;
    const ctx = cvs.current.getContext("2d");
    ctx.fillStyle = "#ffffff"; ctx.fillRect(0, y - 22, LOGICAL_W, 44);
    splitsRef.current = splitsRef.current.slice(0, -1);
    setSplitCount(splitsRef.current.length);
    scheduleSnap();
  };

  // export cropped to the written area (blank bottom trimmed -> better AI reading)
  const read = () => {
    const c = cvs.current;
    const full = exportPng(c, maxYRef.current).split(",")[1];
    const sp = splitsRef.current;
    if (!sp.length) return onRead(full);
    const bounds = [0, ...sp, maxYRef.current + 40];
    const segments = [];
    for (let i = 0; i < bounds.length - 1; i++) {
      const y0 = i ? bounds[i] + 22 : 0, y1 = bounds[i + 1] - (i < sp.length ? 8 : 0);
      if (y1 - y0 > 30) segments.push(exportRange(c, y0, Math.max(y1, y0 + 80)));
    }
    onRead(full, segments, sp.slice());
  };

  const toolBtn = (t, icon, label) => (
    <button onClick={() => setTool(t)} draggable={false} style={NOSEL}
      className={"px-3 py-2 rounded-lg text-sm flex items-center gap-1.5 border " +
        (tool === t ? "bg-slate-900 text-white border-slate-900" : "border-slate-300 text-slate-600")}>
      {icon} {label}
    </button>
  );

  return (
    <div onContextMenu={e => e.preventDefault()}
      className={full ? "fixed inset-0 z-50 bg-white flex flex-col p-3 gap-2" : ""}
      style={full ? { ...NOSEL, paddingTop: "calc(env(safe-area-inset-top) + 12px)" } : NOSEL}>
      {!full && <div className="text-xs text-slate-500 mb-2">아래 칸에 애플펜슬로 쓰세요(손가락으로는 써지지 않아요). 두 손가락으로 위아래 스크롤. 단체 레슨은 한 학생을 다 쓴 뒤 "다음 학생"을 누르고, 맨 위에 학생 이름부터 쓰세요.</div>}
      <div className="flex gap-2 items-center flex-wrap">
        {toolBtn("pen", <PenLine size={14} />, "펜")}
        {toolBtn("eraser", <Eraser size={14} />, "지우개")}
        <button onClick={clearAll} draggable={false} style={NOSEL}
          className="px-3 py-2 rounded-lg text-sm flex items-center gap-1.5 border border-slate-300 text-slate-600">
          <RotateCcw size={14} /> 전체 지우기
        </button>
        <button onClick={nextStudent} draggable={false} style={NOSEL}
          className="px-3 py-2 rounded-lg text-sm flex items-center gap-1.5 border border-amber-400 bg-amber-50 text-amber-800 font-medium">
          <Users size={14} /> 다음 학생 ({CIRCLED[splitCount + 1] || splitCount + 2})
        </button>
        {splitCount > 0 && (
          <button onClick={undoDivider} draggable={false} style={NOSEL}
            className="px-2.5 py-2 rounded-lg text-xs border border-slate-300 text-slate-500">구분 취소</button>
        )}
        <button onClick={() => setFull(f => !f)} draggable={false} style={NOSEL}
          className="ml-auto px-3 py-2 rounded-lg text-sm flex items-center gap-1.5 border border-slate-300 text-slate-600">
          {full ? <><Minimize2 size={14} /> 축소</> : <><Maximize2 size={14} /> 전체화면</>}
        </button>
      </div>

      <div ref={wrapRef}
        className={"overflow-hidden relative rounded-xl border-2 border-amber-200 " + (full ? "flex-1 min-h-0" : "")}
        style={full ? undefined : { height: PAD_H }}>
        <canvas ref={cvs}
          className="w-full block bg-white absolute top-0 left-0"
          style={{ height: "auto", aspectRatio: `${LOGICAL_W} / ${LOGICAL_H}`,
            touchAction: "none", ...NOSEL,
            transform: `translateY(${-offset}px)`,
            cursor: tool === "eraser" ? "cell" : "crosshair" }} />
      </div>

      <div className="flex gap-2 items-center">
        {full && <span className="text-xs text-slate-400" style={NOSEL}>펜슬 = 쓰기 · 두 손가락 = 스크롤 · 손가락으로는 써지지 않음</span>}
        <button onClick={read} disabled={!dirty || parsing} draggable={false} style={NOSEL}
          className="ml-auto px-5 py-2.5 rounded-lg bg-slate-900 text-white text-sm font-medium disabled:opacity-40 flex items-center gap-1.5">
          {parsing ? <Loader2 className="animate-spin" size={15} /> : <Sparkles size={15} />}
          {parsing ? "읽는 중…" : splitCount ? `${splitCount + 1}명 필기 읽기` : "필기 읽기"}
        </button>
      </div>
    </div>
  );
}

function Field({ label, children }) {
  return (
    <label className="block min-w-0">
      <div className="text-xs font-medium text-slate-500 mb-1">{label}</div>
      {children}
    </label>
  );
}

/* ================= API usage on this device ================= */
function UsageCard() {
  const usage = loadUsage();
  const [credit, setCredit] = useState(loadCredit());
  const [input, setInput] = useState("");
  const saveBase = () => {
    const v = parseFloat(String(input).replace(/[$,\s]/g, ""));
    if (!(v >= 0)) { alert("콘솔에 보이는 잔액을 숫자로 입력하세요. 예: 2.13"); return; }
    setCreditBase(v); setCredit(loadCredit()); setInput("");
  };
  const left = creditLeft(credit);
  const months = Object.keys(usage).sort().reverse().slice(0, 4);
  const fmt = (n) => n >= 10000 ? `${(n / 10000).toFixed(1)}만` : n.toLocaleString("ko-KR");
  return (
    <div className={card + " p-6 space-y-3"}>
      <div className="font-semibold text-slate-800">AI 사용량 (이 기기)</div>
      <div className={`rounded-lg p-3 ${left != null && left < 0.5 ? "bg-red-50 border border-red-200" : "bg-slate-50"}`}>
        {credit ? (<>
          <div className="text-sm text-slate-500">추정 잔액</div>
          <div className={`text-2xl font-bold tabular-nums ${left < 0.5 ? "text-red-600" : "text-slate-900"}`}>{usd(Math.max(0, left))}</div>
          <div className="text-xs text-slate-500 mt-0.5">
            {new Date(credit.at).toLocaleDateString("sv-SE")}에 입력한 {usd(credit.base)}에서 이 기기가 쓴 {usd(credit.spent)}를 뺀 값입니다.
            {left < 0.5 && " 잔액이 얼마 남지 않았습니다."}
          </div>
        </>) : <div className="text-sm text-slate-600">콘솔 결제 화면의 잔액을 한 번 입력해 두면, 그 뒤로 쓴 만큼 빼서 남은 금액을 보여 드립니다.</div>}
        <div className="flex gap-2 mt-2">
          <input value={input} onChange={e => setInput(e.target.value)} inputMode="decimal" placeholder={credit ? "콘솔 잔액으로 다시 맞추기 (예: 2.13)" : "현재 잔액 (예: 2.13)"}
            className="flex-1 min-w-0 px-3 py-1.5 rounded-lg border border-slate-300 text-sm" />
          <button onClick={saveBase} className="px-3 py-1.5 rounded-lg bg-slate-900 text-white text-sm font-medium shrink-0">잔액 저장</button>
        </div>
        <p className="text-[11px] text-slate-400 mt-1.5">응답마다 오는 토큰 수에 모델 요금을 곱해 계산합니다. 다른 기기에서 쓴 금액은 빠지지 않으니 가끔 콘솔 값으로 다시 맞춰 주세요.</p>
      </div>
      {months.length ? (
        <table className="w-full text-sm">
          <thead><tr className="text-left text-slate-400 border-b border-slate-200">
            <th className="py-1.5 font-medium">달</th><th className="py-1.5 font-medium text-right">AI 호출</th>
            <th className="py-1.5 font-medium text-right">보낸 토큰</th><th className="py-1.5 font-medium text-right">받은 토큰</th><th className="py-1.5 font-medium text-right">금액</th>
          </tr></thead>
          <tbody>{months.map(m => (
            <tr key={m} className="border-b border-slate-100">
              <td className="py-1.5">{m}</td><td className="py-1.5 text-right tabular-nums">{usage[m].calls}회</td>
              <td className="py-1.5 text-right tabular-nums">{fmt(usage[m].input)}</td><td className="py-1.5 text-right tabular-nums">{fmt(usage[m].output)}</td>
              <td className="py-1.5 text-right tabular-nums">{usd(usage[m].cost ?? (usage[m].input * 2 + usage[m].output * 10) / 1e6)}</td>
            </tr>))}
          </tbody>
        </table>
      ) : <div className="text-sm text-slate-400">이 기기에서 아직 기록된 사용량이 없습니다(이번 업데이트부터 셉니다).</div>}
      <div className="flex gap-3 flex-wrap text-sm">
        <a href="https://console.anthropic.com/settings/billing" target="_blank" rel="noopener" className="inline-flex items-center gap-1 text-amber-700 hover:underline">남은 크레딧·충전 <ExternalLink size={13} /></a>
        <a href="https://console.anthropic.com/usage" target="_blank" rel="noopener" className="inline-flex items-center gap-1 text-amber-700 hover:underline">사용 내역(금액) <ExternalLink size={13} /></a>
      </div>
    </div>
  );
}

/* ================= Settings (API key) ================= */
function SettingsPage({ onBack, lessons, driveLast, onDriveBackup, correctionCount, onResetCorrections, onReassessAll, onPullScores }) {
  const [rescore, setRescore] = useState("");
  const [pullMsg, setPullMsg] = useState("");
  const [mode, setMode] = useState(getAssessMode());
  const pickMode = (m) => { localStorage.setItem(ASSESS_MODE_STORAGE, m); setMode(m); };
  const pull = async () => { setPullMsg("가져오는 중…"); setPullMsg(await onPullScores()); };
  const notAi = lessons.filter(l => l.student && l.skillsBy !== "ai").length;
  const doRescore = async () => {
    if (!getApiKey()) { alert("먼저 위에 API 키를 저장하세요."); return; }
    const est = estimateAssessCost(lessons, new Set(lessons.map(l => l.id))), left = creditLeft();
    if (!confirm(`레슨 ${lessons.length}개의 실력 지표를 AI가 다시 매깁니다(몇 분 걸림).\n예상 비용: 약 ${usd(est)}${left != null ? ` (추정 잔액 ${usd(left)})` : ""}\n\n크레딧 없이 하려면 PC의 Claude에게 "레슨로그 실력 지표 전체 다시 매겨줘"라고 하세요.\n그래도 크레딧으로 진행할까요?`)) return;
    setRescore("시작하는 중…");
    const r = await onReassessAll((n, total) => setRescore(`학생 ${n}/${total}명 매기는 중…`));
    if (r.busy) { setRescore("방금 저장한 레슨을 매기는 중입니다. 잠시 뒤 다시 눌러 주세요."); return; }
    setRescore(r.failed ? `${r.done}개 완료, ${r.failed}개 못 함 — ${r.error}` : `${r.done}개 레슨을 다시 매겼습니다.`);
  };
  const [showFixes, setShowFixes] = useState(false);
  const hints = useMemo(() => buildHints(lessons), [lessons, correctionCount]);
  const [key, setKey] = useState(getApiKey());
  const [model, setModel] = useState(getModel());
  const [saved, setSaved] = useState(false);
  const [driveUrl, setDriveUrl] = useState(lsGet(DRIVE_URL_STORAGE));
  const [driveKey, setDriveKey] = useState(lsGet(DRIVE_KEY_STORAGE));
  const [driveBusy, setDriveBusy] = useState(false);
  const [driveMsg, setDriveMsg] = useState("");
  const saveDrive = async () => {
    lsSet(DRIVE_URL_STORAGE, driveUrl.trim());
    lsSet(DRIVE_KEY_STORAGE, driveKey.trim());
    setDriveMsg("");
    if (!driveUrl.trim() || !driveKey.trim()) { setDriveMsg("연동을 해제했습니다."); return; }
    if (!lessons.length) { setDriveMsg("저장했습니다. 레슨 기록이 생기면 자동으로 백업됩니다."); return; }
    setDriveBusy(true);
    await onDriveBackup(lessons);
    setDriveBusy(false);
  };
  const when = (iso) => new Date(iso).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });
  // the whole connect link may be pasted into the URL field (home-screen apps can't open links)
  const onUrlInput = (v) => {
    const link = parseConnect(v);
    if (!link) { setDriveUrl(v); return; }
    setDriveUrl(link.u);
    setDriveKey(link.k);
    setDriveMsg("연동 링크를 인식했습니다. '저장하고 지금 백업'을 누르세요.");
  };
  const save = () => {
    try {
      if (key.trim()) localStorage.setItem(API_KEY_STORAGE, key.trim());
      else localStorage.removeItem(API_KEY_STORAGE);
      localStorage.setItem(API_MODEL_STORAGE, model.trim() || DEFAULT_MODEL);
      setSaved(true); setTimeout(() => setSaved(false), 2000);
    } catch {}
  };
  const inp = "w-full border border-slate-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-amber-400";
  return (
    <div className="max-w-xl mx-auto space-y-5">
      <button onClick={onBack} className="text-sm text-slate-500 flex items-center gap-1 hover:text-slate-800">
        <ChevronLeft size={16} /> 돌아가기
      </button>
      <div>
        <h2 className="text-2xl font-bold text-slate-800 flex items-center gap-2"><KeyRound size={22} /> 설정</h2>
        <p className="text-slate-500 text-sm mt-1">사진 자동 인식과 AI 총평 기능을 쓰려면 본인 Anthropic API 키가 필요합니다.</p>
      </div>
      <div className={card + " p-6 space-y-4"}>
        <div>
          <div className="text-xs font-medium text-slate-500 mb-1">Anthropic API 키</div>
          <input type="password" className={inp} value={key} onChange={e => setKey(e.target.value)}
            placeholder="sk-ant-..." autoComplete="off" />
          <p className="text-xs text-slate-400 mt-1">키는 이 기기의 브라우저에만 저장되며, 서버로 전송되지 않습니다.</p>
        </div>
        <div>
          <div className="text-xs font-medium text-slate-500 mb-1">모델 (기본값 권장)</div>
          <input className={inp} value={model} onChange={e => setModel(e.target.value)} placeholder={DEFAULT_MODEL} />
        </div>
        <button onClick={save}
          className="px-5 py-2.5 rounded-lg bg-amber-500 text-slate-900 font-semibold text-sm flex items-center gap-1.5">
          <Save size={16} /> {saved ? "저장됨!" : "저장"}
        </button>
      </div>
      <div className={card + " p-6 space-y-2 text-sm text-slate-600"}>
        <div className="font-semibold text-slate-800">API 키는 어떻게 얻나요?</div>
        <p>Anthropic 콘솔(console.anthropic.com)에서 로그인 후 API 키를 발급받아 위에 붙여넣으세요. 사용량만큼 과금되는 유료 서비스입니다.</p>
        <a href="https://console.anthropic.com/settings/keys" target="_blank" rel="noopener"
          className="inline-flex items-center gap-1 text-amber-700 hover:underline">
          콘솔에서 키 발급 <ExternalLink size={13} />
        </a>
        <p className="text-xs text-slate-400 pt-1">주의: 개인용 기기에서만 사용하세요. 키를 넣은 앱을 남과 공유하면 키가 노출될 수 있습니다.</p>
      </div>
      <UsageCard />
      <div className={card + " p-6 space-y-3"}>
        <div className="font-semibold text-slate-800 flex items-center gap-1.5"><Sparkles size={17} /> 실력 지표 자동 평가</div>
        <p className="text-sm text-slate-500">
          AI가 학생의 지난 기록(곡 수준·진도·손목 연습 템포)과 비교해 실력 지표를 매기고, 손목 템포와 곡 템포를 나눠 정리합니다. 누가 매길지 고르세요.
        </p>
        <div className="grid gap-2">
          {[["pc", "PC에서 무료로 (추천)", "새 레슨은 '매기는 중'으로 두었다가, 매주 월요일 PC 정리 때(또는 PC의 Claude에게 부탁할 때) 크레딧 없이 매깁니다. 앱을 열면 드라이브에서 자동으로 가져옵니다."],
            ["app", "저장할 때 바로 (크레딧 사용)", "저장 즉시 API로 매깁니다. 레슨 하나에 약 $0.02~0.05."]].map(([v, t, d]) => (
            <label key={v} className={`flex gap-2 p-3 rounded-lg border cursor-pointer ${mode === v ? "border-amber-400 bg-amber-50" : "border-slate-200"}`}>
              <input type="radio" name="assessMode" checked={mode === v} onChange={() => pickMode(v)} className="mt-1" />
              <span><span className="text-sm font-medium text-slate-800">{t}</span><span className="block text-xs text-slate-500 mt-0.5">{d}</span></span>
            </label>))}
        </div>
        <div className="text-sm text-slate-600">AI가 아직 매기지 않은 레슨: <b className="tabular-nums">{notAi}</b>개 / 전체 {lessons.length}개</div>
        <p className="text-xs text-slate-400">아래 '전체 다시 매기기'는 크레딧을 씁니다(누르면 예상 비용을 먼저 보여 줍니다).</p>
        <button onClick={doRescore} disabled={!!rescore && rescore.endsWith("…")}
          className="px-4 py-2 rounded-lg bg-slate-900 text-white text-sm font-medium flex items-center gap-1.5 disabled:opacity-50">
          {rescore.endsWith("…") ? <Loader2 size={15} className="animate-spin" /> : <Sparkles size={15} />} 전체 다시 매기기
        </button>
        {rescore && <div className="text-xs text-slate-500">{rescore}</div>}
        <div className="border-t border-slate-100 pt-3">
          <p className="text-xs text-slate-500 mb-2">PC에서 매긴 실력 지표를 이 기기로 가져옵니다(크레딧 없음, 레슨 내용은 바뀌지 않음). 앱을 열 때 자동으로도 가져옵니다.</p>
          <button onClick={pull} disabled={pullMsg === "가져오는 중…"}
            className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium flex items-center gap-1.5 disabled:opacity-50">
            {pullMsg === "가져오는 중…" ? <Loader2 size={15} className="animate-spin" /> : <CloudUpload size={15} className="rotate-180" />} 드라이브에서 실력 지표 가져오기
          </button>
          {pullMsg && pullMsg !== "가져오는 중…" && <div className="text-xs text-slate-600 mt-1.5">{pullMsg}</div>}
        </div>
      </div>
      <div className={card + " p-6 space-y-3"}>
        <div>
          <div className="font-semibold text-slate-800 flex items-center gap-1.5"><Sparkles size={17} /> 필기 인식 학습</div>
          <p className="text-sm text-slate-500 mt-1">
            사진·필기를 읽을 때 강사님 기록의 학생 이름, 자주 쓰는 표현, 예전에 고친 내용을 AI에게 함께 알려 줍니다.
            AI가 읽은 내용을 저장 전에 고치면 그 차이를 기억해서, 쓸수록 같은 실수가 줄어듭니다.
            기억한 수정은 구글 드라이브 백업과 '백업·복원' 파일에 함께 들어가서, 다른 기기에서 복원하면 그대로 이어집니다.
          </p>
        </div>
        <div className="grid grid-cols-3 gap-2 text-center">
          <div className="rounded-lg bg-slate-50 p-2"><div className="text-xs text-slate-500">학생 이름</div><div className="font-bold tabular-nums">{hints.students.length}</div></div>
          <div className="rounded-lg bg-slate-50 p-2"><div className="text-xs text-slate-500">자주 쓰는 표현</div><div className="font-bold tabular-nums">{hints.terms.length}</div></div>
          <div className="rounded-lg bg-slate-50 p-2"><div className="text-xs text-slate-500">기억한 수정</div><div className="font-bold tabular-nums">{correctionCount}</div></div>
        </div>
        {correctionCount > 0 && (
          <div className="flex items-center gap-3 flex-wrap">
            <button onClick={() => setShowFixes(s => !s)} className="text-sm text-slate-600 underline">
              {showFixes ? "접기" : "기억한 수정 보기"}
            </button>
            <button onClick={() => { if (confirm("기억한 수정 내용을 모두 지울까요?")) onResetCorrections(); }}
              className="text-sm text-rose-600 ml-auto">초기화</button>
          </div>
        )}
        {showFixes && (
          <ul className="text-sm text-slate-600 space-y-1 max-h-60 overflow-auto bg-slate-50 rounded-lg p-3">
            {loadCorrections().map((c, i) => (
              <li key={i}><span className="line-through text-slate-400">{c.from}</span> → <b className="font-medium">{c.to}</b>
                {c.count > 1 && <span className="text-xs text-slate-400"> ×{c.count}</span>}</li>
            ))}
          </ul>
        )}
      </div>
      <div className={card + " p-6 space-y-4"}>
        <div>
          <div className="font-semibold text-slate-800 flex items-center gap-1.5"><CloudUpload size={17} /> 구글 드라이브 자동 백업</div>
          <p className="text-sm text-slate-500 mt-1">
            레슨을 저장할 때마다 내 구글 드라이브 '레슨로그' 폴더에 기록을 올립니다. PC의 주간 워드 정리가 이 백업을 사용합니다.
          </p>
        </div>
        <div>
          <div className="text-xs font-medium text-slate-500 mb-1">웹 앱 URL</div>
          <input className={inp} value={driveUrl} onChange={e => onUrlInput(e.target.value)}
            placeholder="웹 앱 URL 또는 아이패드 연동 링크 붙여넣기" autoComplete="off" />
        </div>
        <div>
          <div className="text-xs font-medium text-slate-500 mb-1">연동 키</div>
          <input type="password" className={inp} value={driveKey} onChange={e => setDriveKey(e.target.value)} autoComplete="off" />
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button onClick={saveDrive} disabled={driveBusy}
            className="px-5 py-2.5 rounded-lg bg-slate-900 text-white font-medium text-sm flex items-center gap-1.5 disabled:opacity-50">
            {driveBusy ? <Loader2 size={16} className="animate-spin" /> : <CloudUpload size={16} />}
            {driveBusy ? "백업 중…" : "저장하고 지금 백업"}
          </button>
          {driveMsg
            ? <span className="text-sm text-slate-600">{driveMsg}</span>
            : driveLast && driveUrl && (
              <span className={"text-sm " + (!driveLast.ok ? "text-rose-600" : driveLast.unconfirmed ? "text-amber-700" : "text-emerald-700")}>
                {driveLast.ok
                  ? `마지막 백업 ${when(driveLast.at)} · ${driveLast.count}개${driveLast.unconfirmed ? " (응답을 확인하지 못했어요 — 웹 앱 URL을 확인하세요)" : ""}`
                  : `백업 실패 (${when(driveLast.at)}): ${driveLast.error}`}
              </span>
            )}
        </div>
        <p className="text-xs text-slate-400">
          설정 방법은 PC의 '문서\레슨로그\구글드라이브 연동\설정 방법.txt'에 있습니다. 연동 링크로 앱을 열면 자동으로 입력됩니다.
        </p>
      </div>
    </div>
  );
}
