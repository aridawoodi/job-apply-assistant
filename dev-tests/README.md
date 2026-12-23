Playwright scripts used to test this build on a Linux box (not needed to use the extension).
Setup: `npm i playwright && npx playwright install chromium`, then run from the folder that contains these files:
- `node test-mocks.js`: content scripts against mock Greenhouse/Lever/Ashby pages (`mocks/`), mocked AI, plus an Ollama-offline run.
- `node test-live.js`: the same against live Greenhouse/Lever/Ashby postings (fills only, never submits).
- `node mock-ollama.js` (env `ALLOW_EXT=0|1`), then `node e2e.js [url]`: loads the real unpacked extension in Chromium, imports the profile through Options, fills a live page, checks the tracker + CSV.
- `e2e-embed.js` (embedded Greenhouse iframe) and `e2e-msg.js` (popup messaging + generic injection) expect `python3 -m http.server 8765` in `mocks/`.
  Both also open real Lever/Greenhouse job pages and fill sample data there (they never submit).
Paths inside assume `/workspace/job-apply-extension`; edit `EXT` if needed.
- `node e2e-submit.js`: submission tracking with the loaded extension. All Greenhouse/Lever/Ashby traffic is intercepted by Playwright routes and served from `submit-mocks/` (submit -> confirmation, submit -> server 422 -> fix -> resubmit, native POST -> /thanks and /confirmation, browser-blocked required fields, v0.1 tracker migration, badge, toast, CSV). Nothing reaches the real sites.

## v0.2.0 AI + learning tests
- `mock-ollama2.js`: a slow, "thinking" mock Ollama on :11434. It prints `<think>` blocks and has a
  configurable warm-up/chat delay, per-batch delays and think-rejection. Control it via
  `/tmp/mock-ollama-ctl.json`; requests are logged to `/tmp/mock-ollama-log.jsonl`.
- `e2e-ai.js` (run with `mock-ollama2.js` running) covers warm-up, `think:false`, progressive batches,
  short-first/essays-last ordering, per-batch timeouts, Retry, the qwen2.5:3b advice, the think fallback,
  answer learning (fuzzy de-dupe, company templates, pet question never stored, capture at Submit), bank
  reuse and the Options source/edit/delete UI. It uses `submit-mocks/gh-many.html`.
- `e2e.js [url]`: fill-only run on a live posting (never submits). Superseded by `e2e-live-v5.js` (v0.5), which also aborts every non-GET request.

## v0.3.0 tests
Start `node mock-ollama2.js` fresh before each script (it clears its request log on start). It now streams
NDJSON (`stream:true`) and answers batch, draft and chat requests.
- `e2e-v3.js`: the loaded extension on routed mock pages (`v3-mocks/`, via `v3-lib.js`). Covers the
  bigger button, pulse and badge; chat Q&A with chips and free-text answers, saving per the learning
  rules (EEO, pet and consent not saved); combobox peeking; drafts with Accept / Edit / streamed
  Regenerate (job description, tone and samples in the prompt); the Review step with sources, jump
  links and checklist; free-form chat with validated ACTIONs plus Undo, and rejected pet / invalid-option
  actions; EEO and personal values withheld from the model; the non-blocking submit warning (the user's own
  submit goes through); resize, minimize and size memory; gear → Options profile; chat history across
  reload; popup; rolling 5 backups, backup file and restore; reduced motion. It writes `screenshots/1-9`.
