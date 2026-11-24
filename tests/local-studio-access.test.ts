import { afterEach, describe, expect, it } from 'vitest';
import { NextRequest } from 'next/server';
import { isLocalStudioRequest } from '@/lib/studio/local-access';

const originalLanSetting = process.env.ABEKYO_ALLOW_LAN_ACCESS;

afterEach(() => {
  if (originalLanSetting === undefined) delete process.env.ABEKYO_ALLOW_LAN_ACCESS;
  else process.env.ABEKYO_ALLOW_LAN_ACCESS = originalLanSetting;
});

describe('local Studio API access policy', () => {
  it('always permits loopback requests without browser metadata', () => {
    delete process.env.ABEKYO_ALLOW_LAN_ACCESS;
    expect(isLocalStudioRequest(new NextRequest('http://localhost:3000/api/test'))).toBe(true);
    expect(isLocalStudioRequest(new NextRequest('http://127.0.0.1:3000/api/test'))).toBe(true);
  });

  it('rejects private LAN addresses unless LAN access is explicitly enabled', () => {
    delete process.env.ABEKYO_ALLOW_LAN_ACCESS;
    const request = new NextRequest('http://192.168.100.42:3000/api/test', {
      headers: { 'sec-fetch-site': 'same-origin' },
    });
    expect(isLocalStudioRequest(request)).toBe(false);
  });

  it('permits same-origin private IPv4 LAN requests only after opt-in, including a changed DHCP address', () => {
    process.env.ABEKYO_ALLOW_LAN_ACCESS = 'true';
    for (const address of ['192.168.100.42', '192.168.100.107']) {
      const request = new NextRequest('http://' + address + ':3000/api/test', {
        headers: {
          'sec-fetch-site': 'same-origin',
          origin: 'http://' + address + ':3000',
        },
      });
      expect(isLocalStudioRequest(request)).toBe(true);
    }
  });

  it('rejects cross-site, same-site sibling-origin, and mismatched-origin requests', () => {
    process.env.ABEKYO_ALLOW_LAN_ACCESS = 'true';
    for (const fetchSite of ['cross-site', 'same-site', 'none']) {
      expect(isLocalStudioRequest(new NextRequest('http://192.168.100.42:3000/api/test', {
        headers: { 'sec-fetch-site': fetchSite },
      }))).toBe(false);
    }
    expect(isLocalStudioRequest(new NextRequest('http://192.168.100.42:3000/api/test', {
      headers: {
        'sec-fetch-site': 'same-origin',
        origin: 'http://192.168.100.99:3000',
      },
    }))).toBe(false);
  });

  it('never permits public IP addresses or DNS hostnames through LAN mode', () => {
    process.env.ABEKYO_ALLOW_LAN_ACCESS = 'true';
    const headers = { 'sec-fetch-site': 'same-origin' };
    expect(isLocalStudioRequest(new NextRequest('https://8.8.8.8/api/test', { headers }))).toBe(false);
    expect(isLocalStudioRequest(new NextRequest('http://studio.local/api/test', { headers }))).toBe(false);
  });
});
