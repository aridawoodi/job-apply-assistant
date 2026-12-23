// Several profiles (issue #12) with the real extension loaded in an installed Chrome.
//  A) one profile: no picker anywhere; Options offers "+ New profile"
//  B) create in Options, change skills/resume/answers, switch in the popup
//  C) Fill on a (mock) Lever page uses the chosen profile's resume and saved answer, and the tracker records it
//  D) the in-page picker switches; an answer typed on a page filled earlier goes to the profile that filled it
//  E) an Options tab with unsaved edits, opened before a switch, saves into its own profile
//  F) a job posting shows how well each profile matches, and offers the better one
//  G) delete a profile
// Needs no npm packages: it drives Chrome over a pipe. Every web request is answered here or blocked.
// Run: node dev-tests/e2e-profiles.js      (CHROME=/path/to/chrome, SHOTS=/folder for screenshots)
const { spawn } = require('child_process');
const fs = require('fs'), os = require('os'), path = require('path');
const EXT = path.resolve(__dirname, '..');
const CHROME = process.env.CHROME || (process.platform === 'darwin' ? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' : 'google-chrome');
let failures = 0;
const check = (c, m) => { console.log((c ? '  PASS ' : '  FAIL ') + m); if (!c) failures++; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const JOB = 'https://jobs.lever.co/examplelabs/cccc-3333/apply';
const POSTING = 'https://jobs.lever.co/examplelabs/dddd-4444';
const AD = '<!doctype html><title>Example Labs - Data Engineer</title><div class="posting-headline"><h2>Data Engineer</h2></div><div data-qa="job-description"><p>' + 'We need a data engineer who builds pipelines with Python, SQL, Airflow, Spark, Snowflake and dbt. '.repeat(5) + '</p></div>';
const li = (label, field) => `<li class="application-question"><label><div class="application-label">${label}</div><div class="application-field">${field}</div></label></li>`;
const PAGE = `<!doctype html><title>Example Labs - Analytics Engineer</title><div class="posting-headline"><h2>Analytics Engineer</h2></div>
<form id="application-form" method="POST"><ul>${li('Resume/CV', '<input type="file" name="resume">')}${li('Full name', '<input name="name" required>')}${li('Email', '<input name="email" type="email" required>')}
${li('What is your strongest technical area?', '<input name="cards[a][field0]">')}${li('Which conference did you last attend?', '<input name="cards[a][field1]">')}</ul><button type="submit">Submit application</button></form>`;
const file = (name, text) => ({ name, type: 'application/pdf', size: text.length, dataUrl: 'data:application/pdf;base64,' + Buffer.from(text).toString('base64') });

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jaa-profiles-'));
  const chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-pipe', '--enable-unsafe-extension-debugging', '--no-first-run', '--no-default-browser-check', '--user-data-dir=' + dir, '--window-size=1200,900', 'about:blank'], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
  let n = 0, buf = ''; const wait = new Map(), worlds = new Map(), dialogs = [], blocked = [];
  const cdp = (method, params = {}, sessionId) => new Promise((res, rej) => { const id = ++n; wait.set(id, { res, rej, method }); chrome.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + '\0'); });
  const on = m => {
    const s = m.sessionId, p = m.params;
    if (m.method === 'Runtime.executionContextCreated' && p.context.auxData.type === 'isolated' && /AI Job/.test(p.context.name)) worlds.set(s, p.context.id);
    if (m.method === 'Page.javascriptDialogOpening') { const a = dialogs.shift(); cdp('Page.handleJavaScriptDialog', { accept: a !== false, promptText: typeof a === 'string' ? a : undefined }, s).catch(() => {}); }
    if (m.method === 'Fetch.requestPaused') {
      const u = p.request.url;
      const web = u.startsWith(JOB) ? PAGE : u.startsWith(POSTING) ? AD : '';
      if (/^chrome-extension:/.test(u)) return void cdp('Fetch.continueRequest', { requestId: p.requestId }, s).catch(() => {});
      if (p.request.method === 'GET' && web) return void cdp('Fetch.fulfillRequest', { requestId: p.requestId, responseCode: 200, responseHeaders: [{ name: 'content-type', value: 'text/html' }], body: Buffer.from(web).toString('base64') }, s).catch(() => {});
      blocked.push(u); cdp('Fetch.failRequest', { requestId: p.requestId, errorReason: 'BlockedByClient' }, s).catch(() => {});
    }
  };
  chrome.stdio[4].on('data', d => { buf += d; let i; while ((i = buf.indexOf('\0')) >= 0) { const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); if (m.id) { const w = wait.get(m.id); wait.delete(m.id); m.error ? w.rej(new Error(w.method + ': ' + m.error.message)) : w.res(m.result); } else on(m); } });
  const evalIn = async (s, code, world) => {
    const r = await cdp('Runtime.evaluate', { expression: `(async()=>{${code}})()`, awaitPromise: true, returnByValue: true, userGesture: true, contextId: world ? worlds.get(s) : undefined }, s);
    if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception || {}).description || r.exceptionDetails.text);
    return r.result.value;
  };
  const until = async (s, cond, world, ms = 10000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (await evalIn(s, 'return !!(' + cond + ')', world)) return true; } catch (_) { /* reloading */ } await sleep(100); } return false; };
  const open = async url => {
    const { targetId } = await cdp('Target.createTarget', { url: 'about:blank' });
    const { sessionId: s } = await cdp('Target.attachToTarget', { targetId, flatten: true });
    await cdp('Page.enable', {}, s); await cdp('Runtime.enable', {}, s); await cdp('Fetch.enable', {}, s);
    await cdp('Page.navigate', { url }, s);
    return s;
  };
  const shot = async (s, name) => { if (!process.env.SHOTS) return; const { data } = await cdp('Page.captureScreenshot', {}, s); fs.writeFileSync(path.join(process.env.SHOTS, name + '.png'), Buffer.from(data, 'base64')); };
  const ready = s => until(s, "document.getElementById('saved') && document.getElementById('profHelp').textContent && document.getElementById('ver').textContent && state.base");

  try {
    const { id: ext } = await cdp('Extensions.loadUnpacked', { path: EXT });
    const page = p => `chrome-extension://${ext}/${p}`;
    let o = await open(page('options/options.html'));
    await ready(o);
    await evalIn(o, `await chrome.storage.local.set(${JSON.stringify({
      profile: { firstName: 'Alex', lastName: 'Morgan', email: 'alex@example.com', summary: 'Backend engineer', skills: ['Go'], expVersion: 2 },
      answerBank: [{ q: 'What is your strongest technical area?', a: 'Distributed backends', source: 'manual' }], resume: file('backend.pdf', '%PDF backend'),
      onboarding: { done: true }, uiPrefs: { privacySeen: true } })}); await chrome.storage.local.set({ settings: Object.assign({}, JAA.DEFAULT_SETTINGS, { useLLM: false }) }); location.reload();`);
    await sleep(500); await ready(o);

    console.log('A) one profile');
    check(await evalIn(o, "return document.getElementById('profPickWrap').hidden && !document.getElementById('profNew').hidden"), 'Options: no picker, only "+ New profile"');
    const pop = await open(page('popup/popup.html'));
    await until(pop, "document.getElementById('ver').textContent"); await sleep(300);
    check(await evalIn(pop, "return document.getElementById('profRow').hidden"), 'popup: no picker');
    await shot(o, '1-options-one');
    const g = await open(page('options/options.html#profile'));
    check(await until(g, "document.activeElement && document.activeElement.dataset.path === 'firstName'"), 'the gear still puts the cursor in the first profile field');

    console.log('\nB) create and switch');
    dialogs.push('Data engineer');
    await evalIn(o, "document.getElementById('profNew').click()");
    await until(o, "state.profileList.length === 2 && state.profileId !== 'default'"); await ready(o);
    check(await evalIn(o, "return state.profileList.map(p => p.name).join() === 'Default,Data engineer' && !document.getElementById('profPickWrap').hidden && state.profile.summary === 'Backend engineer'"), 'created as a copy, active, picker shown');
    await evalIn(o, `const i = document.querySelector('[data-path="summary"]'); i.value = 'Data engineer'; i.dispatchEvent(new Event('input', { bubbles: true })); state.answerBank[0].a = 'Data pipelines'; await save();
      await JAA.profiles.update('', () => ({ resume: ${JSON.stringify(file('data.pdf', '%PDF data'))} }));`);
    const dataId = await evalIn(o, 'return state.profileId');
    await shot(o, '2-options-two');
    check(await until(pop, "!document.getElementById('profRow').hidden || (location.reload(), false)"), 'popup shows the picker');
    await shot(pop, '3-popup');
    const pick = (s, id) => evalIn(s, `const e = document.getElementById('profPick'); e.value = '${id}'; e.dispatchEvent(new Event('change'))`);
    await pick(pop, 'default');
    check(await until(o, "state.base && state.profileId === 'default' && state.profile.summary === 'Backend engineer' && state.answerBank[0].a === 'Distributed backends'"), 'switching in the popup refreshes an open Options page');

    console.log('\nC) Fill uses the chosen profile');
    const fillPage = async () => { const s = await open(JOB); await until(s, 'window.JAA && JAA.run && JAA.panel', true); await evalIn(s, 'await JAA.run({})', true); return s; };
    const values = s => evalIn(s, "const f = document.forms[0]; return [f.name.value !== undefined ? f.elements['name'].value : '', f.elements['email'].value, f.elements['cards[a][field0]'].value, (f.elements['resume'].files[0] || {}).name].join('|')");
    const j1 = await fillPage();
    const v1 = await values(j1);
    check(v1 === 'Alex Morgan|alex@example.com|Distributed backends|backend.pdf', 'Default: ' + v1);
    await sleep(300);
    check(await evalIn(o, "const { applications } = await chrome.storage.local.get('applications'); return applications.length === 1 && applications[0].profileId === 'default' && applications[0].profileName === 'Default'"), 'tracker row records Default');

    console.log('\nD) in-page picker, and late answers');
    const root = "JAA.ui.root().querySelector('[data-act=\"profile-pick\"]')";
    await evalIn(j1, 'await JAA.chat.openPanel()', true);
    check(await until(j1, root, true), 'the Fill panel shows the picker');
    await shot(j1, '4-panel');
    await evalIn(j1, `const e = ${root}; e.value = '${dataId}'; e.dispatchEvent(new Event('change'))`, true);
    check(await until(o, `state.base && state.profileId === '${dataId}'`), 'switched from the page');
    await evalIn(j1, "document.forms[0].elements['cards[a][field1]'].value = 'GopherCon'; await JAA.learn.flush('test')", true);
    check(await evalIn(o, `const s = await chrome.storage.local.get(['answerBank', 'profilesParked']); return !JSON.stringify(s.answerBank).includes('GopherCon') && JSON.stringify(s.profilesParked.default.answerBank).includes('GopherCon')`), 'an answer typed on the page filled with Default is saved to Default');
    await evalIn(j1, "document.forms[0].elements['name'].value = 'Alex J. Morgan'", true);
    const again = "JAA.ui.root().querySelector('[data-act=\"fill-again\"]')";
    check(await until(j1, again, true), 'the panel offers "Fill again" with the new profile');
    await shot(j1, '5-fill-again');
    await evalIn(j1, again + '.click()', true);
    check(await until(j1, "document.forms[0].elements['cards[a][field0]'].value === 'Data pipelines'"), 'Fill again replaces the other profile\'s answer');
    check(await until(j1, '!' + again, true), 'the button goes away once the page is refilled');
    const v3 = await values(j1) + '|' + await evalIn(j1, "return document.forms[0].elements['cards[a][field1]'].value");
    check(v3 === 'Alex J. Morgan|alex@example.com|Data pipelines|data.pdf|GopherCon', 'resume replaced too; typed and edited answers stay: ' + v3);
    const v2 = await values(await fillPage());
    check(v2 === 'Alex Morgan|alex@example.com|Data pipelines|data.pdf', 'Data engineer: ' + v2);
    await sleep(300);
    check(await evalIn(o, "const { applications } = await chrome.storage.local.get('applications'); return applications.length === 1 && applications[0].profileName === 'Data engineer'"), 'tracker row follows the last fill');

    console.log('\nE) an old Options tab');
    await ready(o);
    await evalIn(o, `const set = (p, v) => { const i = document.querySelector('[data-path="' + p + '"]'); i.value = v; i.dispatchEvent(new Event('input', { bubbles: true })); }; set('summary', 'Edited in old tab'); set('phone', '555-0100');`);
    const pop2 = await open(page('popup/popup.html'));
    await until(pop2, "!document.getElementById('profRow').hidden"); await pick(pop2, 'default');
    check(await until(o, "/another tab.*Data engineer/.test(document.getElementById('saved').textContent)"), 'it says where Save goes');
    await evalIn(o, 'save()').catch(() => {}); // the page reloads itself after saving
    await sleep(800); await ready(o);
    check(await evalIn(o, `const s = await chrome.storage.local.get(['profile', 'profilesParked']); return s.profile.summary === 'Backend engineer' && s.profile.phone === '555-0100' && s.profilesParked['${dataId}'].profile.summary === 'Edited in old tab' && state.profileId === 'default'`), 'summary saved to its own profile, phone shared, page now shows Default');

    console.log('\nF) match per profile');
    await evalIn(o, `await JAA.profiles.update('default', d => ({ profile: Object.assign({}, d.profile, { summary: 'Backend engineer who builds and runs services in the cloud', skills: ['Go', 'Kubernetes', 'SQL'] }) }));
      await JAA.profiles.update('${dataId}', d => ({ profile: Object.assign({}, d.profile, { skills: ['Python', 'SQL', 'Airflow', 'Spark', 'Snowflake', 'dbt'] }) }));
      await JAA.profiles.switchTo('default');`);
    await sleep(500); await ready(o);
    const post = await open(POSTING);
    const btn = "document.getElementById('jaa-match-host').shadowRoot.querySelector('[data-act=\"use-profile\"]')";
    check(await until(post, btn, true), 'the match card offers the better profile: ' + await evalIn(post, `return (${btn} || {}).textContent`, true).catch(() => 'none'));
    await shot(post, '6-match');
    await evalIn(post, 'await JAA.chat.openPanel()', true);
    check(await until(post, `[...${root}.options].every(x => /% match$/.test(x.textContent)) && JAA.ui.root().querySelector('[data-act="profile-hint"]')`, true), 'the picker shows each score and a hint');
    await shot(post, '7-picker-scores');
    await evalIn(post, btn + '.click()', true);
    check(await until(o, `state.base && state.profileId === '${dataId}'`), 'one click switches');
    check(await until(post, `document.getElementById('jaa-match-host') && !${btn}`, true), 'and the card no longer offers it');
    await ready(o);

    console.log('\nG) delete');
    await evalIn(o, "await JAA.profiles.switchTo('default')"); await until(o, "state.base && state.profileId === 'default'"); await ready(o);
    dialogs.push(true);
    await evalIn(o, "document.getElementById('profDelete').click()");
    check(await until(o, `state.base && state.profileList.length === 1 && state.profileId === '${dataId}' && state.profile.summary === 'Edited in old tab'`), 'deleting the active profile moves to the other one');
    check(await evalIn(o, "const { backups } = await chrome.storage.local.get('backups'); return backups.some(b => /deleting/.test(b.reason) && b.data.profilesParked)"), 'a snapshot was taken first');
    check(!blocked.some(u => !/127\.0\.0\.1|localhost|\/favicon\.ico$/.test(u)), 'nothing tried to reach a real site' + (blocked.length ? ' (' + [...new Set(blocked)].join(', ') + ')' : ''));
  } finally {
    chrome.kill(); await new Promise(r => chrome.once('exit', r)); fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
  console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
