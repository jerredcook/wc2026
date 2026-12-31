/* The tournament's arithmetic (js/cup.js): what the feed says about a match, the group tables and their
   tie-breaks, and who goes where in the knockout rounds.

   Two kinds of test. Small made-up groups pin each tie-break rule of FIFA's regulations on its own. And the
   finished 2023 tournament (the real feed, test/fixtures/cup-w2023-feed.json) is played back through the same
   code: its tables and its knockout rounds must come out as they really did, at every moment along the way. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import Cup from "../js/cup.js";
import { build, EDITIONS } from "../scripts/build-cup.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const read = f => JSON.parse(readFileSync(path.join(HERE, "fixtures", f), "utf8"));
const NOW = new Date("2027-01-02T03:04:05Z");
const D23 = build(read("cup-w2023-feed.json"), EDITIONS.w2023, null, NOW).data;
const D27 = build(read("cup-w2027-feed.json"), EDITIONS.w2027, null, NOW).data;
const copy = x => JSON.parse(JSON.stringify(x));
const nameOf = (d, id) => (d.teams.find(t => t.id === id) || {}).name || null;
const idOf = (d, name) => d.teams.find(t => t.name === name).id;
const meet = (d, a, b) => d.matches.find(m => [nameOf(d, m.home), nameOf(d, m.away)].sort().join("|") === [a, b].sort().join("|"));

/* ── What the feed says about one match ── */
/* One event of the feed's scoreboard, as little of it as a case needs. */
const event = (o = {}) => ({ id: "9", date: "2027-06-24T19:00Z",
  status: { displayClock: o.clock || "0'", type: { name: o.name || "STATUS_SCHEDULED", state: o.state || "pre", completed: o.completed, description: o.desc, shortDetail: o.short } },
  competitions: [{ attendance: o.att, details: o.details, competitors: [
    { homeAway: "home", score: o.hs, shootoutScore: o.hp, winner: o.hw, team: { id: "1", displayName: "Home", abbreviation: "HOM" } },
    { homeAway: "away", score: o.as, shootoutScore: o.ap, winner: o.aw, team: { id: "2", displayName: "Away", abbreviation: "AWY" } }] }] });
const play = (min, team, flags, who) => Object.assign({ clock: { displayValue: min }, team: { id: team }, athletesInvolved: who ? [{ displayName: who }] : undefined }, flags);

test("results: nothing before kickoff, the score and minute while it is played, the result afterwards", () => {
  assert.deepEqual(Cup.result(event({ hs: "0", as: "0" })), {}, "the feed's \"0\" before kickoff is not a score");
  assert.deepEqual(Cup.result(event({ state: "in", name: "STATUS_FIRST_HALF", clock: "23'", short: "23'", hs: "1", as: "0" })), { st: "in", score: [1, 0], clock: "23'" });
  assert.deepEqual(Cup.result(event({ state: "in", name: "STATUS_HALFTIME", clock: "45'+3'", short: "HT", hs: "1", as: "0" })), { st: "in", score: [1, 0], clock: "HT" }, "at half time the running clock is frozen: the status says what is happening");
  assert.deepEqual(Cup.result(event({ state: "post", completed: true, name: "STATUS_FULL_TIME", short: "FT", hs: "2", as: "1", att: 41234 })), { st: "post", score: [2, 1], won: 0, att: 41234 });
  assert.deepEqual(Cup.result(event({ state: "post", completed: true, name: "STATUS_FULL_TIME", hs: "1", as: "1" })), { st: "post", score: [1, 1] }, "a draw has no winner");
  assert.deepEqual(Cup.result(event({ state: "post", completed: true, name: "STATUS_FINAL_AET", hs: "1", as: "2" })), { st: "post", score: [1, 2], how: "aet", won: 1 });
  assert.deepEqual(Cup.result(event({ state: "post", completed: true, name: "STATUS_FINAL_PEN", hs: "0", as: "0", hp: 4, ap: 5 })), { st: "post", score: [0, 0], pens: [4, 5], how: "pens", won: 1 });
  assert.deepEqual(Cup.result(event({ state: "in", name: "STATUS_SHOOTOUT", clock: "120'", short: "120'", hs: "1", as: "1", hp: 2, ap: 1 })), { st: "in", score: [1, 1], pens: [2, 1], clock: "120'" }, "a shoot-out in progress has no winner yet");
  assert.deepEqual(Cup.result(event({ state: "post", name: "STATUS_FULL_TIME", short: "FT", hs: 3, as: 0 })), { st: "post", score: [3, 0], won: 0 }, "an older copy of the feed leaves `completed` out");
  assert.deepEqual(Cup.result(event({ state: "post", completed: false, name: "STATUS_POSTPONED", desc: "Postponed", hs: "0", as: "0" })), { note: "Postponed" });
  assert.deepEqual(Cup.result(event({ state: "post", completed: false, hs: "1", as: "0" })), {}, "over but not completed, with no reason given: no result");
  for (const bad of [{ hs: "", as: "1" }, { hs: "x", as: "1" }, { hs: "-1", as: "1" }, { hs: "1.5", as: "1" }]) assert.deepEqual(Cup.result(event(Object.assign({ state: "post", completed: true }, bad))), {}, "a score that cannot be read is no result");
  for (const junk of [null, undefined, {}, { competitions: [] }, { competitions: [{}] }, "x", 7]) assert.deepEqual(Cup.result(junk), {});
});