- `e2e-steps.js`: multi-step support. Covers SPA steps ("Step N of 3" plus a progress bar) with
  auto-fill after the user's own Next, header progress, a session holding all steps and a cross-step review;
  Workday (sign-in page left alone, page-navigation steps with a `progressBar`, listbuttons); the
  LinkedIn Easy Apply modal (progress %); and *Auto-fill next steps* turned off. It also checks that
  Next is only ever pressed by trusted clicks (the user's own). It writes `screenshots/10-12`.
- `render-icons.js`: renders `icons/icon*.svg` into the PNG sizes plus `screenshots/icon.png`.
- `e2e.js [url]` now also saves `screenshots/live-<site>.png` (fill-only, never submits).
In all v3 tests every https request is routed by Playwright, and any request that would reach a real
site is answered 404 and reported (`realHits` must be empty).

## v0.4.0 tests
All test data is fake (`fixtures/test-profile.json` "Alex Morgan", `fixtures/jordan-rivera-resume.docx/.pdf`).
Run from `dev-tests/` with `NODE_PATH` pointing at a folder where Playwright is installed.
- `python3 make-fixtures.py`: builds the fake DOCX resume with python-docx and converts it to PDF with LibreOffice.
- `mock-ollama-v4.js`: a mock Ollama on :11434 that enforces Origin like the real one (403 for
  `chrome-extension://` unless allowed), streams `/api/pull` progress and answers extract/tailor prompts,
  including deliberately invented facts that must be blocked. Used by `e2e-v4.js` (no need to start it).
- `node unit-v4.js`: the tailoring validator (numbers, invented employers/tools, borrowed facts, copied
  bullets, re-attaching rewrites given under the wrong id), file names, rules parsing.
- `node e2e-v4.js`: the setup wizard (OS + RAM detection, download button per OS, polling, the Origin fix
  via declarativeNetRequest with before/after 403 checks, web pages still refused, model pull with progress
  and Cancel), resume import (DOCX + PDF, checklist), questions (EEO optional), the practice application,
  "tailor my resume for this job" in chat, diff/approve, DOCX edited in place + PDF, auto-attach, Options
  tailoring rules + saved-resume library. Renders outputs to PNG. Writes `screenshots/v4/01-18`.
- `node e2e-real-ollama.js`: the same core against a REAL Ollama (`OLLAMA_URL`, `MODEL`, `RESUME_DOCX`,
  `RESUME_PDF`, `JOB_FILE`, `JOB_TITLE`, `JOB_COMPANY`, `OUT_DIR`, `SHOTS_DIR`). Defaults to the fake fixtures.
  If you point it at your own resume, keep `OUT_DIR`/`SHOTS_DIR` outside the repo or in an ignored folder.
- `../scripts/make-store-assets.js`: composes `store-assets/` from the v4 screenshots.

## v0.5.0 tests
- `node e2e-v5.js` (`ONLY=migrate,match,fill,refine,cover,profile,track,options,tour` to run sections):
  the loaded extension against routed mocks in `v5-mocks/` with `mock-ollama-v5.js`. It covers the v4→v5
  migration and What's new, the icon color and tooltip, the match card (lazy, idle), job/privacy cards,
  live progress and checklists, field toggles, the application email, the Refine toolbar and feedback, cover
  letters (invented facts blocked, PDF/DOCX names, fill + attach), the Profile tab (also on a non-job page),
  Report a problem (preview and URL contain no personal data), tracking without Fill plus the modal, the
  Options tracker/fields/behaviour, lazy libraries and the 10-step tour (nothing saved). It writes
  `screenshots/v5/01-27`.
- `node e2e-live-v5.js` (`RUNS=3`): live Greenhouse/Lever/Ashby, fill only. Every non-GET request is
  aborted, except Ashby's read-only form GraphQL, so nothing can be submitted or uploaded. It uses the
  fake `fixtures/live-profile.json`. It also measures the extension's CPU time (CDP profiler) and page
  metrics with and without the extension, and writes `perf-v5.json` and `screenshots/v5/live-*.png`.
- Mocks no longer use 302 redirects: Playwright doesn't route redirect targets, so the follow-up GET
  would have reached the real site.

## v0.5.1 test
- `node e2e-eeo.js`: on a fresh install every EEO/pronoun value is empty. Options shows "Choose… (not set)"
  with "I don't wish to answer", and resume import can't set EEO. Fill leaves all 9 EEO/pronoun fields
  empty and yellow (`eeo-mocks/gh-eeo.html`), even with EEO-looking answer-bank entries and a greedy mock
  model; no EEO text reaches the model. An existing user's saved answers survive the update migration and
  the Options save, and are filled with the exact category. Screenshots `screenshots/v5/28-29`.

## v0.6.0 tests
- `node unit-v6.js` (no browser): resume import on the fake fixtures, including
  `fixtures/sam-taylor-resume.docx/.pdf` (made-up person; several schools, a bootcamp, a project, long
  skill lines, certifications without years). Checks sections and entries by rules, degree/field/status,
  the fixed degree list, highest degree, projects never becoming jobs, AI answers validated against each
  entry's text (mock answers with invented entries), the rules fallback, skills/certification splitting,
  city/state/country, portfolio only from header links, and form fill of the Nth school/job
  (Greenhouse `school--N`, Workday `education-N`). EEO stays empty.
- `mock-ollama-v4.js` also answers the per-section "You read part of a resume" prompts (with invented
  entries that must be left out). `e2e-v4.js` covers the review screen; `unit-v6.js` checks that "Read again
  with AI" sends every section.
- `node unit-rating.js` (no browser): the v0.6.4 optional rating prompt in `lib/rating.js`: shown only after 3
  applications that went out and 3 days installed, Rate it / No thanks end it, Maybe later waits 10 more,
  and which tracker rows count (confirmation seen or moved past Applied; not fills, bookmarks or errors).
- `node e2e-rating.js` (Playwright): the same prompt in a real browser: counting in the worker, the popup card
  and its buttons, and the Settings "Rate this extension" link (screenshots in `screenshots/rating-*.png`).
- `e2e-v3.js` and `e2e-steps.js` time out at the same step on 0.5.1 and 0.6.0 (older mocks); not a 0.6 change.

## v0.6.5 tests
- `e2e-v5.js` now also checks that the cover-letter upload card in the tour doesn't say "Add your resume" (the
  store-screenshot hide hack is gone), and its PDF-import check waits for the importer to finish.
