'use strict';
const $ = id => document.getElementById(id);
const YN = ['', 'Yes', 'No'];
// [path, label, type, options?]
const SECTIONS = [
  ['Contact', [['firstName', 'First name'], ['lastName', 'Last name'], ['preferredName', 'Preferred name'], ['pronouns', 'Pronouns (optional)', 'pronouns', JAA.EEO_CHOICES.pronouns], ['email', 'Email', 'email'], ['phone', 'Phone', 'tel']]],
  ['Location', [['city', 'City'], ['state', 'State'], ['zip', 'ZIP'], ['country', 'Country'], ['location', 'Location as written on forms (e.g. "Nashville, TN")']]],
  ['Links', [['linkedin', 'LinkedIn URL', 'url'], ['github', 'GitHub URL', 'url'], ['portfolio', 'Portfolio URL', 'url'], ['website', 'Other website', 'url']]],
  ['Work authorization', [['workAuthorizedUS', 'Authorized to work in the US?', 'select', YN], ['needsSponsorship', 'Need visa sponsorship?', 'select', YN], ['citizenship', 'Citizenship'], ['over18', 'At least 18?', 'select', YN]]],
  // v0.6.6: your jobs are one list (the editor below this section); "current" = "I currently work here"
  ['Experience', [['yearsExperience', 'Years of experience']]],
  ['Availability & preferences', [['availability', 'Earliest start date'], ['noticePeriod', 'Notice period'], ['salaryExpectation', 'Salary expectation (blank = you answer each time)'], ['willingToRelocate', 'Willing to relocate?', 'select', YN], ['howDidYouHear', 'Default "How did you hear about us?"']]],
  // Voluntary self-ID: "Choose…" (empty = not set) until you pick; empty fields stay yellow on forms for you.
  ['Voluntary self-identification (EEO, optional)', [['eeo.gender', 'Gender', 'eeo', JAA.EEO_CHOICES.gender], ['eeo.transgender', 'Transgender?', 'eeo', JAA.EEO_CHOICES.transgender], ['eeo.sexualOrientation', 'Sexual orientation', 'eeo', JAA.EEO_CHOICES.sexualOrientation], ['eeo.disability', 'Disability', 'eeo', JAA.EEO_CHOICES.disability], ['eeo.veteran', 'Veteran status', 'eeo', JAA.EEO_CHOICES.veteran], ['eeo.ethnicity', 'Race / ethnicity', 'eeo', JAA.EEO_CHOICES.ethnicity], ['eeo.hispanicLatino', 'Hispanic or Latino?', 'eeo', JAA.EEO_CHOICES.hispanicLatino]]],
  ['Signature & summary', [['signature', 'E-signature (typed name)'], ['summary', 'Short professional summary (used by the AI for free-text answers)', 'textarea'], ['resumeText', 'Resume text (paste plain text; the AI uses it to draft long answers like "Why us?")', 'textarea']]]
];
const STYLE_FIELDS = [['toneNotes', 'Tone notes (e.g. "direct, warm, concrete examples, no buzzwords, short sentences")', 'textarea'], ['writingSamples', 'Writing samples: a few paragraphs you wrote yourself', 'textarea']];

const state = { profile: null, answerBank: [], settings: null, resume: null, applications: [], profileId: '', profileList: [] };
const get = (o, path) => path.split('.').reduce((a, k) => (a == null ? a : a[k]), o);
const set = (o, path, v) => { const ks = path.split('.'); let a = o; ks.slice(0, -1).forEach(k => { a[k] = a[k] || {}; a = a[k]; }); a[ks[ks.length - 1]] = v; };
const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const PROFILE_TABS = {
  personal: ['Contact', 'Location', 'Links', 'Work authorization', 'Experience', 'Availability & preferences', 'Signature & summary'],
  education: [],
  work: [],
  skills: [],
  eeo: ['Voluntary self-identification (EEO, optional)']
};

function fieldInput(path, label, type, opts) {
  const l = document.createElement('label');
  l.textContent = label;
  let input;
  if (type === 'select') {
    input = document.createElement('select');
    opts.forEach(o => { const op = document.createElement('option'); op.value = o; op.textContent = o || '—'; input.appendChild(op); });
  } else if (type === 'eeo') {
    input = document.createElement('select');
    input.dataset.eeo = '1';
    const ph = document.createElement('option'); ph.value = ''; ph.textContent = 'Choose… (not set)'; input.appendChild(ph);
    opts.forEach(o => { const op = document.createElement('option'); op.value = op.textContent = o; input.appendChild(op); });
  } else if (type === 'pronouns') {
    input = document.createElement('input'); input.type = 'text'; input.placeholder = 'Not set';
    const dl = document.createElement('datalist'); dl.id = 'dl-' + path.replace(/\W/g, '');
    opts.forEach(o => { const op = document.createElement('option'); op.value = o; dl.appendChild(op); });
    input.setAttribute('list', dl.id); l.appendChild(dl);
  } else if (type === 'textarea') {
    input = document.createElement('textarea');
    l.style.gridColumn = '1 / -1';
  } else {
    input = document.createElement('input'); input.type = type || 'text';
  }
  input.dataset.path = path;
  input.value = get(state.profile, path) || '';
  if ((type === 'select' || type === 'eeo') && get(state.profile, path) && !opts.includes(get(state.profile, path))) {
    const own = get(state.profile, path); const op = document.createElement('option'); op.value = op.textContent = own; input.appendChild(op); input.value = own;
  }
  l.appendChild(input);
  return l;
}

function appendSections(pane, titles) {
  for (const [title, fields] of SECTIONS) {
    if (!titles.includes(title)) continue;
    const h = document.createElement('h3'); h.textContent = title; pane.appendChild(h);
    const grid = document.createElement('div'); grid.className = 'grid';
    for (const [path, label, type, opts] of fields) grid.appendChild(fieldInput(path, label, type, opts));
    pane.appendChild(grid);
    if (title === 'Contact') appendContactPills(pane);
  }
}

function appendContactPills(pane) {
  const p = state.profile || {};
  const bits = [
    [p.location || [p.city, p.state, p.zip].filter(Boolean).join(', '), '📍'],
    [p.email, '✉'],
    [p.phone, '☎'],
    [p.linkedin, 'in'],
    [p.github, 'gh']
  ].filter(x => x[0]);
  if (!bits.length) return;
  const row = document.createElement('div'); row.className = 'contact-pills';
  bits.forEach(([t, ic]) => { const s = document.createElement('span'); s.textContent = ic + ' ' + t; s.title = t; row.appendChild(s); });
  pane.appendChild(row);
}

// missing: [label, profile tab ('' = the Resume section), note]; a missing resume comes first, importing it fills the rest
function profileCompletion() {
  const p = state.profile || {};
  const missing = [];
  if (!(p.firstName && p.lastName)) missing.push(['Add your name', 'personal']);
  if (!p.email) missing.push(['Add your email', 'personal']);
  if (!p.phone) missing.push(['Add your phone', 'personal']);
  if (!JAA.educationListOf(p).some(e => e.school)) missing.push(['Add education', 'education']);
  if (!(p.workHistory || []).some(j => j.company || j.title)) missing.push(['Add work experience', 'work']);
  if (!(p.skills || []).length) missing.push(['Add skills', 'skills']);
  if (!state.resume) missing.unshift(['Upload a resume']);
  else if (JAA.resumeEmpty(state.resume)) missing.unshift(['Re-import your resume', '', 'the saved copy is empty']);
  return { ok: !missing.length, missing };
}

