#!/usr/bin/env node
/* Uploads the built zip to the Chrome Web Store and submits it for review (Chrome Web Store API v2).
 * Node 18+, no dependencies. Used by .github/workflows/release.yml; also works from a terminal.
 *
 * Usage:
 *   node scripts/cws-publish.js --check               # sign in and show the item's status only
 *   node scripts/cws-publish.js dist/x.zip            # upload + submit for review (goes live when approved)
 *   node scripts/cws-publish.js dist/x.zip --staged   # upload + submit; once approved it waits for you to publish
 *   node scripts/cws-publish.js dist/x.zip --upload-only
 *
 * Environment:
 *   CWS_PUBLISHER_ID   publisher ID (Developer Dashboard → Account, or the ID in the dashboard's web address)
 *   CWS_EXTENSION_ID   the item's 32-letter ID
 *   and ONE way to sign in:
 *   CWS_ACCESS_TOKEN   an OAuth access token with the chromewebstore scope (GitHub: google-github-actions/auth)
 *   CWS_SA_KEY         a service account JSON key (the whole JSON text); a token is made from it here
 *   CWS_API_BASE       (tests only) replaces https://chromewebstore.googleapis.com
 *   CWS_TOKEN_URL      (tests only) replaces https://oauth2.googleapis.com/token
 *
 * Docs: https://developer.chrome.com/docs/webstore/using-api
 *       https://developer.chrome.com/docs/webstore/service-accounts */
'use strict';
const fs = require('fs');
const crypto = require('crypto');

const SCOPE = 'https://www.googleapis.com/auth/chromewebstore';
const API = (process.env.CWS_API_BASE || 'https://chromewebstore.googleapis.com').replace(/\/+$/, '');
const TOKEN_URL = process.env.CWS_TOKEN_URL || 'https://oauth2.googleapis.com/token';
const POLL_MS = Number(process.env.CWS_POLL_MS || 5000);
const POLL_MAX = Number(process.env.CWS_POLL_MAX || 60); // 5 min at the default interval

const args = process.argv.slice(2);
const flag = f => args.includes(f);
const zipPath = args.find(a => !a.startsWith('--'));
const mode = flag('--check') ? 'check' : flag('--upload-only') ? 'upload' : 'publish';
const publishType = flag('--staged') ? 'STAGED_PUBLISH' : 'DEFAULT_PUBLISH';

const log = (...a) => console.log(...a);
function fail(msg) {
  // ::error:: shows as an annotation on the GitHub Actions run page; plain text elsewhere
  console.error((process.env.GITHUB_ACTIONS ? '::error::' : 'ERROR: ') + msg);
  process.exit(1);
}
const need = name => { const v = (process.env[name] || '').trim(); if (!v) fail(`${name} is not set. See docs/RELEASING.md.`); return v; };

const b64url = b => Buffer.from(b).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');

async function tokenFromKey(keyJson) {
  let key;
  try { key = JSON.parse(keyJson); } catch (_) { fail('CWS_SA_KEY is not valid JSON. Paste the whole service account key file.'); }
  if (!key.client_email || !key.private_key) fail('CWS_SA_KEY is missing client_email or private_key.');
  const now = Math.floor(Date.now() / 1000);
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = b64url(JSON.stringify({ iss: key.client_email, scope: SCOPE, aud: TOKEN_URL, iat: now, exp: now + 3600 }));
  const sig = b64url(crypto.createSign('RSA-SHA256').update(`${head}.${claim}`).sign(key.private_key));
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${head}.${claim}.${sig}` })
  });
  const j = await res.json().catch(() => ({}));
  if (!res.ok || !j.access_token) fail(`Google sign-in with the service account key failed (${res.status}): ${j.error_description || j.error || 'no token'}`);
  return { token: j.access_token, who: key.client_email };
}

async function getToken() {
  if (process.env.CWS_ACCESS_TOKEN) return { token: process.env.CWS_ACCESS_TOKEN.trim(), who: 'access token' };
  if (process.env.CWS_SA_KEY) return tokenFromKey(process.env.CWS_SA_KEY);
  fail('No credentials: set CWS_ACCESS_TOKEN or CWS_SA_KEY. See docs/RELEASING.md.');
}

function explain(status, body) {
  const msg = (body && body.error && body.error.message) || (typeof body === 'string' ? body : JSON.stringify(body));
  if (status === 401) return `Not signed in (401): ${msg}. The token is missing, expired or has the wrong scope.`;
  if (status === 403) return `Not allowed (403): ${msg}. Check that the service account's email is added in the Developer Dashboard (Account → Service account), that the Chrome Web Store API is enabled in the Google Cloud project, and that the publisher and extension IDs are right.`;
  if (status === 404) return `Not found (404): ${msg}. Check CWS_PUBLISHER_ID and CWS_EXTENSION_ID.`;
  return `HTTP ${status}: ${msg}`;
}

