#!/usr/bin/env node
/* Build the USA hub data: fixtures, results and the PLAYER POOL — every recently
   called-up player with what they did in their club's last few matches
   (started / came on / unused sub / not in squad, goals, assists, cards).

   Usage:
     node scripts/build-usa.mjs            # both teams
     node scripts/build-usa.mjs --men      # → data/usa/men.json
     node scripts/build-usa.mjs --women    # → data/usa/women.json

   Source: ESPN's public site API. The pool is the union of the squads ESPN
   lists for the team's current competitions; each player's club comes from the
   squad entry, and club form from the club's last completed matches (one
   schedule call + one match summary per match, shared by club-mates).

   Pure Node, no deps. Fails loudly (exit 1) and leaves the previous file in
   place when the squad or schedule can't be read, so a feed outage never ships
   an empty hub. */

import { writeFile, readFile, mkdir } from "node:fs/promises";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dirname, join } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const API = "https://site.api.espn.com/apis/site/v2/sports/soccer";
const CLUB_MATCHES = 3;       // club matches of form kept per player
const CONCURRENCY = 6;

const TEAMS = {
  women: { id: "2765", label: "Women", squads: ["fifa.friendly.w"], wiki: "United States women's national soccer team" },   // not fifa.wwc: that squad is the 2023 one
  men:   { id: "660",  label: "Men",   squads: ["fifa.friendly", "fifa.world"], wiki: "United States men's national soccer team" },
};
const WIKI = "https://en.wikipedia.org/w/api.php?format=json&";
const SITE = "https://jerredcook.github.io/wc2026/";

async function get(url, tries = 3) {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(url, { headers: { "User-Agent": "wc2026-usa-hub (github actions)" }, signal: AbortSignal.timeout(20000) });   // a hung connection counts as a failed try
      if (!r.ok) throw new Error("HTTP " + r.status);
      return await r.json();
    } catch (e) {
      if (i >= tries) throw new Error(url + " — " + e.message);
      await new Promise(res => setTimeout(res, (/429/.test(e.message) ? 4000 : 700) * i));
    }
  }
}

/* Run `fn` over `items` with a small worker pool; failures become null. */
async function pool(items, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
    while (next < items.length) {
      const i = next++;
      try { out[i] = await fn(items[i]); }
      catch (e) { console.warn("  ! " + e.message); out[i] = null; }
    }
  }));
  return out;
}

const scoreOf = c => {
  const s = c && c.score;
  if (s == null) return null;
  const v = typeof s === "object" ? s.displayValue : s;
  return v == null || v === "" ? null : Number(v);
};
const logoOf = t => (t && (t.logo || (t.logos && t.logos[0] && t.logos[0].href))) || null;

/* One schedule event → the slim match shape the page renders. */
export function slimMatch(e, teamId) {
  const c = e.competitions[0];
  const us = c.competitors.find(x => x.team.id === teamId);
  const them = c.competitors.find(x => x.team.id !== teamId);
  if (!us || !them) return null;
  const st = c.status.type;
  const pu = us.shootoutScore, pt = them.shootoutScore;
  return {
    id: e.id,
    date: e.date,
    lg: e.league && e.league.slug,
    comp: (e.league && e.league.name) || (e.season && e.season.displayName) || "",
    round: e.league && e.league.isTournament === false && /friendly/i.test(e.league.name || "") ? "" : ((e.seasonType && e.seasonType.name) || ""),
    leg: (c.leg && c.leg.displayValue) || "",
    venue: (c.venue && c.venue.fullName) || "",
    city: (c.venue && c.venue.address && c.venue.address.city) || "",
    ha: us.homeAway === "home" ? "H" : "A",
    opp: { id: them.team.id, name: them.team.displayName, abbr: them.team.abbreviation, logo: logoOf(them.team) },
    us: scoreOf(us), them: scoreOf(them),
    pen: pu != null && pt != null ? [Number(pu), Number(pt)] : null,
    state: st.state, detail: st.shortDetail || st.detail || "",
    tv: [...new Set((c.broadcasts || []).map(b => b.media && b.media.shortName).filter(Boolean))],
  };
}

const POS = { G: "G", D: "D", M: "M", F: "F" };
const clubIdOf = a => {
  const m = /teams\/(\d+)/.exec((a.defaultTeam && a.defaultTeam.$ref) || "");
  return m ? m[1] : null;
};