function renderProfileSide() {
  const side = $('profSide');
  if (!side) return;
  side.innerHTML = '';
  const c = profileCompletion();
  const card = document.createElement('div');
  card.className = 'comp' + (c.ok ? '' : ' incomplete');
  card.innerHTML = c.ok
    ? '<h3>✓ Profile ready</h3><p>Great job! Your profile looks complete. Start applying — Fill never presses Submit for you.</p>'
    : '<h3>Finish your profile</h3><p>A few details still help autofill work better.</p>';
  if (!c.ok) {
    const ul = document.createElement('ul');
    c.missing.forEach(([label, , note]) => { const li = document.createElement('li'); li.textContent = label + (note ? ` (${note})` : ''); ul.appendChild(li); });
    card.appendChild(ul);
  }
  // the button does the first thing on the list
  const [label, tab] = c.ok ? ['Manage resume'] : c.missing[0];
  const go = document.createElement('button');
  go.type = 'button'; go.className = 'primary'; go.textContent = label;
  go.addEventListener('click', () => {
    if (!tab) { location.hash = '#resume'; $('resume').scrollIntoView(); return; }
    readProfile(); setProfileTab(tab); renderProfileSide();
    $('profTabs').scrollIntoView({ block: 'center' });
    const f = document.querySelector(`#ptab-${tab} input, #ptab-${tab} textarea, #ptab-${tab} button`);
    if (f) f.focus({ preventScroll: true });
  });
  card.appendChild(go);
  side.appendChild(card);
  const links = [
    ['#resume', '📄', 'Manage my resume'],
    ['#tracker', '📋', 'Open tracker'],
    ['#style', '✍️', 'Writing style']
  ];
  links.forEach(([href, ic, label]) => {
    const a = document.createElement('a'); a.className = 'qlink'; a.href = href;
    a.innerHTML = `<span aria-hidden="true">${ic}</span><span class="ql">${label}</span><span class="chev">›</span>`;
    side.appendChild(a);
  });
}

function setProfileTab(name) {
  state.profileTab = name;
  document.querySelectorAll('#profTabs [data-ptab]').forEach(b => {
    const on = b.dataset.ptab === name;
    b.classList.toggle('on', on);
    b.setAttribute('aria-selected', on ? 'true' : 'false');
  });
  document.querySelectorAll('#profileForm .ptab').forEach(p => p.classList.toggle('on', p.dataset.ptab === name));
}

function renderProfile() {
  const root = $('profileForm');
  root.innerHTML = '';
  $('styleForm').innerHTML = '';
  const panes = {
    personal: Object.assign(document.createElement('div'), { className: 'ptab', id: 'ptab-personal' }),
    education: Object.assign(document.createElement('div'), { className: 'ptab', id: 'ptab-education' }),
    work: Object.assign(document.createElement('div'), { className: 'ptab', id: 'ptab-work' }),
    skills: Object.assign(document.createElement('div'), { className: 'ptab', id: 'ptab-skills' }),
    eeo: Object.assign(document.createElement('div'), { className: 'ptab', id: 'ptab-eeo' })
  };
  Object.entries(panes).forEach(([k, el]) => { el.dataset.ptab = k; root.appendChild(el); });

  appendSections(panes.personal, PROFILE_TABS.personal);
  appendSections(panes.eeo, PROFILE_TABS.eeo);

  // Work experience editor
  const workBox = document.createElement('div'); workBox.id = 'jobsBox'; panes.work.appendChild(workBox);
  if (state.expEd) state.expEd.cancel();
  state.expEd = JAA.expEditor.mount(workBox, state.profile.workHistory || [], { mode: 'profile', debounceMs: 600, onChange: saveExperience });

  renderEducation(panes.education);
  // compact timeline preview above the editor
  const eduPrev = document.createElement('div'); eduPrev.className = 'edu-timeline';
  JAA.educationListOf(state.profile).filter(e => e.school).forEach(e => {
    const d = document.createElement('div'); d.className = 'ed';
    d.innerHTML = `<div class="when">${esc([e.start, e.end].filter(Boolean).join(' – ') || 'Dates TBD')}</div><div class="school">${esc(e.school)}</div><div class="deg">${esc([e.degree, e.field].filter(Boolean).join(' · '))}</div>`;
    eduPrev.appendChild(d);
  });
  if (eduPrev.childNodes.length) panes.education.insertBefore(eduPrev, panes.education.firstChild);

  renderProjects(panes.skills);
  const h3b = document.createElement('h3'); h3b.textContent = 'Skills, certifications & languages'; panes.skills.appendChild(h3b);
  const note = document.createElement('p'); note.className = 'muted small'; note.textContent = 'Skills and languages comma-separated (commas inside brackets kept); one certification per line.'; panes.skills.appendChild(note);
  const g = document.createElement('div'); g.className = 'grid';
  [['skills', 'Skills'], ['certifications', 'Certifications'], ['languages', 'Languages']].forEach(([k, l]) => {
    const lab = document.createElement('label'); lab.textContent = l; lab.style.gridColumn = '1 / -1';
    const ta = document.createElement('textarea'); ta.dataset.list = k; ta.value = k === 'certifications' ? JAA.splitLines((state.profile[k] || []).join('\n')).join('\n') : (state.profile[k] || []).join(', ');
    lab.appendChild(ta); g.appendChild(lab);
  });
  panes.skills.appendChild(g);

  // Writing style still lives under #style
  for (const [path, label, type] of STYLE_FIELDS) $('styleForm').appendChild(fieldInput(path, label, type));
  const ws = document.querySelector('[data-path="writingSamples"]'); if (ws) ws.rows = 8;

  if (!$('profTabs').dataset.bound) {
    $('profTabs').dataset.bound = '1';
    $('profTabs').addEventListener('click', e => {
      const b = e.target.closest('[data-ptab]');
      if (!b) return;
      readProfile();
      setProfileTab(b.dataset.ptab);
      renderProfileSide();
    });
  }
  setProfileTab(state.profileTab || 'personal');
  renderProfileSide();
}

/* v0.6: education is a list (one entry is the highest degree, used for single "Degree" questions) */
const EDU_FIELDS = [['school', 'School'], ['degree', 'Degree', 'degree'], ['field', 'Field of study'], ['location', 'Location'], ['start', 'Start'], ['end', 'End (or expected)'], ['status', 'Status', 'status']];
function renderEducation(root) {
  const p = state.profile;
  p.educationList = JAA.educationListOf(p).map(e => Object.assign({}, e));
  JAA.syncEducation(p);
  const h3 = document.createElement('h3'); h3.textContent = 'Education'; root.appendChild(h3);
  const note = document.createElement('p'); note.className = 'muted small'; note.textContent = 'Most recent first. Forms that ask for several schools get them in this order; single "School" / "Degree" questions use the one marked Highest degree.'; root.appendChild(note);
  const box = document.createElement('div'); box.className = 'jobs'; box.id = 'eduBox'; root.appendChild(box);
  const optList = (opts, v) => opts.map(([k, l]) => `<option value="${esc(k)}"${k === v ? ' selected' : ''}>${esc(l)}</option>`).join('') + (v && !opts.some(([k]) => k === v) ? `<option value="${esc(v)}" selected>${esc(v)}</option>` : '');
  p.educationList.forEach((e, i) => {
    const d = document.createElement('div'); d.className = 'jobed';
    d.innerHTML = `<div class="grid">${EDU_FIELDS.map(([k, l, t]) => t === 'degree'
      ? `<label>${l}<select data-edu="${i}" data-ek="${k}">${optList([['', '—']].concat(JAA.DEGREES.map(x => [x, x])), e[k] || '')}</select></label>`
      : t === 'status' ? `<label>${l}<select data-edu="${i}" data-ek="${k}">${optList(JAA.EDU_STATUS, e[k] || 'completed')}</select></label>`
      : `<label>${l}<input type="text" data-edu="${i}" data-ek="${k}" value="${esc(e[k] || '')}"></label>`).join('')}</div>
      <div class="row" style="margin-top:6px;gap:12px"><label class="check inline"><input type="radio" name="eduHighest" data-eduhi="${i}"${e.highest ? ' checked' : ''}> Highest degree</label>
      <button class="secondary" type="button" data-eduup="${i}" title="Move up"${i ? '' : ' disabled'}>↑</button><button class="secondary" type="button" data-edudown="${i}" title="Move down"${i < p.educationList.length - 1 ? '' : ' disabled'}>↓</button>
      <button class="x" data-edudel="${i}" type="button" title="Remove this school">× remove</button></div>`;
    box.appendChild(d);
  });
  const add = document.createElement('button'); add.type = 'button'; add.className = 'secondary'; add.textContent = '+ Add school';
  add.onclick = () => { readProfile(); state.profile.educationList.push({ school: '', degree: '', field: '', location: '', start: '', end: '', status: 'completed', highest: !state.profile.educationList.length }); renderProfile(); dirty(); };
  root.appendChild(add);
  const move = (i, j) => { readProfile(); const L = state.profile.educationList; if (j < 0 || j >= L.length) return; [L[i], L[j]] = [L[j], L[i]]; renderProfile(); dirty(); };
  box.querySelectorAll('[data-eduup]').forEach(b => b.onclick = () => move(+b.dataset.eduup, +b.dataset.eduup - 1));
  box.querySelectorAll('[data-edudown]').forEach(b => b.onclick = () => move(+b.dataset.edudown, +b.dataset.edudown + 1));
  box.querySelectorAll('[data-edudel]').forEach(b => b.onclick = () => { readProfile(); state.profile.educationList.splice(+b.dataset.edudel, 1); state.profile.educationList.forEach(e => { e.highest = false; }); JAA.syncEducation(state.profile); renderProfile(); dirty(); });
}

