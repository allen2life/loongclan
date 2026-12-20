import { LoongApiError, type ServerEnvelope } from './errors.js';
import type {
  DerivedIdentity,
  RankEntry,
  RankPeriod,
  RankQueryResponse,
  RankSortOrder,
  RankSubmitResponse,
} from './types.js';

export class LoongRankClient {
  private readonly baseUrl: string;
  private readonly appId: string;

  constructor(baseUrl = 'https://api.loongclan.xyz', appId = '') {
    if (!appId) throw new Error('LoongRankClient requires a non-empty appId');
    this.baseUrl = baseUrl.replace(/\/+$/, '');
    this.appId = appId;
  }

  async submit(
    identity: DerivedIdentity,
    boardId: string,
    period: RankPeriod,
    score: number,
    stars = 0,
    extraData?: Record<string, unknown> | string,
    sortOrder: RankSortOrder = 'desc'
  ): Promise<RankSubmitResponse> {
    const safeScore = Math.round(score);
    const res = await fetch(`${this.baseUrl}/api/v1/rank/submit`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        appId: this.appId,
        boardId,
        period,
        userHash: identity.userHash,
        syncToken: identity.syncToken,
        nickname: identity.nickname,
        score: safeScore,
        stars: Math.max(0, Math.min(5, Math.round(stars))),
        sortOrder,
        extraData,
      }),
    });

    const json = (await res.json().catch(() => ({}))) as ServerEnvelope<{
      rank?: number;
      score?: number;
      improved?: boolean;
    }>;
    if (!res.ok || (typeof json.code === 'number' && json.code !== 0)) {
      throw new LoongApiError(json.err_code || json.error || 'bad_request', res.status, json.message);
    }

    const payload = json.data ?? {};
    return {
      ok: true,
      rank: payload.rank,
      score: payload.score ?? safeScore,
      improved: payload.improved,
    };
  }

  async query(
    boardId: string,
    period: RankPeriod,
    limit = 50,
    userHash?: string,
    sortOrder: RankSortOrder = 'desc'
  ): Promise<RankQueryResponse> {
    const qs = new URLSearchParams({
      appId: this.appId,
      boardId,
      period,
      limit: String(limit),
      sortOrder,
    });
    if (userHash) qs.set('userHash', userHash);

    const res = await fetch(`${this.baseUrl}/api/v1/rank/query?${qs.toString()}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    });
    const json = (await res.json().catch(() => ({}))) as ServerEnvelope<{
      list?: Array<{
        rank: number;
        userHash?: string;
        nickname: string;
        score: number;
        stars?: number;
        publishTime?: number;
        extraData?: string;
      }>;
      userRank?: {
        rank: number;
        score: number;
        stars?: number;
      } | null;
      totalCount?: number;
    }>;

    if (!res.ok || (typeof json.code === 'number' && json.code !== 0)) {
      throw new LoongApiError(json.err_code || json.error || 'bad_request', res.status, json.message);
    }

    const d = json.data ?? {};
    const normalizedHash = userHash?.toLowerCase();
    const rawList = Array.isArray(d.list) ? d.list : [];
    const entries: RankEntry[] = rawList.map((item) => ({
      rank: item.rank,
      nickname: item.nickname,
      score: item.score,
      stars: item.stars,
      publishTime: item.publishTime,
      extraData: item.extraData,
      userHash: item.userHash,
      isMe: Boolean(normalizedHash && item.userHash?.toLowerCase() === normalizedHash),
    }));

    const matchedMe = entries.find((e) => e.isMe);
    const me: RankEntry | null = d.userRank
      ? {
          rank: d.userRank.rank,
          nickname: matchedMe?.nickname || '',
          score: d.userRank.score,
          stars: d.userRank.stars,
          userHash,
          isMe: true,
        }
      : null;

    return {
      ok: true,
      boardId,
      period,
      entries,
      me,
      totalCount: d.totalCount ?? entries.length,
    };
  }
}
