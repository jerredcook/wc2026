/* The tournament data builder (scripts/build-cup.mjs): the feed's matches joined to FIFA's knockout
   schedule, the results once matches are played, and the gate that stops a feed that does not add up
   from replacing a good file.
   The feed copies are the real scoreboards as they stood on 2026-12-30, trimmed with slim(): the 2027
   tournament (nothing played yet) and the finished 2023 one. Beside them are FIFA's own match calendars
   for both, cut down to what is compared here (test/fixtures/cup-w20xx-fifa.json). */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { build, slim, cityKey, dayIn, EDITIONS } from "../scripts/build-cup.mjs";
import Cup from "../js/cup.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ED = EDITIONS.w2027, ED23 = EDITIONS.w2023;
const feed = () => JSON.parse(readFileSync(path.join(HERE, "fixtures", "cup-w2027-feed.json"), "utf8"));
const feed23 = () => JSON.parse(readFileSync(path.join(HERE, "fixtures", "cup-w2023-feed.json"), "utf8"));
const fifa = year => JSON.parse(readFileSync(path.join(HERE, "fixtures", `cup-w${year}-fifa.json`), "utf8")).matches;
const NOW = new Date("2027-01-02T03:04:05Z");
const made = (board = feed(), old = null) => build(board, ED, old, NOW);
const made23 = (board = feed23()) => build(board, ED23, null, NOW);
const cityOf = (d, m) => d.venues.find(v => v.id === m.venue).city;
const nameOf = (d, id) => (d.teams.find(t => t.id === id) || {}).name;
/* FIFA's name for a team where the feed uses another. */
const FIFA_NAME = { "USA": "United States", "DPR Korea": "North Korea", "Korea Republic": "South Korea", "China PR": "China" };
/* FIFA's match at the same kickoff in the same city. */
const fifaMatch = (F, d, m) => { const f = F.filter(x => Date.parse(x.date) === Date.parse(m.date) && cityKey(x.city) === cityKey(cityOf(d, m))); assert.equal(f.length, 1, `one FIFA match at ${m.date} in ${cityOf(d, m)}`); return f[0]; };
/* The feed's event for a knockout match number, found the way the builder finds it. */
const eventOf = (board, no) => {
  const [, stage, day, city] = ED.knockout.find(k => k[0] === no);
  return board.events.find(e => e.season.slug !== "group-stage" && dayIn(e.date, ED.zone) === day && cityKey(e.competitions[0].venue.address.city) === cityKey(city) && stage);
};
const team = (id, name, abbr) => ({ id, displayName: name, abbreviation: abbr, logo: "https://example.test/" + abbr + ".png", color: "111111", alternateColor: "eeeeee" });

test("cup: the 2027 feed builds the whole tournament", () => {
  const { data: d, problems } = made();
  assert.deepEqual(problems, []);
  assert.equal(d.matches.length, 64);
  assert.deepEqual(Object.fromEntries(["group", "r16", "qf", "sf", "third", "final"].map(s => [s, d.matches.filter(m => m.stage === s).length])), { group: 48, r16: 8, qf: 4, sf: 2, third: 1, final: 1 });
  assert.equal(d.groups.length, 8);
  for (const g of d.groups) {
    assert.equal(g.teams.length + g.open.length, 4, "Group " + g.name + " is full");
    assert.equal(d.matches.filter(m => m.group === g.name).length, 6, "Group " + g.name + " has six matches");
  }
  assert.equal(d.teams.length + d.open.length, 32);
  assert.equal(d.venues.length, 8);
  assert.deepEqual(d.venues.filter(v => /^Est/.test(v.name)).map(v => v.name), ["Estádio Mineirão", "Estádio Beira-Rio", "Estádio do Maracanã"], "names the feed writes without accents are spelled out");
  assert.deepEqual(d.venues.map(v => v.city), ["Belo Horizonte", "Brasília", "Fortaleza", "Porto Alegre", "Recife", "Rio de Janeiro", "Salvador", "São Paulo"]);
  assert.equal(new Set(d.matches.map(m => m.id)).size, 64, "no match twice");
  assert.deepEqual(d.matches.map(m => m.date), d.matches.map(m => m.date).slice().sort(), "in kickoff order");
  assert.ok(d.matches.every(m => m.tv.length && d.venues.some(v => v.id === m.venue)), "every match has a stadium and a channel");
  assert.equal(d.captured, "2027-01-02T03:04Z");
});

