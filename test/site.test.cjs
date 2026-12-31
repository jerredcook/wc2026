/* Checks on the shipped files themselves: the pages must parse, every button
   must call something that exists, every file the app points at must be there,
   and the committed data must be well-formed. These catch the "typo that
   breaks the page on everyone's phone" class of mistake before it deploys. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ROOT = path.join(__dirname, "..");
const read = f => fs.readFileSync(path.join(ROOT, f), "utf8");
const exists = f => fs.existsSync(path.join(ROOT, f));
const inline = html => [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m => m[1]);

for (const page of ["index.html", "worldcup.html", "womens-world-cup.html"]) {
  test(`${page}: every inline script parses`, () => {
    for (const src of inline(read(page))) new Function(src);
  });
}

test("index.html: every onclick / ontoggle calls a function that exists", () => {
  const html = read("index.html"), code = inline(html).join("\n") + read("js/core.js");
  const calls = new Set();
  for (const m of html.matchAll(/on(?:click|toggle)="([^"]*)"/g))
    for (const c of m[1].matchAll(/(?:^|[;\s(])([A-Za-z_$][\w$]*)\(/g)) calls.add(c[1]);
  const builtin = new Set(["if", "function"]);
  for (const name of calls) {
    if (builtin.has(name)) continue;
    assert.ok(new RegExp(`function ${name}\\(|(?:const|let) ${name} =`).test(code), `handler calls ${name}(), which is not defined`);
  }
  assert.ok(calls.size > 8, "expected to find the app's handlers");
});

test("index.html: an element hidden with the hidden attribute is not forced visible by its class", () => {
  const html = read("index.html"), css = html.match(/<style>([\s\S]*?)<\/style>/)[1];
  for (const m of html.matchAll(/<(\w+)[^>]*class="([^"]*)"[^>]*\shidden[\s>]/g)) {
    for (const cls of m[2].split(/\s+/)) {
      const sets = new RegExp(`\\.${cls}\\{[^}]*display:`).test(css), guarded = new RegExp(`\\.${cls}\\[hidden\\]\\{display:none`).test(css);
      assert.ok(!sets || guarded, `.${cls} sets display, so [hidden] needs its own rule`);
    }
  }
});

test("every local file the app refers to exists", () => {
  const html = read("index.html") + read("worldcup.html") + read("womens-world-cup.html");
  for (const m of html.matchAll(/(?:src|href)="([^"#?:]+\.(?:js|png|svg|webmanifest|html|json))"/g)) assert.ok(exists(m[1]), `missing file: ${m[1]}`);
  const man = JSON.parse(read("manifest.webmanifest"));
  for (const i of man.icons) assert.ok(exists(i.src), `manifest icon missing: ${i.src}`);
  assert.ok(man.name && man.start_url && man.icons.some(i => i.sizes === "512x512"), "manifest needs a name, a start URL and a 512px icon");
  const shell = JSON.parse(read("sw.js").match(/const SHELL = (\[[^\]]*\]);/)[1]);
  for (const f of shell) assert.ok(f === "./" || exists(f), `service worker shell lists a missing file: ${f}`);
  assert.ok(shell.includes("./js/core.js"), "the core script must be available offline");
});

for (const key of ["women", "men"]) {
  test(`data/usa/${key}.json is well-formed`, async () => {
    const { validate } = await import("../scripts/build-usa.mjs");
    const d = JSON.parse(read(`data/usa/${key}.json`));
    assert.deepEqual(validate(d, null), []);
    assert.ok(!isNaN(Date.parse(d.updated)));
    const text = read(`data/usa/${key}.ics`);
    assert.ok(text.startsWith("BEGIN:VCALENDAR") && text.trimEnd().endsWith("END:VCALENDAR"));
    assert.equal(text.split("BEGIN:VEVENT").length, text.split("END:VEVENT").length);
  });
}

test("hand-written files: editorial.json and ahead.json", () => {
  const ed = JSON.parse(read("data/usa/editorial.json"));
  for (const [k, v] of Object.entries(ed)) {
    if (k === "_note") continue;
    if (k === "comps") { for (const c of Object.values(v)) assert.ok(c.how && c.history, "each competition needs 'how' and 'history'"); continue; }
    assert.match(k, /^\d+$/, "match entries are keyed by event id");
    assert.ok(typeof v.stakes === "string" && v.stakes.length > 20);
  }
  const ah = JSON.parse(read("data/usa/ahead.json"));
  for (const x of ah.items) {
    assert.ok(["women", "men"].includes(x.team) && /^\d{4}-\d{2}-\d{2}$/.test(x.date) && x.what, "bad entry: " + JSON.stringify(x));
    if (x.to) assert.ok(x.to >= x.date);
  }
});

/* ── Workflows ──
   A push made by a workflow does not start other workflows. So any job that
   commits data has to start the deploy itself, or the data is never published
   (this went unnoticed from the switch to workflow deploys until Nov 2026). */
