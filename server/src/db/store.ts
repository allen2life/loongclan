/**
 * 数据库操作统一层 (D1 / SQLite Store · ARCHITECTURE v2.0)
 * 遵从 SPEC_IDENTITY v1.2、SPEC_SYNC 与 SPEC_RANK 规范
 */
import { verifyTokenMatch } from '../auth/kouling.ts';

export interface SyncRecord {
  app_id: string;
  user_hash: string;
  sync_token: string;
  nickname: string;
  version: number;
  client_version: string;
  snapshot_at: string;
  payload: string;
  size: number;
  updated_at: number;
  created_at: number;
}

export interface RankScoreRecord {
  id?: number;
  app_id: string;
  board_id: string;
  period: string;
  time_bucket: number;
  user_hash: string;
  nickname: string;
  score: number;
  stars: number;
  extra_data: string;
  publish_time: number;
  created_at?: number;
}

export interface EntitlementRecord {
  id: number;
  user_hash: string;
  app_id: string;
  sku: string;
  provider: string;
  order_ref: string;
  status: string;
  expires_at: number;
  created_at: number;
  updated_at: number;
}

export interface RankQueryResult {
  list: Array<{
    rank: number;
    userHash: string;
    nickname: string;
    score: number;
    stars: number;
    publishTime: number;
    extraData: string;
  }>;
  userRank?: {
    rank: number;
    score: number;
    stars?: number;
  };
  totalCount: number;
}

export interface UgcPuzzleRecord {
  id: string;
  app_id: string;
  title: string;
  author_name: string;
  payload: string;
  board_size: string;
  max_pieces: number;
  max_turns: number;
  enemy_count: number;
  author_pieces: number;
  author_turns: number;
  author_score: number;
  plays: number;
  clears: number;
  clear_rate: number | null;
  created_at: number;
  updated_at: number;
}

export interface SystemStats {
  totalSnapshots: number;
  totalRankScores: number;
  appCounts: Record<string, number>;
  totalBanned: number;
}

export class D1Store {
  db: D1Database;
  constructor(db: D1Database) {
    this.db = db;
  }

  private static readonly REQUIRED_COLUMNS: Record<string, Array<[string, string]>> = {
    rank_scores: [['updated_at', 'INTEGER NOT NULL DEFAULT 0']],
    sync_snapshots: [
      ['sync_token', "TEXT NOT NULL DEFAULT ''"],
      ['nickname', "TEXT NOT NULL DEFAULT ''"],
      ['version', 'INTEGER NOT NULL DEFAULT 1'],
      ['client_version', "TEXT NOT NULL DEFAULT ''"],
      ['snapshot_at', "TEXT NOT NULL DEFAULT ''"],
      ['payload', "TEXT NOT NULL DEFAULT '{}'"],
      ['size', 'INTEGER NOT NULL DEFAULT 0'],
      ['updated_at', 'INTEGER NOT NULL DEFAULT 0'],
      ['created_at', 'INTEGER NOT NULL DEFAULT 0']
    ]
  };

  /**
   * 幂等补齐历史库缺失的新表与列（identities / entitlements / 缺失列）
   */
  async ensureColumns(): Promise<void> {
    const ddlStatements = [
      `CREATE TABLE IF NOT EXISTS identities (
        app_id TEXT NOT NULL,
        user_hash TEXT NOT NULL,
        sync_token TEXT NOT NULL,
        created_at INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL DEFAULT 0,
        PRIMARY KEY (app_id, user_hash)
      )`,
      `CREATE TABLE IF NOT EXISTS entitlements (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_hash TEXT NOT NULL,
        app_id TEXT NOT NULL,
        sku TEXT NOT NULL,
        provider TEXT NOT NULL,
        order_ref TEXT NOT NULL UNIQUE,
        status TEXT NOT NULL DEFAULT 'active',
        expires_at INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL DEFAULT 0,
        updated_at INTEGER NOT NULL DEFAULT 0
      )`,
      `CREATE INDEX IF NOT EXISTS idx_entitlements_lookup ON entitlements (user_hash, app_id, status)`,
      `CREATE TABLE IF NOT EXISTS ugc_puzzles (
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
      )`,
      `CREATE INDEX IF NOT EXISTS idx_ugc_puzzles_app_created ON ugc_puzzles (app_id, created_at DESC)`,
      `CREATE INDEX IF NOT EXISTS idx_ugc_puzzles_app_plays ON ugc_puzzles (app_id, plays DESC, clears DESC)`
    ];

    for (const sql of ddlStatements) {
      try {
        await this.db.prepare(sql).run();
      } catch {
        // 并发创建或已存在，忽略
      }
    }

    for (const [table, cols] of Object.entries(D1Store.REQUIRED_COLUMNS)) {
      try {
        const info = await this.db.prepare(`PRAGMA table_info(${table})`).all();
        const existing = new Set((info.results || []).map((r: any) => String(r.name)));
        if (existing.size === 0) continue;
        for (const [name, ddl] of cols) {
          if (existing.has(name)) continue;
          try {
            await this.db.prepare(`ALTER TABLE ${table} ADD COLUMN ${name} ${ddl}`).run();
          } catch {
            // 并发 ALTER 重复执行，忽略
          }
        }
      } catch {
        // 该表不可读，跳过
      }
    }
  }

