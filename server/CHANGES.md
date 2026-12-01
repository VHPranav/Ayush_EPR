
## Waflo polling cursor

- Migration 011 backfills existing events in `created_at, event_id` order. New inserts receive a sequence from a deferred trigger, under a transaction-scoped advisory lock held until commit or rollback. A transaction that inserts first but commits second receives a higher sequence. Rollbacks can leave gaps.
- `GET /api/integration/v1/events` returns `{items, next_cursor, has_more}`. Each item contains `seq`, `occurred_at` and the flat stored `event`. Omit `after` for the first page and use the last sequence as a decimal string for subsequent pages. `limit` defaults to 100 and accepts 1–100. An empty page returns `next_cursor: null` and `has_more: false`. The feed ignores `since`.
- The polling window is 30 days from publication. Existing rows use creation time as publication time. Rows stay in the outbox for webhook delivery and event deduplication. A supplied cursor strictly below the latest expired sequence returns HTTP 410 with `{"error":"cursor_expired"}`, matching the CRM expiry test. A cursor equal to that boundary resumes at the first retained event. Webhooks still carry only the flat event.
