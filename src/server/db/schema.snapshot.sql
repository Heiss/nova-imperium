CREATE INDEX access_marks_address ON access_marks (address, player);

CREATE INDEX access_marks_minute ON access_marks (minute);

CREATE UNIQUE INDEX account_cases_open
      ON account_cases (kind, members) WHERE closed IS NULL;

CREATE INDEX account_contacts_at ON account_contacts (at);

CREATE UNIQUE INDEX account_login_user ON account_tokens(user_id) WHERE purpose = 'login';

CREATE INDEX account_tokens_expiry ON account_tokens(expires);

CREATE INDEX account_tokens_user ON account_tokens(user_id, purpose, expires);

CREATE INDEX action_keys_at ON action_keys (at);

CREATE INDEX attack_union_invites_user ON attack_union_invites(user_id);

CREATE INDEX attack_unions_leader ON attack_unions(leader);

CREATE INDEX attack_unions_start ON attack_unions(start_at);

CREATE INDEX audit_actor ON audit_events(actor, id);

CREATE INDEX audit_target ON audit_events(target, id);

CREATE INDEX audit_time ON audit_events(time);

CREATE INDEX due_jobs_due ON due_jobs(due_at, id);

CREATE INDEX error_events_player ON error_events(player, kind, time);

CREATE INDEX error_events_time ON error_events(time);

CREATE INDEX fleets_due ON fleets (due);

CREATE INDEX fleets_owner ON fleets(owner);

CREATE INDEX friendships_addressee ON friendships (addressee);

CREATE UNIQUE INDEX friendships_pair
      ON friendships (min(requester, addressee), max(requester, addressee));

CREATE INDEX guild_chat_attacker ON guild_chat(attacker);

CREATE INDEX guild_chat_author ON guild_chat(author);

CREATE INDEX guild_chat_guild ON guild_chat(guild_id, id);

CREATE INDEX guild_chat_member ON guild_chat(member);

CREATE INDEX guild_members_guild ON guild_members(guild_id, status);

CREATE INDEX guild_members_rank ON guild_members(rank_id);

CREATE INDEX invitations_email ON invitations(email);

CREATE INDEX last_targets_user ON last_targets (user_id, at DESC);

CREATE INDEX mail_queue_due ON mail_queue(due);

CREATE INDEX message_blocks_blocked ON message_blocks (blocked);

CREATE INDEX message_reports_recipient ON message_reports (recipient);

CREATE INDEX message_reports_sender ON message_reports (sender);

CREATE INDEX passkey_challenges_expiry ON passkey_challenges(expires);

CREATE INDEX passkeys_owner ON passkeys(user_id);

CREATE INDEX planets_owner ON planets(owner, created);

CREATE INDEX playtime_events_round ON playtime_events (round, user_id);

CREATE INDEX playtime_events_user_start ON playtime_events (user_id, start_ms);

CREATE INDEX private_messages_pair
      ON private_messages (min(sender, recipient), max(sender, recipient), id);

CREATE INDEX private_messages_recipient ON private_messages (recipient);

CREATE INDEX private_messages_sender ON private_messages (sender, time);

CREATE INDEX push_due ON push_jobs(retry_at);

CREATE INDEX push_subscription_user ON push_subscriptions(user_id);

CREATE INDEX reports_user ON reports(user_id, seq);

CREATE INDEX round_events_kind ON round_events(round, kind, at);

CREATE INDEX round_participants_player ON round_participants(player)
      WHERE player IS NOT NULL;

CREATE INDEX surveys_created ON surveys(created);

CREATE TABLE access_marks (
      player TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      minute INTEGER NOT NULL,
      session TEXT NOT NULL,
      address TEXT NOT NULL,
      device TEXT NOT NULL,
      PRIMARY KEY (player, minute, session, address, device)
    ) STRICT;

CREATE TABLE account_cases (
      id INTEGER PRIMARY KEY,
      kind TEXT NOT NULL CHECK (kind IN ('sharing', 'multiple')),
      members TEXT NOT NULL,
      first INTEGER NOT NULL,
      last INTEGER NOT NULL,
      times INTEGER NOT NULL CHECK (times >= 1),
      detail TEXT NOT NULL,
      closed INTEGER
    ) STRICT;

