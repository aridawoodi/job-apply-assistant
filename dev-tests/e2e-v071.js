// v0.7.1 (clearer screens) with the real extension loaded in an installed Chrome.
//  A) setup: skipped steps are not ticked, the last page says what is missing and shows AI as optional
//  B) Options: the profile button opens what is missing; no empty button under "Test connection"; layout
//  C) popup: the "New in" card is for this version; Fill with AI off shows no error
//  D) panel: AI off is a calm note without "Retry AI"; no "null" in the Report tab; buttons use the UI font
// Needs Playwright and Google Chrome. Every web request is answered here or blocked.
// Run: node dev-tests/e2e-v071.js      (SHOTS=/folder for screenshots)
const { chromium } = require('playwright');
const fs = require('fs'), os = require('os'), path = require('path');
const EXT = path.resolve(__dirname, '..');
const VERSION = JSON.parse(fs.readFileSync(path.join(EXT, 'manifest.json'), 'utf8')).version;
const JOB = 'https://boards.greenhouse.io/mockco/jobs/1';
const fx = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures/test-profile.json'), 'utf8'));
let failures = 0;
const check = (c, m) => { console.log((c ? '  PASS ' : '  FAIL ') + m); if (!c) failures++; };

(async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'jaa-v071-'));
  const ctx = await chromium.launchPersistentContext(dir, { channel: 'chrome', headless: true, viewport: { width: 1280, height: 800 }, ignoreDefaultArgs: ['--disable-extensions'], args: ['--enable-unsafe-extension-debugging'] });
  const shot = async (p, name) => { if (process.env.SHOTS) await p.screenshot({ path: path.join(process.env.SHOTS, name + '.png') }); };
  try {
    await ctx.route(/^https?:\/\//, r => (r.request().url().startsWith(JOB)
      ? r.fulfill({ contentType: 'text/html', body: fs.readFileSync(path.join(__dirname, 'submit-mocks/gh-many.html'), 'utf8') }) : r.abort()));
    const cdp = await ctx.browser().newBrowserCDPSession();
    const { id } = await cdp.send('Extensions.loadUnpacked', { path: EXT });
    const url = p => `chrome-extension://${id}/${p}`;

    console.log('A) setup');
    const w = await ctx.newPage();
    await w.goto(url('onboarding/welcome.html#ready'));
    await w.waitForSelector('#summary .status');
    await w.waitForFunction(() => document.querySelectorAll('#steps .skip,#steps .done').length === 4);
    check(await w.innerText('#readyTitle') === 'Almost there', 'nothing imported: the heading does not say "ready"');
    check(await w.locator('#steps .done').count() === 0 || !/✓ Your resume/.test(await w.innerText('#steps')), 'the resume step is not ticked');
    check(/Your resume · skipped/.test(await w.innerText('#steps')), 'it says "skipped"');
    check(await w.locator('#summary .dot.bad').count() === 0, 'no red dots');
    check(!/step 2/.test(await w.innerText('#summary')), 'no wrong step number');
    await shot(w, 'a-ready-empty');
    await w.click('#summary button.link >> nth=0');
    check(await w.isVisible('[data-step=welcome]'), '"Import it" opens the resume step');

    console.log('B) Options');
    const o = await ctx.newPage();
    await o.goto(url('options/options.html'));
    await o.waitForSelector('#profSide .primary');
    check(await o.innerText('#profSide .primary') === 'Upload a resume', 'no resume: the button asks for it');
    await o.evaluate(async fx => {
      const p = Object.assign({}, fx.profile, { phone: '555 0100', skills: ['Python', 'SQL'], workHistory: [], experience: '', expVersion: 2 });
      await chrome.storage.local.set({ profile: p, answerBank: fx.answerBank, resume: { name: 'alex.pdf', type: 'application/pdf', size: 20, dataUrl: 'data:application/pdf;base64,' + btoa('%PDF-1.4 fake resume') },
        onboarding: { done: true }, settings: Object.assign({}, JAA.DEFAULT_SETTINGS, { useLLM: false }), whatsNew: { version: JAA.VERSION, from: '0.6.9', seen: false } });
    }, fx);
    await o.reload(); await o.waitForSelector('#profSide .primary');
    const label = await o.innerText('#profSide .primary'), first = await o.innerText('#profSide .comp li >> nth=0').catch(() => '');
    check(label === (first || 'Manage resume') && label !== 'Upload a resume', `with a resume, the button is the first missing item ("${label}")`);
    await shot(o, 'b-options');
    if (first) { await o.click('#profSide .primary'); check(await o.isVisible('#ptab-work'), 'it opens the Work experience tab'); }
    check(!(await o.isVisible('#pullBox')) && !(await o.isVisible('#pullBtn')), 'no empty button under "Test connection"');
    const lay = await o.evaluate(() => {
      const r = s => document.querySelector(s).getBoundingClientRect();
      const q = r('.qlink'), ql = r('.qlink .ql'), ch = document.querySelector('.ftree .ch'), box = ch.querySelector('input').getBoundingClientRect(), c = ch.getBoundingClientRect();
      return { labelLeft: ql.left - q.left, inline: box.height && Math.abs((box.top + box.height / 2) - (c.top + c.height / 2)) < 4, radius: getComputedStyle(document.querySelector('#profSide .primary')).borderRadius };
    });
    check(lay.labelLeft < 60, 'side link text sits next to its icon'); check(lay.inline, '"Fields to fill" boxes are beside their labels'); check(lay.radius === '8px', 'the profile button is styled');

    console.log('C) popup');
    const j = await ctx.newPage(); await j.goto(JOB); await j.waitForSelector('#jaa-host', { state: 'attached' });
    const tab = await o.evaluate(async () => (await chrome.tabs.query({})).find(t => /greenhouse/.test(t.url || '')).id);
    const pop = await ctx.newPage(); await pop.setViewportSize({ width: 320, height: 600 });
    await pop.addInitScript(t => { const q = chrome.tabs.query.bind(chrome.tabs); chrome.tabs.query = async x => (x && x.active ? [await chrome.tabs.get(t)] : q(x)); window.close = () => {}; }, tab);
    await pop.goto(url('popup/popup.html')); await pop.waitForSelector('#whatsnew:not([hidden])');
    check(await pop.innerText('#wnv') === VERSION && /profiles/i.test(await pop.innerText('#whatsnew')), 'the "New in" card is for ' + VERSION);
    await pop.click('#fill'); await pop.waitForSelector('#result .pill', { timeout: 30000 });
    const res = await pop.innerText('#result');
    check(/Local AI is off, so open questions are left for you/.test(res) && await pop.locator('#result .bad').count() === 0, 'AI off is not shown as an error');
    await shot(pop, 'c-popup');

    console.log('D) panel');
    await j.bringToFront(); await j.waitForSelector('#jaa-host [data-act=ai-off]', { state: 'attached' });
    check(await j.locator('#jaa-host .err').count() === 0, 'no red error box');
    check(await j.locator('#jaa-host [data-act=retry]').count() === 0, 'no "Retry AI" while AI is off');
    check(await j.evaluate(() => [...document.querySelector('#jaa-host').shadowRoot.querySelectorAll('button,textarea')].every(b => !/^(Arial|monospace)/.test(getComputedStyle(b).fontFamily))), 'buttons and text boxes use the UI font');
    await shot(j, 'd-panel');
    await j.getByRole('tab', { name: 'Report' }).first().click();
    await j.waitForFunction(() => { const l = document.querySelector('#jaa-host').shadowRoot.querySelector('ul.diag'); return l && l.children.length > 2; });
    check(await j.evaluate(() => [...document.querySelector('#jaa-host').shadowRoot.querySelector('ul.diag').childNodes].every(n => n.nodeName === 'LI')), 'Report has no stray "null"');
    await shot(j, 'd-report');
  } catch (e) { check(false, e.stack); } finally { await ctx.close(); fs.rmSync(dir, { recursive: true, force: true }); }
  console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
  process.exit(failures ? 1 : 0);
})();