- `unit-v6.js`: a long school dropdown with a couple of EEO-looking names ("Asian University of …") is not a
  self-ID question; race and veteran option lists still are.
- `node e2e-live-real-ollama.js`: live Greenhouse / Lever / Ashby (and optionally Workday) with a REAL Ollama on
  :11434 and default `OLLAMA_ORIGINS` (so the declarativeNetRequest Origin rule is exercised), fake
  `sample-profile.json`, no resume stored. Fill only: never presses Submit/Next, aborts every non-GET request
  except Ashby's read-only form GraphQL. Walks the "needs you" cards with Skip, records AI answers, hints and
  extension console errors, and checks Chrome's built-in AI availability. Output goes to `OUT` (default
  `/tmp/jaa-live-real`, outside the repo).

## v0.6.6 tests
- `unit-v6.js`: Yes/No intent mapping (`Open to discussing` → Yes; invented `25% in-person` unmatched).
- `e2e-v5.js` fill: relocate select maps profile "Open to discussing" to Yes.
- `node e2e-location.js`: Lever-style location autocomplete must pick a `.dropdown-location` suggestion
  (blur without a pick clears the field — the previous failure mode).
- `node unit-exp.js` (no browser): work-experience dates and "current" (only an end date of Present/Current/Now),
  the AI-as-hint rule, newest-first order, the single "Current job" → list migration (idempotent, never drops
  data), the stale-tab merge, 300-job speed, and Current company/title fill rules.
- `node e2e-exp.js`: imports `fixtures/casey-morgan-resume.pdf` (made-up, 4 jobs), checks the review cards and
  "4 jobs found", reorder/remove/undo/validation, save → Options shows 4, toggles "I currently work here",
  reload, a stale Options tab, 150-card render speed and debounced saving, and Fill on a Lever mock
  (`v5-mocks/lever-exp.html`). Screenshots go to `$EXP_SHOTS` (default `/workspace/exp-fix`).
  `python3 make-multijob.py` rebuilds the fixture.

## v0.6.7 tests
- `node unit-activation.js` (no browser): "Getting started" checklist state (`lib/activation.js`): first
  timestamp kept, a real fill implies practice, progress/next step, compact popup line, dismiss only when
  complete, timestamps-only storage.
- `node e2e-activation.js` (run with `unshare -rn sh -c 'ip link set lo up && node e2e-activation.js'` if a
  real local AI server is on port 11434): fresh install opens the welcome page once (replayed update and
  install events open nothing), Import your resume (`fixtures/casey-morgan-resume.pdf`) → Try it on a sample
  form → Fill on the practice page (nothing submitted, not tracked) → checklist ticks live, survives a
  browser restart, popup + Options show progress and route each step, a Lever mock fill ticks the real step,
  dismiss when complete. Screenshots go to `$ACT_SHOTS` (default `/workspace/activation`).
- `e2e-v4.js` follows the new welcome order (resume first, AI helper after the questions).