CREATE TABLE account_contacts (
      sender TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      receiver TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      kind TEXT NOT NULL,
      at INTEGER NOT NULL,
      reported INTEGER,
      CHECK (sender <> receiver)
    ) STRICT;

CREATE TABLE account_tokens (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    purpose TEXT NOT NULL CHECK (purpose IN ('reset', 'login')),
    code_hash TEXT,
    expires INTEGER NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0
  ) STRICT;

CREATE TABLE achievement_claims (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    achievement_id TEXT NOT NULL,
    PRIMARY KEY (user_id, achievement_id)
  ) STRICT;

CREATE TABLE achievement_progress (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    metric TEXT NOT NULL,
    value INTEGER NOT NULL,
    PRIMARY KEY (user_id, metric)
  ) STRICT;

CREATE TABLE action_keys (
      player TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      route TEXT NOT NULL,
      key TEXT NOT NULL,
      outcome TEXT NOT NULL,
      at INTEGER NOT NULL,
      PRIMARY KEY (player, route, key)
    ) STRICT;

CREATE TABLE attack_union_invites (
      union_id TEXT NOT NULL,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      PRIMARY KEY (union_id, user_id)
    ) STRICT;

CREATE TABLE attack_unions (
      id TEXT PRIMARY KEY,
      leader TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      lead TEXT,
      target TEXT NOT NULL,
      to_g INTEGER NOT NULL,
      to_s INTEGER NOT NULL,
      to_p INTEGER NOT NULL,
      arr INTEGER NOT NULL
    , start_at INTEGER, start_from TEXT, start_ships TEXT, start_pct INTEGER) STRICT;

CREATE TABLE audit_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    time INTEGER NOT NULL,
    actor TEXT,
    category TEXT NOT NULL,
    action TEXT NOT NULL,
    outcome TEXT NOT NULL,
    target TEXT,
    request_id TEXT,
    detail TEXT NOT NULL
  ) STRICT;

CREATE TABLE bot_checks (
      player TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      since INTEGER NOT NULL
    , stage INTEGER NOT NULL DEFAULT 1 CHECK (stage BETWEEN 1 AND 3)) STRICT;

CREATE TABLE daily_reward_days (
      day INTEGER PRIMARY KEY,
      m REAL NOT NULL,
      c REAL NOT NULL,
      d REAL NOT NULL,
      at INTEGER NOT NULL,
      counted INTEGER NOT NULL,
      left_out INTEGER NOT NULL,
      weakest INTEGER NOT NULL
    ) STRICT;

CREATE TABLE daily_rewards (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    last_day INTEGER NOT NULL,
    streak INTEGER NOT NULL,
    claimed_day INTEGER
  ) STRICT;

CREATE TABLE debris (
    id TEXT PRIMARY KEY,
    g INTEGER NOT NULL,
    s INTEGER NOT NULL,
    p INTEGER NOT NULL,
    res_m REAL NOT NULL,
    res_c REAL NOT NULL,
    UNIQUE (g, s, p)
  ) STRICT;

CREATE TABLE due_jobs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      kind TEXT NOT NULL,
      due_at INTEGER NOT NULL,
      data TEXT NOT NULL DEFAULT 'null'
    ) STRICT;

CREATE TABLE error_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL CHECK (kind IN ('server', 'client', 'report')),
    time INTEGER NOT NULL,
    first INTEGER NOT NULL,
    player TEXT REFERENCES users(id) ON DELETE CASCADE,
    request_id TEXT,
    action TEXT NOT NULL,
    page TEXT NOT NULL,
    version TEXT NOT NULL,
    browser TEXT NOT NULL,
    message TEXT NOT NULL,
    detail TEXT NOT NULL,
    count INTEGER NOT NULL DEFAULT 1,
    report TEXT NOT NULL
  ) STRICT;

CREATE TABLE fleet_ships (
      fleet_id TEXT NOT NULL REFERENCES fleets(id) ON DELETE CASCADE,
      key TEXT NOT NULL,
      count INTEGER NOT NULL,
      PRIMARY KEY (fleet_id, key)
    ) STRICT;