test("every workflow that pushes also starts the deploy, and is allowed to", () => {
  const dir = path.join(ROOT, ".github", "workflows");
  let pushers = 0;
  for (const f of fs.readdirSync(dir)) {
    const y = fs.readFileSync(path.join(dir, f), "utf8");
    if (!/^\s*git push\s*$/m.test(y)) continue;
    pushers++;
    assert.match(y, /gh workflow run deploy-pages\.yml/, `${f} pushes but never starts the deploy`);
    assert.match(y, /for try in 1 2 3 4 5; do\s+gh workflow run deploy-pages\.yml --ref main && exit 0\s[^]*?\bdone\s+exit 1/, `${f} should try again when GitHub cannot start the deploy, and fail if it never can`);
    assert.match(y, /^\s*actions: write/m, `${f} needs "actions: write" to start the deploy`);
    assert.match(y, /echo "pushed=true" >> "\$GITHUB_OUTPUT"/, `${f} should record that it pushed`);
  }
  assert.ok(pushers >= 2, "expected the data workflows to be found");
  const deploy = fs.readFileSync(path.join(dir, "deploy-pages.yml"), "utf8");
  assert.match(deploy, /workflow_dispatch/, "the deploy must be startable by other workflows");
  assert.match(deploy, /node scripts\/build-id\.mjs > build\.json/, "the deploy writes the build fingerprint");
  assert.ok(deploy.indexOf("build-id.mjs") < deploy.indexOf("upload-pages-artifact"), "the fingerprint is written before the site is uploaded");
});

test("Google Search Console's ownership file is in place, exactly as Google wrote it", () => {
  /* The owner proved the site is theirs to Google with this file (2026-12-31), for the address https://jerredcook.github.io/wc2026/.
     Google reads it again from time to time: if it is deleted, renamed or edited, the owner loses the search data.
     It has to sit at the top of the site, beside the sitemap it lets them submit. */
  assert.equal(read("googleed13ea0531007a68.html"), "google-site-verification: googleed13ea0531007a68.html");
  assert.ok(exists("sitemap.xml"));
});

test("every scheduled workflow can also be started by hand", () => {
  const dir = path.join(ROOT, ".github", "workflows");
  for (const f of fs.readdirSync(dir)) {
    const y = fs.readFileSync(path.join(dir, f), "utf8");
    if (/^\s*schedule:/m.test(y)) assert.match(y, /workflow_dispatch/, `${f} is scheduled but cannot be run manually`);
  }
});

