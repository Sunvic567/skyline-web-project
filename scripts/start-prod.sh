#!/bin/sh
set -eu

# Restrict permissions on any credential file created at runtime.
umask 077

CRED_FILE="/tmp/firebase-service-account.json"

if [ -z "${GOOGLE_APPLICATION_CREDENTIALS:-}" ]; then
  if [ -n "${FIREBASE_SERVICE_ACCOUNT_BASE64:-}" ]; then
    node -e "
      const fs = require('fs');
      const raw = Buffer.from(process.env.FIREBASE_SERVICE_ACCOUNT_BASE64, 'base64').toString('utf8');
      const parsed = JSON.parse(raw);
      if (!parsed.client_email || !parsed.private_key) {
        throw new Error('Missing client_email or private_key in decoded Firebase service account.');
      }
      fs.writeFileSync('$CRED_FILE', JSON.stringify(parsed), { mode: 0o600 });
    "
    export GOOGLE_APPLICATION_CREDENTIALS="$CRED_FILE"
    unset FIREBASE_SERVICE_ACCOUNT_BASE64
  elif [ -n "${FIREBASE_SERVICE_ACCOUNT_JSON:-}" ]; then
    node -e "
      const fs = require('fs');
      const parsed = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON);
      if (!parsed.client_email || !parsed.private_key) {
        throw new Error('Missing client_email or private_key in Firebase service account JSON.');
      }
      fs.writeFileSync('$CRED_FILE', JSON.stringify(parsed), { mode: 0o600 });
    "
    export GOOGLE_APPLICATION_CREDENTIALS="$CRED_FILE"
    unset FIREBASE_SERVICE_ACCOUNT_JSON
  fi
fi

if [ -z "${GEMINI_API_KEY:-}" ]; then
  echo "[startup] WARNING: GEMINI_API_KEY is not set. /api/support/chat will fail until configured." >&2
fi

if [ -z "${SESSION_SECRET:-}" ]; then
  echo "[startup] WARNING: SESSION_SECRET is not set. Booking tokens will invalidate on restart." >&2
fi

if [ -z "${GOOGLE_APPLICATION_CREDENTIALS:-}" ]; then
  echo "[startup] WARNING: No Firebase Admin credentials configured (GOOGLE_APPLICATION_CREDENTIALS or FIREBASE_SERVICE_ACCOUNT_BASE64). Firestore requests will fail." >&2
fi

# Replace shell with tsx so SIGTERM/SIGINT reaches the Node server directly.
exec ./node_modules/.bin/tsx server.ts
