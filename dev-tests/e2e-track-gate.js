// v0.6.9: the tracker must only count submits inside a job application.
// Before, a LinkedIn message ("Send"), a sign-in form, a search box or the employee side of Workday
// all created tracker rows. Pages are local mocks served on the real host names (nothing reaches
// the internet); the content scripts are injected with a fake `chrome` API, like dev-tests/harness.js.
// Run: node dev-tests/e2e-track-gate.js   (CHROME_PATH=/path/to/chrome to pick a browser)
let pw; try { pw = require('playwright'); } catch (_) { pw = require('playwright-core'); }
const fs = require('fs');
const path = require('path');
const EXT = path.resolve(__dirname, '..');
global.self = global; require(path.join(EXT, 'lib/defaults.js'));
const FILES = global.JAA.CONTENT_FILES;
let failures = 0;
const check = (c, m) => { console.log((c ? '  PASS ' : '  FAIL ') + m); if (!c) failures++; };

const shim = `(() => {
  const store = { settings: { trackSubmissions: true, trackWithoutFill: true, warnOnSubmit: false }, profile: {}, answerBank: [] };
  window.__msgs = [];
  const pick = k => { if (!k) return Object.assign({}, store); const o = {}; (Array.isArray(k) ? k : [k]).forEach(x => { if (x in store) o[x] = store[x]; }); return o; };
  window.chrome = window.chrome || {};
  chrome.storage = { local: { get: async k => pick(k), set: async o => Object.assign(store, o) }, onChanged: { addListener() {} } };
  chrome.runtime = { id: 'test', getURL: p => p, sendMessage(msg, cb) { window.__msgs.push(msg); setTimeout(() => cb && cb(msg.type === 'tracker:pending' ? { ok: true, pending: null } : { ok: true, row: {} }), 10); }, onMessage: { addListener() {} }, lastError: undefined };
})();`;

const page = (title, body) => `<!doctype html><html><head><title>${title}</title></head><body>${body}
<script>document.addEventListener('submit', e => { e.preventDefault(); window.__submitted = (window.__submitted || 0) + 1; });</script></body></html>`;
const APP_FIELDS = `<label for=fn>First name</label><input id=fn name=first_name><label for=ln>Last name</label><input id=ln name=last_name>
  <label for=em>Email</label><input id=em type=email name=email><label for=ph>Phone</label><input id=ph type=tel name=phone>
  <label for=cv>Resume/CV</label><input id=cv type=file name=resume accept=".pdf,.docx">
  <label for=q1>Are you legally authorized to work in the US?</label><select id=q1><option>Yes</option><option>No</option></select>`;

const CASES = [
  { name: 'LinkedIn message "Send" is not an application', url: 'https://www.linkedin.com/messaging/thread/2-abc/',
    html: page('Messaging | LinkedIn', `<form class="msg-form"><div contenteditable="true" role="textbox">hi there</div><button type="submit" class="msg-form__send-button">Send</button></form>`),
    act: p => p.click('button.msg-form__send-button'), want: false },
  { name: 'LinkedIn feed search is not an application', url: 'https://www.linkedin.com/feed/',
    html: page('Feed | LinkedIn', `<form role="search"><input type="search" name="keywords" aria-label="Search"><button type="submit">Search</button></form>`),
    act: p => p.click('form[role=search] button'), want: false },
  { name: 'LinkedIn Easy Apply "Submit application" is tracked', url: 'https://www.linkedin.com/jobs/view/4012345678/',
    html: page('Data Engineer | Acme | LinkedIn', `<h1 class="job-details-jobs-unified-top-card__job-title">Data Engineer</h1>
      <div class="jobs-easy-apply-modal" role="dialog"><h2>Apply to Acme</h2><form>${APP_FIELDS}<button type="button" aria-label="Submit application">Submit application</button></form></div>`),
    act: p => p.click('.jobs-easy-apply-modal button'), want: true },
  { name: 'Greenhouse application "Submit application" is tracked', url: 'https://job-boards.greenhouse.io/mockco/jobs/111',
    html: page('Job Application for Data Engineer at MockCo', `<h1>Data Engineer</h1><form id="application-form">${APP_FIELDS}<button type="submit">Submit application</button></form>`),
    act: p => p.click('#application-form button'), want: true },
  { name: 'Workday sign-in is not an application', url: 'https://mockco.wd5.myworkdayjobs.com/en-US/External/login',
    html: page('Sign In', `<div data-automation-id="signInContent"><form><input data-automation-id="email" type="email"><input data-automation-id="password" type="password"><button type="submit" data-automation-id="signInSubmitButton">Sign In</button></form></div>`),
    act: p => p.click('button'), want: false },
  { name: 'Employee Workday (time off) "Submit" is not an application', url: 'https://wd5.myworkday.com/mockco/d/task/2997$1.htmld',
    html: page('Request Time Off - Workday', `<div data-automation-id="taskPage"><form><div data-automation-id="formField-date"><label>Date</label><input name="date"></div><textarea name="comment"></textarea><button type="submit">Submit</button></form></div>`),
    act: p => p.click('button'), want: false },
  { name: 'Workday candidate apply flow "Submit" is tracked', url: 'https://mockco.wd5.myworkdayjobs.com/en-US/External/job/Austin-TX/Data-Engineer_R12345/apply/applyManually',
    html: page('Apply - Data Engineer', `<div data-automation-id="applyFlowPage"><form>${APP_FIELDS}<button type="submit" data-automation-id="bottom-navigation-next-button">Submit</button></form></div>`),
    act: p => p.click('button'), want: true },
  { name: 'Any page reached at /success on LinkedIn is not a confirmation', url: 'https://www.linkedin.com/premium/success',
    html: page('Success | LinkedIn', '<h1>You\'re all set</h1>'), act: async () => {}, want: false, event: 'confirmed' },
  { name: 'Lever /thanks after applying is still a confirmation', url: 'https://jobs.lever.co/mockco/aaaa-1111/thanks',
    html: page('MockCo', '<h1>Application submitted!</h1><p>Thank you for applying.</p>'), act: async () => {}, want: true, event: 'confirmed' }
];

(async () => {
  const exe = process.env.CHROME_PATH || (fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined);
  const browser = await pw.chromium.launch(Object.assign({ headless: true }, exe ? { executablePath: exe } : {}));
  const ctx = await browser.newContext();
  const served = {};
  await ctx.route('**/*', route => {
    const u = route.request().url();
    if (served[u]) return route.fulfill({ status: 200, contentType: 'text/html', body: served[u] });
    return route.fulfill({ status: 204, body: '' }); // nothing leaves the machine
  });
  console.log('tracker only counts job applications');
  for (const c of CASES) {
    served[c.url] = c.html;
    const p = await ctx.newPage();
    await p.goto(c.url);
    await p.addScriptTag({ content: shim });
    for (const f of FILES) await p.addScriptTag({ content: fs.readFileSync(path.join(EXT, f), 'utf8') });
    await p.waitForTimeout(300);
    await c.act(p);
    await p.waitForTimeout(900);
    const ev = c.event || 'submitted';
    const msgs = await p.evaluate(() => window.__msgs.filter(m => m.type === 'tracker:event').map(m => m.event));
    check(msgs.includes(ev) === c.want, `${c.name} (${ev} events: ${msgs.filter(e => e === ev).length})`);
    await p.close();
  }
  await browser.close();
  console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
