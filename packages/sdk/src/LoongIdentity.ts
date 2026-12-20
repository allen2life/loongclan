/**
 * 龙族三维口令身份识别模块 (LoongIdentity · SPEC_IDENTITY v1.2)
 *
 * 铁律规范：
 * 1. 统一标准 UTF-8 字节流 + 纯 TypeScript 同步 SHA-256 (NIST FIPS 180-4)，零外部依赖；
 * 2. UserHash  = hex(SHA-256(UTF-8(kouling + ":id")))   —— 64 位公开标识；
 * 3. SyncToken = hex(SHA-256(UTF-8(kouling + ":auth"))) —— 64 位私密鉴权密文；
 * 4. 明文口令绝不离机、绝不落盘 localStorage（仅持久化 StoredIdentityMeta）。
 */
import type { DerivedIdentity, StoredIdentityMeta } from './types.js';

const K = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function rotr(x: number, n: number): number {
  return (x >>> n) | (x << (32 - n));
}

export function sha256Hex(message: string): string {
  const bytes = new TextEncoder().encode(message);
  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const buf = new Uint8Array(paddedLen);
  buf.set(bytes);
  buf[bytes.length] = 0x80;

  const view = new DataView(buf.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  const H = new Uint32Array([
    0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
    0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
  ]);
  const w = new Uint32Array(64);

  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let [a, b, c, d, e, f, g, h] = H;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    H[0] = (H[0] + a) >>> 0;
    H[1] = (H[1] + b) >>> 0;
    H[2] = (H[2] + c) >>> 0;
    H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0;
    H[5] = (H[5] + f) >>> 0;
    H[6] = (H[6] + g) >>> 0;
    H[7] = (H[7] + h) >>> 0;
  }

  return Array.from(H, (v) => v.toString(16).padStart(8, '0')).join('');
}

export class LoongIdentity {
  static cleanPart(raw: string): string {
    return [...raw.replace(/[.。·\s]/g, '')].slice(0, 8).join('');
  }

  static cleanInput(input: string): string {
    if (!input || typeof input !== 'string') return '';
    return input.trim().replace(/[。·]/g, '.');
  }

  static isValidPart(part: string): boolean {
    if (typeof part !== 'string') return false;
    const trimmed = part.trim();
    const chars = [...trimmed];
    return chars.length >= 1 && chars.length <= 8 && !trimmed.includes('.');
  }

  static isValidParts(parts: [string, string, string]): boolean {
    return parts.every((p) => LoongIdentity.isValidPart(p));
  }

  static isValid(kouling: string): boolean {
    if (!kouling || typeof kouling !== 'string') return false;
    const parts = kouling.split('.');
    return parts.length === 3 && parts.every((p) => LoongIdentity.isValidPart(p));
  }

  static joinParts(parts: [string, string, string]): string {
    return parts.map((p) => LoongIdentity.cleanPart(p)).join('.');
  }

  static splitParts(raw: string): [string, string, string] | null {
    const normalized = LoongIdentity.cleanInput(raw);
    if (normalized.includes('.')) {
      const segs = normalized.split('.').map((s) => s.trim()).filter(Boolean);
      if (segs.length >= 3) {
        return [
          LoongIdentity.cleanPart(segs[0]),
          LoongIdentity.cleanPart(segs[1]),
          LoongIdentity.cleanPart(segs[2]),
        ];
      }
    }
    const chars = [...normalized.replace(/\s+/g, '')];
    if (chars.length >= 3 && chars.length <= 24) {
      const size = Math.ceil(chars.length / 3);
      return [
        chars.slice(0, size).join(''),
        chars.slice(size, size * 2).join(''),
        chars.slice(size * 2, size * 3).join(''),
      ];
    }
    return null;
  }

  static deriveUserHash(kouling: string): string {
    if (!LoongIdentity.isValid(kouling)) {
      throw new Error('kouling_format');
    }
    return sha256Hex(`${kouling}:id`);
  }