test("results: goals and cards are listed under the team they count for", () => {
  const r = Cup.result(event({ state: "post", completed: true, name: "STATUS_FINAL_PEN", hs: "2", as: "1", hp: 5, ap: 4, details: [
    play("11'", "1", { scoringPlay: true }, "Ada One"), play("30'", "2", { yellowCard: true }, "Bea Two"), play("45'+2'", "2", { scoringPlay: true, penaltyKick: true }, "Cy Three"),
    play("60'", "1", { scoringPlay: true, ownGoal: true }, "Dee Four"), play("70'", "2", { redCard: true }, "Bea Two"), play("80'", "1", { yellowCard: true }),
    play("120'", "1", { scoringPlay: true, penaltyKick: true, shootout: true }, "Ada One"), play("15'", "77", { scoringPlay: true }, "Nobody"), play("20'", "1", {}, "Offside") ] }));
  assert.deepEqual(r.ev, [["11'", 0, "g", "Ada One"], ["30'", 1, "y", "Bea Two"], ["45'+2'", 1, "p", "Cy Three"], ["60'", 0, "o", "Dee Four"], ["70'", 1, "r", "Bea Two"], ["80'", 0, "y", ""]],
    "in order; the shoot-out's kicks, another team's play and a play that is neither goal nor card are left out");
  assert.deepEqual([r.score, r.pens, r.won], [[2, 1], [5, 4], 0], "the score decides, not the shoot-out, when the score is not level");
  /* The real thing: an own goal by a Spain player is listed under Switzerland, who were given the goal. */
  const m = meet(D23, "Switzerland", "Spain");
  assert.deepEqual(m.score, [1, 5]);
  assert.deepEqual(m.ev.filter(e => e[1] === 0 && "gpo".includes(e[2])), [["11'", 0, "o", "Laia Codina"]]);
  assert.equal(m.ev.filter(e => e[1] === 1 && "gpo".includes(e[2])).length, 5);
  for (const x of D23.matches) for (const i of [0, 1]) assert.equal((x.ev || []).filter(e => e[1] === i && "gpo".includes(e[2])).length, x.score[i], `the goals listed for match ${x.id} add up to its score`);
});

test("results: the 2023 feed, read whole", () => {
  assert.ok(D23.matches.every(m => m.st === "post" && m.score.length === 2 && m.att > 0));
  const us = meet(D23, "Sweden", "United States");
  assert.deepEqual([us.score, us.pens, us.how, us.won, us.att], [[0, 0], [5, 4], "pens", 0, 27706]);
  assert.deepEqual(us.ev, [["49'", 0, "y", "Kosovare Asllani"], ["119'", 1, "y", "Julie Ertz"]], "the nine kicks of the shoot-out are not in the list");
  const fin = D23.matches.find(m => m.stage === "final");
  assert.deepEqual([nameOf(D23, fin.home), fin.score, nameOf(D23, fin.away), fin.won, fin.how], ["Spain", [1, 0], "England", 0, undefined]);
  assert.deepEqual(fin.ev[0], ["29'", 0, "g", "Olga Carmona"]);
  assert.deepEqual(D23.matches.filter(m => m.how).map(m => [m.no, m.how]), [[52, "pens"], [54, "pens"], [57, "aet"], [59, "pens"]]);
  assert.ok(D23.matches.filter(m => m.stage !== "group").every(m => m.won === 0 || m.won === 1), "every knockout match has a winner");
  assert.equal(D23.matches.filter(m => m.stage === "group" && m.won == null).length, D23.matches.filter(m => m.stage === "group" && m.score[0] === m.score[1]).length, "in the groups only a draw has none");
  assert.ok(D27.matches.every(m => Cup.RES.every(k => !(k in m))), "a tournament still to come has no result fields at all");
});

/* ── Laying the live feed over the file ── */
test("live: the feed's newer results are laid over the file, match by match", () => {
  const before = Cup.asOf(D23, Date.parse("2023-07-01T00:00Z")), board = read("cup-w2023-feed.json"), was = JSON.stringify(before);
  assert.ok(before.matches.every(m => !m.st) && before.matches.filter(m => m.no).every(m => !m.home && !m.away), "the starting point: nothing played, no knockout team known");
  const now = Cup.apply(before, board);
  assert.deepEqual(now.matches, D23.matches, "every result, and every knockout team, as a fresh build has them");
  assert.equal(JSON.stringify(before), was, "what it was given is left as it was");
  assert.equal(Cup.apply(before, null), before); assert.equal(Cup.apply(before, {}), before); assert.equal(Cup.apply(before, { events: [] }), before);
  assert.deepEqual(Cup.apply(before, { events: [{ id: "no-such-match" }, null, { id: D23.matches[0].id }] }).matches, before.matches, "an answer about other matches, or with nothing in it, changes nothing");

  /* One match in progress. */
  const first = D23.matches[0], e = copy(board.events.find(x => String(x.id) === first.id));
  e.status = { displayClock: "67'", type: { name: "STATUS_SECOND_HALF", state: "in", completed: false, shortDetail: "67'" } };
  const live = Cup.apply(before, { events: [e] }).matches[0];
  assert.deepEqual([live.st, live.score, live.clock, live.won, live.att], ["in", first.score, "67'", undefined, undefined]);

  /* The feed went back on a result (a goal ruled out after the file was written): the feed stands. */
  const undone = copy(e); undone.status.type = { name: "STATUS_SCHEDULED", state: "pre" };
  assert.ok(!("st" in Cup.apply(D23, { events: [undone] }).matches[0]) && !("score" in Cup.apply(D23, { events: [undone] }).matches[0]));

  /* A moved kickoff comes through. */
  const moved = copy(e); moved.date = "2023-07-20T08:30Z";
  assert.equal(Cup.apply(before, { events: [moved] }).matches[0].date, "2023-07-20T08:30Z");
});

