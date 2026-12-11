/**
 * Rankings table view — the home page.
 */

import { getRankings, getTeamFlags, getGender } from './data.js';
import { el, formatRating, formatChange, changeClass, flagImg } from './utils.js';
import { slugify } from './worldcup.js';

let currentSort = { key: 'rank', asc: true };
let allTeams = [];
let filteredTeams = [];
let flags = {};

export async function render(container) {
    const [data, flagsData] = await Promise.all([getRankings(), getTeamFlags()]);
    flags = flagsData;
    allTeams = data.teams;
    filteredTeams = [...allTeams];

    container.innerHTML = '';

    // Hero
    const hero = el('div', { class: 'hero' }, [
        el('h1', { text: `${getGender() === 'men' ? "Men's" : "Women's"} International Football Elo Ratings` }),
        el('p', { class: 'hero-subtitle', text: `Rankings as of ${data.last_updated}` }),
    ]);
    container.appendChild(hero);

    // 2027 Women's World Cup banner (shown under both genders)
    const banner = el('div', { class: 'wc-banner', id: 'wc-banner' });
    banner.appendChild(el('div', { class: 'loading', style: 'padding:30px', text: 'Loading World Cup favorites...' }));
    container.appendChild(banner);
    const nextMatches = el('div', { class: 'wc-next' });
    container.appendChild(nextMatches);
    buildWorldCupBanner(banner, nextMatches);

    // Stat cards
    const top = allTeams[0];
    const stats = el('div', { class: 'stat-cards' }, [
        statCard(top.team, '#1 Rated'),
        statCard(formatRating(top.rating), 'Top Rating'),
        statCard(allTeams.length.toString(), 'Teams Ranked'),
        statCard('11,000+', 'Matches'),
    ]);
    container.appendChild(stats);

    // Filter bar
    const filterBar = el('div', { class: 'filter-bar' }, [
        el('input', {
            class: 'search-input',
            type: 'text',
            placeholder: 'Search teams...',
            oninput: (e) => onSearch(e.target.value),
        }),
        createTopNSelect(),
    ]);
    container.appendChild(filterBar);

    // Table
    const tableWrap = el('div', { class: 'rankings-table-wrap' });
    tableWrap.appendChild(buildTable(filteredTeams));
    container.appendChild(tableWrap);

    // Footer update
    const footerEl = document.getElementById('footer-updated');
    if (footerEl) footerEl.textContent = `Last updated: ${data.last_updated}`;
}

async function buildWorldCupBanner(banner, nextMatches) {
    const BASE = document.querySelector('base')?.href
        || window.location.pathname.replace(/\/[^/]*$/, '/');
    let wcData;
    try {
        wcData = await fetch(`${BASE}data/women/worldcup2027.json`).then(r => r.json());
    } catch {
        banner.remove();
        nextMatches.remove();
        return;
    }
    buildNextMatches(nextMatches, wcData);

    // Top 5 title favorites
    const all = [];
    for (const grp of Object.values(wcData.groups)) all.push(...grp.teams);
    all.sort((a, b) => b.p_winner - a.p_winner);
    const top = all.slice(0, 5);

    // Days until kickoff (June 24, 2027)
    const kickoff = new Date(`${wcData.kickoff}T00:00:00Z`);
    const daysUntil = Math.max(0, Math.ceil((kickoff - new Date()) / (1000 * 60 * 60 * 24)));

    banner.innerHTML = '';

    const left = el('div', { class: 'wc-banner-left' });
    left.appendChild(el('div', { class: 'wc-banner-eyebrow', text: '✦ Featured' }));
    left.appendChild(el('h2', { class: 'wc-banner-title', text: "2027 Women's World Cup Predictions" }));
    left.appendChild(el('p', {
        class: 'wc-banner-sub',
        text: daysUntil > 0
            ? `${daysUntil} days until kickoff in Brazil · 10,000 Monte Carlo simulations`
            : 'Brazil 2027 · 10,000 Monte Carlo simulations',
    }));
    left.appendChild(el('a', {
        href: '#/worldcup2027',
        class: 'wc-cta-btn wc-banner-cta',
        text: 'See predictions →',
    }));

    const right = el('div', { class: 'wc-banner-right' });
    right.appendChild(el('div', { class: 'wc-banner-right-label', text: 'Title favorites' }));
    const favorites = el('div', { class: 'wc-banner-favorites' });
    for (const t of top) {
        const fav = el('a', { href: '#/worldcup2027', class: 'wc-banner-favorite' });
        const f = flagImg(flags[t.slug], t.team, 'sm');
        if (f) fav.appendChild(f);
        fav.appendChild(el('span', { class: 'wc-banner-fav-name', text: t.team }));
        fav.appendChild(el('span', { class: 'wc-banner-fav-pct', text: `${t.p_winner.toFixed(1)}%` }));
        favorites.appendChild(fav);
    }
    right.appendChild(favorites);

    banner.appendChild(left);
    banner.appendChild(right);
}

