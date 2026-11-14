// Tracks the teacher's score PDFs and stores Claude's analysis of each one.
//   node scores.mjs                         list PDFs; report new/changed ones needing analysis
//   node scores.mjs --save "<name>" --json <file>   store the analysis for one score
// The folder comes from _데이터\설정.json "scoresDir".
import { readdirSync, statSync, existsSync } from "node:fs";
import { join, relative } from "node:path";
import {
  PATHS, LEVELS, asArr, asStr, readJSON, writeJSON, scoreName, loadScores, parseArgs, print,
} from "./lib.mjs";

const args = parseArgs(process.argv.slice(2));
const cfg = readJSON(PATHS.config, {});
const dir = cfg.scoresDir;
if (!dir || !existsSync(dir)) {
  print({ ok: false, error: `악보 폴더가 설정되지 않았거나 없습니다: ${dir || "(설정.json에 scoresDir 없음)"}` });
  process.exit(2);
}

const walk = (d) => readdirSync(d, { withFileTypes: true }).flatMap(e =>
  e.isDirectory() ? walk(join(d, e.name)) : /\.pdf$/i.test(e.name) ? [join(d, e.name)] : []);
const files = walk(dir);
const index = loadScores();

if (typeof args.save === "string") {
  const name = args.save;
  const path = files.find(f => scoreName(f) === name);
  if (!path) { print({ ok: false, error: `악보를 찾을 수 없습니다: ${name}` }); process.exit(2); }
  let a;
  try { a = readJSON(args.json, null); } catch (e) { print({ ok: false, error: `분석 JSON을 읽을 수 없습니다: ${e.message}` }); process.exit(2); }
  if (!a || typeof a !== "object") { print({ ok: false, error: "분석 JSON이 비었습니다" }); process.exit(2); }
  const st = statSync(path);
  index[name] = {
    file: relative(dir, path), mtimeMs: st.mtimeMs, size: st.size,
    analysis: {
      title: asStr(a.title).trim(), artist: asStr(a.artist).trim(),
      tempo: asStr(a.tempo).trim(), timeSignature: asStr(a.timeSignature).trim(),
      level: LEVELS.includes(a.level) ? a.level : "",
      sections: asArr(a.sections).map(asStr).filter(Boolean),
      techniques: asArr(a.techniques).map(asStr).filter(Boolean),
      summary: asStr(a.summary).trim(),
      teachingPoints: asArr(a.teachingPoints).map(asStr).filter(Boolean),
      unfinished: !!a.unfinished,
    },
    analyzedAt: new Date().toISOString(),
  };
  writeJSON(PATHS.scoresIndex, index);
  print({ ok: true, saved: name });
} else {
  const present = new Set(files.map(scoreName));
  const pending = files.filter(f => {
    const e = index[scoreName(f)];
    const st = statSync(f);
    return !e?.analysis || e.mtimeMs !== st.mtimeMs || e.size !== st.size;
  }).map(f => ({ name: scoreName(f), path: f }));
  const removed = Object.keys(index).filter(k => !present.has(k));
  removed.forEach(k => { delete index[k]; });
  if (removed.length) writeJSON(PATHS.scoresIndex, index);
  print({ ok: true, dir, total: files.length, analyzed: files.length - pending.length, pending, removed });
}
