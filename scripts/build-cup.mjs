/* Rebuilds data/cup/<edition>.json: a tournament's teams, groups, stadiums,
   matches and results, for the tournament page.

     node scripts/build-cup.mjs            read the feed and write data/cup/w2027.json
     node scripts/build-cup.mjs w2023      the same for another edition (the finished 2023 tournament)
     node scripts/build-cup.mjs --dry      read the feed, print a summary, write nothing

   Two sources are joined:
   - ESPN's feed gives the matches (kickoff, stadium, teams, channel) and, once
     they are over, their results, goals and cards (read with Cup.result in
     js/cup.js, the same code the page uses on the live feed). A match in
     progress is left as not yet played: the page gets that from the feed.
   - The feed does not say who meets whom after the groups: every knockout match
     is "TBD v TBD" until the teams are known. That comes from FIFA's regulations
     and match calendar, entered by hand in EDITIONS below and attached to the
     feed's matches by the day and city they are played in.

   It is careful about leaving a good file alone:
   - if the feed cannot be read, or what comes back does not add up to the
     tournament (every match, every group full, every knockout match placed),
     nothing is written and the script exits non-zero;
   - the file is byte-identical when nothing changed (the "captured" time only
     moves when the content does).
   And it says so when the feed and this script disagree: if the feed names a
   knockout team the tables here did not expect, or a goal list does not add up
   to its score, the file is still written (the feed is what happened) and the
   script then exits non-zero so the run is noticed. */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
import Cup from "../js/cup.js";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const API = "https://site.api.espn.com/apis/site/v2/sports/soccer";

/* A side of a match that is not a team yet is written as a slot:
     A4    the fourth place in Group A, still to be won in a play-off
     1A    the winner of Group A          2B    the runner-up of Group B
     W49   the winner of match 49         L61   the loser of match 61 */