/* v0.6: projects (kept apart from work history; used by the AI for "tell us about a project" answers) */
const PROJ_FIELDS = [['name', 'Name'], ['link', 'Link'], ['role', 'Role / type'], ['start', 'Start'], ['end', 'End'], ['description', 'Description']];
function renderProjects(root) {
  const p = state.profile;
  const h3 = document.createElement('h3'); h3.textContent = 'Projects'; root.appendChild(h3);
  const box = document.createElement('div'); box.className = 'jobs'; box.id = 'projBox'; root.appendChild(box);
  (p.projects || []).forEach((x, i) => {
    const d = document.createElement('div'); d.className = 'jobed';
    d.innerHTML = `<div class="grid">${PROJ_FIELDS.map(([k, l]) => `<label>${l}<input type="text" data-proj="${i}" data-pk="${k}" value="${esc(x[k] || '')}"></label>`).join('')}</div>
      <label style="margin-top:6px">Tech (comma-separated)<input type="text" data-proj="${i}" data-pk="tech" value="${esc((x.tech || []).join(', '))}"></label>
      <label style="margin-top:6px">Bullets (one per line)<textarea rows="3" data-proj="${i}" data-pk="bullets">${esc((x.bullets || []).join('\n'))}</textarea></label>
      <button class="x" data-projdel="${i}" type="button" title="Remove this project">× remove</button>`;
    box.appendChild(d);
  });
  const add = document.createElement('button'); add.type = 'button'; add.className = 'secondary'; add.textContent = '+ Add project';
  add.onclick = () => { readProfile(); (state.profile.projects = state.profile.projects || []).push({ name: '', link: '', role: '', start: '', end: '', description: '', tech: [], bullets: [] }); renderProfile(); dirty(); };
  root.appendChild(add);
  box.querySelectorAll('[data-projdel]').forEach(b => b.onclick = () => { readProfile(); state.profile.projects.splice(+b.dataset.projdel, 1); renderProfile(); dirty(); });
}

/* work history (v0.6.6 card editor, saved automatically), then education, projects, skills */
function renderJobs(root) {
  const p = state.profile;
  const box = document.createElement('div'); box.id = 'jobsBox'; root.appendChild(box);
  if (state.expEd) state.expEd.cancel(); // re-rendered from newer data; readProfile() already saved local edits
  state.expEd = JAA.expEditor.mount(box, state.profile.workHistory || [], { mode: 'profile', debounceMs: 600, onChange: saveExperience });
  renderEducation(root);
  renderProjects(root);
  const h3b = document.createElement('h3'); h3b.textContent = 'Skills, certifications & languages (skills and languages comma-separated, commas inside brackets are kept; one certification per line)'; root.appendChild(h3b);
  const g = document.createElement('div'); g.className = 'grid';
  [['skills', 'Skills'], ['certifications', 'Certifications'], ['languages', 'Languages']].forEach(([k, l]) => {
    const lab = document.createElement('label'); lab.textContent = l; lab.style.gridColumn = '1 / -1';
    const ta = document.createElement('textarea'); ta.dataset.list = k; ta.value = k === 'certifications' ? JAA.splitLines((p[k] || []).join('\n')).join('\n') : (p[k] || []).join(', ');
    lab.appendChild(ta); g.appendChild(lab);
  });
  root.appendChild(g);
}

const fmtDay = d => d ? new Date(d).toLocaleDateString([], { month: 'short', day: 'numeric', year: 'numeric' }) : '';
function renderBank() {
  const tb = $('bankRows');
  tb.innerHTML = '';
  state.answerBank.forEach((row, i) => {
    const tr = document.createElement('tr');
    const src = row.source === 'learned'
      ? `learned${row.site ? ' · ' + esc(row.site) : ''}${row.company ? ' · ' + esc(row.company) : ''}<br>${esc(fmtDay(row.updatedAt || row.createdAt))}`
      : (row.source === 'manual' || !row.source ? 'added by you' + (row.updatedAt ? '<br>' + esc(fmtDay(row.updatedAt)) : '') : esc(row.source));
    tr.innerHTML = `<td><textarea data-i="${i}" data-k="q">${esc(row.q)}</textarea></td><td><textarea data-i="${i}" data-k="a">${esc(row.a)}</textarea></td>
      <td class="muted small">${src}${row.companySpecific ? '<br><span class="tagcs" title="Saved as a template: {company} is replaced with the company you apply to">company-specific</span>' : ''}</td>
      <td><button class="x" data-del="${i}" title="Delete">×</button></td>`;
    tb.appendChild(tr);
  });
  tb.querySelectorAll('textarea').forEach(t => t.oninput = () => {
    const r = state.answerBank[+t.dataset.i];
    r[t.dataset.k] = t.value; r.updatedAt = new Date().toISOString();
    if (!r.source) r.source = 'manual';
    dirty();
  });
  tb.querySelectorAll('[data-del]').forEach(b => b.onclick = () => { state.answerBank.splice(+b.dataset.del, 1); renderBank(); dirty(); });
}

function renderSettings() {
  for (const k of Object.keys(JAA.DEFAULT_SETTINGS)) {
    const el = $('s_' + k); if (!el) continue;
    if (el.type === 'checkbox') el.checked = !!state.settings[k]; else el.value = state.settings[k];
  }
  // Check Chrome AI status
  checkAIStatus();
}

async function checkAIStatus() {
  const statusEl = $('aiStatus');
  if (!statusEl) return;
  statusEl.innerHTML = '<span style="color:#888">Checking AI engines...</span>';
  
  const chromeResult = await new Promise(resolve => {
    chrome.runtime.sendMessage({ type: 'chromeai:check' }, r => {
      void chrome.runtime.lastError;
      resolve(r || { available: false, reason: 'no_response' });
    });
  });
  
  const ollamaResult = await new Promise(resolve => {
    chrome.runtime.sendMessage({ type: 'ollama:test', settings: state.settings }, r => {
      void chrome.runtime.lastError;
      resolve(r || { ok: false });
    });
  });
  
  const parts = [];
  if (chromeResult.available) {
    parts.push('<span style="color:#0a0">● Chrome built-in AI available</span>');
  } else {
    parts.push('<span style="color:#888">○ Chrome built-in AI unavailable' + 
      (chromeResult.reason === 'api_unavailable' ? ' (Chrome 138+ required)' : '') + '</span>');
  }
  
  if (ollamaResult.ok) {
    parts.push('<span style="color:#0a0">● Ollama connected</span>');
  } else {
    parts.push('<span style="color:#888">○ Ollama disconnected</span>');
  }
  
  const engine = state.settings.aiEngine || 'auto';
  let statusText = '';
  if (engine === 'auto') {
    if (chromeResult.available) statusText = ' → <strong>Using Chrome AI</strong>';
    else if (ollamaResult.ok) statusText = ' → <strong>Using Ollama</strong>';
    else statusText = ' → <strong>Using rules only</strong>';
  } else if (engine === 'chrome') {
    statusText = chromeResult.available ? ' → <strong>Using Chrome AI</strong>' : ' → <strong>Chrome AI unavailable</strong>';
  } else {
    statusText = ollamaResult.ok ? ' → <strong>Using Ollama</strong>' : ' → <strong>Ollama disconnected</strong>';
  }
  
  statusEl.innerHTML = parts.join(' &nbsp; ') + statusText;
}
function readSettings() {
  for (const k of Object.keys(JAA.DEFAULT_SETTINGS)) {
    const el = $('s_' + k); if (!el) continue;
    state.settings[k] = el.type === 'checkbox' ? el.checked : (el.type === 'number' ? Number(el.value) || JAA.DEFAULT_SETTINGS[k] : el.value.trim());
  }
}
function readProfile() {
  document.querySelectorAll('#profileForm [data-path], #styleForm [data-path]').forEach(el => set(state.profile, el.dataset.path, el.value.trim()));
  if (state.expEd) { state.expEd.flush(); state.profile.workHistory = state.expEd.value(); JAA.syncCurrent(state.profile); }
  document.querySelectorAll('#profileForm [data-list]').forEach(el => { state.profile[el.dataset.list] = el.dataset.list === 'certifications' ? JAA.splitLines(el.value) : JAA.splitList(el.value); });
  const edu = state.profile.educationList = JAA.educationListOf(state.profile);
  document.querySelectorAll('#profileForm [data-edu]').forEach(el => { const e = edu[+el.dataset.edu]; if (e) e[el.dataset.ek] = el.value.trim(); });
  const hi = document.querySelector('#profileForm [data-eduhi]:checked');
  if (hi) edu.forEach((e, i) => { e.highest = i === +hi.dataset.eduhi; });
  JAA.syncEducation(state.profile);
  const pr = state.profile.projects = state.profile.projects || [];
  document.querySelectorAll('#profileForm [data-proj]').forEach(el => {
    const x = pr[+el.dataset.proj]; if (!x) return;
    const k = el.dataset.pk;
    x[k] = k === 'bullets' ? el.value.split('\n').map(t => t.trim()).filter(Boolean) : k === 'tech' ? JAA.splitList(el.value) : el.value.trim();
  });
}

