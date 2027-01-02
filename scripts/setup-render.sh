#!/usr/bin/env bash
set -euo pipefail

# SkyBridge Airlines — Render Setup & Verification Helper
#
# Modes:
#   ./scripts/setup-render.sh                        Validate deployment files & prepare Firebase secret value
#   ./scripts/setup-render.sh --sa /path/to/key.json Validate a Firebase key JSON and prepare FIREBASE_SERVICE_ACCOUNT_BASE64
#   ./scripts/setup-render.sh --verify https://your-app.onrender.com
#                                                    Verify a live Render deployment and security locks

SA_PATH=""
VERIFY_URL=""

while [ "$#" -gt 0 ]; do
  case "$1" in
    --sa)
      SA_PATH="${2:-}"
      shift 2
      ;;
    --verify)
      VERIFY_URL="${2:-}"
      shift 2
      ;;
    -h|--help)
      sed -n '3,11p' "$0"
      exit 0
      ;;
    *)
      echo "Unknown option: $1" >&2
      exit 1
      ;;
  esac
done

require_cmd() {
  if ! command -v "$1" >/dev/null 2>&1; then
    echo "Missing required command: $1" >&2
    exit 1
  fi
}

require_cmd node

if [ -n "$VERIFY_URL" ]; then
  BASE_URL="${VERIFY_URL%/}"
  echo "=== Verifying Render deployment: $BASE_URL ==="
  VERIFY_BASE_URL="$BASE_URL" node -e "
    (async () => {
      const base = process.env.VERIFY_BASE_URL;
      const checks = [
        { name: 'Health /api/company', url: base + '/api/company', expect: [200] },
        { name: 'Firestore /api/flights', url: base + '/api/flights', expect: [200] },
        { name: 'Agentic manifest /agent-manifest.json', url: base + '/agent-manifest.json', expect: [200], cors: true },
        { name: 'Demo reset lock POST /api/demo/reset', url: base + '/api/demo/reset', method: 'POST', expect: [401, 403] },
        { name: 'Admin test lock GET /api/agents/test-runs', url: base + '/api/agents/test-runs', expect: [401, 403] },
      ];
      let failed = 0;
      for (const c of checks) {
        const res = await fetch(c.url, { method: c.method || 'GET' });
        const okStatus = c.expect.includes(res.status);
        const corsVal = res.headers.get('access-control-allow-origin') || '';
        const okCors = !c.cors || corsVal === '*';
        const passed = okStatus && okCors;
        if (!passed) failed++;
        const extra = c.cors ? \` (CORS: \${corsVal || 'missing'})\` : '';
        console.log(\`\${passed ? 'PASS' : 'FAIL'}  \${c.name} -> HTTP \${res.status}\${extra}\`);
      }
      if (failed > 0) process.exit(1);
    })();
  "
  echo "=== All Render checks passed ==="
  exit 0
fi

echo "=== SkyBridge Airlines — Render Setup Check ==="
echo

MISSING=0
for f in Dockerfile .dockerignore render.yaml scripts/start-prod.sh package.json firebase-applet-config.json; do
  if [ -f "$f" ]; then
    echo "OK    $f"
  else
    echo "MISS  $f" >&2
    MISSING=1
  fi
done

if [ "$MISSING" -ne 0 ]; then
  echo "Required deployment files are missing." >&2
  exit 1
fi

echo
if [ -z "$SA_PATH" ]; then
  read -rp "Path to Firebase Admin service account JSON (leave blank to skip encoding): " SA_PATH
fi

if [ -n "$SA_PATH" ]; then
  SA_PATH="${SA_PATH/#\~/$HOME}"
  if [ ! -f "$SA_PATH" ]; then
    echo "Service account file not found: $SA_PATH" >&2
    exit 1
  fi

  FIREBASE_B64="$(node -e "
    const fs = require('fs');
    const raw = fs.readFileSync(process.argv[1], 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed.client_email || !parsed.private_key) {
      throw new Error('JSON file is missing client_email or private_key.');
    }
    if (parsed.project_id && parsed.project_id !== 'gen-lang-client-0511059347') {
      console.error('WARNING: key project_id is ' + parsed.project_id + ' (expected gen-lang-client-0511059347).');
    }
    process.stdout.write(Buffer.from(JSON.stringify(parsed)).toString('base64'));
  " "$SA_PATH")"

  OUT_FILE="$(mktemp)"
  chmod 600 "$OUT_FILE"
  printf '%s' "$FIREBASE_B64" > "$OUT_FILE"

  COPIED=0
  if command -v pbcopy >/dev/null 2>&1; then
    pbcopy < "$OUT_FILE" && COPIED=1
  elif command -v wl-copy >/dev/null 2>&1; then
    wl-copy < "$OUT_FILE" && COPIED=1
  elif command -v xclip >/dev/null 2>&1; then
    xclip -selection clipboard < "$OUT_FILE" && COPIED=1
  fi

  if [ "$COPIED" -eq 1 ]; then
    rm -f "$OUT_FILE"
    echo "OK    Validated Firebase key and copied FIREBASE_SERVICE_ACCOUNT_BASE64 to clipboard."
  else
    echo "OK    Validated Firebase key and saved base64 value to: $OUT_FILE (mode 600)"
    echo "      Paste its contents into Render's FIREBASE_SERVICE_ACCOUNT_BASE64 env var, then run:"
    echo "      rm -f '$OUT_FILE'"
  fi
else
  echo "INFO  Skipped Firebase key encoding."
  echo "      On Render, either add FIREBASE_SERVICE_ACCOUNT_BASE64 or upload a Secret File named"
  echo "      firebase-service-account.json and set GOOGLE_APPLICATION_CREDENTIALS=/etc/secrets/firebase-service-account.json"
fi

echo
echo "=== Next steps on Render ==="
echo "1. Push this repository to GitHub/GitLab/Bitbucket (confirm no .env or key JSON is committed)."
echo "2. Open https://dashboard.render.com -> New -> Blueprint."
echo "3. Select your repository — Render automatically detects render.yaml."
echo "4. Enter these secrets when prompted:"
echo "     - GEMINI_API_KEY"
echo "     - FIREBASE_SERVICE_ACCOUNT_BASE64"
echo "   (SESSION_SECRET is generated automatically by Render.)"
echo "5. Click Apply and wait for the Docker build to finish."
echo "6. Verify your live service with:"
echo "     ./scripts/setup-render.sh --verify https://<your-app>.onrender.com"
