// Node unit tests for several profiles (issue #12, lib/profiles.js). No browser.
// Run: node dev-tests/unit-profiles.js
let failures = 0;
const check = (c, m) => { console.log((c ? '  PASS ' : '  FAIL ') + m); if (!c) failures++; };
const eq = (a, b, m) => { const x = JSON.stringify(a), y = JSON.stringify(b); check(x === y, m); if (x !== y) console.log('    got  ' + x + '\n    want ' + y); };

globalThis.self = globalThis;
// a fake chrome.storage.local (values are copied, like the real one) and a one-at-a-time lock
let store = {}, writes = 0;
const copy = o => JSON.parse(JSON.stringify(o));
globalThis.chrome = { storage: { local: {
  get: async k => { await null; const o = {}; (Array.isArray(k) ? k : [k]).forEach(x => { if (x in store) o[x] = copy(store[x]); }); return o; },
  set: async v => { await null; writes++; Object.assign(store, copy(v)); }
} } };
let chain = Promise.resolve();
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: { locks: { request: (_, fn) => { const r = chain.then(fn); chain = r.catch(() => {}); return r; } } } });

require('../lib/defaults.js');
const P = require('../lib/profiles.js');
const JAA = globalThis.JAA;
const OLD = () => ({
  profile: { firstName: 'Alex', email: 'alex@example.com', salaryExpectation: '100', eeo: { gender: 'Female' }, toneNotes: 'direct', summary: 'Backend engineer', skills: ['Go'], workHistory: [{ company: 'Northwind', title: 'Engineer', end: 'Present' }], expVersion: 2, custom: 'kept' },
  answerBank: [{ q: 'Why us?', a: 'Backend' }], resume: { name: 'backend.pdf', size: 3, dataUrl: 'data:application/pdf;base64,QUJD' }, resumeMaster: { name: 'backend.pdf', blocks: [] },
  applications: [{ key: 'k' }], settings: { model: 'm' }, dataVersion: 5
});
const reset = s => { store = copy(s); writes = 0; };