test("live: a knockout match takes the teams the feed names, the right way round", () => {
  const before = Cup.asOf(D23, Date.parse("2023-07-01T00:00Z")), board = read("cup-w2023-feed.json");
  const m52 = D23.matches.find(m => m.no === 52), e = copy(board.events.find(x => String(x.id) === m52.id));
  const got = Cup.apply(before, { events: [e] }).matches.find(m => m.no === 52);
  assert.deepEqual([nameOf(D23, got.home), nameOf(D23, got.away), got.pens], ["Sweden", "United States", [5, 4]]);

  /* A team the file has never heard of (a play-off winner named after the file was built) is shown, not dropped. */
  const odd = copy(e); odd.competitions[0].competitors.find(x => x.homeAway === "away").team = { id: "9999", displayName: "Atlantis", abbreviation: "ATL", logo: "https://example.test/atl.png" };
  const withNew = Cup.apply(before, { events: [odd] });
  assert.equal(withNew.matches.find(m => m.no === 52).away, "9999");
  assert.deepEqual(withNew.teams.find(t => t.id === "9999"), { id: "9999", name: "Atlantis", abbr: "ATL", group: "", logo: "https://example.test/atl.png", color: "", alt: "" });
  assert.equal(before.teams.length, 32, "the file's own list is not touched");
  const tbd = copy(e); for (const x of tbd.competitions[0].competitors) x.team = { id: "131556", displayName: "TBD Home", abbreviation: "TBD" };
  assert.deepEqual([Cup.apply(before, { events: [tbd] }).matches.find(m => m.no === 52).home, Cup.apply(before, { events: [tbd] }).teams.length], [null, 32], "a placeholder is not a team");

  /* The file says Sweden are at home; the feed has since turned the match round. The score follows the file's sides. */
  const turned = copy(e); for (const x of turned.competitions[0].competitors) x.homeAway = x.homeAway === "home" ? "away" : "home";
  const t = Cup.apply(D23, { events: [turned] }).matches.find(m => m.no === 52);
  assert.deepEqual([nameOf(D23, t.home), t.pens, t.won, t.ev], ["Sweden", [5, 4], 0, m52.ev]);
  /* The same when the file knows only one of the two so far: Sweden stay where the file has them, the United States
     take the side that is free (not Sweden v Sweden), and the result still follows the file's sides. */
  const half = Object.assign({}, before, { matches: before.matches.map(m => (m.no === 52 ? Object.assign({}, m, { home: m52.home }) : m)) });
  const h = Cup.apply(half, { events: [turned] }).matches.find(m => m.no === 52);
  assert.deepEqual([nameOf(D23, h.home), nameOf(D23, h.away), h.pens, h.won], ["Sweden", "United States", [5, 4], 0]);
  const otherHalf = Object.assign({}, before, { matches: before.matches.map(m => (m.no === 52 ? Object.assign({}, m, { away: m52.away }) : m)) });
  const o2 = Cup.apply(otherHalf, { events: [turned] }).matches.find(m => m.no === 52);
  assert.deepEqual([nameOf(D23, o2.home), nameOf(D23, o2.away), o2.pens], ["Sweden", "United States", [5, 4]]);
});

/* ── Group tables ── */
/* A four-team group from its results, written "A 2-1 B" (add " live" for a match in progress). */
function group(results, o = {}) {
  const ids = ["A", "B", "C", "D"];
  const matches = results.map((r, i) => { const x = /^(\w) (\d+)-(\d+) (\w)( live)?$/.exec(r); if (!x) throw new Error("cannot read " + r);
    return Object.assign({ id: "m" + i, date: `2027-06-2${i}T19:00Z`, stage: "group", group: "A", home: x[1], away: x[4], st: x[5] ? "in" : "post", score: [+x[2], +x[3]] }, o.ev && o.ev[i] ? { ev: o.ev[i] } : {}); });
  return { tiebreak: o.rule || "h2h", through: 2, open: [], venues: [], groups: [{ name: "A", teams: ids, open: o.open || [] }], matches,
    teams: ids.map(id => Object.assign({ id, name: "Team " + id, abbr: id, group: "A", logo: "" }, o.rank ? { rank: o.rank[id] } : {})) };
}
const places = d => Cup.table(d, "A").rows.map(r => r.id).join("");
const why = d => Cup.table(d, "A").rows.map(r => r.by || "-").join(" ");

test("table: points, goals and the order when nobody is level", () => {
  const d = group(["A 2-0 B", "C 1-1 D", "A 1-0 C", "B 3-0 D", "A 0-0 D", "B 1-1 C"]), T = Cup.table(d, "A");
  assert.deepEqual(T.rows.map(({ id, p, w, d, l, gf, ga, gd, pts }) => [id, p, w, d, l, gf, ga, gd, pts]),
    [["A", 3, 2, 1, 0, 3, 0, 3, 7], ["B", 3, 1, 1, 1, 4, 3, 1, 4], ["C", 3, 0, 2, 1, 2, 3, -1, 2], ["D", 3, 0, 2, 1, 1, 4, -3, 2]]);
  assert.deepEqual([T.name, T.played, T.of, T.live, T.complete], ["A", 6, 6, false, true]);
  assert.equal(why(d), "- - gd gd", "C and D drew with each other: goal difference in all matches");
  assert.equal(Cup.table(d, "Z"), null, "no such group");
  const early = group(["A 2-0 B"]);
  assert.deepEqual([places(early), Cup.table(early, "A").played, Cup.table(early, "A").complete], ["ACDB", 1, false], "after one match: the winner, the two yet to play, the loser");
});

