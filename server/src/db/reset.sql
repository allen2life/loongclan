-- ═══════════════════════════════════════════════════════════════
-- 龙族统一平台清库重建脚本 (Clean-Slate Reset · ARCHITECTURE v2.0)
-- 适用场景：未正式对外发布前的干净切换（清空旧测试数据并按 v2.0 重建）
-- 用法：
--   npx wrangler d1 execute loongclan_db --remote --file=src/db/reset.sql --yes
--   npx wrangler d1 execute loongclan_db --remote --file=src/db/schema.sql --yes
-- ═══════════════════════════════════════════════════════════════

DROP TABLE IF EXISTS identities;
DROP TABLE IF EXISTS sync_snapshots;
DROP TABLE IF EXISTS rank_scores;
DROP TABLE IF EXISTS banned_users;
DROP TABLE IF EXISTS rate_limits;
DROP TABLE IF EXISTS entitlements;
DROP TABLE IF EXISTS referral_clicks;