test("cup: the United States' group and its three matches", () => {
  const { data: d } = made();
  const usa = d.teams.find(t => t.abbr === "USA"), H = d.groups.find(g => g.name === "H");
  assert.equal(usa.group, "H");
  assert.deepEqual(H.teams.map(id => d.teams.find(t => t.id === id).name), ["Philippines", "Republic of Ireland", "Sweden", "United States"]);
  const mine = d.matches.filter(m => m.home === usa.id || m.away === usa.id);
  assert.deepEqual(mine.map(m => [m.date, cityOf(d, m)]), [["2027-06-29T00:00Z", "Porto Alegre"], ["2027-07-04T19:00Z", "São Paulo"], ["2027-07-09T00:00Z", "Brasília"]]);
  assert.ok(usa.logo.startsWith("https://"));
});

test("cup: the three play-off places are open, on the side of the match the feed leaves empty", () => {
  const { data: d } = made();
  assert.deepEqual(d.open.map(o => [o.slot, o.group, o.among.join("/")]), [["A4", "A", "Austria/El Salvador"], ["D4", "D", "Venezuela/South Africa"], ["E2", "E", "Haiti/Ghana"]]);
  assert.deepEqual(d.groups.filter(g => g.open.length).map(g => [g.name, g.teams.length, g.open]), [["A", 3, ["A4"]], ["D", 3, ["D4"]], ["E", 3, ["E2"]]]);
  const open = d.matches.filter(m => m.stage === "group" && m.slots);
  assert.equal(open.length, 9, "three matches for each open place");
  for (const m of open) {
    assert.equal((m.home === null) + (m.away === null), 1, "one side is known");
    assert.deepEqual(m.slots, m.home === null ? [m.group + (m.group === "E" ? "2" : "4"), null] : [null, m.group + (m.group === "E" ? "2" : "4")]);
  }
  assert.ok(d.matches.filter(m => m.stage === "group" && !m.slots).every(m => m.home && m.away), "every other group match has both teams");
  assert.ok(!d.teams.some(t => /TBD/.test(t.name + t.abbr)), "a placeholder is never listed as a team");
});

test("cup: every knockout match is placed by its day and city and carries FIFA's pairing", () => {
  const { data: d } = made();
  const ko = d.matches.filter(m => m.no).sort((a, b) => a.no - b.no);
  assert.deepEqual(ko.map(m => m.no), Array.from({ length: 16 }, (_, i) => 49 + i));
  const at = no => { const m = ko.find(x => x.no === no); return [m.stage, m.date, cityOf(d, m), m.slots.join(" v ")]; };
  assert.deepEqual(at(49), ["r16", "2027-07-10T23:00Z", "Fortaleza", "1A v 2B"]);
  assert.deepEqual(at(50), ["r16", "2027-07-10T19:00Z", "Recife", "1C v 2D"]);
  assert.deepEqual(at(56), ["r16", "2027-07-13T21:00Z", "Brasília", "1H v 2G"]);
  assert.deepEqual(at(58), ["qf", "2027-07-16T19:00Z", "Rio de Janeiro", "W53 v W54"]);
  assert.deepEqual(at(61), ["sf", "2027-07-20T19:00Z", "São Paulo", "W57 v W58"]);
  assert.deepEqual(at(63), ["third", "2027-07-24T19:00Z", "São Paulo", "L61 v L62"]);
  assert.deepEqual(at(64), ["final", "2027-07-25T19:00Z", "Rio de Janeiro", "W61 v W62"]);
  assert.ok(ko.every(m => m.home === null && m.away === null), "no knockout team is known yet");
  assert.ok(d.matches.filter(m => !m.no).every(m => m.stage === "group"), "only knockout matches are numbered");
});