test("table 2027: the match between two teams level on points comes before goal difference", () => {
  const r = ["A 1-0 B", "A 1-0 C", "D 1-0 A", "B 5-0 C", "B 5-0 D", "C 0-0 D"];      // A and B on 6; A won their match, B has +9 to A's +1
  assert.deepEqual([places(group(r)), why(group(r))], ["ABDC", "h2h h2h - -"]);
  assert.deepEqual([places(group(r, { rule: "overall" })), why(group(r, { rule: "overall" }))], ["BADC", "gd gd - -"], "by the 2023 rules the same results put B first");
});

test("table 2027: two teams that drew go to goal difference, goals, cards and then the ranking", () => {
  const rest = ["A 1-0 D", "B 1-0 D", "C 1-0 D"];                                       // C third and D fourth, whatever A and B do
  assert.deepEqual([places(group(["A 1-1 B", "A 3-0 C", "B 1-0 C", ...rest])), why(group(["A 1-1 B", "A 3-0 C", "B 1-0 C", ...rest]))], ["ABCD", "gd gd - -"]);
  assert.deepEqual([places(group(["A 1-1 B", "B 1-0 C", "A 2-1 C", ...rest])), why(group(["A 1-1 B", "B 1-0 C", "A 2-1 C", ...rest]))], ["ABCD", "gf gf - -"], "the same goal difference: more goals scored");
  const same = ["B 1-1 A", "A 1-0 C", "B 1-0 C", ...rest];                              // nothing between A and B but their cards
  assert.deepEqual([places(group(same)), why(group(same))], ["ABCD", "level level - -"], "nothing here can tell them apart: left as they are, and said so");
  const card = { 0: [["40'", 1, "y", "Player One"]] };                                  // a yellow card for A (the away side of the first match)
  assert.deepEqual([places(group(same, { ev: card })), why(group(same, { ev: card }))], ["BACD", "cards cards - -"]);
  assert.deepEqual([places(group(same, { rank: { A: 9, B: 3, C: 20, D: 30 } })), why(group(same, { rank: { A: 9, B: 3, C: 20, D: 30 } }))], ["BACD", "rank rank - -"], "the better-ranked team");
  assert.deepEqual(places(group(same, { ev: card, rank: { A: 1, B: 50, C: 20, D: 30 } })), "BACD", "cards come before the ranking");
  assert.deepEqual(why(group(same, { rank: { A: 9, B: undefined, C: 20, D: 30 } })), "level level - -", "a ranking is only used when both teams have one");
});

test("table 2027: three teams level, and the matches between them tell none apart", () => {
  const d = group(["A 1-0 B", "B 1-0 C", "C 1-0 A", "A 3-0 D", "B 2-0 D", "C 1-0 D"]);  // a ring of 1-0 wins; all on 6
  assert.deepEqual([places(d), why(d)], ["ABCD", "gd gd gd -"]);
});

test("table 2027: three teams level, told apart by goal difference in the matches between them", () => {
  /* A beat B 3-0, B beat C 1-0, C beat A 1-0: three points each between them, and goal differences of +2 (A),
     0 (C) and -2 (B). That is the order, whatever B's 5-0 over D does to its goal difference in all matches. */
  const r = ["A 3-0 B", "B 1-0 C", "C 1-0 A", "A 1-0 D", "B 5-0 D", "C 1-0 D"];
  assert.deepEqual([places(group(r)), why(group(r))], ["ACBD", "h2h h2h h2h -"]);
  assert.deepEqual(places(group(r, { rule: "overall" })), "BACD", "by the 2023 rules: A and B both +3 in all matches, B with more goals, then C");
});

test("table 2027: three teams level, one told apart, the other two go back to their own match", () => {
  /* Between A, B and C everyone has 3 points and a goal difference of 0; A has scored 3, B and C 2 each. So A is
     first; B and C are still level, and between those two only, B won. C's 5-0 over D counts for nothing here. */
  const r = ["A 2-1 B", "B 1-0 C", "C 2-1 A", "A 1-0 D", "B 1-0 D", "C 5-0 D"];
  assert.deepEqual([places(group(r)), why(group(r))], ["ABCD", "h2h h2h h2h -"]);
  assert.deepEqual(places(group(r, { rule: "overall" })), "CABD", "by the 2023 rules C's goal difference would put it first");
});

test("table 2027: after goal difference has been used, the count does not go back to the matches between the teams", () => {
  /* A ring of 1-0 wins again, so step 1 tells nobody apart. Goal difference puts A first and leaves B and C level
     on that and on goals. B beat C, but the regulations say the second step "does not restart": cards are next. */
  const r = ["A 1-0 B", "B 1-0 C", "C 1-0 A", "A 3-0 D", "B 1-0 D", "C 1-0 D"];
  assert.deepEqual([places(group(r)), why(group(r))], ["ABCD", "gd level level -"], "with nothing else to go on they stay level (not B first for having beaten C)");
  const d = group(r, { ev: { 1: [["10'", 0, "y", "Player Two"]] } });                   // a yellow card for B, in its win over C
  assert.deepEqual([places(d), why(d)], ["ACBD", "gd cards cards -"], "C goes above B on cards, though B won their match");
  assert.deepEqual(places(group(r, { rank: { A: 1, B: 9, C: 4, D: 30 } })), "ACBD", "or on the ranking");
});

