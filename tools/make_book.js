// Builds a printable 6 x 9 in book (PDF) from the site's data.
// Usage: node tools/make_book.js [sample]
//   sample (default): Part 1 (the gospel paths) and one Answers chapter -> print/book-sample.pdf
// Needs Playwright (already installed here).

const { chromium } = require("playwright");
const fs = require("fs");
const vm = require("vm");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const OUT = path.join(ROOT, "print");

// ---- load data/*.js the same way the site does
const ctx = { window: {} };
ctx.window.DATA = {};
ctx.DATA = ctx.window.DATA;
vm.createContext(ctx);
const html = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
for (const [, f] of html.matchAll(/src="(data\/[^"]+\.js)"/g)) {
  vm.runInContext(fs.readFileSync(path.join(ROOT, f), "utf8").replace(/^window\.DATA = window\.DATA \|\| \{\};/m, ""), ctx);
}
const D = ctx.DATA;
const verseText = Object.fromEntries(D.verses.map((v) => [v.ref, v.text]));
const titleOf = (link) => {
  const [sec, id] = link.split("/");
  const list = { objections: D.objections, people: D.worldviews, paths: D.paths, skills: D.skills, evidence: D.evidence, convictions: D.convictions, openers: D.openers, books: D.books, talking: D.talking }[sec] || [];
  const it = list.find((x) => x.id === id);
  if (!it) return id;
  return sec === "objections" ? `“${it.title}”` : it.title.replace(/[“”]/g, "");
};

// ---- text helpers
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const inline = (s) =>
  esc(s)
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/\*(.+?)\*/g, "<em>$1</em>")
    .replace(/\[\[([^\]]+)\]\]/g, '<span class="ref">$1</span>')
    .replace(/\{\{([^|}]+)\|([^}]+)\}\}/g, '<span class="xref">$1</span>');
