// Skill scores made on the PC (by Claude, no API credit) for lessons the app saved without scoring.
//   node skills.mjs                    apply stored scores to the backup; list lessons still unscored
//                                      (writes 작업\skills_pending.txt with each student's history)
//   node skills.mjs --save <json>      store results [{id, skills:{리듬..완성도}, wrist, songs:[{song,section,bpm}], reason}]
//   node skills.mjs --push             fetch the newest Drive backup, put the stored scores in, upload it
// Scores are kept in _데이터\실력지표.json keyed by lesson id with a fingerprint of the lesson,
// so a lesson edited later is scored again and an iPad that overwrote Drive does not lose them.
import { join } from "node:path";
import { DATA, WORK, PATHS, SKILL_KEYS, readJSON, writeJSON, writeText, lessonsOf, parseArgs, print, asStr } from "./lib.mjs";

const STORE = join(DATA, "실력지표.json");
const args = parseArgs(process.argv.slice(2));

// same fingerprint as scoreHash() in the app (fields that make a lesson need scoring again)
export function scoreHash(l) {
  const s = [l.date, l.content, l.homework, l.memo, l.wrist].map(v => asStr(v ?? "")).join("\u0001")
    + "\u0001" + JSON.stringify(l.tempos || []);
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  return h.toString(36);
}
const isMeta = (l) => String(l?.id || "").startsWith("__");

// puts stored scores into lessons whose content still matches; returns how many changed
function applyStore(list, store) {
  let n = 0;
  const out = list.map(l => {
    const s = store[l.id];
    if (isMeta(l) || !s || s.hash !== scoreHash(l)) return l;
    if (l.skillsBy === "ai" && !l.skillsPending && l.ai?.at && l.ai.at >= s.ai.at) return l;
    n++;
    const { skillsPending, skillsTries, ...rest } = l;
    return { ...rest, skills: s.skills, skillsBy: "ai", ai: s.ai };
  });
  return { out, n };
}
const needsScore = (l, store) => !isMeta(l) && l.student &&
  !(store[l.id] && store[l.id].hash === scoreHash(l)) &&
  (l.skillsPending || l.skillsBy !== "ai" || !l.ai || l.ai.hash !== scoreHash(l));

async function driveGet(cfg) {
  const url = `${cfg.driveUrl}${cfg.driveUrl.includes("?") ? "&" : "?"}key=${encodeURIComponent(cfg.driveKey)}`;
  const res = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(60000) });
  const data = JSON.parse(await res.text());
  if (data && data.ok === false) throw new Error(`드라이브 연동 오류: ${data.error}`);
  return data;
}

try {
  const store = readJSON(STORE, {});
  if (typeof args.save === "string") {
    const results = readJSON(args.save, null);
    if (!Array.isArray(results)) throw new Error("결과 파일은 JSON 배열이어야 합니다");
    const lessons = lessonsOf(readJSON(PATHS.backup, null)) || [];
    const byId = new Map(lessons.map(l => [l.id, l]));
    const at = new Date().toISOString(), bad = [];
    let saved = 0;
    for (const r of results) {
      const l = byId.get(r.id) || lessons.find(x => String(x.id).startsWith(String(r.id)));
      const ok = l && SKILL_KEYS.every(k => Number.isInteger(r.skills?.[k]) && r.skills[k] >= 1 && r.skills[k] <= 5);
      if (!ok) { bad.push(r.id); continue; }
      const hash = scoreHash(l);
      store[l.id] = { hash, skills: Object.fromEntries(SKILL_KEYS.map(k => [k, r.skills[k]])),
        ai: { wrist: Number(r.wrist) || null, songs: Array.isArray(r.songs) ? r.songs : [], reason: asStr(r.reason), at, by: "pc", hash } };
      saved++;
    }
    writeJSON(STORE, store);
    print({ ok: bad.length === 0, saved, rejected: bad, error: bad.length ? "id를 못 찾았거나 점수가 1~5 정수가 아닌 결과는 저장하지 않았습니다" : undefined });
  } else if (args.push) {
    const cfg = readJSON(PATHS.config, {});
    if (!cfg.driveUrl || !cfg.driveKey) throw new Error("_데이터\\설정.json 에 driveUrl/driveKey 가 없습니다");
    const data = await driveGet(cfg); // newest copy: the iPad may have saved since fetch.mjs ran
    const list = lessonsOf(data);
    if (!list) throw new Error("드라이브 백업에 레슨 기록이 없습니다");
    const { out, n } = applyStore(list, store);
    if (!n) { print({ ok: true, uploaded: false, changed: 0 }); process.exit(0); }
    const res = await fetch(cfg.driveUrl, { method: "POST", redirect: "follow", signal: AbortSignal.timeout(60000),
      headers: { "content-type": "text/plain;charset=utf-8" }, body: JSON.stringify({ key: cfg.driveKey, lessons: out }) });
    const r = JSON.parse(await res.text());
    if (!r.ok) throw new Error(`업로드 실패: ${r.error || res.status}`);
    writeJSON(PATHS.backup, { version: 1, exportedAt: r.savedAt || new Date().toISOString(), lessons: out });
    print({ ok: true, uploaded: true, changed: n, count: r.count });
  } else {
    const lessons = lessonsOf(readJSON(PATHS.backup, null));
    if (!lessons) throw new Error("레슨로그_백업.json 이 없습니다 (fetch.mjs 먼저)");
    const { out } = applyStore(lessons, store);
    const pending = out.filter(l => needsScore(l, store));
    const groups = {};
    pending.forEach(l => { (groups[`${l.academy}|${l.student}`] ||= []).push(l.id); });
    const line = (l, mark) => `${mark} id=${l.id} ${l.date} ${l.level || ""}| ${asStr(l.content).replace(/\s+/g, " ")}`
      + (l.homework ? ` ||과제: ${asStr(l.homework).replace(/\s+/g, " ")}` : "") + (l.memo ? ` ||메모: ${asStr(l.memo).replace(/\s+/g, " ")}` : "")
      + (l.wrist ? ` ||손목템포 ${l.wrist}` : "") + ((l.tempos || []).length ? ` ||곡템포 ${l.tempos.map(t => `${t.song} ${t.bpm}`).join(", ")}` : "")
      + (l.skillsBy === "ai" && l.skills && mark === "[참고]" ? ` ||점수 ${SKILL_KEYS.map(k => `${k}${l.skills[k]}`).join(" ")}` : "");
    const text = Object.entries(groups).map(([key, ids]) => {
      const [academy, student] = key.split("|");
      const hist = out.filter(l => !isMeta(l) && l.student === student && l.academy === academy).sort((a, b) => a.date.localeCompare(b.date));
      return `## ${academy} ${student}\n` + hist.map(l => line(l, ids.includes(l.id) ? "[평가]" : "[참고]")).join("\n");
    }).join("\n\n");
    const file = join(WORK, "skills_pending.txt");
    writeText(file, text);
    print({ ok: true, pending: pending.length, students: Object.keys(groups).length, file: pending.length ? file : null, stored: Object.keys(store).length });
  }
} catch (e) {
  print({ ok: false, error: String(e.message || e) });
  process.exit(1);
}