(async () => {
  console.log('migration: existing data becomes Default');
  reset(OLD());
  await P.ensure();
  const { profiles, ...rest } = store;
  eq(rest, OLD(), 'no existing key is moved or changed (an older version still reads all of it)');
  eq([profiles.active, profiles.list.map(p => p.name)], ['default', ['Default']], 'one profile called Default, active');
  await P.ensure();
  eq(store.profiles, profiles, 'running it again changes nothing');
  let all = await JAA.loadAll();
  check(all.profileId === 'default' && all.profile.firstName === 'Alex' && all.answerBank.length === 1 && all.resume.name === 'backend.pdf', 'loadAll returns the old data as profile "default"');

  console.log('\ncreate, edit and switch');
  const made = await P.create('  Data   engineer ');
  check(made.ok && store.profiles.active === made.id, 'the new profile is active');
  eq(store.profiles.list.map(p => p.name), ['Default', 'Data engineer'], 'name is tidied');
  eq(store.profile, OLD().profile, 'it starts as a copy');
  await P.update('', b => ({ profile: Object.assign({}, b.profile, { summary: 'Data engineer', skills: ['SQL'], email: 'new@example.com' }), answerBank: [{ q: 'Why us?', a: 'Data' }], resume: { name: 'data.pdf', size: 3, dataUrl: 'data:application/pdf;base64,REVG' }, resumeMaster: null }));
  writes = 0;
  await P.switchTo('default');
  check(writes === 1, 'a switch is a single storage write');
  all = await JAA.loadAll();
  eq([all.profile.summary, all.profile.skills, all.answerBank[0].a, all.resume.name, store.resumeMaster.name], ['Backend engineer', ['Go'], 'Backend', 'backend.pdf', 'backend.pdf'], 'Default has its own resume, skills and answers back');
  check(all.profile.email === 'new@example.com', 'contact details are shared');
  eq([all.profile.salaryExpectation, all.profile.eeo.gender, all.profile.toneNotes, all.profile.custom], ['100', 'Female', 'direct', 'kept'], 'salary, EEO, writing style and unknown fields are shared');
  check(!('email' in store.profilesParked[made.id].profile), 'shared fields are stored once');
  await P.switchTo(made.id);
  all = await JAA.loadAll();
  eq([all.profile.summary, all.answerBank[0].a, all.resume.name], ['Data engineer', 'Data', 'data.pdf'], 'Fill now reads the other profile\'s resume and answers');
  eq(store.applications, OLD().applications, 'the tracker is untouched');

  console.log('\nwrites from an old tab go to the right profile');
  await P.update('default', b => ({ answerBank: b.answerBank.concat([{ q: 'Notice?', a: '2 weeks' }]) }));
  check(store.answerBank.length === 1 && store.profilesParked.default.answerBank.length === 2, 'an answer learned on a page filled with Default goes to Default');
  await P.update('default', b => ({ profile: Object.assign({}, b.profile, { summary: 'Edited in old tab', phone: '555-0100' }) }));
  check(store.profile.summary === 'Data engineer' && store.profilesParked.default.profile.summary === 'Edited in old tab', 'role fields saved in the old profile only');
  check(store.profile.phone === '555-0100', 'shared fields saved for all');
  await Promise.all([P.switchTo('default'), P.update('default', b => ({ answerBank: b.answerBank.concat([{ q: 'x', a: 'y' }]) })), P.update(made.id, () => ({ answerBank: [{ q: 'z', a: 'z' }] })), P.switchTo(made.id)]);
  eq([store.answerBank.length, store.profilesParked.default.answerBank.length, store.profiles.active], [1, 3, made.id], 'switches and writes at the same moment do not mix');

  console.log('\nnames and delete');
  check(!(await P.create('data ENGINEER')).ok, 'duplicate name refused');
  check(!(await P.create('   ')).ok, 'empty name refused');
  check((await P.rename('default', 'Backend')).ok && store.profiles.list[0].name === 'Backend', 'rename');
  const before = copy(store);
  check((await P.remove(made.id)).ok && store.profiles.active === 'default' && store.profile.summary === 'Edited in old tab' && !store.profilesParked[made.id], 'deleting the active profile switches to another');
  check((await P.update(made.id, () => ({ answerBank: [] }))).gone === true && store.answerBank.length === 3, 'a late write to a deleted profile is dropped');
  check(!(await P.remove('default')).ok, 'the last profile can\'t be deleted');

  console.log('\nbackups');
  reset(before);
  const snap = { profile: copy(store.profile), answerBank: copy(store.answerBank), profiles: copy(store.profiles), profilesParked: P.withoutFiles(store.profilesParked) };
  check(!('resume' in snap.profilesParked.default), 'snapshots leave resume files out');
  await P.update('default', () => ({ answerBank: [] }));
  await P.switchTo('default');
  const third = await P.create('Third');
  await P.restore(snap, { settings: { model: 'restored' } });
  check(store.profiles.active === made.id && store.answerBank[0].a === 'z' && store.profilesParked.default.answerBank.length === 3, 'every profile\'s answers come back');
  check(store.resume.name === 'data.pdf' && store.profilesParked.default.resume.name === 'backend.pdf', 'each profile keeps its own resume file');
  check(store.profiles.list.some(p => p.id === third.id) && !!store.profilesParked[third.id], 'a profile made after the backup is kept');
  check(store.settings.model === 'restored', 'settings come back in the same write');
  await P.restore({ profile: { firstName: 'Old', summary: 'From 0.6' }, answerBank: [{ q: 'o', a: 'o' }] });
  check(store.profiles.active === 'default' && store.profile.summary === 'From 0.6' && store.profilesParked[made.id].profile.summary === 'Data engineer', 'a backup from before profiles goes into Default; the others stay');

  console.log('\nfiles made for a job');
  const files = [{ id: 1, jobKey: 'j', createdAt: 1 }, { id: 2, jobKey: 'j', createdAt: 2, profileId: 'p2' }];
  check(JAA.madeFor(files, 'j', 'default').id === 1 && JAA.madeFor(files, 'j', undefined).id === 1, 'an older tailored resume belongs to Default');
  check(JAA.madeFor(files, 'j', 'p2').id === 2 && JAA.madeFor(files, 'j', 'p3') === null, 'another profile\'s tailored resume is never picked');

  console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
  process.exit(failures ? 1 : 0);
})();