test("cup: the knockout schedule as entered is a real bracket", () => {
  for (const E of [ED, ED23]) {
    const K = E.knockout, by = stage => K.filter(k => k[1] === stage), sides = rows => rows.flatMap(k => [k[4], k[5]]).sort();
    assert.deepEqual(sides(by("r16")), E.groups.flatMap(g => ["1" + g, "2" + g]).sort(), "each group's winner and runner-up play once in the round of 16");
    for (const k of by("r16")) { assert.match(k[4], /^1[A-H]$/); assert.match(k[5], /^2[A-H]$/); assert.notEqual(k[4][1], k[5][1], "two teams from one group do not meet again at once"); }
    assert.deepEqual(sides(by("qf")), by("r16").map(k => "W" + k[0]).sort(), "each round-of-16 winner plays one quarter-final");
    assert.deepEqual(sides(by("sf")), by("qf").map(k => "W" + k[0]).sort(), "each quarter-final winner plays one semi-final");
    assert.deepEqual(sides(by("final")), by("sf").map(k => "W" + k[0]).sort());
    assert.deepEqual(sides(by("third")), by("sf").map(k => "L" + k[0]).sort());
    assert.equal(new Set(K.map(k => k[0])).size, 16);
    assert.deepEqual(K.map(k => k[0]).sort((a, b) => a - b), Array.from({ length: 16 }, (_, i) => 49 + i));
    assert.equal(new Set(K.map(k => k[1] + k[2] + cityKey(k[3]))).size, 16, "no two knockout matches of a round share a day and a city, which is how they are told apart in the feed");
    assert.deepEqual(Object.values(E.counts).reduce((a, b) => a + b, 0), 64);
  }
  /* 2027: follow a slot to its semi-final. A group's winner and runner-up are in opposite halves. (In 2023 they were not.) */
  const K = ED.knockout, next = slot => K.find(k => k[4] === slot || k[5] === slot), semi = slot => { let k = next(slot); while (k[1] !== "sf") k = next("W" + k[0]); return k[0]; };
  for (const g of ED.groups) assert.notEqual(semi("1" + g), semi("2" + g), `the winner and runner-up of Group ${g} can only meet again in the final`);
});

test("cup: all 64 matches of 2027 are the ones in FIFA's own calendar", () => {
  /* Who meets whom in the knockout rounds is entered by hand in the script. FIFA's calendar, read the same day as
     the feed, has every match's number, kickoff, city and sides: each match built here must be one of them. */
  const { data: d } = made(), F = fifa(2027), seen = new Set();
  assert.equal(F.length, 64);
  for (const m of d.matches) {
    const x = fifaMatch(F, d, m); seen.add(x.no);
    for (const [i, id] of [m.home, m.away].entries()) {
      const theirs = [x.a, x.b][i];
      if (id) assert.equal(nameOf(d, id), FIFA_NAME[theirs] || theirs, `match ${x.no}, side ${i}`);
      else if (m.no) assert.equal(m.slots[i].replace(/^L/, "RU"), theirs, `match ${x.no}: who meets`);
      else assert.ok(theirs.startsWith(m.slots[i] + " "), `match ${x.no}: the place still to be won is ${theirs}`);
    }
    assert.equal(m.no || null, x.no > 48 ? x.no : null, "the knockout matches carry FIFA's numbers");
    assert.equal(m.group || "", x.group || "");
  }
  assert.equal(seen.size, 64, "and each of FIFA's matches is matched once");
});

