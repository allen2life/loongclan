import { LoongApiError, type ServerEnvelope } from './errors.js';
import type { EntitlementItem, EntitlementsResponse } from './types.js';

/**
 * 商业化权益只读客户端 (ARCHITECTURE v2.0)
 * 客户端只读核验已解锁 SKU；写入仅由服务端支付 Webhook 或管理员完成。
 */
export class LoongEntitlementClient {
  private readonly baseUrl: string;
  private readonly appId: string;

  constructor(baseUrl = 'https://api.loongclan.xyz', appId = '') {
    if (!appId) throw new Error('LoongEntitlementClient requires a non-empty appId');
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.appId = appId;
  }

  async getEntitlements(userHash: string): Promise<EntitlementsResponse> {
    const qs = new URLSearchParams({
      appId: this.appId,
      userHash: userHash.toLowerCase(),
    });

    const res = await fetch(`${this.baseUrl}/api/v1/entitlements?${qs.toString()}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    const json = (await res.json().catch(() => ({}))) as ServerEnvelope<{
      appId?: string;
      userHash?: string;
      skus?: string[];
      entitlements?: EntitlementItem[];
    }>;

    if (!res.ok || (typeof json.code === 'number' && json.code !== 0)) {
      throw new LoongApiError(json.err_code || json.error || 'bad_request', res.status, json.message);
    }

    const d = json.data ?? {};
    return {
      ok: true,
      appId: d.appId || this.appId,
      userHash: (d.userHash || userHash).toLowerCase(),
      skus: Array.isArray(d.skus) ? d.skus : [],
      entitlements: Array.isArray(d.entitlements) ? d.entitlements : [],
    };
  }

  async hasSku(userHash: string, sku: string): Promise<boolean> {
    try {
      const res = await this.getEntitlements(userHash);
      return res.skus.includes(sku) || res.skus.includes('loongpass_pro');
    } catch {
      return false;
    }
  }
}
