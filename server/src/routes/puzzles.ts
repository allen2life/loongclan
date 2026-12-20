import { Hono } from 'hono';
import { D1Store } from '../db/store.ts';

type Bindings = {
  DB: D1Database;
};

const APP_ID_RE = /^[a-z0-9_-]{1,32}$/;
const PAYLOAD_RE = /^[A-Za-z0-9_-]{8,512}$/;
const BOARD_SIZE_RE = /^(?:[5-9]|10)x(?:[5-9]|10)$/;
const PUZZLE_ID_RE = /^[a-z0-9_-]{6,32}$/i;
const ALLOWED_SORTS = new Set(['hot', 'new', 'hard']);

export const puzzleRoutes = new Hono<{ Bindings: Bindings }>();

/**
 * GET /api/v1/puzzles?app_id=xiangqi&sort=hot|new|hard&limit=20
 * 免登录轻量 UGC 棋题广场列表（含通关率统计）
 */
puzzleRoutes.get('/', async (c) => {
  const appId = String(c.req.query('app_id') || 'xiangqi').trim().toLowerCase();
  const sortRaw = String(c.req.query('sort') || 'hot').trim().toLowerCase();
  const limitRaw = Number(c.req.query('limit') || 20);

  if (!APP_ID_RE.test(appId)) {
    return c.json({ code: 400, err_code: 'invalid_app_id', message: '无效应用标识' }, 400);
  }
  const sort = (ALLOWED_SORTS.has(sortRaw) ? sortRaw : 'hot') as 'hot' | 'new' | 'hard';
  const limit = Math.min(Math.max(Number.isFinite(limitRaw) ? Math.floor(limitRaw) : 20, 1), 50);

  const store = new D1Store(c.env.DB);
  const items = await store.listUgcPuzzles(appId, sort, limit);
  return c.json({ code: 0, data: { items } });
});

/**
 * POST /api/v1/puzzles
 * 免登录投稿已验题棋局（按 app_id + payload 去重）
 */
puzzleRoutes.post('/', async (c) => {
  let body: Record<string, unknown> = {};
  try {
    body = await c.req.json();
  } catch {
    return c.json({ code: 400, err_code: 'invalid_json', message: '无效 JSON' }, 400);
  }

  const appId = String(body.app_id || 'xiangqi').trim().toLowerCase();
  const payload = String(body.payload || '').trim();
  const title = String(body.title || '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, 40);
  const authorName = String(body.author_name || '').replace(/[\r\n\t]+/g, ' ').trim().slice(0, 24) || 'Anonymous';
  const boardSizeRaw = String(body.board_size || '7x7').trim().toLowerCase();
  const boardSize = BOARD_SIZE_RE.test(boardSizeRaw) ? boardSizeRaw : '7x7';

  if (!APP_ID_RE.test(appId)) {
    return c.json({ code: 400, err_code: 'invalid_app_id', message: '无效应用标识' }, 400);
  }
  if (!PAYLOAD_RE.test(payload)) {
    return c.json({ code: 400, err_code: 'invalid_payload', message: '无效棋题编码' }, 400);
  }

  const clampInt = (v: unknown, min: number, max: number, fallback: number): number => {
    const n = Number(v);
    if (!Number.isFinite(n)) return fallback;
    return Math.min(Math.max(Math.floor(n), min), max);
  };

  const store = new D1Store(c.env.DB);
  const result = await store.publishUgcPuzzle({
    app_id: appId,
    title: title || `${boardSize} Trap`,
    author_name: authorName,
    payload,
    board_size: boardSize,
    max_pieces: clampInt(body.max_pieces, 1, 6, 2),
    max_turns: clampInt(body.max_turns, 1, 10, 1),
    enemy_count: clampInt(body.enemy_count, 1, 24, 3),
    author_pieces: clampInt(body.author_pieces, 1, 6, 2),
    author_turns: clampInt(body.author_turns, 1, 10, 1),
    author_score: clampInt(body.author_score, 0, 999999, 0),
  });

  return c.json({
    code: 0,
    data: {
      id: result.puzzle.id,
      created: result.created,
      puzzle: result.puzzle,
    },
  });
});

/**
 * POST /api/v1/puzzles/:id/attempt
 * 免登录上报一次挑战结果，实时更新挑战次数与通关率
 */
puzzleRoutes.post('/:id/attempt', async (c) => {
  const id = String(c.req.param('id') || '').trim();
  if (!PUZZLE_ID_RE.test(id)) {
    return c.json({ code: 400, err_code: 'invalid_id', message: '无效棋题 ID' }, 400);
  }

  let body: Record<string, unknown> = {};
  try {
    const raw = await c.req.text();
    if (raw) body = JSON.parse(raw);
  } catch {
    return c.json({ code: 400, err_code: 'invalid_json', message: '无效 JSON' }, 400);
  }

  const won = body.won === true;
  const store = new D1Store(c.env.DB);
  const updated = await store.recordUgcPuzzleAttempt(id, won);
  if (!updated) {
    return c.json({ code: 404, err_code: 'not_found', message: '棋题不存在' }, 404);
  }

  return c.json({ code: 0, data: updated });
});