test("cup: the finished 2023 tournament builds whole, and every result is the one FIFA has", () => {
  const { data: d, problems, notes } = made23(), F = fifa(2023);
  assert.deepEqual(problems, []);
  assert.deepEqual(notes, [], "every goal list adds up to its score, and every knockout team is the one the tables and results lead to");
  assert.deepEqual([d.edition, d.matches.length, d.teams.length, d.open.length, d.venues.length, d.tiebreak, d.through], ["w2023", 64, 32, 0, 10, "overall", 2]);
  assert.ok(d.matches.every(m => m.st === "post" && m.home && m.away), "every match played, every team known");
  for (const m of d.matches) {
    const x = fifaMatch(F, d, m);
    assert.deepEqual([nameOf(d, m.home), nameOf(d, m.away)], [x.a, x.b].map(n => FIFA_NAME[n] || n), `match ${x.no}: the same two teams, the same way round`);
    assert.deepEqual(m.score, x.score, `match ${x.no}: the score`);
    assert.deepEqual(m.pens || null, x.pens || null, `match ${x.no}: the shoot-out`);
    assert.equal(m.how || "", x.type === 2 ? "pens" : x.type === 3 ? "aet" : "", `match ${x.no}: how it was settled`);
    if (m.no) { assert.equal(m.no, x.no); assert.deepEqual(m.slots.map(s => s.replace(/^L/, "RU")), x.slots, `match ${x.no}: who meets`); }
    else assert.equal(m.group, x.group);
  }
  assert.deepEqual(d.matches.filter(m => m.no).map(m => m.no).sort((a, b) => a - b), Array.from({ length: 16 }, (_, i) => 49 + i));
  assert.ok(d.teams.every(t => !("rank" in t)), "no ranking for 2023: it was not one of that tournament's tie-breaks");
  /* The file in the repository is this build. */
  const { captured, ...onFile } = JSON.parse(readFileSync(path.join(HERE, "..", "data", "cup", "w2023.json"), "utf8")), { captured: c2, ...built } = d;
  assert.deepEqual(onFile, built);
  assert.ok(!isNaN(Date.parse(captured)));
});

test("cup: where the feed and the results on file disagree it is noted, and the feed's version is still written", () => {
  /* A goal missing from the feed's list. */
  const short = feed23(), fin = short.events.find(e => e.season.slug === "final").competitions[0];
  fin.details = fin.details.filter(x => !x.scoringPlay);
  const a = made23(short);
  assert.deepEqual(a.problems, []);
  assert.deepEqual(a.notes.length, 1); assert.match(a.notes[0], /^match \d+: the feed lists 0 goals for a side that scored 1$/);
  assert.deepEqual(a.data.matches.find(m => m.stage === "final").score, [1, 0], "the score stands");

  /* A knockout team the tables did not expect: the feed has New Zealand where Norway finished second in Group A. */
  const wrong = feed23(), all = wrong.events.flatMap(e => e.competitions[0].competitors), nz = all.find(x => x.team.displayName === "New Zealand").team;
  const r16 = wrong.events.find(e => e.season.slug === "round-of-16" && e.competitions[0].competitors.some(x => x.team.displayName === "Japan"));
  const nor = r16.competitions[0].competitors.find(x => x.team.displayName === "Norway"), norId = nor.team.id;
  nor.team = nz; for (const x of r16.competitions[0].details) if (x.team.id === norId) x.team.id = nz.id;      // its goal goes with it
  const b = made23(wrong);
  assert.deepEqual(b.problems, []);
  assert.deepEqual(b.notes, ["match 50: the feed names New Zealand where the results on file give Norway"]);
  assert.equal(nameOf(b.data, b.data.matches.find(m => m.no === 50).away), "New Zealand", "the feed is what happened: it is written as it is");

  /* A group result changed after the event (Morocco 0-0 Colombia, not 1-0): both of Group H's places would differ. */
  const replayed = feed23(), mc = replayed.events.find(e => e.competitions[0].competitors.every(x => ["Morocco", "Colombia"].includes(x.team.displayName))).competitions[0];
  for (const x of mc.competitors) { x.score = "0"; x.winner = false; } mc.details = mc.details.filter(x => !x.scoringPlay);
  const c = made23(replayed);
  assert.deepEqual(c.notes.slice().sort(), ["match 55: the feed names Morocco where the results on file give Germany"], "with that draw Germany, not Morocco, would have gone through");
});

