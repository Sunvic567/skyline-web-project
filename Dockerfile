FROM node:22-slim

# Install TLS CA certificates required for outbound HTTPS to Cloud Firestore and Gemini API.
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates \
  && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Install dependencies first for better Docker layer caching.
# Note: this repo uses bun.lock (no package-lock.json), so npm install is used instead of npm ci.
COPY package.json ./
RUN npm install --no-audit --no-fund

# Copy application source and build the Vite frontend into dist/ (includes public/agentic/).
COPY . .
RUN npm run build

# Ensure the startup entrypoint is executable and /app is owned by the non-root node user.
RUN chmod +x /app/scripts/start-prod.sh \
  && chown -R node:node /app

ENV NODE_ENV=production
ENV PORT=3000

USER node

EXPOSE 3000

# Lightweight HTTP probe that does not hit Firestore or Gemini quota.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/api/company').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["sh", "/app/scripts/start-prod.sh"]