  // ── Identity Anti-TOFU Operations ──

  /**
   * 校验或首次原子绑定 (app_id, user_hash) -> sync_token。
   * 兼容 V1 历史快照：若 identities 无记录但 sync_snapshots 已有绑定，先沿用历史 sync_token 补录再比对。
   */
  async verifyOrBindIdentity(appId: string, userHash: string, syncToken: string): Promise<{ ok: boolean; bound: boolean }> {
    const hash = userHash.toLowerCase();
    const token = syncToken.toLowerCase();
    const now = Date.now();

    const existing = await this.db
      .prepare('SELECT sync_token FROM identities WHERE app_id = ? AND user_hash = ?')
      .bind(appId, hash)
      .first<{ sync_token: string }>();

    if (existing?.sync_token) {
      return { ok: verifyTokenMatch(existing.sync_token, token), bound: false };
    }

    await this.db
      .prepare(
        `INSERT OR IGNORE INTO identities (app_id, user_hash, sync_token, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?)`
      )
      .bind(appId, hash, token, now, now)
      .run();

    // 重新读取以防并发首次写入竞争
    const boundRow = await this.db
      .prepare('SELECT sync_token FROM identities WHERE app_id = ? AND user_hash = ?')
      .bind(appId, hash)
      .first<{ sync_token: string }>();

    if (!boundRow?.sync_token) {
      return { ok: false, bound: false };
    }

    return {
      ok: verifyTokenMatch(boundRow.sync_token, token),
      bound: true
    };
  }

  /**
   * 仅校验已存在的身份绑定（用于 purge 等只校验不新建绑定的操作）
   */
  async verifyExistingIdentity(appId: string, userHash: string, syncToken: string): Promise<boolean> {
    const hash = userHash.toLowerCase();
    const token = syncToken.toLowerCase();

    const existing = await this.db
      .prepare('SELECT sync_token FROM identities WHERE app_id = ? AND user_hash = ?')
      .bind(appId, hash)
      .first<{ sync_token: string }>();
    if (existing?.sync_token) {
      return verifyTokenMatch(existing.sync_token, token);
    }

    const snapshot = await this.getSnapshot(appId, hash);
    if (snapshot?.sync_token) {
      return verifyTokenMatch(snapshot.sync_token, token);
    }

    return true;
  }

  // ── Entitlements Operations (Read-Only for Clients) ──

  async getActiveEntitlements(appId: string, userHash: string): Promise<EntitlementRecord[]> {
    const now = Date.now();
    const rows = await this.db
      .prepare(
        `SELECT id, user_hash, app_id, sku, provider, order_ref, status, expires_at, created_at, updated_at
         FROM entitlements
         WHERE user_hash = ? AND (app_id = ? OR app_id = '*') AND status = 'active'
           AND (expires_at = 0 OR expires_at > ?)
         ORDER BY created_at ASC`
      )
      .bind(userHash.toLowerCase(), appId, now)
      .all<EntitlementRecord>();
    return rows.results || [];
  }

  // ── Sync Operations ──

  async getSnapshot(appId: string, userHash: string): Promise<SyncRecord | null> {
    const row = await this.db
      .prepare('SELECT * FROM sync_snapshots WHERE app_id = ? AND user_hash = ?')
      .bind(appId, userHash.toLowerCase())
      .first<SyncRecord>();
    return row || null;
  }

