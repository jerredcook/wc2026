/* The whole app in a real browser: serve the site, open it in headless Chrome,
   and check that it boots and every section fills in from the committed data.
   This is the one test that exercises the real DOM, the script tags, the file
   paths and the redirect together. (It reads the page's structure, not its
   pixels: whether a rule in the stylesheet overrides [hidden] is checked in
   site.test.cjs.)

   It needs no packages: it uses whatever Chrome is installed (GitHub's runners
   have one) and is skipped where there is none. The live score feed may or may
   not be reachable from the test machine; nothing here depends on it. */
const test = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");
const { execFile } = require("node:child_process");

const ROOT = path.join(__dirname, "..");
const CHROME = [process.env.CHROME_BIN, "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome", "/usr/bin/google-chrome-stable", "/usr/bin/chromium-browser", "/usr/bin/chromium"]
  .find(p => p && fs.existsSync(p));
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".json": "application/json", ".png": "image/png", ".svg": "image/svg+xml", ".webmanifest": "application/manifest+json", ".ics": "text/calendar" };
const ANDROID = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36";
const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

let server, base;
test.before(async () => {
  if (!CHROME) return;
  server = http.createServer((req, res) => {
    let p = decodeURIComponent(req.url.split("?")[0]); if (p.endsWith("/")) p += "index.html";
    const file = path.join(ROOT, p);
    if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) { res.writeHead(404); res.end("not found"); return; }
    res.writeHead(200, { "Content-Type": TYPES[path.extname(file)] || "application/octet-stream" });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise(r => server.listen(0, "127.0.0.1", r));
  base = "http://127.0.0.1:" + server.address().port;
});
test.after(() => { if (server) server.close(); });

/* The page as the browser built it, with script source removed so the
   assertions only see what is on screen. Chrome must run asynchronously: the
   test's own web server lives in this process and has to keep answering. */
function chrome(url, ua) {
  return new Promise(resolve => {
    execFile(CHROME, ["--headless=new", "--no-sandbox", "--disable-gpu", "--hide-scrollbars", "--user-agent=" + (ua || ANDROID),
      "--window-size=1000,3400", "--virtual-time-budget=12000", "--dump-dom", url], { encoding: "utf8", timeout: 60000, maxBuffer: 64 * 1024 * 1024 },
      (err, stdout, stderr) => resolve({ stdout: stdout || "", note: String((err && err.message) || stderr || "").slice(0, 300) }));
  });
}
async function open(urlPath, ua) {
  let r = await chrome(base + urlPath, ua);
  for (let again = 0; again < 2 && r.stdout.length < 500; again++) r = await chrome(base + urlPath, ua);   // up to two more tries: a cold browser start can time out
  assert.ok(r.stdout.length > 500, "the browser produced no page: " + r.note);
  return r.stdout.replace(/<script[\s\S]*?<\/script>/g, "").replace(/<style[\s\S]*?<\/style>/g, "");
}
const section = (dom, id) => { const i = dom.indexOf(`id="${id}"`); assert.ok(i >= 0, `#${id} is not in the page`); return dom.slice(i, i + 60000); };
const opts = { skip: CHROME ? false : "no Chrome on this machine", timeout: 240000 };

test("the app boots in a real browser and every section fills in", opts, async () => {
  const dom = await open("/?capday");
  assert.ok(!dom.includes("couldn't be shown"), "a section failed to draw");
  assert.equal((dom.match(/class="nu ?(on)?"/g) || []).length, 2, "both team tiles are drawn");
  assert.ok(dom.indexOf("Women &middot; next") < dom.indexOf("Men &middot; next") || dom.indexOf("Women · next") < dom.indexOf("Men · next"), "women first");
  for (const [id, mark] of [["hero", "What is this match?"], ["facts", "Did you know?"], ["facts", "Another one"], ["fixtures", "every upcoming match"], ["pool", "player pool"], ["results", "results"], ["world", "Other international matches"], ["poll", "Cap Day"]]) {
    assert.ok(section(dom, id).includes(mark), `#${id} does not contain "${mark}"`);
  }
  assert.match(section(dom, "hero"), /class="cd"|LIVE|Full time/, "the match card shows a countdown, a live badge or a final score");
  assert.match(dom, /<div class="card iostip" id="iosTip" hidden="">/, "the iPhone tip stays hidden on Android");
});

test("an iPhone gets the Add to Home Screen tip", opts, async () => {
  const dom = await open("/?capday", IPHONE);
  assert.match(dom, /<div class="card iostip" id="iosTip">/);
  assert.ok(dom.includes("Add to Home Screen"));
});

test("the sign for the bar fits on a phone screen and shows its QR code", opts, async () => {
  const r = await probe("url=/ao-sign.html&w=360&sections=");
  assert.equal(r.pageOverflow, 0, "the page scrolls sideways");
  assert.deepEqual(r.offScreen, []); assert.deepEqual(r.smallTargets, []); assert.deepEqual(r.brokenLocalImages, []); assert.equal(r.unlabelledImages, 0);
  assert.ok((await open("/ao-sign.html")).includes("Point your phone's camera here"));
});

test("old links still land on the app, and the other pages load", opts, async () => {
  assert.ok((await open("/usa.html")).includes('id="nextup"'), "usa.html should redirect to the app");
  const wc = await open("/worldcup.html");
  assert.ok(wc.includes("World Cup") && wc.includes("Back to matchday"));
  assert.ok((await open("/privacy.html")).includes("What AO Matchday does not do"));
});

/* ── Layout, measured in the browser (helpers/probe.html) ── */
async function probe(query) {
  const dom = await chrome(base + "/test/helpers/probe.html?" + query);
  const m = /<pre id="out">([\s\S]*?)<\/pre>/.exec(dom.stdout);
  assert.ok(m && m[1] !== "pending", "the layout probe did not finish: " + dom.note);
  const r = JSON.parse(m[1].replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"'));
  assert.ok(!r.error, "the layout probe failed: " + r.error);
  return r;
}
function checkLayout(r) {
  assert.equal(r.pageOverflow, 0, "the page scrolls sideways");
  assert.deepEqual(r.offScreen, [], "something sticks out past the edge of the screen");
  assert.deepEqual(r.squeezed, [], "text is spilling out of a box too small for it");
  assert.deepEqual(r.hiddenButShown, [], "something marked hidden is visible");
  assert.deepEqual(r.smallTargets, [], "a button is too small to tap comfortably (under 32px)");
  assert.deepEqual(r.unreachableRows, [], "a tappable row cannot be reached by keyboard or screen reader");
  assert.deepEqual(r.brokenLocalImages, [], "one of the app's own images is broken");
  assert.equal(r.unlabelledImages, 0, "an image has no alt text");
  assert.equal(r.notices, 0, "a section shows the failure notice");
  for (const [id, hgt] of Object.entries(r.sections)) assert.ok(hgt > 20, `#${id} is empty or missing (height ${hgt})`);
}
for (const w of [320, 360, 390, 768]) {
  test(`layout holds at ${w}px wide`, opts, async () => checkLayout(await probe("url=/%3Fcapday&w=" + w)));
}
test("the Did you know? card stays a card, not a page, on a small phone", opts, async () => {
  const r = await probe("url=/%3Fcapday&w=320");
  assert.ok(r.sections.facts > 120 && r.sections.facts < 340, `the card is ${r.sections.facts}px tall at 320px wide`);
});
test("layout holds for the women's view", opts, async () => checkLayout(await probe("url=/%3Fcapday%23women&w=360")));
for (const w of [320, 412]) {
  test(`layout holds at ${w}px wide with every folding section opened`, opts, async () => {
    const r = await probe("url=/%3Fcapday%23men&open=1&w=" + w);
    checkLayout(r);
    assert.ok(r.sections.pool > 1500 && r.sections.results > 300, "the sections were really opened: " + JSON.stringify(r.sections));
  });
}
test("the page as it opens is short: sections folded, a few screens in all", opts, async () => {
  const r = await probe("url=/%3Fcapday%23men&w=360");
  for (const id of ["stories", "pool", "fixtures", "results"]) assert.ok(r.sections[id] >= 44 && r.sections[id] < 90, `#${id} is one line when folded (${r.sections[id]}px)`);
});
const AO_IDS = "nextup,aoWatch,hero,aoChapters,stories,facts,pool,fixtures,results,poll";
test("AO Matchday: layout holds on a small phone, folded and with everything opened", opts, async () => {
  checkLayout(await probe("url=/ao.html%23men&w=320&sections=" + AO_IDS));     // as published today, with whatever the chapter has written
  const shut = await probe("url=/ao.html%23men&notes=0&w=320&sections=" + AO_IDS);     // the card's own size, with no note on it
  checkLayout(shut);
  assert.ok(shut.sections.aoWatch < 420, "the watch party card stays compact above the match card (" + shut.sections.aoWatch + "px)");
  assert.ok(shut.sections.aoChapters < 90, "the chapter finder is one line when folded");
  checkLayout(await probe("url=/ao.html%23men&open=1&w=320&sections=" + AO_IDS));
});
/* The World Cup page keeps most of its sections collapsed: measure it as it opens, and again with everything opened. */
const WC_OPEN = "rs-body,bk-body,sy-body,sc-body,sg-body,nw-body", WC_ALL = WC_OPEN + ",st-body,rk-body,hx-body,th-body,fr-body,sd-body,cd-body";
test("World Cup page: layout holds as it opens on a small phone", opts, async () => checkLayout(await probe("url=/worldcup.html&w=360&sections=" + WC_OPEN)));
for (const w of [320, 360, 390, 768]) {
  test(`World Cup page: layout holds at ${w}px wide with every section opened`, opts, async () => checkLayout(await probe("url=/worldcup.html&w=" + w + "&expand=1&sections=" + WC_ALL)));
}
/* The Women's World Cup page: as it opens (sections folded), and with every section and its parts opened. */
const CUP_IDS = "head,focus,groups,schedule,bracket,stadiums";
test("Women's World Cup page: layout holds as it opens on a small phone", opts, async () => checkLayout(await probe("url=/womens-world-cup.html&w=360&sections=" + CUP_IDS)));
for (const w of [320, 360, 390, 768]) {
  test(`Women's World Cup page: layout holds at ${w}px wide with every section opened`, opts, async () => checkLayout(await probe("url=/womens-world-cup.html&w=" + w + "&open=1&sections=" + CUP_IDS)));
}
test("a challenge link opens on the friend's call, in a real browser", opts, async () => {
  const men = JSON.parse(fs.readFileSync(path.join(ROOT, "data", "usa", "men.json"), "utf8")), m = men.fixtures[0];
  if (!m) return;   // nothing scheduled: there is no match to challenge on
  const dom = await open(`/#men&c=${m.id}~Jerred:2-0~${encodeURIComponent("<i>Sam</i>")}:1-1`);
  const hero = section(dom, "hero");
  assert.match(hero, /Jerred/, "the friend's call is in the match card");
  assert.match(hero, /iSami/, "a name with markup in it arrives as plain letters");
  assert.ok(!/<i>Sam<\/i>/.test(dom), "and never as markup");
  assert.ok(!dom.includes("couldn't be shown"));
});
test("layout holds on a small phone with a challenge on the card and the QR dialog open", opts, async () => {
  const r = await probe("url=/%3Fcapday&w=320&duel=1");
  if (!r.duel.match) return;
  assert.match(r.duel.board, /The challenge/); assert.match(r.duel.board, /Bartholomew-Jean/);
  if (r.duel.open) {               // before kickoff: the dialog is showing
    assert.ok(r.duel.qr, "the QR code is drawn");
    const [w, hgt] = r.duel.qrSize.split("x").map(Number);
    assert.ok(w >= 180 && w === hgt, `the QR code is square and big enough to scan (${r.duel.qrSize})`);
    assert.match(r.duel.text, /^Maximilian-Josef says /);
  }
  checkLayout(r);
});
test("layout holds on a small phone with the 'newer version' and 'out of date' bars showing", opts, async () => {
  const r = await probe("url=/%3Fcapday&w=320&notices=1");
  const bar = id => r.noticeBars.find(b => b.id === id);
  assert.ok(bar("update").shown, "the refresh offer is visible");
  assert.match(bar("update").text, /newer version of Cap Day is ready.*Refresh/);
  assert.ok(bar("stale").shown, "the out-of-date notice is visible");
  assert.match(bar("stale").text, /last checked 31 hours ago/);
  checkLayout(r);
});
test("layout holds with a live match on a small phone (timeline, stats, lineups open)", opts, async () => {
  const r = await probe("url=/%3Fcapday&w=320&live=1");
  if (r.noMatch) return;   // nothing scheduled for either team: there is no card to put into a live state
  assert.match(r.state, /^Live now/);
  checkLayout(r);
});

test("the AO Matchday concept page boots in a real browser with both of its cards", opts, async () => {
  const dom = await open("/ao.html");
  assert.ok(!dom.includes("couldn't be shown"), "a section failed to draw");
  assert.ok(dom.includes("AO Matchday") && dom.includes("The matchday app of AO Central New Jersey") && dom.includes("not a product of American Outlaws national"), "the page says whose app it is, and whose it is not");
  assert.ok(!/concept/i.test(dom.replace(/ao-concept/g, "")), "the page no longer calls itself a concept");
  assert.ok(dom.includes("Add AO Matchday to your iPhone") && !dom.includes("Add Cap Day"), "the install tip names this page, not Cap Day");
  assert.ok(section(dom, "aoWatch").includes("Watch with American Outlaws"), "the watch party card is drawn");
  const ch = section(dom, "aoChapters");
  assert.ok(ch.includes("Find your crew") && ch.includes("AO Central New Jersey"), "the chapter finder is drawn, starting from the default chapter");
  assert.ok(dom.indexOf('id="aoWatch"') < dom.indexOf('id="hero"') && dom.indexOf('id="hero"') < dom.indexOf('id="aoChapters"'), "watch parties above the match card, chapters below it");
  for (const [id, mark] of [["hero", "What is this match?"], ["facts", "Did you know?"], ["fixtures", "every upcoming match"], ["results", "results"]]) assert.ok(section(dom, id).includes(mark), `#${id} does not contain "${mark}"`);
});

test("Cap Day is retired: its old addresses open AO Matchday in a real browser", opts, async () => {
  for (const url of ["/", "/index.html", "/usa.html"]) {
    const dom = await open(url);
    assert.ok(section(dom, "aoWatch").includes("Watch with American Outlaws"), url + " did not land on AO Matchday");
    assert.ok(!dom.includes("Cap Day"), url + " still shows the Cap Day name");
  }
  const wc = await open("/worldcup.html");
  assert.ok(wc.includes("&larr; AO Matchday") || wc.includes("← AO Matchday"), "the World Cup page's way back is named AO Matchday");
  assert.ok(!wc.includes("Cap Day"), "the World Cup page no longer says Cap Day");
  assert.ok((await open("/?capday")).includes("🇺🇸 Cap Day"), "?capday still shows Cap Day itself");
});

test("a chapter's sign carries its own name and a QR code for its own link", opts, async () => {
  const dom = await open("/ao-sign.html?chapter=nyc");
  assert.ok(/<h1 id="who">AO NYC<\/h1>/.test(dom), "the sign is headed with the chapter");
  assert.ok(dom.includes("jerredcook.github.io/wc2026/ao.html?chapter=nyc"), "it prints the chapter's link");
  assert.ok(/<div class="qr" id="qr"><svg[^>]*viewBox="0 0 \d+ \d+"/.test(dom) && !dom.includes('src="ao-qr.svg"'), "the QR code is drawn for that link, not the app's general one");
  assert.ok(dom.includes("Built by a member of AO Central New Jersey.") && dom.includes("Not a product of American Outlaws national"));
  assert.ok(!/class="[^"]*wait/.test(dom), "the sheet is shown once it is ready");
  const plain = await open("/ao-sign.html?chapter=no-such-chapter");
  assert.ok(plain.includes('<h1 id="who">AO Central New Jersey</h1>') && plain.includes('src="ao-qr.svg"') && !/class="[^"]*wait/.test(plain), "an unknown chapter leaves the plain sign, visible");
  const r = await probe("url=/ao-sign.html%3Fchapter%3Dnyc&w=360&sections=");
  assert.equal(r.pageOverflow, 0, "the page scrolls sideways");
  assert.deepEqual(r.offScreen, []); assert.deepEqual(r.smallTargets, []); assert.deepEqual(r.brokenLocalImages, []); assert.equal(r.unlabelledImages, 0);
});

