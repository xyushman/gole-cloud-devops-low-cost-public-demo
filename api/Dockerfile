FROM node:22.24.0-alpine

ENV NODE_ENV=production
WORKDIR /app

# Lockfile only, no install scripts, no dev dependencies. The base image runs
# as root by default; the service does not need to.
COPY package.json package-lock.json .npmrc ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force

COPY gole.mjs server.mjs ./

USER node
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:8080/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server.mjs"]