CREATE TABLE fleets (
      id TEXT PRIMARY KEY,
      owner TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      from_planet TEXT NOT NULL,
      from_g INTEGER NOT NULL,
      from_s INTEGER NOT NULL,
      from_p INTEGER NOT NULL,
      to_planet TEXT NOT NULL,
      to_g INTEGER NOT NULL,
      to_s INTEGER NOT NULL,
      to_p INTEGER NOT NULL,
      mission TEXT NOT NULL CHECK (mission IN ('attack', 'transport', 'spy', 'colonize', 'deploy', 'harvest', 'hold', 'moonbreak', 'survey', 'missile', 'expedition', 'sonar')),
      cargo_m REAL NOT NULL,
      cargo_c REAL NOT NULL,
      cargo_d REAL NOT NULL,
      dep INTEGER NOT NULL,
      arr INTEGER NOT NULL,
      ret INTEGER NOT NULL,
      state TEXT NOT NULL CHECK (state IN ('out', 'hold', 'back')),
      recalled INTEGER NOT NULL DEFAULT 0,
      fuel INTEGER NOT NULL DEFAULT 0,
      gift INTEGER NOT NULL DEFAULT 0 CHECK (gift IN (0, 1)),
      hold INTEGER NOT NULL DEFAULT 0 CHECK (hold >= 0),
      aim TEXT,
      union_id TEXT,
      seq INTEGER NOT NULL DEFAULT 0 CHECK (seq >= 0),
      due INTEGER NOT NULL DEFAULT 0
    ) STRICT;

CREATE TABLE friendships (
      requester TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      addressee TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      status TEXT NOT NULL CHECK (status IN ('pending', 'friend')),
      PRIMARY KEY (requester, addressee),
      CHECK (requester != addressee)
    ) STRICT;

CREATE TABLE guild_chat (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
    author TEXT REFERENCES users(id) ON DELETE SET NULL,
    time INTEGER NOT NULL,
    kind TEXT NOT NULL DEFAULT 'message'
      CHECK (kind IN ('message', 'join', 'leave', 'remove', 'rank', 'attack')),
    text TEXT NOT NULL CHECK (length(text) BETWEEN 1 AND 1000
      OR (kind IN ('join', 'leave', 'remove') AND text = '')),
    member TEXT REFERENCES users(id) ON DELETE SET NULL,
    attacker TEXT REFERENCES users(id) ON DELETE SET NULL,
    arrival INTEGER,
    CHECK (kind = 'message' OR author IS NULL),
    CHECK (kind != 'message' OR (member IS NULL AND attacker IS NULL)),
    CHECK ((kind = 'attack') = (arrival IS NOT NULL))
  ) STRICT;

CREATE TABLE guild_members (
    user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
    status TEXT NOT NULL CHECK (status IN ('pending', 'member'))
  , rank_id TEXT REFERENCES guild_ranks(id), chat_seen INTEGER NOT NULL DEFAULT 0) STRICT;

CREATE TABLE "guild_rank_rights" (
    rank_id TEXT NOT NULL REFERENCES guild_ranks(id) ON DELETE CASCADE,
    right_key TEXT NOT NULL
      CHECK (right_key IN ('applications', 'remove', 'assign', 'profile', 'ranks',
        'chat-read', 'chat-write', 'chat-delete')),
    PRIMARY KEY (rank_id, right_key)
  ) STRICT;