test("table 2027: four teams level", () => {
  const d = group(["A 2-2 B", "C 1-1 D", "A 1-1 C", "B 1-1 D", "A 1-1 D", "B 1-1 C"]);  // A and B have scored 4, C and D 3; each pair drew
  assert.deepEqual([places(d), why(d)], ["ABCD", "level level level level"], "goals between them split the four into two pairs; nothing splits a pair");
  assert.deepEqual(places(group(["A 2-2 B", "C 1-1 D", "A 1-1 C", "B 1-1 D", "A 1-1 D", "B 1-1 C"], { rank: { A: 8, B: 2, C: 5, D: 3 } })), "BADC");
});

test("table 2023: goal difference and goals first, the match between the teams only when those are level", () => {
  /* A, B and C all have 4 points and a goal difference of 0. B and C have scored 2, A only 1, so A is third.
     B and C are level on goals as well, and only then does their own match count: B won it 2-1. */
  const r = ["A 1-0 B", "C 1-0 A", "B 2-1 C", "A 0-0 D", "B 0-0 D", "C 0-0 D"], d = group(r, { rule: "overall" });
  assert.deepEqual([places(d), why(d)], ["BCAD", "h2h h2h gf -"]);
  assert.deepEqual([places(group(r)), why(group(r))], ["BCAD", "h2h h2h h2h -"], "the 2027 rules reach the same order here, all of it from the matches between the three");
  /* Two teams level on everything who drew with each other: cards, and after that lots (the ranking is a 2027 rule). */
  const same = ["B 1-1 A", "A 1-0 C", "B 1-0 C", "A 1-0 D", "B 1-0 D", "C 1-0 D"], o = { rule: "overall" };
  assert.deepEqual([places(group(same, o)), why(group(same, o))], ["ABCD", "level level - -"]);
  assert.deepEqual([places(group(same, { rule: "overall", ev: { 0: [["40'", 1, "y", "Player One"]] } })), why(group(same, { rule: "overall", ev: { 0: [["40'", 1, "y", "Player One"]] } }))], ["BACD", "cards cards - -"]);
  assert.deepEqual([places(group(same, { rule: "overall", rank: { A: 9, B: 3, C: 20, D: 30 } })), why(group(same, { rule: "overall", rank: { A: 9, B: 3, C: 20, D: 30 } }))], ["ABCD", "level level - -"], "no ranking in the 2023 rules");
});

test("table: cards. One deduction for each player, and a yellow then a red is read as two yellows", () => {
  const c = (ev, side = 0) => Cup.conduct(ev, side);
  assert.equal(c([]), 0); assert.equal(c(undefined), 0); assert.equal(c("x"), 0);
  assert.equal(c([["10'", 0, "y", "P1"]]), -1);
  assert.equal(c([["10'", 0, "y", "P1"], ["20'", 0, "y", "P2"]]), -2, "two players");
  assert.equal(c([["10'", 0, "y", "P1"], ["80'", 0, "r", "P1"]]), -3, "sent off for a second yellow: 3, not 1 + 4");
  assert.equal(c([["80'", 0, "r", "P1"]]), -4, "a straight red");
  assert.equal(c([["10'", 0, "y", "P1"], ["50'", 0, "y", "P1"]]), -3, "two yellows listed for one player, with the red left out");
  assert.equal(c([["10'", 0, "y", ""], ["20'", 0, "y", ""], ["30'", 0, "r", ""]]), -6, "cards with no name are counted one by one");
  assert.equal(c([["10'", 1, "y", "P9"], ["11'", 0, "g", "P1"], ["12'", 0, "p", "P1"]]), 0, "the other side's cards and any goals are not this side's cards");
  assert.equal(c([["10'", 1, "y", "P9"], ["80'", 1, "r", "P8"]], 1), -5);
  assert.equal(c([null, 5, ["10'"], ["10'", 0, "y", "P1"]]), -1, "anything that is not a card entry is skipped");
  /* The real thing: Jamaica's three group matches of 2023 (two yellows, and Khadija Shaw's yellow and red against France). */
  const jam = Cup.table(D23, "F").rows.find(r => nameOf(D23, r.id) === "Jamaica");
  const fra = meet(D23, "France", "Jamaica");
  assert.deepEqual(fra.ev.filter(e => e[1] === 1), [["24'", 1, "y", "Atlanta Primus"], ["37'", 1, "y", "Khadija Shaw"], ["90'+2'", 1, "r", "Khadija Shaw"]]);
  assert.equal(Cup.conduct(fra.ev, 1), -4, "Primus 1, Shaw 3");
  assert.ok(jam.fp <= -4);
});

test("table: a match in progress counts as it stands, and nothing is final until every match is over", () => {
  const d = group(["A 2-0 B", "C 1-1 D", "A 1-0 C", "B 3-0 D", "A 0-0 D", "B 0-1 C live"]), T = Cup.table(d, "A");
  assert.deepEqual([T.live, T.complete, T.played], [true, false, 6]);
  assert.deepEqual(T.rows.map(r => [r.id, r.pts]), [["A", 7], ["C", 4], ["B", 3], ["D", 2]], "C is second as it stands");
  assert.deepEqual(Cup.filled(Object.assign({}, d, { matches: d.matches.concat([{ id: "k", no: 49, stage: "r16", date: "2027-07-10T19:00Z", home: null, away: null, slots: ["1A", "2A"] }]) })).matches.find(m => m.no === 49).home, null, "nobody is sent on from a group that is still being played");
  const open = group(["A 2-0 B", "C 1-1 D", "A 1-0 C", "B 3-0 D", "A 0-0 D", "B 1-1 C"], { open: ["A4"] });
  assert.equal(Cup.table(open, "A").complete, false, "a group with a place still to be won is not complete");
  const odd = group(["A 2-0 B"]); odd.matches.push({ id: "x", stage: "group", group: "A", home: "A", away: "Q", st: "post", score: [9, 0] }, { id: "y", stage: "group", group: "A", home: "A", away: "C", st: "post", score: "3-0" }, { id: "z", stage: "group", group: "B", home: "A", away: "C", st: "post", score: [4, 0] });
  assert.deepEqual(Cup.table(odd, "A").rows.map(r => [r.id, r.gf]), [["A", 2], ["C", 0], ["D", 0], ["B", 0]], "a match against a team not in the group, with no readable score, or from another group is not counted");
});

