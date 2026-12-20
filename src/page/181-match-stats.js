// Per-account, per-category. Only finished games with a personal score line.
function historyStats(entries) {
  const games = [], sessions = [];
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
  for (const [i, g] of games.entries()) {
    const { e, me } = g;
    if (!i || !e.end || games[i - 1].e.start - e.end > 1800000) sessions.push([]);
    sessions.at(-1).push(g);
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
      avg: Math.round(score / (list.length || 1)) };
  }
  return { games, sessions, maps, modes, mates, records, summary };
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
  const unit = key === 'time' ? (max >= 7200000 ? 3600000 : max >= 120000 ? 60000 : 1000) : 1;
  const target = max / (4 * unit);
  const base = Math.pow(10, Math.floor(Math.log10(target || 1)));
  const step = Math.max(key === 'kd' ? .01 : 1, base * [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find(n => n * base >= target));
  const suffix = key !== 'time' ? '' : unit === 3600000 ? 'h' : unit === 60000 ? 'm' : 's';
  const ticks = Array.from({ length: 5 }, (_, i) => (step * i).toLocaleString(undefined, { maximumFractionDigits: 3 }) + suffix);
  return { ticks, ceiling: 4 * step * unit };
}

function historyReport(entries) {
  const r = historyStats(entries), report = h('div', { class: 'tkh-report' });
  const date = e => new Date(e.start || 0).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  const section = (title, hint) => {
    const body = h('div', { class: 'tkh-more' });
    report.append(h('section', {}, h('h3', {}, title), hint ? h('small', {}, hint) : '', body));
    return body;
  };
  function line(parent, label, list) {
    const s = r.summary(list), rate = s.played ? Math.round(100 * s.wins / s.played) + '% wins' : '—';
    const kd = s.deaths ? (s.kills / s.deaths).toFixed(2) + ' K/D' : s.kills + ' kills · 0 deaths';
    parent.append(h('article', {}, h('span', {}, label, h('small', {}, s.n + (s.n === 1 ? ' match' : ' matches') + ' · ' + s.avg + ' avg score')), h('b', {}, rate, h('small', {}, kd))));
  }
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
  const main = section('Overview');
  if (!r.games.length) { main.append('No completed matches in this selection.'); return report; }
  const s = r.summary(r.games), metrics = h('div', { class: 'metrics' });
  for (const [label, value] of [['Finished', s.n], ['Team win rate', s.played ? Math.round(100*s.wins/s.played)+'%' : '—'],
    ['Battle time', s.time == null ? '—' : fmtDur(s.time)], ['K/D', s.kd?.toFixed(2) ?? '—'],
    ['Crystals earned', s.crystals?.toLocaleString() ?? '—'], ['Average score', s.avg.toLocaleString()]]) {
    metrics.append(h('div', {}, h('small', {}, label), h('strong', {}, String(value))));
  }
  main.append(metrics);
  if (s.played) {
    const outcomes = h('div', { class: 'outcomes' }), legend = h('div', { class: 'legend' });
    for (const [result, label, colour] of [['win','Won','#8edb84'], ['draw','Drew','#aec5dd'], ['loss','Lost','#ff9292']]) {
      const count = r.games.filter(g => g.e.result === result).length;
      outcomes.append(h('i', { style: 'flex:' + count + ';background:' + colour }));
      legend.append(h('span', { style: 'color:' + colour }, label + ' ' + count));
    }
    main.append(outcomes, legend);
  }
  const chart = section('Recent activity');
  const interval = h('select', { class: 'interval', 'aria-label': 'Graph interval' },
    h('option', { value: 'day' }, 'Per day'), h('option', { value: 'week' }, 'Per week'), h('option', { value: 'month' }, 'Per month'));
  chart.parentElement.prepend(interval);
  let selection = null;
  switches(chart, [['Battle time', 'time', fmtDur], ['K/D', 'kd', v => v.toFixed(2)], ['Crystals', 'crystals', v => v.toLocaleString()]]
    .map(([label, key, format]) => [label, body => {
      function draw() {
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
        const dates = h('div', { class: 'xTicks' }, h('span', {}, points[0].short));
        if (points.length > 1) dates.append(h('span', {}, points.at(-1).short));
        const detail = h('small', { class: 'detail', 'aria-live': 'polite' });
        const clear = h('button', { type: 'button', class: 'clearRange' }, 'Clear');
        const tip = h('div', { class: 'graphTip', role: 'tooltip', hidden: '' });
        const prompt = h('small', {}, points.length + ' active ' + period + (points.length === 1 ? '' : 's') + ' · Hover for details');
        const readout = h('div', { class: 'graphReadout' }, prompt, tip);
        const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        svg.setAttribute('viewBox', '0 0 ' + (2 * points.length) + ' 100');
        svg.setAttribute('preserveAspectRatio', 'none');
        svg.setAttribute('aria-hidden', 'true');
        const line = document.createElementNS(svg.namespaceURI, 'path');
        line.setAttribute('vector-effect', 'non-scaling-stroke');
        svg.append(line); graph.append(svg);
        const value = p => (p[key] == null ? (key === 'kd' ? 'No deaths' : 'Not recorded') : label + ' ' + format(p[key]))
          + (key === 'kd' ? ' (' + p.kills + ' / ' + p.deaths + ')' : '');
        const matches = p => p.n + (p.n === 1 ? ' match' : ' matches');
        const buttons = [];
        let path = '', next = 'M', hover = -1, drag = null;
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
          if (v == null) next = 'M';
          else { path += next + (2*i + 1) + ' ' + y; next = 'L'; }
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
        line.setAttribute('d', path);
        body.replaceChildren(readout, h('div', { class: 'graphArea' }, axis, graph, dates), h('div', { class: 'graphSummary' }, detail, clear));
        select(selection);
      }
      interval.onchange = () => { selection = null; draw(); };
      draw();
    }]));
  const records = section('Personal records');
  for (const [label, { e, value }] of Object.entries(r.records)) {
    const item = h('article', {}, h('span', {}, label, h('small', {}, (e.map || 'Battle') + ' · ' + date(e))), h('b', {}, value.toLocaleString()));
    if (hud._histReplays.has(e.key)) {
      const play = h('button', { type: 'button', class: 'tkh-chip cat', 'aria-label': 'Play highlight' }, '▶');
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
  const breakdown = section('Breakdown'), options = [
    ['Sessions', body => {
      body.append(h('small', {}, 'A break longer than 30 minutes starts a new session.'));
      for (const g of r.sessions) line(body, date(g[0].e) + ' · ' + new Date(g.at(-1).e.start).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }), g);
    }],
  ];
  breakdown.parentElement.classList.add('wide');
  for (const [title, groups] of [['Maps', r.maps], ['Modes', r.modes], ['Teammates', r.mates]]) {
    if (!groups.size) continue;
    options.push([title, body => {
      if (title === 'Teammates') body.append(h('small', {}, 'Your results together on the same team.'));
      for (const [key, list] of [...groups].sort((a, b) => b[1].length - a[1].length)) line(body, key, list);
    }]);
  }
  switches(breakdown, options);
  return report;
}
