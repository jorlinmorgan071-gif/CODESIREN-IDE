-- server/src/db/migrations/014_user_preferences.sql
-- Phase 3 (item 9): user preferences — durable across sessions.
--
-- Preferences are scoped to (user_id, project_id) — NOT session_id — so a
-- preference stated in session 1 is recalled in session 2 (the Phase 3 exit
-- gate: "A preference stated in session 1 is recalled in session 2").
--
-- This complements agent_memory (002), which is exact-session-scoped. Preferences
-- are the personalization layer beyond exact-match recall: coding style, voice,
-- persona, framework choices, etc. Upsert on (user_id, project_id, key) so
-- restating a preference updates it in place.

CREATE TABLE IF NOT EXISTS agent_preferences (
  id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID        NOT NULL,
  project_id  UUID        NOT NULL,
  key         TEXT        NOT NULL,
  value       TEXT        NOT NULL,
  metadata    JSONB       NOT NULL DEFAULT '{}'::jsonb,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (user_id, project_id, key)
);

CREATE INDEX IF NOT EXISTS idx_agent_preferences_user_project
  ON agent_preferences (user_id, project_id);
