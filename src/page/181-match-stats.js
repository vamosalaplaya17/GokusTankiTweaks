// Per-account, per-category. Only finished games with a personal score line.
function historyStats(entries) {
  const games = [];
  const maps = new Map(), modes = new Map(), mates = new Map();
  const group = (map, key, game) => {
    if (!key) return;
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(game);
  };
  for (const e of entries) {
    if (!['win', 'draw', 'loss', 'dm', 'done'].includes(e.result) || !Array.isArray(e.players)) continue;
    const me = e.players.find(p => p?.me);
    if (me) games.push({ e, me });
  }
  games.sort((a, b) => b.e.start - a.e.start);
  const records = {};
  for (const g of games) {
    const { e, me } = g;
    group(maps, e.map, g); group(modes, e.mode, g);
    if (me.team === 'TEAM_A' || me.team === 'TEAM_B') {
      for (const p of e.players) if (p && !p.me && p.team === me.team && p.name) group(mates, p.name, g);
    }
    for (const [label, v] of [['Most kills', me.kills], ['Highest score', me.score], ['Most damage', e.my?.dealt], ['Most healing', e.my?.healed]]) {
      if (Number.isFinite(v) && v > (records[label]?.value || 0)) records[label] = { e, value: v };
    }
  }
  function summary(list) {
    let wins = 0, played = 0, kills = 0, deaths = 0, score = 0, time = null, crystals = null;
    for (const { e, me } of list) {
      if (e.result === 'win') wins++;
      if (['win', 'loss', 'draw'].includes(e.result)) played++;
      kills += Number(me.kills) || 0; deaths += Number(me.deaths) || 0; score += Number(me.score) || 0;
      if (Number.isFinite(e.start) && Number.isFinite(e.end) && e.end >= e.start) time = (time || 0) + (e.end - e.start);
      if (Number.isFinite(me.cr) && me.cr >= 0) crystals = (crystals || 0) + me.cr;
    }
    return { n: list.length, wins, played, kills, deaths, time, crystals, kd: deaths ? kills / deaths : null,
      winRate: played ? 100 * wins / played : null,
      avg: Math.round(score / (list.length || 1)) };
  }
  return { games, maps, modes, mates, records, summary };
}
// Calendar boundaries use the client's local clock, including daylight saving changes.
function historyPeriods(games, interval) {
  const periods = new Map();
  for (const g of games) {
    const start = new Date(g.e.start);
    if (!Number.isFinite(start.getTime())) continue;
    start.setHours(0, 0, 0, 0);
    if (interval === 'month') start.setDate(1);
    if (interval === 'week') start.setDate(start.getDate() - (start.getDay() + 6) % 7);
    const key = start.getTime();
    if (!periods.has(key)) {
      if (periods.size === 20) break; // games are newest first
      periods.set(key, { start, games: [] });
    }
    periods.get(key).games.push(g);
  }
  return [...periods.values()].reverse();
}