// another tab saved the profile: show it right away unless you are in the middle of editing it here
// (then your edits are merged with it when you save)
function profileChangedElsewhere(p) {
  const a = document.activeElement;
  const busy = dirtyFlag || (state.expEd && state.expEd.pending()) || (a && a.closest && a.closest('[data-exp]'));
  if (busy) { $('saved').textContent = 'Your profile was updated in another tab; your changes here will be merged when you save.'; return; }
  const y = window.scrollY;
  setProfile(p); renderProfile(); window.scrollTo(0, y);
  $('saved').textContent = 'Profile updated from another tab';
}

function renderResume() {
  const r = state.resume;
  const empty = JAA.resumeEmpty(r);
  $('resumeInfo').textContent = !r ? 'No resume saved yet. Drop your PDF or Word resume below.'
    : empty ? `⚠ Your saved resume "${r.name}" is empty (0 KB), so job sites would get a blank file. Drop the same file below again to fix it (an earlier version saved PDFs incorrectly).`
      : `Master resume: ${r.name} (${Math.max(1, Math.round((r.size || 0) / 1024))} KB). Drop a new file below to replace it.`;
  $('resumeInfo').classList.toggle('bad', empty);
  $('resumeRemove').hidden = !r;
}
function mountImporter() {
  JAA.importer.mount($('importer'), {
    useAI: () => $('importAI').checked, // read when a file is imported
    profileId: () => state.profileId,
    onSaved: async () => { if (switchedAway) { if (!dirtyFlag) location.reload(); return; } const all = await JAA.loadAll(); setProfile(all.profile); state.resume = all.resume; renderProfile(); renderResume(); $('saved').textContent = 'Profile updated from your resume'; }
  });
}

/* ---------- tailoring rules + saved resumes ---------- */
const RULE_EXAMPLES = ['Keep to 2 pages', 'Use US spelling', "Don't change job titles", 'Never remove my most recent job bullets', 'Never use the word "passionate"'];
function renderRules() {
  const ul = $('ruleList'); ul.innerHTML = '';
  const rules = state.settings.tailoringRules || [];
  if (!rules.length) ul.innerHTML = '<li class="muted">No rules yet. Add one below, or click an example.</li>';
  const parsed = JAA.tailor.parseRules(rules).notes;
  rules.forEach((r, i) => {
    const n = parsed.find(x => x.rule === r.trim());
    const li = document.createElement('li');
    li.innerHTML = `<span class="t">${esc(r)}</span>${n && n.check !== 'ai' ? '<span class="tagok">checked</span>' : '<span class="tagai">AI</span>'}<button class="x" data-rdel="${i}" type="button" title="Remove">×</button>`;
    ul.appendChild(li);
  });
  ul.querySelectorAll('[data-rdel]').forEach(b => b.onclick = () => { state.settings.tailoringRules.splice(+b.dataset.rdel, 1); renderRules(); dirty(); });
  const ex = $('ruleExamples'); ex.innerHTML = '<span class="muted">Examples:</span>';
  RULE_EXAMPLES.filter(e => !rules.includes(e)).forEach(e => { const b = document.createElement('button'); b.type = 'button'; b.className = 'ex'; b.textContent = '+ ' + e; b.onclick = () => addRule(e); ex.appendChild(b); });
}
function addRule(text) {
  text = String(text || '').trim(); if (!text) return;
  state.settings.tailoringRules = (state.settings.tailoringRules || []).concat([text]);
  renderRules(); dirty();
}
async function renderLibrary() {
  const { tailored = [] } = await chrome.storage.local.get('tailored');
  const tb = $('libRows'); tb.innerHTML = '';
  const list = tailored.slice().sort((a, b) => b.createdAt - a.createdAt);
  if (!list.length) { tb.innerHTML = '<tr><td colspan="6" class="muted">None yet. On a job page, type "tailor my resume for this job" in the assistant chat.</td></tr>'; return; }
  list.forEach(t => {
    const app = state.applications.find(a => a.tailoredId === t.id || (t.jobKey && a.key === t.jobKey));
    const tr = document.createElement('tr');
    tr.innerHTML = `<td>${esc(fmtFull(t.createdAt))}</td><td>${t.url ? `<a href="${esc(t.url)}" target="_blank" rel="noopener">${esc(t.title || t.url)}</a>` : esc(t.title)}<div class="muted small">${esc(t.company)}${usedProfile({ profileId: t.profileId })}</div></td>
      <td class="muted">${t.changes || 0} · ${t.pages || '?'} p.</td><td>${(t.files || []).map((f, k) => `<a class="dl" href="#" data-dl="${esc(t.id)}" data-k="${k}">⬇ ${/pdf/.test(f.mime) ? 'PDF' : 'Word'}</a>`).join('')}</td>
      <td class="muted">${app ? esc(app.status || '') : 'not in tracker'}</td><td><button class="x" data-tdel="${esc(t.id)}" type="button" title="Delete">×</button></td>`;
    tb.appendChild(tr);
  });
  tb.querySelectorAll('[data-dl]').forEach(a => a.onclick = e => {
    e.preventDefault();
    const t = list.find(x => x.id === a.dataset.dl); const f = t && t.files[+a.dataset.k]; if (!f) return;
    const el = document.createElement('a'); el.href = f.dataUrl; el.download = f.name; el.click();
  });
  tb.querySelectorAll('[data-tdel]').forEach(b => b.onclick = async () => {
    if (!confirm('Delete this tailored resume?')) return;
    const { tailored: cur = [] } = await chrome.storage.local.get('tailored');
    await chrome.storage.local.set({ tailored: cur.filter(x => x.id !== b.dataset.tdel) });
    renderLibrary();
  });
}