/* A club's last completed matches, each with a per-athlete line. */
async function clubForm(clubId) {
  const played = d => (d.events || []).filter(e => e.competitions[0].status.type.state === "post");
  let s = await get(`${API}/all/teams/${clubId}/schedule`);
  /* Once a league's season ends (MLS/NWSL in the autumn) the default view rolls
     forward to next year's fixtures and lists nothing played — ask for the
     season by year instead. */
  if (!played(s).length) {
    const y = (s.season && s.season.year) || new Date().getUTCFullYear();
    for (const year of [y, y - 1]) {
      const alt = await get(`${API}/all/teams/${clubId}/schedule?season=${year}`);
      if (played(alt).length) { s = alt; break; }
    }
  }
  const done = played(s)
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, CLUB_MATCHES);
  const matches = await pool(done, async e => {
    const c = e.competitions[0];
    const me = c.competitors.find(x => x.team.id === clubId);
    const opp = c.competitors.find(x => x.team.id !== clubId);
    const sum = await get(`${API}/${e.league.slug}/summary?event=${e.id}`);
    const ros = (sum.rosters || []).find(r => r.team && r.team.id === clubId);
    const players = {};
    for (const x of (ros && ros.roster) || []) {
      const stat = n => { const f = (x.stats || []).find(q => q.name === n); return f ? Number(f.value) || 0 : 0; };
      const sub = (x.plays || []).filter(p => p.substitution).map(p => p.clock && p.clock.displayValue).filter(Boolean);
      const line = { st: x.starter ? "S" : x.subbedIn ? "I" : "B" };
      if (x.subbedIn && sub[0]) line.on = sub[0];
      if (x.subbedOut && sub.length) line.off = sub[sub.length - 1];
      const g = stat("totalGoals"), a = stat("goalAssists"), yc = stat("yellowCards"), rc = stat("redCards");
      if (g) line.g = g; if (a) line.a = a; if (yc) line.yc = yc; if (rc) line.rc = rc;
      players[x.athlete.id] = line;
    }
    return {
      d: e.date, lg: (e.league && (e.league.abbreviation || e.league.name)) || "",
      opp: opp.team.shortDisplayName || opp.team.displayName, ha: me.homeAway === "home" ? "H" : "A",
      sf: scoreOf(me), sa: scoreOf(opp),
      hasLineups: !!(ros && ros.roster && ros.roster.length), players,
    };
  });
  return {
    club: { id: clubId, name: s.team.displayName, abbr: s.team.abbreviation, logo: logoOf(s.team) },
    matches: matches.filter(Boolean),
  };
}

/* What one athlete did in each of a club's recent matches. */
const recFor = (form, athleteId) => form.matches.map(m => {
  const line = m.players[athleteId];
  const base = { d: m.d, lg: m.lg, opp: m.opp, ha: m.ha, sf: m.sf, sa: m.sa };
  if (!m.hasLineups) return { ...base, st: "?" };          // feed has no lineups for this match
  return line ? { ...base, ...line } : { ...base, st: "X" }; // X = not in the matchday squad
});

/* A squad (union of the squads listed for `slugs`) with each player's club form. */
const formCache = new Map();
async function squadPool(teamId, slugs, curSlug) {
  const squads = await pool(slugs, s => get(`${API}/${s}/teams/${teamId}/roster`));
  const byId = new Map();
  squads.forEach((sq, i) => {
    for (const a of (sq && sq.athletes) || []) {
      const p = byId.get(a.id) || {
        id: a.id, name: a.displayName, pos: POS[(a.position && a.position.abbreviation) || ""] || "M",
        age: a.age || null, club: clubIdOf(a), inj: !!(a.injuries && a.injuries.length), cur: false,
      };
      if (slugs[i] === curSlug) p.cur = true;
      if (a.jersey && !p.num) p.num = a.jersey;
      byId.set(a.id, p);
    }
  });
  const players = [...byId.values()];
  const clubIds = [...new Set(players.map(p => p.club).filter(c => c && c !== teamId))];
  console.log(`  team ${teamId}: ${players.length} players from ${slugs.join(", ")} — ${clubIds.length} clubs`);
  await pool(clubIds.filter(c => !formCache.has(c)), async c => formCache.set(c, await clubForm(c)));
  for (const p of players) {
    const f = formCache.get(p.club);
    if (!f) { p.club = null; p.rec = []; continue; }
    p.club = f.club;
    p.rec = recFor(f, p.id);
  }
  const order = { G: 0, D: 1, M: 2, F: 3 };
  return players.sort((a, b) => order[a.pos] - order[b.pos] || a.name.localeCompare(b.name));
}

/* ── Caps and the real call-up list, from Wikipedia ──────────────────────────
   The national-team article keeps two tables: "Current squad" (the players
   actually named for the latest camp) and "Recent call-ups", each with caps
   and goals and an "as of" date. ESPN's squad lists are broader and carry no
   caps, so Wikipedia decides who is in the pool and ESPN supplies club form. */
/* ── Clubs for players the squad feed does not list ──────────────────────────
   The feed's squad lists cover the latest squads only. A player Wikipedia lists
   as a recent call-up but who is in none of them arrives with a club *name* and
   nothing else. To give him the same club form as everyone else: find that club
   in the leagues below, find the player in the club's roster, and read his line
   from the club's recent matches. */
const CLUB_LEAGUES = {
  men: ["usa.1", "eng.1", "eng.2", "eng.3", "ger.1", "ger.2", "ita.1", "ita.2", "esp.1", "esp.2", "fra.1", "fra.2", "ned.1", "por.1", "bel.1", "sco.1", "mex.1", "tur.1", "den.1", "aut.1", "sui.1", "nor.1", "swe.1", "gre.1", "usa.usl.1"],
  women: ["usa.nwsl", "eng.w.1", "fra.w.1", "esp.w.1"],
};
/* A club's name reduced to its distinctive words: "St. Louis CITY SC" and "St. Louis City SC" agree. */
const CLUB_NOISE = new Set(["fc", "cf", "sc", "ac", "afc", "as", "sv", "club", "the", "de", "nj", "ny", "njny"]);
export const clubKey = n => { const w = nameKey(String(n || "").replace(/[\/.-]/g, " ")).split(/\s+/).filter(Boolean); const k = w.filter(x => !CLUB_NOISE.has(x)); return (k.length ? k : w).join(" "); };

