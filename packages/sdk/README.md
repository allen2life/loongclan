# `@loongclan/sdk`

Zero-dependency TypeScript SDK for the **LoongClan (`loongclan.xyz`)** cultural Web App / PWA matrix (`ARCHITECTURE v2.0` / `SPEC_IDENTITY v1.2`).

## Features

- **`LoongIdentity`**: Pure UTF-8 SHA-256 dual-hash derivation (`UserHash` + `SyncToken`) with **zero plaintext persistence** (`loadStoredIdentity` / `saveStoredIdentity`).
- **`LoongSyncClient`**: Local-First Obsidian-style snapshot sync (`getMeta`, `uploadSnapshot`, `downloadSnapshot`, `exportData`, `purgeData`).
- **`LoongRankClient`**: Multi-period (`daily` / `weekly` / `all`) leaderboard submission and query.
- **`LoongEntitlementClient`**: Read-only server-authoritative SKU & membership entitlement verification.
- **`fetchRegistry`**: Offline-safe fetcher for `https://loongclan.xyz/registry.json` cross-app dock.

## Quick Start

```ts
import {
  LoongIdentity,
  LoongSyncClient,
  LoongRankClient,
  LoongEntitlementClient,
  fetchRegistry,
  loadStoredIdentity,
  saveStoredIdentity,
} from '@loongclan/sdk';

const identity = LoongIdentity.derive(['jade', 'lotus', '8492'], 'Seeker');
saveStoredIdentity('loong_7drops_identity_v2', {
  ...identity,
  cloudVersion: 0,
  lastSyncedAt: null,
});

const sync = new LoongSyncClient('https://api.loongclan.xyz', '7drops', '2.0.0');
const rank = new LoongRankClient('https://api.loongclan.xyz', '7drops');
const entitlements = new LoongEntitlementClient('https://api.loongclan.xyz', '7drops');

await sync.uploadSnapshot(identity, { solved: ['v2-01-tea'] }, 0);
await rank.submit(identity, 'first_scroll', 'all', 1240, 3);
const isPro = await entitlements.hasSku(identity.userHash, '7drops_pack_dunhuang');
const moreApps = await fetchRegistry(undefined, { excludeAppId: '7drops' });
```
