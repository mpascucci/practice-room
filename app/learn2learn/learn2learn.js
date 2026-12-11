// learn2learn: a practice tracker. The host says what is being practised (setActive, about once a second); each item
// practised for a minute or more gets a card with today's time and a "life bar" that empties along the forgetting
// curve (https://en.wikipedia.org/wiki/Forgetting_curve) and refills with practice (by default 10 minutes fill it). Activities can also be added by
// hand: the button beside the title of their card
// asks how long they were practised. A click on a card unfolds its delete button, the calendar of its last weeks (as many as fit) and its total.
//   Learn2learn.setActive(['piano', 'scales'])             what is being practised now
//   Learn2learn.mount(element, { label, text, color, background, icon, locale })   draws the cards (all optional)
//   Learn2learn.askNew()                                   asks a title and adds that activity (after mount)
//   Learn2learn.askSettings()                              asks the minutes of practice that fill a bar (after mount)
// In node: require('./learn2learn.js').create({ now, storage }) for a core with its own clock and storage.
(function (root) {
  const KEY = 'learn2learn:items';
  const SETTINGS = 'learn2learn:settings';
  const MIN_SESSION = 60e3;     // a session counts once it lasts this long (then all of it)
  const RESUME = 60e3;          // started again this soon after a stop: the same session
  const MAX_GAP = 90e3;         // longer without a call (device asleep, page frozen): that time is not practice
  const SAVE_EVERY = 30e3;
  const DAY = 864e5;
  const DAY_STARTS = 4;         // o'clock
  const FULL = 10;              // minutes of practice that fill an empty bar, unless set otherwise
  const MIN_FILL = 5;           // the least they can be set to
  const MAX_FILL = 120;         // the most they can be set to
  const STRENGTH = DAY;         // S of R = e^(-t/S) on the first day of an item; it grows by this on each further day
  const KEPT = 400;             // days of history kept per item
  const CELL = 11, GAP = 2;     // calendar squares, px (as in learn2learn.css)

  // The practice day of a time: the date 4 hours earlier, in local time.
  const dayOf = (ms) => {
    const d = new Date(ms);
    d.setHours(d.getHours() - DAY_STARTS);
    return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
  };
  const levelAt = (item, ms) => (item.days ? item.level * Math.exp(-Math.max(0, ms - item.at) / (item.days * STRENGTH)) : 0);   // days 0: never done

  function create({ now = Date.now, storage = null } = {}) {
    let items = {};   // id -> { level (0..1) at time at, at, day, ms (practised that day), days (days practised), total (ms),
                      //         log: practice day -> ms, marks: [level, at, days] as left by the last practice of each day }
    const sessions = new Map();   // id -> { ms, running, stopped (when), counted }
    let last = now(), saved = last;
    let fill = FULL;   // minutes, set by the user
    const validFill = (m) => Number.isFinite(m) && m >= MIN_FILL && m <= MAX_FILL;

    // The levels of a history saved without them, from each day's minutes (none: refilled by hand), taken at noon.
    function replay(item) {
      const marks = Object.entries(item.log).map(([day, ms]) => [new Date(...day.split('-').map((n, i) => (i === 1 ? n - 1 : +n)), 12).getTime(), ms]).sort((a, b) => a[0] - b[0]);
      let last = null;
      return marks.map(([at, ms], i) => {
        const left = last ? levelAt(last, at) : 0;
        last = { level: ms ? Math.min(1, left + ms / (fill * 60e3)) : 1, at, days: i + 1 };
        if (i === marks.length - 1) last = { level: item.level, at: item.at, days: item.days };   // the last one is known
        return [last.level, last.at, last.days];
      });
    }
    function mark(item) {
      const prev = item.marks.at(-1);
      if (prev && dayOf(prev[1]) === dayOf(item.at)) item.marks.pop();
      item.marks.push([item.level, item.at, item.days]);
      item.marks.splice(0, item.marks.length - KEPT);
    }
    function load() {
      try {
        const data = JSON.parse(storage?.getItem(KEY));
        if (data && typeof data === 'object') items = data;
      } catch {}
      try {
        const minutes = JSON.parse(storage?.getItem(SETTINGS))?.fill;
        if (Number.isFinite(minutes)) fill = Math.min(MAX_FILL, Math.max(MIN_FILL, minutes));
      } catch {}
      for (const item of Object.values(items)) {   // saved before the history was kept: its last day is what is known
        item.log ??= item.day ? { [item.day]: item.ms } : {};
        item.total ??= item.ms;
        item.marks ??= replay(item);
      }
    }
    function save() {
      saved = now();
      try { storage?.setItem(KEY, JSON.stringify(items)); } catch {}
    }

    // A day of practice more: the bar empties slower from now on.
    function newDay(item, t) {
      if (item.day === dayOf(t)) return;
      item.day = dayOf(t);
      item.ms = 0;
      item.days++;
      item.log[item.day] = 0;
      for (const old of Object.keys(item.log).slice(0, -KEPT)) delete item.log[old];
    }

    // An activity entered by hand, empty until it is done.
    function addManual(title) {
      const name = String(title).trim(), t = now();
      if (!name) return null;
      const id = `manual:${t.toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      items[id] = { title: name, level: 0, at: t, day: '', ms: 0, days: 0, total: 0, log: {}, marks: [] };
      save();
      return id;
    }
    // Practice of an activity entered by hand: it counts as the timed one (see setFill).
    function record(id, minutes) {
      if (!items[id]) return;
      add(id, minutes * 60e3, now());
      save();
    }

    // The card and its history are gone; practised again, the item starts anew.
    function remove(id) {
      delete items[id];
      sessions.delete(id);
      save();
    }

    // How many minutes of practice add 100% to a bar. The bars as they are stay; it applies from now on.
    function setFill(minutes) {
      if (!validFill(minutes)) return;
      fill = minutes;
      try { storage?.setItem(SETTINGS, JSON.stringify({ fill })); } catch {}
    }
    const getFill = () => fill;

    function add(id, ms, t) {
      const item = items[id] ??= { level: 0, at: t, day: '', ms: 0, days: 0, total: 0, log: {}, marks: [] };
      const level = item.days ? levelAt(item, t) : 0;   // decayed with the strength it had until now
      newDay(item, t);
      item.ms += ms;
      item.total += ms;
      item.log[item.day] += ms;
      item.level = Math.min(1, level + ms / (fill * 60e3));
      item.at = t;
      mark(item);
    }

    // The ids practised now: the time since the last call goes to those that were practised then.
    function setActive(ids) {
      const t = now(), gap = t - last;
      last = t;
      let changed = false;
      for (const [id, s] of sessions) {
        if (!s.running || gap <= 0 || gap > MAX_GAP) continue;
        s.ms += gap;
        if (s.counted) add(id, gap, t);
        else if (s.ms >= MIN_SESSION) { s.counted = changed = true; add(id, s.ms, t); }
      }
      for (const id of ids) {
        let s = sessions.get(id);
        if (s && !s.running && t - s.stopped > RESUME) s = null;
        if (!s) sessions.set(id, s = { ms: 0, counted: false });
        s.running = true;
      }
      for (const [id, s] of sessions) {
        if (ids.includes(id)) continue;
        if (s.running) { s.running = false; s.stopped = t; changed ||= s.counted; }
        else if (t - s.stopped > RESUME) sessions.delete(id);
      }
      if (changed || (t - saved >= SAVE_EVERY && [...sessions.values()].some((s) => s.counted && s.running))) save();
    }

    // The cards: the user's own on top, then the emptiest bar first.
    function list() {
      const t = now(), today = dayOf(t);
      return Object.entries(items)
        .map(([id, item]) => ({ id, title: item.title, level: levelAt(item, t), ms: item.day === today ? item.ms : 0, today: item.day === today, total: item.total, days: item.days }))
        .sort((a, b) => (a.title === undefined) - (b.title === undefined) || a.level - b.level);
    }

    // The last `count` practice days, oldest first: { date, ms (undefined: not practised), level (undefined: not yet
    // started) }. The level is the one reached on a day practised, else what was left at its end (today: now).
    // Without an id, all items together: their time added, their levels averaged.
    function history(id, count = 30) {
      const end = new Date(now());
      end.setHours(end.getHours() - DAY_STARTS);
      return Array.from({ length: count }, (_, i) => {
        const date = new Date(end.getFullYear(), end.getMonth(), end.getDate() - (count - 1 - i), 12);
        const day = dayOf(date.getTime());
        const of = (id ? [items[id]] : Object.values(items)).filter(Boolean);
        const found = of.map((item) => item.log[day]).filter((ms) => ms !== undefined);
        const until = Math.min(now(), new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1, DAY_STARTS).getTime());
        const levels = of.map((item) => {
          const m = item.marks.findLast(([, at]) => at <= until);
          return m && (dayOf(m[1]) === day ? m[0] : levelAt({ level: m[0], at: m[1], days: m[2] }, until));
        }).filter((level) => level !== undefined);
        const sum = (list) => list.reduce((a, b) => a + b, 0);
        return { date, ms: found.length ? sum(found) : undefined, level: levels.length ? sum(levels) / levels.length : undefined };
      });
    }

    load();
    return { setActive, addManual, record, setFill, getFill, remove, list, history, save, load };
  }

  if (typeof module !== 'undefined') { module.exports = { create, dayOf }; return; }

  // ---------- In the browser ----------
  let storage = null;
  try { storage = root.localStorage; } catch {}   // refused: the tracker works, without remembering
  const core = create({ storage });
  root.addEventListener('pagehide', core.save);
  document.addEventListener('visibilitychange', () => { if (document.hidden) core.save(); });
  root.addEventListener('storage', (e) => { if (e.key === KEY || e.key === SETTINGS) core.load(); });

  const TEXT = { empty: 'Practise something for one minute and it shows up here.', today: '{t} today', notToday: 'not today', doneToday: 'done today', life: 'memory',
    newTitle: 'New activity', name: 'Title', add: 'Add', cancel: 'Cancel', refill: 'Done now: {t}', howLong: 'How long?', hourMore: '1 h or more', settings: 'Settings', fillLabel: 'Minutes of practice that fill a memory bar', save: 'Save', total: '{t} in total', done: 'done', delete: 'Delete', confirm: 'Delete “{t}” and its history?' };
  const duration = (ms) => {
    const min = Math.floor(ms / 60e3);
    if (min < 60) return `${min} min`;
    return `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}`;
  };
  const el = (tag, cls) => Object.assign(document.createElement(tag), { className: cls });

  let ask = () => {}, settings = () => {};   // set by mount (they need the texts)
  // The dialog asking the title of a new activity; made at each use, so that it is in the current language.
  function askTitle(text, done) {
    const dialog = el('dialog', 'l2l-dialog'), form = el('form', ''), label = el('label', ''), input = el('input', '');
    const foot = el('div', 'l2l-foot'), cancel = el('button', 'l2l-btn'), ok = el('button', 'l2l-btn l2l-primary');
    form.method = 'dialog';
    Object.assign(input, { type: 'text', required: true, maxLength: 80, autocomplete: 'off' });
    label.append(Object.assign(el('span', 'l2l-title'), { textContent: text('newTitle') }), input);
    input.setAttribute('aria-label', text('name'));
    input.placeholder = text('name');
    Object.assign(cancel, { type: 'button', textContent: text('cancel') });
    Object.assign(ok, { type: 'submit', textContent: text('add') });
    cancel.addEventListener('click', () => dialog.close());
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (!input.value.trim()) { input.value = ''; input.reportValidity(); return; }
      done(input.value);
      dialog.close();
    });
    dialog.addEventListener('close', () => dialog.remove());
    foot.append(cancel, ok);
    form.append(label, foot);
    dialog.append(form);
    document.body.append(dialog);
    dialog.showModal();
  }
  function askFill(text, minutes, done) {
    const dialog = el('dialog', 'l2l-dialog'), form = el('form', ''), label = el('label', ''), input = el('input', '');
    const foot = el('div', 'l2l-foot'), cancel = el('button', 'l2l-btn'), ok = el('button', 'l2l-btn l2l-primary');
    Object.assign(input, { type: 'range', min: MIN_FILL, max: MAX_FILL, step: 5, value: minutes });
    const output = el('output', 'l2l-value');
    const show = () => {
      output.textContent = duration(input.value * 60e3);
      input.setAttribute('aria-valuetext', output.textContent);
    };
    input.addEventListener('input', show);
    show();
    label.append(Object.assign(el('span', 'l2l-title'), { textContent: text('settings') }), Object.assign(el('span', 'l2l-field'), { textContent: text('fillLabel') }), output, input);
    Object.assign(cancel, { type: 'button', textContent: text('cancel') });
    Object.assign(ok, { type: 'submit', textContent: text('save') });
    cancel.addEventListener('click', () => dialog.close());
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      done(Number(input.value));
      dialog.close();
    });
    dialog.addEventListener('close', () => dialog.remove());
    foot.append(cancel, ok);
    form.append(label, foot);
    dialog.append(form);
    document.body.append(dialog);
    dialog.showModal();
  }
  // How long was it? A small dialog beside the button; a click outside it, or Esc, leaves it.
  const TIMES = [[5, '5 min'], [10, '10 min'], [30, '30 min'], [60]];
  function askTime(button, text, done) {
    const dialog = el('dialog', 'l2l-menu'), list = el('div', '');
    list.append(Object.assign(el('span', 'l2l-menu-title'), { textContent: text('howLong') }));
    for (const [minutes, label] of TIMES) {
      const b = Object.assign(el('button', 'l2l-btn'), { type: 'button', textContent: label ?? text('hourMore') });
      b.addEventListener('click', () => { done(minutes); dialog.close(); });
      list.append(b);
    }
    dialog.append(list);
    dialog.setAttribute('aria-label', text('howLong'));
    dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });   // outside: its backdrop
    dialog.addEventListener('close', () => dialog.remove());
    document.body.append(dialog);
    dialog.showModal();
    const r = button.getBoundingClientRect(), w = dialog.offsetWidth, h = dialog.offsetHeight;
    dialog.style.left = `${Math.max(8, Math.min(r.left, innerWidth - w - 8))}px`;
    dialog.style.top = `${r.bottom + h + 8 > innerHeight ? Math.max(8, r.top - h - 4) : r.bottom + 4}px`;
  }
  function askDelete(text, name, done) {
    const dialog = el('dialog', 'l2l-dialog'), foot = el('div', 'l2l-foot'), cancel = el('button', 'l2l-btn'), ok = el('button', 'l2l-btn l2l-danger');
    const question = Object.assign(el('p', 'l2l-question'), { textContent: text('confirm', { t: name }) });
    Object.assign(cancel, { type: 'button', textContent: text('cancel'), autofocus: true });
    Object.assign(ok, { type: 'button', textContent: text('delete') });
    cancel.addEventListener('click', () => dialog.close());
    ok.addEventListener('click', () => { done(); dialog.close(); });
    dialog.addEventListener('close', () => dialog.remove());
    foot.append(cancel, ok);
    dialog.append(question, foot);
    document.body.append(dialog);
    dialog.showModal();
  }
  const DELETE_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const REFILL_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 12a8 8 0 1 1-2.5-5.8M20 3.500V8h-4.500" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  function mount(box, { label = (id) => id, text = (key, p) => TEXT[key].replace('{t}', () => p?.t), color = () => '', background = () => '', icon = () => null, locale = () => 'en' } = {}) {
    const empty = el('p', 'l2l-empty'), ul = el('ul', 'l2l-list'), cards = new Map();
    const scroll = el('div', 'l2l-scroll'), overview = el('div', 'l2l-overview'), all = { box: el('div', ''), drawn: '' };
    scroll.append(empty, ul);
    overview.append(all.box);   // fixed under the cards: everything practised
    box.replaceChildren(scroll, overview);
    function card(id, manual) {
      const li = el('li', 'l2l-card'), head = el('div', 'l2l-head'), time = el('span', 'l2l-time');
      const name = Object.assign(el('button', 'l2l-name'), { type: 'button' });   // the keyboard's way to unfold
      const detail = el('div', 'l2l-detail');
      detail.hidden = true;
      const actions = el('div', 'l2l-actions'), body = el('div', '');
      detail.append(actions, body);
      name.setAttribute('aria-expanded', 'false');
      const row = el('div', 'l2l-row'), bar = el('div', 'l2l-bar'), fill = el('i', ''), percent = el('span', 'l2l-percent');
      bar.setAttribute('role', 'meter');
      bar.setAttribute('aria-valuemin', 0);
      bar.setAttribute('aria-valuemax', 100);
      bar.append(fill);
      head.append(name, time);
      const picture = manual ? null : icon(id);   // an element drawn before the title
      if (picture) {
        picture.classList.add('l2l-picture');
        head.prepend(picture);
      }
      row.append(bar, percent);
      const remove = Object.assign(el('button', 'l2l-icon l2l-delete'), { type: 'button', innerHTML: DELETE_ICON });
      remove.addEventListener('click', () => askDelete(text, name.textContent, () => { core.remove(id); draw(); }));
      actions.append(remove);
      li.append(head, row, detail);
      let button = null;
      if (manual) {
        button = Object.assign(el('button', 'l2l-icon l2l-refill'), { type: 'button', innerHTML: REFILL_ICON });
        button.addEventListener('click', (e) => {
          e.stopPropagation();
          askTime(button, text, (minutes) => { core.record(id, minutes); draw(); });
        });
        name.after(button);   // beside the title: the folded cards are all as tall
      }
      li.addEventListener('click', (e) => {
        if (detail.contains(e.target)) return;   // looking at the calendar does not fold it
        detail.hidden = !detail.hidden;
        name.setAttribute('aria-expanded', String(!detail.hidden));
        draw();
      });
      return { li, name, time, bar, fill, percent, button, remove, detail, box: detail, body, drawn: '' };
    }
    const write = (node, value) => { if (node.textContent !== value) node.textContent = value; };
    // The calendar of the last weeks, as many as the card is wide, a column per week and a row per weekday (Monday
    // first); each day is as blue as the memory bar was full: grey when empty.
    // Into target.body, as wide as target.box; id null: everything together.
    function calendar(target, id, total) {
      // whole weeks up to this one, after the column of the weekday letters
      const weeks = Math.max(1, Math.floor((target.box.clientWidth + GAP) / (CELL + GAP)) - 1);
      const today = new Date(Date.now() - DAY_STARTS * 36e5), count = Math.min(KEPT, (weeks - 1) * 7 + ((today.getDay() + 6) % 7) + 1);
      const history = core.history(id, count), lang = locale();
      const percent = (level) => Math.round((level ?? 0) * 100);
      const key = `${lang}|${total}|${history.map((d) => `${d.ms}:${percent(d.level)}`).join()}|${history[0].date.getDate()}`;
      if (target.drawn === key) return;
      target.drawn = key;
      const day = new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'short' }), week = new Intl.DateTimeFormat(lang, { weekday: 'narrow' });
      const grid = el('div', 'l2l-cal');
      grid.append(el('span', ''));   // above the weekday letters: the row of the months
      for (let i = 0; i < 7; i++) grid.append(Object.assign(el('span', 'l2l-weekday'), { textContent: i % 2 ? '' : week.format(new Date(2024, 0, 1 + i)) }));   // 1 January 2024: a Monday
      const cells = Array.from({ length: (history[0].date.getDay() + 6) % 7 }, () => el('span', ''));
      for (const { date, ms, level } of history) {
        const cell = el('span', 'l2l-day');
        cell.style.setProperty('--l2l-strength', `${percent(level)}%`);
        const about = [ms !== undefined && (ms ? duration(ms) : text('done')), level !== undefined && `${percent(level)}%`].filter(Boolean).join(', ');
        cell.title = `${day.format(date)}${about && `: ${about}`}`;
        cell.setAttribute('role', 'img');
        cell.setAttribute('aria-label', cell.title);
        cell.date = date;
        cells.push(cell);
      }
      // A month's short name over the week of its 1st day; over the first week too, when there is room before the next.
      const month = new Intl.DateTimeFormat(lang, { month: 'short' });
      const columns = Array.from({ length: Math.ceil(cells.length / 7) }, (_, i) => cells.slice(i * 7, i * 7 + 7));
      const names = columns.map((column) => column.find((cell) => cell.date?.getDate() === 1)?.date);
      if (!names.slice(0, 3).some(Boolean)) names[0] = history[0].date;
      columns.forEach((column, i) => {
        const label = el('span', 'l2l-month' + (i > columns.length - 3 ? ' l2l-last' : ''));
        if (names[i]) label.textContent = month.format(names[i]);
        grid.append(label, ...column);
        for (let k = column.length; k < 7; k++) grid.append(el('span', ''));   // the current week's days to come
      });
      const sum = el('p', 'l2l-total');
      sum.textContent = text('total', { t: duration(total) });
      (target.body ?? target.box).replaceChildren(grid, sum);
    }
    function draw() {
      const list = core.list();
      empty.hidden = list.length > 0;
      write(empty, text('empty'));
      for (const [id, c] of cards) if (!list.some((x) => x.id === id)) { c.li.remove(); cards.delete(id); }
      list.forEach(({ id, title, level, ms, today, total }, i) => {
        const manual = title !== undefined;
        if (!cards.has(id)) cards.set(id, card(id, manual));
        const c = cards.get(id), pct = Math.round(level * 100);
        const name = manual ? title : label(id);
        write(c.name, name);
        c.remove.title = c.remove.ariaLabel = `${text('delete')}: ${name}`;
        write(c.time, ms ? text('today', { t: duration(ms) }) : text(today ? 'doneToday' : 'notToday'));
        if (c.button) c.button.title = c.button.ariaLabel = text('refill', { t: name });
        write(c.percent, `${pct}%`);
        c.li.style.setProperty('--l2l-color', manual ? '' : color(id));
        c.li.style.setProperty('--l2l-bg', manual ? '' : background(id));
        c.fill.style.width = `${pct}%`;
        c.bar.setAttribute('aria-valuenow', pct);
        c.bar.setAttribute('aria-label', `${name}: ${text('life')}`);
        if (!c.detail.hidden) calendar(c, id, total);
        if (ul.children[i] !== c.li) ul.insertBefore(c.li, ul.children[i] ?? null);
      });
      calendar(all, null, list.reduce((sum, item) => sum + item.total, 0));
    }
    ask = () => askTitle(text, (title) => { core.addManual(title); draw(); });
    settings = () => askFill(text, core.getFill(), core.setFill);
    draw();
    setInterval(() => { if (!document.hidden) draw(); }, 1000);
  }

  root.Learn2learn = { setActive: core.setActive, mount, askNew: () => ask(), askSettings: () => settings() };
})(typeof window !== 'undefined' ? window : globalThis);