/* lists: [{ lg, teams: [team, …] }] in priority order → Map(clubKey → { id, lg, name, abbr, logo }).
   A name that could mean two different clubs is left out rather than guessed. */
export function indexClubs(lists) {
  const idx = new Map();
  for (const { lg, teams } of lists) {
    for (const t of teams || []) {
      const club = { id: String(t.id), lg, name: t.displayName, abbr: t.abbreviation || "", logo: logoOf(t) };
      for (const n of new Set([t.displayName, t.shortDisplayName, t.name, t.location].filter(Boolean).map(clubKey))) {
        if (!n) continue;
        const had = idx.get(n);
        if (had === undefined) idx.set(n, club);
        else if (had && had.id !== club.id) idx.set(n, null);
      }
    }
  }
  for (const [k, v] of idx) if (!v) idx.delete(k);
  return idx;
}

/* The athlete in a club roster who is this player: the full name, or a surname only one of them has. */
export function findAthlete(athletes, name) {
  const want = nameKey(name), list = (athletes || []).filter(a => a && a.id && a.displayName);
  const exact = list.find(a => nameKey(a.displayName) === want || nameKey(a.fullName) === want);
  if (exact) return exact;
  const last = want.split(" ").pop(), first = want[0];
  const same = list.filter(a => nameKey(a.displayName).split(" ").pop() === last);
  return same.length === 1 && nameKey(same[0].displayName)[0] === first ? same[0] : null;
}

const clubIndexCache = new Map();
function clubIndex(key) {
  if (!clubIndexCache.has(key)) clubIndexCache.set(key, (async () => {
    const lists = await pool(CLUB_LEAGUES[key] || [], async lg => {
      const d = await get(`${API}/${lg}/teams`);
      return { lg, teams: (((d.sports || [])[0] || {}).leagues || [])[0].teams.map(x => x.team) };
    });
    return indexClubs(lists.filter(Boolean));
  })());
  return clubIndexCache.get(key);
}

/* Fill in club and club form for the players who have only a club name. A
   player whose club or roster entry is not there is left as he was. A player
   whose lookup *failed* (the feed did not answer) is marked `unanswered`, so
   last run's answer can stand in (keepPrevClubs). */
async function fillClubs(players, key) {
  const todo = players.filter(p => p.club && !p.club.id && p.club.name);
  if (!todo.length) return 0;
  let idx;
  try { idx = await clubIndex(key); if (!idx.size) throw new Error("no club lists could be read"); }
  catch (e) { for (const p of todo) p.unanswered = true; throw e; }
  const rosters = new Map();
  let filled = 0;
  await pool(todo, async p => {
    try {
      const club = idx.get(clubKey(p.club.name));
      if (!club) { console.warn(`  ! no club found for ${p.name} (${p.club.name})`); return; }
      if (!rosters.has(club.id)) rosters.set(club.id, get(`${API}/${club.lg}/teams/${club.id}/roster`));
      const a = findAthlete((await rosters.get(club.id)).athletes, p.name);
      if (!a) { console.warn(`  ! ${p.name} is not in ${club.name}'s roster`); p.club = { id: club.id, name: club.name, abbr: club.abbr, logo: club.logo }; return; }
      if (!formCache.has(club.id)) formCache.set(club.id, await clubForm(club.id));
      const f = formCache.get(club.id);
      p.id = String(a.id); p.club = f.club; p.rec = recFor(f, p.id);
      if (!p.age && a.age) p.age = a.age;
      filled++;
    } catch (e) { p.unanswered = true; console.warn(`  ! club lookup for ${p.name}: ${e.message}`); }
  });
  return filled;
}