function md(text) {
  const out = [];
  for (const block of String(text || "").trim().split(/\n\s*\n/)) {
    const lines = block.split("\n");
    if (lines.every((l) => /^\s*- /.test(l))) {
      out.push("<ul>" + lines.map((l) => `<li>${inline(l.replace(/^\s*- /, ""))}</li>`).join("") + "</ul>");
    } else if (lines.every((l) => /^\s*\d+\. /.test(l))) {
      const start = parseInt(lines[0], 10);
      out.push(`<ol start="${start}">` + lines.map((l) => `<li>${inline(l.replace(/^\s*\d+\. /, ""))}</li>`).join("") + "</ol>");
    } else if (lines.length > 1 && lines.slice(1).every((l) => /^\s*- /.test(l))) {
      out.push(`<p>${inline(lines[0])}</p><ul>` + lines.slice(1).map((l) => `<li>${inline(l.replace(/^\s*- /, ""))}</li>`).join("") + "</ul>");
    } else out.push(`<p>${inline(lines.join(" "))}</p>`);
  }
  return out.join("");
}
// Same rule as the site: a bold phrase ending in ":" or "." starts a section
function splitNotes(text) {
  const secs = [];
  for (const b of String(text || "").trim().split(/\n\s*\n/)) {
    const m = b.match(/^\*\*(.{2,90}?)\*\*\s*(\([^)]{1,40}\))?([:.])?\s*/);
    const isHead = m && (/[:.][”"']?$/.test(m[1]) || m[3]);
    if (isHead) secs.push({ h: m[1].replace(/[:.,]\s*$/, "") + (m[2] ? " " + m[2] : ""), body: b.slice(m[0].length) });
    else if (secs.length) secs[secs.length - 1].body += "\n\n" + b;
    else secs.push({ h: "", body: b });
  }
  return secs;
}
const versesBlock = (refs, label = "Verses") =>
  refs && refs.length
    ? `<div class="verses"><div class="vlabel">${label}</div>${refs
        .map((r) => `<p><span class="vref">${esc(r)}</span> ${esc(verseText[r] || "")}</p>`)
        .join("")}</div>`
    : "";
const sayBox = (say) => (say && say.length ? `<div class="say"><div class="blabel">Say</div>${[].concat(say).map((s) => `<p>${inline(s)}</p>`).join("")}</div>` : "");
const askBox = (ask) => (ask ? `<div class="ask"><div class="blabel">Ask</div><p>${inline(ask)}</p></div>` : "");

// ---- a gospel path as a chapter
function pathChapter(p, n) {
  const main = p.parts.filter((x) => !x.detour);
  const side = p.parts.filter((x) => x.detour);
  const stepNo = (i) => i + 1;
  const go = (b) => (b.go.startsWith("step:") ? `go to ${p.parts[+b.go.slice(5) - 1]?.detour ? "side step" : "step"} ${b.go.slice(5)}` : `see ${titleOf(b.go)}`);
  const step = (s, label) => `
    <section class="step">
      <h3><span class="num">${label}</span>${inline(s.heading)}</h3>
      ${sayBox(s.say)}${askBox(s.ask)}
      ${s.body ? `<div class="prose">${md(s.body)}</div>` : ""}
      ${versesBlock(s.verses)}
      ${s.branches && s.branches.length ? `<div class="branches"><div class="vlabel">If they say</div><ul>${s.branches
        .map((b) => `<li><strong>${inline(b.if)}</strong>${b.then ? ` <span class="then">Ask: ${inline(b.then)}</span>` : ""} <span class="go">${go(b)}</span></li>`)
        .join("")}</ul></div>` : ""}
    </section>`;
  return `
    <section class="chapter">
      <div class="chap-no">Chapter ${n}</div>
      <h1>${esc(p.title)}</h1>
      ${p.sources && p.sources.length ? `<div class="sources">From ${esc(p.sources.join(", "))}</div>` : ""}
      <div class="prose lead">${md(p.summary)}</div>
      ${main.map((s, i) => step(s, stepNo(i))).join("")}
      ${side.length ? `<h2 class="sub">Side steps</h2><p class="note">Use these when they push back, then return to the main path.</p>${side.map((s, i) => step(s, "Side " + (main.length + i + 1))).join("")}` : ""}
    </section>`;
}

// ---- one answer (about two pages)
function answer(a) {
  const deep = splitNotes(a.deep);
  const talk = splitNotes(a.talk);
  return `
    <article class="answer">
      <div class="kicker">${esc(a.category)}</div>
      <h2>${esc(a.topic || a.title)}</h2>
      <div class="theysay">They say: <span>“${esc(a.title)}”</span></div>
      ${a.lead ? `<p class="lead">${inline(a.lead)}</p>` : ""}
      <div class="quick">
        ${a.inBrief ? `<p class="inbrief"><strong>In brief:</strong> ${inline(a.inBrief)}</p>` : ""}
        ${sayBox(a.oneLiner)}${askBox(a.askBack)}
      </div>
      ${a.alsoAsked && a.alsoAsked.length ? `<p class="also"><strong>Also asked:</strong> ${a.alsoAsked.map(esc).join("; ")}</p>` : ""}
      ${deep.map((s) => `${s.h ? `<h4>${inline(s.h)}</h4>` : ""}<div class="prose">${md(s.body)}</div>`).join("")}
      ${a.otherViews && a.otherViews.length ? `<h4>Other views</h4><ul class="views">${a.otherViews.map((v) => `<li><strong>${esc(v.name)}:</strong> ${inline(v.text)}</li>`).join("")}</ul>` : ""}
      ${talk.length ? `<div class="talk"><div class="vlabel">In conversation</div>${a.tip ? `<p><strong>Before you answer:</strong> ${inline(a.tip)}</p>` : ""}${talk
        .map((s) => `${s.h ? `<h5>${inline(s.h)}</h5>` : ""}<div class="prose">${md(s.body)}</div>`)
        .join("")}</div>` : ""}
      ${versesBlock(a.verses, "Verses to know")}
    </article>`;
}

const CSS = `
  @page { size: 6in 9in; margin: 0.7in 0.65in 0.75in 0.65in; }
  * { box-sizing: border-box; }
  body { font-family: "Bitstream Charter", "Liberation Serif", serif; font-size: 10.2pt; line-height: 1.45; color: #1c2430; margin: 0;
         -webkit-print-color-adjust: exact; print-color-adjust: exact; hyphens: auto; }
  h1, h2, h3, h4, h5, .kicker, .chap-no, .blabel, .vlabel, .num, .theysay, .sources, .part-no { font-family: "Inter", sans-serif; }
  p { margin: 0 0 0.55em; orphans: 3; widows: 3; }
  ul, ol { margin: 0 0 0.6em; padding-left: 1.2em; } li { margin-bottom: 0.2em; }
  strong { font-weight: 700; }
  .ref { white-space: nowrap; }
  .xref { font-style: italic; }
  .xref::before { content: "see "; font-style: normal; }
  /* title page */
  .title-page { height: 7.5in; display: flex; flex-direction: column; justify-content: center; text-align: center; break-after: page; }
  .title-page .rule { width: 1.2in; height: 3px; background: #a8741a; margin: 18px auto; }
  .title-page h1 { font-family: "Inter Display", "Inter", sans-serif; font-size: 30pt; line-height: 1.1; color: #14202e; margin: 0; font-weight: 800; }
  .title-page .subtitle { font-family: "Inter", sans-serif; font-size: 11pt; color: #5f6b7a; letter-spacing: 0.04em; }
  .title-page .ed { margin-top: 1.4in; font-family: "Inter", sans-serif; font-size: 8.5pt; color: #5f6b7a; text-transform: uppercase; letter-spacing: 0.12em; }
  .toc { break-after: page; } .toc h1 { font-size: 20pt; color: #14202e; margin: 0 0 18px; }
  .toc .part { font-family: "Inter", sans-serif; font-weight: 700; font-size: 9pt; text-transform: uppercase; letter-spacing: 0.1em; color: #a8741a; margin: 16px 0 6px; }
  .toc .row { margin: 0 0 4px 12px; display: flex; } .toc .pg { margin-left: auto; padding-left: 10px; font-family: "Inter", sans-serif; font-size: 9pt; } .toc .muted { color: #8a93a0; font-style: italic; }
  /* parts and chapters */
  @page part { margin: 0; }
  .part-page { page: part; width: 6in; height: 9in; display: flex; flex-direction: column; justify-content: center; break-before: page; break-after: page;
               background: #14202e; color: #f3ede2; padding: 0 0.75in; }
  .part-no { font-size: 9pt; letter-spacing: 0.2em; text-transform: uppercase; color: #e3b45c; }
  .part-page h1 { font-family: "Inter Display", "Inter", sans-serif; font-size: 28pt; margin: 8px 0 12px; font-weight: 800; }
  .part-page p { font-size: 10.5pt; color: #cfd6df; max-width: 3.8in; }
  .chapter { break-before: page; }
  .chap-no { font-size: 8.5pt; font-weight: 700; letter-spacing: 0.14em; text-transform: uppercase; color: #a8741a; }
  .chapter > h1 { font-size: 22pt; line-height: 1.15; color: #14202e; margin: 4px 0 4px; font-weight: 800; }
  .sources { font-size: 8.5pt; color: #5f6b7a; margin-bottom: 14px; }
  .lead { font-size: 10.8pt; }
  h2.sub { font-size: 13pt; color: #14202e; margin: 22px 0 4px; border-top: 1px solid #e6e0d6; padding-top: 12px; }
  .note { color: #5f6b7a; font-style: italic; }
  .step { margin-top: 16px; }
  .step h3 { font-size: 12.5pt; color: #14202e; margin: 0 0 8px; display: flex; align-items: baseline; gap: 8px; break-after: avoid; }
  .num { flex: none; display: inline-block; min-width: 20px; height: 20px; padding: 0 6px; border-radius: 10px; background: #14202e; color: #f3ede2;
         font-size: 8.5pt; line-height: 20px; text-align: center; font-weight: 700; }
  /* boxes */
  .say, .ask { border-radius: 6px; padding: 7px 10px 3px; margin: 0 0 8px; break-inside: avoid; }
  .say { background: #fbf1de; border-left: 3px solid #a8741a; }
  .ask { background: #e3f1f2; border-left: 3px solid #1f6f78; }
  .say p, .ask p { font-family: "Inter", sans-serif; font-size: 9.6pt; font-weight: 600; line-height: 1.35; margin-bottom: 4px; }
  .blabel, .vlabel { font-size: 7pt; font-weight: 800; letter-spacing: 0.14em; text-transform: uppercase; margin-bottom: 3px; }
  .say .blabel { color: #a8741a; } .ask .blabel { color: #1f6f78; } .vlabel { color: #5f6b7a; }
  .verses { border-top: 1px solid #e6e0d6; margin: 10px 0 8px; padding-top: 7px; font-size: 9pt; }
  .verses p { margin-bottom: 4px; } .vref { font-family: "Inter", sans-serif; font-weight: 700; font-size: 8pt; color: #14202e; margin-right: 3px; }
  .branches { background: #f6f3ee; border-radius: 6px; padding: 7px 10px 2px; font-size: 9pt; break-inside: avoid; }
  .branches ul { list-style: none; padding: 0; } .branches li { margin-bottom: 4px; }
  .then { color: #1f6f78; } .go { font-family: "Inter", sans-serif; font-size: 7.8pt; font-weight: 700; color: #a8741a; white-space: nowrap; }
  .go::before { content: "\\2192\\00a0"; }
  /* answers */
  .answer { break-before: page; }
  .chapter + .answer, .chapter .answer:first-of-type { break-before: auto; }
  .kicker { font-size: 7.5pt; font-weight: 700; letter-spacing: 0.14em; text-transform: uppercase; color: #a8741a; }
  .answer h2 { font-size: 17pt; line-height: 1.15; color: #14202e; margin: 2px 0 2px; font-weight: 800; }
  .theysay { font-size: 9pt; color: #5f6b7a; margin-bottom: 10px; } .theysay span { color: #14202e; font-weight: 600; }
  .quick { margin: 8px 0 10px; }
  .inbrief { font-size: 9.8pt; background: #f6f3ee; border-radius: 6px; padding: 7px 10px; }
  .also { font-size: 8.8pt; color: #5f6b7a; }
  .answer h4 { font-family: "Inter", sans-serif; font-size: 10pt; color: #14202e; margin: 12px 0 4px; break-after: avoid; }
  .views { font-size: 9pt; }
  .talk { background: #fdfaf4; border: 1px solid #efe5d2; border-radius: 6px; padding: 9px 11px 3px; margin-top: 12px; font-size: 9.4pt; }
  .talk h5 { font-family: "Inter", sans-serif; font-size: 9pt; margin: 8px 0 3px; color: #14202e; break-after: avoid; }
`;

let PAGES = {};
const pg = (key) => `<span class="pg">${PAGES[key] || ""}</span>`;
const norm = (t) => t.replace(/\s+/g, " ").replace(/[’']/g, "'").toLowerCase();
async function render(doc, file, browser) {
  const page = await browser.newPage();
  await page.setContent(doc, { waitUntil: "load" });
  await page.pdf({
    path: file, width: "6in", height: "9in", printBackground: true, preferCSSPageSize: true, displayHeaderFooter: true,
    headerTemplate: "<span></span>",
    footerTemplate: `<div style="width:100%;text-align:center;font-family:Inter,sans-serif;font-size:7pt;color:#8a93a0;"><span class="pageNumber"></span></div>`,
  });
  await page.close();
}
async function build() {
  const wom = D.paths.find((p) => p.id === "way-of-the-master");
  const road = D.paths.find((p) => p.id === "romans-road");
  const cat = "Church & Christians";
  const answers = D.objections.filter((a) => a.category === cat);
  const body = `
    <div class="title-page">
      <div class="subtitle">A Handbook for Sharing the Gospel</div>
      <div class="rule"></div>
      <h1>Ready to Answer</h1>
      <div class="rule"></div>
      <div class="subtitle">“...always being ready to make a defense to everyone who asks you to give an account for the hope that is in you” (1 Peter 3:15)</div>
      <div class="ed">Sample chapters</div>
    </div>
    <div class="toc">
      <h1>Contents</h1>
      <div class="part">Part 1: The Message</div>
      <div class="row">1. ${esc(wom.title)}${pg("Chapter 1")}</div><div class="row">2. ${esc(road.title)}${pg("Chapter 2")}</div>
      <div class="part">Part 2: Skills</div><div class="row muted">Not in this sample</div>
      <div class="part">Part 3: Answers</div><div class="row">3. ${esc(cat)}${pg("Chapter 3")}</div>
      ${answers.map((a) => `<div class="row" style="margin-left:24px">“${esc(a.title)}”${pg("They say: “" + a.title + "”")}</div>`).join("")}
      <div class="part">Part 4: People</div><div class="row muted">Not in this sample</div>
      <div class="part">Part 5: Reasons to Believe</div><div class="row muted">Not in this sample</div>
      <div class="part">Part 6: The Bible</div><div class="row muted">Not in this sample</div>
    </div>
    <div class="part-page"><div class="part-no">Part 1</div><h1>The Message</h1><p>Use the Law to show people their need, then give them the good news of what Jesus did.</p></div>
    ${pathChapter(wom, 1)}
    ${pathChapter(road, 2)}
    <div class="part-page"><div class="part-no">Part 3</div><h1>Answers</h1><p>What people say back, and how to respond. Each answer opens with a line to say and a question to ask, then the study notes.</p></div>
    <section class="chapter"><div class="chap-no">Chapter ${3}</div><h1>${esc(cat)}</h1>
      <p class="lead">Questions about the church, Christians, and why believers gather. Most come from real hurt or real confusion, so listen before you answer.</p></section>
    ${answers.map(answer).join("")}
  `;
  return `<!doctype html><html><head><meta charset="utf-8"><style>${CSS}</style></head><body>${body}</body></html>`;
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });
  const file = path.join(OUT, "book-sample.pdf");
  const browser = await chromium.launch();
  // pass 1: lay out, then find which page each heading landed on
  await render(await build(), file, browser);
  const text = require("child_process").execFileSync("pdftotext", ["-layout", file, "-"]).toString().split("\f");
  const keys = ["Chapter 1", "Chapter 2", "Chapter 3", ...D.objections.map((a) => "They say: “" + a.title + "”")];
  for (const k of keys) {
    const i = text.findIndex((t, n) => n > 2 && norm(t).includes(norm(k)));
    if (i >= 0) PAGES[k] = i + 1;
  }
  // pass 2: same layout, now with page numbers in the contents
  await render(await build(), file, browser);
  await browser.close();
  console.log("wrote print/book-sample.pdf");
}
main();
