# Releasing to the Chrome Web Store

Pushing a version tag releases the extension:

```
tag v0.6.9 ──► lint + unit tests + version checks + build zip
          ──► waits for your approval
          ──► upload to the Chrome Web Store + submit for review
          ──► GitHub Release with the zip and the CHANGELOG notes
```

Files: `.github/workflows/release.yml` (the pipeline), `scripts/cws-publish.js` (talks to the
[Chrome Web Store API v2](https://developer.chrome.com/docs/webstore/using-api)), `scripts/build.py` (the zip).

| What | Value |
|---|---|
| Extension ID | `ianfkblcpiejjcjammkdloflpjhodaen` |
| Publisher ID | `b36f8c71-dbfe-4f95-9619-979f7ab91255` (from the dashboard's web address; confirm it under **Settings → Account** in the dashboard) |

## Releasing a new version (every time)

1. In one PR: raise `version` in `manifest.json` and `VERSION` in `lib/defaults.js` (same number), and
   turn the top of `CHANGELOG.md` into `## 0.6.10 (2026-12-15): what changed`. Merge it to `main`.
2. Tag the merge commit and push the tag:
   ```
   git checkout main && git pull
   git tag v0.6.10 && git push origin v0.6.10
   ```
3. GitHub emails you that the **release** run is waiting. Open it and click **Review deployments → Approve**.
4. The store reviews the update (usually hours, sometimes a few days). Track it in the Developer Dashboard.

The run stops (nothing is uploaded) when: a test fails, the tag doesn't match `manifest.json`, the two
version numbers differ, `CHANGELOG.md` has no section for the version, or a version is already waiting
for review in the store.

**Choose how approved updates go live.** By default an approved update goes live by itself. To hold it
until you publish it in the dashboard, set the repository variable `CWS_TAG_MODE` to `staged`.

**Manual runs:** Actions → **release** → **Run workflow**, mode:
- `check`: signs in and prints the store status. Use this to test the setup. Nothing is uploaded.
- `publish` / `staged`: upload and submit the current branch's build.
- `upload-only`: uploads a draft; submit it yourself in the dashboard.

## One-time setup (about 20 minutes)

### 1. Google Cloud: a service account the pipeline signs in as

Use [Cloud Shell](https://shell.cloud.google.com) (no install needed) with the Google account that owns the
Chrome Web Store developer account. Pick a project ID that's free, for example `jaa-release-<something>`.

```bash
PROJECT_ID=jaa-release-ari            # change if taken
REPO=aridawoodi/job-apply-assistant

gcloud projects create "$PROJECT_ID" --name="Job Apply Assistant release"
gcloud config set project "$PROJECT_ID"
gcloud services enable chromewebstore.googleapis.com iamcredentials.googleapis.com sts.googleapis.com iam.googleapis.com

gcloud iam service-accounts create cws-publisher --display-name="Chrome Web Store publisher"
SA="cws-publisher@$PROJECT_ID.iam.gserviceaccount.com"
PROJECT_NUMBER=$(gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)')
```

### 2. Keyless sign-in from GitHub (recommended: no password or key file is stored anywhere)

GitHub proves to Google that the run comes from **this repository**; Google hands it a one-hour token.

```bash
gcloud iam workload-identity-pools create github --location=global --display-name="GitHub Actions"
gcloud iam workload-identity-pools providers create-oidc job-apply-assistant \
  --location=global --workload-identity-pool=github \
  --issuer-uri="https://token.actions.githubusercontent.com" \
  --attribute-mapping="google.subject=assertion.sub,attribute.repository=assertion.repository,attribute.ref=assertion.ref" \
  --attribute-condition="assertion.repository=='$REPO'"

gcloud iam service-accounts add-iam-policy-binding "$SA" \
  --role=roles/iam.workloadIdentityUser \
  --member="principalSet://iam.googleapis.com/projects/$PROJECT_NUMBER/locations/global/workloadIdentityPools/github/attribute.repository/$REPO"

echo "GCP_WORKLOAD_IDENTITY_PROVIDER = projects/$PROJECT_NUMBER/locations/global/workloadIdentityPools/github/providers/job-apply-assistant"
echo "GCP_SERVICE_ACCOUNT            = $SA"
```

Keep the two printed values for step 4.

<details><summary>Alternative: a key file instead of keyless sign-in</summary>

```bash
gcloud iam service-accounts keys create key.json --iam-account="$SA"
cat key.json   # copy all of it into the GitHub secret CWS_SA_KEY (step 4), then delete the file
rm key.json
```
Anyone with this key can publish your extension. Prefer keyless sign-in; if you use a key, rotate it
yearly and delete it in Google Cloud the day you stop using it.
</details>

### 3. Chrome Web Store: let the service account publish

Developer Dashboard → **Settings** (Account) → **Service account** → add the service account's email
(`cws-publisher@<PROJECT_ID>.iam.gserviceaccount.com`) → Save. Only one service account can be added per publisher.

### 4. GitHub: the approval gate and the settings

Repository → **Settings → Environments → New environment** → name it `chrome-web-store`:
- **Required reviewers:** add yourself. Every upload then waits for your click.
- **Deployment branches and tags:** Selected → add the tag rule `v*`. (Manual runs from `main` also need `main` added.)
- **Environment variables:**
  - `CWS_PUBLISHER_ID` = `b36f8c71-dbfe-4f95-9619-979f7ab91255`
  - `CWS_EXTENSION_ID` = `ianfkblcpiejjcjammkdloflpjhodaen`
  - `GCP_WORKLOAD_IDENTITY_PROVIDER` and `GCP_SERVICE_ACCOUNT` = the values from step 2
- **Environment secret** (only for the key-file alternative): `CWS_SA_KEY` = the whole key JSON

Recommended: **Settings → Rules → Rulesets → New tag ruleset** targeting `v*`, restricting creation and
deletion to you, so nobody else can start a release by pushing a tag.

### 5. Test it

Actions → **release** → **Run workflow** → mode `check`. Approve it. A green run ends with
"Check passed: the credentials and IDs work." and nothing was uploaded.

## When something fails

| Message | Fix |
|---|---|
| `Not allowed (403)` | The service account email isn't added in the dashboard (step 3), the Chrome Web Store API isn't enabled, or an ID is wrong. |
| `Not signed in (401)` / `google-github-actions/auth` fails | Check `GCP_WORKLOAD_IDENTITY_PROVIDER`, `GCP_SERVICE_ACCOUNT`, and that the attribute condition names this repository. |
| `Upload did not succeed` | The version in `manifest.json` must be higher than the store's. |
| `already waiting for review` | Wait for the review, or cancel it in the dashboard, then re-run. |
| `Tag … doesn't match` | Delete the tag (`git push --delete origin vX; git tag -d vX`), fix the version, tag again. |

Store rules the pipeline can't change: if you change the item's visibility in the dashboard, publish once by hand
before the API can publish again; gradual rollout percentages need more than 10,000 weekly users.
