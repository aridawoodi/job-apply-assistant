// Tests scripts/cws-publish.js against a local fake Chrome Web Store API + Google token endpoint.
// Run: node dev-tests/unit-cws-publish.js   (no network, no real credentials)
const http = require('http');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');

const SCRIPT = path.resolve(__dirname, '../scripts/cws-publish.js');
const PUB = 'b36f8c71-dbfe-4f95-9619-979f7ab91255', EXT = 'abcdefghijklmnopabcdefghijklmnop';
let failures = 0;
const check = (c, m) => { console.log((c ? '  PASS ' : '  FAIL ') + m); if (!c) failures++; };

const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const SA = { client_email: 'cws-ci@example.com', private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }) };

function server(opts) {
  const st = { calls: [], pending: opts.pending || 'none', uploadPolls: 0, body: null };
  const srv = http.createServer((req, res) => {
    let chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => {
      const body = Buffer.concat(chunks);
      st.calls.push(req.method + ' ' + req.url);
      const json = (code, o) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
      if (req.url === '/token') {
        const p = new URLSearchParams(body.toString());
        const [h, c, s] = (p.get('assertion') || '').split('.');
        const ok = crypto.createVerify('RSA-SHA256').update(h + '.' + c).verify(publicKey, Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64'));
        const claim = JSON.parse(Buffer.from(c.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString());
        st.jwtOk = ok && claim.scope === 'https://www.googleapis.com/auth/chromewebstore' && claim.iss === SA.client_email;
        return st.jwtOk ? json(200, { access_token: 'tok-from-key', expires_in: 3600 }) : json(400, { error: 'invalid_grant' });
      }
      if (req.headers.authorization !== 'Bearer ' + (opts.token || 'tok-from-key')) return json(opts.status || 401, { error: { message: 'denied' } });
      const base = `/v2/publishers/${PUB}/items/${EXT}`;
      if (req.method === 'GET' && req.url === base + ':fetchStatus') {
        return json(200, { itemId: EXT, publishedItemRevisionStatus: { state: 'PUBLISHED' }, submittedItemRevisionStatus: { state: st.pending },
          lastAsyncUploadState: ++st.uploadPolls > 1 ? 'SUCCEEDED' : 'IN_PROGRESS' });
      }
      if (req.method === 'POST' && req.url === `/upload${base}:upload`) { st.body = body; st.uploadPolls = 0; return json(200, { itemId: EXT, uploadState: opts.uploadState || 'IN_PROGRESS', crxVersion: '0.6.9' }); }
      if (req.method === 'POST' && req.url === base + ':publish') { st.publishBody = JSON.parse(body.toString()); return json(200, { itemId: EXT, state: 'PENDING_REVIEW' }); }
      json(404, { error: { message: 'no route ' + req.url } });
    });
  });
  return new Promise(r => srv.listen(0, '127.0.0.1', () => r({ srv, st, base: `http://127.0.0.1:${srv.address().port}` })));
}

function run(env, argv) {
  return new Promise(r => execFile(process.execPath, [SCRIPT, ...argv], { env: Object.assign({ PATH: process.env.PATH, CWS_POLL_MS: '20' }, env) }, (err, out, errOut) => r({ code: err ? err.code : 0, out: out + errOut })));
}

(async () => {
  const zip = path.join(os.tmpdir(), 'cws-test.zip');
  fs.writeFileSync(zip, Buffer.from('PK\u0003\u0004fake zip bytes for test'));
  const ids = { CWS_PUBLISHER_ID: PUB, CWS_EXTENSION_ID: EXT };

  console.log('service account key → token → upload → publish (default)');
  let s = await server({});
  let r = await run(Object.assign({ CWS_API_BASE: s.base, CWS_TOKEN_URL: s.base + '/token', CWS_SA_KEY: JSON.stringify(SA) }, ids), [zip]);
  check(r.code === 0, 'exit 0' + (r.code ? '\n' + r.out : ''));
  check(s.st.jwtOk === true, 'JWT is signed with the key and asks for the chromewebstore scope');
  check(s.st.body && s.st.body.equals(fs.readFileSync(zip)), 'zip bytes uploaded unchanged');
  check(s.st.calls.filter(c => c.includes(':fetchStatus')).length >= 2, 'polls status while the upload is IN_PROGRESS');
  check(s.st.publishBody && s.st.publishBody.publishType === 'DEFAULT_PUBLISH', 'publish asks for DEFAULT_PUBLISH');
  s.srv.close();

  console.log('\naccess token (GitHub OIDC path) + --staged');
  s = await server({ token: 'oidc-token' });
  r = await run(Object.assign({ CWS_API_BASE: s.base, CWS_ACCESS_TOKEN: 'oidc-token' }, ids), [zip, '--staged']);
  check(r.code === 0 && s.st.publishBody && s.st.publishBody.publishType === 'STAGED_PUBLISH', 'staged publish');
  s.srv.close();

  console.log('\nsafety checks');
  s = await server({ token: 'oidc-token', pending: 'PENDING_REVIEW' });
  r = await run(Object.assign({ CWS_API_BASE: s.base, CWS_ACCESS_TOKEN: 'oidc-token' }, ids), [zip]);
  check(r.code === 1 && /already waiting for review/.test(r.out) && !s.st.calls.some(c => c.includes(':upload')), 'refuses to upload while a version is in review');
  s.srv.close();
  s = await server({ token: 'right', status: 403 });
  r = await run(Object.assign({ CWS_API_BASE: s.base, CWS_ACCESS_TOKEN: 'wrong' }, ids), ['--check']);
  check(r.code === 1 && /403/.test(r.out) && /Service account/.test(r.out), '403 explains what to check');
  s.srv.close();
  s = await server({ token: 'oidc-token', uploadState: 'FAILED' });
  r = await run(Object.assign({ CWS_API_BASE: s.base, CWS_ACCESS_TOKEN: 'oidc-token' }, ids), [zip]);
  check(r.code === 1 && /version in manifest\.json/.test(r.out) && !s.st.publishBody, 'failed upload stops before publish');
  s.srv.close();
  s = await server({ token: 'oidc-token' });
  r = await run(Object.assign({ CWS_API_BASE: s.base, CWS_ACCESS_TOKEN: 'oidc-token' }, ids), ['--check']);
  check(r.code === 0 && /Check passed/.test(r.out) && !s.st.calls.some(c => c.includes(':upload') || c.includes(':publish')), '--check only reads status');
  s.srv.close();
  r = await run(Object.assign({ CWS_ACCESS_TOKEN: 'x' }, ids, { CWS_EXTENSION_ID: 'not-an-id' }), ['--check']);
  check(r.code === 1 && /doesn't look like an extension ID/.test(r.out), 'bad extension ID is caught');
  r = await run(ids, ['--check']);
  check(r.code === 1 && /No credentials/.test(r.out), 'missing credentials explained');

  console.log(failures ? `\n${failures} FAILED` : '\nALL PASSED');
  process.exit(failures ? 1 : 0);
})();
