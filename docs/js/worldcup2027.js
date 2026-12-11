/**
 * 2027 Women's World Cup predictions (Brazil, June 24 - July 25, 2027).
 *
 * Pre-tournament Monte Carlo from pure Elo. Three places go to the
 * February 2027 play-offs; until those are played, each play-off's Elo
 * favourite is shown as the projected qualifier.
 */

import { getTeamFlags, getGender, setGender } from './data.js';
import { el, flagImg } from './utils.js';
import { eloCell, pctCell, probCell, slugify } from './worldcup.js';

const BASE = document.querySelector('base')?.href
    || window.location.pathname.replace(/\/[^/]*$/, '/');

let data = null;
let flags = null;
let currentTab = 'overview';
let sortState = { key: 'default', asc: false };

export async function render(container) {
    // A women's tournament: team links must open the women's team pages.
    if (getGender() !== 'women') {
        setGender('women');
        document.querySelectorAll('.gender-btn').forEach(b => {
            b.classList.toggle('active', b.dataset.gender === 'women');
        });
        const archive = document.querySelector('[data-route="worldcup"]');
        if (archive) archive.style.display = 'none';  // men's archive link
    }
    container.innerHTML = '<div class="loading">Loading World Cup data...</div>';
    [flags, data] = await Promise.all([
        getTeamFlags(),
        fetch(`${BASE}data/women/worldcup2027.json`).then(r => r.json()),
    ]);
    renderView(container);
}

function fmtDate(iso) {
    const [y, m, d] = iso.split('-').map(Number);
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    return `${months[m - 1]} ${d}, ${y}`;
}

function projectedBadge(t) {
    if (!t.projected) return null;
    return el('span', {
        class: 'wc-proj-badge',
        text: 'proj.',
        title: `Projected: plays ${t.playoff_opponent} in the February 2027 play-off (${t.playoff_p}% to win)`,
    });
}

function renderView(container) {
    container.innerHTML = '';
    container.appendChild(el('div', { class: 'hero' }, [
        el('h1', { text: "2027 Women's World Cup Predictions" }),
        el('p', {
            class: 'hero-subtitle',
            text: `Brazil · June 24 – July 25, 2027 · ${data.n_sims.toLocaleString('en-US')} simulations · Elo ratings through ${fmtDate(data.ratings_through)}`,
        }),
    ]));
    container.appendChild(buildPlayoffNote());

    const tabs = el('div', { class: 'wc-tabs' });
    for (const [id, label] of [['overview', 'Overview'], ['groups', 'Groups']]) {
        tabs.appendChild(el('button', {
            class: `wc-tab ${id === currentTab ? 'active' : ''}`,
            text: label,
            'data-tab': id,
            onclick: () => {
                currentTab = id;
                tabs.querySelectorAll('.wc-tab').forEach(b => b.classList.toggle('active', b.dataset.tab === id));
                renderTab();
            },
        }));
    }
    container.appendChild(tabs);
    container.appendChild(el('div', { id: 'wc-tab-content' }));
    renderTab();
    container.appendChild(buildMethodNote());
}

function buildPlayoffNote() {
    const pending = data.playoffs.filter(p => p.status === 'projected');
    const note = el('div', { class: 'wc-archive-note wc-playoff-note' });
    if (!pending.length) {
        note.appendChild(el('span', { text: 'All 32 teams are confirmed.' }));
        return note;
    }
    note.appendChild(el('div', {
        text: `${32 - pending.length} of 32 teams have qualified. The last ${pending.length} places are decided in single-match play-offs in February 2027. Until then, the Elo favorite in each play-off is placed in its group as the projected qualifier (marked proj.). Percentages are each team’s chance to win its play-off.`,
    }));
    const list = el('div', { class: 'wc-playoff-list' });
    for (const p of pending) {
        const row = el('div', { class: 'wc-playoff-row' });
        row.appendChild(el('span', { class: 'wc-playoff-group', text: `Group ${p.group}` }));
        const tie = el('span', { class: 'wc-playoff-tie' });
        p.teams.forEach((team, k) => {
            if (k) tie.appendChild(el('span', { class: 'wc-playoff-vs', text: 'vs' }));
            const side = el('span', { class: `wc-playoff-team${team === p.winner ? ' wc-playoff-fav' : ''}` });
            const f = flagImg(flags[slugify(team)], team, 'sm');
            if (f) side.appendChild(f);
            side.appendChild(document.createTextNode(` ${team} ${p.p[k]}%`));
            tie.appendChild(side);
        });
        row.appendChild(tie);
        list.appendChild(row);
    }
    note.appendChild(list);
    return note;
}

function buildMethodNote() {
    return el('div', { class: 'wc-method-note', html:
        'Team strength is each team’s current Elo rating; no squad data is used. Each simulation draws every team’s rating with a standard deviation of 120 Elo points, samples match scores from a Poisson model fit on women’s internationals between World Cup-caliber teams, and plays the official bracket: the top two in each group reach the Round of 16. Brazil gets the +50 home advantage in every match. Knockout draws go to penalties, won with the Elo expected result. See <a href="#/methodology">Methodology</a>.',
    });
}

