/* The tournament page's logic (js/cup.js): what an undecided side is called, the countdown, the schedule
   by day in the reader's time zone, the bracket as a tree, and what each section puts on screen.
   Before a ball is kicked: the 2027 tournament, built from the real feed as it stood on 2026-12-30
   (test/fixtures/cup-w2027-feed.json). Once matches are played: the finished 2023 tournament from the same feed
   (test/fixtures/cup-w2023-feed.json), stopped at chosen moments. The arithmetic behind the tables and the
   bracket has its own tests in cup-table.test.mjs; here it is what the reader is shown. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import Cup from "../js/cup.js";
import { build, EDITIONS } from "../scripts/build-cup.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const feed = () => JSON.parse(readFileSync(path.join(HERE, "fixtures", "cup-w2027-feed.json"), "utf8"));
const data = (change) => { const b = feed(); if (change) change(b); const r = build(b, EDITIONS.w2027, null, new Date("2027-01-02T03:04:05Z")); assert.deepEqual(r.problems, []); return r.data; };
const D = data(), ET = "America/New_York";
const D23 = build(JSON.parse(readFileSync(path.join(HERE, "fixtures", "cup-w2023-feed.json"), "utf8")), EDITIONS.w2023, null, new Date("2027-01-02T03:04:05Z")).data;
/* The 2023 tournament as the page shows it: as it stood at a moment, or with every result when none is given. */
const at = iso => Cup.filled(iso ? Cup.asOf(D23, Date.parse(iso)) : D23);
/* What a reader sees: tags out, one line per row (a table's cells side by side). */
const text = html => html.replace(/<img[^>]*>/g, "").replace(/<div class="mw">/g, "\n").replace(/<\/t[dh]>/g, " ").replace(/<\/(div|li|summary|details|ul|tr|table|thead)>/g, "\n").replace(/<[^>]+>/g, "").replace(/&middot;/g, "·").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&#39;/g, "'").replace(/[ \t]+/g, " ").replace(/ ?\n ?/g, "\n").replace(/\n+/g, "\n").trim();
const count = (html, re) => (html.match(re) || []).length;

test("cup page: what an undecided side is called", () => {
  assert.equal(Cup.slotText("1A", D), "the winner of Group A");
  assert.equal(Cup.slotText("2B", D), "the runner-up of Group B");
  assert.equal(Cup.slotText("W49", D), "the winner of match 49");
  assert.equal(Cup.slotText("L61", D), "the loser of match 61");
  assert.deepEqual(["1A", "2B", "W49", "L61"].map(s => Cup.slotText(s, D, true)), ["Winner A", "Runner-up B", "Winner M49", "Loser M61"]);
  assert.equal(Cup.slotText("A4", D), "Austria or El Salvador");
  assert.equal(Cup.slotText("E2", D, true), "Haiti or Ghana");
  assert.equal(Cup.slotText("B3", D), "To be decided", "an open place the file says nothing about");
  for (const odd of [null, undefined, "", "??", "<b>"]) assert.equal(Cup.slotText(odd, D), "To be decided");
});

test("cup page: the countdown counts calendar days where the reader is", () => {
  const at = iso => Cup.phase(D, new Date(iso), ET);
  assert.deepEqual(at("2026-12-30T22:00:00Z"), { state: "before", days: 176 });
  assert.deepEqual(at("2027-06-24T03:00:00Z"), { state: "before", days: 1 }, "11 PM in New York on the 23rd: tomorrow");
  assert.deepEqual(at("2027-06-24T12:00:00Z"), { state: "before", days: 0 });
  assert.equal(at("2027-06-24T19:30:00Z").state, "during");
  assert.equal(at("2027-07-25T20:00:00Z").state, "during", "the final is being played");
  assert.equal(at("2027-07-26T12:00:00Z").state, "after");
  assert.equal(Cup.phase(D, new Date("2027-06-24T03:00:00Z"), "Asia/Tokyo").days, 1, "noon on the 24th in Tokyo, a 4 AM kickoff on the 25th");
  const head = iso => text(Cup.head(D, new Date(iso), ET));
  assert.equal(head("2026-12-30T22:00:00Z"), "Brazil · June 24 – July 25, 2027\n176 days to the opening match\nBrazil v New Zealand · Thu, Jun 24, 3:00 PM EDT · Rio de Janeiro");
  assert.match(head("2027-06-23T12:00:00Z"), /The opening match is tomorrow/);
  assert.match(head("2027-06-24T12:00:00Z"), /The opening match is today/);
  assert.match(head("2027-08-01T12:00:00Z"), /The tournament is over/, "with no result on file for the final, it only says so");
});

test("cup page: the United States card has its group, its three matches and where each finish leads", () => {
  const t = text(Cup.focusCard(D, "USA", ET));
  assert.equal(t, [
    "United States · Group H",
    "With Philippines, Republic of Ireland and Sweden. The top two go through.",
    "Mon, Jun 288:00 PM", "United States v Philippines", "Porto Alegre · Estádio Beira-Rio · Netflix",
    "Sun, Jul 43:00 PM", "United States v Republic of Ireland", "São Paulo · Neo Química Arena · Netflix",
    "Thu, Jul 88:00 PM", "Sweden v United States", "Brasília · Arena BRB Mané Garrincha · Netflix",
    "Win the group: round of 16 on Tue, Jul 13 in Brasília, against the runner-up of Group G.",
    "Finish second: round of 16 on Mon, Jul 12 in Salvador, against the winner of Group G.",
  ].join("\n"));
  assert.match(text(Cup.focusCard(D, "USA", "America/Los_Angeles")), /Mon, Jun 285:00 PM/);
  assert.match(text(Cup.focusCard(D, "USA", "Europe/London")), /Tue, Jun 291:00 AM/, "the day moves with the reader's time zone");
  assert.equal(Cup.focusCard(D, "XXX", ET), "", "a team that is not in the tournament gets no card");
  assert.match(text(Cup.focusCard(D, "BRA", ET)), /^Brazil · Group A\nWith New Zealand, North Korea and Austria or El Salvador\./, "a group with an open place names who may fill it");
});

test("cup page: the groups, with the places still to be won", () => {
  const html = Cup.groups(D, "USA"), t = text(html);
  assert.equal(count(html, /class="grp"/g), 8);
  assert.equal(count(html, /class="gt( me)?"/g), 29);
  assert.equal(count(html, /class="gt open"/g), 3);
  assert.equal(count(html, /class="gt me"/g), 1);
  assert.match(html, /class="gt me"><span class="tm"><img[^>]*>United States/);
  assert.match(t, /Group A\nBrazil\nNew Zealand\nNorth Korea\nAustria or El Salvadorplay-off, Feb 26\n/);
  assert.match(t, /Group H\nPhilippines\nRepublic of Ireland\nSweden\nUnited States$/);
  assert.equal(text(Cup.groupsLine(D)), "8 groups of four · 3 places still to be won");
  const filled = data(b => { for (const e of b.events) { const c = e.competitions[0]; if (c.group && c.group.name === "Group A") for (const x of c.competitors) if (x.team.abbreviation === "TBD") x.team = { id: "9001", displayName: "Austria", abbreviation: "AUT", logo: "https://example.test/aut.png" }; } });
  assert.match(text(Cup.groups(filled, "USA")), /Group A\nAustria\nBrazil\nNew Zealand\nNorth Korea\nGroup B/);
  assert.equal(text(Cup.groupsLine(filled)), "8 groups of four · 2 places still to be won");
  assert.equal(text(Cup.groupsLine({ groups: D.groups, open: [] })), "8 groups of four");
});

