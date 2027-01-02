# Hosting SkyBridge Airlines on Render

This repository is ready to deploy on **Render** using Docker and a Render Blueprint (`render.yaml`).

## Deployment Files

- `render.yaml` — Render Blueprint defining the Docker web service (`frankfurt` region, health check `/api/company`, single instance, auto-generated `SESSION_SECRET`).
- `Dockerfile` — Builds the Vite app into `dist/` (including `public/agentic/`) on Node 22 and runs `server.ts` via `tsx` as the non-root `node` user.
- `.dockerignore` — Excludes `.env*`, service account JSON keys, `node_modules/`, and build outputs from the image.
- `scripts/start-prod.sh` — Decodes `FIREBASE_SERVICE_ACCOUNT_BASE64` (or `FIREBASE_SERVICE_ACCOUNT_JSON`) into `/tmp/firebase-service-account.json` (`0600`) at startup, unsets the raw env var, and `exec`s `tsx server.ts`.
- `scripts/setup-render.sh` — Checks deployment files, validates/base64-encodes your Firebase Admin key, and verifies your live Render URL after deploy.

---

## 1. Prerequisites

1. Push this repository to GitHub, GitLab, or Bitbucket.
2. Create a **Firebase Admin service account key** for Cloud Firestore:
   - Open Google Cloud Console for project `gen-lang-client-0511059347`.
   - Go to **IAM & Admin → Service Accounts**.
   - Select or create a service account with **Cloud Datastore User** (or **Firebase Admin SDK Administrator Service Agent**).
   - Go to **Keys → Add Key → Create new key → JSON** and save it outside this repository.
3. Have your `GEMINI_API_KEY` ready.

---

## 2. Option A — One-Click Blueprint Deploy (`render.yaml`)

1. Run the helper script locally to verify files and encode your Firebase key:
   ```bash
   chmod +x scripts/setup-render.sh
   ./scripts/setup-render.sh --sa /path/to/your-service-account.json
   ```
   *(Copies `FIREBASE_SERVICE_ACCOUNT_BASE64` to your clipboard or saves it to a `0600` temp file.)*
2. Open [dashboard.render.com](https://dashboard.render.com) → **New → Blueprint**.
3. Connect your repository — Render detects `render.yaml` automatically.
4. Fill in the prompted secrets:
   - `GEMINI_API_KEY`
   - `FIREBASE_SERVICE_ACCOUNT_BASE64`
   *(Render auto-generates `SESSION_SECRET`.)*
5. Click **Apply** and wait for the Docker build to finish.

---

## 3. Option B — Manual Web Service Setup

1. Open [dashboard.render.com](https://dashboard.render.com) → **New → Web Service**.
2. Connect your repository and select:
   - **Language / Runtime:** `Docker`
   - **Dockerfile Path:** `./Dockerfile`
   - **Region:** `Frankfurt` (closest to your Firestore database)
   - **Instance Type:** `Starter` (always-on) or `Free` (spins down when idle)
   - **Health Check Path:** `/api/company`
   - **Instances:** `1`
3. Add **Environment Variables**:

| Key | Required | Value |
| :--- | :--- | :--- |
| `NODE_ENV` | Yes | `production` |
| `PORT` | Yes | `3000` |
| `GEMINI_API_KEY` | Yes | Your Gemini API key |
| `SESSION_SECRET` | Yes | Random hex (`openssl rand -hex 32`) |
| `FIREBASE_SERVICE_ACCOUNT_BASE64` | Yes* | Output from `./scripts/setup-render.sh --sa ...` |
| `DEMO_RESET_TOKEN` | No | Leave unset to keep `POST /api/demo/reset` disabled |
| `ADMIN_TEST_TOKEN` | No | Leave unset to keep `/api/agents/test*` disabled |

   *\*Alternative to base64:* Upload the JSON file under **Secret Files** as `firebase-service-account.json` and set `GOOGLE_APPLICATION_CREDENTIALS=/etc/secrets/firebase-service-account.json`.

---

## 4. Verify After Deploy

```bash
./scripts/setup-render.sh --verify https://<your-app>.onrender.com
```

This checks:
- `/api/company` returns `200`.
- `/api/flights` returns `200` (proves Firestore Admin SDK access works).
- `/agent-manifest.json` returns `200` with `Access-Control-Allow-Origin: *`.
- `POST /api/demo/reset` and `GET /api/agents/test-runs` return `401` or `403`.

## Notes

- Keep **instances at `1`** while chat sessions and rate-limit buckets remain in memory.
- Render's **Free** tier sleeps after ~15 minutes of inactivity, so the first request after idle takes a few seconds to wake up.
- Custom domains on Render automatically receive managed TLS certificates.
