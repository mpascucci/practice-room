// learn2learn: a practice tracker. The host says what is being practised (setActive, about once a second); each item
// practised for a minute or more gets a card with today's time and a "life bar" that empties along the forgetting
// curve (https://en.wikipedia.org/wiki/Forgetting_curve) and refills with practice (by default 10 minutes fill it). Activities can also be added by
// hand: on their card, beside the title, one button starts and stops timing them and a "+"
// asks how long they were practised. In the unfolded card, an hourglass sets how much practice fills their own bar. A click on a card unfolds its delete button, the calendar of its last weeks (as many as fit) and its total.
//   Learn2learn.setActive(['piano', 'scales'])             what is being practised now
//   Learn2learn.timing()                                   true while an activity is timed with its start button
//   Learn2learn.mount(element, { label, text, color, background, icon, locale })   draws the cards (all optional)
//   Learn2learn.askNew()                                   asks a title and adds that activity (after mount)
//   Learn2learn.askSettings()                              asks the minutes of practice that fill a bar (after mount);
//                                                          an activity entered by hand can have its own
//   Learn2learn.manageAreas()                              lists the areas, to colour, rename, delete or add
//   Learn2learn.showArea(id)                               shows one area's cards and totals ('': all); askNewArea() asks
//                                                          a name and shows the new one. mount's onAreas(areas, shown)
//                                                          is told when either changes (option `area`: the first shown)
//                                                          Option `share(set)`: copies a link that does initArea(set);
//                                                          a promise. With it, each area listed has that button
//                                                          Options `view` and onView(view): how it was left, to be
//                                                          restored: { area, drawer (open), open (ids unfolded), scroll }
//   Learn2learn.initArea({ area, color, type, activities }) makes an area with its activities and shows it; one of that
//                                                          name already there gets those it misses (after mount)
// An activity is timed or a task (item.task): a task has no time, only a tick that refills its bar. One Practice Room: an
// area of tasks is a playlist, and what is in it is a task.
//   Learn2learn.exportData()                               everything, as the object of an export file
//   Learn2learn.importData(data, mode, dry)                mode 'merge' or 'replace' (see merge.js, loaded before this
//                                                          file); dry: only what would change. null: not an export
//   Option `settingsExtra()`: an element shown in Settings
// In node: require('./learn2learn.js').create({ now, storage }) for a core with its own clock and storage.
(function (root) {
  const KEY = 'learn2learn:items';
  const SETTINGS = 'learn2learn:settings';
  const AREAS = 'learn2learn:areas';
  const DELETED = 'learn2learn:deleted';
  const DEVICE = 'learn2learn:device';
  const BEST = [.35, .65];      // the level left at which a practice slows forgetting the most (see add): 90% of the gain or more
  const MIN_SESSION = 60e3;     // a session counts once it lasts this long (then all of it)
  const RESUME = 60e3;          // started again this soon after a stop: the same session
  const MAX_GAP = 90e3;         // longer without a call (device asleep, page frozen): that time is not practice
  const MAX_TIMED_GAP = 36e5;   // the same for an activity timed with its start button: the screen may well be off
  const SAVE_EVERY = 30e3;
  const DAY = 864e5;
  const DAY_STARTS = 4;         // o'clock (also in merge.js)
  const FULL = 10;              // minutes of practice that fill an empty bar, unless set otherwise
  const MIN_FILL = 5;           // the least they can be set to
  const MAX_FILL = 120;         // the most they can be set to
  const STRENGTH = DAY;         // S of R = e^(-t/S) on the first day of an item; see add() for how it grows (own activities only)
  const KEPT = 400;             // days of history kept per item
  const COLORS = 10;            // backgrounds an area can give its cards (--l2l-c1 … in learn2learn.css); area.color: 1 to 10
  // As offered: by wavelength, violet to red, then those without one (pink, white, grey). Saved numbers stay as they are.
  const SWATCHES = [7, 6, 5, 4, 3, 2, 1, 8, 9, 10];
  const WHITE = 9;              // the one chosen at first
  const TIMED = '*timed';     // One Practice Room: as an area, all the items not in an area of tasks (mount's hideTasks)
  const CELL = 11, GAP = 2;     // calendar squares, px (as in learn2learn.css)

  const Merge = typeof module !== 'undefined' ? require('./merge.js') : root.Merge;
  const { dayOf } = Merge;
  // An item's strength, in STRENGTHs; saved before it was kept: its days practised. 0: never done.
  const strengthOf = (item) => item.strength ?? item.days;
  // One Practice Room: the apps' cards (no title: metronome, ear training …) don't get stronger with repetition.
  const levelAt = (item, ms, title = item.title) => {
    const strength = title === undefined ? Math.min(1, strengthOf(item)) : strengthOf(item);
    return strength ? item.level * Math.exp(-Math.max(0, ms - item.at) / (strength * STRENGTH)) : 0;
  };

  function create({ now = Date.now, storage = null } = {}) {
    let items = {};   // id -> { level (0..1) at time at, at, day, ms (practised that day), days (days practised), total (ms),
                      //         log: practice day -> ms, marks: [level, at, days] as left by the last practice of each day }
    const sessions = new Map();   // id -> { ms, running, stopped (when), counted, spans (when its ms were, until counted) }
    let last = now(), saved = last;
    let given = [];   // the ids of the host's last call
    const timed = new Map();   // the activities started by hand, until they are stopped: id -> ms counted since the start
    let fill = FULL;   // minutes, set by the user
    let areas = [];   // { id, name, color, type ('tasks' or none: timed) }, made by the user; an item in one has item.area
    let fillAt = 0;   // when `fill` was last changed
    let deleted = {};   // id of an activity or area -> when it was deleted, so that a merge deletes it too
    const newId = (kind) => `${kind}:${now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    // This device's own counter of practice time (see merge.js). Made and kept at the first use.
    let deviceId = '';
    function device() {
      if (deviceId) return deviceId;
      try { deviceId = storage?.getItem(DEVICE) || ''; } catch {}
      if (!deviceId) newDevice();
      return deviceId;
    }
    function newDevice() {
      deviceId = Math.random().toString(36).slice(2, 8);
      try { storage?.setItem(DEVICE, deviceId); } catch {}
    }
    // A change the user made, to weigh against others' (merge.js).
    function touched(thing, field) {
      thing.edited = { ...thing.edited, [field]: now() };
      thing.own = { ...thing.own, [field]: true };
    }
    const validFill = (m) => Number.isFinite(m) && m >= MIN_FILL && m <= MAX_FILL;

    // The levels of a history saved without them, from each day's minutes (none: refilled by hand), taken at noon.
    function replay(item) {
      const marks = Object.entries(item.log).map(([day, ms]) => [new Date(...day.split('-').map((n, i) => (i === 1 ? n - 1 : +n)), 12).getTime(), ms]).sort((a, b) => a[0] - b[0]);
      let last = null;
      return marks.map(([at, ms], i) => {
        const left = last ? levelAt(last, at, item.title) : 0;
        last = { level: ms ? Math.min(1, left + ms / (fill * 60e3)) : 1, at, days: i + 1 };
        if (i === marks.length - 1) last = { level: item.level, at: item.at, days: strengthOf(item) };   // the last one is known
        return [last.level, last.at, last.days];
      });
    }
    function mark(item) {
      const prev = item.marks.at(-1);
      if (prev && dayOf(prev[1]) === dayOf(item.at)) item.marks.pop();
      item.marks.push([item.level, item.at, strengthOf(item)]);
      item.marks.splice(0, item.marks.length - KEPT);
    }
    function load() {
      try {
        const data = JSON.parse(storage?.getItem(KEY));
        if (data && typeof data === 'object') items = data;
      } catch {}
      try {
        const saved = JSON.parse(storage?.getItem(SETTINGS));
        if (Number.isFinite(saved?.fill)) fill = Math.min(MAX_FILL, Math.max(MIN_FILL, saved.fill));
        fillAt = Number(saved?.fillAt) || 0;
      } catch {}
      try {
        const data = JSON.parse(storage?.getItem(DELETED));
        if (data && typeof data === 'object') deleted = data;
      } catch {}
      try {
        const data = JSON.parse(storage?.getItem(AREAS));
        if (Array.isArray(data)) areas = data.filter((a) => typeof a?.id === 'string' && typeof a.name === 'string');
      } catch {}
      for (const item of Object.values(items)) {   // saved before the history was kept: its last day is what is known
        item.log ??= item.day ? { [item.day]: item.ms } : {};
        item.total ??= item.ms;
        item.marks ??= replay(item);
        item.by ??= Object.fromEntries(Object.entries(item.log).map(([day, ms]) => [day, { [device()]: ms }]));
        item.totals ??= { [device()]: item.total };
      }
    }
    const saveDeleted = () => { try { storage?.setItem(DELETED, JSON.stringify(deleted)); } catch {} };
    const saveSettings = () => { try { storage?.setItem(SETTINGS, JSON.stringify({ fill, fillAt })); } catch {} };
    function save() {
      saved = now();
      try { storage?.setItem(KEY, JSON.stringify(items)); } catch {}
    }

    const validColor = (c) => Number.isInteger(c) && c >= 1 && c <= COLORS;
    const saveAreas = () => { try { storage?.setItem(AREAS, JSON.stringify(areas)); } catch {} };
    const hasArea = (id) => areas.some((a) => a.id === id);
    // The items of an area; without one, all of them.
    const inScope = (item, area) => !area || item.area === area || (area === TIMED && !isTasks(item.area));
    const inArea = (area) => Object.values(items).filter((item) => inScope(item, area));

    const isTasks = (area) => areas.some((a) => a.id === area && a.type === 'tasks');
    const taskItem = (item) => !!item?.task || isTasks(item?.area);
    const isTask = (id) => taskItem(items[id]);

    // A new area, or the one already called so (which keeps its colour and type).
    function addArea(name, color, type) {
      const title = String(name).trim();
      if (!title) return null;
      let area = areas.find((a) => a.name.toLowerCase() === title.toLowerCase());
      if (!area) {
        areas.push(area = { id: newId('area'), name: title, ...(validColor(color) && { color }), ...(type === 'tasks' && { type }) });
        saveAreas();
      }
      return area.id;
    }
    const state = () => ({ areas, items, deleted, fill, fillAt });
    // Takes a whole new state (an import, a link) and saves it.
    function commit(next) {
      ({ areas, items, deleted, fill, fillAt } = next);
      fill ??= FULL;
      for (const id of [...sessions.keys()]) if (!items[id]) sessions.delete(id);
      for (const id of [...timed.keys()]) if (!items[id]) timed.delete(id);
      save();
      saveAreas();
      saveDeleted();
      saveSettings();
    }
    // Sets up or updates the area of a link (merge.js applyLink). -> { area (its id), existing, summary, date };
    // dry: nothing changes.
    function initArea(set, typeName = set.type, dry = false) {
      const next = Merge.applyLink(state(), set, { now: now(), typeName, newId });
      const summary = Merge.diff(state(), next.state, next.ids);
      if (!dry) commit(next.state);
      return { area: next.area, existing: next.existing, summary, date: set.date };
    }
    const exportData = () => JSON.parse(JSON.stringify({ app: 'learn2learn', format: 1, exported: now(), ...state() }));
    // An exported file: merged with what is here, or in its place. -> { summary, exported }, or null: not an export.
    function importData(data, mode = 'merge', dry = false) {
      const theirs = Merge.clean(data);
      if (!theirs) return null;
      const next = mode === 'replace' ? { state: theirs, ids: new Map() } : Merge.merge(state(), theirs, FULL);
      const summary = Merge.diff(state(), next.state, next.ids);
      if (!dry) {
        commit(next.state);
        // gone back in time: practice from now on counts beside what others have of this device, not within it
        if (mode === 'replace') newDevice();
      }
      return { summary, exported: data.exported };
    }
    // What initArea needs to make an area like this one, its activities oldest first; null: no such area.
    function describeArea(id) {
      const area = areas.find((a) => a.id === id);
      if (!area) return null;
      // a timed activity says the minutes that fill its bar, its own or the general ones
      const activities = Object.entries(items).filter(([, item]) => item.area === id && item.title !== undefined)
        .map(([key, item]) => ({ title: item.title, fill: area.type === 'tasks' ? 0 : item.fill ?? fill, id: key }));
      return { area: area.name, color: area.color ?? 0, type: area.type ?? 'timed', areaId: id, date: now(), activities };
    }
    function renameArea(id, name) {
      const title = String(name).trim(), area = areas.find((a) => a.id === id);
      if (!title || !area) return;
      area.name = title;
      touched(area, 'name');
      saveAreas();
    }
    function setAreaColor(id, color) {
      const area = areas.find((a) => a.id === id);
      if (!area || !validColor(color)) return;
      area.color = color;
      touched(area, 'color');
      saveAreas();
    }
    // Its activities and their history go with it.
    function removeArea(id) {
      if (!areas.some((a) => a.id === id)) return;
      for (const [key, item] of Object.entries(items)) if (item.area === id) remove(key);
      areas = areas.filter((a) => a.id !== id);
      deleted[id] = now();
      saveAreas();
      saveDeleted();
    }
    // Move an item to an area ('': to none). A timed one stays timed: not to an area of tasks.
    function setArea(id, area) {
      if (!items[id] || (area && (!hasArea(area) || (isTasks(area) && !isTask(id))))) return;
      if (area) items[id].area = area;
      else delete items[id].area;
      touched(items[id], 'area');
      save();
    }

    // A day of practice more: the bar empties slower from now on.
    function newDay(item, t) {
      if (item.day === dayOf(t)) return;
      item.day = dayOf(t);
      item.ms = 0;
      item.days++;
      item.log[item.day] = 0;
      for (const old of Object.keys(item.log).slice(0, -KEPT)) { delete item.log[old]; delete item.by[old]; }
    }

    // An activity entered by hand, empty until it is done.
    function addManual(title, area, task = false) {
      const name = String(title).trim(), t = now();
      if (!name) return null;
      const id = newId('manual');
      items[id] = { title: name, made: t, level: 0, at: t, day: '', ms: 0, days: 0, total: 0, log: {}, by: {}, totals: {}, marks: [] };
      if (hasArea(area)) items[id].area = area;
      if (task) items[id].task = true;
      save();
      return id;
    }
    // Practice of an activity entered by hand: it counts as the timed one (see setFill).
    function record(id, minutes) {
      if (!items[id] || isTask(id)) return;
      add(id, minutes * 60e3, now());
      save();
    }

    // A task done: its bar is full again.
    function tick(id) {
      if (!isTask(id)) return;
      add(id, 0, now());
      items[id].level = 1;
      mark(items[id]);
      save();
    }

    // One Practice Room: today's tick taken back. The day is no longer done and the bar is what it was before it.
    // (A merge with a side that has that tick brings it back: ticks count on either side.)
    function untick(id) {
      const item = items[id], today = dayOf(now());
      if (!isTask(id) || item?.day !== today) return;
      delete item.log[today];
      delete item.by?.[today];
      if (item.marks.length && dayOf(item.marks.at(-1)[1]) === today) item.marks.pop();
      const prev = item.marks.at(-1);
      if (prev) {
        [item.level, item.at, item.strength] = prev;
        item.days = Math.max(0, item.days - 1);
        item.day = dayOf(prev[1]);
        item.ms = item.log[item.day] ?? 0;
      } else Object.assign(item, { level: 0, at: item.made ?? now(), days: 0, strength: 0, day: '', ms: 0 });
      save();
    }

    // One Practice Room: an activity forgotten: its bar is empty and it decays as fast as on its first day. The history
    // (times, calendar, total) stays. Practised today, that day counts as the first one.
    function restart(id) {
      const item = items[id];
      if (!item || isTask(id)) return;
      Object.assign(item, { level: 0, at: now(), days: item.day === dayOf(now()) ? 1 : 0 });
      item.strength = item.days;
      mark(item);
      save();
    }

    // A new title for an activity entered by hand.
    function rename(id, title) {
      const name = String(title).trim();
      if (!name || items[id]?.title === undefined) return;
      items[id].title = name;
      touched(items[id], 'title');
      save();
    }

    // The card and its history are gone; practised again, the item starts anew.
    function remove(id) {
      if (items[id]) { deleted[id] = now(); saveDeleted(); }
      delete items[id];
      sessions.delete(id);
      timed.delete(id);
      save();
    }

    // How many minutes of practice add 100% to a bar. The bars as they are stay; it applies from now on.
    // With an id, for that item only; set to the general value, it follows that one again.
    function setFill(minutes, id) {
      if (!validFill(minutes)) return;
      if (id === undefined) {
        fill = minutes;
        fillAt = now();
        saveSettings();
      } else if (items[id]) {
        if (minutes === getFill(id)) return;
        if (minutes === fill) delete items[id].fill;
        else items[id].fill = minutes;
        touched(items[id], 'fill');
        save();
      }
    }
    const getFill = (id) => items[id]?.fill ?? fill;

    // Activities practised at the same time: each has its whole time, all of them together count it once. For that an
    // item keeps when it was practised (item.spans: practice day -> [[from, to], …]; none for a time entered by hand,
    // or saved before), and what the items have in common is taken off the sum of their times.
    const overlap = (day, of) => {
      let sum = 0, end = 0;
      for (const [from, to] of of.flatMap((item) => item.spans?.[day] ?? []).sort((a, b) => a[0] - b[0])) {
        sum += Math.max(0, Math.min(to, end) - from);
        end = Math.max(end, to);
      }
      return sum;
    };
    const total = (area) => {
      const of = inArea(area), days = new Set(of.flatMap((item) => Object.keys(item.spans ?? {})));
      return of.reduce((sum, item) => sum + item.total, 0) - [...days].reduce((sum, day) => sum + overlap(day, of), 0);
    };

    function add(id, ms, t, spans = []) {
      const item = items[id] ??= { level: 0, at: t, day: '', ms: 0, days: 0, total: 0, log: {}, by: {}, totals: {}, marks: [] };
      const level = levelAt(item, t);   // decayed with the strength it had until now
      // A further day makes the bar empty slower (spacing effect): most when about half of it is left, by one STRENGTH;
      // little when it is still full (too soon) or nearly empty (forgotten).
      if (item.day !== dayOf(t)) item.strength = strengthOf(item) ? strengthOf(item) + 4 * level * (1 - level) : 1;
      newDay(item, t);
      item.ms += ms;
      item.total += ms;
      item.log[item.day] += ms;
      const by = (item.by[item.day] ??= {});
      by[device()] = (by[device()] ?? 0) + ms;
      item.totals[device()] = (item.totals[device()] ?? 0) + ms;
      for (const [from, to] of spans) {
        const kept = ((item.spans ??= {})[item.day] ??= []), prev = kept.at(-1);
        if (prev && from <= prev[1]) prev[1] = Math.max(prev[1], to);
        else kept.push([from, to]);
      }
      item.level = Math.min(1, level + ms / (getFill(id) * 60e3));
      item.at = t;
      mark(item);
    }

    // The ids practised now: the time since the last call goes to those that were practised then.
    function setActive(hostIds) {
      const t = now(), gap = t - last;
      last = t;
      given = hostIds;
      const ids = [...given, ...timed.keys()];
      for (const [id, ms] of timed) if (gap > 0 && gap <= MAX_TIMED_GAP) timed.set(id, ms + gap);
      let changed = false;
      for (const [id, s] of sessions) {
        if (!s.running || gap <= 0 || gap > (timed.has(id) ? MAX_TIMED_GAP : MAX_GAP)) continue;
        s.ms += gap;
        if (s.counted) add(id, gap, t, [[t - gap, t]]);
        else {
          s.spans.push([t - gap, t]);
          if (s.ms >= MIN_SESSION) { s.counted = changed = true; add(id, s.ms, t, s.spans); s.spans = []; }
        }
      }
      for (const id of ids) {
        let s = sessions.get(id);
        if (s && !s.running && t - s.stopped > RESUME) s = null;
        if (!s) sessions.set(id, s = { ms: 0, counted: false, spans: [] });
        s.running = true;
      }
      for (const [id, s] of sessions) {
        if (ids.includes(id)) continue;
        if (s.running) { s.running = false; s.stopped = t; changed ||= s.counted; }
        else if (t - s.stopped > RESUME) sessions.delete(id);
      }
      if (changed || (t - saved >= SAVE_EVERY && [...sessions.values()].some((s) => s.counted && s.running))) save();
    }

    // Start or stop timing an activity entered by hand. It counts as the others: from a minute on.
    function toggle(id) {
      setActive(given);   // the time up to now, while it is still as it was
      if (!timed.delete(id) && items[id] && !isTask(id)) timed.set(id, 0);
      setActive(given);
    }
    const isTimed = (id) => timed.has(id);
    const timing = () => timed.size > 0;
    // How long it has been timed, up to now; undefined: it is not.
    const elapsed = (id) => {
      const ms = timed.get(id), gap = now() - last;
      return ms === undefined ? undefined : ms + (gap > 0 && gap <= MAX_TIMED_GAP ? gap : 0);
    };

    // The cards: the user's own on top, then the emptiest bar first.
    function list(area) {
      const t = now(), today = dayOf(t);
      return Object.entries(items)
        .filter(([, item]) => inScope(item, area))
        .map(([id, item]) => ({ id, title: item.title, made: item.made ?? 0, level: levelAt(item, t), ms: item.day === today ? item.ms : 0, today: item.day === today, total: item.total, days: item.days, area: item.area ?? '', task: taskItem(item), color: areas.find((a) => a.id === item.area)?.color ?? 0 }))
        .sort((a, b) => (a.title === undefined) - (b.title === undefined) || a.level - b.level);
    }

    // The area practised longest on a day, its activities' time added as in the total ('': those without one).
    function topArea(day) {
      const groups = new Map();
      for (const item of Object.values(items)) {
        if (item.log[day] === undefined) continue;
        const key = item.area ?? '';
        groups.set(key, [...(groups.get(key) ?? []), item]);
      }
      const times = [...groups].map(([area, of]) => [area, of.reduce((sum, item) => sum + item.log[day], 0) - overlap(day, of), of.length]);
      return times.sort((a, b) => b[1] - a[1] || b[2] - a[2])[0]?.[0] ?? '';
    }

    // The last `count` practice days, oldest first: { date, ms (undefined: not practised), level (undefined: not yet
    // started) }. The level is the one reached on a day practised, else what was left at its end (today: now).
    // `share`: for an area of tasks (a playlist), on a day with a tick, its score: the bars of the songs there that day,
    // summed, over their number (one never ticked counts 0). Without an id nor such an area, for a day with no time but
    // ticks, the share of the tasks ticked. Else undefined.
    // Without an id nor an area, `color` is that of the area practised longest that day (0: none).
    // Without an id, all items together (of an area, if given): their time added (once when at the same time), their levels averaged.
    function history(id, count = 30, area) {
      const end = new Date(now());
      end.setHours(end.getHours() - DAY_STARTS);
      return Array.from({ length: count }, (_, i) => {
        const date = new Date(end.getFullYear(), end.getMonth(), end.getDate() - (count - 1 - i), 12);
        const day = dayOf(date.getTime());
        const of = (id ? [items[id]] : inArea(area)).filter(Boolean);
        const found = of.map((item) => item.log[day]).filter((ms) => ms !== undefined);
        const until = Math.min(now(), new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1, DAY_STARTS).getTime());
        const levels = of.map((item) => {
          const m = item.marks.findLast(([, at]) => at <= until);
          return m && (dayOf(m[1]) === day ? m[0] : levelAt({ level: m[0], at: m[1], days: m[2] }, until, item.title));
        }).filter((level) => level !== undefined);
        const sum = (list) => list.reduce((a, b) => a + b, 0);
        const ms = found.length ? sum(found) - (id ? 0 : overlap(day, of)) : undefined;
        const tasks = id ? [] : of.filter((item) => taskItem(item) && (item.log[day] !== undefined || !(item.made > until)));
        const ticked = tasks.filter((item) => item.log[day] !== undefined).length;
        const there = of.filter((item) => item.log[day] !== undefined || item.marks.some(([, at]) => at <= until) || item.made <= until).length;
        const share = !id && isTasks(area) ? (found.length ? sum(levels) / there : undefined) : !id && ticked && !ms ? ticked / tasks.length : undefined;
        const top = !id && !area && found.length ? areas.find((a) => a.id === topArea(day)) : null;
        return { date, color: top?.color ?? 0, share, ms, level: levels.length ? sum(levels) / levels.length : undefined };
      });
    }

    load();
    return { setActive, rename, toggle, isTimed, timing, elapsed, addManual, record, setFill, getFill, remove, restart, list, history, total, addArea, initArea, exportData, importData, describeArea, isTasks, tick, untick, renameArea, setAreaColor, removeArea, setArea, areas: () => areas.map(({ edited, own, linked, ...a }) => a), save, load };
  }

  if (typeof module !== 'undefined') { module.exports = { create, dayOf }; return; }

  // ---------- In the browser ----------
  let storage = null;
  try { storage = root.localStorage; } catch {}   // refused: the tracker works, without remembering
  const core = create({ storage });
  root.addEventListener('pagehide', core.save);
  document.addEventListener('visibilitychange', () => { if (document.hidden) core.save(); });
  root.addEventListener('storage', (e) => { if ([KEY, SETTINGS, AREAS, DELETED].includes(e.key)) core.load(); });

  const TEXT = { today: '{t} today', notToday: 'not today', doneToday: 'done today', life: 'memory', max: 'max: {t}', rename: 'Rename', start: 'Start: {t}', stop: 'Stop: {t}',
    newTitle: 'New activity', name: 'Title', add: 'Add', cancel: 'Cancel', refill: 'Done now: {t}', howLong: 'How long?', hourMore: '1 h or more', settings: 'Settings', fillLabel: 'Minutes of practice that fill a memory bar of timed activities (default value)', fillLabelOne: 'Minutes of practice that fill the memory bar of this activity', save: 'Save', total: '{t} in total', done: 'done', delete: 'Delete', confirm: 'Delete “{t}” and its history?',
    area: 'Area', allAreas: 'All areas', calendar: 'Calendar', timed: 'Timed', tasks: 'Tasks', areaType: 'Type', task: 'Task', taskHint: 'Just tick it when done: no time is counted.', timedHint: 'Counts your practice time: start a timer or add minutes.', type: 'Type', bestNow: 'good time to practise', tick: 'Done: {t}', daysDone: 'Days done: {t}', restart: 'Start over', confirmRestart: 'Start “{t}” over? Its memory bar is emptied and forgetting is as fast as on day one. The history stays.', doneShare: '{t}% done today', copyLink: 'Copy link', copied: 'Copied!', linkCopied: 'Link to the area copied to clipboard', color: 'Colour', colorN: 'Colour {t}', newArea: 'New area…', newAreaTitle: 'New area', areaName: 'Name', areas: 'Areas', moveToArea: 'Move to area', close: 'Close', confirmArea: 'Delete the area “{t}”?\nIts activities and their history are deleted.' };
  const duration = (ms) => {
    const min = Math.floor(ms / 60e3);
    if (min < 60) return `${min} min`;
    return `${Math.floor(min / 60)} h${min % 60 ? ` ${min % 60} min` : ''}`;
  };
  // A running timer: ss, mm:ss or hh:mm:ss.
  const clock = (ms) => {
    const s = Math.floor(ms / 1000);
    return [Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].filter((n, i) => i === 2 || s >= 60 ** (2 - i)).map((n) => String(n).padStart(2, '0')).join(':');
  };
  const el = (tag, cls) => Object.assign(document.createElement(tag), { className: cls });

  let ask = () => {}, settings = () => {}, manage = () => {}, askArea = () => {}, show = () => {}, init = () => {}, load = () => null;   // set by mount (they need the texts)
  // The colours as buttons, `current` pressed; picked(n) is told the one pressed.
  function swatches(text, current, picked) {
    const box = el('div', 'l2l-colors');
    box.setAttribute('role', 'group');
    box.setAttribute('aria-label', text('color'));
    const all = SWATCHES.map((n, i) => {
      const b = Object.assign(el('button', 'l2l-color'), { type: 'button' });
      b.title = b.ariaLabel = text('colorN', { t: i + 1 });
      b.style.background = `var(--l2l-c${n})`;
      b.addEventListener('click', () => {
        all.forEach((other, k) => other.setAttribute('aria-pressed', String(SWATCHES[k] === n)));
        picked(n);
      });
      b.setAttribute('aria-pressed', String(n === current));
      return b;
    });
    box.append(...all);
    return box;
  }
  // The dialog asking the title of a new activity, or a name; made at each use, so that it is in the current language.
  function askTitle(text, heading, value, confirm, done, hint = 'name', colors = false) {
    const dialog = el('dialog', 'l2l-dialog'), form = el('form', ''), label = el('label', ''), input = el('input', '');
    const foot = el('div', 'l2l-foot'), cancel = el('button', 'l2l-btn'), ok = el('button', 'l2l-btn l2l-primary');
    form.method = 'dialog';
    Object.assign(input, { type: 'text', required: true, maxLength: 80, autocomplete: 'off' });
    label.append(Object.assign(el('span', 'l2l-title'), { textContent: heading }), input);
    input.value = value;
    input.setAttribute('aria-label', text(hint));
    input.placeholder = text(hint);
    Object.assign(cancel, { type: 'button', textContent: text('cancel') });
    Object.assign(ok, { type: 'submit', textContent: confirm });
    cancel.addEventListener('click', () => dialog.close());
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (!input.value.trim()) { input.value = ''; input.reportValidity(); return; }
      done(input.value, color, form.elements.type?.value);
      dialog.close();
    });
    dialog.addEventListener('close', () => dialog.remove());
    let color = WHITE;
    form.append(label);
    if (colors === 'activity') {   // a new activity: a task or timed
      const types = el('div', 'l2l-types l2l-kinds');
      types.setAttribute('role', 'radiogroup');
      types.setAttribute('aria-label', text('type'));
      for (const type of ['task', 'timed']) {
        const choice = el('label', ''), radio = el('input', ''), words = el('span', '');
        Object.assign(radio, { type: 'radio', name: 'type', value: type, checked: type === 'task' });
        words.append(text(type), Object.assign(el('small', 'l2l-hint'), { textContent: text(`${type}Hint`) }));
        choice.append(radio, words);
        types.append(choice);
      }
      label.after(types);
    } else if (colors) {   // a new area: its type, and the background of its cards
      const types = el('div', 'l2l-types');
      types.setAttribute('role', 'radiogroup');
      types.setAttribute('aria-label', text('areaType'));
      for (const type of ['timed', 'tasks']) {
        const choice = el('label', ''), radio = el('input', '');
        Object.assign(radio, { type: 'radio', name: 'type', value: type, checked: type === 'timed' });
        choice.append(radio, text(type));
        types.append(choice);
      }
      label.after(types);
      foot.append(swatches(text, color, (n) => { color = n; }));
    }
    foot.append(cancel, ok);
    form.append(foot);
    dialog.append(form);
    document.body.append(dialog);
    dialog.showModal();
    input.select();
  }
  function askFill(text, title, about, minutes, done, extra) {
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
    label.append(Object.assign(el('span', 'l2l-title'), { textContent: title }), Object.assign(el('span', 'l2l-field'), { textContent: about }), output, input);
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
    form.append(label, ...(extra ? [extra] : []), foot);
    dialog.append(form);
    document.body.append(dialog);
    dialog.showModal();
  }
  // How long was it? A small dialog beside the button; a click outside it, or Esc, leaves it.
  const TIMES = [[5, '5 min'], [10, '10 min'], [30, '30 min'], [60]];
  function askTime(button, text, done) {
    openPopup(button, text('howLong'), (list, dialog) => {
      for (const [minutes, label] of TIMES) {
        const b = Object.assign(el('button', 'l2l-btn'), { type: 'button', textContent: label ?? text('hourMore') });
        b.addEventListener('click', () => { done(minutes); dialog.close(); });
        list.append(b);
      }
    });
  }
  // A small dialog beside `button`, under a heading, holding what fill(list, dialog) puts in it.
  function openPopup(button, heading, fill) {
    const dialog = el('dialog', 'l2l-menu'), list = el('div', '');
    list.append(Object.assign(el('span', 'l2l-menu-title'), { textContent: heading }));
    fill(list, dialog);
    dialog.append(list);
    dialog.setAttribute('aria-label', heading);
    dialog.addEventListener('click', (e) => { if (e.target === dialog) dialog.close(); });   // outside: its backdrop
    dialog.addEventListener('close', () => dialog.remove());
    document.body.append(dialog);
    dialog.showModal();
    const r = button.getBoundingClientRect(), w = dialog.offsetWidth, h = dialog.offsetHeight;
    dialog.style.left = `${Math.max(8, Math.min(r.left, innerWidth - w - 8))}px`;
    dialog.style.top = `${r.bottom + h + 8 > innerHeight ? Math.max(8, r.top - h - 4) : r.bottom + 4}px`;
  }
  function askDelete(text, name, done, message = 'confirm', action = 'delete') {
    const dialog = el('dialog', 'l2l-dialog'), foot = el('div', 'l2l-foot'), cancel = el('button', 'l2l-btn'), ok = el('button', 'l2l-btn l2l-danger');
    const question = Object.assign(el('p', 'l2l-question'), { textContent: text(message, { t: name }) });
    Object.assign(cancel, { type: 'button', textContent: text('cancel'), autofocus: true });
    Object.assign(ok, { type: 'button', textContent: text(action) });
    cancel.addEventListener('click', () => dialog.close());
    ok.addEventListener('click', () => { done(); dialog.close(); });
    dialog.addEventListener('close', () => dialog.remove());
    foot.append(cancel, ok);
    dialog.append(question, foot);
    document.body.append(dialog);
    dialog.showModal();
  }
  const SETTINGS_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3h12M6 21h12M7 3v3c0 3 5 4.5 5 6s-5 3-5 6v3M17 3v3c0 3-5 4.5-5 6s5 3 5 6v3"/></svg>';
  const RENAME_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const DELETE_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const RESTART_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 19H4.8a1.8 1.8 0 0 1-1.6-2.7L7.2 9.5M11 19h8.2a1.8 1.8 0 0 0 1.6-2.7l-1.2-2.1M14 16l-3 3 3 3M8.3 13.6 7.2 9.5l-4.1 1.1M9.3 5.8l1.1-1.9a1.8 1.8 0 0 1 3.1 0l4 6.8M13.4 9.6l4.1 1.1 1.1-4.1"/></svg>';   // One Practice Room: recycling arrows
  const START_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><g fill="currentColor"><rect x="2" y="9" width="2.6" height="6" rx="1"/><rect x="5.2" y="6" width="3.4" height="12" rx="1.2"/><rect x="15.4" y="6" width="3.4" height="12" rx="1.2"/><rect x="19.4" y="9" width="2.6" height="6" rx="1"/><rect x="8.6" y="11" width="6.8" height="2" rx=".6"/></g></svg>';   // start: exercise weights, a dumbbell (One Practice Room; upstream: a red record dot)
  const STOP_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="1.5" fill="currentColor"/></svg>';
  const CHEVRON_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 9l7 7 7-7" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const TICK_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 13l4.5 4.5L19 7" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  const SHARE_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2"><g transform="rotate(-45 12 12)"><rect x="1" y="8" width="13" height="8" rx="4"/><rect x="10" y="8" width="13" height="8" rx="4"/></g></svg>';   // a chain of two links
  const REFILL_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v16M4 12h16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  function mount(box, { label = (id) => id, text: hostText = null, color = () => '', background = () => '', icon = () => null, locale = () => 'en', view = {}, onView = () => {}, onAreas = () => {}, drawer = false, share = null, settingsExtra = () => null, hideTasks = false } = {}) {
    // One Practice Room: a text the host does not give is the English one; hideTasks: with no area shown, the areas of
    // tasks are left out (their cards, the calendar and the total), as if they were not there
    const text = (key, p) => hostText?.(key, p) ?? TEXT[key].replace('{t}', () => p?.t);
    const scope = () => shown || (hideTasks ? TIMED : '');
    let shown = view.area ?? '', told = '';   // the area shown, and what onAreas was last told
    const unfolded = new Set(view.open);
    let ready = false;   // nothing is reported while the view is being restored
    const empty = el('hr', 'l2l-empty'), ul = el('ul', 'l2l-list'), cards = new Map();
    const scroll = el('div', 'l2l-scroll'), overview = el('div', 'l2l-overview'), all = { box: el('div', ''), drawn: '' };
    scroll.append(empty, ul);
    let opened = view.drawer ?? true;
    const report = () => {
      if (!ready) return;
      const ids = new Set(core.list().map((x) => x.id));
      onView({ area: shown, drawer: opened, open: [...unfolded].filter((id) => ids.has(id)), scroll: Math.round(scroll.scrollTop) });
    };
    let scrolled;
    scroll.addEventListener('scroll', () => { clearTimeout(scrolled); scrolled = setTimeout(report, 200); });
    root.addEventListener('pagehide', report);
    // Everything practised, under the cards. As a drawer it slides up over them from the bottom of box (which has to
    // be positioned, with its overflow hidden); closed, only its handle shows.
    const handle = drawer ? Object.assign(el('button', 'l2l-handle'), { type: 'button', innerHTML: CHEVRON_ICON }) : null;
    // The last card can always be scrolled out from under the drawer.
    const room = () => { if (handle) scroll.style.paddingBottom = `${(opened ? overview.offsetHeight : 24) + 8}px`; };
    const slide = (open) => {
      opened = open;
      overview.toggleAttribute('data-open', open);
      handle.setAttribute('aria-expanded', String(open));
      all.box.inert = !open;
      room();
      report();
    };
    if (handle) {
      overview.classList.add('l2l-drawer');
      handle.addEventListener('click', () => slide(!opened));
      overview.addEventListener('keydown', (e) => { if (e.key === 'Escape' && opened) { slide(false); handle.focus(); } });
      overview.append(handle);
      slide(opened);
    }
    overview.append(all.box);
    box.replaceChildren(scroll, overview);
    function card(id, manual, task) {
      const li = el('li', 'l2l-card'), head = el('div', 'l2l-head'), time = el('span', 'l2l-time');
      const name = Object.assign(el('button', 'l2l-name'), { type: 'button' });   // the keyboard's way to unfold
      const detail = el('div', 'l2l-detail');
      const actions = el('div', 'l2l-actions'), body = el('div', '');
      detail.append(actions, body);
      detail.hidden = !unfolded.has(id);
      name.setAttribute('aria-expanded', String(!detail.hidden));
      const row = el('div', 'l2l-row'), bar = el('div', 'l2l-bar'), fill = el('i', ''), percent = el('span', 'l2l-percent');
      bar.setAttribute('role', 'meter');
      bar.setAttribute('aria-valuemin', 0);
      bar.setAttribute('aria-valuemax', 100);
      bar.append(fill);
      head.append(name);
      const picture = manual ? null : icon(id);   // an element drawn before the title
      if (picture) {
        picture.classList.add('l2l-picture');
        head.prepend(picture);
      }
      row.append(bar, percent);
      const remove = Object.assign(el('button', 'l2l-icon l2l-delete'), { type: 'button', innerHTML: DELETE_ICON });
      remove.addEventListener('click', () => askDelete(text, name.textContent, () => { core.remove(id); draw(); }));
      actions.append(remove);
      if (manual) li.dataset.id = id;   // for the dev server's handles (dev/dev-memory.js)
      li.append(head, row, detail);
      let button = null, timer = null, gear = null, edit = null, tick = null, again = null;
      if (task) {
        tick = Object.assign(el('button', 'l2l-icon l2l-refill l2l-tick'), { type: 'button', innerHTML: TICK_ICON });
        tick.addEventListener('click', (e) => {
          e.stopPropagation();
          core.tick(id);
          draw();
        });
        name.after(tick);
      } else if (manual) {
        button = Object.assign(el('button', 'l2l-icon l2l-refill'), { type: 'button', innerHTML: REFILL_ICON });
        button.addEventListener('click', (e) => {
          e.stopPropagation();
          askTime(button, text, (minutes) => { core.record(id, minutes); draw(); });
        });
        timer = Object.assign(el('button', 'l2l-icon l2l-refill l2l-timer'), { type: 'button' });
        timer.addEventListener('click', (e) => {
          e.stopPropagation();
          core.toggle(id);
          draw();
        });
        gear = Object.assign(el('button', 'l2l-icon'), { type: 'button', innerHTML: SETTINGS_ICON });
        gear.addEventListener('click', (e) => {
          e.stopPropagation();
          askFill(text, name.textContent, text('fillLabelOne'), core.getFill(id), (minutes) => core.setFill(minutes, id));
        });
        name.after(button, timer);   // beside the title: the folded cards are all as tall
        actions.append(gear);   // in the unfolded card, after the trash
      }
      if (manual) {
        edit = Object.assign(el('button', 'l2l-icon'), { type: 'button', innerHTML: RENAME_ICON });
        edit.addEventListener('click', (e) => {
          e.stopPropagation();
          askTitle(text, text('rename'), name.textContent, text('save'), (title) => { core.rename(id, title); draw(); });
        });
        remove.after(edit);   // after the trash
      }
      if (!task) {   // One Practice Room: start over, after the other buttons of the row
        again = Object.assign(el('button', 'l2l-icon'), { type: 'button', innerHTML: RESTART_ICON });
        again.addEventListener('click', (e) => {
          e.stopPropagation();
          askDelete(text, name.textContent, () => { core.restart(id); draw(); }, 'confirmRestart', 'restart');
        });
        actions.append(again);
      }
      li.addEventListener('click', (e) => {
        if (detail.contains(e.target)) return;   // looking at the calendar does not fold it
        detail.hidden = !detail.hidden;
        name.setAttribute('aria-expanded', String(!detail.hidden));
        unfolded[detail.hidden ? 'delete' : 'add'](id);
        draw();
        report();
      });
      actions.append(time);   // today's practice, or the running timer: at the right end of the row
      return { li, name, time, bar, fill, percent, tick, button, timer, gear, edit, remove, again, detail, box: detail, body, drawn: '' };
    }
    const write = (node, value) => { if (node.textContent !== value) node.textContent = value; };
    // The calendar of the last weeks, as many as the card is wide, a column per week and a row per weekday (Monday
    // first); each day is as blue as its practice came close to the minutes that fill a bar (the item's own, else the
    // general ones): grey when not practised. All items together: to the longest day shown, told by a legend.
    // Into target.body, as wide as target.box; id null: everything together. place: the activity's area, if any.
    // move(button): for an activity without an area, asks which one (null: no link to do that).
    function calendar(target, id, total, place = '', note = '', move = null) {
      // whole weeks up to this one, after the column of the weekday letters
      const weeks = Math.max(1, Math.floor((target.box.clientWidth + GAP) / (CELL + GAP)) - 1);
      const today = new Date(Date.now() - DAY_STARTS * 36e5), count = Math.min(KEPT, (weeks - 1) * 7 + ((today.getDay() + 6) % 7) + 1);
      const history = core.history(id, count, scope()), lang = locale();
      const percent = (level) => Math.round((level ?? 0) * 100);
      const max = id === null ? Math.max(0, ...history.map((d) => d.ms ?? 0)) : 0;
      const goal = id === null ? max : core.getFill(id) * 60e3;
      // 0 ms: done, in histories from before the time was asked
      const strength = (ms) => (ms === undefined ? 0 : percent(ms ? Math.min(1, ms / goal) : 1));
      const tasks = id === null && core.isTasks(shown);
      const key = `${lang}|${total}|${place}|${note}|${!!move}|${tasks}|${history.map((d) => `${d.share}:${d.color}:${d.ms}:${percent(d.level)}:${strength(d.ms)}`).join()}|${history[0].date.getDate()}`;
      if (target.drawn === key) return;
      target.drawn = key;
      const day = new Intl.DateTimeFormat(lang, { day: 'numeric', month: 'short' }), week = new Intl.DateTimeFormat(lang, { weekday: 'narrow' });
      const grid = el('div', 'l2l-cal');
      grid.append(el('span', ''));   // above the weekday letters: the row of the months
      for (let i = 0; i < 7; i++) grid.append(Object.assign(el('span', 'l2l-weekday'), { textContent: i % 2 ? '' : week.format(new Date(2024, 0, 1 + i)) }));   // 1 January 2024: a Monday
      const cells = Array.from({ length: (history[0].date.getDay() + 6) % 7 }, () => el('span', ''));
      for (const { date, ms, level, color, share } of history) {
        const cell = el('span', 'l2l-day');
        cell.style.setProperty('--l2l-strength', `${share === undefined ? strength(ms) : percent(share)}%`);
        if (color) cell.style.setProperty('--l2l-tone', `var(--l2l-d${color}, var(--focus, #2462c4))`);
        const about = share !== undefined ? `${percent(share)}%` : [ms !== undefined && (ms ? duration(ms) : text('done')), level !== undefined && `${percent(level)}%`].filter(Boolean).join(', ');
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
      // an area of tasks has no time: how much of it is done today; a task: on how many days it was
      sum.textContent = tasks ? text('doneShare', { t: percent(history.at(-1).share) }) : note || text('total', { t: duration(total) });
      if (max) {   // what the bluest square stands for
        const legend = Object.assign(el('span', 'l2l-legend'), { textContent: text('max', { t: duration(max) }) }), square = el('i', 'l2l-day');
        square.style.setProperty('--l2l-strength', '100%');
        legend.append(square);
        sum.append(legend);
      }
      if (place) sum.append(Object.assign(el('span', 'l2l-place'), { textContent: place }));   // at the right
      else if (move) {
        const link = Object.assign(el('button', 'l2l-place l2l-link'), { type: 'button', textContent: text('moveToArea') });
        link.addEventListener('click', () => move(link));
        sum.append(link);
      }
      (target.body ?? target.box).replaceChildren(grid, sum);
    }
    // The areas an activity without one can move to: it is timed, so only the timed ones.
    const askMove = (id) => (button) => openPopup(button, text('moveToArea'), (list, dialog) => {
      for (const area of core.areas().filter((a) => !core.isTasks(a.id))) {
        const b = Object.assign(el('button', 'l2l-btn'), { type: 'button', textContent: area.name });
        b.addEventListener('click', () => { core.setArea(id, area.id); dialog.close(); draw(); });
        list.append(b);
      }
    });
    function draw() {
      const areas = core.areas();
      if (!areas.some((a) => a.id === shown)) shown = '';   // deleted, or not there any more
      const state = JSON.stringify([areas, shown]);
      if (state !== told) { told = state; onAreas(areas, shown); report(); }
      const list = core.list(scope());
      empty.hidden = list.length > 0;
      for (const [id, c] of cards) if (!list.some((x) => x.id === id)) { c.li.remove(); cards.delete(id); }
      list.forEach(({ id, title, level, ms, today, total, days, task, color: own, area: home }, i) => {
        const manual = title !== undefined;
        if (!cards.has(id)) cards.set(id, card(id, manual, task));
        const c = cards.get(id), pct = Math.round(level * 100);
        const name = manual ? title : label(id);
        write(c.name, name);
        c.name.title = name;   // whole, when the line cuts it
        c.remove.title = c.remove.ariaLabel = `${text('delete')}: ${name}`;
        write(c.time, core.isTimed(id) ? clock(core.elapsed(id)) : ms ? text('today', { t: duration(ms) }) : text(today ? 'doneToday' : 'notToday'));
        if (c.tick) c.tick.title = c.tick.ariaLabel = text('tick', { t: name });
        if (c.button) c.button.title = c.button.ariaLabel = text('refill', { t: name });
        if (c.timer) {
          const on = core.isTimed(id);
          if (c.timer.dataset.on !== String(on)) {
            c.timer.dataset.on = on;
            c.timer.innerHTML = on ? STOP_ICON : START_ICON;
          }
          c.timer.title = c.timer.ariaLabel = text(on ? 'stop' : 'start', { t: name });
        }
        if (c.edit) c.edit.title = c.edit.ariaLabel = `${text('rename')}: ${name}`;
        if (c.gear) c.gear.title = c.gear.ariaLabel = `${text('settings')}: ${name}`;
        if (c.again) c.again.title = c.again.ariaLabel = `${text('restart')}: ${name}`;
        write(c.percent, `${pct}%`);
        c.li.style.setProperty('--l2l-color', manual ? '' : color(id));
        c.li.style.setProperty('--l2l-bg', own ? `var(--l2l-c${own})` : manual ? '' : background(id));
        c.li.toggleAttribute('data-tinted', own > 0);
        c.fill.style.width = `${pct}%`;
        c.bar.setAttribute('aria-valuenow', pct);
        // own activities only (One Practice Room: not the apps' cards): a green band over BEST, the best moment to practise
        // there, not yet done today; below them the bar is red
        const best = manual && !today && level >= BEST[0] && level <= BEST[1];
        c.bar.toggleAttribute('data-marks', manual);
        c.bar.toggleAttribute('data-best', best);
        c.bar.toggleAttribute('data-low', manual && level < BEST[0]);
        c.bar.title = best ? text('bestNow') : '';
        c.bar.setAttribute('aria-label', `${name}: ${text('life')}${best ? `, ${text('bestNow')}` : ''}`);
        if (ul.children[i] !== c.li) ul.insertBefore(c.li, ul.children[i] ?? null);
        if (!c.detail.hidden) calendar(c, id, total, areas.find((a) => a.id === home)?.name, task ? text('daysDone', { t: days }) : '', !home && areas.some((a) => !core.isTasks(a.id)) ? askMove(id) : null);
      });
      if (handle) handle.title = handle.ariaLabel = text('calendar');
      calendar(all, null, core.total(scope()));
      room();
    }
    // Copies the link of an area; for a moment a tick on the button and a line in `note` say it is done.
    function shareButton(id, name, note) {
      const b = Object.assign(el('button', 'l2l-icon'), { type: 'button', innerHTML: SHARE_ICON });
      const label = (key) => { b.title = b.ariaLabel = `${text(key)}: ${name}`; };
      let back;
      label('copyLink');
      b.addEventListener('click', async () => {
        try { await share(core.describeArea(id)); } catch { return; }
        b.innerHTML = TICK_ICON;
        label('copied');
        note.textContent = text('linkCopied');
        clearTimeout(back);
        back = setTimeout(() => { b.innerHTML = SHARE_ICON; label('copyLink'); note.textContent = ''; }, 2500);
      });
      return b;
    }
    // Each area, to colour, share, rename or delete.
    function areaList() {
      const box = el('div', 'l2l-areas'), note = el('p', 'l2l-note');
      note.setAttribute('role', 'status');
      const fillBox = () => {
        const areas = core.areas();
        box.hidden = !areas.length;
        box.replaceChildren(...areas.map(({ id, name, color = WHITE }) => {
          const row = el('div', 'l2l-area');
          const edit = Object.assign(el('button', 'l2l-icon'), { type: 'button', innerHTML: RENAME_ICON });
          const remove = Object.assign(el('button', 'l2l-icon l2l-delete'), { type: 'button', innerHTML: DELETE_ICON });
          edit.title = edit.ariaLabel = `${text('rename')}: ${name}`;
          remove.title = remove.ariaLabel = `${text('delete')}: ${name}`;
          const changed = () => { fillBox(); draw(); };
          const tint = Object.assign(el('button', 'l2l-icon l2l-tint'), { type: 'button' });
          tint.title = tint.ariaLabel = `${text('color')}: ${name}`;
          tint.style.background = `var(--l2l-c${color})`;
          tint.addEventListener('click', () => openPopup(tint, text('color'), (list, dialog) => {
            list.append(swatches(text, color, (n) => {
              core.setAreaColor(id, n);
              dialog.close();
              changed();
              box.querySelector(`[data-area="${id}"]`)?.focus();   // the row was made anew
            }));
          }));
          tint.dataset.area = id;
          edit.addEventListener('click', () => askTitle(text, text('rename'), name, text('save'), (title) => { core.renameArea(id, title); changed(); }, 'areaName'));
          remove.addEventListener('click', () => askDelete(text, name, () => { core.removeArea(id); changed(); }, 'confirmArea'));
          row.append(Object.assign(el('span', ''), { textContent: name }), tint, edit, remove);
          if (share) edit.before(shareButton(id, name, note));
          return row;
        }));
      };
      fillBox();
      return { box, note, fillBox };
    }
    // The areas' own dialog.
    function areasDialog() {
      const dialog = el('dialog', 'l2l-dialog'), foot = el('div', 'l2l-foot'), { box, note, fillBox } = areaList();
      const add = Object.assign(el('button', 'l2l-btn'), { type: 'button', textContent: text('newArea') });
      const close = Object.assign(el('button', 'l2l-btn l2l-primary'), { type: 'button', textContent: text('close') });
      add.addEventListener('click', () => askArea(fillBox));
      close.addEventListener('click', () => dialog.close());
      dialog.addEventListener('close', () => dialog.remove());
      foot.append(add, close);
      dialog.append(Object.assign(el('span', 'l2l-title'), { textContent: text('areas') }), box, note, foot);
      document.body.append(dialog);
      dialog.showModal();
    }
    show = (id) => { shown = id; draw(); };
    init = (set, dry) => {
      const result = core.initArea(set, text(set.type), dry);
      if (!dry) show(result.area);
      return result;
    };
    load = (data, mode, dry) => {
      const result = core.importData(data, mode, dry);
      if (result && !dry) draw();
      return result;
    };
    askArea = (added) => askTitle(text, text('newAreaTitle'), '', text('add'), (name, color, type) => { show(core.addArea(name, color, type)); added?.(); }, 'areaName', true);
    manage = areasDialog;
    ask = () => askTitle(text, text('newTitle'), '', text('add'), (title, color, type) => { core.addManual(title, shown, type === 'task'); draw(); }, 'name', 'activity');
    settings = () => askFill(text, text('settings'), text('fillLabel'), core.getFill(), core.setFill, settingsExtra());
    draw();
    scroll.scrollTop = view.scroll ?? 0;
    ready = true;
    setInterval(() => { if (!document.hidden) draw(); }, 1000);
    // the running timers, more often: at once a second they would skip seconds
    setInterval(() => { for (const [id, c] of cards) if (core.isTimed(id)) write(c.time, clock(core.elapsed(id))); }, 200);
  }

  // One Practice Room's Playlists: each playlist is an area of tasks, its songs are tasks. It draws its own cards from these.
  const tasksApi = {
    areas: core.areas, list: core.list, history: core.history, isTasks: core.isTasks, tick: core.tick, untick: core.untick,
    addArea: (name, color) => core.addArea(name, color, 'tasks'), renameArea: core.renameArea, setAreaColor: core.setAreaColor, removeArea: core.removeArea,
    addTask: (title, area) => core.addManual(title, area, true), best: BEST, rename: core.rename, remove: core.remove, setArea: core.setArea, swatches: SWATCHES, white: WHITE,
  };
  root.Learn2learn = { tasks: tasksApi, setActive: core.setActive, timing: core.timing, mount, askNew: () => ask(), askSettings: () => settings(), manageAreas: () => manage(), showArea: (id) => show(id), askNewArea: () => askArea(), initArea: (set, dry) => init(set, dry), exportData: () => core.exportData(), importData: (data, mode, dry) => load(data, mode, dry) };
})(typeof window !== 'undefined' ? window : globalThis);