export const unwiki = t => String(t || "")
  .replace(/<ref[^>]*\/>/g, "").replace(/<ref[\s\S]*?<\/ref>/g, "").replace(/<!--[\s\S]*?-->/g, "")
  .replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, "$1").replace(/\{\{(?:fb|fbw|#invoke:flag\|fbw?)\|([A-Z]{3})\}\}/g, "$1")
  .replace(/\{\{[^{}]*\}\}/g, "").replace(/<[^>]+>/g, "").replace(/'{2,}/g, "").replace(/\s+/g, " ").trim();
export const nameKey = n => String(n || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z ]/g, "").trim();
export function wikiPlayer(line, called) {
  const f = k => { const m = new RegExp("\\|\\s*" + k + "\\s*=\\s*([^|}]*)").exec(line); return m ? m[1].trim() : ""; };
  const sn = /name\s*=\s*\{\{sortname\|([^|}]*)\|([^|}]*)/i.exec(line), ln = /name\s*=\s*\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/.exec(line);
  const name = sn ? (sn[1].trim() + " " + sn[2].trim()).trim() : ln ? ln[1].trim() : "";
  if (!name) return null;
  const b = /birth date and age\|(\d{4})\|(\d{1,2})\|(\d{1,2})/i.exec(line);
  let age = null;
  if (b) { const now = new Date(), d = new Date(Date.UTC(+b[1], +b[2] - 1, +b[3])); age = now.getUTCFullYear() - d.getUTCFullYear() - (now < new Date(Date.UTC(now.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())) ? 1 : 0); }
  const club = /club\s*=\s*\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/.exec(line);
  const lm = /latest\s*=\s*([\s\S]*)\}\}\s*$/.exec(line), raw = lm ? lm[1] : "";
  const flag = (/\b(RET|INJ|SUS|PRE|WD|COV)\b/.exec(raw.replace(/\{\{(?:fbw?|#invoke:flag\|fbw?)\|[A-Z]{3}\}\}/g, "")) || [])[1] || "";
  return {
    name, pos: { GK: "G", DF: "D", MF: "M", FW: "F" }[f("pos")] || "M", age,
    caps: f("caps") === "" ? null : Number(f("caps")) || 0, goals: f("goals") === "" ? null : Number(f("goals")) || 0,
    wclub: club ? club[1].trim() : "", called, flag,
    latest: called ? "" : unwiki(raw.replace(/<sup>[\s\S]*?<\/sup>/g, "")).replace(/^v\.?\s*/, "v ").replace(/\s*;\s*/, ", "),
  };
}
async function wikiSquad(title) {
  const d = await get(WIKI + "action=parse&prop=wikitext&redirects=1&page=" + encodeURIComponent(title));
  const t = d.parse.wikitext["*"];
  const a = t.search(/={2,4}\s*Current squad\s*={2,4}/i);
  if (a < 0) throw new Error("no Current squad section");
  const r = t.slice(a).search(/={2,4}\s*Recent call-ups\s*={2,4}/i);
  const cur = t.slice(a, r < 0 ? a + 20000 : a + r), rest = r < 0 ? "" : t.slice(a + r);
  const end = rest.slice(20).search(/\n={2,3}[^=]/);
  const rec = end < 0 ? rest : rest.slice(0, end + 20);
  const rows = (txt, re, called) => (txt.match(re) || []).map(l => wikiPlayer(l, called)).filter(Boolean);
  const current = rows(cur, /\{\{nat fs g player[^\n]*/gi, true), recent = rows(rec, /\{\{nat fs r player[^\n]*/gi, false);
  const intro = (cur.split("\n").find(l => /^The following/i.test(l.trim())) || "");
  const asOf = /(?:updated|correct) as of ([A-Z][a-z]+ \d{1,2}, \d{4})/.exec(cur);
  return { note: unwiki(intro), asOf: asOf ? asOf[1] : "", players: [...current, ...recent] };
}

/* ── Stadium details, from Wikipedia ── */
/* Where the stadium is, when its article says (to four decimal places, about ten metres). Anything odd gives nothing. */
export function venueAt(sum) {
  const c = sum && sum.coordinates;
  if (!c || typeof c.lat !== "number" || typeof c.lon !== "number" || !Number.isFinite(c.lat) || !Number.isFinite(c.lon) || Math.abs(c.lat) > 90 || Math.abs(c.lon) > 180 || (c.lat === 0 && c.lon === 0)) return {};
  return { lat: Math.round(c.lat * 1e4) / 1e4, lng: Math.round(c.lon * 1e4) / 1e4 };
}
const venueCache = new Map();
async function venueInfo(name, city) {
  if (!name) return null;
  if (venueCache.has(name)) return venueCache.get(name);
  let out = null;
  try {
    let title = null;
    for (const q of [name, name + " " + String(city || "").split(",")[0], name + " stadium"]) {
      const o = await get(WIKI + "action=opensearch&limit=3&search=" + encodeURIComponent(q));
      title = (o[1] || []).find(x => nameKey(x).includes(nameKey(name).split(" ")[0])) || null;
      if (title) break;
    }
    if (title) {
      const sum = await get("https://en.wikipedia.org/api/rest_v1/page/summary/" + encodeURIComponent(title.replace(/ /g, "_")));
      if (/stadium|arena|ground|park|field/i.test((sum.description || "") + " " + (sum.extract || "").slice(0, 200))) {
        const w = (await get(WIKI + "action=parse&prop=wikitext&redirects=1&section=0&page=" + encodeURIComponent(title))).parse.wikitext["*"];
        const box = k => { const m = new RegExp("\\n\\s*\\|\\s*" + k + "\\s*=\\s*([^\\n]*)").exec(w); return m ? unwiki(m[1]).replace(/^\*\s*/, "") : ""; };
        const cap = /(\d{1,3}(?:,\d{3})+|\d{4,6})/.exec(box("capacity")), opened = /\b(18|19|20)\d{2}\b/.exec(box("opened"));
        const ten = box("tenants").split(/\)\s*(?=[A-Z])|\s*\*\s*/).map(x => x.replace(/\(.*$/, "").trim()).filter(Boolean).slice(0, 3);
        out = {
          title: sum.title, url: sum.content_urls && sum.content_urls.desktop ? sum.content_urls.desktop.page : "",
          blurb: (sum.extract || "").split(/(?<=\.)\s/).slice(0, 2).join(" "), img: (sum.thumbnail && sum.thumbnail.source) || "",
          capacity: cap ? Number(cap[1].replace(/,/g, "")) : null, opened: opened ? Number(opened[0]) : null, tenants: ten, ...venueAt(sum),
        };
      }
    }
  } catch (e) { console.warn("  ! venue " + name + ": " + e.message); }
  venueCache.set(name, out);
  return out;
}

/* ── Where the competition stands ────────────────────────────────────────────
   For a knockout round: every tie in the round (both legs where there are
   two). For a group stage: the table of the group the USA is in. */
const dayStr = t => new Date(t).toISOString().slice(0, 10).replace(/-/g, "");
async function standing(m, teamId) {
  const days = []; for (let i = -6; i <= 6; i++) days.push(dayStr(new Date(m.date).getTime() + i * 864e5));
  const boards = await pool(days, d => get(`${API}/${m.lg}/scoreboard?dates=${d}`));
  const evs = new Map();
  for (const b of boards) for (const e of (b && b.events) || []) evs.set(e.id, e);
  const mine = evs.get(m.id);
  const slug = mine && mine.season && mine.season.slug;
  if (!slug) return null;
  if (/group/.test(slug)) {
    const st = await get(`https://site.api.espn.com/apis/v2/sports/soccer/${m.lg}/standings`);
    const g = (st.children || []).find(c => ((c.standings || {}).entries || []).some(e => e.team.id === teamId));
    if (!g) return null;
    const v = (e, n) => { const x = e.stats.find(q => q.name === n); return x ? x.displayValue : ""; };
    return { kind: "table", title: g.name, rows: g.standings.entries.map(e => ({
      name: e.team.displayName, logo: logoOf(e.team), us: e.team.id === teamId,
      p: v(e, "gamesPlayed"), w: v(e, "wins"), d: v(e, "ties"), l: v(e, "losses"), gd: v(e, "pointDifferential"), pts: v(e, "points") })) };
  }
  const ties = new Map();
  for (const e of evs.values()) {
    if (!e.season || e.season.slug !== slug) continue;
    const c = e.competitions[0], h = c.competitors.find(x => x.homeAway === "home"), a = c.competitors.find(x => x.homeAway === "away");
    if (!h || !a) continue;
    const key = [h.team.id, a.team.id].sort().join("-");
    const t = ties.get(key) || { us: false, teams: {}, legs: [] };
    for (const x of [h, a]) t.teams[x.team.id] = { name: x.team.displayName, abbr: x.team.abbreviation, logo: logoOf(x.team) };
    if (h.team.id === teamId || a.team.id === teamId) t.us = true;
    const done = c.status.type.state !== "pre";
    t.legs.push({ id: e.id, date: e.date, home: h.team.id, away: a.team.id, hs: done ? scoreOf(h) : null, as: done ? scoreOf(a) : null, state: c.status.type.state });
    ties.set(key, t);
  }
  const list = [...ties.values()].map(t => ({ ...t, legs: t.legs.sort((x, y) => x.date.localeCompare(y.date)) }))
    .sort((x, y) => (y.us - x.us) || x.legs[0].date.localeCompare(y.legs[0].date));
  return list.length ? { kind: "ties", title: (mine.season.type && mine.season.type.name) || m.round || "This round", slug, ties: list } : null;
}

/* ── How each side got here: its earlier matches in this competition, and for
   an opponent that came through a group, where it finished. ── */
async function road(m, teamId, usResults) {
  const since = new Date(m.date).getTime() - 330 * 864e5;
  const mine = r => r.lg === m.lg && new Date(r.date).getTime() > since && r.date < m.date;
  const slim = r => ({ date: r.date, opp: r.opp.name, ha: r.ha, f: r.us, a: r.them, pen: r.pen, round: r.round });
  const out = { us: usResults.filter(mine).map(slim).reverse(), opp: [], oppTable: null };
  try {
    const sc = await get(`${API}/${m.lg}/teams/${m.opp.id}/schedule`);
    out.opp = (sc.events || []).map(e => slimMatch(e, m.opp.id)).filter(Boolean)
      .filter(r => r.state === "post" && mine(r)).sort((a, b) => a.date.localeCompare(b.date)).map(slim);
  } catch (e) { console.warn("  ! opponent road: " + e.message); }
  try {
    const st = await get(`https://site.api.espn.com/apis/v2/sports/soccer/${m.lg}/standings`);
    const g = (st.children || []).find(c => ((c.standings || {}).entries || []).some(e => e.team.id === m.opp.id));
    if (g) {
      const v = (e, n) => { const x = e.stats.find(q => q.name === n); return x ? x.displayValue : ""; };
      const rows = g.standings.entries.map(e => ({ name: e.team.displayName, me: e.team.id === m.opp.id, p: v(e, "gamesPlayed"), w: v(e, "wins"), d: v(e, "ties"), l: v(e, "losses"), gd: v(e, "pointDifferential"), pts: v(e, "points"), rank: Number(v(e, "rank")) || 0 }));
      if (rows.every(r => r.rank)) rows.sort((a, b) => a.rank - b.rank); else rows.sort((a, b) => Number(b.pts) - Number(a.pts) || parseInt(b.gd) - parseInt(a.gd));
      out.oppTable = { title: g.name, rows };
    }
  } catch (e) { /* no table for this competition */ }
  return out;
}

async function build(key) {
  const T = TEAMS[key];
  console.log(`\n== ${T.label} (team ${T.id})`);
  const [fx, rs] = await Promise.all([
    get(`${API}/all/teams/${T.id}/schedule?fixture=true`),
    get(`${API}/all/teams/${T.id}/schedule`),
  ]);
  const fixtures = (fx.events || []).map(e => slimMatch(e, T.id)).filter(Boolean)
    .filter(m => m.state !== "post").sort((a, b) => a.date.localeCompare(b.date));
  const results = (rs.events || []).map(e => slimMatch(e, T.id)).filter(Boolean)
    .filter(m => m.state === "post").sort((a, b) => b.date.localeCompare(a.date));
  if (!fixtures.length && !results.length) throw new Error("no matches in the schedule feed");
  console.log(`  ${fixtures.length} fixtures, ${results.length} results`);

  let prev = null;
  try { prev = JSON.parse(await readFile(join(ROOT, "data", "usa", key + ".json"), "utf8")); } catch { /* first run */ }

  /* Squads: the next fixture's competition first (the current call-up list),
     then the standing squads, then the competitions just played. Union by
     athlete id; `cur` marks the current one. */
  const next = fixtures[0];
  const got = squadOrPrev(await squadPool(T.id, squadSlugs(next, T.squads, results), next && next.lg), prev);
  let players = got.players;
  if (got.thin) console.warn("  ! " + got.thin + " — keeping last run's players, so the matches and results are still written");

  /* Wikipedia decides who is in the pool (called up / recent call-ups) and
     supplies caps; ESPN players are matched by name for their club form. If
     the article can't be read, the ESPN list stands as before. */
  let squadNote = "", capsAsOf = "", w = null;
  try {
    w = await wikiSquad(T.wiki);
    if (w.players.filter(p => p.called).length < 11) throw new Error("only " + w.players.length + " players parsed");
  } catch (e) {
    w = wikiFromPrev(prev);
    console.warn("  ! wikipedia squad: " + e.message + (w ? " — keeping last run's call-ups and caps" : " — using the feed's squad list"));
  }
  if (w) {
    const byName = new Map(players.map(p => [nameKey(p.name), p]));
    const byLast = new Map(); for (const p of players) { const k = nameKey(p.name).split(" ").pop(); byLast.set(k, byLast.has(k) ? null : p); }
    let matched = 0;
    players = w.players.map(wp => {
      const e = byName.get(nameKey(wp.name)) || byLast.get(nameKey(wp.name).split(" ").pop()) || null;
      if (e) matched++;
      return { id: e ? e.id : "w-" + nameKey(wp.name).replace(/ /g, "-"), name: wp.name, pos: wp.pos, age: wp.age || (e && e.age) || null,
        caps: wp.caps, goals: wp.goals, called: wp.called, cur: wp.called, flag: wp.flag, latest: wp.latest,
        club: e && e.club ? e.club : (wp.wclub ? { id: null, name: wp.wclub, abbr: "", logo: null } : null), rec: e ? e.rec : [], inj: wp.flag === "INJ" };
    });
    const order = { G: 0, D: 1, M: 2, F: 3 };
    players.sort((a, b) => (b.called - a.called) || order[a.pos] - order[b.pos] || (b.caps || 0) - (a.caps || 0));
    squadNote = w.note; capsAsOf = w.asOf;
    console.log(`  wikipedia: ${players.filter(p => p.called).length} called up + ${players.filter(p => !p.called).length} recent; ${matched} matched to club form; caps as of ${capsAsOf || "?"}`);
  }

  /* Players the squad feed does not list: look their clubs up. If that fails
     for a player this time, last run's answer for him stands. */
  try {
    const n = await fillClubs(players, key);
    if (n) console.log(`  club lookup: ${n} more players matched to club form`);
  } catch (e) { console.warn("  ! club lookup: " + e.message); }
  keepPrevClubs(players, prev);

  /* Stadium details for every fixture, and where the competition stands. */
  for (const m of fixtures) {
    m.vinfo = await venueInfo(m.venue, m.city);
    if (!m.vinfo && prev) { const o = prev.fixtures.find(x => x.venue === m.venue && x.vinfo); if (o) m.vinfo = o.vinfo; }   // a failed lookup never erases a good one
  }
  if (next) {
    try {
      const st = await standing(next, T.id);
      for (const m of fixtures) if (st && m.lg === next.lg && m.round === next.round) m.stand = st;
    } catch (e) { console.warn("  ! standings: " + e.message); }
    if (!/friendly/i.test(next.comp)) {
      const rd = await road(next, T.id, results);
      for (const m of fixtures) if (m.lg === next.lg && m.opp.id === next.opp.id) m.road = rd;
    }
  }

  /* The next opponent gets the same treatment, so the page can show who to
     watch on the other side. Optional: a failure here never blocks the build. */
  let opp = null;
  if (next) {
    try {
      const op = await squadPool(next.opp.id, [next.lg], next.lg);
      if (op.length >= 11) opp = { id: next.opp.id, name: next.opp.name, match: next.id, pool: op };
    } catch (e) { console.warn("  ! opponent squad: " + e.message); }
  }

  const out = {
    updated: "", checked: "", team: { key, id: T.id, label: T.label },
    fixtures, results, pool: players, squadNote, capsAsOf, opp,
  };
  await mkdir(join(ROOT, "data", "usa"), { recursive: true });
  const file = join(ROOT, "data", "usa", key + ".json");
  let old = null;
  try { old = JSON.parse(await readFile(file, "utf8")); } catch { /* first run */ }
  const problems = validate(out, old);
  if (problems.length) throw new Error("refusing to write " + key + ".json — " + problems.join("; "));
  stamp(out, old);
  await writeFile(file, JSON.stringify(out) + "\n");
  CAL[key] = calEvents(T.label, fixtures, results);
  await writeFile(join(ROOT, "data", "usa", key + ".ics"), ics(`AO Matchday — USA ${T.label}`, CAL[key]));
  console.log(`  wrote data/usa/${key}.json (${players.filter(p => p.club).length}/${players.length} players with club form)`);
  /* The file is written, but the run still fails, so that an empty squad feed is seen and not lived with. */
  if (got.thin) throw new Error(got.thin + " (the matches and results were written; the players are last run's)");
}

/* Which competitions' squad lists to read. The next fixture's comes first, then
   the standing ones, then those of the latest results. That last part matters
   when a tournament ends: the next fixture is then a friendly months away, and
   the feed's friendly list can be empty (the women's was on 2026-11-28 and
   2026-12-06), while the tournament's list still names the squad. */
export function squadSlugs(next, standing, results) {
  return [...new Set([next && next.lg, ...(standing || []), ...(results || []).slice(0, 3).map(m => m && m.lg)].filter(Boolean))];
}

/* When the squad article cannot be read, last run's answer stands: who is called
   up, their caps and goals, and the note, rebuilt from the file already written;
   club form is still read fresh. Wikipedia answers "too many requests" to the
   hosted runner on some runs, and falling back to the feed's bare list took the
   men's pool from 52 players with caps to 38 without (2026-12-05 and 12-06).
   Null when the earlier file was not made from the article either. */
export function wikiFromPrev(prev) {
  const pool = prev && Array.isArray(prev.pool) ? prev.pool.filter(p => p && p.name) : [];
  if (pool.filter(p => p.called === true).length < 11) return null;
  return {
    note: String(prev.squadNote || ""), asOf: String(prev.capsAsOf || ""),
    players: pool.map(p => ({ name: p.name, pos: p.pos, age: p.age || null, caps: p.caps, goals: p.goals, called: p.called === true,
      flag: p.flag || "", latest: p.latest || "", wclub: (p.club && p.club.name) || "" })),
  };
}

/* Fewer than eleven players is not a squad. Last run's players then stand, so
   that a squad feed with nothing in it cannot also stop the matches and results
   being written; `thin` says what happened and the run is failed at the end.
   With no earlier file to fall back on there is nothing to write. */
export function squadOrPrev(players, prev) {
  if (players.length >= 11) return { players, thin: "" };
  const thin = "squad feed returned only " + players.length + " players";
  if (!prev || !Array.isArray(prev.pool) || prev.pool.length < 11) throw new Error(thin);
  return { players: prev.pool.map(p => ({ ...p })), thin };
}

/* ── Calendar feeds ──────────────────────────────────────────────────────────
   data/usa/{women,men,all}.ics — subscribe once and every match (and its
   result afterwards) shows up in the phone's calendar. DTSTAMP is the kickoff
   time rather than "now", so an unchanged schedule produces an identical file
   and no commit. */
const CAL = {};
const icsEsc = v => String(v || "").replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
const icsTime = t => new Date(t).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
const fold = line => {                      // RFC 5545: continuation lines start with a space
  const parts = [line.slice(0, 73)];
  for (let i = 73; i < line.length; i += 72) parts.push(line.slice(i, i + 72));
  return parts.join("\r\n ");
};
export function calEvents(label, fixtures, results) {
  return [...results.slice(0, 12), ...fixtures].map(m => {
    const teams = m.ha === "H" ? `USA ${label} vs ${m.opp.name}` : `${m.opp.name} vs USA ${label}`;
    const done = m.state === "post" && m.us != null;
    const score = done ? (m.ha === "H" ? ` ${m.us}–${m.them}` : ` ${m.them}–${m.us}`) : "";
    const desc = [[m.comp, m.round, m.leg].filter(Boolean).join(" · "), !done && m.tv.length ? "Watch: " + m.tv.join(" / ") : "", SITE].filter(Boolean).join("\n");
    return { uid: `usa-${m.id}@capday`, start: m.date, summary: (done ? "FT: " : "") + teams + score, location: [m.venue, m.city].filter(Boolean).join(", "), desc };
  });
}
export function ics(name, events) {
  const L = ["BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Cap Day//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    "X-WR-CALNAME:" + icsEsc(name), "REFRESH-INTERVAL;VALUE=DURATION:PT6H", "X-PUBLISHED-TTL:PT6H"];
  for (const e of events.slice().sort((a, b) => a.start.localeCompare(b.start))) {
    L.push("BEGIN:VEVENT", "UID:" + e.uid, "DTSTAMP:" + icsTime(e.start), "DTSTART:" + icsTime(e.start),
      "DTEND:" + icsTime(new Date(e.start).getTime() + 2 * 36e5), "SUMMARY:" + icsEsc(e.summary),
      "LOCATION:" + icsEsc(e.location), "DESCRIPTION:" + icsEsc(e.desc));
    /* Reminders, where the calendar keeps them (Apple's does unless told not to; Google's ignores them in a subscribed calendar). */
    for (const a of e.alarms || []) L.push("BEGIN:VALARM", "ACTION:DISPLAY", "DESCRIPTION:" + icsEsc(e.summary), "TRIGGER:" + a, "END:VALARM");
    L.push("END:VEVENT");
  }
  L.push("END:VCALENDAR");
  return L.map(fold).join("\r\n") + "\r\n";
}

/* ── Checks before anything is written ───────────────────────────────────────
   A feed that half-works is worse than one that fails: it would replace good
   data with thin data. So the new file must be well-formed and must not have
   shrunk sharply against the file it replaces. */
export function validate(out, prev) {
  const errs = [];
  const need = (ok, msg) => { if (!ok) errs.push(msg); };
  need(Array.isArray(out.fixtures) && Array.isArray(out.results) && Array.isArray(out.pool), "fixtures, results and pool must be lists");
  if (errs.length) return errs;
  for (const m of [...out.fixtures, ...out.results]) {
    need(m.id && m.date && !isNaN(Date.parse(m.date)), "match without an id or a valid date");
    need(m.opp && m.opp.name, `match ${m.id} has no opponent`);
    need(m.ha === "H" || m.ha === "A", `match ${m.id} has no home/away`);
  }
  for (const m of out.results) need(m.us != null && m.them != null, `result ${m.id} has no score`);
  need(out.fixtures.every((m, i) => i === 0 || out.fixtures[i - 1].date <= m.date), "fixtures are not in date order");
  need(out.pool.length >= 11, `pool has only ${out.pool.length} players`);
  for (const p of out.pool) need(p.name && "GDMF".includes(p.pos) && Array.isArray(p.rec), `player ${p.name || "?"} is malformed`);
  if (prev && Array.isArray(prev.pool) && prev.pool.length) {
    need(out.pool.length >= prev.pool.length * 0.6, `pool shrank from ${prev.pool.length} to ${out.pool.length}`);
    const had = prev.pool.filter(p => p.rec && p.rec.length).length, has = out.pool.filter(p => p.rec.length).length;
    need(!had || has >= had * 0.5, `players with club form fell from ${had} to ${has}`);
  }
  if (prev && Array.isArray(prev.results) && prev.results.length) need(out.results.length >= prev.results.length * 0.5, `results shrank from ${prev.results.length} to ${out.results.length}`);
  return errs;
}

/* A player whose club lookup went unanswered this run keeps last run's club
   form, if there was one: a failed lookup never erases a good one. A lookup
   that did answer ("no such club", "not in the roster") is respected. Matched
   by name, because a matched player's id changes from a made-up one to the
   feed's. */
export function keepPrevClubs(players, prev) {
  const before = new Map(((prev && prev.pool) || []).filter(p => p.club && p.club.id && p.rec && p.rec.length).map(p => [nameKey(p.name), p]));
  let kept = 0;
  for (const p of players) {
    const failed = p.unanswered; delete p.unanswered;
    if (!failed) continue;
    const o = before.get(nameKey(p.name));
    if (!o) continue;
    p.id = o.id; p.club = o.club; p.rec = o.rec; kept++;
  }
  return kept;
}

/* Two timestamps, set after a successful build.
   - updated: when the content last changed.
   - checked: when the feeds were last read successfully. The app warns when this
     is old. It is only rewritten once it is six hours old, so a run that finds
     nothing new still commits nothing most of the time. */
export const CHECK_EVERY = 6 * 36e5;
export function stamp(out, old, now = Date.now()) {
  const bare = o => { const { updated, checked, ...rest } = o; return JSON.stringify(rest); };
  const same = !!old && bare(old) === bare(out);
  const recent = !!old && !!old.checked && now - Date.parse(old.checked) < CHECK_EVERY;
  const iso = new Date(now).toISOString();
  out.updated = same ? old.updated : iso;
  out.checked = same && recent ? old.checked : iso;
  return out;
}

/* Run only when executed directly, so the tests can import the helpers above. */
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const want = ["women", "men"].filter(k => process.argv.includes("--" + k));
  let failed = false;
  for (const key of want.length ? want : ["women", "men"]) {
    try { await build(key); }
    catch (e) { failed = true; console.error(`FAILED ${key}: ${e.message}`); }
  }
  if (CAL.women && CAL.men) {
    await writeFile(join(ROOT, "data", "usa", "all.ics"), ics("AO Matchday — USA Women & Men", [...CAL.women, ...CAL.men]));
    console.log("\nwrote data/usa/all.ics");
  }
  process.exit(failed ? 1 : 0);
}