/* ── The finished 2023 tournament, played back ── */
const REAL = {
  A: ["Switzerland 5", "Norway 4", "New Zealand 4", "Philippines 3"], B: ["Australia 6", "Nigeria 5", "Canada 4", "Republic of Ireland 1"],
  C: ["Japan 9", "Spain 6", "Zambia 3", "Costa Rica 0"], D: ["England 9", "Denmark 6", "China 3", "Haiti 0"],
  E: ["Netherlands 7", "United States 5", "Portugal 4", "Vietnam 0"], F: ["France 7", "Jamaica 5", "Brazil 4", "Panama 0"],
  G: ["Sweden 9", "South Africa 4", "Italy 3", "Argentina 1"], H: ["Colombia 6", "Morocco 6", "Germany 4", "South Korea 1"],
};
const standing = (d, g) => Cup.table(d, g).rows.map(r => nameOf(d, r.id) + " " + r.pts);
const bare = d => Object.assign({}, d, { matches: d.matches.map(m => (m.no ? Object.assign({}, m, { home: null, away: null }) : m)) });   // nobody told who is in the knockout rounds
const over = m => Date.parse(m.date) + (m.how ? 170 : 115) * 6e4;

test("replay 2023: the eight final tables are the real ones", () => {
  for (const g of Object.keys(REAL)) { assert.deepEqual(standing(D23, g), REAL[g], "Group " + g); assert.equal(Cup.table(D23, g).complete, true); }
  /* Two groups ended with teams level on points, and in both the 2023 rule (goal difference first) decided. */
  assert.deepEqual(Cup.table(D23, "A").rows.map(r => r.by), ["", "gd", "gd", ""]);
  assert.deepEqual(Cup.table(D23, "H").rows.map(r => r.by), ["gd", "gd", "", ""]);
  /* Under the 2027 rule both would have ended the other way round: New Zealand beat Norway, and Morocco beat Colombia. */
  const as27 = Object.assign({}, D23, { tiebreak: "h2h" });
  assert.deepEqual(standing(as27, "A"), ["Switzerland 5", "New Zealand 4", "Norway 4", "Philippines 3"]);
  assert.deepEqual(standing(as27, "H"), ["Morocco 6", "Colombia 6", "Germany 4", "South Korea 1"]);
  for (const g of "BCDEFG") assert.deepEqual(standing(as27, g), REAL[g], "no other group had teams level on points");
  /* The feed keeps tables of its own. Worked out here from the 48 results, every team's row and place is the same. */
  const theirs = read("cup-w2023-standings.json").groups;
  assert.equal(theirs.length, 8);
  for (const G of theirs) assert.deepEqual(Cup.table(D23, G.name).rows.map(r => [nameOf(D23, r.id), r.p, r.w, r.d, r.l, r.gf, r.ga, r.gd, r.pts]), G.rows.map(r => [r.team, r.p, r.w, r.d, r.l, r.gf, r.ga, r.gd, r.pts]), "Group " + G.name);
});

test("replay 2023: from the results alone, all sixteen knockout matches get the teams that really played them", () => {
  const f = Cup.filled(bare(D23)), was = JSON.stringify(bare(D23));
  for (const m of D23.matches.filter(x => x.no)) { const n = f.matches.find(x => x.id === m.id); assert.deepEqual([nameOf(f, n.home), nameOf(f, n.away)], [nameOf(D23, m.home), nameOf(D23, m.away)], "match " + m.no); }
  const who = no => { const m = f.matches.find(x => x.no === no); return nameOf(f, m.home) + " v " + nameOf(f, m.away); };
  assert.deepEqual([49, 52, 56, 57, 59, 61, 62, 63, 64].map(who), ["Switzerland v Spain", "Sweden v United States", "Colombia v Jamaica", "Spain v Netherlands", "Australia v France", "Spain v Sweden", "Australia v England", "Sweden v Australia", "Spain v England"]);
  assert.equal(JSON.stringify(bare(D23)), was, "what it was given is left as it was");
  /* With the 2027 rule the same results would have sent New Zealand, not Norway, to meet Japan. */
  const f27 = Cup.filled(bare(Object.assign({}, D23, { tiebreak: "h2h" }))), m50 = f27.matches.find(x => x.no === 50);
  assert.deepEqual([nameOf(D23, m50.home), nameOf(D23, m50.away)], ["Japan", "New Zealand"]);
  /* A team the feed has already named is left alone, whatever the results say. */
  const named = bare(D23); named.matches.find(m => m.no === 49).home = idOf(D23, "Haiti");
  assert.equal(nameOf(D23, Cup.filled(named).matches.find(m => m.no === 49).home), "Haiti");
  assert.equal(nameOf(D23, Cup.filled(named).matches.find(m => m.no === 49).away), "Spain");
  for (const junk of [null, undefined, {}, { matches: "x" }]) assert.equal(Cup.filled(junk), junk);
});

