import { Hono } from 'hono';
import { D1Store } from '../db/store.ts';
import { isValidHash } from '../auth/kouling.ts';
import { isValidAppId } from '../security/limits.ts';

type Bindings = {
  DB: D1Database;
};

export const entitlementRoutes = new Hono<{ Bindings: Bindings }>();

/**
 * 商业化权益只读查询接口 (ARCHITECTURE v2.0)
 * 客户端仅能查询自身有效 SKU；写入仅通过服务端支付 Webhook 或管理员完成。
 */
entitlementRoutes.get('/', async (c) => {
  const appId = c.req.query('appId');
  const userHash = c.req.query('userHash');

  if (!isValidAppId(appId)) {
    return c.json({ code: 400, err_code: 'missing_app_id', message: '缺少或非法 appId' }, 400);
  }
  if (!userHash || !isValidHash(userHash)) {
    return c.json({ code: 400, err_code: 'invalid_user_hash', message: 'userHash 格式不合法' }, 400);
  }

  const store = new D1Store(c.env.DB);
  const entitlements = await store.getActiveEntitlements(appId, userHash.toLowerCase());

  return c.json({
    code: 0,
    message: 'ok',
    data: {
      appId,
      userHash: userHash.toLowerCase(),
      skus: entitlements.map((e) => e.sku),
      entitlements: entitlements.map((e) => ({
        sku: e.sku,
        appId: e.app_id,
        expiresAt: e.expires_at,
        updatedAt: e.updated_at
      }))
    }
  });
});