test("a chapter's link opens the app on that chapter in a real browser", opts, async () => {
  const dom = await open("/ao.html?chapter=nyc");
  assert.ok(/id="aoBandW">AO NYC</.test(dom), "the band names the chapter");
  assert.ok(section(dom, "aoChapters").includes("AO NYC"), "and the chapter finder starts from it");
});

test("AO Matchday: long notes from the chapter and an opened songbook stay inside a small phone's screen", opts, async () => {
  const shut = await probe("url=/ao.html%23men&notes=1&w=320&sections=" + AO_IDS);
  checkLayout(shut);
  const plain = await probe("url=/ao.html%23men&notes=0&w=320&sections=" + AO_IDS);
  assert.ok(shut.sections.aoWatch < plain.sections.aoWatch + 420, "two notes of the longest kind add a bounded amount to the card (" + (shut.sections.aoWatch - plain.sections.aoWatch) + "px)");
  assert.ok(shut.sections.aoWatch > plain.sections.aoWatch + 60, "the notes are drawn on the watch party card (" + plain.sections.aoWatch + "px without, " + shut.sections.aoWatch + "px with)");
  assert.ok(shut.sections.aoChapters > plain.sections.aoChapters + 40 && shut.sections.aoChapters < 190, "the songbook adds one folded line under Find your crew (" + shut.sections.aoChapters + "px)");
  checkLayout(await probe("url=/ao.html%23men&notes=1&open=1&w=320&sections=" + AO_IDS));
});

test("Other international matches: one line when folded; opened with three tournaments, every match and fourteen tables it stays inside a phone", opts, async () => {
  const shut = await probe("url=/ao.html%23men&w=320&sections=world");
  checkLayout(shut);
  assert.ok(shut.sections.world >= 44 && shut.sections.world < 96, "one line when folded (" + shut.sections.world + "px)");
  for (const w of [320, 390]) {
    const r = await probe("url=/ao.html%23men&world=1&w=" + w + "&sections=" + AO_IDS + ",world");
    checkLayout(r);
    assert.ok(r.sections.world > 2500, "the matches and tables are drawn (" + r.sections.world + "px)");
  }
});