## v0.6.7 tests: any site
- `node unit-jobdetect.js` (no browser): job-application scoring (`lib/jobdetect.js`), threshold, negatives
  (contact, newsletter, login, checkout, job search), URL hints.
- `node e2e-anysite.js` (no network needed; every host is a Playwright route, local-AI calls get a 503):
  (a) manual Fill from the real popup on non-listed hosts: plain form, ATS-like aria/placeholder/autocomplete
  form with custom listbox and a Next button (never pressed), open shadow DOM, same-origin iframe, and a contact
  form (no chip, nothing pre-filled); (b) "Allow on this site" → dynamic script → chip after reload, Settings →
  Sites shows it, Remove → no chip; (c) built-in sites unaffected. The popup is opened with CDP
  `Extensions.triggerAction` (needs `--enable-unsafe-extension-debugging`), which also grants activeTab. The
  Allow flow uses `http://localhost:8799` because localhost is already a required host, so Chrome resolves the
  request without a prompt; the real prompt for other hosts can't be clicked headless. Screenshots go to
  `$ANY_SHOTS` (default `/workspace/any-site`).

## v0.6.8 tests
- `node unit-v068.js` (no browser): voluntary self-identification. Every EEO question (gender, transgender, sexual
  orientation, race, Hispanic/Latino, veteran, disability) x every saved value (the Options choices, 20 decline
  wordings, unknown values, not set) x real form wordings, as select and radio. A saved decline maps only to the
  form's decline option, or stays empty for you when the form has none; a real answer maps to its own option or
  stays empty; nothing becomes "Yes" or another category, and nothing goes to the model.
- `node e2e-eeo-matrix.js`: the same with the loaded extension on `eeo-mocks/gh-eeo.html`,
  `mocks/greenhouse-classic.html` and `mocks/lever.html` (7 saved-value sets x 3 forms, greedy mock model, all
  traffic routed locally); fields left empty must be marked for you.
- `unit-v068.js` also covers the tracker's company / job title on sites that aren't built in
  (`lib/jobdetect.js` `jobInfo`): JSON-LD JobPosting, og:site_name, title patterns ("X at Y", "X @ Y",
  "X · Y Careers", "Y - X"), the hostname's brand, hosted ATS paths; never "localhost" or an IP.
- `node e2e-v068.js`: Ashby resume goes into the Resume field and never the "Autofill from resume" box (built-in
  host and toolbar popup), and tracker rows from five pages carry the page's company and title.
- `e2e-v4.js`: the Options "rules + format saved" check waits for the async save (was flaky).
- `unit-v068.js` answer guard (`lib/guard.js`): invented percentages, employers, schools, tools, dates and money
  in AI answers (made-up Casey Morgan profile). Unsupported sentences are removed from long answers; one-sentence
  and short answers are retried with a stricter prompt; what's left is flagged with the exact claim; job-description
  tools are flagged, not removed; years computed from resume dates, the company/title being applied to, today's date
  and ordinary words pass; source resume lines are returned.
- `e2e-v068.js` (3): a mock model invents "55% faster at Contoso Health", "Salesforce Service Cloud" and "Azure";
  the background removes the sentence, retries once per batch with a stricter prompt, and the page gets the clean
  or flagged answers.
- `e2e-v068.js` (4) review panel: the guard page lands as 1 needs you · 3 to check · 2 filled; three groups in
  order, each with an icon and a title; Required tag; a plain reason on every row and no raw ids or error
  strings; the invented claim is highlighted and the long answer shows its resume line; a row click and
  ArrowDown + Enter focus the field; Mark as fine moves an answer to Filled (solid outline); Rewrite with
  instruction redrafts with the instruction; typing in the empty field updates the polite live summary.

## Several profiles (issue #12)
- `node unit-profiles.js`: migration to "Default" (nothing moved), create/switch/rename/delete, writes from an old tab,
  switches and writes at the same moment, backups from before and after profiles, tailored files per profile.
- `node e2e-profiles.js`: the loaded extension in an installed Chrome with a throwaway browser profile. Needs no npm
  packages (it drives Chrome over a pipe). Covers the pickers in Options, the popup and the page, Fill using the
  chosen resume and answers, the tracker, late answers, an old Options tab with unsaved edits, and delete.
