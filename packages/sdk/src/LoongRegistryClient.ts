import type { LoongRegistry, RegistryApp } from './types.js';

export const DEFAULT_REGISTRY_URL = 'https://loongclan.xyz/registry.json';

interface CachedRegistry {
  url: string;
  fetchedAt: number;
  data: LoongRegistry;
}

let memoryCache: CachedRegistry | null = null;

export interface FetchRegistryOptions {
  /** 内存缓存有效期（毫秒），默认 5 分钟 */
  cacheTtlMs?: number;
  /** 排除当前自身应用 appId，便于渲染“更多龙族应用” */
  excludeAppId?: string;
  /** 仅返回 status === 'live' 的已上线产品，默认 true */
  onlyLive?: boolean;
}

/**
 * 拉取主站跨产品导流清单（https://loongclan.xyz/registry.json）。
 * 离线优先容错：网络异常时返回 null，绝不阻断业务主流程。
 */
export async function fetchRegistry(
  registryUrl = DEFAULT_REGISTRY_URL,
  options: FetchRegistryOptions = {}
): Promise<LoongRegistry | null> {
  const { cacheTtlMs = 5 * 60 * 1000, excludeAppId, onlyLive = true } = options;

  let registry: LoongRegistry | null = null;
  if (
    memoryCache &&
    memoryCache.url === registryUrl &&
    Date.now() - memoryCache.fetchedAt < cacheTtlMs
  ) {
    registry = memoryCache.data;
  } else {
    try {
      const res = await fetch(registryUrl, {
        method: 'GET',
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) return null;
      const parsed = (await res.json()) as LoongRegistry;
      if (!parsed || !Array.isArray(parsed.apps)) return null;
      memoryCache = { url: registryUrl, fetchedAt: Date.now(), data: parsed };
      registry = parsed;
    } catch {
      return null;
    }
  }

  let apps: RegistryApp[] = [...registry.apps].sort((a, b) => a.order - b.order);
  if (onlyLive) {
    apps = apps.filter((a) => a.status === 'live');
  }
  if (excludeAppId) {
    apps = apps.filter((a) => a.appId !== excludeAppId);
  }

  return {
    ...registry,
    apps,
  };
}

export function clearRegistryCache(): void {
  memoryCache = null;
}
