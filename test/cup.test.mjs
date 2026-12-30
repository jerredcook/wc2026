/* The tournament data builder (scripts/build-cup.mjs): the feed's matches joined to FIFA's knockout
   schedule, and the gate that stops a feed that does not add up from replacing a good file.
   The feed copy is the real 2027 scoreboard as it stood on 2026-12-30, trimmed with slim(). */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { build, slim, cityKey, dayIn, EDITIONS } from "../scripts/build-cup.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ED = EDITIONS.w2027;
const feed = () => JSON.parse(readFileSync(path.join(HERE, "fixtures", "cup-w2027-feed.json"), "utf8"));
const NOW = new Date("2027-01-02T03:04:05Z");
const made = (board = feed(), old = null) => build(board, ED, old, NOW);
const cityOf = (d, m) => d.venues.find(v => v.id === m.venue).city;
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
  const K = ED.knockout, by = stage => K.filter(k => k[1] === stage), sides = rows => rows.flatMap(k => [k[4], k[5]]).sort();
  assert.deepEqual(sides(by("r16")), ED.groups.flatMap(g => ["1" + g, "2" + g]).sort(), "each group's winner and runner-up play once in the round of 16");
  for (const k of by("r16")) { assert.match(k[4], /^1[A-H]$/); assert.match(k[5], /^2[A-H]$/); assert.notEqual(k[4][1], k[5][1], "two teams from one group do not meet again at once"); }
  assert.deepEqual(sides(by("qf")), by("r16").map(k => "W" + k[0]).sort(), "each round-of-16 winner plays one quarter-final");
  assert.deepEqual(sides(by("sf")), by("qf").map(k => "W" + k[0]).sort(), "each quarter-final winner plays one semi-final");
  assert.deepEqual(sides(by("final")), by("sf").map(k => "W" + k[0]).sort());
  assert.deepEqual(sides(by("third")), by("sf").map(k => "L" + k[0]).sort());
  /* Follow a slot to its semi-final: a group's winner and runner-up must be in opposite halves. */
  const next = slot => K.find(k => k[4] === slot || k[5] === slot), semi = slot => { let k = next(slot); while (k[1] !== "sf") k = next("W" + k[0]); return k[0]; };
  for (const g of ED.groups) assert.notEqual(semi("1" + g), semi("2" + g), `the winner and runner-up of Group ${g} can only meet again in the final`);
  assert.equal(new Set(K.map(k => k[0])).size, 16);
  assert.deepEqual(Object.values(ED.counts).reduce((a, b) => a + b, 0), 64);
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

test("cup: slim keeps everything the builder reads and little else", () => {
  const rich = feed();
  for (const e of rich.events) { e.status = { type: { state: "pre" } }; e.links = [{ href: "x" }]; e.competitions[0].odds = [null]; e.competitions[0].competitors[0].records = []; }
  assert.equal(JSON.stringify(build(slim(rich), ED, null, NOW).data), JSON.stringify(made().data));
  assert.equal(JSON.stringify(slim(rich)), JSON.stringify(feed()));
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
