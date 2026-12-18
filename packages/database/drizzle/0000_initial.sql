CREATE TABLE IF NOT EXISTS users (
  id text PRIMARY KEY,
  email text UNIQUE,
  password_hash text,
  is_guest boolean NOT NULL DEFAULT false,
  created_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sessions (
  token text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at timestamp NOT NULL DEFAULT now(),
  expires_at timestamp NOT NULL
);

CREATE TABLE IF NOT EXISTS trainer_profiles (
  user_id text PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  trainer_id text NOT NULL UNIQUE,
  nickname text NOT NULL,
  avatar text NOT NULL,
  onboarded boolean NOT NULL DEFAULT false,
  default_deck_id text,
  cosmetics jsonb NOT NULL,
  settings jsonb NOT NULL,
  updated_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS decks (
  id text PRIMARY KEY,
  owner_user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  owner_trainer_id text NOT NULL,
  name text NOT NULL,
  format text NOT NULL,
  accent_hex text NOT NULL,
  cards jsonb NOT NULL,
  updated_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS friendships (
  id text PRIMARY KEY,
  user_a text NOT NULL,
  user_b text NOT NULL,
  created_at timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS friendships_key ON friendships (user_a, user_b);

CREATE TABLE IF NOT EXISTS friend_requests (
  id text PRIMARY KEY,
  from_trainer_id text NOT NULL,
  to_trainer_id text NOT NULL,
  status text NOT NULL,
  created_at timestamp NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS matches (
  id text PRIMARY KEY,
  creation_key text UNIQUE,
  mode text NOT NULL,
  format text NOT NULL,
  room_code text,
  allow_spectators boolean NOT NULL DEFAULT true,
  seat_a_user_id text NOT NULL,
  seat_a_trainer_id text NOT NULL,
  seat_a_name text NOT NULL,
  seat_a_deck_name text NOT NULL,
  seat_b_user_id text,
  seat_b_trainer_id text NOT NULL,
  seat_b_name text NOT NULL,
  seat_b_deck_name text NOT NULL,
  ai_difficulty text,
  status text NOT NULL,
  pause_reason text,
  commit_version integer NOT NULL,
  writer_lease text NOT NULL,
  version_manifest jsonb NOT NULL,
  state_snapshot jsonb NOT NULL,
  timers jsonb NOT NULL,
  conceded_by text,
  created_at timestamp NOT NULL DEFAULT now(),
  updated_at timestamp NOT NULL DEFAULT now(),
  ended_at timestamp
);

CREATE TABLE IF NOT EXISTS match_commands (
  id serial PRIMARY KEY,
  match_id text NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  seat text NOT NULL,
  command_id text NOT NULL,
  normalized_intent text NOT NULL,
  from_version integer NOT NULL,
  to_version integer NOT NULL,
  input_payload jsonb NOT NULL,
  receipt jsonb,
  created_at timestamp NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS match_commands_key ON match_commands (match_id, seat, command_id);

CREATE TABLE IF NOT EXISTS match_rule_events (
  id serial PRIMARY KEY,
  match_id text NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  commit_version integer NOT NULL,
  event_index integer NOT NULL,
  event jsonb NOT NULL
);

CREATE TABLE IF NOT EXISTS match_presentation_events (
  id serial PRIMARY KEY,
  match_id text NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
  commit_version integer NOT NULL,
  turn integer NOT NULL,
  audience text NOT NULL,
  event jsonb NOT NULL
);

CREATE TABLE IF NOT EXISTS match_results (
  match_id text PRIMARY KEY REFERENCES matches(id) ON DELETE CASCADE,
  winner text NOT NULL,
  reason text NOT NULL,
  summary jsonb NOT NULL,
  created_at timestamp NOT NULL DEFAULT now()
);




ALTER TABLE matches ADD COLUMN IF NOT EXISTS creation_key TEXT UNIQUE;
