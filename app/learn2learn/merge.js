// Combining histories: an imported file (merge, replace) and an area link (applyLink). Pure: no DOM, no storage.
// A state is { areas: [area], items: { id: item }, deleted: { id: when }, fill, fillAt } (see learn2learn.js).
// Practice time is kept per device (item.by: day -> device -> ms, item.totals: device -> ms), so that merging takes
// each device's latest count and adds them: the same file imported twice changes nothing.
(() => {
  const DAY = 864e5, DAY_STARTS = 4, KEPT = 400;
  const STRENGTH = DAY;   // as in learn2learn.js
  const MAX_NAME = 80;

  // The practice day of a time: the date 4 hours earlier, in local time.
  const dayOf = (ms) => {
    const d = new Date(ms);
    d.setHours(d.getHours() - DAY_STARTS);
    return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
  };
  const noon = (day) => { const [y, m, d] = day.split('-').map(Number); return new Date(y, m - 1, d, 12).getTime(); };
  const sum = (object) => Object.values(object ?? {}).reduce((a, b) => a + b, 0);
  const copy = (value) => JSON.parse(JSON.stringify(value));
  const same = (a, b) => (a ?? '').toLowerCase() === (b ?? '').toLowerCase();

  // ---------- A file from outside ----------
  const isObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
  const safeKey = (k) => k.length <= 100 && !['__proto__', 'constructor', 'prototype'].includes(k);
  const num = (v, fallback = 0) => (Number.isFinite(v) && v >= 0 ? v : fallback);
  const isDay = (k) => /^\d{4}-\d{1,2}-\d{1,2}$/.test(k);
  const table = (value, key, clean) => Object.fromEntries(Object.entries(isObject(value) ? value : {})
    .filter(([k]) => key(k)).map(([k, v]) => [k, clean(v)]).filter(([, v]) => v !== undefined));
  const times = (v) => table(v, safeKey, (n) => num(n));
  const marks = (v, keys) => Object.fromEntries(keys.filter((k) => v?.[k]).map((k) => [k, v[k]]));
  const history = (v, keys) => ({ ...(isObject(v.edited) && { edited: times(marks(v.edited, keys)) }), ...(isObject(v.own) && { own: Object.fromEntries(keys.filter((k) => v.own[k]).map((k) => [k, true])) }), ...(num(v.linked) && { linked: v.linked }) });

  function cleanArea(a) {
    if (!isObject(a) || typeof a.id !== 'string' || !safeKey(a.id) || typeof a.name !== 'string') return undefined;
    return { id: a.id, name: a.name.slice(0, MAX_NAME), ...(Number.isInteger(a.color) && a.color >= 1 && a.color <= 10 && { color: a.color }), ...(a.type === 'tasks' && { type: 'tasks' }), ...history(a, ['name', 'color']) };
  }
  function cleanItem(v) {
    if (!isObject(v)) return undefined;
    const item = {
      level: Math.min(1, num(v.level)), at: num(v.at), day: typeof v.day === 'string' && isDay(v.day) ? v.day : '', ms: num(v.ms), days: num(v.days), total: num(v.total),
      log: table(v.log, isDay, (n) => num(n)), by: table(v.by, isDay, times), totals: times(v.totals),
      marks: (Array.isArray(v.marks) ? v.marks : []).filter((m) => Array.isArray(m) && m.length === 3 && m.every(Number.isFinite)).slice(-KEPT),
      ...history(v, ['title', 'fill', 'area']),
    };
    if (typeof v.title === 'string') item.title = v.title.slice(0, MAX_NAME);
    if (typeof v.area === 'string') item.area = v.area;
    if (v.task === true) item.task = true;
    if (Number.isFinite(v.strength) && v.strength >= 0) item.strength = v.strength;
    if (num(v.made)) item.made = v.made;
    if (Number.isFinite(v.fill) && v.fill >= 5 && v.fill <= 120) item.fill = v.fill;
    if (isObject(v.spans)) item.spans = table(v.spans, isDay, (list) => (Array.isArray(list) ? list.filter((s) => Array.isArray(s) && s.length === 2 && s.every(Number.isFinite)) : undefined));
    return item;
  }
  // The state in an exported file, or null if it is not one. Anything unexpected in it is left out.
  function clean(data) {
    if (data?.app !== 'learn2learn' || data.format !== 1) return null;
    return {
      areas: (Array.isArray(data.areas) ? data.areas : []).map(cleanArea).filter(Boolean),
      items: table(data.items, safeKey, cleanItem),
      deleted: times(data.deleted),
      fill: Number.isFinite(data.fill) && data.fill >= 5 && data.fill <= 120 ? data.fill : null,
      fillAt: num(data.fillAt),
    };
  }

  // ---------- Merging ----------
  // A name, colour, area or minutes: the latest change wins (a tie: the same one on both sides).
  function latest(a, b, field) {
    const at = (x) => x.edited?.[field] ?? 0;
    if (at(a) !== at(b)) return at(a) > at(b) ? a[field] : b[field];
    return String(a[field] ?? '') >= String(b[field] ?? '') ? a[field] : b[field];
  }
  function fields(out, a, b, names) {
    for (const field of names) {
      const value = latest(a, b, field);
      if (value === undefined) delete out[field];
      else out[field] = value;
    }
    for (const key of ['edited', 'own']) {
      const merged = { ...a[key] };
      for (const [k, v] of Object.entries(b[key] ?? {})) merged[k] = key === 'own' ? true : Math.max(v, merged[k] ?? 0);
      if (Object.keys(merged).length) out[key] = merged;
    }
    const linked = Math.max(a.linked ?? 0, b.linked ?? 0);
    if (linked) out.linked = linked;
    return out;
  }

  // Both histories of an activity in one.
  function mergeItem(a, b, fill, playlist) {
    const own = !!(a.task || b.task), task = own || playlist;
    const by = copy(a.by ?? {});
    for (const [day, devices] of Object.entries(b.by ?? {})) {
      by[day] ??= {};
      for (const [device, ms] of Object.entries(devices)) by[day][device] = Math.max(by[day][device] ?? 0, ms);
    }
    const totals = { ...a.totals };
    for (const [device, ms] of Object.entries(b.totals ?? {})) totals[device] = Math.max(totals[device] ?? 0, ms);
    const days = Object.keys(by).sort((x, y) => noon(x) - noon(y)).slice(-KEPT);
    for (const day of Object.keys(by)) if (!days.includes(day)) delete by[day];
    const log = Object.fromEntries(days.map((day) => [day, sum(by[day])]));

    // has all of the merged history: its bar is the right one as it is
    const complete = (x) => days.every((day) => x.by?.[day] && Object.entries(by[day]).every(([device, ms]) => (x.by[day][device] ?? -1) >= ms));
    const [older, newer] = a.at <= b.at ? [a, b] : [b, a];
    const whole = [newer, older].find(complete);
    let state;
    if (whole) {
      state = { level: whole.level, at: whole.at, days: whole.days, marks: copy(whole.marks), ...(whole.strength !== undefined && { strength: whole.strength }) };
    } else {   // worked out again, a practice day at a time
      const when = {};
      for (const [, at] of [...a.marks, ...b.marks]) { const day = dayOf(at); when[day] = Math.max(when[day] ?? 0, at); }
      const count = Math.max(a.days, b.days, days.length);
      let level = 0, at = 0, strength = count - days.length;   // of the days no longer kept, one each
      const app = a.title === undefined && b.title === undefined;   // One Practice Room: no slower forgetting for these
      const replayed = days.map((day) => {
        const t = when[day] ?? noon(day);
        const left = strength > 0 && at ? level * Math.exp(-Math.max(0, t - at) / ((app ? 1 : strength) * STRENGTH)) : 0;
        level = Math.min(1, left + (task || !log[day] ? 1 : log[day] / (fill * 60e3)));
        at = t;
        strength = strength ? strength + 4 * left * (1 - left) : 1;   // as add() in learn2learn.js
        return [level, at, strength];
      });
      state = { level, at, days: count, strength, marks: replayed };
    }
    const spans = {};
    for (const [day, list] of [...Object.entries(a.spans ?? {}), ...Object.entries(b.spans ?? {})]) (spans[day] ??= []).push(...list);
    for (const day of Object.keys(spans)) {
      spans[day] = spans[day].sort((x, y) => x[0] - y[0]).reduce((out, [from, to]) => {
        const last = out.at(-1);
        if (last && from <= last[1]) last[1] = Math.max(last[1], to);
        else out.push([from, to]);
        return out;
      }, []);
    }
    const last = days.at(-1) ?? '';
    const out = { ...state, day: last, ms: log[last] ?? 0, total: sum(totals), log, by, totals };
    if (Object.keys(spans).length) out.spans = spans;
    const made = Math.min(a.made ?? Infinity, b.made ?? Infinity);
    if (made !== Infinity) out.made = made;
    if (own) out.task = true;
    return fields(out, a, b, ['title', 'fill', 'area']);
  }

  // Theirs into mine. ids: the ones that changed, as two things of the same name became one (the smaller id stays, so
  // that both devices end with the same).
  function merge(mine, theirs, defaultFill) {
    const a = copy(mine), b = copy(theirs), ids = new Map();
    const rename = (side, from, to) => {
      ids.set(from, to);
      const area = side.areas.find((x) => x.id === from);
      if (area) { area.id = to; for (const item of Object.values(side.items)) if (item.area === from) item.area = to; }
      else { side.items[to] = side.items[from]; delete side.items[from]; }
    };
    for (const theirArea of [...b.areas]) {
      if (a.areas.some((x) => x.id === theirArea.id)) continue;
      const twin = a.areas.find((x) => same(x.name, theirArea.name) && x.type === theirArea.type && !b.areas.some((y) => y.id === x.id));
      if (!twin) continue;
      if (twin.id < theirArea.id) rename(b, theirArea.id, twin.id);
      else rename(a, twin.id, theirArea.id);
    }
    for (const [id, item] of Object.entries(b.items)) {
      if (a.items[id] || !item.area || item.title === undefined) continue;
      const twin = Object.keys(a.items).find((key) => !b.items[key] && a.items[key].area === item.area && !a.items[key].task === !item.task && same(a.items[key].title, item.title));
      if (!twin) continue;
      if (twin < id) rename(b, id, twin);
      else rename(a, twin, id);
    }

    const fill = b.fillAt > a.fillAt ? b.fill : a.fill;
    const areas = new Map(a.areas.map((x) => [x.id, x]));
    for (const area of b.areas) {
      const known = areas.get(area.id);
      areas.set(area.id, known ? fields({ ...known }, known, area, ['name', 'color']) : area);
    }
    const items = {};
    for (const id of new Set([...Object.keys(a.items), ...Object.keys(b.items)].sort())) {
      const x = a.items[id], y = b.items[id];
      if (!x || !y) { items[id] = x ?? y; continue; }
      const own = latest(x, y, 'fill') ?? fill ?? defaultFill;
      items[id] = mergeItem(x, y, own, areas.get(latest(x, y, 'area'))?.type === 'tasks');
    }
    // Deleted on one side: it goes, unless it was practised after that (never practised: made after).
    const deleted = { ...a.deleted };
    for (const [id, when] of Object.entries(b.deleted)) deleted[id] = Math.max(when, deleted[id] ?? 0);
    for (const [id, item] of Object.entries(items)) {
      if (!(id in deleted)) continue;
      if (deleted[id] >= item.at) delete items[id];
      else delete deleted[id];
    }
    for (const id of areas.keys()) {
      if (!(id in deleted)) continue;
      if (Object.values(items).some((item) => item.area === id)) delete deleted[id];   // one of its activities stays
      else areas.delete(id);
    }
    const state = { areas: [...areas.values()].sort((x, y) => (x.id < y.id ? -1 : 1)), items, deleted, fill, fillAt: Math.max(a.fillAt, b.fillAt) };
    return { state, ids };
  }

  // ---------- A link ----------
  // Sets up or updates the area of a link (link.js). `newId(kind)` makes an id, `typeName` is the type as the user reads
  // it. A link with ids updates what it made before, except what the user changed; one without only adds what is missing.
  function applyLink(before, set, { now, typeName, newId }) {
    const state = copy(before), ids = new Map(), date = set.date ?? 0, type = set.type === 'tasks' ? 'tasks' : undefined;
    const fits = (area) => area.type === type;
    let area = set.areaId ? state.areas.find((a) => a.id === set.areaId && fits(a)) : undefined;
    const known = !!area;
    let name = set.area, existing = !!area;
    while (!area) {
      const named = state.areas.find((a) => same(a.name, name));
      if (!named) break;
      if (fits(named)) { area = named; existing = true; } else name += ` (${typeName ?? set.type})`;
    }
    if (area && !known && set.areaId && !state.areas.some((a) => a.id === set.areaId)) {   // theirs from now on
      ids.set(area.id, set.areaId);
      for (const item of Object.values(state.items)) if (item.area === area.id) item.area = set.areaId;
      area.id = set.areaId;
      area.own = { name: true, color: true };
    }
    if (!area) {
      const id = set.areaId && !state.areas.some((a) => a.id === set.areaId) ? set.areaId : newId('area');
      area = { id, name, ...(set.color && { color: set.color }), ...(type && { type }), ...(date && { linked: date, edited: { name: date, color: date } }) };
      state.areas.push(area);
      delete state.deleted[id];
    } else if (known && date > (area.linked ?? 0)) {
      if (!area.own?.name) { area.name = set.area; area.edited = { ...area.edited, name: date }; }
      if (!area.own?.color && set.color) { area.color = set.color; area.edited = { ...area.edited, color: date }; }
      area.linked = date;
    }

    for (const { title, fill, id } of set.activities) {
      let item = id ? state.items[id] : undefined;
      const mine = !item && Object.keys(state.items).find((key) => state.items[key].area === area.id && same(state.items[key].title, title));
      if (mine) {
        item = state.items[mine];
        if (id) {   // theirs from now on, with what the user chose
          ids.set(mine, id);
          state.items[id] = item;
          delete state.items[mine];
          item.own = { ...item.own, title: true, fill: true };
        }
      } else if (!item) {
        const key = id ?? newId('manual');
        item = state.items[key] = { title, made: now, level: 0, at: now, day: '', ms: 0, days: 0, total: 0, log: {}, by: {}, totals: {}, marks: [], area: area.id,
          ...(!type && fill >= 5 && fill <= 120 && { fill }), ...(date && { linked: date, edited: { title: date, fill: date } }) };
        delete state.deleted[key];
      } else if (date > (item.linked ?? 0)) {
        if (!item.own?.title) { item.title = title; item.edited = { ...item.edited, title: date }; }
        if (!item.own?.fill && !type && fill >= 5 && fill <= 120) { item.fill = fill; item.edited = { ...item.edited, fill: date }; }
        item.linked = date;
      }
    }
    return { state, ids, area: area.id, existing };
  }

  // What changes from one state to another: how many areas and activities are new, updated, deleted.
  function diff(before, after, ids = new Map()) {
    const count = (a, b, of) => {
      const was = new Map(Object.entries(a).map(([id, v]) => [ids.get(id) ?? id, v]));
      const is = Object.entries(b);
      return {
        added: is.filter(([id]) => !was.has(id)).length,
        updated: is.filter(([id, v]) => was.has(id) && of(was.get(id)) !== of(v)).length,
        deleted: [...was.keys()].filter((id) => !(id in b)).length,
      };
    };
    const byId = (areas) => Object.fromEntries(areas.map((a) => [a.id, a]));
    const activity = (item) => JSON.stringify([item.title, ids.get(item.area) ?? item.area ?? '', item.fill, item.total, Object.entries(item.log).sort()]);
    return { activities: count(before.items, after.items, activity), areas: count(byId(before.areas), byId(after.areas), (a) => JSON.stringify([a.name, a.color])) };
  }

  const api = { dayOf, clean, merge, applyLink, diff };
  if (typeof module !== 'undefined') module.exports = api;
  else window.Merge = api;
})();