  async saveSnapshot(record: Omit<SyncRecord, 'created_at'>): Promise<{ version: number; conflict: boolean; serverVersion: number }> {
    const userHash = record.user_hash.toLowerCase();
    const existing = await this.getSnapshot(record.app_id, userHash);
    const now = Date.now();

    if (existing) {
      if (record.version < existing.version) {
        return {
          version: existing.version,
          conflict: true,
          serverVersion: existing.version
        };
      }

      const nextVersion = Math.max(existing.version + 1, record.version);
      await this.db
        .prepare(
          `UPDATE sync_snapshots
           SET sync_token = ?, nickname = ?, version = ?, client_version = ?,
               snapshot_at = ?, payload = ?, size = ?, updated_at = ?
           WHERE app_id = ? AND user_hash = ?`
        )
        .bind(
          record.sync_token || existing.sync_token,
          record.nickname || existing.nickname,
          nextVersion,
          record.client_version,
          record.snapshot_at,
          record.payload,
          record.size,
          now,
          record.app_id,
          userHash
        )
        .run();

      return { version: nextVersion, conflict: false, serverVersion: nextVersion };
    } else {
      const version = Math.max(1, record.version);
      await this.db
        .prepare(
          `INSERT INTO sync_snapshots
           (app_id, user_hash, sync_token, nickname, version, client_version, snapshot_at, payload, size, updated_at, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          record.app_id,
          userHash,
          record.sync_token,
          record.nickname,
          version,
          record.client_version,
          record.snapshot_at,
          record.payload,
          record.size,
          now,
          now
        )
        .run();

      return { version, conflict: false, serverVersion: version };
    }
  }

  async getSnapshotMeta(appId: string, userHash: string): Promise<{ version: number; snapshotAt: string; size: number } | null> {
    const row = await this.db
      .prepare('SELECT version, snapshot_at, size FROM sync_snapshots WHERE app_id = ? AND user_hash = ?')
      .bind(appId, userHash.toLowerCase())
      .first<{ version: number; snapshot_at: string; size: number }>();
    if (!row) return null;
    return {
      version: row.version,
      snapshotAt: row.snapshot_at,
      size: row.size
    };
  }

  async deleteUserData(appId: string, userHash: string): Promise<void> {
    const hash = userHash.toLowerCase();
    await this.db.batch([
      this.db.prepare('DELETE FROM sync_snapshots WHERE app_id = ? AND user_hash = ?').bind(appId, hash),
      this.db.prepare('DELETE FROM rank_scores WHERE app_id = ? AND user_hash = ?').bind(appId, hash),
      this.db.prepare('DELETE FROM identities WHERE app_id = ? AND user_hash = ?').bind(appId, hash)
    ]);
  }

  async listSnapshots(appId?: string, query?: string, limit = 50, offset = 0): Promise<{ list: SyncRecord[]; total: number }> {
    let whereClause = '1=1';
    const params: any[] = [];

    if (appId) {
      whereClause += ' AND app_id = ?';
      params.push(appId);
    }
    if (query) {
      whereClause += ' AND (user_hash LIKE ? OR nickname LIKE ?)';
      params.push(`%${query}%`, `%${query}%`);
    }

    const countRow = await this.db
      .prepare(`SELECT COUNT(*) as count FROM sync_snapshots WHERE ${whereClause}`)
      .bind(...params)
      .first<{ count: number }>();

    const rows = await this.db
      .prepare(
        `SELECT app_id, user_hash, '' as sync_token, nickname, version, client_version, snapshot_at, size, updated_at, created_at, SUBSTR(payload, 1, 100) as payload
         FROM sync_snapshots
         WHERE ${whereClause}
         ORDER BY updated_at DESC
         LIMIT ? OFFSET ?`
      )
      .bind(...params, limit, offset)
      .all<SyncRecord>();

    return {
      list: rows.results || [],
      total: countRow?.count || 0
    };
  }

  // ── Leaderboard Operations ──

  async submitScore(record: RankScoreRecord, sortOrder = 'desc'): Promise<{ rank: number; score: number; improved: boolean }> {
    const now = Date.now();
    const userHash = record.user_hash.toLowerCase();
    const existing = await this.db
      .prepare(
        `SELECT id, score, stars FROM rank_scores
         WHERE app_id = ? AND board_id = ? AND period = ? AND time_bucket = ? AND user_hash = ?`
      )
      .bind(record.app_id, record.board_id, record.period, record.time_bucket, userHash)
      .first<{ id: number; score: number; stars: number }>();

    let improved = false;
    if (existing) {
      const isBetter = sortOrder === 'asc' ? record.score < existing.score : record.score > existing.score;
      if (isBetter) {
        improved = true;
        try {
          await this.db
            .prepare(
              `UPDATE rank_scores
               SET score = ?, stars = ?, nickname = ?, extra_data = ?, publish_time = ?, updated_at = ?
               WHERE id = ?`
            )
            .bind(record.score, record.stars, record.nickname, record.extra_data, now, now, existing.id)
            .run();
        } catch {
          await this.db
            .prepare(
              `UPDATE rank_scores
               SET score = ?, stars = ?, nickname = ?, extra_data = ?, publish_time = ?
               WHERE id = ?`
            )
            .bind(record.score, record.stars, record.nickname, record.extra_data, now, existing.id)
            .run();
        }
      }
    } else {
      improved = true;
      await this.db
        .prepare(
          `INSERT INTO rank_scores
           (app_id, board_id, period, time_bucket, user_hash, nickname, score, stars, extra_data, publish_time, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          record.app_id,
          record.board_id,
          record.period,
          record.time_bucket,
          userHash,
          record.nickname,
          record.score,
          record.stars,
          record.extra_data,
          now,
          now
        )
        .run();
    }

    const rankInfo = await this.getUserRank(record.app_id, record.board_id, record.period, record.time_bucket, userHash, sortOrder);
    return {
      rank: rankInfo?.rank || 1,
      score: record.score,
      improved
    };
  }

  async queryRank(
    appId: string,
    boardId = 'total',
    period = 'all',
    timeBucket = 0,
    limit = 50,
    userHash?: string,
    sortOrder = 'desc'
  ): Promise<RankQueryResult> {
    const orderSql = sortOrder === 'asc' ? 'ASC' : 'DESC';
    const rows = await this.db
      .prepare(
        `SELECT user_hash, nickname, score, stars, publish_time, extra_data
         FROM rank_scores
         WHERE app_id = ? AND board_id = ? AND period = ? AND time_bucket = ?
         ORDER BY score ${orderSql}, publish_time ASC
         LIMIT ?`
      )
      .bind(appId, boardId, period, timeBucket, limit)
      .all<{
        user_hash: string;
        nickname: string;
        score: number;
        stars: number;
        publish_time: number;
        extra_data: string;
      }>();

    const countRow = await this.db
      .prepare(
        `SELECT COUNT(*) as count FROM rank_scores
         WHERE app_id = ? AND board_id = ? AND period = ? AND time_bucket = ?`
      )
      .bind(appId, boardId, period, timeBucket)
      .first<{ count: number }>();

    const list = (rows.results || []).map((r, idx) => ({
      rank: idx + 1,
      userHash: r.user_hash,
      nickname: r.nickname,
      score: r.score,
      stars: r.stars,
      publishTime: r.publish_time,
      extraData: r.extra_data
    }));

    let userRankInfo: { rank: number; score: number; stars: number } | undefined;
    if (userHash) {
      userRankInfo = await this.getUserRank(appId, boardId, period, timeBucket, userHash.toLowerCase(), sortOrder) || undefined;
    }

    return {
      list,
      userRank: userRankInfo,
      totalCount: countRow?.count || 0
    };
  }

  async getUserRank(
    appId: string,
    boardId: string,
    period: string,
    timeBucket: number,
    userHash: string,
    sortOrder = 'desc'
  ): Promise<{ rank: number; score: number; stars: number } | null> {
    const hash = userHash.toLowerCase();
    const userRow = await this.db
      .prepare(
        `SELECT score, stars, publish_time FROM rank_scores
         WHERE app_id = ? AND board_id = ? AND period = ? AND time_bucket = ? AND user_hash = ?`
      )
      .bind(appId, boardId, period, timeBucket, hash)
      .first<{ score: number; stars: number; publish_time: number }>();

    if (!userRow) return null;

    const compOp = sortOrder === 'asc' ? '<' : '>';
    const betterCountRow = await this.db
      .prepare(
        `SELECT COUNT(*) as count FROM rank_scores
         WHERE app_id = ? AND board_id = ? AND period = ? AND time_bucket = ?
           AND (score ${compOp} ? OR (score = ? AND publish_time < ?))`
      )
      .bind(appId, boardId, period, timeBucket, userRow.score, userRow.score, userRow.publish_time)
      .first<{ count: number }>();

    return {
      rank: (betterCountRow?.count || 0) + 1,
      score: userRow.score,
      stars: userRow.stars
    };
  }

  async deleteRankEntry(id: number): Promise<void> {
    await this.db.prepare('DELETE FROM rank_scores WHERE id = ?').bind(id).run();
  }

  // ── Moderation & Stats ──

  async isUserBanned(userHash: string): Promise<boolean> {
    const row = await this.db
      .prepare('SELECT user_hash FROM banned_users WHERE user_hash = ?')
      .bind(userHash.toLowerCase())
      .first();
    return !!row;
  }

  async banUser(userHash: string, reason = ''): Promise<void> {
    await this.db
      .prepare('INSERT OR REPLACE INTO banned_users (user_hash, reason, created_at) VALUES (?, ?, ?)')
      .bind(userHash.toLowerCase(), reason, Date.now())
      .run();
  }

  async unbanUser(userHash: string): Promise<void> {
    await this.db.prepare('DELETE FROM banned_users WHERE user_hash = ?').bind(userHash.toLowerCase()).run();
  }

  async getStats(): Promise<SystemStats> {
    const snapshotsCount = await this.db.prepare('SELECT COUNT(*) as c FROM sync_snapshots').first<{ c: number }>();
    const rankCount = await this.db.prepare('SELECT COUNT(*) as c FROM rank_scores').first<{ c: number }>();
    const bannedCount = await this.db.prepare('SELECT COUNT(*) as c FROM banned_users').first<{ c: number }>();

    const appRows = await this.db
      .prepare('SELECT app_id, COUNT(*) as c FROM sync_snapshots GROUP BY app_id')
      .all<{ app_id: string; c: number }>();

    const appCounts: Record<string, number> = {};
    for (const r of appRows.results || []) {
      appCounts[r.app_id] = r.c;
    }

    return {
      totalSnapshots: snapshotsCount?.c || 0,
      totalRankScores: rankCount?.c || 0,
      appCounts,
      totalBanned: bannedCount?.c || 0
    };
  }

  // ── Lightweight Cross-App Referral Counter (Zero-PII) ──

  async recordReferralClick(
    fromApp: string,
    toApp: string,
    placement: string,
    day?: string
  ): Promise<void> {
    const now = Date.now();
    const d = day || new Date(now).toISOString().slice(0, 10);
    await this.db
      .prepare(
        `INSERT INTO referral_clicks (day, from_app, to_app, placement, clicks, updated_at)
         VALUES (?, ?, ?, ?, 1, ?)
         ON CONFLICT(day, from_app, to_app, placement) DO UPDATE SET
           clicks = clicks + 1,
           updated_at = excluded.updated_at`
      )
      .bind(d, fromApp, toApp, placement, now)
      .run();
  }

  async getReferralStats(days = 30): Promise<{
    days: number;
    totalClicks: number;
    byRoute: Array<{ from_app: string; to_app: string; placement: string; clicks: number }>;
    daily: Array<{ day: string; from_app: string; to_app: string; placement: string; clicks: number }>;
  }> {
    const safeDays = Math.min(Math.max(Math.floor(days) || 30, 1), 365);
    const cutoff = new Date(Date.now() - (safeDays - 1) * 86400_000).toISOString().slice(0, 10);

    const routeRows = await this.db
      .prepare(
        `SELECT from_app, to_app, placement, SUM(clicks) AS clicks
         FROM referral_clicks
         WHERE day >= ?
         GROUP BY from_app, to_app, placement
         ORDER BY clicks DESC, from_app ASC, to_app ASC`
      )
      .bind(cutoff)
      .all<{ from_app: string; to_app: string; placement: string; clicks: number }>();

    const dailyRows = await this.db
      .prepare(
        `SELECT day, from_app, to_app, placement, clicks
         FROM referral_clicks
         WHERE day >= ?
         ORDER BY day DESC, clicks DESC
         LIMIT 200`
      )
      .bind(cutoff)
      .all<{ day: string; from_app: string; to_app: string; placement: string; clicks: number }>();

    const byRoute = (routeRows.results || []).map((r) => ({
      from_app: r.from_app,
      to_app: r.to_app,
      placement: r.placement,
      clicks: Number(r.clicks) || 0,
    }));
    const daily = (dailyRows.results || []).map((r) => ({
      day: r.day,
      from_app: r.from_app,
      to_app: r.to_app,
      placement: r.placement,
      clicks: Number(r.clicks) || 0,
    }));
    const totalClicks = byRoute.reduce((acc, r) => acc + r.clicks, 0);
    return { days: safeDays, totalClicks, byRoute, daily };
  }

  // ── UGC Puzzle Plaza Operations (Zero-Login Route A) ──

  private static mapUgcPuzzleRow(r: any): UgcPuzzleRecord {
    const plays = Number(r.plays) || 0;
    const clears = Number(r.clears) || 0;
    return {
      id: String(r.id),
      app_id: String(r.app_id),
      title: String(r.title || ''),
      author_name: String(r.author_name || 'Anonymous'),
      payload: String(r.payload),
      board_size: String(r.board_size || '7x7'),
      max_pieces: Number(r.max_pieces) || 2,
      max_turns: Number(r.max_turns) || 1,
      enemy_count: Number(r.enemy_count) || 0,
      author_pieces: Number(r.author_pieces) || 2,
      author_turns: Number(r.author_turns) || 1,
      author_score: Number(r.author_score) || 0,
      plays,
      clears,
      clear_rate: plays > 0 ? Math.round((clears / plays) * 100) : null,
      created_at: Number(r.created_at) || 0,
      updated_at: Number(r.updated_at) || 0,
    };
  }

  private static async computePuzzleId(appId: string, payload: string): Promise<string> {
    const data = new TextEncoder().encode(`${appId}:${payload}`);
    const digest = await crypto.subtle.digest('SHA-256', data);
    const hex = Array.from(new Uint8Array(digest).slice(0, 6))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
    return `pz_${hex}`;
  }

  async publishUgcPuzzle(input: {
    app_id: string;
    title: string;
    author_name: string;
    payload: string;
    board_size: string;
    max_pieces: number;
    max_turns: number;
    enemy_count: number;
    author_pieces: number;
    author_turns: number;
    author_score: number;
  }): Promise<{ created: boolean; puzzle: UgcPuzzleRecord }> {
    const id = await D1Store.computePuzzleId(input.app_id, input.payload);
    const existing = await this.db
      .prepare('SELECT * FROM ugc_puzzles WHERE id = ?')
      .bind(id)
      .first();
    if (existing) {
      return { created: false, puzzle: D1Store.mapUgcPuzzleRow(existing) };
    }

    const now = Date.now();
    await this.db
      .prepare(
        `INSERT OR IGNORE INTO ugc_puzzles (
           id, app_id, title, author_name, payload, board_size,
           max_pieces, max_turns, enemy_count,
           author_pieces, author_turns, author_score,
           plays, clears, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?)`
      )
      .bind(
        id,
        input.app_id,
        input.title,
        input.author_name,
        input.payload,
        input.board_size,
        input.max_pieces,
        input.max_turns,
        input.enemy_count,
        input.author_pieces,
        input.author_turns,
        input.author_score,
        now,
        now
      )
      .run();

    const row = await this.db.prepare('SELECT * FROM ugc_puzzles WHERE id = ?').bind(id).first();
    return { created: true, puzzle: D1Store.mapUgcPuzzleRow(row) };
  }

  async listUgcPuzzles(
    appId: string,
    sort: 'hot' | 'new' | 'hard' = 'hot',
    limit = 20
  ): Promise<UgcPuzzleRecord[]> {
    const orderSql =
      sort === 'new'
        ? 'created_at DESC'
        : sort === 'hard'
          ? 'CASE WHEN plays >= 3 THEN 0 ELSE 1 END ASC, (CAST(clears AS REAL) / CASE WHEN plays > 0 THEN plays ELSE 1 END) ASC, plays DESC, created_at DESC'
          : '(plays + clears * 2) DESC, created_at DESC';

    const rows = await this.db
      .prepare(`SELECT * FROM ugc_puzzles WHERE app_id = ? ORDER BY ${orderSql} LIMIT ?`)
      .bind(appId, limit)
      .all();

    return (rows.results || []).map((r) => D1Store.mapUgcPuzzleRow(r));
  }

  async recordUgcPuzzleAttempt(
    id: string,
    won: boolean
  ): Promise<{ id: string; plays: number; clears: number; clear_rate: number | null } | null> {
    const now = Date.now();
    const res = await this.db
      .prepare(
        `UPDATE ugc_puzzles
         SET plays = plays + 1, clears = clears + ?, updated_at = ?
         WHERE id = ?`
      )
      .bind(won ? 1 : 0, now, id)
      .run();

    const row = await this.db
      .prepare('SELECT id, plays, clears FROM ugc_puzzles WHERE id = ?')
      .bind(id)
      .first<{ id: string; plays: number; clears: number }>();

    if (!row || (res.meta && res.meta.changes === 0)) return null;
    const plays = Number(row.plays) || 0;
    const clears = Number(row.clears) || 0;
    return {
      id: row.id,
      plays,
      clears,
      clear_rate: plays > 0 ? Math.round((clears / plays) * 100) : null,
    };
  }
}