CREATE TABLE guild_ranks (
    id TEXT PRIMARY KEY,
    guild_id TEXT NOT NULL REFERENCES guilds(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    position INTEGER NOT NULL,
    UNIQUE (guild_id, position)
  ) STRICT;

CREATE TABLE guilds (
    id TEXT PRIMARY KEY,
    tag TEXT NOT NULL COLLATE NOCASE UNIQUE,
    name TEXT NOT NULL COLLATE NOCASE UNIQUE,
    description TEXT NOT NULL,
    founder TEXT NOT NULL REFERENCES users(id)
  , default_rank TEXT REFERENCES guild_ranks(id)) STRICT;

CREATE TABLE hold_refusals (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE
    ) STRICT;

CREATE TABLE invitations (
    id TEXT PRIMARY KEY,
    email TEXT NOT NULL COLLATE NOCASE,
    token_hash TEXT NOT NULL UNIQUE,
    created_by TEXT REFERENCES users(id) ON DELETE SET NULL,
    created INTEGER NOT NULL,
    expires INTEGER NOT NULL,
    used_at INTEGER,
    revoked_at INTEGER
  ) STRICT;

CREATE TABLE jump_gates (
      moon_id TEXT PRIMARY KEY REFERENCES planets(id) ON DELETE CASCADE,
      ready INTEGER NOT NULL
    ) STRICT;

CREATE TABLE last_targets (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      place TEXT NOT NULL,
      owner TEXT NOT NULL,
      at INTEGER NOT NULL,
      PRIMARY KEY (user_id, place)
    ) STRICT;

CREATE TABLE login_failures (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      failures INTEGER NOT NULL,
      at INTEGER NOT NULL,
      locked_until INTEGER NOT NULL DEFAULT 0
    ) STRICT;

CREATE TABLE mail_queue (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      recipient TEXT NOT NULL,
      subject TEXT NOT NULL,
      text TEXT NOT NULL,
      purpose TEXT NOT NULL,
      created INTEGER NOT NULL,
      due INTEGER NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0)
    ) STRICT;

CREATE TABLE market_prices (
      pair TEXT PRIMARY KEY CHECK (pair IN ('mc', 'md', 'cm', 'cd', 'dm', 'dc')),
      price INTEGER NOT NULL,
      changed INTEGER NOT NULL
    ) STRICT;

CREATE TABLE market_usage (
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      day INTEGER NOT NULL,
      amount INTEGER NOT NULL,
      PRIMARY KEY (user_id, day)
    ) STRICT;

CREATE TABLE message_blocks (
      blocker TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      blocked TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      PRIMARY KEY (blocker, blocked),
      CHECK (blocker != blocked)
    ) STRICT;

CREATE TABLE message_options (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      friends_only INTEGER NOT NULL CHECK (friends_only IN (0, 1))
    ) STRICT;

CREATE TABLE message_reports (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      message INTEGER NOT NULL UNIQUE,
      sender TEXT REFERENCES users(id) ON DELETE SET NULL,
      recipient TEXT REFERENCES users(id) ON DELETE SET NULL,
      sent INTEGER NOT NULL,
      reported INTEGER NOT NULL,
      text TEXT NOT NULL CHECK (length(text) BETWEEN 1 AND 1000)
    ) STRICT;

CREATE TABLE passkey_challenges (
    id TEXT PRIMARY KEY,
    challenge TEXT NOT NULL,
    session_hash TEXT,
    expires INTEGER NOT NULL
  ) STRICT;

CREATE TABLE passkeys (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    public_key BLOB NOT NULL,
    counter INTEGER NOT NULL,
    created INTEGER NOT NULL
  ) STRICT;

CREATE TABLE planet_buildings (
    planet_id TEXT NOT NULL REFERENCES planets(id) ON DELETE CASCADE,
    key TEXT NOT NULL,
    level INTEGER NOT NULL,
    PRIMARY KEY (planet_id, key)
  ) STRICT;

CREATE TABLE planet_production (
    planet_id TEXT NOT NULL REFERENCES planets(id) ON DELETE CASCADE,
    key TEXT NOT NULL,
    pct INTEGER NOT NULL,
    PRIMARY KEY (planet_id, key)
  ) STRICT;

CREATE TABLE planet_units (
    planet_id TEXT NOT NULL REFERENCES planets(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('ship', 'defense')),
    key TEXT NOT NULL,
    count INTEGER NOT NULL,
    PRIMARY KEY (planet_id, key)
  ) STRICT;

CREATE TABLE planets (
    id TEXT PRIMARY KEY,
    owner TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    g INTEGER NOT NULL,
    s INTEGER NOT NULL,
    p INTEGER NOT NULL,
    temp INTEGER NOT NULL,
    res_m REAL NOT NULL,
    res_c REAL NOT NULL,
    res_d REAL NOT NULL,
    t INTEGER NOT NULL,
    created INTEGER NOT NULL,
    sq_t INTEGER,
    bq_key TEXT,
    bq_lvl INTEGER,
    bq_start INTEGER,
    bq_end INTEGER,
    bq_cost_m INTEGER,
    bq_cost_c INTEGER,
    bq_cost_d INTEGER,
    diameter INTEGER NOT NULL DEFAULT 0,
    unlimited INTEGER NOT NULL DEFAULT 0 CHECK (unlimited IN (0, 1)),
    kind TEXT NOT NULL DEFAULT 'planet' CHECK (kind IN ('planet', 'moon')), bq_back_m INTEGER, bq_back_c INTEGER, bq_back_d INTEGER, active_at INTEGER,
    UNIQUE (g, s, p, kind)
  ) STRICT;

