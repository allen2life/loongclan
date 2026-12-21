# LoongClan 顶层架构与多产品矩阵规范（ARCHITECTURE v2.0）

> **状态**：已定稿（2026-12-19）  
> **适用范围**：`loongclan`（主站/底座/SDK）、`culture-corpus`（私有内容中台）、`7drops`、`recite`、`chessblast / xiangqi`、`words` 及后续所有龙族生态产品。

---

## 一、战略定位与仓库矩阵

以 **`loongclan.xyz`** 为统一品牌与流量主载体，以中国传统文化为核心内核，通过**公益开源免费产品矩阵**获取全球自然流量与品牌信任，同时在底层为**低摩擦商业化（MoR 会员/主题包买断）**预留清洁接口，并在万级 DAU 内维持 **\$0/月** 边缘运行成本。

### 仓库与产品边界总表

| 仓库 | 可见性 | 线上域名 | 运行形态 | 后端归属 | 核心职责 |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`loongclan`** | 公开开源（MIT） | `loongclan.xyz`<br>`api.loongclan.xyz` | Cloudflare Pages + Workers/D1（兼 Node SQLite 双模） | 中心底座 | 品牌官网、SEO 承接页、`registry.json` 导流清单、通用 API、`@loongclan/sdk` 源码 |
| **`culture-corpus`** | **私有** | 无（仅 CI 消费） | Node ETL + 编译器 | 无 | 原始文化语料、考据清洗、多音字表、全量题库与商业扩展包唯一真相源 |
| **`7drops`** | 公开开源（MIT） | `7drops.loongclan.xyz` | Cloudflare Pages（PWA） | `api.loongclan.xyz` | 海外优先文化竞猜；公开仓仅含样例卷，生产全量题库由 CI 从 `culture-corpus` 注入 |
| **`recite`** | 公开开源（MIT，音视频/教研资产独立授权） | `hp.loongclan.xyz`（`hp` = Half-Page） | Cloudflare Pages + 同源 Functions（D1 + R2） | **同源独立运行** | 儿童纸电闭环古诗词伴读；独立维护 `sync/rank/art` 与 R2 媒体存证 |
| **`chessblast` → `xiangqi`** | `chessblast` **私有** → `xiangqi` 公开镜像 | `xiangqi.loongclan.xyz` | Cloudflare Pages + WASM 引擎 | **`api.loongclan.xyz`（路线 A）** | C++ 引擎源码留私有仓，仅发布 `.wasm`；淘汰旧版 Go VPS 反代，全面迁入统一底座 |
| **`words`** | 公开开源（MIT） | `words.loongclan.xyz` | Cloudflare Pages（PWA） | `api.loongclan.xyz` | 《诗藏》《文脉》双模式诗词文化解谜 |
| **`multichess`** | **私有** | `multichess.loongclan.xyz` | Cloudflare Worker + Static Assets + Durable Objects (`RoomDO`) | **同源独立运行**（D1 `multichess_db` + R2 `multichess-voice`） | 多人组队投票象棋（老友版），实时联机与队内语音 |

---

## 二、域名、SEO 与矩阵互导规范

采用**「扁平子域名运行 + 主站子路径承接 SEO」**双层架构：

1. **应用运行层（`<app>.loongclan.xyz`）**
   - 每个产品独占一个扁平子域名与独立的 Cloudflare Pages 项目。
   - 天然隔离 Origin、`Service Worker`、PWA 桌面安装、`localStorage` 与 `IndexedDB`，且避免主站引入 Workers 反代消耗免费请求额度。
   - 域名锁定：`xiangqi.loongclan.xyz`、`hp.loongclan.xyz`、`words.loongclan.xyz`、`7drops.loongclan.xyz`。
2. **SEO 与品牌承接层（`loongclan.xyz/apps/<app>/`）**
   - 在主站为每款产品建立英/中双语静态落地页（如 `/apps/7drops/`、`/apps/hp/`、`/apps/xiangqi/`、`/apps/words/`），承载产品介绍、文化科普、截图与更新日志，将外部链接与搜索权重集中沉淀到 `loongclan.xyz` 主域，再通过主操作按钮跳转至子域名运行。
