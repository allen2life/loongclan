import { LoongApiError, type ServerEnvelope } from './errors.js';
import type {
  DerivedIdentity,
  SyncDownloadResponse,
  SyncMetaResponse,
  SyncUploadResponse,
} from './types.js';

export class LoongSyncClient {
  private readonly baseUrl: string;
  private readonly appId: string;
  private readonly clientVersion: string;

  constructor(
    baseUrl = 'https://api.loongclan.xyz',
    appId = '',
    clientVersion = '1.0.0'
  ) {
    if (!appId) throw new Error('LoongSyncClient requires a non-empty appId');
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.appId = appId;
    this.clientVersion = clientVersion;
  }

  private async postEnvelope<T>(path: string, body: unknown): Promise<T> {
    const res = await fetch(`${this.baseUrl}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const json = (await res.json().catch(() => ({}))) as ServerEnvelope<T>;
    if (!res.ok || (typeof json.code === 'number' && json.code !== 0)) {
      throw new LoongApiError(json.err_code || json.error || 'bad_request', res.status, json.message);
    }
    return (json.data ?? (json as unknown as T));
  }

  /** 查询云端快照元数据（使用 POST body 传递 syncToken，避免密文进入 URL 日志） */
  async getMeta(identity: DerivedIdentity): Promise<SyncMetaResponse> {
    try {
      const data = await this.postEnvelope<{
        serverVersion?: number;
        snapshotAt?: string;
        size?: number;
      }>('/api/v1/sync/meta', {
        appId: this.appId,
        userHash: identity.userHash,
        syncToken: identity.syncToken,
      });
      return {
        ok: true,
        exists: typeof data?.serverVersion === 'number',
        version: data?.serverVersion ?? 0,
        snapshotAt: data?.snapshotAt ?? null,
        size: data?.size,
      };
    } catch (err) {
      if (err instanceof LoongApiError && err.status === 404) {
        return { ok: true, exists: false, version: 0, snapshotAt: null };
      }
      throw err;
    }
  }

  async uploadSnapshot<T>(
    identity: DerivedIdentity,
    payload: T,
    localVersion = 0,
    force = false
  ): Promise<SyncUploadResponse> {
    const data = await this.postEnvelope<{
      serverVersion?: number;
      savedAt?: string;
      conflict?: boolean;
    }>('/api/v1/sync/upload', {
      appId: this.appId,
      userHash: identity.userHash,
      syncToken: identity.syncToken,
      nickname: identity.nickname,
      clientVersion: this.clientVersion,
      snapshotAt: new Date().toISOString(),
      localVersion,
      force,
      payload,
    });
    if (data?.conflict) {
      throw new LoongApiError('version_conflict', 409);
    }
    return {
      ok: true,
      version: data?.serverVersion ?? localVersion + 1,
      snapshotAt: data?.savedAt,
    };
  }

  async downloadSnapshot<T>(identity: DerivedIdentity): Promise<SyncDownloadResponse<T>> {
    const data = await this.postEnvelope<{
      serverVersion?: number;
      snapshotAt?: string;
      nickname?: string;
      payload?: T;
    }>('/api/v1/sync/download', {
      appId: this.appId,
      userHash: identity.userHash,
      syncToken: identity.syncToken,
    });
    return {
      ok: true,
      version: data?.serverVersion,
      snapshotAt: data?.snapshotAt,
      nickname: data?.nickname,
      payload: data?.payload,
    };
  }

  async exportData(identity: DerivedIdentity): Promise<unknown> {
    return this.postEnvelope<unknown>('/api/v1/sync/export', {
      appId: this.appId,
      userHash: identity.userHash,
      syncToken: identity.syncToken,
    });
  }

  async purgeData(identity: DerivedIdentity): Promise<{ ok: boolean }> {
    await this.postEnvelope<unknown>('/api/v1/sync/purge', {
      appId: this.appId,
      userHash: identity.userHash,
      syncToken: identity.syncToken,
      confirm: 'DELETE_ALL_MY_DATA',
    });
    return { ok: true };
  }
}