test("replay 2023: at every moment, the knockout rounds hold exactly the teams the results had decided by then", () => {
  /* Stop the clock just before the tournament and just after each of the 64 matches ends. At each stop a knockout
     side must be the real team if what decides it was over (its group's six matches, or the match it comes from),
     and still empty if not. The check of what was over is made here, apart from the code under test. */
  const ends = D23.matches.map(over).sort((a, b) => a - b), stops = [Date.parse(D23.matches[0].date) - 36e5].concat(ends.map(t => t + 6e4));
  const groupOver = (g, t) => D23.matches.filter(m => m.group === g).every(m => over(m) <= t), byNo = no => D23.matches.find(m => m.no === no);
  const decided = (slot, t) => (/^[12][A-H]$/.test(slot) ? groupOver(slot[1], t) : over(byNo(+slot.slice(1))) <= t);
  let checked = 0, seen = new Set();
  for (const t of stops) {
    const then = Cup.filled(bare(Cup.asOf(D23, t)));
    for (const m of then.matches.filter(x => x.no)) {
      const real = byNo(m.no);
      for (const [i, side] of ["home", "away"].entries()) {
        const want = decided(m.slots[i], t) ? real[side] : null;
        assert.equal(m[side], want, `match ${m.no} ${side} at ${new Date(t).toISOString()}: ${nameOf(D23, m[side])}, expected ${nameOf(D23, want)}`);
        checked++; if (want) seen.add(m.no + side);
      }
    }
    assert.equal(then.matches.filter(m => m.st === "post").length, ends.filter(e => e < t).length, "only the matches over by then have a result");
  }
  assert.equal(checked, 65 * 32); assert.equal(seen.size, 32, "by the end every side of every knockout match had been filled");
  /* What the feed itself had named by a given moment is kept as it was; what it could not have known is taken out. */
  const mid = Cup.asOf(D23, Date.parse("2023-08-06T00:00Z"));                             // groups over, two round-of-16 matches played
  assert.deepEqual([49, 50, 57, 58, 64].map(no => { const m = mid.matches.find(x => x.no === no); return [nameOf(D23, m.home), nameOf(D23, m.away), m.st || ""].join("/"); }),
    ["Switzerland/Spain/post", "Japan/Norway/post", "Spain//", "Japan//", "//"]);
});

test("replay 2023: a match being played at the chosen moment is shown in progress", () => {
  const at = (iso, a, b) => { const m = meet(Cup.asOf(D23, Date.parse(iso)), a, b); return [m.st || "", m.clock || "", m.score ? m.score.join("-") : ""].join(" "); };
  assert.equal(at("2023-07-22T06:59Z", "Zambia", "Japan"), "  ", "a minute before kickoff");
  assert.equal(at("2023-07-22T07:20Z", "Zambia", "Japan"), "in 21' 0-0");
  assert.equal(at("2023-07-22T07:50Z", "Zambia", "Japan"), "in HT 0-1", "Miyazawa scored in the 43rd minute");
  assert.equal(at("2023-07-22T08:10Z", "Zambia", "Japan"), "in 54' 0-1", "the second goal came a minute later");
  assert.equal(at("2023-07-22T08:20Z", "Zambia", "Japan"), "in 64' 0-3");
  assert.equal(at("2023-07-22T08:54Z", "Zambia", "Japan"), "in 90' 0-5", "stoppage-time goals count once the clock shows 90");
  assert.equal(at("2023-07-22T08:55Z", "Zambia", "Japan"), "post  0-5");
  assert.equal(at("2023-08-11T03:10Z", "Spain", "Netherlands"), "in 106' 1-1", "extra time: Spain's winner came in the 111th minute");
  assert.equal(at("2023-08-11T03:50Z", "Spain", "Netherlands"), "post  2-1");
  const live = meet(Cup.asOf(D23, Date.parse("2023-07-22T08:10Z")), "Zambia", "Japan");
  assert.deepEqual(live.ev, [["43'", 1, "g", "Hinata Miyazawa"], ["51'", 0, "y", "Catherine Musonda"]], "only what had happened by then");
  assert.ok(!("won" in live) && !("att" in live));
  assert.equal(Cup.asOf(D23, NaN), D23); assert.equal(Cup.asOf(null, 5), null);
  assert.deepEqual(Cup.asOf(D23, Date.parse("2030-01-01T00:00Z")).matches, D23.matches, "long afterwards: everything");
  /* The table during the last round of Group H: as it stood at half time, Germany were going out. */
  const T = Cup.table(Cup.asOf(D23, Date.parse("2023-08-03T10:50Z")), "H");
  assert.deepEqual([T.live, T.complete, T.rows.map(r => nameOf(D23, r.id) + " " + r.pts)], [true, false, ["Colombia 6", "Morocco 6", "Germany 4", "South Korea 1"]]);
});

/* ── Who goes where ── */
test("bracket: a winner goes on, both losers of the semi-finals meet for third place, and penalties decide a draw", () => {
  const f = Cup.filled(bare(D23)), m = no => f.matches.find(x => x.no === no);
  assert.equal(nameOf(f, m(58).away), "Sweden", "the winner of the shoot-out, though the score was 0-0");
  assert.deepEqual([nameOf(f, m(63).home), nameOf(f, m(63).away)], ["Sweden", "Australia"], "the two beaten semi-finalists");
  /* Take one result away: everything that depended on it empties, nothing else does. */
  const cut = bare(D23), q = cut.matches.find(x => x.no === 57); for (const k of Cup.RES) delete q[k];
  const g = Cup.filled(cut), n = no => g.matches.find(x => x.no === no);
  assert.deepEqual([n(57).home, n(57).away].map(id => nameOf(g, id)), ["Spain", "Netherlands"], "the quarter-final still has its two teams");
  assert.deepEqual([nameOf(g, n(61).home), nameOf(g, n(61).away)], [null, "Sweden"], "its winner's place in the semi-final is empty again");
  assert.deepEqual([nameOf(g, n(62).home), nameOf(g, n(62).away)], ["Australia", "England"]);
  /* A knockout match that ended level with no shoot-out on record has no winner to send on. */
  const draw = bare(D23), d52 = draw.matches.find(x => x.no === 52); delete d52.pens; delete d52.won; delete d52.how;
  assert.equal(Cup.filled(draw).matches.find(x => x.no === 58).away, null);
});

