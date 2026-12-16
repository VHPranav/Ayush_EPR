FROM node:22-alpine
ENV NODE_ENV=production
# pg_dump for System health > Download backup. No version number: Alpine keeps only its current PostgreSQL clients
# (postgresql16-client was removed), and a newer pg_dump backs up an older database. Its version is in the backup manifest.
RUN apk add --no-cache postgresql-client
WORKDIR /app
COPY server/package.json server/package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY server/server.js server/db.js server/permissions.js server/bootstrap.js server/patient-links.js server/transaction.js server/validation.js server/migrations.js server/dispensing.js server/chart-safety.js server/uploads.js server/intake.js server/invoices.js server/prescription-settings.js server/shipping.js server/integration-currency.js server/waflo.js server/waflo-admin.js server/patient-import.js server/therapy-rooms.js server/programmes.js server/locations.js server/finance.js server/reviews.js server/reports.js server/purchases.js server/governance.js server/monitoring.js server/portal.js server/patient-merge.js server/stock-adjustments.js server/calendar.js server/clinical-documents.js server/departments.js server/phone.js ./
COPY server/migrations ./migrations
COPY server/fonts ./fonts
COPY server/assets ./assets
COPY schema.sql /schema.sql
RUN mkdir -p /app/storage && chown -R node:node /app /schema.sql
USER node
EXPOSE 4000
HEALTHCHECK --interval=15s --timeout=3s --start-period=20s --retries=5 CMD wget -qO- http://127.0.0.1:4000/healthz || exit 1
CMD ["node","server.js"]
