// v0.6.9 with the real extension loaded (Chrome for Testing / Chromium):
//  A) issue #9: importing a PDF through the real importer + bundled pdf.js saves the full file, not 0 KB
//  B) a resume saved empty by an older version is flagged in Options and never attached to a job form
//  C) Options → Local AI: changing the model downloads it in the browser (Ollama /api/pull), no terminal
//  D) no "ollama pull" / terminal instruction is left in the background's error messages
// A mock Ollama runs on 127.0.0.1:11434; nothing reaches the internet.
// Run: node dev-tests/e2e-v069.js
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const { createMock } = require('./mock-ollama-v4');
const EXT = path.resolve(__dirname, '..');
let failures = 0;
const check = (c, m) => { console.log((c ? '  PASS ' : '  FAIL ') + m); if (!c) failures++; };

// A small real PDF with enough selectable text to pass the importer's "scanned PDF" check
function makePdf() {
  const lines = ['Jordan Rivera', 'jordan.rivera@example.com  (555) 010-2030  Austin, TX', 'EXPERIENCE',
    'Data Engineer, Northwind Analytics  Mar 2021 - Present', 'Built reliable data pipelines with Airflow and dbt for analysts.',
    'Cut nightly job runtime by 40% by partitioning large tables.', 'EDUCATION', 'B.S. Computer Science, University of Texas, 2018',
    'SKILLS', 'Python, SQL, Airflow, Spark, dbt, PostgreSQL'];
  const content = 'BT /F1 11 Tf 72 740 Td 14 TL\n' + lines.map(l => '(' + l.replace(/([()\\])/g, '\\$1') + ') Tj T*').join('\n') + '\nET';
  const objs = ['<</Type/Catalog/Pages 2 0 R>>', '<</Type/Pages/Kids[3 0 R]/Count 1>>',
    '<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Resources<</Font<</F1 5 0 R>>>>/Contents 4 0 R>>',
    `<</Length ${content.length}>>\nstream\n${content}\nendstream`, '<</Type/Font/Subtype/Type1/BaseFont/Helvetica>>'];
  let out = '%PDF-1.4\n'; const offs = [];
  objs.forEach((o, i) => { offs.push(out.length); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n` + offs.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('');
  out += `trailer\n<</Size ${objs.length + 1}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

(async () => {
  const mock = await createMock({ port: 11434, models: ['qwen2.5:3b'], allowExtensionOrigin: false, pullMs: 1200 });
  const ctx = await chromium.launchPersistentContext('/tmp/jaa-v069-' + Date.now(), {
    headless: true, args: [`--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`]
  });
  try {
    let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker');
    const extId = sw.url().split('/')[2];
    await sw.evaluate(() => chrome.storage.local.set({ settings: Object.assign({}, JAA.DEFAULT_SETTINGS, { model: 'qwen2.5:3b', useLLM: false }) }));

    console.log('A) issue #9: PDF import saves the whole file');
    const pdf = makePdf();
    const pdfPath = '/tmp/jaa-v069-resume.pdf'; fs.writeFileSync(pdfPath, pdf);
    const opt = await ctx.newPage();
    await opt.goto(`chrome-extension://${extId}/options/options.html#resume`);
    await opt.locator('#importer input[type=file]').setInputFiles(pdfPath);
    const saveBtn = opt.locator('#importer button.primary.big');
    await saveBtn.waitFor({ timeout: 20000 });
    await saveBtn.click();
    await opt.waitForFunction(() => /master resume/i.test((document.querySelector('#importer .ok') || {}).textContent || ''), null, { timeout: 15000 }).catch(() => {});
    const saved = await sw.evaluate(() => chrome.storage.local.get('resume').then(r => r.resume && { size: r.resume.size, b64: (r.resume.dataUrl.split(',')[1] || '').length, empty: JAA.resumeEmpty(r.resume) }));
    check(saved && saved.size === pdf.length, `saved size = ${saved && saved.size} bytes (file is ${pdf.length}; before the fix: 0)`);
    check(saved && saved.b64 > 0 && !saved.empty, 'saved data URL has the file bytes');

    console.log('\nB) an old empty resume is flagged and never attached');
    await sw.evaluate(() => chrome.storage.local.get('resume').then(({ resume }) => chrome.storage.local.set({ resume: Object.assign({}, resume, { size: 0, dataUrl: 'data:application/pdf;base64,' }) })));
    await opt.reload();
    await opt.waitForFunction(() => /empty \(0 KB\)/.test(document.getElementById('resumeInfo').textContent), null, { timeout: 8000 }).catch(() => {});
    check(/empty \(0 KB\)/.test(await opt.locator('#resumeInfo').textContent()), 'Options shows "empty (0 KB)" with how to fix it');
    const popup = await ctx.newPage();
    await popup.goto(`chrome-extension://${extId}/popup/popup.html`);
    await popup.waitForFunction(() => !document.getElementById('emptyResume').hidden, null, { timeout: 8000 }).catch(() => {});
    check(await popup.evaluate(() => !document.getElementById('emptyResume').hidden), 'toolbar popup warns about the empty resume');
    await popup.close();
    // the in-page fill: content/core.js resolves the resume field as "missing" with a reason
    const pr = await ctx.newPage();
    await pr.goto(`chrome-extension://${extId}/practice/practice.html`);
    await pr.waitForFunction(() => window.JAA && window.JAA.core, null, { timeout: 10000 }).catch(() => {});
    const attach = await pr.evaluate(async () => {
      const r = await window.JAA.core.fill({ kind: 'file', el: document.createElement('input') }, { name: 'r.pdf', type: 'application/pdf', dataUrl: 'data:application/pdf;base64,' });
      return r;
    }).catch(e => ({ err: String(e) }));
    check(attach && attach.ok === false && /empty|No file/i.test(attach.why || ''), 'an empty file is refused, not uploaded: ' + JSON.stringify(attach));
    await pr.close();

    console.log('\nC) Options downloads a newly chosen model by itself');
    await opt.goto(`chrome-extension://${extId}/options/options.html#ai`);
    await opt.fill('#s_model', 'qwen2.5:7b');
    await opt.click('#save');
    await opt.waitForFunction(() => /ready ✓/.test(document.getElementById('pullTxt').textContent), null, { timeout: 20000 }).catch(() => {});
    const txt = await opt.locator('#pullTxt').textContent();
    check(/qwen2\.5:7b is downloaded and ready/.test(txt), 'progress ended with "downloaded and ready": ' + JSON.stringify(txt));
    check(mock.state.requests.some(r => r.method === 'POST' && r.path === '/api/pull'), 'the download went through Ollama /api/pull');
    check(mock.state.models.includes('qwen2.5:7b'), 'the mock Ollama now has qwen2.5:7b');
    // Test connection with a model that isn't there offers the one-click download
    await opt.fill('#s_model', 'llama3.2:1b');
    await opt.click('#test');
    await opt.waitForFunction(() => !document.getElementById('pullBox').hidden && /Download llama3\.2:1b/.test(document.getElementById('pullBtn').textContent), null, { timeout: 8000 }).catch(() => {});
    check(/Download llama3\.2:1b/.test(await opt.locator('#pullBtn').textContent()), 'Test connection offers "⬇ Download llama3.2:1b"');
    check(!/ollama pull|terminal/i.test(await opt.locator('#testOut').textContent()), 'no terminal command in the message');

    console.log('\nD) background messages');
    const bg = fs.readFileSync(path.join(EXT, 'background.js'), 'utf8');
    check(!/Run:\s*ollama pull|run `ollama pull/i.test(bg), 'no "ollama pull" instruction left in background.js');
  } finally {
    await ctx.close(); await mock.close();
  }
  console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
  process.exit(failures ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