const fmt = d => d ? new Date(d).toLocaleString([], { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '';
const sendBg = msg => new Promise(res => chrome.runtime.sendMessage(msg, r => { void chrome.runtime.lastError; res(r || {}); }));
const today = () => new Date().toLocaleDateString('en-CA'); // local YYYY-MM-DD
function appMatches(a) {
  const q = ($('appSearch').value || '').trim().toLowerCase();
  const st = $('appStage').value;
  if (st && (a.stage || 'saved') !== st) return false;
  if ($('appSaved').checked && !a.bookmarked) return false;
  if ($('appDue').checked && !(a.reminderAt && a.reminderAt <= today())) return false;
  if (q && ![a.company, a.title, a.site, a.notes, a.location].join(' ').toLowerCase().includes(q)) return false;
  return true;
}
// "Default" says nothing while it is the only profile
const usedProfile = a => { if (!a.profileId) return ''; const p = state.profileList.find(x => x.id === a.profileId); return p && state.profileList.length < 2 ? '' : ' · profile: ' + esc(p ? p.name : (a.profileName || 'deleted')); };
function renderApps() {
  const tb = $('appRows');
  const sel = $('appStage');
  if (sel.options.length < 2) JAA.STAGES.forEach(([k, l]) => sel.appendChild(new Option(l, k)));
  tb.innerHTML = '';
  if (!state.applications.length) { tb.innerHTML = '<tr><td colspan="6" class="muted">Nothing yet. Fill, submit or ☆ save a job and it shows up here.</td></tr>'; $('appCount').textContent = ''; return; }
  const list = state.applications.map((a, i) => [a, i]).filter(([a]) => appMatches(a));
  const due = state.applications.filter(a => a.reminderAt && a.reminderAt <= today()).length;
  $('appCount').textContent = `${list.length} of ${state.applications.length} shown${due ? ` · ⏰ ${due} reminder${due > 1 ? 's' : ''} due` : ''}`;
  if (!list.length) { tb.innerHTML = '<tr><td colspan="6" class="muted">No matches for this filter.</td></tr>'; return; }
  list.forEach(([a, i]) => {
    const tr = document.createElement('tr');
    if (a.reminderAt && a.reminderAt <= today()) tr.className = 'due';
    const cur = a.stage || 'saved';
    const order = JAA.STAGES.map(x => x[0]);
    const ci = order.indexOf(cur);
    const steps = JAA.STAGES.map(([k, l], n) => `<button type="button" data-stage="${k}" data-i="${i}" class="${k === cur ? 'cur' : (cur !== 'rejected' && k !== 'rejected' && n < ci ? 'past' : '')}${k === 'rejected' ? ' rej' : ''}" title="${esc(l)}${a.stageDates && a.stageDates[k] ? ' · ' + esc(fmtDay(a.stageDates[k])) : ''}">${esc(l)}</button>`).join('');
    const dates = JAA.STAGES.filter(([k]) => a.stageDates && a.stageDates[k]).map(([k, l]) => `${esc(l)} ${esc(fmtDay(a.stageDates[k]))}`).join(' → ');
    const cls = a.status === 'Applied' ? 'st-ok' : a.status === 'Error - not sent' ? 'st-err' : a.status === 'Submitted' ? 'st-wait' : '';
    const meta = [a.site, a.location, a.salary].filter(Boolean).map(esc).join(' · ');
    tr.innerHTML = `<td><button type="button" class="star${a.bookmarked ? ' on' : ''}" data-star="${i}" title="${a.bookmarked ? 'Saved job' : 'Save job'}">${a.bookmarked ? '★' : '☆'}</button></td>
      <td><b>${esc(a.company)}</b><div><a href="${esc(a.url)}" target="_blank" rel="noopener">${esc(a.title || a.url)}</a></div><div class="muted small">${meta}${a.via === 'tracked' ? ' · tracked without Fill' : ''}${usedProfile(a)}</div><div class="muted small">Last activity ${esc(fmt(a.date))}</div></td>
      <td><div class="stepper">${steps}</div><div class="stdates">${dates}</div></td>
      <td><textarea data-notes="${i}" placeholder="Notes">${esc(a.notes || '')}</textarea><input type="date" data-rem="${i}" value="${esc(a.reminderAt || '')}" title="Reminder date"></td>
      <td><span class="pill-st ${cls}">${esc(a.status || '')}</span>${a.lastError && a.status === 'Error - not sent' ? `<div class="bad small" title="${esc(a.lastError)}">${esc(a.lastError.slice(0, 80))}</div>` : ''}
        <div class="muted small">${a.filled != null ? `${a.filled || 0} filled / ${a.ai || 0} AI / ${a.todo || 0} open` : 'not filled here'}</div>
        ${a.submittedAt ? `<div class="muted small">Submitted ${esc(fmt(a.submittedAt))}</div>` : ''}${a.confirmedAt ? `<div class="muted small">Confirmed ${esc(fmt(a.confirmedAt))}</div>` : ''}</td>
      <td><button class="x" data-del="${i}" title="Remove">×</button></td>`;
    tb.appendChild(tr);
  });
  const keyOf = i => ({ key: state.applications[+i].key, url: state.applications[+i].url });
  tb.querySelectorAll('[data-stage]').forEach(b => b.onclick = async () => { await sendBg({ type: 'tracker:update', entry: keyOf(b.dataset.i), patch: { stage: b.dataset.stage } }); });
  tb.querySelectorAll('[data-notes]').forEach(t => t.onchange = async () => { await sendBg({ type: 'tracker:update', entry: keyOf(t.dataset.notes), patch: { notes: t.value } }); });
  tb.querySelectorAll('[data-rem]').forEach(t => t.onchange = async () => { await sendBg({ type: 'tracker:update', entry: keyOf(t.dataset.rem), patch: { reminderAt: t.value } }); });
  tb.querySelectorAll('[data-star]').forEach(b => b.onclick = async () => { const a = state.applications[+b.dataset.star]; await sendBg({ type: 'tracker:bookmark', entry: { key: a.key, url: a.url }, on: !a.bookmarked }); });
  tb.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => { state.applications.splice(+b.dataset.del, 1); await chrome.storage.local.set({ applications: state.applications }); renderApps(); });
}

/* ---------- v0.5: Fields to fill (toggle tree) + Behaviour (instant save) ---------- */
async function saveSetting(k, v) {
  state.settings[k] = v;
  const { settings: cur = {} } = await chrome.storage.local.get('settings');
  cur[k] = v;
  await chrome.storage.local.set({ settings: cur });
  $('saved').textContent = 'Saved ' + new Date().toLocaleTimeString();
}
function renderFieldTree() {
  const box = $('fieldTree'); box.innerHTML = '';
  const t = state.settings.fieldToggles || {};
  JAA.FIELD_GROUPS.forEach(([group, items]) => {
    const fs = document.createElement('fieldset');
    const on = items.filter(([k]) => t[k] !== false).length;
    fs.innerHTML = `<legend><label><input type="checkbox" data-group="${esc(group)}"> ${esc(group)}</label></legend>` +
      items.map(([k, l]) => `<label class="ch"><input type="checkbox" data-field="${esc(k)}"${t[k] !== false ? ' checked' : ''}> ${esc(l)}</label>`).join('');
    const g = fs.querySelector('[data-group]');
    g.checked = on === items.length; g.indeterminate = on > 0 && on < items.length;
    box.appendChild(fs);
  });
  const write = async () => {
    const nt = {};
    box.querySelectorAll('[data-field]').forEach(c => { if (!c.checked) nt[c.dataset.field] = false; });
    await saveSetting('fieldToggles', nt);
    renderFieldTree();
  };
  box.querySelectorAll('[data-field]').forEach(c => c.onchange = write);
  box.querySelectorAll('[data-group]').forEach(g => g.onchange = () => { g.closest('fieldset').querySelectorAll('[data-field]').forEach(c => { c.checked = g.checked; }); write(); });
}
function initBehaviour() {
  renderFieldTree();
  $('fieldsAll').onclick = async () => { await saveSetting('fieldToggles', {}); renderFieldTree(); };
  $('behaviour').addEventListener('change', e => {
    const el = e.target; if (!el.id || !el.id.startsWith('s_')) return;
    const k = el.id.slice(2);
    saveSetting(k, el.type === 'checkbox' ? el.checked : el.value.trim());
  });
  $('tour').onclick = () => sendBg({ type: 'tour:open' });
  ['appSearch', 'appStage', 'appSaved', 'appDue'].forEach(id => $(id).addEventListener(id === 'appSearch' ? 'input' : 'change', renderApps));
}

let dirtyFlag = false;
const pageOpenedAt = new Date().toISOString();
/* The profile can change in another tab while this page is open (the setup wizard's resume import, a second
 * Options tab). state.base is the profile as this page last loaded or saved it; saving keeps only what you
 * changed here and takes everything else from storage, so an old tab can't undo a newer import. */
const clone = o => JSON.parse(JSON.stringify(o || {}));
let lastWritten = '';
function setProfile(p) { state.profile = JAA.migrateProfile(JAA.merge(JAA.EMPTY_PROFILE, p)); state.base = clone(state.profile); }
// Writes to the profile this page shows (state.profileId), even if you switched profiles somewhere else.
// more(bundle) can add other parts of the same profile (the answer bank) to the same write.
async function writeProfile(mine, more) {
  let out = null;
  const r = await JAA.profiles.update(state.profileId, b => {
    out = JAA.mergeEdits(state.base, mine, JAA.migrateProfile(JAA.merge(JAA.EMPTY_PROFILE, b.profile)));
    lastWritten = JSON.stringify(out);
    return Object.assign({ profile: out }, more ? more(b) : null);
  });
  if (!r.ok) throw new Error(r.error);
  return out;
}
// the experience editor saves on its own (debounced), without touching other unsaved fields on the page
let expSaving = Promise.resolve();
function saveExperience(list) {
  expSaving = expSaving.then(async () => {
    const mine = Object.assign(clone(state.base), { workHistory: list });
    JAA.syncCurrent(mine);
    const out = await writeProfile(mine);
    state.base.workHistory = clone(out.workHistory); ['currentEmployer', 'currentTitle', 'currentStartDate'].forEach(k => { state.base[k] = out[k]; });
    state.profile.workHistory = clone(out.workHistory); JAA.syncCurrent(state.profile);
    if (!dirtyFlag) $('saved').textContent = 'Experience saved ' + new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  }).catch(e => { $('saved').textContent = 'Could not save experience: ' + (e && e.message || e); });
  return expSaving;
}
function dirty() { dirtyFlag = true; $('saved').textContent = 'Unsaved changes'; }
/* v0.6.9: download a missing Ollama model here (Ollama's /api/pull via the background), never a terminal.
 * auto=true starts right away (the user just chose this model and saved); otherwise one click. */
let pulling = null;
function offerPull(model, auto) {
  if (!model || pulling) return;
  const box = $('pullBox'), btn = $('pullBtn'), bar = $('pullBar'), txt = $('pullTxt');
  box.hidden = false; btn.hidden = false; btn.disabled = false; bar.hidden = true; $('pullCancel').hidden = true;
  txt.className = 'muted'; txt.textContent = '';
  btn.textContent = '⬇ Download ' + model;
  btn.onclick = () => startPull(model);
  if (auto) startPull(model);
}
function startPull(model) {
  const btn = $('pullBtn'), bar = $('pullBar'), txt = $('pullTxt');
  btn.hidden = true; bar.hidden = false; bar.value = 0; $('pullCancel').hidden = false;
  txt.className = 'muted'; txt.textContent = 'Downloading ' + model + '…';
  pulling = JAA.page.task({ mode: 'pull', model }, m => {
    if (m.type !== 'progress') return;
    bar.value = m.pct || 0;
    txt.textContent = m.total ? `Downloading ${model}: ${JAA.page.fmtBytes(m.completed)} of ${JAA.page.fmtBytes(m.total)} (${m.pct}%)` : (m.status || 'Downloading…');
  });
  pulling.then(() => {
    bar.value = 100; $('pullCancel').hidden = true;
    txt.className = 'good'; txt.textContent = model + ' is downloaded and ready ✓';
    $('testOut').textContent = '';
  }).catch(e => {
    $('pullCancel').hidden = true; bar.hidden = true;
    txt.className = 'bad'; txt.textContent = e.message || String(e);
    $('pullBtn').hidden = false; $('pullBtn').textContent = '⬇ Try again: ' + model;
  }).finally(() => { pulling = null; });
}
// after Save: if the chosen model isn't on this computer yet, download it without asking for a terminal
async function ensureModel(prevModel) {
  if (!state.settings || state.settings.model === prevModel) return;
  const st = await JAA.page.send({ type: 'ollama:status' });
  if (st && st.reachable && st.originOk !== false && !st.hasModel) offerPull(state.settings.model, true);
}

/* ---------- several profiles (lib/profiles.js) ---------- */
let switchedAway = false; // another tab or the popup switched profiles while this page still shows the old one
let switchingHere = false;
function renderProfileBar() {
  const many = state.profileList.length > 1;
  const sel = $('profPick'); sel.innerHTML = '';
  state.profileList.forEach(p => sel.appendChild(new Option(p.name, p.id)));
  sel.value = state.profileId;
  $('profPickWrap').hidden = !many; $('profDelete').hidden = !many; $('profRename').hidden = !many;
  $('profHelp').textContent = many
    ? 'Fill uses this profile. Its resume, summary, education, experience, projects, skills and saved answers are its own. Contact details, links, work authorization, self-identification, salary, writing style, settings and the tracker are shared by all profiles.'
    : 'Applying for different kinds of jobs? Add a profile with its own resume, experience, skills and saved answers. It starts as a copy of this one.';
}
// a switch replaces everything on the page: save first, and reload to show the other profile
async function leaveProfile(step) {
  if (dirtyFlag) {
    if (!confirm('Save your changes to this profile first?')) { renderProfileBar(); return; }
    if (!(await save())) { renderProfileBar(); return; }
  }
  if (state.expEd && state.expEd.flush) await state.expEd.flush();
  await expSaving;
  switchingHere = true;
  const r = await step();
  if (!r.ok) { switchingHere = false; renderProfileBar(); alert(r.error || 'That did not work.'); return; }
  location.reload();
}
function initProfileBar() {
  renderProfileBar();
  const cur = () => state.profileList.find(p => p.id === state.profileId) || { name: '' };
  $('profPick').onchange = () => { const id = $('profPick').value; leaveProfile(() => JAA.profiles.switchTo(id)); };
  $('profNew').onclick = () => { const name = prompt('Name for the new profile (for example "Data engineer"):', ''); if (name !== null) leaveProfile(() => JAA.profiles.create(name)); };
  $('profRename').onclick = async () => { const name = prompt('New name:', cur().name); if (name === null) return; const r = await JAA.profiles.rename(state.profileId, name); if (!r.ok) alert(r.error); };
  $('profDelete').onclick = async () => {
    if (!confirm(`Delete the profile "${cur().name}"? Its resume file, experience, skills and saved answers are removed, and the resume file can't be recovered. Your tracker and other profiles stay.`)) return;
    dirtyFlag = false;
    await msg({ type: 'backup:now', reason: 'before deleting a profile' });
    const id = state.profileId;
    leaveProfile(() => JAA.profiles.remove(id));
  };
}
function profilesChanged(raw) {
  const idx = JAA.profiles.index(raw);
  state.profileList = idx.list;
  if (switchingHere) return;
  if (idx.active === state.profileId) { switchedAway = false; renderProfileBar(); return; }
  switchedAway = true;
  const a = document.activeElement;
  const busy = dirtyFlag || (state.expEd && state.expEd.pending()) || (a && a.closest && a.closest('[data-exp]'));
  if (!busy) { location.reload(); return; }
  const mine = idx.list.find(p => p.id === state.profileId);
  $('saved').textContent = mine ? `You switched profiles in another tab. Saving here still saves to "${mine.name}".` : 'This profile was deleted in another tab. Reload this page.';
}

async function save() {
  readProfile(); readSettings();
  // drop empty "+ Add" rows
  const filled = o => Object.entries(o).some(([k, v]) => !['highest', 'status'].includes(k) && (Array.isArray(v) ? v.length : String(v || '').trim()));
  state.profile.educationList = (state.profile.educationList || []).filter(filled);
  state.profile.projects = (state.profile.projects || []).filter(filled);
  JAA.syncEducation(state.profile);
  state.answerBank = state.answerBank.filter(r => (r.q || '').trim() || (r.a || '').trim());
  await expSaving;
  let out;
  try {
    out = await writeProfile(state.profile, b => {
      // keep answers learned on a job tab while this page was open
      const have = new Set(state.answerBank.map(r => JAA.normText(r.q)));
      b.answerBank.filter(r => r && r.source === 'learned' && (r.updatedAt || r.createdAt) > pageOpenedAt && !have.has(JAA.normText(r.q))).forEach(r => state.answerBank.push(r));
      return { answerBank: state.answerBank };
    });
  } catch (e) { $('saved').textContent = 'Not saved: ' + (e && e.message || e); return false; }
  state.profile = clone(out); state.base = clone(out);
  const { settings: prevSettings = {} } = await chrome.storage.local.get('settings');
  await chrome.storage.local.set({ settings: state.settings });
  ensureModel(prevSettings.model).catch(() => {}); // a newly chosen model starts downloading by itself
  dirtyFlag = false;
  $('saved').textContent = 'Saved ' + new Date().toLocaleTimeString();
  renderBank();
  if (switchedAway) location.reload(); // nothing left to lose here: show the profile that is in use
  return true;
}

function download(name, text, type) {
  const url = URL.createObjectURL(new Blob([text], { type }));
  const a = document.createElement('a'); a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
function csvCell(v) { const s = String(v == null ? '' : v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }

async function importJson(file) {
  const text = await file.text();
  let data;
  try { data = JSON.parse(text); } catch (e) { alert('That file is not valid JSON.'); return; }
  const profile = data.profile || (data.firstName !== undefined || data.email !== undefined ? data : null);
  if (!profile) { alert('No profile found in that file.'); return; }
  state.profile = JAA.migrateProfile(JAA.merge(JAA.EMPTY_PROFILE, profile));
  if (Array.isArray(data.answerBank)) state.answerBank = data.answerBank.map(r => Object.assign({}, r, { q: r.q || r.question || '', a: r.a || r.answer || '' }));
  if (data.settings) state.settings = JAA.merge(JAA.DEFAULT_SETTINGS, data.settings);
  const parts = { profile: state.profile, answerBank: state.answerBank };
  if (data.resume && data.resume.dataUrl) { state.resume = data.resume; parts.resume = data.resume; }
  const r = await JAA.profiles.update(state.profileId, () => parts);
  if (!r.ok) { alert('Not imported: ' + r.error); return; }
  state.base = clone(state.profile);
  await chrome.storage.local.set({ settings: state.settings });
  renderProfile(); renderBank(); renderSettings(); renderResume(); renderRules();
  $('saved').textContent = 'Imported ' + file.name;
}

/* ---------- backups ---------- */
const fmtFull = d => new Date(d).toLocaleString([], { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
const msg = m => new Promise(r => chrome.runtime.sendMessage(m, x => { void chrome.runtime.lastError; r(x || {}); }));
async function renderBackups() {
  const r = await msg({ type: 'backup:list' });
  const tb = $('backupRows'); tb.innerHTML = '';
  const list = (r.backups || []).slice().reverse();
  if (!list.length) { tb.innerHTML = '<tr><td colspan="5" class="muted">No snapshots yet (one is made automatically when your data changes).</td></tr>'; return; }
  list.forEach(b => {
    const tr = document.createElement('tr');
    tr.innerHTML = `<td>${esc(fmtFull(b.at))}</td><td>${esc(b.reason)}</td><td>${esc(b.version || '')}</td><td class="muted">${b.counts ? `${b.counts.profile ? 'profile, ' : ''}${b.counts.answers} answers, ${b.counts.applications} applications` : ''}</td><td><button class="secondary" data-at="${b.at}" type="button">Restore</button></td>`;
    tb.appendChild(tr);
  });
  tb.querySelectorAll('[data-at]').forEach(b => b.onclick = async () => {
    if (!confirm('Restore this snapshot? Your current data is snapshotted first, so you can undo this.')) return;
    const x = await msg({ type: 'backup:restore', at: Number(b.dataset.at) });
    $('backupOut').textContent = x.ok ? 'Restored ✓ Reloading…' : (x.error || 'Restore failed');
    if (x.ok) setTimeout(() => location.reload(), 600);
  });
}
async function backupToFile() {
  const all = await chrome.storage.local.get(['profile', 'answerBank', 'applications', 'settings', 'resume', 'chats', 'sessions', 'profiles', 'profilesParked']);
  const out = Object.assign({ kind: 'job-apply-assistant-backup', version: chrome.runtime.getManifest().version, exportedAt: new Date().toISOString() }, all);
  download(`job-apply-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(out, null, 2), 'application/json');
  $('backupOut').textContent = `Saved backup file (${(all.answerBank || []).length} answers, ${(all.applications || []).length} applications${all.resume ? ', resume' : ''}).`;
}
async function restoreFromFile(file) {
  let data;
  try { data = JSON.parse(await file.text()); } catch (_) { alert('That file is not valid JSON.'); return; }
  const isBackup = data.kind === 'job-apply-assistant-backup' || (data.profile && (data.applications || data.answerBank));
  if (!isBackup) { alert('That is not an AI Job Application Assistant backup file. (Profile exports can be loaded under Import / export.)'); return; }
  if (!confirm(`Restore from ${file.name}? It replaces your profile, answer bank, settings and tracker. Your current data is snapshotted first.`)) return;
  await msg({ type: 'backup:now', reason: 'before restore from file' });
  const toSet = {};
  ['applications', 'settings', 'chats', 'sessions'].forEach(k => { if (data[k] !== undefined && data[k] !== null) toSet[k] = data[k]; });
  if (data.profile) data.profile = JAA.merge(JAA.EMPTY_PROFILE, data.profile);
  if (toSet.settings) toSet.settings = JAA.merge(JAA.DEFAULT_SETTINGS, toSet.settings);
  const r = await JAA.profiles.restore(data, toSet);
  if (!r.ok) { $('backupOut').textContent = r.error || 'Restore failed'; return; }
  dirtyFlag = false;
  $('backupOut').textContent = 'Restored ✓ Reloading…';
  setTimeout(() => location.reload(), 600);
}
function initBackups() {
  $('backupFile').onclick = backupToFile;
  $('restoreFile').onchange = e => { const f = e.target.files[0]; if (f) restoreFromFile(f); e.target.value = ''; };
  $('backupNow').onclick = async () => { const r = await msg({ type: 'backup:now', reason: 'manual' }); $('backupOut').textContent = r.unchanged ? 'Nothing changed since the last snapshot.' : (r.ok ? 'Snapshot saved ✓' : 'Snapshot failed'); renderBackups(); };
  renderBackups();
}

// v0.6.7: "Getting started" checklist at the top (lib/activation.js); local state, hidden once done + dismissed
function initChecklist() {
  const box = $('checklist');
  const jump = id => { const el = document.getElementById(id); if (el) { el.scrollIntoView({ block: 'start' }); el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 1500); } };
  const draw = () => chrome.runtime.sendMessage({ type: 'activation:get' }, r => {
    if (chrome.runtime.lastError || !r || !r.view) return;
    JAA.activation.render(box, r.view, {
      surface: 'options',
      onGo: step => { if (step === 'profile') jump('resume'); else if (step === 'ai') jump('ai'); else chrome.runtime.sendMessage({ type: 'activation:go', step }, () => { void chrome.runtime.lastError; }); },
      onDismiss: () => chrome.runtime.sendMessage({ type: 'activation:dismiss' }, () => { void chrome.runtime.lastError; draw(); })
    });
  });
  draw();
  chrome.storage.onChanged.addListener((ch, area) => { if (area === 'local' && (ch.activation || ch.resume)) draw(); });
}

// v0.6.7 Sites: built-in job sites (read-only) and sites the user allowed from the popup (Remove)
const BUILTIN_NAMES = { 'greenhouse.io': 'Greenhouse', 'jobs.lever.co': 'Lever', 'jobs.ashbyhq.com': 'Ashby', 'myworkdayjobs.com': 'Workday', 'myworkday.com': 'Workday', 'myworkdaysite.com': 'Workday', 'www.linkedin.com': 'LinkedIn Easy Apply' };
async function renderSites() {
  const r = await sendBg({ type: 'sites:list' });
  if (!r.ok) return;
  const host = p => p.replace(/^https?:\/\//, '').replace(/\/\*$/, '');
  const ro = $('sitesBuiltIn'); ro.innerHTML = '';
  for (const p of r.builtIn) {
    const hp = host(p), key = hp.replace(/^\*\./, '');
    const li = document.createElement('li');
    li.innerHTML = '<span class="site-ic" aria-hidden="true"></span><span class="host"></span><span class="meta"></span>';
    li.querySelector('.host').textContent = BUILTIN_NAMES[key] || key;
    li.querySelector('.meta').textContent = hp;
    ro.appendChild(li);
  }
  const ul = $('sitesUser'); ul.innerHTML = '';
  for (const s of r.user) {
    const li = document.createElement('li'); li.dataset.origin = s.origin;
    li.innerHTML = '<span class="site-ic" aria-hidden="true"></span><span class="host"></span><span class="meta"></span><span class="sp"></span><button type="button" class="secondary small-btn">Remove</button>';
    if (!s.granted) li.querySelector('.site-ic').classList.add('off');
    li.querySelector('.host').textContent = s.host === '*' ? 'All sites' : s.host;
    li.querySelector('.meta').textContent = s.granted ? 'Automatic' + (s.addedAt ? ' · added ' + new Date(s.addedAt).toLocaleDateString() : '') : 'Access was removed in Chrome';
    li.querySelector('button').onclick = async e => { e.target.disabled = true; await sendBg({ type: 'sites:remove', origin: s.origin }); renderSites(); };
    ul.appendChild(li);
  }
  $('sitesEmpty').hidden = r.user.length > 0;
}

(async function init() {
  const all = await JAA.loadAll();
  Object.assign(state, all);
  setProfile(all.profile);
  { // one-time: store the migrated experience list (old single "Current job" fields are kept in legacyCurrent)
    const { profile: raw } = await chrome.storage.local.get('profile');
    if (raw && (raw.expVersion || 0) < JAA.EXP_VERSION) { lastWritten = JSON.stringify(state.profile); await JAA.profiles.update(state.profileId, () => ({ profile: state.profile })); }
  }
  await new Promise(r => chrome.runtime.sendMessage({ type: 'tracker:migrate' }, () => { void chrome.runtime.lastError; r(); }));
  state.applications = (await chrome.storage.local.get('applications')).applications || [];
  renderProfile(); renderBank(); renderSettings(); renderResume(); renderApps(); renderRules(); mountImporter(); renderLibrary(); initBehaviour();
  if (!state.settings.useLLM) $('importAI').checked = false;
  $('ruleAdd').onclick = () => { addRule($('ruleNew').value); $('ruleNew').value = ''; };
  $('ruleNew').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); $('ruleAdd').click(); } };

  // the experience editor ([data-exp]) saves itself; everything else waits for Save
  document.addEventListener('input', e => { if (e.target.closest('#profileForm, #ai, #style, #backups, #tailoring') && !e.target.closest('[data-exp]') && e.target.id !== 'ruleNew') dirty(); });
  document.addEventListener('change', e => { 
    if (e.target.closest('#profileForm, #ai, #style, #backups, #tailoring') && !e.target.closest('[data-exp]') && e.target.id !== 'restoreFile' && e.target.id !== 'ruleNew') dirty();
    // Update AI status when engine changes
    if (e.target.id === 's_aiEngine') {
      readSettings();
      checkAIStatus();
    }
  });
  $('ver').textContent = 'v' + chrome.runtime.getManifest().version;
  $('footVer').textContent = 'v' + chrome.runtime.getManifest().version;
  // rating from Settings counts as answered, so the popup card won't ask again (the link itself opens normally)
  $('rateLink').addEventListener('click', () => { sendBg({ type: 'rating:act', action: 'rate' }); });
  initBackups();
  initProfileBar();
  renderSites();
  chrome.storage.onChanged.addListener((ch, area) => { if (area === 'local' && ch.userSites) renderSites(); });
  initChecklist();
  // deep links: options.html#profile, or a request from the chat/popup gear button
  const goto = section => { const el = document.getElementById(section); if (!el) return; el.scrollIntoView({ block: 'start' }); el.classList.add('flash'); setTimeout(() => el.classList.remove('flash'), 1500); const first = (section === 'profile' ? $('profileForm') : el).querySelector('input, textarea, select'); if (first && section === 'profile') first.focus({ preventScroll: true }); };
  const takeGoto = async () => { const { optionsGoto } = await chrome.storage.local.get('optionsGoto'); if (optionsGoto && Date.now() - optionsGoto.at < 15000) { await chrome.storage.local.remove('optionsGoto'); goto(optionsGoto.section); } };
  if (location.hash.length > 1) setTimeout(() => goto(location.hash.slice(1)), 50); else takeGoto();
  chrome.storage.onChanged.addListener(ch => { if (ch.optionsGoto && ch.optionsGoto.newValue) takeGoto(); if (ch.backups) renderBackups(); });
  $('save').onclick = save;
  document.addEventListener('keydown', e => { if ((e.metaKey || e.ctrlKey) && e.key === 's') { e.preventDefault(); save(); } });
  window.addEventListener('beforeunload', e => { if (dirtyFlag) { e.preventDefault(); e.returnValue = ''; } });

  $('bankAdd').onclick = () => { state.answerBank.push({ q: '', a: '', source: 'manual', createdAt: new Date().toISOString() }); renderBank(); dirty(); const t = document.querySelectorAll('#bankRows textarea'); if (t.length) t[t.length - 2].focus(); };

  $('resumeRemove').onclick = async () => { if (!confirm('Remove your master resume from this browser? (Your profile and saved tailored resumes stay.)')) return; const r = await JAA.profiles.update(state.profileId, () => ({ resume: null, resumeMaster: null })); if (!r.ok) { alert(r.error); return; } state.resume = null; renderResume(); };

  $('test').onclick = async () => {
    readSettings();
    $('testOut').className = 'muted'; $('testOut').textContent = 'Testing…';
    chrome.runtime.sendMessage({ type: 'ollama:test', settings: { ollamaUrl: state.settings.ollamaUrl, model: state.settings.model } }, r => {
      const out = $('testOut');
      if (!r) { out.className = 'bad'; out.textContent = 'No reply from background.'; return; }
      out.className = r.ok ? 'good' : 'bad';
      out.textContent = r.ok ? `Connected ✓  Model "${state.settings.model}" is ready. Installed: ${r.models.join(', ')}` : r.error + (r.models && r.models.length ? `\nInstalled: ${r.models.join(', ')}` : '');
      if (r.missingModel) offerPull(r.missingModel, false);
    });
  };
  $('pullCancel').onclick = () => { if (pulling) pulling.cancel(); };

  $('export').onclick = () => {
    readProfile(); readSettings();
    const out = { exportedAt: new Date().toISOString(), profile: state.profile, answerBank: state.answerBank, settings: state.settings };
    if ($('exportResume').checked && state.resume) out.resume = state.resume;
    download('job-apply-profile.json', JSON.stringify(out, null, 2), 'application/json');
  };
  $('import').onchange = e => { const f = e.target.files[0]; if (f) importJson(f); e.target.value = ''; };

  $('csv').onclick = () => {
    const cols = ['date', 'company', 'title', 'site', 'location', 'salary', 'stage', 'status', 'url', 'submittedAt', 'confirmedAt', 'errorAt', 'lastError', 'filled', 'ai', 'todo', 'firstFilled', 'bookmarked', 'notes', 'reminderAt', 'via', 'profileName'];
    const stageCols = JAA.STAGES.map(([k]) => 'stage_' + k);
    const rows = [cols.concat(stageCols).join(',')].concat(state.applications.map(a => cols.map(c => csvCell(c === 'stage' ? (JAA.STAGE_LABEL[a.stage] || a.stage || '') : a[c])).concat(JAA.STAGES.map(([k]) => csvCell(a.stageDates && a.stageDates[k] ? String(a.stageDates[k]).slice(0, 10) : ''))).join(',')));
    download(`job-applications-${new Date().toISOString().slice(0, 10)}.csv`, rows.join('\n'), 'text/csv');
  };
  $('clearApps').onclick = async () => { if (!confirm('Delete every tracked application?')) return; state.applications = []; await chrome.storage.local.set({ applications: [] }); renderApps(); };

  chrome.storage.onChanged.addListener((ch) => {
    if (ch.applications) { state.applications = ch.applications.newValue || []; renderApps(); renderLibrary(); }
    if (ch.tailored) renderLibrary();
    if (ch.profiles) profilesChanged(ch.profiles.newValue);
    if (switchedAway) return; // what changed belongs to another profile than the one on this page
    if (ch.answerBank && !dirtyFlag) { state.answerBank = ch.answerBank.newValue || []; renderBank(); }
    if (ch.profile && JSON.stringify(ch.profile.newValue) !== lastWritten) profileChangedElsewhere(ch.profile.newValue);
  });
})();
