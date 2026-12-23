/* Several named profiles (issue #12). Used by the background worker and the extension's own pages.
 *
 * The ACTIVE profile stays in the storage keys the extension has always read (`profile`, `answerBank`,
 * `resume`, `resumeMaster`), so nothing that reads them needs to know about profiles, and an older version
 * still finds the active one. The other profiles are parked beside it:
 *   profiles:       { active: id, list: [{ id, name, createdAt }] }
 *   profilesParked: { [id]: { profile: { role fields only }, answerBank, resume, resumeMaster } }
 * Contact details, links, work authorization, EEO, salary, writing style, settings and the tracker are
 * shared: they exist once, in `profile` / `settings` / `applications`.
 *
 * Every write to profile data goes through update(), which takes a lock shared by all extension pages and
 * the worker and finds the right place for that profile, so an old tab can't write into another profile. */
(function (g) {
  'use strict';
  const JAA = g.JAA = g.JAA || {};
  const DEFAULT_ID = 'default';
  // what an import reads from a resume; every other profile field is shared
  const ROLE_FIELDS = ['summary', 'resumeText', 'currentEmployer', 'currentTitle', 'currentStartDate', 'yearsExperience',
    'workHistory', 'expVersion', 'legacyCurrent', 'education', 'educationList', 'projects', 'skills', 'certifications', 'languages'];
  const FLAT = ['profile', 'answerBank', 'resume', 'resumeMaster'];
  const KEYS = FLAT.concat(['profiles', 'profilesParked']);
  const own = (o, k) => !!o && Object.prototype.hasOwnProperty.call(o, k);

  const roleOf = p => { const o = {}; ROLE_FIELDS.forEach(k => { if (own(p, k)) o[k] = p[k]; }); return o; };
  const sharedOf = p => { const o = Object.assign({}, p || {}); ROLE_FIELDS.forEach(k => { delete o[k]; }); return o; };

  // missing or damaged index = one profile called Default
  function index(raw) {
    const seen = new Set();
    const list = (raw && Array.isArray(raw.list) ? raw.list : []).filter(p => p && p.id && !seen.has(p.id) && seen.add(p.id))
      .map(p => ({ id: String(p.id), name: String(p.name || 'Profile'), createdAt: p.createdAt || 0 }));
    if (!list.length) list.push({ id: DEFAULT_ID, name: 'Default', createdAt: 0 });
    return { active: list.some(p => p.id === (raw && raw.active)) ? raw.active : list[0].id, list };
  }
  const cleanName = s => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, 40);
  function nameError(idx, name, exceptId) {
    if (!name) return 'Give the profile a name.';
    if (idx.list.some(p => p.id !== exceptId && p.name.toLowerCase() === name.toLowerCase())) return `You already have a profile called "${name}".`;
    return '';
  }

  /* ---- pure steps: storage contents in -> { patch } to store, or { error } ---- */
  const flatBundle = st => ({ profile: roleOf(st.profile), answerBank: st.answerBank || [], resume: st.resume || null, resumeMaster: st.resumeMaster || null });
  // one profile's data as the rest of the code expects it (shared + role fields together)
  function bundleOf(st, id) {
    const idx = index(st.profiles);
    if (id === idx.active) return { profile: st.profile || {}, answerBank: st.answerBank || [], resume: st.resume || null, resumeMaster: st.resumeMaster || null };
    const b = (st.profilesParked || {})[id] || {};
    return { profile: Object.assign(sharedOf(st.profile), b.profile || {}), answerBank: b.answerBank || [], resume: b.resume || null, resumeMaster: b.resumeMaster || null };
  }
  // changes: any of { profile, answerBank, resume, resumeMaster } for profile `id`
  function applyTo(st, id, changes) {
    const patch = {};
    if (id === index(st.profiles).active) { FLAT.forEach(k => { if (own(changes, k)) patch[k] = changes[k]; }); return patch; }
    const parked = Object.assign({}, st.profilesParked || {});
    const b = Object.assign({}, parked[id] || {});
    ['answerBank', 'resume', 'resumeMaster'].forEach(k => { if (own(changes, k)) b[k] = changes[k]; });
    if (own(changes, 'profile')) {
      b.profile = roleOf(changes.profile);
      patch.profile = Object.assign(sharedOf(changes.profile), roleOf(st.profile)); // shared fields exist once
    }
    parked[id] = b;
    patch.profilesParked = parked;
    return patch;
  }
  function switched(st, id) {
    const idx = index(st.profiles);
    if (!idx.list.some(p => p.id === id)) return { error: 'That profile no longer exists.' };
    if (id === idx.active) return { patch: {} };
    const parked = Object.assign({}, st.profilesParked || {});
    const next = bundleOf(st, id);
    parked[idx.active] = flatBundle(st);
    delete parked[id];
    return { patch: Object.assign(next, { profiles: { active: id, list: idx.list }, profilesParked: parked }) };
  }
  // a new profile starts as a copy of the active one and becomes active
  function created(st, name, id, now) {
    const idx = index(st.profiles);
    name = cleanName(name);
    const error = nameError(idx, name);
    if (error) return { error };
    const parked = Object.assign({}, st.profilesParked || {}, { [idx.active]: flatBundle(st) });
    return { patch: { profiles: { active: id, list: idx.list.concat([{ id, name, createdAt: now }]) }, profilesParked: parked } };
  }
  function renamed(st, id, name) {
    const idx = index(st.profiles);
    name = cleanName(name);
    const error = idx.list.some(p => p.id === id) ? nameError(idx, name, id) : 'That profile no longer exists.';
    if (error) return { error };
    return { patch: { profiles: { active: idx.active, list: idx.list.map(p => p.id === id ? Object.assign({}, p, { name }) : p) } } };
  }
  function removed(st, id) {
    const idx = index(st.profiles);
    if (!idx.list.some(p => p.id === id)) return { error: 'That profile no longer exists.' };
    if (idx.list.length < 2) return { error: 'You need at least one profile.' };
    const list = idx.list.filter(p => p.id !== id);
    const patch = id === idx.active ? switched(st, list[0].id).patch : { profilesParked: Object.assign({}, st.profilesParked || {}) };
    delete patch.profilesParked[id];
    patch.profiles = { active: id === idx.active ? list[0].id : idx.active, list };
    return { patch };
  }

  /* ---- backups ---- */
  // snapshots leave resume files out (they are big); restored() keeps the files that are saved now
  function withoutFiles(parked) {
    const out = {};
    Object.keys(parked || {}).forEach(id => { const b = Object.assign({}, parked[id]); delete b.resume; delete b.resumeMaster; out[id] = b; });
    return out;
  }
  /* Profile data from a backup, put over what is stored now. A profile that the backup doesn't know is kept,
   * never deleted. A backup from before profiles existed goes into Default. */
  function restored(st, data) {
    const now = index(st.profiles);
    const hasIndex = !!(data.profiles && Array.isArray(data.profiles.list) && data.profiles.list.length);
    const legacyId = now.list.some(p => p.id === DEFAULT_ID) ? DEFAULT_ID : now.active;
    const then = hasIndex ? index(data.profiles) : { active: legacyId, list: now.list.filter(p => p.id === legacyId) };
    const ids = new Set(then.list.map(p => p.id));
    const list = then.list.concat(now.list.filter(p => !ids.has(p.id)));
    const bundles = {};
    list.forEach(({ id }) => {
      const cur = now.list.some(p => p.id === id) ? bundleOf(st, id) : { profile: {}, answerBank: [], resume: null, resumeMaster: null };
      const b = { profile: roleOf(cur.profile), answerBank: cur.answerBank, resume: cur.resume, resumeMaster: cur.resumeMaster };
      const src = !ids.has(id) ? null : id === then.active ? data : (data.profilesParked || {})[id];
      if (src) {
        if (src.profile) b.profile = roleOf(src.profile);
        if (Array.isArray(src.answerBank)) b.answerBank = src.answerBank;
        if (src.resume) {
          b.resumeMaster = src.resumeMaster || (cur.resume && cur.resume.dataUrl === src.resume.dataUrl ? cur.resumeMaster : null);
          b.resume = src.resume;
        }
      }
      bundles[id] = b;
    });
    const act = bundles[then.active];
    delete bundles[then.active];
    return { profile: Object.assign(sharedOf(data.profile || st.profile), act.profile), answerBank: act.answerBank, resume: act.resume, resumeMaster: act.resumeMaster,
      profiles: { active: then.active, list }, profilesParked: bundles };
  }

  /* ---- storage ---- */
  // one lock for the worker and every extension page (Web Locks are shared per origin)
  const lock = fn => navigator.locks.request('jaa-profiles', fn);
  // each change is one storage write, so a crash can't leave half a switch behind
  const change = step => lock(async () => {
    const r = step(await chrome.storage.local.get(KEYS));
    if (r.error) return { ok: false, error: r.error };
    if (Object.keys(r.patch).length) await chrome.storage.local.set(r.patch);
    return Object.assign({ ok: true }, r.out);
  });
  /* Read-modify-write one profile. id empty = the active one. fn(bundle) returns the parts to change (or null).
   * Resolves to { ok, changes }, or { ok: false, gone: true } when that profile was deleted meanwhile. */
  function update(id, fn) {
    return lock(async () => {
      const st = await chrome.storage.local.get(KEYS);
      const idx = index(st.profiles);
      id = id || idx.active;
      if (!idx.list.some(p => p.id === id)) return { ok: false, gone: true, error: 'That profile was deleted.' };
      const changes = fn(bundleOf(st, id)) || {};
      const patch = applyTo(st, id, changes);
      if (Object.keys(patch).length) await chrome.storage.local.set(patch);
      return { ok: true, changes };
    });
  }

  JAA.profiles = {
    DEFAULT_ID, ROLE_FIELDS, index, withoutFiles, update,
    // for unit tests
    steps: { bundleOf, applyTo, switched, created, renamed, removed, restored },
    list: async () => Object.assign({ ok: true }, index((await chrome.storage.local.get('profiles')).profiles)),
    ensure: () => change(st => ({ patch: { profiles: index(st.profiles) } })),
    switchTo: id => change(st => switched(st, id)),
    create: name => change(st => { const now = Date.now(); const id = 'p' + now.toString(36); return Object.assign(created(st, name, id, now), { out: { id } }); }),
    rename: (id, name) => change(st => renamed(st, id, name)),
    remove: id => change(st => removed(st, id)),
    restore: (data, extra) => change(st => ({ patch: Object.assign({}, extra, restored(st, data)) }))
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = JAA.profiles;
})(typeof self !== 'undefined' ? self : globalThis);