test("a workflow step written on one line has nothing in it that YAML reads as something else", () => {
  /* `run: echo "see the first step: nothing was written"` is not a command to YAML: the colon and space inside make
     the line a mapping, the whole file fails to load, and GitHub quietly stops running the workflow. (Written that
     way on 2026-12-31 and caught by hand before it was pushed; no test would have noticed.) A step with a ": " or
     a " #" in it goes on its own lines under "run: |". */
  const dir = path.join(ROOT, ".github", "workflows");
  let n = 0;
  for (const f of fs.readdirSync(dir)) {
    for (const m of fs.readFileSync(path.join(dir, f), "utf8").matchAll(/^\s*(?:-\s+)?(?:run|name|if):[ \t]+(?![|>'"\[{])(.+)$/gm)) {
      n++;
      assert.ok(!/: /.test(m[1]) && !/:$/.test(m[1].trim()), `${f}: "${m[1].trim().slice(0, 60)}" has a colon and a space in it; put it under "run: |" or in quotes`);
      assert.ok(!/\s#/.test(m[1].replace(/\s+#[^"']*$/, "")), `${f}: "${m[1].trim().slice(0, 60)}" has a " #" in the middle of it`);
    }
  }
  assert.ok(n >= 30, "expected to find the workflows' one-line steps (found " + n + ")");
});

test("data files say when the feeds were last checked, and it is not before 'updated'", () => {
  for (const t of ["men", "women"]) {
    const d = JSON.parse(read(`data/usa/${t}.json`));
    assert.ok(d.checked, `${t}.json has no 'checked' time, so the app cannot tell when its information is old`);
    assert.ok(!isNaN(Date.parse(d.checked)), `${t}.json: checked is not a time`);
    assert.ok(Date.parse(d.checked) >= Date.parse(d.updated), `${t}.json: checked is earlier than updated`);
  }
});

/* ── Supply chain ── */
test("every GitHub action is pinned to an exact commit, with its version noted", () => {
  const dir = path.join(ROOT, ".github", "workflows");
  let n = 0;
  for (const f of fs.readdirSync(dir)) {
    for (const m of fs.readFileSync(path.join(dir, f), "utf8").matchAll(/uses:\s*(\S+)(.*)/g)) {
      n++;
      assert.match(m[1], /^[\w.-]+\/[\w.-]+@[0-9a-f]{40}$/, `${f}: "${m[1]}" should be pinned to a full commit id, not a tag`);
      // The label must stand alone. Dependabot rewrites it only then: a note written after
      // it left "v4.0.5" beside a 5.0.1 commit in December 2026.
      assert.match(m[2], /^\s*#\s*v\d+\.\d+\.\d+\s*$/, `${f}: after "${m[1]}" write the version and nothing else (# v1.2.3), so a reader knows what the commit is and updates keep the label right`);
    }
  }
  assert.ok(n >= 10, "expected to find the workflows' actions");
  assert.ok(exists(".github/dependabot.yml"), "Dependabot proposes updates to the pinned actions");
});

test("the pages load scripts only from this site", () => {
  for (const f of ["index.html", "worldcup.html", "womens-world-cup.html", "privacy.html", "usa.html"]) {
    for (const m of read(f).matchAll(/<script[^>]*\ssrc="([^"]+)"/g)) {
      assert.ok(!/^(https?:)?\/\//.test(m[1]), `${f} loads a script from another site: ${m[1]}`);
      assert.ok(exists(m[1].split("?")[0]), `${f} loads ${m[1]}, which does not exist`);
    }
  }
});

test("the visit-counting script is the copy that was reviewed", () => {
  /* js/count.js is GoatCounter's count.js (ISC licence), copied from https://gc.zgo.at/count.js
     on 2026-11-12 and read through before being served from here. To update it: download the
     new one, read the difference, replace the file and this fingerprint together. */
  const sum = require("node:crypto").createHash("sha256").update(fs.readFileSync(path.join(ROOT, "js", "count.js"))).digest("hex");
  assert.equal(sum, "792b7abd26c1fb6ae62906833e09a301251e2641816e69e4f95aba518f3fe3f0");
});

test("the World Cup page no longer calls the Anthropic API", () => {
  assert.ok(!/api\.anthropic\.com/.test(read("worldcup.html")));
  assert.ok(!/fetchLiveScores\s*\(/.test(read("worldcup.html")));
});

test("data files: the build's working flags never reach the published data", () => {
  for (const t of ["men", "women"]) {
    const d = JSON.parse(read(`data/usa/${t}.json`));
    for (const p of d.pool) assert.ok(!("unanswered" in p), `${t}.json: ${p.name} still carries a working flag`);
    assert.ok(d.pool.filter(p => p.rec.length).length >= d.pool.length * 0.5, `${t}.json: fewer than half the pool has club form`);
  }
});

test("every script the front page loads is in the offline shell and in the build fingerprint", async () => {
  const shell = /const SHELL = (\[[^\]]*\])/.exec(read("sw.js"))[1];
  const code = /export const CODE = (\[[^\]]*\])/.exec(read("scripts/build-id.mjs"))[1];
  const scripts = [...new Set([...(read("index.html") + read("ao.html")).matchAll(/<script[^>]*\ssrc="([^"]+)"/g)].map(m => m[1]))];
  assert.ok(scripts.includes("js/core.js") && scripts.includes("js/qr.js") && scripts.includes("js/ao.js"));
  for (const f of ["ao.html", "ao.webmanifest"]) { assert.ok(shell.includes(`"./${f}"`), f + " is not in the offline shell"); assert.ok(code.includes(`"${f}"`), f + " is not in the build fingerprint"); }
  for (const f of scripts.filter(f => f !== "js/count.js")) {
    assert.ok(shell.includes(`"./${f}"`), `${f} is not in the service worker's offline shell: the installed app would break offline`);
    assert.ok(code.includes(`"${f}"`), `${f} is not in the build fingerprint: open copies would not notice it changing`);
  }
});

test("the challenge dialog: every control it needs is in the page", () => {
  const html = read("index.html"), dlg = /<dialog id="duel"[\s\S]*?<\/dialog>/.exec(html);
  assert.ok(dlg, "the challenge dialog is missing");
  for (const id of ["duelName", "duelInput", "duelBody", "duelText", "duelQr", "duelSend", "duelWho"]) assert.ok(dlg[0].includes(`id="${id}"`), `#${id} is missing from the dialog`);
  assert.match(dlg[0], /<input id="duelInput" maxlength="16"/, "the name field is limited to 16 characters");
  assert.match(dlg[0], /<div id="duelBody" hidden>/, "the QR part starts hidden");
  assert.match(read("privacy.html"), /Challenging a friend/, "the privacy policy explains what a challenge link carries");
});

test("every committed calendar file ends its lines the way the calendar format requires (CRLF)", () => {
  const fs = require("node:fs"), path = require("node:path"), root = path.join(__dirname, "..");
  const files = ["women", "men", "all"].map(f => "data/usa/" + f + ".ics").concat(fs.readdirSync(path.join(root, "data/ao/cal")).filter(f => f.endsWith(".ics")).map(f => "data/ao/cal/" + f));
  assert.ok(files.length > 200);
  for (const f of files) {
    const s = fs.readFileSync(path.join(root, f), "latin1");
    assert.ok(s.startsWith("BEGIN:VCALENDAR\r\n") && s.endsWith("END:VCALENDAR\r\n"), f + " does not start and end as a calendar file");
    assert.ok(!/(^|[^\r])\n/.test(s), f + " has a line that ends without a carriage return: some calendar apps reject that");
  }
});

test("no style name is defined twice: a second rule for the same name silently restyles whatever used the first", () => {
  /* On Nov 18 2026 the match rows of a new section were given the class "wm", which already styled a 20px badge.
     Every row was drawn 20px wide. A rule that stands alone (".name{") may appear once per page; the one exception
     is the match card, whose second rule is its dark theme. */
  const fs = require("node:fs"), path = require("node:path"), root = path.join(__dirname, "..");
  for (const page of ["index.html", "ao.html", "worldcup.html", "womens-world-cup.html", "ao-sign.html", "privacy.html"]) {
    const html = fs.readFileSync(path.join(root, page), "utf8"), css = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map(m => m[1]).join("\n")
      .replace(/@(?:media|supports)[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, "");     // a rule inside @media is an adjustment for a screen size, not a second definition
    const seen = {};
    for (const m of css.matchAll(/(?:^|[}\n])\s*\.([A-Za-z0-9_-]+)\s*\{/g)) seen[m[1]] = (seen[m[1]] || 0) + 1;
    /* The World Cup page adds to some of its own rules further down (a "small screens and tap targets" block): the same
       component, styled in two places. Those names are listed here; any other name defined twice is two different
       things sharing a name, as "sc-row" was until Nov 19 2026 (top scorers, and the group-stage "what needs to happen" rows). */
    const sameThing = page === "worldcup.html" ? ["grid", "st-grid", "st-card", "pk-row", "rs-modes", "rs-collapse", "rs-rname", "dg-line", "td-row", "td-game", "td-meta"] : ["hero"];
    const twice = Object.keys(seen).filter(k => seen[k] > 1 && !sameThing.includes(k));
    assert.deepEqual(twice, [], page + " defines these style names more than once: " + twice.join(", "));
  }
});
