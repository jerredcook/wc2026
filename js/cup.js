/* The tournament page's logic (womens-world-cup.html): what the feed says about a match, the group tables
   and their tie-breaks, who goes where in the knockout rounds, and the HTML of each section.

   Everything here is pure (no DOM, no network, no clock of its own), so it is tested in Node as well as
   loaded by the page. The page loads it as a plain script (one global, Cup); the tests and
   scripts/build-cup.mjs use require/import.
   The data is data/cup/<edition>.json, written by scripts/build-cup.mjs: a side that is not a team yet is
   null, with a slot beside it in `slots`:
     A4   an open place in Group A, still to be won in a play-off
     1A   the winner of Group A        2B   the runner-up of Group B
     W49  the winner of match 49       L61  the loser of match 61 */
"use strict";

const Cup = (() => {
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const ROUND = { group: "Group stage", r16: "Round of 16", qf: "Quarter-final", sf: "Semi-final", third: "Third-place match", final: "Final" };
  const roundName = s => (Object.prototype.hasOwnProperty.call(ROUND, s) ? ROUND[s] : "");     // a stage the page does not know has no name
  const int = v => (Number.isFinite(+v) ? Math.trunc(+v) : 0);
  const list = a => (a.length > 1 ? a.slice(0, -1).join(", ") + " and " + a[a.length - 1] : a.join(""));

  /* ── Dates, in the reader's time zone unless one is given (the tests give one) ── */
  const fmt = (opt, tz) => new Intl.DateTimeFormat("en-US", Object.assign({}, opt, tz ? { timeZone: tz } : {}));
  const clean = s => s.replace(/[\u202f\u00a0]/g, " ");      // newer browsers put a narrow no-break space before AM/PM
  const ok = iso => !isNaN(new Date(iso));                   // a date that cannot be read draws as nothing
  const dayKey = (iso, tz) => (ok(iso) ? new Intl.DateTimeFormat("en-CA", Object.assign({ year: "numeric", month: "2-digit", day: "2-digit" }, tz ? { timeZone: tz } : {})).format(new Date(iso)) : "");
  const dayLabel = (iso, tz) => (ok(iso) ? clean(fmt({ weekday: "short", month: "short", day: "numeric" }, tz).format(new Date(iso))) : "");
  const timeLabel = (iso, tz) => (ok(iso) ? clean(fmt({ hour: "numeric", minute: "2-digit" }, tz).format(new Date(iso))) : "");
  const zoneLabel = (iso, tz) => { try { const p = fmt({ hour: "numeric", timeZoneName: "short" }, tz).formatToParts(new Date(iso)).find(x => x.type === "timeZoneName"); return p ? p.value : ""; } catch (e) { return ""; } };
  /* "June 24 – July 25, 2027" from the edition's first and last day (plain dates, so no zone applies). */
  function span(start, end) {
    const a = new Date(start + "T12:00:00Z"), b = new Date(end + "T12:00:00Z"), f = o => fmt(o, "UTC");
    if (isNaN(a) || isNaN(b)) return "";
    return f({ month: "long", day: "numeric" }).format(a) + " – " + f({ month: "long", day: "numeric", year: "numeric" }).format(b);
  }

  /* ── What the feed says about one match ──
     The fields a result adds to a match in the tournament file. Before kickoff a match has none of them.
       st     "in" while it is played, "post" once it is over
       score  [home, away] after 90 or 120 minutes       pens  [home, away], when there was a shoot-out
       how    "aet" or "pens": decided in extra time, or on penalties
       won    0 or 1, the side that won (absent for a draw)
       clock  the minute, or "HT", while it is played
       ev     goals and cards in order: [minute, side, kind, player]; kind g goal, p penalty, o own goal, y yellow, r red.
              The side is the team it counts for: an own goal is listed under the team that was given the goal.
       att    the attendance                              note  "Postponed" and the like, in place of a result */
  const RES = ["st", "score", "pens", "how", "won", "clock", "ev", "att", "note"];
  const whole = v => { const n = typeof v === "number" ? v : /^\d+$/.test(String(v == null ? "" : v).trim()) ? parseInt(v, 10) : NaN; return Number.isInteger(n) && n >= 0 ? n : null; };
  const openTeam = t => !t || !t.id || t.abbreviation === "TBD" || /^TBD\b/i.test(t.displayName || "");
  /* `e` is one event of ESPN's scoreboard. Read the same way as the app's own match card (js/core.js):
     - before kickoff the feed already says "0" for each side, which is no score;
     - while play is stopped its running clock freezes on the last minute played, and only the status says
       what is happening ("HT"), so a status with no minute in it is shown as it is. */
  function result(e) {
    const c = e && e.competitions && e.competitions[0], st = (c && c.status) || (e && e.status) || {}, ty = st.type || {};
    if (!c || !Array.isArray(c.competitors)) return {};
    const side = ha => c.competitors.find(x => x && x.homeAway === ha) || {}, H = side("home"), A = side("away"), name = String(ty.name || "");
    if (/POSTPON|CANCEL|ABANDON|SUSPEND|DELAY|FORFEIT/.test(name)) return { note: String(ty.description || ty.shortDetail || "Postponed").slice(0, 30) };
    const state = ty.state === "in" ? "in" : ty.state === "post" && ty.completed !== false ? "post" : "";
    const hs = whole(H.score), as = whole(A.score);
    if (!state || hs == null || as == null) return {};
    const r = { st: state, score: [hs, as] }, hp = whole(H.shootoutScore), ap = whole(A.shootoutScore);
    if (hp != null && ap != null && (hp + ap > 0 || /PEN|SHOOTOUT/.test(name))) r.pens = [hp, ap];
    if (state === "post") {
      if (r.pens) r.how = "pens"; else if (/AET/.test(name) || /^AET/i.test(ty.shortDetail || "")) r.how = "aet";
      const w = hs !== as ? +(as > hs) : r.pens && hp !== ap ? +(ap > hp) : H.winner === true ? 0 : A.winner === true ? 1 : null;
      if (w != null) r.won = w;
    } else {
      const brk = ty.shortDetail && !/\d/.test(ty.shortDetail) ? String(ty.shortDetail) : "";
      r.clock = (brk || String(st.displayClock || ty.shortDetail || "")).slice(0, 12);
    }
    const ids = [H.team && String(H.team.id), A.team && String(A.team.id)], ev = [];
    for (const d of Array.isArray(c.details) ? c.details : []) {
      if (!d || d.shootout) continue;                        // the kicks of a shoot-out are not goals: its score is in `pens`
      const i = ids.indexOf(String(d.team && d.team.id)), kind = d.scoringPlay ? (d.ownGoal ? "o" : d.penaltyKick ? "p" : "g") : d.redCard ? "r" : d.yellowCard ? "y" : "";
      if (i < 0 || !kind) continue;
      const a = Array.isArray(d.athletesInvolved) && d.athletesInvolved[0];
      ev.push([String((d.clock && d.clock.displayValue) || ""), i, kind, String((a && (a.displayName || a.shortName)) || "")]);
    }
    if (ev.length) r.ev = ev;
    const att = whole(c.attendance); if (state === "post" && att) r.att = att;
    return r;
  }
  const turn = r => { const n = Object.assign({}, r); if (r.score) n.score = [r.score[1], r.score[0]]; if (r.pens) n.pens = [r.pens[1], r.pens[0]]; if (r.won != null) n.won = 1 - r.won; if (r.ev) n.ev = r.ev.map(e => [e[0], 1 - e[1], e[2], e[3]]); return n; };

  /* The tournament with a newer scoreboard laid over it: each match's result as the feed has it now, a moved
     kickoff, and the teams of a knockout match once the feed names them. Returns a new object; `d` is not changed. */
  function apply(d, board) {
    const by = new Map((board && Array.isArray(board.events) ? board.events : []).filter(e => e && e.id).map(e => [String(e.id), e]));
    if (!by.size || !d || !Array.isArray(d.matches)) return d;
    const teams = (d.teams || []).slice(), have = new Set(teams.map(t => t.id));
    const matches = d.matches.map(m => {
      const e = by.get(m.id), c = e && e.competitions && e.competitions[0];
      if (!c || !Array.isArray(c.competitors)) return m;
      const n = Object.assign({}, m); for (const k of RES) delete n[k];
      const fed = ["home", "away"].map(ha => { const x = c.competitors.find(k => k && k.homeAway === ha), t = x && x.team; return t && !openTeam(t) ? t : null; });
      const ids = fed.map(t => (t ? String(t.id) : null));
      /* The file keeps each team on the side it was first given. If the feed now lists a team the file has on the
         other side, the feed has turned the match round: its result is turned back, and its other team fills the
         side the file has free. */
      const turned = !!((ids[0] && ids[0] === m.away) || (ids[1] && ids[1] === m.home));
      Object.assign(n, turned ? turn(result(e)) : result(e));
      (turned ? [fed[1], fed[0]] : fed).forEach((t, i) => {
        const k = i ? "away" : "home", id = t ? String(t.id) : null; if (!id || n[k]) return;
        n[k] = id;
        if (!have.has(id)) { have.add(id); teams.push({ id, name: String(t.displayName || ""), abbr: String(t.abbreviation || ""), group: m.group || "", logo: String(t.logo || ""), color: "", alt: "" }); }
      });
      if (!isNaN(Date.parse(e.date))) n.date = e.date;
      return n;
    });
    return Object.assign({}, d, { matches, teams });
  }

  /* ── Lookups ── */
  function index(d) {
    const teams = new Map((d.teams || []).map(t => [t.id, t])), venues = new Map((d.venues || []).map(v => [v.id, v]));
    const byNo = new Map((d.matches || []).filter(m => m.no).map(m => [m.no, m]));
    return { teams, venues, byNo, city: m => { const v = venues.get(m.venue); return v ? v.city : ""; }, stadium: m => { const v = venues.get(m.venue); return v ? v.name : ""; } };
  }
  const focusTeam = (d, abbr) => (d.teams || []).find(t => t.abbr === abbr) || null;
  const hasTeam = (m, id) => !!id && (m.home === id || m.away === id);
  const started = m => (m.st === "in" || m.st === "post") && Array.isArray(m.score) && m.score.length === 2;
  const done = m => m.st === "post" && started(m);
  const live = m => m.st === "in" && started(m);
  const isGoal = e => Array.isArray(e) && (e[2] === "g" || e[2] === "p" || e[2] === "o");

  /* ── Group tables ──
     Teams level on points are told apart in the order the edition's regulations give (`tiebreak` in the file):
       "h2h" (2027, FIFA's regulations art. 13): a) points, b) goal difference and c) goals in the matches between
         the teams concerned; if some are still level, a) to c) again between those teams only; then d) goal
         difference and e) goals in all group matches, f) the conduct score from cards, g) the FIFA ranking.
         After d) the count does not go back to the matches between the teams.
       "overall" (2023 and before): goal difference and goals in all group matches first, then the matches between
         the teams concerned, then the conduct score, then lots.
     Each row says in `by` what its place within its points finally turned on: "h2h", "gd", "gf", "cards", "rank",
     or "level" when nothing counted here can tell the teams apart. */
  const cmp = (a, b) => { for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i]; return 0; };
  /* Rows sorted best first under `key`, cut into runs of rows that are level. */
  function runs(rows, key) {
    const out = [];
    for (const r of rows.slice().sort((a, b) => cmp(key(b), key(a)))) { const last = out[out.length - 1]; if (last && cmp(key(last[0]), key(r)) === 0) last.push(r); else out.push([r]); }
    return out;
  }
  /* Orders rows by a list of [name, value] criteria and notes on each the last one it took to tell it from its neighbours. */
  function order(rows, crits) {
    const key = r => crits.map(c => c[1](r)), s = rows.slice().sort((a, b) => cmp(key(b), key(a)));
    const need = (a, b) => { const x = key(a), y = key(b), i = x.findIndex((v, k) => v !== y[k]); return i < 0 ? crits.length : i; };
    s.forEach((r, i) => { const n = Math.max(i ? need(r, s[i - 1]) : -1, i < s.length - 1 ? need(r, s[i + 1]) : -1); r.by = n >= crits.length ? "level" : n < 0 ? "" : crits[n][0]; });
    return s;
  }
  /* The little table of the matches between some teams: for a team, [points, goal difference, goals]. */
  function mini(ids, played) {
    const t = new Map(ids.map(id => [id, { pts: 0, gf: 0, ga: 0 }]));
    for (const m of played) {
      const H = t.get(m.home), A = t.get(m.away); if (!H || !A) continue;
      H.gf += m.hs; H.ga += m.as; A.gf += m.as; A.ga += m.hs;
      if (m.hs > m.as) H.pts += 3; else if (m.hs < m.as) A.pts += 3; else { H.pts++; A.pts++; }
    }
    return r => { const x = t.get(r.id); return [x.pts, x.gf - x.ga, x.gf]; };
  }
  const overall = c => order(c, [["gd", r => r.gd], ["gf", r => r.gf], ["cards", r => r.fp]].concat(c.every(r => Number.isFinite(r.rank)) ? [["rank", r => -r.rank]] : []));
  function tieH2H(cluster, played) {
    const parts = runs(cluster, mini(cluster.map(r => r.id), played));
    if (parts.length === 1) return overall(cluster);                     // the matches between them tell none apart: d) to g)
    return parts.flatMap(p => { if (p.length === 1) { p[0].by = "h2h"; return p; } return tieH2H(p, played); });   // some still level: a) to c) again, between those only
  }
  function tieOverall(cluster, played) {
    const out = [];
    for (const p of runs(order(cluster, [["gd", r => r.gd], ["gf", r => r.gf]]), r => [r.gd, r.gf])) {
      if (p.length === 1) { out.push(p[0]); continue; }
      for (const q of runs(p, mini(p.map(r => r.id), played))) { if (q.length === 1) { q[0].by = "h2h"; out.push(q[0]); } else out.push(...order(q, [["cards", r => r.fp]])); }
    }
    return out;
  }
  /* A team's conduct score from one match's cards: yellow -1, sent off for two yellows -3, straight red -4.
     One deduction for each player. The feed lists a second yellow as a red card, so a yellow and then a red is read
     as two yellows (-3); FIFA's -5 for a yellow followed by a straight red cannot be told from it here. */
  function conduct(ev, side) {
    const per = new Map(); let pts = 0;
    for (const e of Array.isArray(ev) ? ev : []) {
      if (!Array.isArray(e) || e[1] !== side || (e[2] !== "y" && e[2] !== "r")) continue;
      if (!e[3]) { pts -= e[2] === "y" ? 1 : 4; continue; }                // no name given (an official, perhaps): counted on its own
      const p = per.get(e[3]) || { y: 0, r: 0 }; p[e[2]]++; per.set(e[3], p);
    }
    for (const p of per.values()) pts -= p.r ? (p.y ? 3 : 4) : p.y > 1 ? 3 : 1;
    return pts;
  }
  /* One group's table. A match in progress counts as it stands (`live` says so); `complete` is true once all the
     group's matches are over (all six of them: a file with one missing does not count), and only then are the
     places final. */
  function table(d, g) {
    const G = (d.groups || []).find(x => x.name === g); if (!G) return null;
    const ix = index(d), ms = (d.matches || []).filter(m => m.stage === "group" && m.group === g), played = [];
    const rows = new Map((G.teams || []).map(id => [id, { id, p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, gd: 0, pts: 0, fp: 0, rank: (ix.teams.get(id) || {}).rank, by: "" }]));
    for (const m of ms) {
      const H = rows.get(m.home), A = rows.get(m.away); if (!started(m) || !H || !A) continue;
      const hs = int(m.score[0]), as = int(m.score[1]);
      H.p++; A.p++; H.gf += hs; H.ga += as; A.gf += as; A.ga += hs;
      if (hs > as) { H.w++; A.l++; H.pts += 3; } else if (hs < as) { A.w++; H.l++; A.pts += 3; } else { H.d++; A.d++; H.pts++; A.pts++; }
      H.fp += conduct(m.ev, 0); A.fp += conduct(m.ev, 1);
      played.push({ home: m.home, away: m.away, hs, as });
    }
    for (const r of rows.values()) r.gd = r.gf - r.ga;
    const out = [];
    for (const cl of runs([...rows.values()], r => [r.pts])) out.push(...(cl.length === 1 ? cl : d.tiebreak === "overall" ? tieOverall(cl, played) : tieH2H(cl, played)));
    const size = (G.teams || []).length + (G.open || []).length, all = size * (size - 1) / 2;            // every team meets every other once
    return { name: g, rows: out, played: ms.filter(started).length, of: ms.length, live: ms.some(live), complete: all > 0 && ms.length === all && ms.every(done) && !(G.open || []).length };
  }
  /* Why teams level on points stand in the order they do, when it is not simply goal difference: one sentence a run. */
  function tieNotes(T, ix, rule) {
    const out = [], R = T.rows, seq = rule === "overall" ? ["gd", "gf", "h2h", "cards"] : ["h2h", "gd", "gf", "cards", "rank"];
    for (let i = 0, j; i < R.length; i = j) {
      for (j = i + 1; j < R.length && R[j].pts === R[i].pts;) j++;
      const run = R.slice(i, j), bys = new Set(run.map(r => r.by));
      if (run.length < 2 || !run.some(r => r.p > 0) || !["h2h", "cards", "rank", "level"].some(b => bys.has(b))) continue;
      const WORD = { h2h: run.length === 2 ? "the result between them" : "the results between them", gd: "goal difference", gf: "goals scored", cards: "fair-play record (fewer cards, as the feed lists them)", rank: "FIFA ranking" };
      const how = seq.filter(b => bys.has(b)).map(b => WORD[b]);
      out.push(esc(list(run.map(r => (ix.teams.get(r.id) || {}).name || "?"))) + " are level on points" + (how.length ? ", placed by " + how.join(", then ") : "") + (bys.has("level") ? (how.length ? "; " : ": ") + "the results here cannot tell them all apart" : "") + ".");
    }
    return out;
  }

  /* ── Who goes where ──
     The tournament with every knockout side filled in that the results already decide: a group's winner and
     runner-up once all its matches are over, and the winner and loser of a knockout match once it is.
     A team the feed has already named stays where the feed has it. The feed may list a match's two sides the
     other way round from FIFA's schedule: when a named team is the one the other slot leads to, the two slots
     are turned to match, so a slot always belongs to the side it is written under (a result is kept by side). */
  function filled(d) {
    if (!d || !Array.isArray(d.matches)) return d;
    const slot = new Map(), out = new Map();
    for (const g of d.groups || []) { const T = table(d, g.name); if (T && T.complete) T.rows.slice(0, d.through || 2).forEach((r, i) => slot.set((i + 1) + g.name, r.id)); }
    for (const m of d.matches.filter(x => x.no).sort((a, b) => a.no - b.no)) {
      const n = Object.assign({}, m), s = m.slots || [], named = [n.home, n.away];
      let want = [slot.get(s[0]) || null, slot.get(s[1]) || null];
      if ([0, 1].some(i => named[i] && named[i] === want[1 - i]) && ![0, 1].some(i => named[i] && named[i] === want[i])) { want = [want[1], want[0]]; n.slots = [s[1], s[0]]; }
      if (!n.home && want[0]) n.home = want[0];
      if (!n.away && want[1]) n.away = want[1];
      if (done(n) && (n.won === 0 || n.won === 1) && n.home && n.away) { slot.set("W" + n.no, n.won ? n.away : n.home); slot.set("L" + n.no, n.won ? n.home : n.away); }
      out.set(m.id, n);
    }
    return Object.assign({}, d, { matches: d.matches.map(m => out.get(m.id) || m) });
  }

  /* ── Looking back ──
     The tournament as it stood at an earlier moment, for replaying a finished one: later results are taken out,
     a match that was being played is shown in progress (its score rebuilt from the minutes of its goals, so only
     roughly), and a knockout match loses the teams that were not known yet. */
  const minuteOf = s => { const x = /^(\d+)'?(?:\+(\d+))?/.exec(String(s || "")); return x ? +x[1] + (x[2] ? +x[2] / 100 : 0) : 0; };
  function minuteAt(real, extra) {
    if (real < 47) { const n = Math.min(45, Math.floor(real) + 1); return { n: n + (n === 45 ? 0.5 : 0), text: n + "'" }; }
    if (real < 62) return { n: 45.5, text: "HT" };
    if (real < 112 || !extra) { const n = Math.min(90, 46 + Math.floor(real - 62)); return { n: n + (n === 90 ? 0.5 : 0), text: n + "'" }; }
    const n = Math.min(120, 91 + Math.max(0, Math.floor(real - 115))); return { n: n + (n === 120 ? 0.5 : 0), text: n + "'" };
  }
  function asOf(d, t) {
    t = +t; if (!d || !Array.isArray(d.matches) || isNaN(t)) return d;
    const base = d.matches.map(m => {
      const k = Date.parse(m.date);
      if (!m.st || isNaN(k) || t >= k + (m.how ? 170 : 115) * 6e4) return m;                 // over by then, or never played
      const n = Object.assign({}, m); for (const f of RES) delete n[f];
      if (t < k) return n;
      const at = minuteAt((t - k) / 6e4, !!m.how), ev = (Array.isArray(m.ev) ? m.ev : []).filter(e => minuteOf(e[0]) <= at.n);
      n.st = "in"; n.clock = at.text; n.score = [0, 1].map(i => ev.filter(e => e[1] === i && isGoal(e)).length); if (ev.length) n.ev = ev;
      return n;
    });
    const byNo = new Map(base.filter(m => m.no).map(m => [m.no, m]));
    const known = s => { const g = /^[1-9]([A-Z])$/.exec(s || ""), k = /^[WL](\d+)$/.exec(s || ""); return g ? base.filter(m => m.group === g[1]).every(done) : k ? done(byNo.get(+k[1]) || {}) : true; };
    return Object.assign({}, d, { matches: base.map(m => { if (!m.no || !m.slots) return m; const n = Object.assign({}, m); if (!known(m.slots[0])) n.home = null; if (!known(m.slots[1])) n.away = null; return n; }) });
  }

  /* ── Naming things ── */
  /* What to call a side that is not a team yet. `short` is for rows on a phone. */
  function slotText(slot, d, short) {
    const s = String(slot || ""); let x;
    if ((x = /^([A-Z])([1-9])$/.exec(s))) { const o = (d.open || []).find(k => k.slot === s); return o && o.among && o.among.length ? o.among.join(" or ") : "To be decided"; }
    if ((x = /^1([A-Z])$/.exec(s))) return short ? "Winner " + x[1] : "the winner of Group " + x[1];
    if ((x = /^2([A-Z])$/.exec(s))) return short ? "Runner-up " + x[1] : "the runner-up of Group " + x[1];
    if ((x = /^W(\d+)$/.exec(s))) return short ? "Winner M" + x[1] : "the winner of match " + x[1];
    if ((x = /^L(\d+)$/.exec(s))) return short ? "Loser M" + x[1] : "the loser of match " + x[1];
    return "To be decided";
  }
  const logo = t => (/^https:\/\/[^\s"'<>]+$/.test(t.logo || "") ? `<img class="lg" src="${esc(t.logo)}" alt="" width="18" height="18" loading="lazy">` : "");
  const teamHtml = (t, cls) => `<span class="tm${cls ? " " + cls : ""}">${logo(t)}${esc(t.name)}</span>`;
  /* One side of a match: the team (marked when it is the followed one, quieter once it has lost), or what its place is called. */
  function sideHtml(m, i, d, ix, me) {
    const t = ix.teams.get(i ? m.away : m.home);
    return t ? teamHtml(t, [me && t.id === me ? "mine" : "", done(m) && m.won === 1 - i ? "out" : ""].filter(Boolean).join(" ")) : `<span class="tm slot">${esc(slotText(m.slots && m.slots[i], d, true))}</span>`;
  }
  /* The two sides of a match. Before kickoff, "A v B" on a line, the "v" kept with the second side when the line
     has to break. Once it has started, one side to a line with its goals at the right, as a scoreboard is read
     (and a shoot-out's score in brackets after them). */
  function pair(m, d, ix, me) {
    if (!started(m)) return `${sideHtml(m, 0, d, ix, me)} <span class="vs"><span class="v">v</span> ${sideHtml(m, 1, d, ix, me)}</span>`;
    const p = Array.isArray(m.pens) && m.pens.length === 2 ? m.pens.map(int) : null;
    const goals = i => `<b class="rn${live(m) ? " on" : ""}">${int(m.score[i])}${p ? ` <small>(${p[i]})</small>` : ""}</b>`;
    return `<div class="rs">${sideHtml(m, 0, d, ix, me)} ${goals(0)} ${sideHtml(m, 1, d, ix, me)} ${goals(1)}</div>`;
  }
  /* How a match that did not end in 90 minutes was settled. */
  function outcome(m, ix) {
    const p = Array.isArray(m.pens) && m.pens.length === 2 ? m.pens.map(int) : null, w = ix.teams.get(m.won === 1 ? m.away : m.home);
    if (live(m)) return p ? `Penalties ${p[0]}–${p[1]}` : "";
    if (!done(m)) return "";
    if (p && (m.won === 0 || m.won === 1) && w) return `${esc(w.name)} won ${p[m.won]}–${p[1 - m.won]} on penalties`;
    return m.how === "aet" ? "After extra time" : "";
  }
  /* The left of a row: the kickoff time, then the minute while it is played, then how it ended. */
  const state = (m, tz) => (live(m) ? `<span class="live">${esc(m.clock || "Live")}</span>` : done(m) ? (m.how === "pens" ? "Pens" : m.how === "aet" ? "AET" : "FT") : m.note ? esc(m.note) : esc(timeLabel(m.date, tz)));

  /* ── Where the tournament stands ── */
  /* Before the opening match, `days` counts calendar days in the reader's time zone: 0 is today, 1 is tomorrow. */
  function phase(d, now, tz) {
    const all = d.matches || [], ms = all.map(m => Date.parse(m.date)).filter(x => !isNaN(x)).sort((a, b) => a - b), t = +now, last = all.find(m => m.stage === "final");
    if (!ms.length) return { state: "before", days: null };
    if (last && done(last)) return { state: "after", days: 0 };
    if (t < ms[0]) return { state: "before", days: Math.round((Date.parse(dayKey(ms[0], tz) + "T00:00:00Z") - Date.parse(dayKey(t, tz) + "T00:00:00Z")) / 864e5) };
    if (t < ms[ms.length - 1] + 4 * 36e5 || all.some(live)) return { state: "during", days: 0 };
    return { state: "after", days: 0 };
  }
  /* How closely the page should watch the feed: "off" outside the tournament, "live" while a match is being
     played or is about to start, "idle" between matches. */
  function watch(d, now) {
    const all = (d && d.matches) || [], t = +now, ks = all.map(m => Date.parse(m.date)).filter(x => !isNaN(x));
    if (!ks.length || all.every(m => done(m) || m.note) || t < Math.min(...ks) - 6 * 36e5 || t > Math.max(...ks) + 30 * 36e5) return "off";
    return all.some(m => live(m) || (!done(m) && !m.note && t > Date.parse(m.date) - 10 * 6e4 && t < Date.parse(m.date) + 4 * 36e5)) ? "live" : "idle";
  }

  /* The matches of each day, in the reader's time zone: [{ key, label, matches }]. */
  function byDay(matches, tz) {
    const out = [];
    for (const m of matches) {
      const key = dayKey(m.date, tz);
      if (!out.length || out[out.length - 1].key !== key) out.push({ key, label: dayLabel(m.date, tz), matches: [] });
      out[out.length - 1].matches.push(m);
    }
    return out;
  }

  /* The knockout rounds as a tree, from the final back to the round of 16: { final: { m, kids: [...] }, third }. */
  function tree(d) {
    const ix = index(d);
    const node = m => ({ m, kids: (m.slots || []).map(s => /^W(\d+)$/.exec(s || "")).filter(Boolean).map(x => ix.byNo.get(+x[1])).filter(Boolean).map(node) });
    const final = (d.matches || []).find(m => m.stage === "final"), third = (d.matches || []).find(m => m.stage === "third");
    return { final: final ? node(final) : null, third: third || null };
  }

  /* Where a team goes after its group: the round-of-16 match for the group's winner, and for its runner-up. */
  function pathOf(d, team) {
    if (!team) return null;
    const find = slot => { const m = (d.matches || []).find(x => x.stage === "r16" && (x.slots || []).includes(slot)); return m ? { m, against: m.slots.find(s => s !== slot) } : null; };
    return { first: find("1" + team.group), second: find("2" + team.group) };
  }

  /* ── Sections ── */
  /* The channels, when every match is on the same ones: said once above the list, not on each row. */
  const tvKey = m => (m.tv || []).join("|");
  const sameTv = ms => (ms.length && ms.every(m => tvKey(m) === tvKey(ms[0])) ? ms[0].tv || [] : null);

  /* A finished or running match's goals and anyone sent off (with the attendance), folded under its row; a match
     with neither has no fold.
     (data-k names a fold, so the page can leave it open when it redraws a section with newer scores.) */
  function more(m, d, ix) {
    if (!started(m)) return "";
    const ev = (Array.isArray(m.ev) ? m.ev : []).filter(Array.isArray), name = i => { const t = ix.teams.get(i ? m.away : m.home); return t ? t.name : i ? "Away" : "Home"; };
    const goals = i => ev.filter(e => e[1] === i && isGoal(e)).map(e => `${esc(e[3] || "Goal")} ${esc(e[0])}${e[2] === "p" ? " (pen)" : e[2] === "o" ? " (own goal)" : ""}`);
    const off = ev.filter(e => e[2] === "r").map(e => `${esc(e[3] || "A player")} (${esc(name(e[1]))}) ${esc(e[0])}`);
    const lines = [0, 1].map(i => (goals(i).length ? `<div><b>${esc(name(i))}:</b> ${goals(i).join(", ")}</div>` : "")).join("")
      + (off.length ? `<div><b>Sent off:</b> ${off.join(", ")}</div>` : "");
    return lines ? `<details class="mx" data-k="x${esc(m.id)}"><summary>${ev.some(isGoal) ? "Goals" : "Details"}</summary><div class="mxb">${lines}${done(m) && whole(m.att) ? `<div>Attendance ${whole(m.att).toLocaleString("en-US")}</div>` : ""}</div></details>` : "";
  }

  /* One match as a row: when (or the score's state), the two sides, and a line saying what and where it is.
     o.me: the followed team's id (its rows stand out); o.lead: text above the time (a date);
     o.place: name the stadium, not the stage; o.tv: add the channels to the line (before kickoff only);
     o.more: fold the goals under the row. */
  function row(m, d, ix, tz, o) {
    o = o || {};
    const what = m.stage === "group" ? "Group " + esc(m.group) : [roundName(m.stage), m.no ? "match " + int(m.no) : ""].filter(Boolean).join(" &middot; ");
    const where = (o.place ? [esc(ix.city(m)), esc(ix.stadium(m))] : [what, esc(ix.city(m))]).concat(o.tv && !started(m) ? (m.tv || []).map(esc) : []).concat([outcome(m, ix)]).filter(Boolean).join(" &middot; ");
    return `<div class="m${hasTeam(m, o.me) ? " me" : ""}${o.lead ? " lead" : ""}"><div class="md">${o.lead ? esc(o.lead) + "<small>" + state(m, tz) + "</small>" : state(m, tz)}</div>`
      + `<div class="mt">${pair(m, d, ix, o.me)}<div class="mw">${where}</div>${o.more ? more(m, d, ix) : ""}</div></div>`;
  }

  function head(d, now, tz) {
    const p = phase(d, now, tz), all = d.matches || [], first = all[0], ix = index(d);
    const kicker = `<div class="kicker">${esc(d.host)} &middot; ${esc(span(d.start, d.end))}</div>`;
    if (p.state === "before") {
      const line = p.days > 1 ? `<b>${p.days}</b> days to the opening match` : p.days === 1 ? "The opening match is <b>tomorrow</b>" : p.days === 0 ? "The opening match is <b>today</b>" : "The schedule is on its way";
      const open = first ? `<div class="cnote">${pair(first, d, ix)} &middot; ${esc(dayLabel(first.date, tz))}, ${esc(timeLabel(first.date, tz))}&nbsp;${esc(zoneLabel(first.date, tz))} &middot; ${esc(ix.city(first))}</div>` : "";
      return `<div class="card cd">${kicker}<div class="cdn">${line}</div>${open}</div>`;
    }
    if (p.state === "after") {
      const f = all.find(m => m.stage === "final"), th = all.find(m => m.stage === "third"), who = m => (m && done(m) && (m.won === 0 || m.won === 1) ? ix.teams.get(m.won ? m.away : m.home) : null);
      const champ = who(f), third = who(th);
      return `<div class="card cd">${kicker}<div class="cdn">${champ ? `World champions: <b>${esc(champ.name)}</b>` : "The tournament is <b>over</b>"}</div>`
        + (champ ? row(f, d, ix, tz, { lead: dayLabel(f.date, tz) }) : "") + (third ? `<div class="cnote after">Third place: ${esc(third.name)}</div>` : "") + `</div>`;
    }
    /* During: what is being played, else today's matches, else the next day that has any. */
    const today = dayKey(now, tz), on = all.filter(live), mine = all.filter(m => dayKey(m.date, tz) === today && !on.includes(m));
    const next = all.find(m => !started(m) && !m.note && Date.parse(m.date) > +now), later = next ? all.filter(m => dayKey(m.date, tz) === dayKey(next.date, tz)) : [];
    const show = on.length || mine.length ? on.concat(mine) : later;
    const line = on.length ? "<b>Live</b> now" : mine.length ? "<b>Today</b>" : next ? `Next: <b>${esc(dayLabel(next.date, tz))}</b>` : "The tournament is <b>under way</b>";
    return `<div class="card cd">${kicker}<div class="cdn">${line}</div>${show.map(m => row(m, d, ix, tz, {})).join("")}</div>`;
  }

  /* A group's table as markup. W, D and L are left out where the table is narrow (the page's stylesheet hides .x). */
  function tableHtml(d, ix, T, me) {
    const cut = d.through || 2, G = (d.groups || []).find(g => g.name === T.name) || {};
    const rows = T.rows.map((r, i) => {
      const t = ix.teams.get(r.id); if (!t) return "";
      const cls = [me && me.id === r.id ? "me" : "", T.complete && i < cut ? "in" : "", i === cut - 1 ? "cut" : ""].filter(Boolean).join(" ");
      return `<tr${cls ? ` class="${cls}"` : ""}><td class="ps">${i + 1}</td><th scope="row">${teamHtml(t)}</th><td>${r.p}</td><td class="x">${r.w}</td><td class="x">${r.d}</td><td class="x">${r.l}</td><td>${r.gd > 0 ? "+" : ""}${r.gd}</td><td class="pt">${r.pts}</td></tr>`;
    }).join("") + (G.open || []).map(s => `<tr class="open"><td class="ps"></td><th scope="row"><span class="tm slot">${esc(slotText(s, d))}</span></th><td colspan="6"></td></tr>`).join("");
    return `<div class="tw"><table class="tbl"><thead><tr><th class="ps"></th><th scope="col" class="tn">Team</th><th scope="col" title="Played">P</th><th scope="col" class="x" title="Won">W</th><th scope="col" class="x" title="Drawn">D</th><th scope="col" class="x" title="Lost">L</th><th scope="col" title="Goal difference">GD</th><th scope="col" title="Points">Pts</th></tr></thead><tbody>${rows}</tbody></table></div>`
      + (T.played === T.of ? tieNotes(T, ix, d.tiebreak) : []).map(n => `<div class="gn">${n}</div>`).join("");     // only once every match of the group has at least started: before that the order means little
  }
  const tableState = T => (T.live ? `<span class="live">Live</span>` : T.complete ? "Final" : T.played ? `${T.played} of ${T.of} played` : "");
  const RULES = { h2h: "Teams level on points are separated by the results between them, then by goal difference, goals scored, fair-play record and FIFA ranking.", overall: "Teams level on points are separated by goal difference, then goals scored, then the results between them." };

  /* The followed team: its group (the table, once a ball has been kicked), its matches, and where it stands or is headed. */
  function focusCard(d, abbr, tz) {
    const t = focusTeam(d, abbr); if (!t) return "";
    const ix = index(d), G = (d.groups || []).find(g => g.name === t.group), mine = (d.matches || []).filter(m => hasTeam(m, t.id)).sort((a, b) => Date.parse(a.date) - Date.parse(b.date));
    const inGroup = mine.filter(m => m.stage === "group"), ko = mine.filter(m => m.stage !== "group"), begun = (d.matches || []).some(started);
    const others = G ? G.teams.filter(id => id !== t.id).map(id => (ix.teams.get(id) || {}).name).concat((G.open || []).map(s => slotText(s, d))) : [];
    const T = begun && G ? table(d, G.name) : null, pos = T ? T.rows.findIndex(r => r.id === t.id) : -1, cut = d.through || 2, lines = [];
    if (T && T.complete) {
      const last = ko[ko.length - 1], lost = last && done(last) && (last.won === 0 || last.won === 1) && (last.won ? last.away : last.home) !== t.id, won = last && done(last) && !lost && (last.won === 0 || last.won === 1);
      const rival = last ? ix.teams.get(last.home === t.id ? last.away : last.home) : null, how = last && last.how === "pens" ? " on penalties" : last && last.how === "aet" ? " after extra time" : "";
      if (pos >= cut) lines.push(`<b>Out:</b> finished ${["first", "second", "third", "fourth"][pos] || "lower"} in Group ${esc(t.group)}.`);
      else {
        lines.push(`<b>Through</b> as ${pos === 0 ? "winner" : "runner-up"} of Group ${esc(t.group)}.`);
        if (won && last.stage === "final") lines.push(`<b>World champions.</b>`);
        else if (lost && last.stage === "final") lines.push(`<b>Runners-up:</b> lost the final${rival ? " to " + esc(rival.name) : ""}${how}.`);
        else if (last && done(last) && last.stage === "third") lines.push(`<b>Finished ${won ? "third" : "fourth"}.</b>`);
        else if (lost) lines.push(`<b>Out</b> in the ${roundName(last.stage).toLowerCase() || "knockout rounds"}: lost${rival ? " to " + esc(rival.name) : ""}${how}.`);
      }
    } else {
      const p = pathOf(d, t), go = (x, what) => (x ? `<b>${what}:</b> round of 16 on ${esc(dayLabel(x.m.date, tz))} in ${esc(ix.city(x.m))}, against ${esc(slotText(x.against, d))}.` : "");
      if (p) lines.push(go(p.first, "Win the group"), go(p.second, "Finish second"));
    }
    const li = lines.filter(Boolean).map(x => `<li>${x}</li>`).join("");
    return `<div class="card"><div class="ctitle">${teamHtml(t)} &middot; Group ${esc(t.group)}${T && tableState(T) ? ` <span class="gs">${tableState(T)}</span>` : ""}</div>`
      + (T ? tableHtml(d, ix, T, t) : `<div class="cnote">With ${esc(list(others))}. The top ${cut === 2 ? "two" : esc(cut)} go through.</div>`)
      + inGroup.map(m => row(m, d, ix, tz, { me: t.id, lead: dayLabel(m.date, tz), place: true, tv: true, more: true })).join("")
      + ko.map(m => row(m, d, ix, tz, { me: t.id, lead: dayLabel(m.date, tz), tv: true, more: true })).join("")
      + (li ? `<ul class="path">${li}</ul>` : "") + `</div>`;
  }

  /* The groups: who is in each before a ball is kicked, the tables from then on. */
  function groups(d, abbr) {
    const ix = index(d), me = focusTeam(d, abbr);
    if ((d.matches || []).some(started)) {
      return `<div class="grps tb">` + (d.groups || []).map(g => { const T = table(d, g.name); return T ? `<div class="grp"><div class="gh">Group ${esc(g.name)} <span class="gs">${tableState(T)}</span></div>${tableHtml(d, ix, T, me)}</div>` : ""; }).join("") + `</div>`
        + `<div class="cnote rules">${RULES[d.tiebreak === "overall" ? "overall" : "h2h"]} The top ${(d.through || 2) === 2 ? "two" : esc(d.through)} of each group go through.</div>`;
    }
    return `<div class="grps">` + (d.groups || []).map(g => `<div class="grp"><div class="gh">Group ${esc(g.name)}</div>`
      + (g.teams || []).map(id => { const t = ix.teams.get(id); return t ? `<div class="gt${me && me.id === id ? " me" : ""}">${teamHtml(t)}</div>` : ""; }).join("")
      + (g.open || []).map(s => { const o = (d.open || []).find(k => k.slot === s); return `<div class="gt open"><span class="tm slot">${esc(slotText(s, d))}</span>${o && o.on ? `<small>play-off, ${esc(fmt({ month: "short", day: "numeric" }, "UTC").format(new Date(o.on + "T12:00:00Z")))}</small>` : ""}</div>`; }).join("")
      + `</div>`).join("") + `</div>`;
  }
  function groupsLine(d) {
    const n = (d.groups || []).length, o = (d.open || []).length, gm = (d.matches || []).filter(m => m.stage === "group"), p = gm.filter(done).length;
    if (gm.some(started)) return p === gm.length ? "The group stage is over" : `${p} of ${gm.length} group matches played`;
    return `${n} groups of four` + (o ? ` &middot; ${o} ${o === 1 ? "place" : "places"} still to be won` : "");
  }

  /* The whole schedule, a day at a time, in two parts: the group stage and the knockout rounds. */
  function schedule(d, abbr, tz) {
    const ix = index(d), me = focusTeam(d, abbr), id = me && me.id, all = d.matches || [], ahead = all.filter(m => !started(m)), tv = sameTv(ahead);
    const part = (title, ms) => !ms.length ? "" : `<details class="fold" data-k="${ms[0].stage === "group" ? "group" : "ko"}"><summary>${title} <span class="n">${ms.length} matches &middot; ${esc(dayLabel(ms[0].date, tz).replace(/^\w+, /, ""))} – ${esc(dayLabel(ms[ms.length - 1].date, tz).replace(/^\w+, /, ""))}</span></summary>`
      + byDay(ms, tz).map(day => `<div class="dayh">${esc(day.label)}</div>` + day.matches.map(m => row(m, d, ix, tz, { me: id, tv: !tv, more: true })).join("")).join("") + `</details>`;
    const z = all.length ? zoneLabel(all[0].date, tz) : "";
    return `<div class="cnote">${ahead.length ? "Kickoff times are" : "Days are"} in your time zone${z ? " (" + esc(z) + ")" : ""}.${tv && tv.length ? " In the United States every match is on " + tv.map(esc).join(", ") + "." : ""}</div>` + part("Group stage", all.filter(m => m.stage === "group")) + part("Knockout rounds", all.filter(m => m.stage !== "group"));
  }
  function scheduleLine(d, tz) {
    const a = d.matches || [], p = a.filter(done).length; if (!a.length) return "";
    if (p === a.length) return `All ${a.length} matches played`;
    return `${a.length} matches &middot; ` + (p ? `${p} played` : `${esc(dayLabel(a[0].date, tz).replace(/^\w+, /, ""))} to ${esc(dayLabel(a[a.length - 1].date, tz).replace(/^\w+, /, ""))}`);
  }

  /* The knockout rounds as a tree: the final at the top, each match above the two that feed it. */
  function bracket(d, abbr, tz) {
    const ix = index(d), me = focusTeam(d, abbr), T = tree(d);
    const placed = !!me && (d.matches || []).some(m => m.stage === "r16" && hasTeam(m, me.id));
    /* "USA if first in Group H": only on a round-of-16 match that has no team yet. Once the group is settled the
       match has its teams (Cup.filled), so the tag goes whether the followed team went through or not. */
    const tag = m => { if (!me || placed || m.stage !== "r16" || !m.slots || m.home || m.away) return ""; const i = m.slots.indexOf("1" + me.group), j = m.slots.indexOf("2" + me.group);
      return i >= 0 || j >= 0 ? `<span class="chip you">${esc(me.abbr)} if ${i >= 0 ? "first" : "second"} in Group ${esc(me.group)}</span>` : ""; };
    const sides = m => (m.home || m.away || m.stage === "r16") ? `<div class="bt">${pair(m, d, ix, me && me.id)} ${tag(m)}</div>` : "";
    const when = m => (live(m) ? `<span class="live">${esc(m.clock || "Live")}</span>` : done(m) ? esc(dayLabel(m.date, tz)) : `${esc(dayLabel(m.date, tz))}, ${esc(timeLabel(m.date, tz))}`);
    const box = m => `<div class="bm${hasTeam(m, me && me.id) ? " me" : ""}"><div class="bw"><b>${roundName(m.stage)}</b> &middot; ${when(m)} &middot; ${esc(ix.city(m))}</div>${sides(m)}${outcome(m, ix) ? `<div class="bo">${outcome(m, ix)}</div>` : ""}</div>`;
    const draw = n => box(n.m) + (n.kids.length ? `<div class="bk">${n.kids.map(draw).join("")}</div>` : "");
    return (T.final ? `<div class="bkt">${draw(T.final)}</div>` : "") + (T.third ? `<div class="bkt third">${box(T.third)}</div>` : "");
  }
  function bracketLine(d, tz) {
    const ix = index(d), f = (d.matches || []).find(m => m.stage === "final"); if (!f) return "";
    const h = ix.teams.get(f.home), a = ix.teams.get(f.away);
    if (done(f) && h && a) return `Final: ${esc(h.name)} ${int(f.score[0])}–${int(f.score[1])} ${esc(a.name)}`;
    return `Final on ${esc(dayLabel(f.date, tz))} in ${esc(ix.city(f))}`;
  }

  /* ── Scorers ──
     Everyone who has scored, most goals first: [{ name, team, goals, pens }]. An own goal belongs to nobody's count,
     and a shoot-out's kicks are not goals. Players level on goals are in alphabetical order: FIFA parts them by
     assists and then minutes played, which this feed does not carry. */
  function scorerList(d) {
    const by = new Map();
    for (const m of (d && d.matches) || []) {
      if (!started(m)) continue;
      for (const e of Array.isArray(m.ev) ? m.ev : []) {
        if (!Array.isArray(e) || (e[2] !== "g" && e[2] !== "p") || !e[3] || (e[1] !== 0 && e[1] !== 1)) continue;
        const team = e[1] ? m.away : m.home, k = team + "|" + e[3], x = by.get(k) || { name: String(e[3]), team, goals: 0, pens: 0 };
        x.goals++; if (e[2] === "p") x.pens++; by.set(k, x);
      }
    }
    return [...by.values()].sort((a, b) => b.goals - a.goals || a.name.localeCompare(b.name));
  }
  /* The leading scorers: the first ten and anyone level with the tenth, unless that is a crowd (more than twenty),
     in which case only those above it are listed and the crowd is counted. Then the followed team's own scorers,
     and the tournament's goals in all. Nothing until a goal has been scored. */
  function scorers(d, abbr) {
    const all = scorerList(d); if (!all.length) return "";
    const ix = index(d), me = focusTeam(d, abbr), floor = all[Math.min(all.length, 10) - 1].goals, top = all.filter(x => x.goals >= floor);
    const shown = top.length > 20 ? all.filter(x => x.goals > floor) : top, crowd = top.length > 20 ? top.length - shown.length : 0;
    const one = x => { const t = ix.teams.get(x.team); return `<div class="sr${me && x.team === me.id ? " me" : ""}"><span class="sp">${esc(x.name)}<small>${t ? logo(t) + esc(t.name) : ""}${x.pens ? ` &middot; ${x.pens} ${x.pens === 1 ? "penalty" : "penalties"}` : ""}</small></span><b class="sg">${x.goals}</b></div>`; };
    const mine = me ? all.filter(x => x.team === me.id) : [], played = (d.matches || []).filter(started), goals = played.reduce((n, m) => n + int(m.score[0]) + int(m.score[1]), 0);
    const own = played.reduce((n, m) => n + (Array.isArray(m.ev) ? m.ev : []).filter(e => Array.isArray(e) && e[2] === "o").length, 0);
    return shown.map(one).join("")
      + (crowd ? `<div class="cnote after">${shown.length ? "and " : ""}${crowd} players on ${floor} ${floor === 1 ? "goal" : "goals"}${shown.length ? "" : " each"}.</div>` : "")
      + (mine.length ? `<div class="cnote after"><b>${esc(me.name)}:</b> ${mine.map(x => `${esc(x.name)} ${x.goals}`).join(", ")}</div>` : "")
      + `<div class="cnote after">${goals} ${goals === 1 ? "goal" : "goals"} in ${played.length} ${played.length === 1 ? "match" : "matches"}${own === 1 ? ", 1 of them an own goal" : own ? `, ${own} of them own goals` : ""}. Players level on goals are listed in alphabetical order.</div>`;
  }
  function scorersLine(d) {
    const all = scorerList(d); if (!all.length) return "";
    const ix = index(d), lead = all.filter(x => x.goals === all[0].goals), n = all[0].goals, team = x => { const t = ix.teams.get(x.team); return t ? " (" + esc(t.name) + ")" : ""; };
    return lead.length === 1 ? `${esc(lead[0].name)}${team(lead[0])} &middot; ${n} ${n === 1 ? "goal" : "goals"}` : lead.length <= 3 ? `${esc(list(lead.map(x => x.name)))} &middot; ${n} ${n === 1 ? "goal" : "goals"} each` : `${lead.length} players on ${n} ${n === 1 ? "goal" : "goals"}`;
  }

  function stadiums(d, abbr) {
    const me = focusTeam(d, abbr), all = d.matches || [];
    return (d.venues || []).map(v => {
      const ms = all.filter(m => m.venue === v.id), BIG = { sf: "a semi-final", third: "the third-place match", final: "the final" };
      const big = [...new Set(ms.filter(m => BIG[m.stage]).map(m => BIG[m.stage]))];
      const mine = me ? ms.filter(m => hasTeam(m, me.id)).length : 0;
      const notes = [ms.length + (ms.length === 1 ? " match" : " matches")].concat(big.length ? [big.join(" and ")] : []).concat(mine ? [esc(me.abbr) + " " + (mine === 1 ? "once" : mine + " times")] : []);
      return `<div class="sd"><div class="sc">${esc(v.city)}</div><div class="sn">${esc(v.name)} &middot; ${notes.join(" &middot; ")}</div></div>`;
    }).join("");
  }
  const stadiumsLine = d => { const v = d.venues || []; return v.length ? `${v.length} ${v.length === 1 ? "stadium" : new Set(v.map(x => x.city)).size === v.length ? "cities" : "stadiums"}` : ""; };

  return { esc, ROUND, RES, sameTv, dayKey, dayLabel, timeLabel, zoneLabel, span, index, focusTeam, slotText, openTeam, result, apply, table, conduct, filled, asOf, phase, watch, byDay, tree, pathOf,
    head, row, focusCard, groups, groupsLine, schedule, scheduleLine, bracket, bracketLine, scorerList, scorers, scorersLine, stadiums, stadiumsLine };
})();

if (typeof module === "object" && module.exports) module.exports = Cup;
