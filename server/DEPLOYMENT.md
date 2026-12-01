
### Polling feed

Call `GET /api/integration/v1/events?limit=100` for the first page. Responses contain `items`, `next_cursor` and `has_more`. Each item has an increasing integer `seq`, an ISO 8601 `occurred_at` timestamp with an offset, and the same flat `event` object sent by the webhook. Pass `next_cursor` as `after` for the next poll. Save the cursor after processing the page and keep the saved cursor when an empty page returns null. `has_more` indicates that another page is available. The feed ignores `since`.

Events remain available to poll for 30 days after publication. A cursor below the expired sequence boundary returns HTTP 410 with `{"error":"cursor_expired"}`. Omitting `after` starts at the first retained event. The CRM keeps its saved cursor on 410 and logs `cursor_expired`.
