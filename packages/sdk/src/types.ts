export type RankPeriod = 'daily' | 'weekly' | 'all';
export type RankSortOrder = 'desc' | 'asc';

/** 派生后的无明文身份凭据（绝不含明文口令） */
export interface DerivedIdentity {
  nickname: string;
  userHash: string;
  syncToken: string;
}

/** 持久化在 localStorage 的身份元数据（ARCHITECTURE v2.0：严禁落盘明文口令） */
export interface StoredIdentityMeta extends DerivedIdentity {
  cloudVersion: number;
  lastSyncedAt: string | null;
}

export interface SyncMetaResponse {
  ok: boolean;
  exists: boolean;
  version: number;
  snapshotAt: string | null;
  size?: number;
}

export interface SyncUploadResponse {
  ok: boolean;
  version: number;
  snapshotAt?: string;
}

export interface SyncDownloadResponse<T = unknown> {
  ok: boolean;
  version?: number;
  snapshotAt?: string;
  nickname?: string;
  payload?: T;
}

export interface RankEntry {
  rank: number;
  nickname: string;
  score: number;
  stars?: number;
  publishTime?: number;
  extraData?: string;
  isMe?: boolean;
  userHash?: string;
}

export interface RankQueryResponse {
  ok: boolean;
  boardId: string;
  period: RankPeriod;
  entries: RankEntry[];
  me: RankEntry | null;
  totalCount: number;
}

export interface RankSubmitResponse {
  ok: boolean;
  rank?: number;
  score: number;
  improved?: boolean;
}

export interface EntitlementItem {
  sku: string;
  appId: string;
  expiresAt: number;
  updatedAt: number;
}

export interface EntitlementsResponse {
  ok: boolean;
  appId: string;
  userHash: string;
  skus: string[];
  entitlements: EntitlementItem[];
}

export interface BilingualText {
  en: string;
  zh: string;
}

export interface RegistryApp {
  appId: string;
  order: number;
  status: 'live' | 'beta' | 'dev';
  name: BilingualText;
  tagline: BilingualText;
  url: string;
  landingUrl?: string;
  icon?: string;
}

export interface LoongRegistry {
  version: string;
  updatedAt: string;
  brand: {
    name: BilingualText;
    homeUrl: string;
    apiUrl: string;
  };
  apps: RegistryApp[];
}