test("cup page: the schedule lists every match under its day, in the reader's time", () => {
  const html = Cup.schedule(D, "USA", ET), t = text(html);
  assert.equal(count(html, /<div class="m[ "]/g), 64);
  assert.equal(count(html, /<div class="m me"/g), 3, "the United States' matches stand out");
  assert.match(t, /^Kickoff times are in your time zone \(EDT\)\. In the United States every match is on Netflix\.\nGroup stage 48 matches · Jun 24 – Jul 8\nThu, Jun 24\n3:00 PM\nBrazil v New Zealand\nGroup A · Rio de Janeiro\n/);
  assert.match(t, /\nKnockout rounds 16 matches · Jul 10 – Jul 25\nSat, Jul 10\n3:00 PM\nWinner C v Runner-up D\nRound of 16 · match 50 · Recife\n7:00 PM\nWinner A v Runner-up B\nRound of 16 · match 49 · Fortaleza\n/);
  assert.match(t, /\nSun, Jul 25\n3:00 PM\nWinner M61 v Winner M62\nFinal · match 64 · Rio de Janeiro$/);
  assert.match(t, /\nNorth Korea v Austria or El Salvador\nGroup A · Salvador\n/, "an open place is named by who may fill it");
  assert.ok(!/Netflix/.test(t.split("\n").slice(1).join("\n")), "the channel is said once, not on every row");
  assert.equal(text(Cup.scheduleLine(D, ET)), "64 matches · Jun 24 to Jul 25");

  const days = tz => Cup.byDay(D.matches, tz);
  assert.equal(days(ET).reduce((n, x) => n + x.matches.length, 0), 64);
  assert.equal(days(ET).find(x => x.matches.some(m => m.date === "2027-06-29T00:00Z")).label, "Mon, Jun 28", "8 PM Eastern on the 28th");
  assert.equal(days("UTC").find(x => x.matches.some(m => m.date === "2027-06-29T00:00Z")).label, "Tue, Jun 29");
  assert.deepEqual(days(ET).map(x => x.key), [...new Set(days(ET).map(x => x.key))], "each day appears once");
  assert.deepEqual(days(ET).map(x => x.label), [...new Set(days(ET).map(x => x.label))], "and under one heading");
  assert.equal(days(ET).find(x => x.matches.some(m => m.date === "2027-06-29T00:00Z")).key, "2027-06-28", "the day is the reader's, not UTC's");
  assert.equal(days("UTC").find(x => x.matches.some(m => m.date === "2027-06-29T00:00Z")).key, "2027-06-29");
  assert.equal(days("Asia/Tokyo")[0].label, "Fri, Jun 25", "the opening match is on the 25th in Tokyo");

  const mixed = JSON.parse(JSON.stringify(D)); mixed.matches[0].tv = ["FOX", "Telemundo"];
  const m = text(Cup.schedule(mixed, "USA", ET));
  assert.ok(!/every match is on/.test(m), "no claim about one channel when they differ");
  assert.match(m, /Brazil v New Zealand\nGroup A · Rio de Janeiro · FOX · Telemundo\n/);
  assert.match(m, /Colombia v Denmark\nGroup B · Brasília · Netflix\n/);
});