function historyScale(key, max) {
  if (key === 'winRate') return { ticks: ['0%', '25%', '50%', '75%', '100%'], ceiling: 100 };
  const unit = key === 'time' ? (max >= 7200000 ? 3600000 : max >= 120000 ? 60000 : 1000) : 1;
  const target = max / (4 * unit);
  const base = Math.pow(10, Math.floor(Math.log10(target || 1)));
  const step = Math.max(key === 'kd' ? .01 : 1, base * [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find(n => n * base >= target));
  const suffix = key !== 'time' ? '' : unit === 3600000 ? 'h' : unit === 60000 ? 'm' : 's';
  const ticks = Array.from({ length: 5 }, (_, i) => (step * i).toLocaleString(undefined, { maximumFractionDigits: 3 }) + suffix);
  return { ticks, ceiling: 4 * step * unit };
}

const HIST_STAT_ICONS = {
  finished: 'M6 21H4V3m0 1c6-4 10 4 16 0v10c-6 4-10-4-16 0',
  time: 'M20.5 12a8.5 8.5 0 1 1-17 0 8.5 8.5 0 1 1 17 0ZM12 7v5l3.5 2',
  kd: 'M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0ZM2 12h5m10 0h5M12 2v5m0 10v5m0-10h.01',
  score: 'm12 2 3.1 6.5 7 .9-5.1 5 .9 7-5.9-3.3-6.1 3.3 1-7-5-5 7-.9Z',
  activity: 'M2 13h5l3-9 4 16 3-10 2 3h3',
  records: 'M6 3h12v5c0 10-12 10-12 0ZM6 5H2v1c0 4 2 6 5 6m11-7h4v1c0 4-2 6-5 6m-5 3v5m-4 1h8',
  breakdown: 'M3 4h18v16H3ZM3 10h18M3 15h18M10 4v16',
  'Most kills': 'M5 15a7 7 0 0 1-1-4 8 8 0 1 1 16 0 7 7 0 0 1-1 4l-3 1v4H8v-4ZM8 11l2 1m6-1-2 1m-2 5v3',
  'Highest score': 'M9 9 5 2h5l3 6m-1-2 2-4h5l-4 7M19 15a7 7 0 1 1-14 0 7 7 0 1 1 14 0ZM10 14l2-1.5V18',
  'Most damage': 'M13 2 4 14h7l-1 8 10-13h-8Z',
  'Most healing': 'M9 3h6v6h6v6h-6v6H9v-6H3V9h6Z',
};
function historyStatIcon(key) {
  const icon = h('i', { class:'statIcon', 'aria-hidden':'true' });
  icon.innerHTML = key === 'crystals' ? CRYSTAL_ICON
    : `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="${HIST_STAT_ICONS[key]}"/></svg>`;
  return icon;
}

function historyReport(entries) {
  const r = historyStats(entries), report = h('div', { class: 'tkh-report' });
  const date = e => new Date(e.start || 0).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  const section = (key, title) => {
    const body = h('div', { class: 'tkh-more' });
    const panel = h('section', { class:key, 'aria-label':title });
    if (key !== 'overview') panel.append(h('h3', {}, historyStatIcon(key), title));
    panel.append(body);
    report.append(panel);
    return body;
  };
  const percent = v => Math.round(v) + '%';
  function switches(body, options) {
    const nav = h('div', { class: 'switches' }), content = h('div');
    body.append(nav, content);
    for (const [label, draw] of options) {
      const b = h('button', { type: 'button' }, label);
      b.addEventListener('click', () => {
        for (const x of nav.children) x.setAttribute('aria-pressed', String(x === b));
        content.replaceChildren(); draw(content);
      });
      nav.append(b);
    }
    nav.firstElementChild.click();
  }
  const main = section('overview', 'Overview');
  if (!r.games.length) { main.append('No completed matches in this selection.'); return report; }
  const s = r.summary(r.games), metrics = h('div', { class: 'metrics' });
  const metric = (key, label, value) => metrics.append(h('div', { class:'metric' },
    historyStatIcon(key), h('strong', {}, String(value)), h('small', {}, label)));
  metric('finished', 'Finished', s.n);
  const ring = h('div', { class:'outcomes' }, h('strong', {}, s.winRate == null ? '—' : percent(s.winRate)));
  const legend = h('div', { class:'legend' }, h('small', {}, 'Team win rate'));
  if (s.played) {
    let total = 0;
    const stops = [];
    for (const [result, label, colour] of [['win','Won','#76ff33'], ['draw','Drew','#adb2bc'], ['loss','Lost','#ff6464']]) {
      const count = r.games.filter(g => g.e.result === result).length;
      total += count;
      stops.push(`${colour} 0 ${100 * total / s.played}%`);
      legend.append(h('span', { style:'--outcome:'+colour }, label + ' ', h('b', {}, String(count))));
    }
    ring.style.background = `conic-gradient(${stops.join(',')})`;
  } else legend.append('No team matches');
  metrics.append(h('div', { class:'teamRate' }, ring, legend));
  metric('time', 'Battle time', s.time == null ? '—' : fmtDur(s.time));
  metric('kd', 'K/D', s.kd?.toFixed(2) ?? '—');
  metric('crystals', 'Crystals earned', s.crystals?.toLocaleString() ?? '—');
  metric('score', 'Average score', s.avg.toLocaleString());
  main.append(metrics);
  const chart = section('activity', 'Recent activity');
  const interval = h('select', { class: 'interval', 'aria-label': 'Graph interval' },
    h('option', { value: 'day' }, 'Per day'), h('option', { value: 'week' }, 'Per week'), h('option', { value: 'month' }, 'Per month'));
  chart.parentElement.prepend(interval);
  let selection = null;
  switches(chart, [['Win rate', 'winRate', percent], ['K/D', 'kd', v => v.toFixed(2)],
    ['Battle time', 'time', fmtDur], ['Crystals', 'crystals', v => v.toLocaleString()]]
    .map(([label, key, format]) => [label, body => {
      function draw() {
        chart.dataset.metric = key;
        const period = interval.value;
        const points = historyPeriods(r.games, period).map(({ start, games }) => {
          const opts = period === 'month' ? { month: 'short', year: 'numeric' } : { day: 'numeric', month: 'short' };
          const short = start.toLocaleDateString(undefined, opts);
          const title = (period === 'week' ? 'Week of ' : '') + start.toLocaleDateString(undefined, { ...opts, year: 'numeric' });
          return { short, title, games, ...r.summary(games) };
        });
        if (!points.length) { body.replaceChildren('No dated matches.'); return; }
        const { ticks, ceiling } = historyScale(key, Math.max(...points.map(p => p[key] || 0)));
        const graph = h('div', { class: 'trend' }), axis = h('div', { class: 'yTicks', 'aria-hidden': 'true' });
        for (const tick of ticks) axis.append(h('span', {}, tick));
        const dates = h('div', { class: 'xTicks' });
        const labels = Math.min(points.length, 5);
        for (let i = 0; i < labels; i++) {
          const index = Math.round(i * (points.length - 1) / Math.max(1, labels - 1));
          dates.append(h('span', { style:`--x:${100 * (index + .5) / points.length}%` }, points[index].short));
        }
        const detail = h('small', { class: 'detail', 'aria-live': 'polite' });
        const clear = h('button', { type: 'button', class: 'clearRange' }, 'Clear');
        const tip = h('div', { class: 'graphTip', role: 'tooltip', hidden: '' });
        const prompt = h('small', {}, key === 'winRate' && !points.some(p => p.played) ? 'No team matches in this period.'
          : points.length + ' active ' + period + (points.length === 1 ? '' : 's') + ' · Hover for details');
        const readout = h('div', { class: 'graphReadout' }, prompt, tip);
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('viewBox', '0 0 ' + (2 * points.length) + ' 100');
        svg.setAttribute('preserveAspectRatio', 'none');
        svg.setAttribute('aria-hidden', 'true');
        const shade = document.createElementNS(svg.namespaceURI, 'linearGradient');
        shade.id = 'tkh-activity-fill';
        shade.setAttribute('x2','0');
        shade.setAttribute('y2','100%');
        shade.innerHTML = '<stop stop-color="currentColor" stop-opacity=".24"/><stop offset="1" stop-color="currentColor" stop-opacity=".01"/>';
        const line = document.createElementNS(svg.namespaceURI, 'path');
        line.setAttribute('vector-effect', 'non-scaling-stroke');
        svg.append(shade); graph.append(svg);
        const value = p => {
          if (key === 'winRate') return p.played ? `Win rate ${format(p.winRate)} (${p.wins} / ${p.played})` : 'No team matches';
          if (key === 'kd') return (p.kd == null ? 'No deaths' : 'K/D ' + format(p.kd)) + ` (${p.kills} / ${p.deaths})`;
          return p[key] == null ? 'Not recorded' : label + ' ' + format(p[key]);
        };
        const matches = p => p.n + (p.n === 1 ? ' match' : ' matches');
        const buttons = [];
        let path = '', segment = [], hover = -1, drag = null;
        // Close each contiguous run at the baseline. Missing values leave a gap in both the stroke and fill.
        function finishSegment() {
          if (!segment.length) return;
          path += 'M' + segment.join('L');
          if (segment.length > 1) {
            const fill = document.createElementNS(svg.namespaceURI, 'polygon');
            fill.setAttribute('points', `${segment[0][0]} 100 ${segment.join(' ')} ${segment.at(-1)[0]} 100`);
            fill.setAttribute('fill', 'url(#tkh-activity-fill)');
            svg.append(fill);
          }
          segment = [];
        }
        function highlight(i) {
          if (i === hover) return;
          buttons[hover]?.classList.remove('hot');
          hover = i;
          tip.hidden = i < 0;
          prompt.hidden = i >= 0;
          if (i < 0) return;
          const p = points[i];
          buttons[i].classList.add('hot');
          tip.replaceChildren(h('b', {}, value(p)), h('small', {}, p.title + ' · ' + matches(p)));
        }
        function select(range) {
          selection = range;
          clear.hidden = !range;
          buttons.forEach((b, i) => b.classList.toggle('selected', !!range && i >= range[0] && i <= range[1]));
          if (!range) {
            detail.textContent = points.length > 1 ? 'Drag across points for totals' : '';
            return;
          }
          const [a, b] = range;
          const total = r.summary(points.slice(a, b + 1).flatMap(p => p.games));
          detail.textContent = points[a].short + ' – ' + points[b].short + ' · ' + matches(total) + ' · ' + value(total);
        }
        for (const [i, p] of points.entries()) {
          const v = p[key], y = v == null ? 100 : 100 - 100 * v / ceiling;
          if (v == null) finishSegment();
          else segment.push([2*i + 1, y]);
          const b = h('button', { type: 'button', class: v == null ? 'missing' : '', style: '--y:' + y + '%',
            'aria-label': p.title + ' · ' + matches(p) + ' · ' + value(p) });
          b.onfocus = () => highlight(i);
          b.onblur = () => highlight(-1);
          graph.append(b); buttons.push(b);
        }
        const indexAt = e => {
          const rect = graph.getBoundingClientRect();
          return Math.max(0, Math.min(points.length - 1, Math.floor(points.length * (e.clientX - rect.left) / rect.width)));
        };
        graph.onpointerdown = e => {
          if (!e.isPrimary || e.button !== 0) return;
          const start = indexAt(e);
          drag = { start, pointer: e.pointerId, previous: selection };
          graph.setPointerCapture(e.pointerId);
          select(null); highlight(start);
        };
        graph.onpointermove = e => {
          if (!e.isPrimary) return;
          const i = indexAt(e);
          if (i === hover) return;
          highlight(i);
          if (drag) select(i === drag.start ? null : [Math.min(i, drag.start), Math.max(i, drag.start)]);
        };
        graph.onpointerup = e => {
          if (drag?.pointer !== e.pointerId) return;
          graph.onpointermove(e);
          drag = null;
          if (e.pointerType === 'touch' || !graph.matches(':hover')) highlight(-1);
        };
        graph.onlostpointercapture = e => {
          if (drag?.pointer !== e.pointerId) return;
          select(drag.previous); drag = null; highlight(-1);
        };
        graph.onpointerleave = () => { if (!drag) highlight(-1); };
        clear.onclick = () => select(null);
        finishSegment();
        line.setAttribute('d', path);
        svg.append(line);
        body.replaceChildren(readout, h('div', { class: 'graphArea' }, axis, graph, dates), h('div', { class: 'graphSummary' }, detail, clear));
        select(selection);
      }
      interval.onchange = () => { selection = null; draw(); };
      draw();
    }]));
  const records = section('records', 'Personal records');
  for (const [label, { e, value }] of Object.entries(r.records)) {
    const item = h('article', {}, historyStatIcon(label), h('span', {}, label, h('small', {}, (e.map || 'Battle') + ' · ' + date(e))), h('b', {}, value.toLocaleString()));
    if (hud._histReplays.has(e.key)) {
      const play = h('button', { type:'button', class:'tkh-play', 'aria-label':'Play highlight' });
      play.innerHTML = PLAY_ICON;
      play.addEventListener('click', async () => {
        play.disabled = true;
        const why = await ipcRenderer.invoke('tk:replay-play', e.key, true).catch(() => 'Could not open replay');
        play.disabled = false;
        if (why) histToast(why, '');
      });
      item.append(play);
    }
    records.append(item);
  }
  if (!records.children.length) records.append('No records yet.');
  const breakdown = section('breakdown', 'Breakdown');
  let teammateQuery = '', sortKey = 'n', descending = true;
  const normalize = text => text.normalize('NFKC').toLowerCase().trim();
  function teammateSearch(body, render) {
    const input = h('input', { 'data-tk-input':'', placeholder:'Search teammates', 'aria-label':'Search teammates',
      autocomplete:'off', spellcheck:'false', value:teammateQuery });
    const clear = h('button', { type:'button', 'aria-label':'Clear teammate search' }, '✕');
    const field = h('label', { class:'tkh-search' }, input, clear);
    field.insertAdjacentHTML('afterbegin', LINK_ICON);
    const filter = () => {
      teammateQuery = input.value;
      clear.hidden = !teammateQuery;
      render();
    };
    const reset = () => { input.value = ''; filter(); input.focus(); };
    input.oninput = filter;
    clear.onclick = reset;
    input._onEscape = () => input.value ? reset() : closeHistory();
    body.append(h('div', { class:'mateTools' }, h('small', {}, 'Your results together on the same team.'), field));
    clear.hidden = !teammateQuery;
  }
  function groupRow(label, s) {
    const rate = h('td', {}, s.played
      ? h('span', { class:'rate', style:`--wins:${s.winRate}%` }, percent(s.winRate)) : '—');
    const wins = h('td', {}, s.played
      ? h('span', {}, String(s.wins), h('span', { class:'played' }, ` / ${s.played}`)) : '—');
    const kd = s.kd == null ? `${s.kills} kills · 0 deaths` : s.kd.toFixed(2);
    return h('tr', {}, h('th', { scope:'row' }, label), h('td', {}, String(s.n)),
      h('td', {}, s.avg.toLocaleString()), rate, wins, h('td', {}, kd));
  }
  function groupTable(body, title, groups) {
    const teammates = title === 'Teammates';
    const entries = [...groups].map(([label, list]) => {
      const stats = r.summary(list);
      return { name:normalize(label), stats, row:groupRow(label, stats) };
    });
    const head = h('tr', {}, h('th', { scope:'col' }, title.slice(0, -1)));
    const rows = h('tbody'), table = h('table', { 'aria-label':title }, h('thead', {}, head), rows);
    const scroll = h('div', { class:'groupRows' }, table);
    const empty = h('div', { class:'tkh-empty', role:'status' }, 'No matching teammates');
    function render() {
      const query = teammates && normalize(teammateQuery);
      const visible = query ? entries.filter(e => e.name.includes(query)) : entries;
      rows.replaceChildren(...visible.map(e => e.row));
      empty.hidden = !!visible.length;
      scroll.scrollTop = 0;
    }
    function sort() {
      for (const th of head.children) {
        if (th.dataset.key === sortKey) th.setAttribute('aria-sort', descending ? 'descending' : 'ascending');
        else th.removeAttribute('aria-sort');
      }
      // Solo-only groups have no win count. Keep missing results and undefined K/D last in either direction.
      const value = s => sortKey === 'wins' && !s.played ? null : s[sortKey];
      entries.sort((a, b) => {
        const x = value(a.stats), y = value(b.stats);
        if (x == null || y == null) return (x == null) - (y == null);
        return (descending ? y - x : x - y) || b.stats.n - a.stats.n;
      });
      render();
    }
    for (const [key, label] of [['n', 'Matches'], ['avg', 'Avg score'], ['winRate', 'Win rate'], ['wins', 'Wins'], ['kd', 'K/D']]) {
      const button = h('button', { type:'button' }, label);
      button.onclick = () => {
        descending = key !== sortKey || !descending;
        sortKey = key;
        sort();
      };
      head.append(h('th', { scope:'col', 'data-key':key }, button));
    }
    if (teammates) {
      teammateSearch(body, render);
      scroll.append(empty);
    }
    body.append(scroll);
    sort();
  }
  const options = [];
  for (const [title, groups] of [['Maps', r.maps], ['Modes', r.modes], ['Teammates', r.mates]]) {
    if (!groups.size) continue;
    options.push([title, body => {
      body.className = 'groups';
      groupTable(body, title, groups);
    }]);
  }
  if (options.length) switches(breakdown, options);
  else breakdown.append('No breakdown available.');
  return report;
}
