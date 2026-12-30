/* The tournament page's logic (js/cup.js): what an undecided side is called, the countdown, the schedule
   by day in the reader's time zone, the bracket as a tree, and what each section puts on screen.
   The tournament is built from the real 2027 feed as it stood on 2026-12-30 (test/fixtures/cup-w2027-feed.json). */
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
/* What a reader sees: tags out, one line per row. */
const text = html => html.replace(/<img[^>]*>/g, "").replace(/<div class="mw">/g, "\n").replace(/<\/(div|li|summary|details|ul)>/g, "\n").replace(/<[^>]+>/g, "").replace(/&middot;/g, "·").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/[ \t]+/g, " ").replace(/ ?\n ?/g, "\n").replace(/\n+/g, "\n").trim();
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
  assert.equal(head("2027-06-30T12:00:00Z"), "Brazil · June 24 – July 25, 2027\nThe tournament is under way");
  assert.match(head("2027-08-01T12:00:00Z"), /The tournament is over/);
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
  assert.match(html, /const EDITION = "w2027", FOCUS = "USA"/);
  assert.deepEqual([...html.matchAll(/<script[^>]*\ssrc="([^"]+)"/g)].map(m => m[1]), ["js/cup.js", "js/count.js"]);
  for (const id of ["head", "focus", "groups", "schedule", "bracket", "stadiums", "stamp"]) assert.match(html, new RegExp(`id="${id}"`), `the page has a place for #${id}`);
  for (const f of ["head", "focusCard", "groups", "groupsLine", "schedule", "scheduleLine", "bracket", "bracketLine", "stadiums", "stadiumsLine"]) { assert.equal(typeof Cup[f], "function"); assert.match(html, new RegExp(`Cup\\.${f}\\(`), `the page draws with Cup.${f}`); }
  assert.match(html, /href="ao\.html"/, "a way back to the app");
  for (const m of html.matchAll(/on(?:toggle|click)="([a-zA-Z_$]+)\(/g)) assert.match(html, new RegExp("function " + m[1] + "\\("), `${m[1]} is called from the markup and must exist`);
  assert.match(html, /ontoggle="setOpen\(/);
  assert.match(html, /not affiliated with FIFA/);
});
