import { build } from "esbuild";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

// score notes for the app (title, tempo, sections, teaching points) come from the PC-side
// analysis of the score PDFs; the PDFs themselves never go into this public repository
const ANALYSIS = join(homedir(), "Documents", "레슨로그", "_데이터", "악보_분석.json");
if (existsSync(ANALYSIS)) {
  const raw = JSON.parse(readFileSync(ANALYSIS, "utf8"));
  const scores = Object.values(raw).map(v => v && v.analysis).filter(a => a && a.title)
    .map(a => ({ title: a.title, artist: a.artist || "", tempo: a.tempo || "", time: a.timeSignature || "",
      level: a.level || "", sections: a.sections || [], techniques: a.techniques || [],
      summary: a.summary || "", points: a.teachingPoints || [] }));
  writeFileSync("src/scores.json", JSON.stringify(scores, null, 1), "utf8");
  console.log("scores.json:", scores.length, "scores");
}

// build id (local time): the app compares it with the live page to notice a newer version
const d = new Date(), z = (n) => String(n).padStart(2, "0");
const BUILD_ID = `${d.getFullYear()}.${z(d.getMonth() + 1)}.${z(d.getDate())}-${z(d.getHours())}${z(d.getMinutes())}`;

const result = await build({
  entryPoints: ["src/main.jsx"],
  bundle: true,
  minify: true,
  format: "iife",
  write: false,
  jsx: "automatic",
  define: { "process.env.NODE_ENV": '"production"', __BUILD_ID__: JSON.stringify(BUILD_ID) },
  logLevel: "info",
});

let js = result.outputFiles[0].text;
// keep inline <script> valid
js = js.replaceAll("</script", "<\\/script");

const template = readFileSync("template.html", "utf8");
const html = template.replace("__BUILD_ID__", BUILD_ID).replace("/*__BUNDLE__*/", () => js);
writeFileSync("index.html", html, "utf8");
console.log("index.html written:", (html.length / 1024).toFixed(0), "KB", "build", BUILD_ID);
