import type { NextRequest } from 'next/server';

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);

function isPrivateIpv4(hostname: string): boolean {
  const parts = hostname.split('.');
  if (parts.length !== 4 || parts.some(part => !/^\\d{1,3}$/.test(part))) return false;
  const octets = parts.map(Number);
  if (octets.some(value => value < 0 || value > 255)) return false;
  const [first, second] = octets;
  return first === 10 ||
    (first === 172 && second >= 16 && second <= 31) ||
    (first === 192 && second === 168);
}

/**
 * Local Studio APIs are loopback-only by default.
 *
 * A self-hosted user may deliberately opt into private IPv4 LAN access by
 * setting ABEKYO_ALLOW_LAN_ACCESS=true. Even then, browser requests must be
 * same-origin; public IPs, hostnames, cross-site requests, and same-site
 * sibling origins remain rejected.
 *
 * LAN mode exposes unauthenticated local APIs to devices that can reach the
 * private network address, so enable it only on a trusted network.
 */
export function isLocalStudioRequest(request: NextRequest): boolean {
  const hostname = request.nextUrl.hostname.toLowerCase();
  if (LOOPBACK_HOSTS.has(hostname)) return true;

  if (process.env.ABEKYO_ALLOW_LAN_ACCESS !== 'true' || !isPrivateIpv4(hostname)) {
    return false;
  }

  if (request.headers.get('sec-fetch-site') !== 'same-origin') return false;

  const origin = request.headers.get('origin');
  if (origin) {
    try {
      if (new URL(origin).origin !== request.nextUrl.origin) return false;
    } catch {
      return false;
    }
  }

  return true;
}
