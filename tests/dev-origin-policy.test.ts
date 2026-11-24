import { describe, expect, it } from 'vitest';
import { PRIVATE_LAN_DEV_ORIGINS } from '@/lib/studio/dev-origin-policy';

describe('private LAN development origins', () => {
  it('allows changing DHCP addresses in the 192.168 private range', () => {
    expect(PRIVATE_LAN_DEV_ORIGINS).toContain('192.168.*.*');
    expect(PRIVATE_LAN_DEV_ORIGINS).toContain('10.*.*.*');
    expect(PRIVATE_LAN_DEV_ORIGINS).toHaveLength(18);
  });

  it('covers every RFC1918 172.16 through 172.31 subnet', () => {
    for (let secondOctet = 16; secondOctet <= 31; secondOctet += 1) {
      expect(PRIVATE_LAN_DEV_ORIGINS).toContain('172.' + secondOctet + '.*.*');
    }
  });

  it('does not allow every host or public IPv4 ranges', () => {
    expect(PRIVATE_LAN_DEV_ORIGINS).not.toContain('*.*.*.*');
    expect(PRIVATE_LAN_DEV_ORIGINS).not.toContain('8.8.8.8');
    expect(PRIVATE_LAN_DEV_ORIGINS).not.toContain('192.168.100.42');
  });
});