function renderTab() {
    const content = document.getElementById('wc-tab-content');
    if (!content) return;
    content.innerHTML = '';
    if (currentTab === 'overview') {
        content.appendChild(buildRankingsCard());
    } else {
        content.appendChild(el('p', {
            style: 'color:var(--text-tertiary);margin-bottom:20px;font-size:0.9rem',
            text: 'Click a group to see finishing-position probabilities and match-by-match predictions.',
        }));
        const grid = el('div', { class: 'wc-grid' });
        for (const g of Object.keys(data.groups).sort()) grid.appendChild(buildGroupCard(g, data.groups[g]));
        content.appendChild(grid);
    }
}

// ---------------------------------------------------------------- Overview

const COLUMNS = [
    { key: 'rank', label: '#', sortable: false },
    { key: 'team', label: 'Team', asc: true, get: t => t.team.toLowerCase() },
    { key: 'group', label: 'Grp', asc: true, get: t => t.group },
    { key: 'rating', label: 'Elo', asc: false, get: t => t.rating },
    { key: 'p_r16', label: 'R16', asc: false, get: t => t.p_r16 },
    { key: 'p_qf', label: 'QF', asc: false, get: t => t.p_qf },
    { key: 'p_sf', label: 'SF', asc: false, get: t => t.p_sf },
    { key: 'p_final', label: 'Final', asc: false, get: t => t.p_final },
    { key: 'p_winner', label: 'Win', asc: false, get: t => t.p_winner },
];

function allTeams() {
    const out = [];
    for (const [g, grp] of Object.entries(data.groups)) for (const t of grp.teams) out.push({ ...t, group: g });
    return out;
}

function sortTeams(teams) {
    if (sortState.key === 'default') {
        return [...teams].sort((a, b) =>
            b.p_winner - a.p_winner || b.p_final - a.p_final || b.p_sf - a.p_sf
            || b.p_qf - a.p_qf || b.p_r16 - a.p_r16 || b.rating - a.rating);
    }
    const col = COLUMNS.find(c => c.key === sortState.key);
    const dir = sortState.asc ? 1 : -1;
    return [...teams].sort((a, b) => {
        const va = col.get(a), vb = col.get(b);
        return va < vb ? -dir : va > vb ? dir : 0;
    });
}

function buildRankingsCard() {
    const card = el('div', { class: 'card' });
    card.appendChild(el('h2', { text: 'Tournament Odds' }));
    const wrap = el('div', { class: 'rankings-table-wrap' });
    wrap.appendChild(buildRankingsTable(wrap));
    card.appendChild(wrap);
    return card;
}

function buildRankingsTable(wrap) {
    const teams = allTeams();
    const elos = teams.map(t => t.rating);
    const minElo = Math.min(...elos), maxElo = Math.max(...elos);
    const table = el('table', { class: 'rankings-table' });

    const tr = el('tr');
    for (const col of COLUMNS) {
        const active = sortState.key === col.key;
        const arrow = active ? (sortState.asc ? ' ▲' : ' ▼') : '';
        const attrs = {
            class: `${['rank', 'team', 'group'].includes(col.key) ? '' : 'text-right'} ${active ? 'sort-active' : ''}`.trim(),
            html: `${col.label}<span class="sort-arrow">${arrow}</span>`,
        };
        if (col.sortable !== false) {
            attrs.style = 'cursor:pointer';
            attrs.onclick = () => {
                sortState = active ? { key: col.key, asc: !sortState.asc } : { key: col.key, asc: col.asc };
                wrap.innerHTML = '';
                wrap.appendChild(buildRankingsTable(wrap));
            };
        }
        tr.appendChild(el('th', attrs));
    }
    table.appendChild(el('thead', {}, [tr]));

    const tbody = el('tbody');
    sortTeams(teams).forEach((t, idx) => {
        const row = el('tr', { style: 'cursor:pointer', onclick: () => { window.location.hash = `#/team/${t.slug}`; } });
        row.appendChild(el('td', { class: idx < 3 ? 'rank-cell top3' : 'rank-cell', text: String(idx + 1) }));
        const teamTd = el('td', { class: 'team-cell' });
        const f = flagImg(flags[t.slug], t.team, 'sm');
        if (f) { teamTd.appendChild(f); teamTd.appendChild(document.createTextNode(' ')); }
        teamTd.appendChild(document.createTextNode(t.team));
        if (t.team === data.host) teamTd.appendChild(el('span', { class: 'wc-home-badge', text: 'Host' }));
        const pb = projectedBadge(t);
        if (pb) teamTd.appendChild(pb);
        row.appendChild(teamTd);
        row.appendChild(el('td', { text: t.group, style: 'color:var(--text-tertiary)' }));
        row.appendChild(eloCell(t.rating, minElo, maxElo));
        for (const k of ['p_r16', 'p_qf', 'p_sf', 'p_final', 'p_winner']) row.appendChild(pctCell(t[k], k === 'p_winner'));
        tbody.appendChild(row);
    });
    table.appendChild(tbody);
    return table;
}