3. **跨产品导流协议（`registry.json`）**
   - 主站根路径托管静态清单 `https://loongclan.xyz/registry.json`（含 `appId`、双语名称/简介、图标 URL、运行 URL、状态、排序）。
   - 所有子产品通过 `@loongclan/sdk` 提供的统一轻量组件 `<LoongClanDock />` 动态拉取并展示生态矩阵。新产品上线只需更新主站 `registry.json`，全矩阵即时导流，无需逐个发版。

---

## 三、服务端架构与数据模型规范

### 1. 中心底座（`api.loongclan.xyz`）职责边界
只做**跨产品通用、无业务耦合**的轻量服务：
- 身份防抢注绑定（`identities`）
- Obsidian 范式快照同步（`sync_snapshots`，单快照上限 1 MiB）
- 多周期排行榜（`rank_scores`，UTC+8 切分 `all / daily / weekly`）
- **服务端只读权益账本（`entitlements`）**（为未来商业化预留）
- 极简无 PII 聚合事件计数与管理台（`/admin/`）

### 2. CORS 通配规则
`loongclan/server/src/index.ts` 废弃逐条手写 `ALLOWED_ORIGINS` 白名单，改为正则匹配：
- 生产放行：`^https://([a-z0-9-]+\.)?loongclan\.xyz$`
- 预览与本地开发放行：`^https://[a-z0-9-]+\.(pages\.dev)$`（按需）与 `^http://(localhost|127\.0\.0\.1)(:\d+)?$`

### 3. 核心表结构升级（D1 / SQLite）

在现有 `sync_snapshots`、`rank_scores`、`banned_users`、`rate_limits` 基础上新增两张核心表：

```sql
-- 1. 身份强绑定表（根治 TOFU 抢注漏洞）
-- 任何 (app_id, user_hash) 首次写入榜单或快照时即原子写入并锁定 sync_token
CREATE TABLE IF NOT EXISTS identities (
  app_id      TEXT NOT NULL,
  user_hash   TEXT NOT NULL,
  sync_token  TEXT NOT NULL,
  created_at  INTEGER NOT NULL DEFAULT 0,
  updated_at  INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (app_id, user_hash)
);

-- 2. 商业化权益账本（服务端只写、客户端只读，绝不混入客户端可写的 sync_snapshots）
CREATE TABLE IF NOT EXISTS entitlements (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_hash   TEXT NOT NULL,
  app_id      TEXT NOT NULL,          -- 具体 appId 或 '*' 表示全站通票
  sku         TEXT NOT NULL,          -- 如 '7drops_pack_dunhuang' / 'loongpass_pro'
  provider    TEXT NOT NULL,          -- 'paddle' | 'lemonsqueezy' | 'manual'
  order_ref   TEXT NOT NULL UNIQUE,   -- 第三方订单号，防重复入账
  status      TEXT NOT NULL DEFAULT 'active', -- 'active' | 'revoked' | 'expired'
  expires_at  INTEGER NOT NULL DEFAULT 0,     -- 0 表示永久买断
  created_at  INTEGER NOT NULL DEFAULT 0,
  updated_at  INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_entitlements_lookup
  ON entitlements (user_hash, app_id, status);
```

### 4. 安全加固硬指标（中心与 `recite` 同源后端共同遵守）
- **零明文口令**：`ALLOW_PLAINTEXT_KOULING` 默认永久为 `false`，服务端收到明文 `kouling` 字段直接 `400 plaintext_kouling_rejected`。
- **全写接口与 `/meta` 均校验 `syncToken`**：`sync/meta` 必须同时支持 Query 与 POST JSON Body 读取 `syncToken`，采用常量时间比对（`verifyTokenMatch`），防止外部凭 `userHash` 枚举探测。
- **管理端 Fail-Closed**：移除 `'loongclan_admin_888'` 硬编码默认密码；未配置 `ADMIN_KEY` 环境变量时直接返回 `503 admin_not_configured` 拒绝登录。
- **排序方向一致**：排行榜 `ON CONFLICT DO UPDATE` 必须按 `sortOrder`（`desc` 取较大、`asc` 取较小）分别更新，禁止硬编码 `>`。

---

## 四、身份与隐私双轨规范（`SPEC_IDENTITY v1.2`）