test("bracket: a team the feed names on the other side from FIFA's schedule keeps its side, and the slots turn with it", () => {
  /* FIFA's schedule has match 49 as the winner of Group A (Switzerland) against the runner-up of Group C (Spain).
     Say the feed names only Switzerland so far, and as the second side. */
  const d = bare(D23), m = d.matches.find(x => x.no === 49); for (const k of Cup.RES) delete m[k];
  m.away = idOf(D23, "Switzerland");
  const f = Cup.filled(d).matches.find(x => x.no === 49);
  assert.deepEqual([nameOf(D23, f.home), nameOf(D23, f.away), f.slots], ["Spain", "Switzerland", ["2C", "1A"]], "not Switzerland v Switzerland");
  assert.deepEqual(m.slots, ["1A", "2C"], "what it was given is left as it was");
  /* Both named the other way round, with the result recorded by the feed's sides: the right team goes on. */
  const e = bare(D23), n = e.matches.find(x => x.no === 49);
  Object.assign(n, { home: idOf(D23, "Spain"), away: idOf(D23, "Switzerland"), score: [5, 1], won: 0 });
  const g = Cup.filled(e).matches;
  assert.deepEqual(g.find(x => x.no === 49).slots, ["2C", "1A"]);
  assert.equal(nameOf(D23, g.find(x => x.no === 57).home), "Spain", "the winner by the feed's sides, not by the schedule's");
  /* A team that belongs to neither slot is left where the feed put it, and nothing is turned. */
  const o = bare(D23), q = o.matches.find(x => x.no === 49); q.home = idOf(D23, "Haiti");
  assert.deepEqual([nameOf(D23, Cup.filled(o).matches.find(x => x.no === 49).away), Cup.filled(o).matches.find(x => x.no === 49).slots], ["Spain", ["1A", "2C"]]);
});

test("bracket: the 2027 schedule fills from results the same way", () => {
  /* Give Group H its six results and nothing else: its winner and runner-up, and only they, take their places. */
  const d = copy(D27), id = n => idOf(d, n), H = d.matches.filter(m => m.group === "H");
  const res = { "United States|Philippines": [3, 0], "Republic of Ireland|Sweden": [1, 1], "Sweden|Philippines": [2, 0], "United States|Republic of Ireland": [1, 0], "Sweden|United States": [2, 1], "Philippines|Republic of Ireland": [0, 2] };
  for (const m of H) { const s = res[nameOf(d, m.home) + "|" + nameOf(d, m.away)]; assert.ok(s, "a result for " + nameOf(d, m.home) + " v " + nameOf(d, m.away)); m.st = "post"; m.score = s; if (s[0] !== s[1]) m.won = +(s[1] > s[0]); }
  assert.deepEqual(standing(d, "H"), ["Sweden 7", "United States 6", "Republic of Ireland 4", "Philippines 0"]);
  const f = Cup.filled(d), m = no => f.matches.find(x => x.no === no);
  assert.deepEqual([nameOf(f, m(56).home), m(56).away, m(56).slots], ["Sweden", null, ["1H", "2G"]], "match 56: the winner of Group H, against a runner-up not known yet");
  assert.deepEqual([m(54).home, nameOf(f, m(54).away), m(54).slots], [null, "United States", ["1G", "2H"]], "match 54: the runner-up of Group H");
  assert.equal(f.matches.filter(x => x.no && (x.home || x.away)).length, 2, "no other knockout match has a team yet");
  assert.equal(id("United States"), m(54).away);
});

/* ── How closely to watch the feed ── */
test("watch: off outside the tournament, live around a match, idle between matches", () => {
  const w = (iso, d = D27) => Cup.watch(d, new Date(iso));
  assert.equal(w("2026-12-30T22:00:00Z"), "off", "six months before: the feed is not asked at all");
  assert.equal(w("2027-06-24T12:00:00Z"), "off", "seven hours before the opening match");
  assert.equal(w("2027-06-24T14:00:00Z"), "idle", "five hours before");
  assert.equal(w("2027-06-24T18:51:00Z"), "live", "nine minutes before kickoff");
  assert.equal(w("2027-06-24T19:40:00Z"), "live", "the match should be on, whatever the file says");
  assert.equal(w("2027-06-25T02:00:00Z"), "idle", "between the first day's match and the second day's");
  assert.equal(w("2027-07-09T12:00:00Z"), "idle", "the rest day between the groups and the round of 16");
  assert.equal(w("2027-07-27T12:00:00Z"), "off", "the tournament is over");
  const playing = copy(D27); Object.assign(playing.matches[5], { st: "in", score: [0, 0], clock: "12'" });
  assert.equal(w("2027-06-30T03:00:00Z", playing), "live", "a match the feed says is being played");
  assert.equal(w("2023-08-01T08:00:00Z", D23), "off", "every match has its result: nothing left to watch for");
  assert.equal(w("2023-08-01T08:00:00Z", Cup.asOf(D23, Date.parse("2023-08-01T08:00Z"))), "live");
  for (const junk of [null, {}, { matches: [] }, { matches: [{ date: "x" }] }]) assert.equal(Cup.watch(junk, new Date()), "off");
});
