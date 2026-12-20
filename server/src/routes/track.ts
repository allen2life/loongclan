import { Hono } from 'hono';
import { D1Store } from '../db/store.ts';

type Bindings = {
  DB: D1Database;
};

const APP_ID_RE = /^[a-z0-9_-]{1,32}$/;
const ALLOWED_PLACEMENTS = new Set(['loong_dock', 'loong_inline', 'portal_card']);

export const trackRoutes = new Hono<{ Bindings: Bindings }>();

/**
 * POST /api/v1/track
 * 零隐私跨应用导流计数（支持 application/json 与 sendBeacon 的 text/plain）
 */
trackRoutes.post('/', async (c) => {
  let body: Record<string, unknown> = {};
  try {
    const raw = await c.req.text();
    if (raw) body = JSON.parse(raw);
  } catch {
    return c.json({ code: 400, err_code: 'invalid_json', message: '无效 JSON' }, 400);
  }

  const fromApp = String(body.from_app || '').trim().toLowerCase();
  const toApp = String(body.to_app || '').trim().toLowerCase();
  const placement = String(body.placement || '').trim().toLowerCase();

  if (!APP_ID_RE.test(fromApp) || !APP_ID_RE.test(toApp)) {
    return c.json({ code: 400, err_code: 'invalid_app_id', message: '无效应用标识' }, 400);
  }
  if (!ALLOWED_PLACEMENTS.has(placement)) {
    return c.json({ code: 400, err_code: 'invalid_placement', message: '无效导流位置' }, 400);
  }

  const store = new D1Store(c.env.DB);
  await store.recordReferralClick(fromApp, toApp, placement);
  return c.json({ code: 0 });
});
