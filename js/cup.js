/* The tournament page's logic (womens-world-cup.html): what an undecided side of a match is called, the
   schedule by day, the bracket as a tree, and the HTML of each section.

   Everything here is pure (no DOM, no network, no clock of its own), so it is tested in Node as well as
   loaded by the page. The page loads it as a plain script (one global, Cup); the tests use require().
   The data is data/cup/<edition>.json, written by scripts/build-cup.mjs: a side that is not a team yet is
   null, with a slot beside it in `slots`:
     A4   an open place in Group A, still to be won in a play-off
     1A   the winner of Group A        2B   the runner-up of Group B
     W49  the winner of match 49       L61  the loser of match 61 */
"use strict";

const Cup = (() => {
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const ROUND = { group: "Group stage", r16: "Round of 16", qf: "Quarter-final", sf: "Semi-final", third: "Third-place match", final: "Final" };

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

  /* ── Lookups ── */
  function index(d) {
    const teams = new Map((d.teams || []).map(t => [t.id, t])), venues = new Map((d.venues || []).map(v => [v.id, v]));
    const byNo = new Map((d.matches || []).filter(m => m.no).map(m => [m.no, m]));
    return { teams, venues, byNo, city: m => { const v = venues.get(m.venue); return v ? v.city : ""; }, stadium: m => { const v = venues.get(m.venue); return v ? v.name : ""; } };
  }
  const focusTeam = (d, abbr) => (d.teams || []).find(t => t.abbr === abbr) || null;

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
  const teamHtml = t => `<span class="tm">${logo(t)}${esc(t.name)}</span>`;
  function sideHtml(m, i, d, ix) {
    const t = ix.teams.get(i ? m.away : m.home);
    return t ? teamHtml(t) : `<span class="tm slot">${esc(slotText(m.slots && m.slots[i], d, true))}</span>`;
  }
  /* The two sides of a match. "v" and the second side stay together when the line has to break. */
  const pair = (m, d, ix) => `${sideHtml(m, 0, d, ix)} <span class="vs"><span class="v">v</span> ${sideHtml(m, 1, d, ix)}</span>`;
  const hasTeam = (m, id) => !!id && (m.home === id || m.away === id);

  /* ── Where the tournament stands ── */
  /* Before the opening match, `days` counts calendar days in the reader's time zone: 0 is today, 1 is tomorrow. */
  function phase(d, now, tz) {
    const ms = (d.matches || []).map(m => Date.parse(m.date)).filter(x => !isNaN(x)).sort((a, b) => a - b), t = +now;
    if (!ms.length) return { state: "before", days: null };
    if (t < ms[0]) return { state: "before", days: Math.round((Date.parse(dayKey(ms[0], tz) + "T00:00:00Z") - Date.parse(dayKey(t, tz) + "T00:00:00Z")) / 864e5) };
    if (t < ms[ms.length - 1] + 4 * 36e5) return { state: "during", days: 0 };
    return { state: "after", days: 0 };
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
  function head(d, now, tz) {
    const p = phase(d, now, tz), first = (d.matches || [])[0], ix = index(d);
    const line = p.state === "before" ? (p.days > 1 ? `<b>${p.days}</b> days to the opening match` : p.days === 1 ? "The opening match is <b>tomorrow</b>" : p.days === 0 ? "The opening match is <b>today</b>" : "The schedule is on its way")
      : p.state === "during" ? "The tournament is <b>under way</b>" : "The tournament is <b>over</b>";
    const open = first && p.state === "before" ? `<div class="cnote">${pair(first, d, ix)} &middot; ${esc(dayLabel(first.date, tz))}, ${esc(timeLabel(first.date, tz))}&nbsp;${esc(zoneLabel(first.date, tz))} &middot; ${esc(ix.city(first))}</div>` : "";
    return `<div class="card cd"><div class="kicker">${esc(d.host)} &middot; ${esc(span(d.start, d.end))}</div><div class="cdn">${line}</div>${open}</div>`;
  }

  /* The channels, when every match is on the same ones: said once above the list, not on each row. */
  const tvKey = m => (m.tv || []).join("|");
  const sameTv = ms => (ms.length && ms.every(m => tvKey(m) === tvKey(ms[0])) ? ms[0].tv || [] : null);

  /* One match as a row: when, the two sides, and a line saying what and where it is.
     o.me: the followed team's id (its rows stand out); o.lead: text above the time (a date);
     o.place: name the stadium, not the stage; o.tv: add the channels to the line. */
  function row(m, d, ix, tz, o) {
    o = o || {};
    const what = m.stage === "group" ? "Group " + esc(m.group) : ROUND[m.stage] + (m.no ? " &middot; match " + m.no : "");
    const where = (o.place ? [esc(ix.city(m)), esc(ix.stadium(m))] : [what, esc(ix.city(m))]).concat(o.tv ? (m.tv || []).map(esc) : []).filter(Boolean).join(" &middot; ");
    return `<div class="m${hasTeam(m, o.me) ? " me" : ""}${o.lead ? " lead" : ""}"><div class="md">${o.lead ? esc(o.lead) + "<small>" + esc(timeLabel(m.date, tz)) + "</small>" : esc(timeLabel(m.date, tz))}</div>`
      + `<div class="mt">${pair(m, d, ix)}<div class="mw">${where}</div></div></div>`;
  }

  /* The followed team's group, its three matches, and where each finish would send it. */
  function focusCard(d, abbr, tz) {
    const t = focusTeam(d, abbr); if (!t) return "";
    const ix = index(d), G = (d.groups || []).find(g => g.name === t.group), mine = (d.matches || []).filter(m => m.stage === "group" && hasTeam(m, t.id));
    const others = G ? G.teams.filter(id => id !== t.id).map(id => (ix.teams.get(id) || {}).name).concat(G.open.map(s => slotText(s, d))) : [];
    const list = others.length > 1 ? others.slice(0, -1).join(", ") + " and " + others[others.length - 1] : others.join("");
    const p = pathOf(d, t), go = (x, what) => x ? `<li><b>${what}:</b> round of 16 on ${esc(dayLabel(x.m.date, tz))} in ${esc(ix.city(x.m))}, against ${esc(slotText(x.against, d))}.</li>` : "";
    return `<div class="card"><div class="ctitle">${teamHtml(t)} &middot; Group ${esc(t.group)}</div>`
      + `<div class="cnote">With ${esc(list)}. The top ${d.through === 2 ? "two" : esc(d.through)} go through.</div>`
      + mine.map(m => row(m, d, ix, tz, { lead: dayLabel(m.date, tz), place: true, tv: true })).join("")
      + (p && (p.first || p.second) ? `<ul class="path">${go(p.first, "Win the group")}${go(p.second, "Finish second")}</ul>` : "")
      + `</div>`;
  }

  function groups(d, abbr) {
    const ix = index(d), me = focusTeam(d, abbr);
    return `<div class="grps">` + (d.groups || []).map(g => `<div class="grp"><div class="gh">Group ${esc(g.name)}</div>`
      + g.teams.map(id => { const t = ix.teams.get(id); return t ? `<div class="gt${me && me.id === id ? " me" : ""}">${teamHtml(t)}</div>` : ""; }).join("")
      + g.open.map(s => { const o = (d.open || []).find(k => k.slot === s); return `<div class="gt open"><span class="tm slot">${esc(slotText(s, d))}</span>${o && o.on ? `<small>play-off, ${esc(fmt({ month: "short", day: "numeric" }, "UTC").format(new Date(o.on + "T12:00:00Z")))}</small>` : ""}</div>`; }).join("")
      + `</div>`).join("") + `</div>`;
  }
  const groupsLine = d => { const n = (d.groups || []).length, o = (d.open || []).length; return `${n} groups of four` + (o ? ` &middot; ${o} ${o === 1 ? "place" : "places"} still to be won` : ""); };

  /* The whole schedule, a day at a time, in two parts: the group stage and the knockout rounds. */
  function schedule(d, abbr, tz) {
    const ix = index(d), me = focusTeam(d, abbr), id = me && me.id, all = d.matches || [], tv = sameTv(all);
    const part = (title, ms) => !ms.length ? "" : `<details class="fold"><summary>${title} <span class="n">${ms.length} matches &middot; ${esc(dayLabel(ms[0].date, tz).replace(/^\w+, /, ""))} – ${esc(dayLabel(ms[ms.length - 1].date, tz).replace(/^\w+, /, ""))}</span></summary>`
      + byDay(ms, tz).map(day => `<div class="dayh">${esc(day.label)}</div>` + day.matches.map(m => row(m, d, ix, tz, { me: id, tv: !tv })).join("")).join("") + `</details>`;
    const z = all.length ? zoneLabel(all[0].date, tz) : "";
    return `<div class="cnote">Kickoff times are in your time zone${z ? " (" + esc(z) + ")" : ""}.${tv && tv.length ? " In the United States every match is on " + tv.map(esc).join(", ") + "." : ""}</div>` + part("Group stage", all.filter(m => m.stage === "group")) + part("Knockout rounds", all.filter(m => m.stage !== "group"));
  }
  function scheduleLine(d, tz) { const a = d.matches || []; return a.length ? `${a.length} matches &middot; ${esc(dayLabel(a[0].date, tz).replace(/^\w+, /, ""))} to ${esc(dayLabel(a[a.length - 1].date, tz).replace(/^\w+, /, ""))}` : ""; }

  /* The knockout rounds as a tree: the final at the top, each match above the two that feed it. */
  function bracket(d, abbr, tz) {
    const ix = index(d), me = focusTeam(d, abbr), T = tree(d);
    const placed = !!me && (d.matches || []).some(m => m.stage === "r16" && hasTeam(m, me.id));
    const tag = m => { if (!me || placed || m.stage !== "r16" || !m.slots || m.home || m.away) return ""; const i = m.slots.indexOf("1" + me.group), j = m.slots.indexOf("2" + me.group);
      return i >= 0 || j >= 0 ? `<span class="chip you">${esc(me.abbr)} if ${i >= 0 ? "first" : "second"} in Group ${esc(me.group)}</span>` : ""; };
    const sides = m => (m.home || m.away || m.stage === "r16") ? `<div class="bt">${pair(m, d, ix)} ${tag(m)}</div>` : "";
    const box = m => `<div class="bm${hasTeam(m, me && me.id) ? " me" : ""}"><div class="bw"><b>${ROUND[m.stage]}</b> &middot; ${esc(dayLabel(m.date, tz))}, ${esc(timeLabel(m.date, tz))} &middot; ${esc(ix.city(m))}</div>${sides(m)}</div>`;
    const draw = n => box(n.m) + (n.kids.length ? `<div class="bk">${n.kids.map(draw).join("")}</div>` : "");
    return (T.final ? `<div class="bkt">${draw(T.final)}</div>` : "") + (T.third ? `<div class="bkt third">${box(T.third)}</div>` : "");
  }
  function bracketLine(d, tz) { const ix = index(d), f = (d.matches || []).find(m => m.stage === "final"); return f ? `Final on ${esc(dayLabel(f.date, tz))} in ${esc(ix.city(f))}` : ""; }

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
  const stadiumsLine = d => { const v = d.venues || []; return v.length ? `${v.length} cities` : ""; };

  return { esc, ROUND, sameTv, dayKey, dayLabel, timeLabel, zoneLabel, span, index, focusTeam, slotText, phase, byDay, tree, pathOf, head, row, focusCard, groups, groupsLine, schedule, scheduleLine, bracket, bracketLine, stadiums, stadiumsLine };
})();

if (typeof module === "object" && module.exports) module.exports = Cup;