// The next six World Cup matches from today, with W/D/L bars.
function buildNextMatches(wrap, wcData) {
    const today = new Date().toISOString().slice(0, 10);
    const projected = new Set();
    const matches = [];
    for (const grp of Object.values(wcData.groups)) {
        for (const t of grp.teams) if (t.projected) projected.add(t.team);
        matches.push(...grp.matches);
    }
    // Stable sort keeps group order within a day, which follows FIFA's match numbers.
    const upcoming = matches.filter(m => m.iso >= today)
        .sort((a, b) => a.iso.localeCompare(b.iso))
        .slice(0, 6);
    if (!upcoming.length) { wrap.remove(); return; }

    const head = el('div', { class: 'wc-next-head' });
    head.appendChild(el('span', { class: 'wc-next-title', text: upcoming[0].iso === matches.map(m => m.iso).sort()[0] ? 'Opening matches' : 'Next matches' }));
    head.appendChild(el('a', { href: '#/worldcup2027', class: 'wc-next-all', text: 'All 48 group matches →' }));
    wrap.appendChild(head);

    const grid = el('div', { class: 'wc-next-grid' });
    for (const m of upcoming) {
        const item = el('div', { class: 'wc-next-match' });
        item.appendChild(el('div', { class: 'wc-match-date', text: m.date }));
        const row = el('div', { class: 'wc-match-row' });

        const home = el('div', { class: 'wc-match-team wc-match-home' });
        const hf = flagImg(flags[slugify(m.home)], m.home, 'sm');
        if (hf) home.appendChild(hf);
        home.appendChild(document.createTextNode(` ${m.home}`));
        if (projected.has(m.home)) home.appendChild(el('span', { class: 'wc-proj-badge', text: 'proj.', title: 'Projected play-off winner' }));
        if (!m.is_neutral) home.appendChild(el('span', { class: 'wc-home-badge', text: 'H' }));
        row.appendChild(home);

        const bar = el('div', { class: 'wc-prob-bar' });
        for (const [cls, p] of [['home', m.p_home], ['draw', m.p_draw], ['away', m.p_away]]) {
            bar.appendChild(el('div', {
                class: `wc-prob-segment wc-prob-${cls}`,
                style: `width:${p}%`,
                text: p >= 13 ? `${p}%` : '',  // narrow bars: label wide segments only
            }));
        }
        row.appendChild(bar);

        const away = el('div', { class: 'wc-match-team wc-match-away' });
        away.appendChild(document.createTextNode(`${m.away} `));
        if (projected.has(m.away)) away.appendChild(el('span', { class: 'wc-proj-badge', text: 'proj.', title: 'Projected play-off winner' }));
        const af = flagImg(flags[slugify(m.away)], m.away, 'sm');
        if (af) away.appendChild(af);
        row.appendChild(away);

        item.appendChild(row);
        grid.appendChild(item);
    }
    wrap.appendChild(grid);
}

function statCard(value, label) {
    return el('div', { class: 'stat-card' }, [
        el('div', { class: 'stat-value', text: value }),
        el('div', { class: 'stat-label', text: label }),
    ]);
}