export const EDITIONS = {
  w2027: {
    id: "w2027", name: "FIFA Women's World Cup 2027", league: "fifa.wwc", season: 2027, host: "Brazil",
    start: "2027-06-24", end: "2027-07-25", zone: "America/Sao_Paulo",
    groups: ["A", "B", "C", "D", "E", "F", "G", "H"], size: 4, through: 2,
    counts: { group: 48, r16: 8, qf: 4, sf: 2, third: 1, final: 1 },
    /* How teams level on points are told apart (FIFA's regulations for this tournament, art. 13): the matches
       between them first. `ranked`: the last criterion is the FIFA ranking, so each team carries its position. */
    tiebreak: "h2h", ranked: true,
    /* The feed writes a few names without their accents. */
    spell: { "Sao Paulo": "São Paulo", "Estadio do Maracana": "Estádio do Maracanã", "Estadio Mineirão": "Estádio Mineirão", "Estadio Beira-Rio": "Estádio Beira-Rio" },
    /* Places decided by the play-off finals. When the feed names the winner, the slot is filled and drops out. */
    open: [
      { slot: "A4", among: ["Austria", "El Salvador"], on: "2027-02-26" },
      { slot: "D4", among: ["Venezuela", "South Africa"], on: "2027-02-26" },
      { slot: "E2", among: ["Haiti", "Ghana"], on: "2027-02-26" },
    ],
    /* FIFA's knockout schedule: match number, stage, the day (in Brazil) and city, and who meets.
       Who meets is art. 12.7 to 12.11 of FIFA's "Regulations for the FIFA Women's World Cup 2027"; the day and
       city of each match number are FIFA's match calendar. Both read on 2026-12-30; a copy of the calendar is in
       test/fixtures/cup-w2027-fifa.json and a test compares all 64 matches with it. */
    knockout: [
      [49, "r16", "2027-07-10", "Fortaleza", "1A", "2B"], [50, "r16", "2027-07-10", "Recife", "1C", "2D"],
      [51, "r16", "2027-07-11", "Belo Horizonte", "1B", "2A"], [52, "r16", "2027-07-11", "Sao Paulo", "1D", "2C"],
      [53, "r16", "2027-07-12", "Porto Alegre", "1E", "2F"], [54, "r16", "2027-07-12", "Salvador", "1G", "2H"],
      [55, "r16", "2027-07-13", "Fortaleza", "1F", "2E"], [56, "r16", "2027-07-13", "Brasilia", "1H", "2G"],
      [57, "qf", "2027-07-16", "Belo Horizonte", "W49", "W50"], [58, "qf", "2027-07-16", "Rio de Janeiro", "W53", "W54"],
      [59, "qf", "2027-07-17", "Fortaleza", "W51", "W52"], [60, "qf", "2027-07-17", "Sao Paulo", "W55", "W56"],
      [61, "sf", "2027-07-20", "Sao Paulo", "W57", "W58"], [62, "sf", "2027-07-21", "Rio de Janeiro", "W59", "W60"],
      [63, "third", "2027-07-24", "Sao Paulo", "L61", "L62"], [64, "final", "2027-07-25", "Rio de Janeiro", "W61", "W62"],
    ],
  },
  /* The finished 2023 tournament: there to run a whole tournament through the same code (the tests replay it,
     and the page can show it). Its regulations put goal difference before the matches between the teams. */
  w2023: {
    id: "w2023", name: "FIFA Women's World Cup 2023", league: "fifa.wwc", season: 2023, host: "Australia and New Zealand",
    start: "2023-07-20", end: "2023-08-20", zone: "Australia/Sydney",
    groups: ["A", "B", "C", "D", "E", "F", "G", "H"], size: 4, through: 2,
    counts: { group: 48, r16: 8, qf: 4, sf: 2, third: 1, final: 1 },
    tiebreak: "overall", ranked: false, spell: {}, open: [],
    /* FIFA's match calendar for 2023 (a copy is in test/fixtures/cup-w2023-fifa.json). Days are Sydney's. */
    knockout: [
      [49, "r16", "2023-08-05", "Auckland", "1A", "2C"], [50, "r16", "2023-08-05", "Wellington", "1C", "2A"],
      [51, "r16", "2023-08-06", "Sydney", "1E", "2G"], [52, "r16", "2023-08-06", "Melbourne", "1G", "2E"],
      [53, "r16", "2023-08-07", "Sydney", "1B", "2D"], [54, "r16", "2023-08-07", "Brisbane", "1D", "2B"],
      [55, "r16", "2023-08-08", "Adelaide", "1F", "2H"], [56, "r16", "2023-08-08", "Melbourne", "1H", "2F"],
      [57, "qf", "2023-08-11", "Wellington", "W49", "W51"], [58, "qf", "2023-08-11", "Auckland", "W50", "W52"],
      [59, "qf", "2023-08-12", "Brisbane", "W53", "W55"], [60, "qf", "2023-08-12", "Sydney", "W54", "W56"],
      [61, "sf", "2023-08-15", "Auckland", "W57", "W58"], [62, "sf", "2023-08-16", "Sydney", "W59", "W60"],
      [63, "third", "2023-08-19", "Brisbane", "L61", "L62"], [64, "final", "2023-08-20", "Sydney", "W61", "W62"],
    ],
  },
};
/* The feed's name for a team where FIFA's ranking uses another. */
const RANK_NAME = { "United States": "USA", "Republic of Ireland": "Ireland" };

/* The feed's names for the stages. 2023 called the third-place match "3rd-place-match", 2027 calls it "bronze-final". */
const STAGES = { "group-stage": "group", "round-of-16": "r16", "quarterfinals": "qf", "semifinals": "sf", "bronze-final": "third", "3rd-place-match": "third", "third-place": "third", "final": "final" };

export const cityKey = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z]/g, "");
/* The calendar day of an instant where the tournament is played: a 9 PM kickoff in Brazil is already tomorrow in UTC. */
export const dayIn = (iso, zone) => new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
const isOpenTeam = Cup.openTeam;