CREATE TABLE player_activity (
    player TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    day INTEGER NOT NULL,
    last_seen INTEGER NOT NULL,
    active_ms INTEGER NOT NULL,
    PRIMARY KEY (player, day)
  ) STRICT;

CREATE TABLE playtime_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      round INTEGER NOT NULL,
      play_session INTEGER NOT NULL,
      instance TEXT NOT NULL,
      seq INTEGER NOT NULL,
      state TEXT NOT NULL CHECK (state IN ('active', 'inactive', 'background')),
      reason TEXT NOT NULL CHECK (reason IN ('start', 'heartbeat', 'idle', 'background')),
      start_ms INTEGER NOT NULL,
      end_ms INTEGER NOT NULL,
      method INTEGER NOT NULL,
      UNIQUE (user_id, instance, seq)
    ) STRICT;

CREATE TABLE position_locks (
      g INTEGER NOT NULL,
      s INTEGER NOT NULL,
      p INTEGER NOT NULL,
      until INTEGER NOT NULL,
      PRIMARY KEY (g, s, p)
    ) STRICT;

CREATE TABLE private_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sender TEXT REFERENCES users(id) ON DELETE SET NULL,
      recipient TEXT REFERENCES users(id) ON DELETE SET NULL,
      time INTEGER NOT NULL,
      text TEXT NOT NULL CHECK (length(text) BETWEEN 1 AND 1000),
      read INTEGER NOT NULL DEFAULT 0 CHECK (read IN (0, 1)),
      hidden_sender INTEGER NOT NULL DEFAULT 0 CHECK (hidden_sender IN (0, 1)),
      hidden_recipient INTEGER NOT NULL DEFAULT 0 CHECK (hidden_recipient IN (0, 1)),
      CHECK (sender != recipient)
    ) STRICT;

CREATE TABLE push_jobs (
    endpoint TEXT NOT NULL REFERENCES push_subscriptions(endpoint) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    event_key TEXT NOT NULL,
    due REAL NOT NULL,
    retry_at REAL NOT NULL,
    attempts INTEGER NOT NULL DEFAULT 0, body TEXT, topic TEXT,
    PRIMARY KEY (endpoint, kind, event_key)
  ) STRICT;

CREATE TABLE push_keys (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    public_key TEXT NOT NULL,
    private_key TEXT NOT NULL
  ) STRICT;

CREATE TABLE push_off (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    topic TEXT NOT NULL,
    PRIMARY KEY (user_id, topic)
  ) STRICT;

CREATE TABLE push_subscriptions (
    endpoint TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    p256dh TEXT NOT NULL,
    auth TEXT NOT NULL
  ) STRICT;

CREATE TABLE reports (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    time INTEGER NOT NULL,
    seq INTEGER NOT NULL,
    type TEXT NOT NULL CHECK (type IN ('info', 'spy', 'battle', 'survey')),
    title TEXT NOT NULL,
    body TEXT NOT NULL
  ) STRICT;

CREATE TABLE round_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      round INTEGER NOT NULL REFERENCES rounds(number) ON DELETE CASCADE,
      at INTEGER NOT NULL,
      recorded INTEGER NOT NULL,
      kind TEXT NOT NULL,
      seat INTEGER,
      version INTEGER NOT NULL,
      payload TEXT NOT NULL
    ) STRICT;

CREATE TABLE round_participants (
      round INTEGER NOT NULL REFERENCES rounds(number) ON DELETE CASCADE,
      seat INTEGER NOT NULL,
      player TEXT,
      name TEXT NOT NULL,
      PRIMARY KEY (round, seat)
    ) STRICT;

CREATE TABLE rounds (
      number INTEGER PRIMARY KEY,
      status TEXT NOT NULL CHECK (status IN ('active', 'closed')),
      started INTEGER NOT NULL,
      closed INTEGER,
      coverage TEXT NOT NULL CHECK (coverage IN ('complete', 'partial')),
      rules TEXT NOT NULL,
      events INTEGER
    ) STRICT;