| 层级 | 定位 | 机制与约束 | 适用产品 |
| :--- | :--- | :--- | :--- |
| **L0（默认层）** | 零门槛游玩 + 隐私合规 | 1. 游客免登录直接体验，同步/上榜后置触发；<br>2. 三维口令纯前端 UTF-8 + SHA-256 派生 `UserHash`（`:id`）与 `SyncToken`（`:auth`）；<br>3. **强制不落盘明文口令**：`localStorage` 仅存 `userHash`、`syncToken`、`nickname`（对齐 `7drops` 实践），并提供脱敏预览与二维码/链接跨设备迁移。 | 全矩阵所有产品（**儿童向 `recite` 严格锁定在 L0**） |
| **L1（商业兜底层）** | 国际付费与防拒付 | 仅在用户主动购买扩展包/通票时触发：通过 MoR 支付平台（Paddle / Lemon Squeezy）绑定购买邮箱或 License Key，服务端 Webhook 校验后签发 `entitlements`；换设备时支持通过邮箱 Magic Link / 订单凭证恢复权益，不触碰 L0 匿名存档的隐私底线。 | `7drops`、`xiangqi`、`words` 等成人/通用向产品 |

---

## 五、统一客户端 SDK 规范（`@loongclan/sdk`）

彻底终结各仓库手工拷贝 `src/lib/loongclan/` 的分叉现状：

- **源码位置**：`loongclan/packages/sdk`（TypeScript，零第三方运行时依赖，ESM 输出）。
- **分发方式**：通过 `loongclan` 的 GitHub Actions 在打 `sdk-v*` Tag 时自动发布至公共 npm（`@loongclan/sdk`）。所有业务仓直接 `npm install @loongclan/sdk`。
- **统一导出模块**：
  - `LoongIdentity`：口令校验、高熵随机生成、脱敏遮罩、双哈希派生（绝不向持久化层写入明文口令）。
  - `LoongSyncClient(apiBase, appId, clientVersion)`：上传（含 409 冲突处理）、下载、元数据比对、导出、注销。
  - `LoongRankClient(apiBase, appId)`：成绩提交、多周期榜单查询。
  - `LoongEntitlementClient(apiBase, appId)`：只读查询用户已解锁 SKU（前期无付费记录时直接返回空数组）。
  - `fetchRegistry()`：拉取并缓存 `https://loongclan.xyz/registry.json`，供 `<LoongClanDock />` 渲染。

---

## 六、开源与内容防火墙规范

遵循**「引擎与底座开源立口碑，文化语料与精校资产私有做护城河」**原则：

1. **`7drops` × `culture-corpus` 隔离流**：
   - `culture-corpus`（私有仓）维护全部原始语料、编译脚本与产物目录 `dist/7drops/`（`compiledBank.json`、`showcase2.generated.json`、`bank.bin` 及未来商业扩展包）。
   - `7drops`（公开仓）仅保留 1 份极简公开样例（如 `showcase2.sample.json` + 1 天样例 `bank.bin`），用于开源社区本地开发。
   - 生产构建由 `7drops` 的 GitHub Actions 使用只读 PAT（`CORPUS_READ_TOKEN`）检出私有 `culture-corpus`，将全量产物覆盖注入 `7drops` 后执行 `vite build` 部署至 Cloudflare Pages。
   - 正式公开前须从 `7drops` 仓库移除已提交的 `src/data/compiledBank.json`（1.8 MB）与 `src/data/showcase2.generated.json`（341 KB）并清理历史。
2. **`chessblast` × `xiangqi` 隔离流**：
   - 沿用现有 `publish-xiangqi.sh` 模式：C++ 核心引擎源码与加密关卡明文保留在私有仓 `chessblast`，公开镜像仓仅同步前端代码与编译后的 `xiangqiblast-engine.wasm`。
3. **无 Cookie 统一数据度量**：
   - 全矩阵统一接入 Cloudflare Web Analytics（无 Cookie、免费、合规），不再引入第三方广告跟踪脚本。

---

## 七、五大项目分仓改造实施清单（P0 → P2）