/* Only the parts of the feed's scoreboard this script and Cup.result read (a tenth of its size). The tests' copies are made with it. */
export function slim(board) {
  const yes = v => (v ? true : undefined);
  return {
    events: ((board && board.events) || []).map(e => {
      const c = (e.competitions && e.competitions[0]) || {}, st = c.status || e.status, ty = st && st.type;
      const details = (c.details || []).map(d => ({ clock: d.clock ? { displayValue: d.clock.displayValue } : undefined, team: d.team ? { id: d.team.id } : undefined,
        scoringPlay: yes(d.scoringPlay), redCard: yes(d.redCard), yellowCard: yes(d.yellowCard), penaltyKick: yes(d.penaltyKick), ownGoal: yes(d.ownGoal), shootout: yes(d.shootout),
        athletesInvolved: d.athletesInvolved && d.athletesInvolved.length ? [{ displayName: d.athletesInvolved[0].displayName }] : undefined }));
      return {
        id: e.id, date: e.date, season: { slug: e.season && e.season.slug },
        status: st ? { displayClock: st.displayClock, type: ty ? { name: ty.name, state: ty.state, completed: ty.completed, description: ty.description, shortDetail: ty.shortDetail } : undefined } : undefined,
        competitions: [{
          group: c.group ? { name: c.group.name } : undefined, altGameNote: c.altGameNote,
          venue: c.venue ? { id: c.venue.id, fullName: c.venue.fullName, address: { city: c.venue.address && c.venue.address.city } } : undefined,
          broadcasts: (c.broadcasts || []).map(b => ({ names: b.names })), attendance: c.attendance || undefined,
          competitors: (c.competitors || []).map(x => ({ homeAway: x.homeAway, score: x.score, shootoutScore: x.shootoutScore, winner: x.winner, team: x.team && {
            id: x.team.id, abbreviation: x.team.abbreviation, displayName: x.team.displayName, logo: x.team.logo, color: x.team.color, alternateColor: x.team.alternateColor } })),
          details: details.length ? details : undefined,
        }],
      };
    }),
  };
}

/* The tournament as one object, from the feed's scoreboard and the edition's schedule.
   `ranks` is FIFA's ranking as { name: position }, for editions whose last tie-break it is; without it the
   positions already on file stand.
   Returns { data, problems, notes, same }: with any problem the data must not be written; a note is something
   the feed and this script disagree on, to be looked at, with the data still good to write. */