test("cup: where the feed calls the other side home, the knockout slots turn with it", () => {
  const b = feed23(), m49 = made23().data.matches.find(m => m.no === 49), e = b.events.find(x => String(x.id) === m49.id);
  for (const x of e.competitions[0].competitors) x.homeAway = x.homeAway === "home" ? "away" : "home";
  const { data: d, problems, notes } = made23(b), m = d.matches.find(x => x.no === 49);
  assert.deepEqual([problems, notes], [[], []], "the same two teams the other way round is not a disagreement");
  assert.deepEqual([nameOf(d, m.home), nameOf(d, m.away), m.slots, m.score, m.won], ["Spain", "Switzerland", ["2C", "1A"], [5, 1], 0], "each slot stays with the side it belongs to");
  assert.deepEqual(m49.slots, ["1A", "2C"]);
  const q = Cup.filled({ ...d, matches: d.matches.map(x => (x.no ? { ...x, home: null, away: null } : x)) }).matches;
  assert.deepEqual([nameOf(d, q.find(x => x.no === 49).home), nameOf(d, q.find(x => x.no === 57).home)], ["Spain", "Spain"], "and the bracket fills the same from there");
});

test("cup: each 2027 team carries its FIFA ranking, the last thing that can part two teams", () => {
  const ranks = { USA: 4, Ireland: 17, Sweden: 10, Philippines: 40, Brazil: 7, "North Korea": 12 };
  const { data: d } = build(feed(), ED, null, NOW, ranks), rank = n => d.teams.find(t => t.name === n).rank;
  assert.equal(d.tiebreak, "h2h");
  assert.deepEqual(["United States", "Republic of Ireland", "Sweden", "Philippines", "Brazil", "North Korea"].map(rank), [4, 17, 10, 40, 7, 12], "FIFA lists the United States as USA and the Republic of Ireland as Ireland");
  assert.ok(!("rank" in d.teams.find(t => t.name === "Japan")), "a team the ranking does not have gets no made-up position");
  /* When the ranking file cannot be read, the positions on file stand and the file is unchanged. */
  const again = build(feed(), ED, d, new Date("2027-03-03T03:03:03Z"), null);
  assert.equal(again.data.teams.find(t => t.name === "United States").rank, 4);
  assert.equal(again.same, true);
  assert.equal(build(feed(), ED, d, NOW, { ...ranks, USA: 1 }).same, false, "a new ranking is a change");
  for (const bad of [0, -3, 2.5, "4", null]) assert.ok(!("rank" in build(feed(), ED, null, NOW, { USA: bad }).data.teams.find(t => t.name === "United States")), "only a whole position counts");
  /* The file in the repository: all 29 teams ranked, from the ranking on file. */
  const onFile = JSON.parse(readFileSync(path.join(HERE, "..", "data", "cup", "w2027.json"), "utf8"));
  assert.equal(onFile.tiebreak, "h2h");
  assert.ok(onFile.teams.every(t => Number.isInteger(t.rank) && t.rank > 0 && t.rank < 250), "every team in the file has a position");
});

test("cup: a tournament still to come is written without a single result field, and a postponed match says so", () => {
  const { data: d } = made();
  assert.ok(d.matches.every(m => Cup.RES.every(k => !(k in m))));
  /* A match being played when the file is built is written as not yet played: a minute and a score frozen in the
     file would be shown as live for hours. The page reads it from the feed. Its result is written once it is over. */
  const live = feed(), e = live.events[0], c = e.competitions[0];
  e.status = { displayClock: "67'", type: { name: "STATUS_SECOND_HALF", state: "in", completed: false, shortDetail: "67'" } }; c.competitors[0].score = "1"; c.competitors[1].score = "0";
  assert.deepEqual(Cup.result(e), { st: "in", score: [1, 0], clock: "67'" }, "the feed does say it is being played");
  assert.equal(JSON.stringify(made(live).data), JSON.stringify(d), "and the file is exactly what it was before kickoff");
  e.status = { displayClock: "90'+5'", type: { name: "STATUS_FULL_TIME", state: "post", completed: true, shortDetail: "FT" } };
  const over = made(live).data.matches.find(m => m.id === String(e.id));
  assert.deepEqual([over.st, over.score, over.won], ["post", [1, 0], 0]);
  const b = feed(); b.events[0].status = { type: { name: "STATUS_POSTPONED", state: "post", completed: false, description: "Postponed" } };
  const p = made(b).data.matches.find(m => m.id === String(b.events[0].id));
  assert.deepEqual([p.note, p.st, p.score], ["Postponed", undefined, undefined]);
  assert.deepEqual(made(b).problems, []);
});