test("cup page: the bracket is a tree from the final down to the round of 16", () => {
  const T = Cup.tree(D), walk = n => [n.m.no, ...n.kids.flatMap(walk)];
  assert.deepEqual(walk(T.final), [64, 61, 57, 49, 50, 58, 53, 54, 62, 59, 51, 52, 60, 55, 56]);
  assert.equal(T.third.no, 63);
  const html = Cup.bracket(D, "USA", ET), t = text(html);
  assert.equal(count(html, /class="bm/g), 16);
  assert.match(t, /^Final · Sun, Jul 25, 3:00 PM · Rio de Janeiro\nSemi-final · Tue, Jul 20, 3:00 PM · São Paulo\nQuarter-final · Fri, Jul 16, 7:00 PM · Belo Horizonte\nRound of 16 · Sat, Jul 10, 7:00 PM · Fortaleza\nWinner A v Runner-up B\n/);
  assert.match(t, /Round of 16 · Tue, Jul 13, 5:00 PM · Brasília\nWinner H v Runner-up G USA if first in Group H\n/);
  assert.match(t, /Round of 16 · Mon, Jul 12, 7:00 PM · Salvador\nWinner G v Runner-up H USA if second in Group H\n/);
  assert.match(t, /\nThird-place match · Sat, Jul 24, 3:00 PM · São Paulo$/);
  assert.equal(count(html, /class="chip you"/g), 2);
  assert.equal(count(Cup.bracket(D, "XXX", ET), /class="chip you"/g), 0);
  assert.equal(text(Cup.bracketLine(D, ET)), "Final on Sun, Jul 25 in Rio de Janeiro");

  /* Once the feed names the teams, the match shows them, wherever it sits in the tree. */
  const known = data(b => {
    const set = (day, city, home, away) => { const c = b.events.find(e => e.season.slug !== "group-stage" && e.date.startsWith(day) && e.competitions[0].venue.address.city === city).competitions[0];
      c.competitors.find(x => x.homeAway === "home").team = home; c.competitors.find(x => x.homeAway === "away").team = away; };
    const usa = b.events.flatMap(e => e.competitions[0].competitors).find(x => x.team.abbreviation === "USA").team, jpn = b.events.flatMap(e => e.competitions[0].competitors).find(x => x.team.abbreviation === "JPN").team;
    set("2027-07-13T21", "Brasília", usa, jpn); set("2027-07-25", "Rio de Janeiro", usa, jpn);
  });
  const k = Cup.bracket(known, "USA", ET), kt = text(k);
  assert.match(kt, /^Final · Sun, Jul 25, 3:00 PM · Rio de Janeiro\nUnited States v Japan\n/);
  assert.match(kt, /Round of 16 · Tue, Jul 13, 5:00 PM · Brasília\nUnited States v Japan\n/);
  assert.equal(count(k, /class="bm me"/g), 2, "the followed team's matches stand out");
  assert.equal(count(k, /class="chip you"/g), 0, "no \"if first\" or \"if second\" tag once the team has its place");
});

test("cup page: the stadiums, with what each one stages", () => {
  const t = text(Cup.stadiums(D, "USA")).split("\n");
  assert.equal(t.length, 16);
  assert.deepEqual(t.slice(10, 12), ["Rio de Janeiro", "Estádio do Maracanã · 9 matches · a semi-final and the final"]);
  assert.deepEqual(t.slice(14, 16), ["São Paulo", "Neo Química Arena · 10 matches · a semi-final and the third-place match · USA once"]);
  assert.deepEqual(t.slice(0, 2), ["Belo Horizonte", "Estádio Mineirão · 8 matches"]);
  assert.equal(text(Cup.stadiumsLine(D)), "8 cities");
});

test("cup page: text from the feed cannot become markup", () => {
  const evil = JSON.parse(JSON.stringify(D)), t = evil.teams.find(x => x.abbr === "USA");
  t.name = `<img src=x onerror=alert(1)>`; t.abbr = `"><script>`; t.group = `H"><b>`; t.logo = `javascript:alert(1)`;
  evil.venues[0].city = `<svg onload=alert(2)>`; evil.venues[0].name = `"><iframe>`; evil.host = `<i>Brazil`; evil.matches[0].tv = [`<u>TV`]; evil.open[0].among = [`<s>Austria`, `El "Salvador"`];
  evil.groups.find(g => g.name === "H").name = `H"><b>`;
  const all = [Cup.head(evil, new Date("2026-12-30T22:00:00Z"), ET), Cup.focusCard(evil, `"><script>`, ET), Cup.groups(evil, "USA"), Cup.schedule(evil, "USA", ET), Cup.bracket(evil, `"><script>`, ET), Cup.stadiums(evil, "USA"), Cup.groupsLine(evil), Cup.scheduleLine(evil, ET), Cup.bracketLine(evil, ET)].join("\n");
  assert.ok(!/<(img src=x|script|svg|iframe|i>|u>|s>)/i.test(all), "no tag from the data reaches the page");
  assert.ok(!/H"><b>/.test(all) && /H&quot;&gt;&lt;b&gt;/.test(all), "a group name is escaped too");
  assert.ok(!/javascript:/i.test(all), "a badge address that is not https is dropped");
  assert.match(all, /&lt;img src=x onerror=alert\(1\)&gt;/);
  assert.match(all, /&lt;s&gt;Austria or El &quot;Salvador&quot;/);
  const http = JSON.parse(JSON.stringify(D)); http.teams[0].logo = "http://example.test/a.png";
  assert.ok(!/http:\/\/example\.test/.test(Cup.groups(http, "USA")));
});

test("cup page: a thin or empty file draws nothing rather than failing", () => {
  for (const d of [{}, { matches: [], groups: [], teams: [], venues: [], open: [] }, { matches: [{ id: "1", date: "2027-06-24T19:00Z", stage: "group", group: "A", home: null, away: null }] }]) {
    const now = new Date("2027-01-01T00:00:00Z");
    assert.equal(typeof Cup.head(d, now, ET), "string");
    assert.equal(Cup.focusCard(d, "USA", ET), "");
    for (const f of [Cup.groups, Cup.stadiums]) assert.equal(typeof f(d, "USA"), "string");
    for (const f of [Cup.schedule, Cup.bracket]) assert.equal(typeof f(d, "USA", ET), "string");
    for (const f of [Cup.groupsLine, Cup.stadiumsLine]) assert.equal(typeof f(d), "string");
    for (const f of [Cup.scheduleLine, Cup.bracketLine]) assert.equal(typeof f(d, ET), "string");
  }
  assert.match(text(Cup.schedule({ matches: [{ id: "1", date: "2027-06-24T19:00Z", stage: "group", group: "A", home: null, away: null }] }, "USA", ET)), /To be decided v To be decided/);
});

test("cup page: the page loads its logic, its data and nothing from elsewhere but the visit counter's host", () => {
  const html = readFileSync(path.join(HERE, "..", "womens-world-cup.html"), "utf8");
  assert.match(html, /<script src="js\/cup\.js"><\/script>/);
  assert.match(html, /fetch\("data\/cup\/" \+ EDITION \+ "\.json"/);
  assert.match(html, /REPLAY = Q\.get\("replay"\) === "2023";\nconst EDITION = REPLAY \? "w2023" : "w2027", FOCUS = "USA"/, "the 2027 tournament, unless the address asks for the 2023 replay; nothing else can be asked for");
  for (const f of ["w2027", "w2023"]) assert.ok(JSON.parse(readFileSync(path.join(HERE, "..", "data", "cup", f + ".json"), "utf8")).matches.length === 64, f + " is on file for the page to load");
  /* Live scores: one address, on the feed's host, built from the file's own league and year; not asked in a replay or outside the tournament. */
  assert.deepEqual([...html.matchAll(/https?:\/\/[a-z0-9.-]+/g)].map(m => m[0]).filter(u => !/jerredcook\.(github\.io|goatcounter\.com)/.test(u)), ["https://site.api.espn.com"]);
  assert.match(html, /fetch\(FEED \+ S\.d\.league \+ "\/scoreboard\?dates=" \+ S\.d\.start\.slice\(0, 4\) \+ "&limit=200"/);
  assert.match(html, /if \(!S\.d \|\| REPLAY \|\| Cup\.watch\(view\(\), new Date\(\)\) === "off" \|\| !\/\^\[a-z0-9\.\]\+\$\/\.test\(S\.d\.league/, "the feed is only asked while the tournament is on, and only for a league name made of plain letters");
  assert.match(html, /if \(!document\.hidden\) \{/, "and not while the page is in the background");
  /* The feed is asked in two places only: the watch above, and the replay's "check live scores on this device", which asks once when tapped. */
  assert.equal((html.match(/fetch\(FEED/g) || []).length, 2);
  assert.match(html, /<button type="button" onclick="tryFeed\(\)">Check live scores on this device<\/button>/);
  assert.equal((html.match(/tryFeed\(/g) || []).length, 2, "tryFeed is defined once and called from that button alone");
  for (const f of ["apply", "asOf", "filled", "watch"]) assert.match(html, new RegExp(`Cup\\.${f}\\(`), `the page uses Cup.${f}`);
  assert.ok(!/\beval\(|new Function|document\.write|innerHTML\s*\+=/.test(html.replace(/<style[\s\S]*?<\/style>/, "")));
  assert.deepEqual([...html.matchAll(/<script[^>]*\ssrc="([^"]+)"/g)].map(m => m[1]), ["js/cup.js", "js/count.js"]);
  for (const id of ["title", "note", "head", "focus", "groups", "schedule", "bracket", "scorers", "stadiums", "stamp"]) assert.match(html, new RegExp(`id="${id}"`), `the page has a place for #${id}`);
  for (const f of ["scorers", "scorersLine"]) assert.match(html, new RegExp(`Cup\\.${f}\\(`), `the page draws with Cup.${f}`);
  for (const id of ["note", "head", "focus", "groups", "schedule", "bracket", "scorers", "stadiums"]) assert.match(html, new RegExp(`put\\("${id}",`), `#${id} is drawn through put(), which keeps a reader's open folds across a redraw`);
  for (const f of ["head", "focusCard", "groups", "groupsLine", "schedule", "scheduleLine", "bracket", "bracketLine", "stadiums", "stadiumsLine"]) { assert.equal(typeof Cup[f], "function"); assert.match(html, new RegExp(`Cup\\.${f}\\(`), `the page draws with Cup.${f}`); }
  assert.match(html, /href="ao\.html"/, "a way back to the app");
  for (const m of html.matchAll(/on(?:toggle|click)="([a-zA-Z_$]+)\(/g)) assert.match(html, new RegExp("function " + m[1] + "\\("), `${m[1]} is called from the markup and must exist`);
  assert.match(html, /ontoggle="setOpen\(/);
  assert.match(html, /not affiliated with FIFA/);
});

/* ── Once matches are played: the 2023 tournament, stopped at chosen moments ── */
test("cup page: while the tournament is on, the top card has what is being played, or today's matches, or the next day's", () => {
  const head = (iso, d) => text(Cup.head(d || at(iso), new Date(iso), ET)), top = "Australia and New Zealand · July 20 – August 20, 2023\n";
  assert.equal(head("2023-08-03T11:10:00Z"), top + "Live now\n54'\nSouth Korea 1 Germany 1\nGroup H · Brisbane\n54'\nMorocco 1 Colombia 0\nGroup H · Perth");
  assert.equal(head("2023-07-22T11:40:00Z"), top + "Today\nFT\nZambia 0 Japan 5\nGroup C · Hamilton\nFT\nEngland 1 Haiti 0\nGroup D · Brisbane\n8:00 AM\nDenmark v China\nGroup D · Perth", "what is over, then what is still to come today");
  assert.equal(head("2023-08-04T15:00:00Z"), top + "Next: Sat, Aug 5\n1:00 AM\nSwitzerland v Spain\nRound of 16 · match 49 · Auckland\n4:00 AM\nJapan v Norway\nRound of 16 · match 50 · Wellington\n10:00 PM\nNetherlands v South Africa\nRound of 16 · match 51 · Sydney",
    "a day without a match: the next day that has any, with the teams the groups have just decided");
  const live = Cup.head(at("2023-08-03T11:10:00Z"), new Date("2023-08-03T11:10:00Z"), ET);
  assert.equal(count(live, /<span class="live">54&#39;<\/span>/g), 2); assert.equal(count(live, /<b class="rn on">/g), 4, "a score that can still change is marked");
  /* "Today" is the reader's day. At 11:30 PM in New York on July 21 it is already the 22nd in UTC, and the day's
     three matches (the last of them the United States' 9 PM kickoff) are today's, not the three still to come. */
  assert.equal(head("2023-07-22T03:30:00Z"), top + "Today\nFT\nPhilippines 0 Switzerland 2\nGroup A · Dunedin\nFT\nSpain 3 Costa Rica 0\nGroup C · Wellington\nFT\nUnited States 3 Vietnam 0\nGroup E · Auckland");
  /* A reader east of the date line is on another day: Tokyo's "today" on the last group day. */
  assert.match(text(Cup.head(at("2023-08-03T03:00:00Z"), new Date("2023-08-03T03:00:00Z"), "Asia/Tokyo")), /\nToday\n7:00 PM\nSouth Korea v Germany\n/);
  /* The 2027 file before any result is in: the day's matches, by the clock alone. */
  assert.equal(head("2027-06-30T12:00:00Z", D), "Brazil · June 24 – July 25, 2027\nToday\n2:00 PM\nDenmark v Morocco\nGroup B · Porto Alegre\n5:00 PM\nEngland v Colombia\nGroup B · Belo Horizonte\n8:00 PM\nArgentina v Australia\nGroup C · Rio de Janeiro");
  assert.equal(head("2027-07-09T12:00:00Z", D), "Brazil · June 24 – July 25, 2027\nNext: Sat, Jul 10\n3:00 PM\nWinner C v Runner-up D\nRound of 16 · match 50 · Recife\n7:00 PM\nWinner A v Runner-up B\nRound of 16 · match 49 · Fortaleza");
});

test("cup page: after the final, the top card names the champions", () => {
  assert.equal(text(Cup.head(at(), new Date("2023-09-01T00:00:00Z"), ET)), "Australia and New Zealand · July 20 – August 20, 2023\nWorld champions: Spain\nSun, Aug 20FT\nSpain 1 England 0\nFinal · match 64 · Sydney\nThird place: Sweden");
  assert.deepEqual(Cup.phase(at(), new Date("2023-08-20T12:30:00Z"), ET), { state: "after", days: 0 }, "once the final has its result the tournament is over, whatever the clock says");
  assert.equal(Cup.phase(at("2023-08-20T11:00:00Z"), new Date("2023-08-20T11:00:00Z"), ET).state, "during", "the final is being played");
  assert.match(text(Cup.head(at("2023-08-20T10:40:00Z"), new Date("2023-08-20T10:40:00Z"), ET)), /\nLive now\n41'\nSpain 1 England 0\nFinal · match 64 · Sydney$/, "Carmona had scored in the 29th minute");
});

test("cup page: the followed team's card has its table, its results, and where it stands", () => {
  assert.equal(text(Cup.focusCard(at(), "USA", ET)), [
    "United States · Group E Final",
    "Team P W D L GD Pts", "1 Netherlands 3 2 1 0 +8 7", "2 United States 3 1 2 0 +3 5", "3 Portugal 3 1 1 1 +1 4", "4 Vietnam 3 0 0 3 -12 0",
    "Fri, Jul 21FT", "United States 3 Vietnam 0", "Auckland · Eden Park", "Goals", "United States: Sophia Wilson 14', Sophia Wilson 45'+7', Lindsey Heaps 77'", "Attendance 41,107",
    "Wed, Jul 26FT", "United States 1 Netherlands 1", "Wellington · Sky Stadium", "Goals", "United States: Lindsey Heaps 62'", "Netherlands: Jill Roord 17'", "Attendance 27,312",
    "Tue, Aug 1FT", "Portugal 0 United States 0", "Auckland · Eden Park",
    "Sun, Aug 6Pens", "Sweden 0 (5) United States 0 (4)", "Round of 16 · match 52 · Melbourne · Sweden won 5–4 on penalties",
    "Through as runner-up of Group E.", "Out in the round of 16: lost to Sweden on penalties.",
  ].join("\n"));
  /* Part-way through the group: the table as it stands, the match still to come with its channel, and both ways on. */
  const mid = text(Cup.focusCard(at("2023-07-27T12:00:00Z"), "USA", ET));
  assert.match(mid, /^United States · Group E 4 of 6 played\nTeam P W D L GD Pts\n1 United States 2 1 1 0 \+3 4\n2 Netherlands 2 1 1 0 \+1 4\n3 Portugal 2 1 0 1 \+1 3\n4 Vietnam 2 0 0 2 -5 0\n/);
  assert.match(mid, /\nTue, Aug 13:00 AM\nPortugal v United States\nAuckland · Eden Park · Fox\nWin the group: round of 16 on Sat, Aug 5 in Sydney, against the runner-up of Group G\.\nFinish second: round of 16 on Sun, Aug 6 in Melbourne, against the winner of Group G\.$/);
  /* During its last group match: the table is live and nothing is settled. */
  const on = Cup.focusCard(at("2023-08-01T08:10:00Z"), "USA", ET);
  assert.match(text(on), /^United States · Group E Live\n/); assert.match(text(on), /\nTue, Aug 154'\nPortugal 0 United States 0\n/); assert.match(text(on), /\nWin the group: /);
  /* The group is over, the next match is known: it joins the list, and "through" replaces the two ways on. */
  assert.match(text(Cup.focusCard(at("2023-08-03T13:00:00Z"), "USA", ET)), /\nSun, Aug 65:00 AM\nSweden v United States\nRound of 16 · match 52 · Melbourne · Fox\nThrough as runner-up of Group E\.$/);
  /* How it ends for other teams. */
  const fate = (abbr, iso) => text(Cup.focusCard(at(iso), abbr, ET)).split("\n").filter(l => /^(Through|Out|World|Runners|Finished)/.test(l)).join(" / ");
  assert.equal(fate("ESP"), "Through as runner-up of Group C. / World champions.");
  assert.equal(fate("ENG"), "Through as winner of Group D. / Runners-up: lost the final to Spain.");
  assert.equal(fate("SWE"), "Through as winner of Group G. / Finished third.");
  assert.equal(fate("AUS"), "Through as winner of Group B. / Finished fourth.");
  assert.equal(fate("GER"), "Out: finished third in Group H.");
  assert.equal(fate("VIE"), "Out: finished fourth in Group E.");
  assert.equal(fate("NED"), "Through as winner of Group E. / Out in the quarter-final: lost to Spain after extra time.");
  assert.equal(fate("JPN"), "Through as winner of Group C. / Out in the quarter-final: lost to Sweden.");
  assert.equal(fate("SWE", "2023-08-17T00:00:00Z"), "Through as winner of Group G.", "beaten in the semi-final, with the third-place match still to play: not out");
  assert.match(text(Cup.focusCard(at("2023-08-17T00:00:00Z"), "SWE", ET)), /\nSat, Aug 194:00 AM\nSweden v Australia\nThird-place match · match 63 · Brisbane · Fox\n/);
  /* Only the followed team's own name is marked, in every one of its matches, win or lose. */
  const usa = Cup.focusCard(at(), "USA", ET);
  assert.equal(count(usa, /class="tm mine[ "]/g), 4); assert.equal(count(usa, /class="tm mine out"/g), 1, "the match it lost");
  assert.match(usa, /<span class="tm"><img[^>]*>Sweden<\/span> <b class="rn">0 <small>\(5\)<\/small><\/b> <span class="tm mine out"><img[^>]*>United States<\/span> <b class="rn">0 <small>\(4\)<\/small><\/b>/, "the beaten side is the quiet one, not the winner");
  assert.match(usa, /<span class="tm mine"><img[^>]*>United States<\/span> <b class="rn">3<\/b> <span class="tm out"><img[^>]*>Vietnam<\/span> <b class="rn">0<\/b>/);
  assert.ok(!/class="tm[^"]*out"><img[^>]*>(Netherlands|Portugal)</.test(usa), "nobody is beaten in a draw");
  assert.ok(!/class="tm mine[^"]*"><img[^>]*>(?!United States)/.test(usa));
});

test("cup page: once a ball has been kicked the groups are tables", () => {
  const html = Cup.groups(at(), "USA"), t = text(html);
  assert.equal(count(html, /<table class="tbl">/g), 8); assert.equal(count(html, /class="grps tb"/g), 1); assert.equal(count(html, /class="gt/g), 0, "the plain lists are gone");
  assert.match(t, /^Group A Final\nTeam P W D L GD Pts\n1 Switzerland 3 1 2 0 \+2 5\n2 Norway 3 1 1 1 \+5 4\n3 New Zealand 3 1 1 1 0 4\n4 Philippines 3 1 0 2 -7 3\nGroup B Final\n/);
  assert.match(t, /\nGroup H Final\nTeam P W D L GD Pts\n1 Colombia 3 2 0 1 \+2 6\n2 Morocco 3 2 0 1 -4 6\n3 Germany 3 1 1 1 \+5 4\n4 South Korea 3 0 1 2 -3 1\nTeams level on points are separated by goal difference, then goals scored, then the results between them\. The top two of each group go through\.$/);
  assert.equal(count(html, /<tr class="[^"]*\bin\b[^"]*">/g), 16, "the top two of each finished group are marked as through");
  assert.equal(count(html, /<tr class="[^"]*\bcut\b[^"]*">/g), 8, "and a line is drawn under second place");
  assert.match(html, /<tr class="me in cut"><td class="ps">2<\/td><th scope="row"><span class="tm"><img[^>]*>United States<\/span>/);
  assert.equal(count(html, /class="gn"/g), 0, "no note where goal difference decided, as most readers expect");
  assert.equal(count(html, /<td class="x">/g) + count(html, /<th scope="col" class="x"/g), 8 * (4 * 3 + 3), "won, drawn and lost are marked so a narrow screen can leave them out");
  assert.equal(text(Cup.groupsLine(at())), "The group stage is over");

  /* Under the 2027 rule two of those groups end the other way round, and the table says why. */
  const h = Cup.groups(Object.assign({}, at(), { tiebreak: "h2h" }), "USA");
  assert.deepEqual([...h.matchAll(/<div class="gn">([^<]*)<\/div>/g)].map(m => m[1]), ["New Zealand and Norway are level on points, placed by the result between them.", "Morocco and Colombia are level on points, placed by the result between them."]);
  assert.match(text(h), /\n1 Switzerland 3 1 2 0 \+2 5\n2 New Zealand 3 1 1 1 0 4\n3 Norway 3 1 1 1 \+5 4\n/);
  assert.match(text(h), /Teams level on points are separated by the results between them, then by goal difference, goals scored, fair-play record and FIFA ranking\. The top two of each group go through\.$/);

  /* Part-way: how much of each group has been played, a live group, and no "through" marks. */
  const mid = Cup.groups(at("2023-08-03T11:10:00Z"), "USA"), mt = text(mid);
  assert.match(mt, /\nGroup G Final\n/); assert.match(mt, /\nGroup H Live\nTeam P W D L GD Pts\n1 Colombia 3 2 0 1 \+2 6\n2 Morocco 3 2 0 1 -4 6\n3 Germany 3 1 1 1 \+5 4\n4 South Korea 3 0 1 2 -3 1\n/);
  assert.equal(count(mid, /<tr class="[^"]*\bin\b[^"]*">/g), 14, "Group H is not final until both its matches end");
  assert.equal(text(Cup.groupsLine(at("2023-08-03T11:10:00Z"))), "46 of 48 group matches played");
  assert.match(text(Cup.groups(at("2023-07-20T09:30:00Z"), "USA")), /^Group A 1 of 6 played\nTeam P W D L GD Pts\n1 New Zealand 1 1 0 0 \+1 3\n[^]*\nGroup B\nTeam P W D L GD Pts\n1 Australia 0 0 0 0 0 0\n/, "one match played in Group A, none yet in Group B");
  /* Why two teams level on points stand as they do is only said once every match of the group has at least started:
     after one round "level on points, placed by cards" would be noise. */
  assert.equal(count(Cup.groups(Object.assign({}, at("2023-07-23T12:00:00Z"), { tiebreak: "h2h" }), "USA"), /class="gn"/g), 0);
  assert.deepEqual([...Cup.groups(Object.assign({}, at("2023-08-03T11:10:00Z"), { tiebreak: "h2h" }), "USA").matchAll(/<div class="gn">([^<]*)<\/div>/g)].map(m => m[1]),
    ["New Zealand and Norway are level on points, placed by the result between them.", "Morocco and Colombia are level on points, placed by the result between them."], "during Group H's last two matches it is already said, as it stands");
  assert.match(text(Cup.groups(at("2023-07-20T08:20:00Z"), "USA")), /^Group A Live\nTeam P W D L GD Pts\n1 New Zealand 1 1 0 0 \+1 3\n2 Philippines 0 0 0 0 0 0\n3 Switzerland 0 0 0 0 0 0\n4 Norway 1 0 0 1 -1 0\nGroup B\n/, "the first match is on: New Zealand lead, and the two yet to play are above the side that is losing");
  assert.equal(count(Cup.groups(at("2023-07-20T06:00:00Z"), "USA"), /class="gt/g), 32, "an hour before the opening match: still the plain lists");
});

test("cup page: a table says so when cards, the ranking, or nothing at all separates two teams", () => {
  const ids = ["A", "B", "C", "D"], res = ["B 1-1 A", "A 1-0 C", "B 1-0 C", "A 1-0 D", "B 1-0 D", "C 1-0 D"];
  const made = (o = {}) => ({ tiebreak: "h2h", through: 2, open: [], venues: [], groups: [{ name: "A", teams: ids, open: [] }], teams: ids.map(id => Object.assign({ id, name: "Team " + id, abbr: id, group: "A", logo: "" }, o.rank ? { rank: o.rank[id] } : {})),
    matches: res.map((r, i) => { const x = /^(\w) (\d)-(\d) (\w)$/.exec(r); return Object.assign({ id: "m" + i, date: `2027-06-2${i}T19:00Z`, stage: "group", group: "A", home: x[1], away: x[4], st: "post", score: [+x[2], +x[3]] }, o.ev && !i ? { ev: o.ev } : {}); }) });
  const note = d => [...Cup.groups(d, "X").matchAll(/<div class="gn">([^<]*)<\/div>/g)].map(m => m[1]);
  assert.deepEqual(note(made()), ["Team A and Team B are level on points: the results here cannot tell them all apart."]);
  assert.deepEqual(note(made({ ev: [["40'", 1, "y", "P"]] })), ["Team B and Team A are level on points, placed by fair-play record (fewer cards, as the feed lists them)."]);
  assert.deepEqual(note(made({ rank: { A: 9, B: 3, C: 20, D: 30 } })), ["Team B and Team A are level on points, placed by FIFA ranking."]);
});

test("cup page: the schedule shows each result, and a match's goals fold under it", () => {
  const html = Cup.schedule(at(), "USA", ET), t = text(html);
  assert.equal(count(html, /<div class="m[ "]/g), 64); assert.equal(count(html, /<div class="rs">/g), 64, "every match as a scoreboard: one side to a line");
  assert.match(t, /^Days are in your time zone \(EDT\)\.\nGroup stage 48 matches · Jul 20 – Aug 3\nThu, Jul 20\nFT\nNew Zealand 1 Norway 0\nGroup A · Auckland\nGoals\nNew Zealand: Hannah Wilkinson 48'\nAttendance 42,137\nFT\nAustralia 1 Republic of Ireland 0\nGroup B · Sydney\nGoals\nAustralia: Steph Catley 52' \(pen\)\n/);
  assert.ok(!/every match is on|Kickoff times/.test(t), "nothing left to kick off, so no channel and no kickoff times");
  assert.match(t, /\nPens\nSweden 0 \(5\) United States 0 \(4\)\nRound of 16 · match 52 · Melbourne · Sweden won 5–4 on penalties\nMon, Aug 7\n/, "a goalless match with nobody sent off has nothing to fold");
  assert.match(t, /\nPens\nEngland 0 \(4\) Nigeria 0 \(2\)\nRound of 16 · match 54 · Brisbane · England won 4–2 on penalties\nDetails\nSent off: Lauren James \(England\) 87'\nAttendance 49,461\n/);
  assert.match(t, /\nAET\nSpain 2 Netherlands 1\nQuarter-final · match 57 · Wellington · After extra time\nGoals\nSpain: Mariona Caldentey 81' \(pen\), Salma Paralluelo 111'\nNetherlands: Stefanie van der Gragt 90'\+1'\n/);
  assert.match(t, /\nSwitzerland 1 Spain 5\nRound of 16 · match 49 · Auckland\nGoals\nSwitzerland: Laia Codina 11' \(own goal\)\nSpain: Aitana Bonmatí 5', Alba Redondo 17', Aitana Bonmatí 36', Laia Codina 45', Jenni Hermoso 70'\n/, "an own goal is listed for the team it counted for, and says what it was");
  assert.match(t, /\nSun, Aug 20\nFT\nSpain 1 England 0\nFinal · match 64 · Sydney\nGoals\nSpain: Olga Carmona 29'\nAttendance 75,784$/);
  assert.equal(count(html, /<details class="mx" data-k="x\d+">/g), count(html, /<details class="mx"/g), "each fold is named, so it can stay open across a redraw");
  assert.deepEqual([...html.matchAll(/<details class="fold" data-k="(\w+)">/g)].map(m => m[1]), ["group", "ko"]);
  assert.equal(new Set([...html.matchAll(/data-k="(x\d+)"/g)].map(m => m[1])).size, count(html, /<details class="mx"/g), "and no two share a name");
  assert.equal(count(html, /class="tm mine/g), 4, "the followed team's name is marked in each of its matches");
  assert.equal(count(html, /class="tm out"|class="tm mine out"/g), D23.matches.filter(m => m.won != null).length, "the beaten side of every decided match is quieter");
  assert.equal(text(Cup.scheduleLine(at(), ET)), "All 64 matches played");
  /* Had the away side won that shoot-out, the sentence would lead with its name and its number. */
  const away = JSON.parse(JSON.stringify(D23)), k = away.matches.find(x => x.no === 52); k.pens = [4, 5]; k.won = 1;
  assert.match(text(Cup.schedule(away, "USA", ET)), /\nSweden 0 \(4\) United States 0 \(5\)\nRound of 16 · match 52 · Melbourne · United States won 5–4 on penalties\n/);

  /* Part-way through: results above, kickoff times below, a live match with its minute. */
  const mid = Cup.schedule(at("2023-08-03T11:10:00Z"), "USA", ET), mt = text(mid);
  assert.match(mt, /^Kickoff times are in your time zone \(EDT\)\.\n/);
  assert.match(mt, /\nThu, Aug 3\n54'\nSouth Korea 1 Germany 1\nGroup H · Brisbane\nGoals\nSouth Korea: Cho So-Hyun 6'\nGermany: Alexandra Popp 42'\n54'\nMorocco 1 Colombia 0\n/);
  assert.match(mt, /\nSat, Aug 5\n1:00 AM\nSwitzerland v Spain\nRound of 16 · match 49 · Auckland · F(ox|S1)\n/, "matches still to come keep their kickoff time and channel, with the teams the groups decided");
  assert.match(mt, /\n6:00 AM\nWinner M61 v Winner M62\nFinal · match 64 · Sydney · Fox$/);
  assert.equal(text(Cup.scheduleLine(at("2023-08-03T11:10:00Z"), ET)), "64 matches · 46 played");
  /* Every match of a tournament shown on one channel has been played: the channel is not promised any more. */
  const allDone = JSON.parse(JSON.stringify(D)); for (const m of allDone.matches) Object.assign(m, { st: "post", score: [1, 0], won: 0 });
  assert.equal(text(Cup.schedule(allDone, "USA", ET)).split("\n")[0], "Days are in your time zone (EDT).");
  /* One result in an otherwise untouched 2027 file: the channel is still said once, for the matches to come. */
  const one = JSON.parse(JSON.stringify(D)); Object.assign(one.matches[0], { st: "post", score: [2, 1], won: 0 });
  assert.match(text(Cup.schedule(one, "USA", ET)), /^Kickoff times are in your time zone \(EDT\)\. In the United States every match is on Netflix\.\nGroup stage 48 matches · Jun 24 – Jul 8\nThu, Jun 24\nFT\nBrazil 2 New Zealand 1\nGroup A · Rio de Janeiro\nFri, Jun 25\n/);
});

test("cup page: the bracket fills with teams and results as they come", () => {
  const html = Cup.bracket(at(), "USA", ET), t = text(html);
  assert.equal(count(html, /class="bm/g), 16); assert.equal(count(html, /<div class="rs">/g), 16);
  assert.match(t, /^Final · Sun, Aug 20 · Sydney\nSpain 1 England 0\nSemi-final · Tue, Aug 15 · Auckland\nSpain 2 Sweden 1\nQuarter-final · Thu, Aug 10 · Wellington\nSpain 2 Netherlands 1\nAfter extra time\nRound of 16 · Sat, Aug 5 · Auckland\nSwitzerland 1 Spain 5\n/);
  assert.match(t, /\nRound of 16 · Sun, Aug 6 · Melbourne\nSweden 0 \(5\) United States 0 \(4\)\nSweden won 5–4 on penalties\n/);
  assert.match(t, /\nThird-place match · Sat, Aug 19 · Brisbane\nSweden 2 Australia 0$/);
  assert.equal(count(html, /class="chip you"/g), 0); assert.equal(count(html, /class="bm me"/g), 1, "the United States played one knockout match");
  assert.equal(text(Cup.bracketLine(at(), ET)), "Final: Spain 1–0 England");

  /* During the first quarter-final: it is live, the other three have their teams, the rounds after them are still empty. */
  const q = text(Cup.bracket(at("2023-08-11T01:30:00Z"), "USA", ET));
  assert.match(q, /^Final · Sun, Aug 20, 6:00 AM · Sydney\nSemi-final · Tue, Aug 15, 4:00 AM · Auckland\nQuarter-final · 31' · Wellington\nSpain 0 Netherlands 0\nRound of 16 · Sat, Aug 5 · Auckland\nSwitzerland 1 Spain 5\n/);
  assert.match(q, /\nQuarter-final · Fri, Aug 11, 3:30 AM · Auckland\nJapan v Sweden\n/); assert.match(q, /\nQuarter-final · Sat, Aug 12, 6:30 AM · Sydney\nEngland v Colombia\n/);
  assert.match(q, /\nThird-place match · Sat, Aug 19, 4:00 AM · Brisbane$/);
  assert.equal(text(Cup.bracketLine(at("2023-08-11T01:30:00Z"), ET)), "Final on Sun, Aug 20 in Sydney");
  /* One semi-final played: its winner waits in the final, its loser in the third-place match. */
  const s = text(Cup.bracket(at("2023-08-15T12:00:00Z"), "USA", ET));
  assert.match(s, /^Final · Sun, Aug 20, 6:00 AM · Sydney\nSpain v Winner M62\n/); assert.match(s, /\nThird-place match · Sat, Aug 19, 4:00 AM · Brisbane\nSweden v Loser M62$/);

  /* The "if first / if second" tags: there while the group is open, gone once it is settled, whether the team went through or not. */
  const tags = (abbr, iso) => count(Cup.bracket(at(iso), abbr, ET), /class="chip you"/g);
  assert.equal(tags("USA", "2023-07-27T12:00:00Z"), 2); assert.equal(tags("USA", "2023-08-01T08:10:00Z"), 2, "still open while its last match is being played");
  assert.equal(tags("USA", "2023-08-01T12:00:00Z"), 0); assert.equal(tags("GER", "2023-08-03T13:00:00Z"), 0, "out in the group: no tag left behind");
  assert.match(text(Cup.bracket(at("2023-07-27T12:00:00Z"), "USA", ET)), /Winner G v Runner-up E USA if second in Group E\n/);
});

test("cup page: nothing in a result can become markup", () => {
  const evil = JSON.parse(JSON.stringify(D23)), m = evil.matches.find(x => x.no === 54), f = evil.matches.find(x => x.stage === "final");
  m.ev = [["<i>9'", 0, "g", "<img src=x onerror=alert(1)>"], ["80'", 1, "r", "\"><script>alert(2)</script>"], ["81'", 0, "o", ""], "junk", null, ["82'", 7, "g", "<u>nobody"]];
  m.score = ["<b>1", "2<script>"]; m.pens = ["<s>4", 2]; m.att = "<svg onload=alert(3)>"; m.won = "<x>";
  f.st = "in"; f.clock = "<b onmouseover=alert(4)>45'"; f.score = [1, 0]; delete f.won;
  evil.matches[0].note = "<marquee>Postponed"; for (const k of ["st", "score", "won", "ev", "att"]) delete evil.matches[0][k];
  evil.matches[1].id = "\"><script>alert(5)</script>";
  const now = new Date("2023-08-20T11:00:00Z");
  const lead = JSON.parse(JSON.stringify(evil)); lead.matches.find(x => x.no === 54).ev = Array.from({ length: 9 }, (_, i) => [i + "'", 0, "g", "<img src=x onerror=alert(1)>"]);      // enough goals to lead the scorers
  const all = [Cup.head(evil, now, ET), Cup.focusCard(evil, "USA", ET), Cup.groups(evil, "USA"), Cup.schedule(evil, "USA", ET), Cup.bracket(evil, "USA", ET), Cup.groupsLine(evil), Cup.scheduleLine(evil, ET), Cup.bracketLine(evil, ET), Cup.scorers(lead, "USA"), Cup.scorersLine(lead)].join("\n");
  assert.ok(!/<(img src=x|script|svg|marquee|i>|u>|s>|b>1|b onmouseover|x>)/i.test(all), "no tag from the data reaches the page");
  assert.match(all, /&lt;img src=x onerror=alert\(1\)&gt; &lt;i&gt;9&#39;/); assert.match(all, /&lt;b onmouseover=alert\(4\)&gt;45&#39;/); assert.match(all, /&lt;marquee&gt;Postponed/);
  assert.match(all, /data-k="x&quot;&gt;&lt;script&gt;alert\(5\)&lt;\/script&gt;"/, "a match id is escaped where it names a fold");
  assert.ok(!/Attendance/.test(text(Cup.schedule(evil, "USA", ET)).split("England")[1].split("Australia")[0]), "an attendance that is not a number is left out");
  /* A score that is not a pair of numbers is no score: the match draws as not played, and its group table ignores it. */
  const odd = JSON.parse(JSON.stringify(D23)); odd.matches[0].score = "1-0"; odd.matches[2].score = [1];
  assert.equal(typeof Cup.schedule(odd, "USA", ET), "string"); assert.equal(Cup.table(odd, "A").rows.reduce((n, r) => n + r.p, 0), 10);
  /* Results where there should be none, or of the wrong kind, never throw. */
  const strange = JSON.parse(JSON.stringify(D23)); for (const m of strange.matches.filter(x => x.no)) m.stage = m.no === 64 ? "final" : m.no % 2 ? "constructor" : "octofinal";      // stages the page has no name for
  assert.ok(!/undefined|function|\[object/.test(text([Cup.focusCard(strange, "USA", ET), Cup.schedule(strange, "USA", ET), Cup.bracket(strange, "USA", ET), Cup.head(strange, new Date("2023-08-06T09:30:00Z"), ET)].join("\n"))), "a stage with no name draws as nothing, not as a word from the machinery");
  assert.match(text(Cup.focusCard(strange, "USA", ET)), /\nOut in the knockout rounds: lost to Sweden on penalties\.$/);
  for (const d of [{ matches: [{ id: "1", date: "2027-06-24T19:00Z", stage: "final", no: 64, st: "post", score: [1, 0], won: 0, home: null, away: null, ev: "x", pens: "y" }], groups: [{ name: "A" }], teams: [] }, { matches: [{ st: "in" }, { st: "post", score: [] }, {}], groups: [{}] }]) {
    const n = new Date("2027-07-01T00:00:00Z");
    for (const h of [Cup.head(d, n, ET), Cup.focusCard(d, "USA", ET), Cup.groups(d, "USA"), Cup.schedule(d, "USA", ET), Cup.bracket(d, "USA", ET), Cup.groupsLine(d), Cup.scheduleLine(d, ET), Cup.bracketLine(d, ET), Cup.stadiumsLine(d)]) assert.equal(typeof h, "string");
    assert.equal(typeof Cup.watch(d, n), "string"); assert.ok(Cup.filled(d)); assert.ok(Cup.asOf(d, +n)); assert.ok(Cup.apply(d, { events: [{ id: "1" }] }));
  }
});

test("cup page: the scorers, once there are any", () => {
  const rows = html => [...html.matchAll(/<div class="sr( me)?"><span class="sp">([^<]*)<small>(?:<img[^>]*>)?([^<]*)<\/small><\/span><b class="sg">(\d+)<\/b><\/div>/g)].map(m => [m[2], m[3].replace(/&middot;/g, "·"), +m[4]]);
  const html = Cup.scorers(at(), "USA"), R = rows(html), list = Cup.scorerList(at()), goalsOf = n => (list.find(x => x.name === n) || {}).goals;
  /* The 2023 tournament's record: Miyazawa's five, four players on four, and 164 goals in all. */
  assert.deepEqual(R.slice(0, 5), [["Hinata Miyazawa", "Japan", 5], ["Alexandra Popp", "Germany · 1 penalty", 4], ["Amanda Ilestedt", "Sweden", 4], ["Jill Roord", "Netherlands", 4], ["Kadidiatou Diani", "France · 2 penalties", 4]]);
  assert.equal(R.length, 17, "the tenth scorer has three goals, so everyone on three is listed");
  assert.ok(R.slice(5).every(r => r[2] === 3)); assert.deepEqual(R.slice(5).map(r => r[0]), R.slice(5).map(r => r[0]).sort((a, b) => a.localeCompare(b)), "players level on goals are in alphabetical order");
  assert.match(text(html), /United States: Lindsey Heaps 2, Sophia Wilson 2\n164 goals in 64 matches, 8 of them own goals\. Players level on goals are listed in alphabetical order\.$/);
  assert.equal(text(Cup.scorersLine(at())), "Hinata Miyazawa (Japan) · 5 goals");
  assert.equal(list.reduce((n, x) => n + x.goals, 0), 164 - 8, "every goal but the own goals has a scorer");
  assert.equal(list.reduce((n, x) => n + x.pens, 0), 20);
  assert.equal(goalsOf("Chloe Kelly"), 1, "her two kicks in shoot-outs are not goals");
  assert.equal(goalsOf("Laia Codina"), 1, "one goal for Spain; the own goal in the same match is not hers to count");
  assert.equal(count(Cup.scorers(at(), "ESP"), /<div class="sr me">/g), 3, "the followed team's players stand out in the list");

  /* As the tournament goes: one scorer after the first match, two level a few days in, and a crowd on one goal counted and not listed. */
  assert.equal(text(Cup.scorersLine(at("2023-07-20T09:30:00Z"))), "Hannah Wilkinson (New Zealand) · 1 goal");
  assert.match(text(Cup.scorers(at("2023-07-20T09:30:00Z"), "USA")), /1 goal in 1 match\. Players level/);
  assert.equal(text(Cup.scorersLine(at("2023-07-23T12:00:00Z"))), "Hinata Miyazawa and Sophia Wilson · 2 goals each");
  assert.match(text(Cup.scorers(at("2023-07-23T12:00:00Z"), "USA")), /United States: Sophia Wilson 2, Lindsey Heaps 1\n21 goals in 12 matches, 1 of them an own goal\./);
  const day7 = Cup.scorers(at("2023-07-26T12:00:00Z"), "USA");
  assert.equal(text(Cup.scorersLine(at("2023-07-26T12:00:00Z"))), "Ary Borges (Brazil) · 3 goals");
  assert.ok(rows(day7).length <= 20 && rows(day7).every(r => r[2] >= 2), "only those above the crowd are listed"); assert.match(text(day7), /and 26 players on 1 goal\./);

  /* Before a goal has been scored there is no list at all (and so no section on the page). */
  assert.equal(Cup.scorers(D, "USA"), ""); assert.equal(Cup.scorersLine(D), ""); assert.equal(Cup.scorers(at("2023-07-20T07:30:00Z"), "USA"), "");
  for (const junk of [null, {}, { matches: [{ st: "post", score: [1, 0], ev: "x" }, { st: "post", score: [1, 0], ev: [null, ["9'", 5, "g", "Nobody"], ["9'", 0, "g", ""], ["9'", 0, "y", "Booked"]] }] }]) assert.deepEqual(Cup.scorerList(junk), []);

  /* Made-up cases: more than twenty players all on one goal; and two players of the same name on different teams. */
  const team = id => ({ id, name: "Team " + id, abbr: id, group: "A", logo: "" });
  const many = { teams: [team("A"), team("B")], matches: [{ id: "1", date: "2027-06-24T19:00Z", stage: "group", group: "A", home: "A", away: "B", st: "post", score: [21, 0], ev: Array.from({ length: 21 }, (_, i) => [i + 1 + "'", 0, "g", "Player " + String(i).padStart(2, "0")]) }] };
  assert.equal(text(Cup.scorers(many, "X")), "21 players on 1 goal each.\n21 goals in 1 match. Players level on goals are listed in alphabetical order.");
  assert.equal(text(Cup.scorersLine(many)), "21 players on 1 goal");
  const twins = { teams: [team("A"), team("B")], matches: [{ id: "1", stage: "group", group: "A", home: "A", away: "B", st: "post", score: [2, 1], ev: [["1'", 0, "g", "Kim"], ["2'", 1, "p", "Kim"], ["3'", 0, "g", "Kim"]] }] };
  assert.deepEqual(Cup.scorerList(twins), [{ name: "Kim", team: "A", goals: 2, pens: 0 }, { name: "Kim", team: "B", goals: 1, pens: 1 }]);
  assert.equal(text(Cup.scorersLine(twins)), "Kim (Team A) · 2 goals");
});

test("cup page: the app links to it, search engines may list it, and it opens offline", () => {
  const read = f => readFileSync(path.join(HERE, "..", f), "utf8");
  for (const f of ["index.html", "ao.html"]) {
    const html = read(f);
    assert.match(html, /<a class="morerow" href="womens-world-cup\.html">\s*<span class="ctitle">[^<]*Women's World Cup 2027<\/span>/, f + " links to the page by name");
    assert.ok(html.indexOf('<a class="morerow" href="womens-world-cup.html"') < html.indexOf('<a class="morerow" href="worldcup.html"'), f + ": the tournament still to come is listed above the one that is over");
    assert.equal((html.match(/<div class="kicker">More in the app<\/div>/g) || []).length, 1, f + ": one card for the app's other pages, not one each");
  }
  const page = read("womens-world-cup.html");
  assert.ok(!/<meta name="robots"/i.test(page), "nothing keeps the page out of search engines now that the app links to it");
  assert.match(page, /<link rel="canonical" href="https:\/\/jerredcook\.github\.io\/wc2026\/womens-world-cup\.html">/, "a replay address counts as this page, not as another one");
  assert.ok(read("sitemap.xml").includes("<loc>https://jerredcook.github.io/wc2026/womens-world-cup.html</loc>"));
  const shell = /const SHELL = (\[[^\]]*\])/.exec(read("sw.js"))[1];
  for (const f of ["./womens-world-cup.html", "./js/cup.js"]) assert.ok(shell.includes(`"${f}"`), f + " is kept for offline use");
  /* What the card says is what the tournament file says. */
  assert.match(read("index.html"), /Brazil, June 24 to July 25 &middot; the eight groups, all 64 matches in your time zone/);
  assert.deepEqual([D.host, D.start, D.end, D.groups.length, D.matches.length], ["Brazil", "2027-06-24", "2027-07-25", 8, 64]);
});