function createTopNSelect() {
    const select = el('select', { class: 'filter-select', onchange: (e) => onTopN(e.target.value) });
    for (const n of [20, 50, 100, 'All']) {
        const opt = el('option', { value: n.toString(), text: `Top ${n}` });
        if (n === 50) opt.selected = true;
        select.appendChild(opt);
    }
    return select;
}

let topN = 50;
let searchQuery = '';

function onSearch(query) {
    searchQuery = query.toLowerCase();
    applyFilters();
}

function onTopN(val) {
    topN = val === 'All' ? Infinity : parseInt(val);
    applyFilters();
}

function applyFilters() {
    filteredTeams = allTeams.filter(t =>
        t.team.toLowerCase().includes(searchQuery)
    ).slice(0, topN);
    rerenderTable();
}

function rerenderTable() {
    const wrap = document.querySelector('.rankings-table-wrap');
    if (!wrap) return;
    wrap.innerHTML = '';
    wrap.appendChild(buildTable(filteredTeams));
}

function buildTable(teams) {
    const sorted = sortTeams(teams);

    const table = el('table', { class: 'rankings-table' });

    // Header
    const thead = el('thead');
    const headerRow = el('tr');
    const columns = [
        { key: 'rank', label: '#', class: '' },
        { key: 'team', label: 'Team', class: '' },
        { key: 'rating', label: 'Rating', class: 'text-right' },
        { key: 'rating_change', label: 'Change', class: 'text-right' },
        { key: 'peak_rating', label: 'Peak', class: 'text-right' },
        { key: 'matches_played', label: 'Matches', class: 'text-right' },
    ];

    for (const col of columns) {
        const isActive = currentSort.key === col.key;
        const arrow = isActive ? (currentSort.asc ? ' \u25B2' : ' \u25BC') : '';
        const th = el('th', {
            class: `${col.class} ${isActive ? 'sort-active' : ''}`,
            html: `${col.label}<span class="sort-arrow">${arrow}</span>`,
            onclick: () => {
                if (currentSort.key === col.key) {
                    currentSort.asc = !currentSort.asc;
                } else {
                    currentSort = { key: col.key, asc: col.key === 'rank' || col.key === 'team' };
                }
                rerenderTable();
            },
        });
        headerRow.appendChild(th);
    }
    thead.appendChild(headerRow);
    table.appendChild(thead);

    // Body
    const tbody = el('tbody');
    for (const t of sorted) {
        const tr = el('tr', {
            onclick: () => { window.location.hash = `#/team/${t.slug}`; },
        });

        const rankClass = t.rank <= 3 ? 'rank-cell top3' : 'rank-cell';
        tr.appendChild(el('td', { class: rankClass, text: t.rank.toString() }));
        const teamTd = el('td', { class: 'team-cell' });
        const flag = flagImg(flags[t.slug], t.team, 'sm');
        if (flag) { teamTd.appendChild(flag); teamTd.appendChild(document.createTextNode(' ')); }
        teamTd.appendChild(document.createTextNode(t.team));
        tr.appendChild(teamTd);
        tr.appendChild(el('td', { class: 'rating-cell text-right', text: formatRating(t.rating) }));

        const chg = el('td', {
            class: `change-cell text-right ${changeClass(t.rating_change)}`,
            text: formatChange(t.rating_change),
        });
        tr.appendChild(chg);

        tr.appendChild(el('td', { class: 'text-right', text: formatRating(t.peak_rating) }));
        tr.appendChild(el('td', { class: 'text-right', text: t.matches_played.toString() }));

        tbody.appendChild(tr);
    }
    table.appendChild(tbody);
    return table;
}

function sortTeams(teams) {
    const { key, asc } = currentSort;
    return [...teams].sort((a, b) => {
        let va = a[key], vb = b[key];
        if (typeof va === 'string') va = va.toLowerCase();
        if (typeof vb === 'string') vb = vb.toLowerCase();
        if (va < vb) return asc ? -1 : 1;
        if (va > vb) return asc ? 1 : -1;
        return 0;
    });
}