test("cup: a kickoff late in the Brazilian evening stays on its Brazilian day", () => {
  assert.equal(dayIn("2027-07-11T00:30Z", "America/Sao_Paulo"), "2027-07-10");
  assert.equal(dayIn("2027-07-10T23:00Z", "America/Sao_Paulo"), "2027-07-10");
  const b = feed(); eventOf(b, 49).date = "2027-07-11T00:30Z";      // 9:30 PM in Fortaleza on Jul 10
  const { data: d, problems } = made(b);
  assert.deepEqual(problems, []);
  assert.equal(d.matches.find(m => m.no === 49).date, "2027-07-11T00:30Z");
});

test("cup: city names match with or without their accents", () => {
  assert.equal(cityKey("São Paulo"), cityKey("Sao Paulo"));
  assert.equal(cityKey("Brasília"), cityKey("Brasilia"));
  const b = feed(); for (const e of b.events) if (e.competitions[0].venue.address.city === "Sao Paulo") e.competitions[0].venue.address.city = "São Paulo";
  assert.deepEqual(made(b).problems, []);
});

test("cup: a feed that does not add up is refused, with the reason", () => {
  const without = feed(); without.events.pop();
  assert.ok(made(without).problems.some(p => /63 matches, expected 64/.test(p)));

  const moved = feed(); eventOf(moved, 64).competitions[0].venue.address.city = "Salvador";
  assert.ok(made(moved).problems.some(p => /not in FIFA's schedule as entered/.test(p)), "a final in another city");
  assert.ok(made(moved).problems.some(p => /match 64 of FIFA's schedule was found 0 times/.test(p)));

  const stage = feed(); stage.events[0].season.slug = "round-of-32";
  assert.ok(made(stage).problems.some(p => /a stage the script does not know/.test(p)));

  const two = feed(), usa = two.events.flatMap(e => e.competitions[0].competitors).find(x => x.team.abbreviation === "USA").team;
  two.events.find(e => e.competitions[0].group && e.competitions[0].group.name === "Group B").competitions[0].competitors[0].team = usa;
  assert.ok(made(two).problems.some(p => /United States appears in two groups/.test(p)));

  const stray = feed(); stray.events.find(e => e.competitions[0].group && e.competitions[0].group.name === "Group B").competitions[0].competitors[0].team = team("131556", "TBD Home", "TBD");
  assert.ok(made(stray).problems.some(p => /Group B has an undecided team, but the schedule expects none there/.test(p)));

  const early = feed(); early.events[0].date = "2027-05-01T19:00Z";
  assert.ok(made(early).problems.some(p => /outside the tournament/.test(p)));

  assert.ok(made(feed(), { teams: new Array(30).fill({}) }).problems.some(p => /29 teams, fewer than the 30 already on file/.test(p)));
  assert.ok(made({ events: [] }).problems.length > 10, "an empty answer from the feed");
  assert.ok(made(null).problems.length > 10, "no answer at all");
});

test("cup: when a play-off winner is named, its place is filled", () => {
  const b = feed(), austria = team("9001", "Austria", "AUT");
  for (const e of b.events) { const c = e.competitions[0]; if (c.group && c.group.name === "Group A") for (const x of c.competitors) if (x.team.abbreviation === "TBD") x.team = austria; }
  const { data: d, problems } = made(b, made().data);
  assert.deepEqual(problems, []);
  assert.equal(d.teams.length, 30);
  assert.deepEqual(d.open.map(o => o.slot), ["D4", "E2"]);
  const A = d.groups.find(g => g.name === "A");
  assert.deepEqual([A.teams.length, A.open], [4, []]);
  assert.deepEqual(d.teams.find(t => t.id === "9001"), { id: "9001", name: "Austria", abbr: "AUT", group: "A", logo: "https://example.test/AUT.png", color: "111111", alt: "eeeeee" });
  assert.ok(d.matches.filter(m => m.group === "A").every(m => m.home && m.away && !m.slots), "Group A's matches no longer carry an open place");
});

test("cup: when a knockout match gets its teams it keeps its place in the bracket", () => {
  const b = feed(), e = eventOf(b, 49);
  e.competitions[0].competitors.find(x => x.homeAway === "home").team = team("2752", "Brazil", "BRA");
  e.competitions[0].competitors.find(x => x.homeAway === "away").team = team("5159", "England", "ENG");
  const { data: d, problems } = made(b);
  assert.deepEqual(problems, []);
  const m = d.matches.find(x => x.no === 49);
  assert.deepEqual([m.home, m.away, m.slots], ["2752", "5159", ["1A", "2B"]]);
  assert.equal(d.teams.length, 29, "a knockout match adds no team to the groups");
});

test("cup: nothing changed means the same file, down to the time it was captured", () => {
  const first = made().data;
  const again = build(feed(), ED, JSON.parse(JSON.stringify(first)), new Date("2027-03-03T03:03:03Z"));
  assert.equal(again.same, true);
  assert.equal(JSON.stringify(again.data), JSON.stringify(first));
  const b = feed(); b.events[0].date = "2027-06-24T20:00Z";
  const changed = build(b, ED, first, new Date("2027-03-03T03:03:03Z"));
  assert.equal(changed.same, false);
  assert.equal(changed.data.captured, "2027-03-03T03:03Z");
});

test("cup: slim keeps everything the builder and the page read, and little else", () => {
  for (const [f, E] of [[feed, ED], [feed23, ED23]]) {
    const rich = f();
    for (const e of rich.events) {
      e.links = [{ href: "x" }]; e.uid = "u"; e.status.period = 2; e.status.type.id = "28";
      const c = e.competitions[0]; c.odds = [null]; c.competitors[0].records = []; c.competitors[1].form = "WWL";
      for (const x of c.details || []) { x.type = { id: "70", text: "Goal" }; x.scoreValue = 1; x.redCard = x.redCard || false; if (x.athletesInvolved) x.athletesInvolved[0].jersey = "9"; }
    }
    assert.equal(JSON.stringify(slim(rich)), JSON.stringify(f()), "the extras are dropped, and what is kept is kept exactly");
    assert.equal(JSON.stringify(build(slim(rich), E, null, NOW).data), JSON.stringify(build(f(), E, null, NOW).data));
  }
  assert.deepEqual(slim(null), { events: [] }); assert.deepEqual(slim({}), { events: [] });
});

test("cup: the tournament file in the repository is whole", () => {
  const d = JSON.parse(readFileSync(path.join(HERE, "..", "data", "cup", "w2027.json"), "utf8"));
  assert.equal(d.edition, "w2027");
  assert.equal(d.matches.length, 64);
  assert.equal(d.teams.length + d.open.length, 32);
  assert.ok(!isNaN(Date.parse(d.captured)));
  const ids = new Set(d.teams.map(t => t.id)), venues = new Set(d.venues.map(v => v.id));
  for (const m of d.matches) {
    assert.ok(venues.has(m.venue), "match " + m.id + " names a stadium on file");
    for (const [i, side] of [m.home, m.away].entries()) assert.ok(side ? ids.has(side) : m.slots && m.slots[i], "match " + m.id + " has a team or a slot on each side");
    assert.ok(Date.parse(m.date) >= Date.parse(d.start + "T00:00Z") && Date.parse(m.date) <= Date.parse(d.end + "T00:00Z") + 2 * 864e5);
  }
  for (const g of d.groups) { assert.equal(g.teams.length + g.open.length, 4); assert.ok(g.teams.every(id => ids.has(id) && d.teams.find(t => t.id === id).group === g.name)); }
  assert.deepEqual(d.matches.filter(m => m.no).map(m => m.no).sort((a, b) => a - b), Array.from({ length: 16 }, (_, i) => 49 + i));
  assert.deepEqual(d.matches.filter(m => m.no).map(m => [m.no, ...m.slots]).sort((a, b) => a[0] - b[0]), ED.knockout.map(k => [k[0], k[4], k[5]]), "the bracket on file is the one entered in the script");
  assert.ok(readFileSync(path.join(HERE, "..", "data", "cup", "w2027.json"), "utf8").endsWith("}\n"));
});
