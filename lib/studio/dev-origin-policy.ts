/**
 * Next.js allowedDevOrigins entries for private IPv4 LAN addresses.
 *
 * The dev server may be opened through a DHCP-assigned address that changes
 * between restarts. Wildcards cover only RFC1918 address blocks, rather than
 * allowing arbitrary public origins. Next.js applies this allowlist only to
 * development resources such as /_next/hmr.
 */
export const PRIVATE_LAN_DEV_ORIGINS = [
  '10.*.*.*',
  ...Array.from({ length: 16 }, (_, index) => '172.' + (16 + index) + '.*.*'),
  '192.168.*.*',
] as const;