// ---------------------------------------------------------------- Groups

function buildGroupCard(g, group) {
    const card = el('div', { class: 'wc-group-card', id: `group-${g}` });
    const header = el('div', { class: 'wc-group-header', style: 'cursor:pointer', onclick: () => toggleGroup(g) });
    header.appendChild(el('span', { text: `Group ${g}` }));
    const summary = el('span', { class: 'wc-group-summary' });
    for (const t of group.teams) {
        const f = flagImg(flags[t.slug], t.team, 'sm');
        if (f) { f.title = t.projected ? `${t.team} (projected)` : t.team; summary.appendChild(f); }
    }
    header.appendChild(summary);
    card.appendChild(header);

    const detail = el('div', { class: 'wc-group-detail', id: `detail-${g}`, style: 'display:none' });
    const table = el('table', { class: 'wc-group-table' });
    const hr = el('tr');
    for (const h of ['', 'Team', 'Elo', '1st', '2nd', '3rd', '4th', 'R16', 'QF']) hr.appendChild(el('th', { text: h }));
    table.appendChild(el('thead', {}, [hr]));
    const tbody = el('tbody');
    for (const t of group.teams) {
        const row = el('tr', { style: 'cursor:pointer', onclick: e => { e.stopPropagation(); window.location.hash = `#/team/${t.slug}`; } });
        const flagTd = el('td', { class: 'wc-flag-cell' });
        const f = flagImg(flags[t.slug], t.team, 'sm');
        if (f) flagTd.appendChild(f);
        row.appendChild(flagTd);
        const nameTd = el('td', { class: 'wc-team-name', text: t.team });
        const pb = projectedBadge(t);
        if (pb) nameTd.appendChild(pb);
        row.appendChild(nameTd);
        row.appendChild(el('td', { class: 'wc-rating', text: String(t.rating) }));
        row.appendChild(probCell(t.p_1st));
        row.appendChild(probCell(t.p_2nd));
        row.appendChild(probCell(t.p_3rd, true));
        row.appendChild(probCell(t.p_4th, true));
        row.appendChild(pctCell(t.p_r16));
        row.appendChild(pctCell(t.p_qf));
        tbody.appendChild(row);
    }
    table.appendChild(tbody);
    detail.appendChild(el('div', { style: 'overflow-x:auto' }, [table]));

    detail.appendChild(el('div', { class: 'wc-matches-title', text: 'Match Predictions', style: 'margin-top:16px' }));
    const projected = new Set(group.teams.filter(t => t.projected).map(t => t.team));
    for (const m of group.matches) {
        detail.appendChild(el('div', { class: 'wc-match-date', text: m.date }));
        const row = el('div', { class: 'wc-match-row' });

        const home = el('div', { class: 'wc-match-team wc-match-home' });
        const hf = flagImg(flags[slugify(m.home)], m.home, 'sm');
        if (hf) home.appendChild(hf);
        home.appendChild(document.createTextNode(` ${m.home}`));
        if (projected.has(m.home)) home.appendChild(el('span', { class: 'wc-proj-badge', text: 'proj.' }));
        if (!m.is_neutral) home.appendChild(el('span', { class: 'wc-home-badge', text: 'H' }));
        row.appendChild(home);

        const bar = el('div', { class: 'wc-prob-bar' });
        for (const [cls, p] of [['home', m.p_home], ['draw', m.p_draw], ['away', m.p_away]]) {
            bar.appendChild(el('div', {
                class: `wc-prob-segment wc-prob-${cls}`,
                style: `width:${p}%`,
                text: p >= 8 ? `${p}%` : '',
            }));
        }
        row.appendChild(bar);

        const away = el('div', { class: 'wc-match-team wc-match-away' });
        away.appendChild(document.createTextNode(`${m.away} `));
        if (projected.has(m.away)) away.appendChild(el('span', { class: 'wc-proj-badge', text: 'proj.' }));
        const af = flagImg(flags[slugify(m.away)], m.away, 'sm');
        if (af) away.appendChild(af);
        row.appendChild(away);
        detail.appendChild(row);
    }
    card.appendChild(detail);
    return card;
}

function toggleGroup(g) {
    const detail = document.getElementById(`detail-${g}`);
    if (!detail) return;
    const open = detail.style.display !== 'none';
    document.querySelectorAll('.wc-group-detail').forEach(d => { d.style.display = 'none'; });
    document.querySelectorAll('.wc-group-card').forEach(c => c.classList.remove('wc-expanded'));
    if (!open) {
        detail.style.display = 'block';
        document.getElementById(`group-${g}`)?.classList.add('wc-expanded');
    }
}