export function build(board, ed, old, now = new Date(), ranks = null) {
  const problems = [], notes = [], teams = new Map(), venues = new Map(), matches = [];
  const groups = new Map(ed.groups.map(g => [g, { name: g, teams: [], open: [] }]));
  const openOf = g => ed.open.find(o => o.slot[0] === g), spell = s => (ed.spell && ed.spell[s]) || s;
  const ko = new Map(ed.knockout.map(([no, stage, day, city, home, away]) => [stage + "|" + day + "|" + cityKey(city), { no, home, away, used: 0 }]));

  for (const e of (board && Array.isArray(board.events) ? board.events : [])) {
    const c = e && e.competitions && e.competitions[0];
    const stage = STAGES[(e && e.season && e.season.slug) || ""];
    if (!c || !Array.isArray(c.competitors) || c.competitors.length !== 2 || !e.id || isNaN(Date.parse(e.date))) { problems.push(`match ${e && e.id} cannot be read`); continue; }
    if (!stage) { problems.push(`match ${e.id} is in a stage the script does not know ("${e.season && e.season.slug}")`); continue; }
    const v = c.venue || {}, city = (v.address && v.address.city) || "";
    if (v.id) venues.set(String(v.id), { id: String(v.id), name: spell(v.fullName || ""), city: spell(city) });
    const side = ha => { const x = c.competitors.find(k => k.homeAway === ha); return x && !isOpenTeam(x.team) ? x.team : null; };
    const home = side("home"), away = side("away");
    const m = { id: String(e.id), date: e.date, stage, venue: v.id ? String(v.id) : null, home: home ? String(home.id) : null, away: away ? String(away.id) : null,
      tv: [...new Set((c.broadcasts || []).flatMap(b => b.names || []))] };
    /* Nothing before kickoff, so a tournament still to come is written exactly as before. And nothing while a match
       is being played: this file is rebuilt now and then, and a minute and score frozen in it would be shown as
       live long after the match had ended. The page reads a match in progress from the feed itself. */
    const res = Cup.result(e).st === "in" ? {} : Cup.result(e);
    if (res.st === "post" && res.ev) for (const i of [0, 1]) { const n = res.ev.filter(x => x[1] === i && "gpo".includes(x[2])).length; if (n !== res.score[i]) notes.push(`match ${e.id}: the feed lists ${n} goals for a side that scored ${res.score[i]}`); }

    if (stage === "group") {
      const g = ((c.group && c.group.name) || c.altGameNote || "").replace(/^.*Group\s+/i, "").trim();
      const G = groups.get(g);
      if (!G) { problems.push(`match ${e.id} is in a group the schedule does not have ("${g}")`); continue; }
      m.group = g;
      for (const t of [home, away]) {
        if (!t) continue;
        const id = String(t.id);
        if (!teams.has(id)) teams.set(id, { id, name: t.displayName, abbr: t.abbreviation, group: g, logo: t.logo || "", color: t.color || "", alt: t.alternateColor || "" });
        else if (teams.get(id).group !== g) problems.push(`${t.displayName} appears in two groups`);
        if (!G.teams.includes(id)) G.teams.push(id);
      }
      if (!home || !away) {
        const o = openOf(g);
        if (!o) problems.push(`Group ${g} has an undecided team, but the schedule expects none there`);
        else { m.slots = [home ? null : o.slot, away ? null : o.slot]; if (!G.open.includes(o.slot)) G.open.push(o.slot); }
      }
    } else {
      const k = ko.get(stage + "|" + dayIn(e.date, ed.zone) + "|" + cityKey(city));
      if (!k) { problems.push(`knockout match ${e.id} (${stage}, ${dayIn(e.date, ed.zone)}, ${city}) is not in FIFA's schedule as entered`); continue; }
      k.used++; m.no = k.no; m.slots = [k.home, k.away];
    }
    matches.push(Object.assign(m, res));
  }

  for (const k of ko.values()) if (k.used !== 1) problems.push(`match ${k.no} of FIFA's schedule was found ${k.used} times in the feed`);
  const want = Object.values(ed.counts).reduce((a, b) => a + b, 0);
  if (matches.length !== want) problems.push(`${matches.length} matches, expected ${want}`);
  for (const [stage, n] of Object.entries(ed.counts)) { const got = matches.filter(m => m.stage === stage).length; if (got !== n) problems.push(`${got} matches in stage "${stage}", expected ${n}`); }
  const perGroup = ed.size * (ed.size - 1) / 2;
  for (const G of groups.values()) {
    const n = matches.filter(m => m.group === G.name).length;
    if (n !== perGroup) problems.push(`Group ${G.name} has ${n} matches, expected ${perGroup}`);
    if (G.teams.length + G.open.length !== ed.size) problems.push(`Group ${G.name} has ${G.teams.length} teams and ${G.open.length} open places, expected ${ed.size} in all`);
    G.teams.sort((a, b) => teams.get(a).name.localeCompare(teams.get(b).name));
  }
  for (const t of teams.values()) { const n = matches.filter(m => m.stage === "group" && (m.home === t.id || m.away === t.id)).length; if (n !== ed.size - 1) problems.push(`${t.name} has ${n} group matches, expected ${ed.size - 1}`); }
  const first = Date.parse(ed.start + "T00:00Z") - 864e5, last = Date.parse(ed.end + "T00:00Z") + 2 * 864e5;
  for (const m of matches) if (Date.parse(m.date) < first || Date.parse(m.date) > last) problems.push(`match ${m.id} is dated ${m.date}, outside the tournament`);
  if (old && Array.isArray(old.teams) && teams.size < old.teams.length) problems.push(`${teams.size} teams, fewer than the ${old.teams.length} already on file`);

  matches.sort((a, b) => Date.parse(a.date) - Date.parse(b.date) || (a.no || 0) - (b.no || 0) || a.id.localeCompare(b.id));
  if (ed.ranked) {
    const was = new Map(((old && old.teams) || []).map(t => [t.id, t.rank]));
    for (const t of teams.values()) { const r = ranks ? ranks[RANK_NAME[t.name] || t.name] : was.get(t.id); if (Number.isInteger(r) && r > 0) t.rank = r; }
  }
  const body = {
    edition: ed.id, name: ed.name, league: ed.league, host: ed.host, start: ed.start, end: ed.end, zone: ed.zone, through: ed.through, tiebreak: ed.tiebreak,
    source: "Matches and teams: ESPN. Knockout pairings and open places: FIFA's match schedule.",
    teams: [...teams.values()].sort((a, b) => a.name.localeCompare(b.name)),
    open: ed.open.filter(o => groups.get(o.slot[0]).open.includes(o.slot)).map(o => ({ slot: o.slot, group: o.slot[0], among: o.among, on: o.on })),
    groups: ed.groups.map(g => groups.get(g)),
    venues: [...venues.values()].sort((a, b) => a.city.localeCompare(b.city) || a.name.localeCompare(b.name)),
    matches,
  };
  /* The teams the feed names in the knockout rounds, against what the results on file lead to. The feed is what
     happened, so it stands; a team the tables did not expect is noted.
     First each match's two slots are put the way round the feed lists its sides (Cup.filled sees which): a
     result is kept by side, so only then can the sides be taken away and worked out again from results alone. */
  if (!problems.length) {
    const turned = new Map(Cup.filled(body).matches.filter(m => m.no).map(m => [m.id, m.slots]));
    for (const m of matches) if (m.no) m.slots = turned.get(m.id);
    const expect = new Map(Cup.filled({ ...body, matches: matches.map(m => (m.no ? { ...m, home: null, away: null } : m)) }).matches.map(m => [m.id, m]));
    const name = id => (teams.get(id) || {}).name || id;
    for (const m of matches) {
      if (!m.no) continue;
      const want = [expect.get(m.id).home, expect.get(m.id).away], got = [m.home, m.away];
      for (const i of [0, 1]) if (got[i] && want[i] && got[i] !== want[i]) notes.push(`match ${m.no}: the feed names ${name(got[i])} where the results on file give ${name(want[i])}`);
    }
  }
  const { captured, ...was } = old || {};
  const same = old && JSON.stringify(was) === JSON.stringify(body);
  return { data: { ...body, captured: same ? captured : now.toISOString().slice(0, 16) + "Z" }, problems, notes, same: !!same };
}