### 阶段一（P0）：底座加固与 SDK 统一 —— `loongclan`
- [ ] `server/src/index.ts`：CORS 升级为正则通配 `*.loongclan.xyz`；保持 `ensureColumns()` 自动迁移。
- [ ] `server/src/db/schema.sql` & `store.ts`：新增 `identities` 表与 `entitlements` 表；在 `sync/upload` 与 `rank/submit` 首次写入时原子绑定 `identities`。
- [ ] `server/src/routes/sync.ts`：修复 `/meta` 支持同时从 POST body 与 query 读取 `syncToken`。
- [ ] `server/src/routes/admin.ts` & `node.ts`：移除硬编码默认密码 `'loongclan_admin_888'`，未配置 `ADMIN_KEY` 时拒绝管理员登录。
- [ ] `server/src/routes/entitlements.ts`：新增只读接口 `GET /api/v1/entitlements?appId=...&userHash=...`。
- [ ] `packages/sdk/`：基于现有 `sdk/ts` 融合 `7drops` 的构造封装与无明文落盘逻辑，配置 npm 自动发包工作流（`@loongclan/sdk` v2.0.0）。
- [ ] `website/`：新增 `registry.json`；新增 `/apps/7drops/`、`/apps/hp/`、`/apps/xiangqi/`、`/apps/words/` 双语 SEO 落地页；同步更新 `sitemap.xml` 与 `smoke.mjs`。

### 阶段二（P0/P1）：私有内容中台工程化 —— `culture-corpus`
- [ ] `scripts/compile-7drops.mjs` & `scripts/compile-showcase2.mjs`：移除 `../7drops` 相对路径硬编码，默认输出到 `dist/7drops/`，支持 `--out-dir` 参数供本地与 CI 调用。
- [ ] `scripts/extract-from-words.mjs`：移除 `Y:\sites\...` 本地路径依赖，改为 `--words-dir` / `WORDS_DIR` 环境变量驱动。
- [ ] 在 `dist/7drops/` 统一归档 `bank.bin`、`compiledBank.json`、`showcase2.generated.json`；规划 `PINYIN_OVERRIDES` 独立导出供未来 `recite` 复用。

### 阶段三（P1）：海外首发与内容防火墙收口 —— `7drops`
- [ ] 将 `src/lib/loongclan/` 替换为 `npm i @loongclan/sdk`。
- [ ] **防火墙收口**：新增 1 份极简公开样例卷；从公开仓删除 `src/data/compiledBank.json` 与 `src/data/showcase2.generated.json`（及清理旧历史）；在 `.github/workflows/deploy.yml` 接入 `CORPUS_READ_TOKEN` 拉取私有 `culture-corpus` 注入全量题库。
- [ ] 跑通 `npm run e2e:api` 针对 `api.loongclan.xyz` 的全链路联调。
- [ ] 接入 `<LoongClanDock />`；在 `ThemePacks.tsx` 预留 `LoongEntitlementClient` 扩展包解锁钩子。

### 阶段四（P1/P2）：同源独立后端原地加固 —— `recite`（`hp.loongclan.xyz`）
- [ ] `functions/api/v1/sync/[[path]].ts`：`/meta` 补齐 `syncToken` 常量时间校验。
- [ ] `functions/api/v1/rank/[[path]].ts`：补齐基于 D1 的轻量限流、常量时间比对；修复 `ON CONFLICT DO UPDATE` 在 `sortOrder === 'asc'` 时错误保留高分的 Bug；新增 `identities` 防抢注绑定。
- [ ] `src/lib/loongclan/`：切换为 `@loongclan/sdk`，改造 `profile.ts` 使其不在 `localStorage` 中持久化明文口令。
- [ ] 更新 `AGENTS.md`（修正“无后端运行时”的过时描述）；前端接入 `<LoongClanDock />`。

### 阶段五（P2）：路线 A 轻量化迁移 —— `chessblast / xiangqi`
- [ ] **切换统一底座**：在 `xiangqi/` 安装 `@loongclan/sdk`，重构 `src/cloud/api.ts` 与 `CloudSyncUI.ts`，彻底移除明文 `kouling` 发送逻辑；将 `maxLevel / totalScore / levelScores / levelStars` 等核心进度装入通用 Obsidian 快照，排行榜直连 `api.loongclan.xyz`（`appId = 'xiangqi'`）。
- [ ] **退役旧基础设施**：移除 `xiangqi/functions/api/[[path]].ts` 对外部 Go VPS 的反代；归档或移除 `chessblast/loongclan-website/` 过时官网副本与不再使用的 `chessblast/loongclan/` 旧版 Go 后端。
- [ ] 接入 `<LoongClanDock />`，保持 `publish-xiangqi.sh` 现有的 C++ 引擎私有化发布流不变。