CREATE TABLE schema_migrations (id TEXT NOT NULL PRIMARY KEY) STRICT;

CREATE TABLE score_pass (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      round TEXT NOT NULL,
      at INTEGER NOT NULL,
      pass TEXT NOT NULL
    ) STRICT;

CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires INTEGER NOT NULL
  ) STRICT;

CREATE TABLE settings (
    key TEXT PRIMARY KEY,
    value INTEGER NOT NULL
  ) STRICT;

CREATE TABLE shared_connections (
      low TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      high TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      asker TEXT NOT NULL,
      asked INTEGER NOT NULL,
      agreed INTEGER,
      confirmed INTEGER,
      refused INTEGER,
      PRIMARY KEY (low, high),
      CHECK (low < high),
      CHECK (asker IN (low, high))
    ) STRICT;

CREATE TABLE shipyard_queue (
    planet_id TEXT NOT NULL REFERENCES planets(id) ON DELETE CASCADE,
    pos INTEGER NOT NULL,
    key TEXT NOT NULL,
    n INTEGER NOT NULL,
    unit_ms REAL NOT NULL,
    PRIMARY KEY (planet_id, pos)
  ) STRICT;

CREATE TABLE sqlite_sequence(name,seq);

CREATE TABLE surveys (
    id TEXT PRIMARY KEY,
    g INTEGER NOT NULL,
    s INTEGER NOT NULL,
    p INTEGER NOT NULL,
    temp INTEGER NOT NULL,
    diameter INTEGER NOT NULL,
    created INTEGER NOT NULL,
    UNIQUE (g, s, p)
  ) STRICT;

CREATE TABLE suspensions (
    player TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    reason TEXT NOT NULL,
    until INTEGER
  ) STRICT;

CREATE TABLE totp (
      user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
      secret TEXT NOT NULL,
      confirmed INTEGER NOT NULL DEFAULT 0 CHECK (confirmed IN (0, 1)),
      created INTEGER NOT NULL,
      last_step INTEGER,
      attempts INTEGER NOT NULL DEFAULT 0
    ) STRICT;

CREATE TABLE user_research (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    key TEXT NOT NULL,
    level INTEGER NOT NULL,
    PRIMARY KEY (user_id, key)
  ) STRICT;

CREATE TABLE users (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL COLLATE NOCASE UNIQUE,
    email TEXT COLLATE NOCASE UNIQUE,
    salt TEXT NOT NULL,
    pw_hash TEXT NOT NULL,
    admin INTEGER NOT NULL DEFAULT 0 CHECK (admin IN (0, 1)),
    probes INTEGER NOT NULL DEFAULT 1,
    read_at INTEGER NOT NULL DEFAULT 0,
    created INTEGER NOT NULL,
    rq_key TEXT,
    rq_lvl INTEGER,
    rq_start INTEGER,
    rq_end INTEGER,
    rq_cost_m INTEGER,
    rq_cost_c INTEGER,
    rq_cost_d INTEGER
  , explain_mode TEXT NOT NULL DEFAULT 'icon'
    CHECK (explain_mode IN ('always', 'icon', 'hidden')), rq_planet TEXT, main_planet TEXT, main_switched INTEGER, active_at INTEGER, vacation INTEGER, level_table TEXT NOT NULL DEFAULT 'icon'
      CHECK (level_table IN ('always', 'icon', 'hidden')), main_lock_end INTEGER) STRICT;

CREATE TRIGGER fleets_seq AFTER INSERT ON fleets
    BEGIN
      UPDATE fleets SET seq = (SELECT COALESCE(MAX(seq), 0) + 1 FROM fleets)
      WHERE id = NEW.id;
    END;

CREATE TRIGGER private_messages_orphans AFTER DELETE ON users
    BEGIN
      DELETE FROM private_messages WHERE sender IS NULL AND recipient IS NULL;
    END;

CREATE TRIGGER round_participants_deleted_account BEFORE DELETE ON users
    BEGIN
      UPDATE round_participants SET player = NULL, name = 'Gelöschter Spieler'
      WHERE player = OLD.id;
    END;
