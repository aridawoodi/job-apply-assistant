// Node unit tests for v0.6.9 fixes (no browser).
// Run: node dev-tests/unit-v069.js
//  - issue #9: importing a PDF must not detach the caller's buffer (it was saved as a 0 KB resume)
//  - JAA.resumeEmpty() spots resumes that an earlier version saved empty
let failures = 0;
const check = (c, m) => { console.log((c ? '  PASS ' : '  FAIL ') + m); if (!c) failures++; };

globalThis.self = globalThis; // lib files attach to `self` (worker/page global)

(async () => {
  console.log('issue #9: PDF import keeps the original bytes');
  // Stand-in for pdf.js: like the real library, it TRANSFERS the buffer it is given to its worker
  // (postMessage with a transfer list), which detaches that buffer in the caller.
  let gotBytes = 0;
  globalThis.pdfjsLib = {
    GlobalWorkerOptions: { workerSrc: 'x' },
    getDocument({ data }) {
      gotBytes = data.byteLength;
      if (data.byteLength === data.buffer.byteLength) structuredClone(data.buffer, { transfer: [data.buffer] });
      const line = 'Jordan Rivera jordan@example.com Data Engineer with six years of experience building pipelines and dashboards';
      const page = { getViewport: () => ({ width: 612, height: 792 }), getTextContent: async () => ({ styles: {}, items: [{ str: line, transform: [12, 0, 0, 12, 72, 700], width: 400, height: 12, fontName: 'f' }] }) };
      return { promise: Promise.resolve({ numPages: 1, getPage: async () => page }) };
    }
  };
  require('../lib/defaults.js');
  const R = require('../lib/resume.js');
  const ab = new TextEncoder().encode('%PDF-1.4 fake resume bytes for the test').buffer;
  const size = ab.byteLength;
  try { await R.parseFile({ name: 'resume.pdf', type: 'application/pdf', data: ab }); } catch (e) { console.log('    (parse note: ' + e.message + ')'); }
  check(gotBytes === size, 'pdf.js receives every byte (' + gotBytes + ')');
  check(ab.byteLength === size, 'the importer\'s buffer still has ' + size + ' bytes after parsing (was 0 before the fix)');

  console.log('\nJAA.resumeEmpty');
  const J = globalThis.JAA;
  check(J.resumeEmpty({ name: 'a.pdf', size: 0, dataUrl: 'data:application/pdf;base64,' }) === true, 'empty data URL is empty');
  check(J.resumeEmpty({ name: 'a.pdf', dataUrl: 'data:application/pdf;base64,' }) === true, 'empty data URL without size is empty');
  check(J.resumeEmpty({ name: 'a.pdf', size: 30, dataUrl: 'data:application/pdf;base64,JVBERi0xLjQ=' }) === false, 'real file is not empty');
  check(J.resumeEmpty(null) === false, 'no resume is "missing", not "empty"');

  console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
  process.exit(failures ? 1 : 0);
})();
