-- ═══════════════════════════════════════════════════════════════
-- 龙族统一平台数据表 (D1 / SQLite Schema · ARCHITECTURE v2.0)
-- 遵从 SPEC_IDENTITY v1.2 与 SPEC_SYNC 铁律：
-- 1. 口令原文 100% 留在前端客户端，绝对不离机，服务端绝不存储明文口令；
-- 2. 身份验证使用 64 位私密鉴权密文 (sync_token)，公开标识使用 64 位 user_hash；
-- 3. 界面与榜单只展示用户昵称 (nickname)，绝不公开口令。
-- ═══════════════════════════════════════════════════════════════

-- 0. 身份强绑定表 (Anti-TOFU Identity Binding)
-- 任何 (app_id, user_hash) 首次写入快照或排行榜时即原子锁定 sync_token，
-- 防止攻击者从公开排行榜获取 user_hash 后抢先绑定或冒名写入。
CREATE TABLE IF NOT EXISTS identities (
  app_id      TEXT NOT NULL,
  user_hash   TEXT NOT NULL,
  sync_token  TEXT NOT NULL,
  created_at  INTEGER NOT NULL DEFAULT 0,
  updated_at  INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (app_id, user_hash)
);

-- 1. 通用数据快照表 (Universal Sync Snapshots)
CREATE TABLE IF NOT EXISTS sync_snapshots (
  app_id TEXT NOT NULL,
  user_hash TEXT NOT NULL,
  sync_token TEXT NOT NULL DEFAULT '',
  nickname TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  client_version TEXT NOT NULL DEFAULT '',
  snapshot_at TEXT NOT NULL DEFAULT '',
  payload TEXT NOT NULL DEFAULT '{}',
  size INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (app_id, user_hash)
);

CREATE INDEX IF NOT EXISTS idx_sync_app_updated ON sync_snapshots (app_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_sync_user_hash ON sync_snapshots (user_hash);

-- 2. 通用排行榜表 (Universal Leaderboards)
CREATE TABLE IF NOT EXISTS rank_scores (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  app_id TEXT NOT NULL,
  board_id TEXT NOT NULL,
  period TEXT NOT NULL DEFAULT 'all',      -- 'all', 'daily', 'weekly'
  time_bucket INTEGER NOT NULL DEFAULT 0,  -- 0 for all; YYYYMMDD for daily; YYYYWW for weekly
  user_hash TEXT NOT NULL,
  nickname TEXT NOT NULL DEFAULT '',
  score INTEGER NOT NULL DEFAULT 0,
  stars INTEGER NOT NULL DEFAULT 0,
  extra_data TEXT NOT NULL DEFAULT '',
  publish_time INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL DEFAULT 0,
  UNIQUE(app_id, board_id, period, time_bucket, user_hash)
);

CREATE INDEX IF NOT EXISTS idx_rank_query ON rank_scores (
  app_id, board_id, period, time_bucket, score DESC, publish_time ASC
);

-- 3. 封禁名单 (Banned User Hashes)
CREATE TABLE IF NOT EXISTS banned_users (
  user_hash TEXT PRIMARY KEY,
  reason TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL DEFAULT 0
);

-- 4. 轻量风控限流表 (Rate Limits · SPEC_RANK §3)
-- 固定窗口计数，支持单 IP / 单 userHash 维度的提交频率限制
CREATE TABLE IF NOT EXISTS rate_limits (
  bucket_key TEXT PRIMARY KEY,
  window_start INTEGER NOT NULL DEFAULT 0,
  hits INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_rate_window ON rate_limits (window_start);

-- 5. 商业化权益账本 (Server-Authoritative Entitlements · ARCHITECTURE v2.0)
-- 仅服务端经支付 Webhook 或管理员写入，客户端只读，绝不与客户端可写快照混用
CREATE TABLE IF NOT EXISTS entitlements (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_hash   TEXT NOT NULL,
  app_id      TEXT NOT NULL,                    -- 具体 appId 或 '*' 表示全站通票
  sku         TEXT NOT NULL,                    -- 如 '7drops_pack_dunhuang' / 'loongpass_pro'
  provider    TEXT NOT NULL,                    -- 'paddle' | 'lemonsqueezy' | 'manual'
  order_ref   TEXT NOT NULL UNIQUE,             -- 第三方订单号，防重复入账
  status      TEXT NOT NULL DEFAULT 'active',   -- 'active' | 'revoked' | 'expired'
  expires_at  INTEGER NOT NULL DEFAULT 0,       -- 0 表示永久买断
  created_at  INTEGER NOT NULL DEFAULT 0,
  updated_at  INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_entitlements_lookup
  ON entitlements (user_hash, app_id, status);

-- 6. 轻量跨应用导流聚合计数 (Referral Clicks · Zero-PII)
-- 仅按天聚合 from_app -> to_app + placement，不记录 IP/UA/用户身份
CREATE TABLE IF NOT EXISTS referral_clicks (
  day        TEXT NOT NULL,
  from_app   TEXT NOT NULL,
  to_app     TEXT NOT NULL,
  placement  TEXT NOT NULL,
  clicks     INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, from_app, to_app, placement)
);

CREATE INDEX IF NOT EXISTS idx_referral_day ON referral_clicks (day DESC);

-- 7. 免登录轻量 UGC 棋题广场 (UGC Puzzle Plaza · Route A)
CREATE TABLE IF NOT EXISTS ugc_puzzles (
  id TEXT PRIMARY KEY,
  app_id TEXT NOT NULL DEFAULT 'xiangqi',
  title TEXT NOT NULL DEFAULT '',
  author_name TEXT NOT NULL DEFAULT 'Anonymous',
  payload TEXT NOT NULL,
  board_size TEXT NOT NULL DEFAULT '7x7',
  max_pieces INTEGER NOT NULL DEFAULT 2,
  max_turns INTEGER NOT NULL DEFAULT 1,
  enemy_count INTEGER NOT NULL DEFAULT 0,
  author_pieces INTEGER NOT NULL DEFAULT 2,
  author_turns INTEGER NOT NULL DEFAULT 1,
  author_score INTEGER NOT NULL DEFAULT 0,
  plays INTEGER NOT NULL DEFAULT 0,
  clears INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_ugc_puzzles_app_created ON ugc_puzzles (app_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ugc_puzzles_app_plays ON ugc_puzzles (app_id, plays DESC, clears DESC);