async function call(token, method, url, opts = {}) {
  const res = await fetch(url, Object.assign({ method, headers: Object.assign({ Authorization: `Bearer ${token}` }, opts.headers || {}) }, opts.body ? { body: opts.body } : {}));
  const text = await res.text();
  let body; try { body = text ? JSON.parse(text) : {}; } catch (_) { body = text; }
  if (!res.ok) fail(explain(res.status, body));
  return body;
}

const stateOf = s => (s && s.state) || 'none';

(async () => {
  const pub = need('CWS_PUBLISHER_ID');
  const ext = need('CWS_EXTENSION_ID');
  if (!/^[a-p]{32}$/.test(ext)) fail(`CWS_EXTENSION_ID "${ext}" doesn't look like an extension ID (32 letters a-p).`);
  if (mode !== 'check') {
    if (!zipPath) fail('Give the zip to upload, e.g. node scripts/cws-publish.js dist/job-apply-assistant-v0.6.9.zip');
    if (!fs.existsSync(zipPath)) fail(`${zipPath} does not exist. Build it first: python3 scripts/build.py`);
  }
  const item = `${API}/v2/publishers/${encodeURIComponent(pub)}/items/${ext}`;
  const { token, who } = await getToken();
  log(`Signed in (${who}).`);

  const status = await call(token, 'GET', `${item}:fetchStatus`);
  const live = status.publishedItemRevisionStatus, pending = status.submittedItemRevisionStatus;
  log(`Store item ${ext}: published = ${stateOf(live)}, submitted = ${stateOf(pending)}${status.takenDown ? ', TAKEN DOWN' : ''}${status.warned ? ', has a policy warning' : ''}`);
  if (mode === 'check') { log('Check passed: the credentials and IDs work.'); return; }
  if (status.takenDown) fail('The item is taken down; fix that in the Developer Dashboard first.');
  // A version already waiting for review blocks a new upload. Don't cancel it silently.
  if (stateOf(pending) === 'PENDING_REVIEW') fail('A version is already waiting for review. Wait for it, or cancel it in the Developer Dashboard, then run this again.');

  const size = fs.statSync(zipPath).size;
  log(`Uploading ${zipPath} (${Math.round(size / 1024)} KB)…`);
  const up = await call(token, 'POST', `${API}/upload/v2/publishers/${encodeURIComponent(pub)}/items/${ext}:upload`, {
    headers: { 'Content-Type': 'application/zip' }, body: fs.readFileSync(zipPath)
  });
  let upState = up.uploadState;
  for (let i = 0; upState === 'IN_PROGRESS' && i < POLL_MAX; i++) {
    await new Promise(r => setTimeout(r, POLL_MS));
    upState = (await call(token, 'GET', `${item}:fetchStatus`)).lastAsyncUploadState;
    log(`  upload: ${upState}`);
  }
  if (upState !== 'SUCCEEDED') fail(`Upload did not succeed (${upState || 'no state'}). Common cause: the version in manifest.json isn't higher than the store's. Response: ${JSON.stringify(up)}`);
  log(`Uploaded version ${up.crxVersion || '(see dashboard)'}.`);
  if (mode === 'upload') { log('Upload only: not submitted. Submit it in the Developer Dashboard when ready.'); return; }

  const pubRes = await call(token, 'POST', `${item}:publish`, {
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ publishType })
  });
  const warnings = (pubRes.warningInfo && pubRes.warningInfo.warnings) || [];
  warnings.forEach(w => log(`  warning: ${w.message || JSON.stringify(w)}`));
  log(`Submitted (${publishType === 'STAGED_PUBLISH' ? 'staged: after approval it waits for you to publish' : 'goes live when approved'}). Store state: ${pubRes.state || 'unknown'}.`);
  if (pubRes.state === 'REJECTED' || pubRes.state === 'CANCELLED') fail(`The store answered ${pubRes.state}.`);
  if (process.env.GITHUB_STEP_SUMMARY) {
    fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Chrome Web Store\n\n- Uploaded: \`${zipPath}\` (version ${up.crxVersion || '?'})\n- Submitted as: \`${publishType}\`\n- Store state: **${pubRes.state || 'unknown'}**\n- Review usually takes hours to a few days; track it in the Developer Dashboard.\n`);
  }
})().catch(e => fail(e && e.stack || String(e)));