  static deriveSyncToken(kouling: string): string {
    if (!LoongIdentity.isValid(kouling)) {
      throw new Error('kouling_format');
    }
    return sha256Hex(`${kouling}:auth`);
  }

  /** 从三段输入直接派生完整无明文身份凭据（推荐主入口） */
  static derive(parts: [string, string, string], nickname?: string): DerivedIdentity {
    const cleaned = parts.map((p) => LoongIdentity.cleanPart(p)) as [string, string, string];
    if (!LoongIdentity.isValidParts(cleaned)) {
      throw new Error('kouling_format');
    }
    const full = LoongIdentity.joinParts(cleaned);
    return {
      nickname: (nickname || cleaned[0] || 'Guest').trim().slice(0, 30) || 'Guest',
      userHash: sha256Hex(`${full}:id`),
      syncToken: sha256Hex(`${full}:auth`),
    };
  }

  /** 生成随机高熵三维口令（默认 2 段 4 位安全字母数字，供用户抄写后立刻销毁明文） */
  static generateRandom(prefix = 'lg'): string {
    const alphabet = 'abcdefghijkmnpqrstuvwxyz23456789';
    const chunk = (len: number) => {
      const bytes = new Uint8Array(len);
      if (typeof crypto !== 'undefined' && crypto.getRandomValues) {
        crypto.getRandomValues(bytes);
      } else {
        for (let i = 0; i < len; i++) bytes[i] = Math.floor(Math.random() * 256);
      }
      return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
    };
    const safePrefix = LoongIdentity.cleanPart(prefix) || 'lg';
    return `${safePrefix}.${chunk(4)}.${chunk(4)}`;
  }

  static maskKouling(kouling: string, mode: 'center' | 'tail-mask' = 'center'): string {
    if (!LoongIdentity.isValid(kouling)) return '***.***.***';
    const parts = kouling.split('.');
    return mode === 'tail-mask' ? `${parts[0]}.***.***` : `${parts[0]}.***.${parts[2]}`;
  }

  static maskHash(hex: string): string {
    if (!hex || hex.length < 12) return hex;
    return `${hex.slice(0, 8)}…${hex.slice(-6)}`;
  }
}

/**
 * 本地无明文身份存储助手（严格不存储明文口令）
 */
export function loadStoredIdentity(storageKey: string): StoredIdentityMeta | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<StoredIdentityMeta>;
    if (
      typeof parsed.userHash !== 'string' ||
      !/^[0-9a-fA-F]{64}$/.test(parsed.userHash) ||
      typeof parsed.syncToken !== 'string' ||
      !/^[0-9a-fA-F]{64}$/.test(parsed.syncToken)
    ) {
      return null;
    }
    return {
      nickname: (parsed.nickname || 'Guest').slice(0, 30),
      userHash: parsed.userHash.toLowerCase(),
      syncToken: parsed.syncToken.toLowerCase(),
      cloudVersion: Number(parsed.cloudVersion) || 0,
      lastSyncedAt: typeof parsed.lastSyncedAt === 'string' ? parsed.lastSyncedAt : null,
    };
  } catch {
    return null;
  }
}

export function saveStoredIdentity(storageKey: string, meta: StoredIdentityMeta | null): void {
  if (typeof localStorage === 'undefined') return;
  try {
    if (!meta) {
      localStorage.removeItem(storageKey);
      return;
    }
    const safe: StoredIdentityMeta = {
      nickname: (meta.nickname || 'Guest').slice(0, 30),
      userHash: meta.userHash.toLowerCase(),
      syncToken: meta.syncToken.toLowerCase(),
      cloudVersion: Number(meta.cloudVersion) || 0,
      lastSyncedAt: meta.lastSyncedAt ?? null,
    };
    localStorage.setItem(storageKey, JSON.stringify(safe));
  } catch {
    // 忽略隐私模式或配额异常
  }
}