async function get(url, tries = 3) {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(url, { headers: { "User-Agent": "cup-data (github actions)" }, signal: AbortSignal.timeout(20000) });   // a hung connection counts as a failed try
      if (!r.ok) throw new Error("HTTP " + r.status);
      return await r.json();
    } catch (e) {
      if (i >= tries) throw new Error(url + " — " + e.message);
      await new Promise(res => setTimeout(res, 1500 * i));
    }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2), dry = args.includes("--dry"), id = args.find(a => !a.startsWith("--")) || "w2027", ed = EDITIONS[id];
  if (!ed) { console.error(`There is no edition "${id}". Known: ${Object.keys(EDITIONS).join(", ")}.`); process.exit(1); }
  const file = path.join(ROOT, "data", "cup", ed.id + ".json");
  let old = null; try { old = JSON.parse(readFileSync(file, "utf8")); } catch (e) {}
  let board, ranks = null;
  /* A range of dates is refused by the feed (HTTP 400); the year alone returns the whole tournament. */
  try { board = await get(`${API}/${ed.league}/scoreboard?dates=${ed.season}&limit=200`); }
  catch (e) { console.error("The feed could not be read: " + e.message + ". Nothing was changed."); process.exit(1); }
  if (ed.ranked) {
    try { ranks = Object.fromEntries(JSON.parse(readFileSync(path.join(ROOT, "data", "rankings-women.json"), "utf8")).rows.map(r => [r.n, r.r])); }
    catch (e) { console.error("The ranking file could not be read: the positions already on file stand."); }
  }
  const { data, problems, notes, same } = build(board, ed, old, new Date(), ranks);
  console.error(`${ed.name}: ${data.matches.length} matches (${data.matches.filter(m => m.st === "post").length} played), ${data.teams.length} teams, ${data.open.length} open places, ${data.venues.length} stadiums`);
  if (problems.length) { console.error("Not written:\n  " + problems.join("\n  ")); process.exit(1); }
  if (ed.ranked) { const none = data.teams.filter(t => !t.rank).map(t => t.name); if (none.length) console.error("No FIFA ranking found for: " + none.join(", ")); }
  if (dry) console.error("Dry run: nothing written.");
  else if (same) console.error("No change.");
  else { mkdirSync(path.dirname(file), { recursive: true }); writeFileSync(file, JSON.stringify(data, null, 1) + "\n"); console.error("Wrote data/cup/" + ed.id + ".json"); }
  if (notes.length) { console.error("To look at (the file is written as the feed has it):\n  " + notes.join("\n  ")); process.exit(1); }
}
