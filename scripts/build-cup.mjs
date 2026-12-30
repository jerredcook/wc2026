/* Rebuilds data/cup/<edition>.json: a tournament's teams, groups, stadiums and
   matches, for the tournament page.

     node scripts/build-cup.mjs            read the feed and write data/cup/w2027.json
     node scripts/build-cup.mjs --dry      read the feed, print a summary, write nothing

   Two sources are joined:
   - ESPN's feed gives the matches (kickoff, stadium, teams, channel).
   - The feed does not say who meets whom after the groups: every knockout match
     is "TBD v TBD" until the teams are known. That comes from FIFA's match
     schedule, entered by hand in EDITIONS below and attached to the feed's
     matches by the day and city they are played in.

   It is careful about leaving a good file alone:
   - if the feed cannot be read, or what comes back does not add up to the
     tournament (every match, every group full, every knockout match placed),
     nothing is written and the script exits non-zero;
   - the file is byte-identical when nothing changed (the "captured" time only
     moves when the content does). */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";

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
    /* The feed writes a few names without their accents. */
    spell: { "Sao Paulo": "São Paulo", "Estadio do Maracana": "Estádio do Maracanã", "Estadio Mineirão": "Estádio Mineirão", "Estadio Beira-Rio": "Estádio Beira-Rio" },
    /* Places decided by the play-off finals. When the feed names the winner, the slot is filled and drops out. */
    open: [
      { slot: "A4", among: ["Austria", "El Salvador"], on: "2027-02-26" },
      { slot: "D4", among: ["Venezuela", "South Africa"], on: "2027-02-26" },
      { slot: "E2", among: ["Haiti", "Ghana"], on: "2027-02-26" },
    ],
    /* FIFA's knockout schedule: match number, stage, the day (in Brazil) and city, and who meets.
       Taken from the schedule in Wikipedia's "2027 FIFA Women's World Cup" as read on 2026-12-30, which cites
       FIFA's regulations of March 2026. The feed's sixteen knockout days and stadiums agree with it. */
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
};

/* The feed's names for the stages. 2023 called the third-place match "3rd-place-match", 2027 calls it "bronze-final". */
const STAGES = { "group-stage": "group", "round-of-16": "r16", "quarterfinals": "qf", "semifinals": "sf", "bronze-final": "third", "3rd-place-match": "third", "third-place": "third", "final": "final" };

export const cityKey = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z]/g, "");
/* The calendar day of an instant where the tournament is played: a 9 PM kickoff in Brazil is already tomorrow in UTC. */
export const dayIn = (iso, zone) => new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
const isOpenTeam = t => !t || !t.id || t.abbreviation === "TBD" || /^TBD\b/i.test(t.displayName || "");

/* Only the parts of the feed's scoreboard this script reads (a twelfth of its size). The tests' copy is made with it. */
export function slim(board) {
  return {
    events: ((board && board.events) || []).map(e => {
      const c = (e.competitions && e.competitions[0]) || {};
      return {
        id: e.id, date: e.date, season: { slug: e.season && e.season.slug },
        competitions: [{
          group: c.group ? { name: c.group.name } : undefined, altGameNote: c.altGameNote,
          venue: c.venue ? { id: c.venue.id, fullName: c.venue.fullName, address: { city: c.venue.address && c.venue.address.city } } : undefined,
          broadcasts: (c.broadcasts || []).map(b => ({ names: b.names })),
          competitors: (c.competitors || []).map(x => ({ homeAway: x.homeAway, team: x.team && {
            id: x.team.id, abbreviation: x.team.abbreviation, displayName: x.team.displayName, logo: x.team.logo, color: x.team.color, alternateColor: x.team.alternateColor } })),
        }],
      };
    }),
  };
}

/* The tournament as one object, from the feed's scoreboard and the edition's schedule.
   Returns { data, problems }: with any problem, the data must not be written. */
export function build(board, ed, old, now = new Date()) {
  const problems = [], teams = new Map(), venues = new Map(), matches = [];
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
    matches.push(m);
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
  const body = {
    edition: ed.id, name: ed.name, league: ed.league, host: ed.host, start: ed.start, end: ed.end, zone: ed.zone, through: ed.through,
    source: "Matches and teams: ESPN. Knockout pairings and open places: FIFA's match schedule.",
    teams: [...teams.values()].sort((a, b) => a.name.localeCompare(b.name)),
    open: ed.open.filter(o => groups.get(o.slot[0]).open.includes(o.slot)).map(o => ({ slot: o.slot, group: o.slot[0], among: o.among, on: o.on })),
    groups: ed.groups.map(g => groups.get(g)),
    venues: [...venues.values()].sort((a, b) => a.city.localeCompare(b.city) || a.name.localeCompare(b.name)),
    matches,
  };
  const { captured, ...was } = old || {};
  const same = old && JSON.stringify(was) === JSON.stringify(body);
  return { data: { ...body, captured: same ? captured : now.toISOString().slice(0, 16) + "Z" }, problems, same: !!same };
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
  const ed = EDITIONS.w2027, file = path.join(ROOT, "data", "cup", ed.id + ".json"), dry = process.argv.includes("--dry");
  let old = null; try { old = JSON.parse(readFileSync(file, "utf8")); } catch (e) {}
  let board;
  /* A range of dates is refused by the feed (HTTP 400); the year alone returns the whole tournament. */
  try { board = await get(`${API}/${ed.league}/scoreboard?dates=${ed.season}&limit=200`); }
  catch (e) { console.error("The feed could not be read: " + e.message + ". Nothing was changed."); process.exit(1); }
  const { data, problems, same } = build(board, ed, old);
  console.error(`${ed.name}: ${data.matches.length} matches, ${data.teams.length} teams, ${data.open.length} open places, ${data.venues.length} stadiums`);
  if (problems.length) { console.error("Not written:\n  " + problems.join("\n  ")); process.exit(1); }
  if (dry) console.error("Dry run: nothing written.");
  else if (same) console.error("No change.");
  else { mkdirSync(path.dirname(file), { recursive: true }); writeFileSync(file, JSON.stringify(data, null, 1) + "\n"); console.error("Wrote data/cup/" + ed.id + ".json"); }
}
