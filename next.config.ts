import type { NextConfig } from "next";
import path from "node:path";
import createNextIntlPlugin from 'next-intl/plugin';
import { PRIVATE_LAN_DEV_ORIGINS } from './lib/studio/dev-origin-policy';

const withNextIntl = createNextIntlPlugin('./i18n/request.ts');

const nextConfig: NextConfig = {
  // Permit development resources from private LAN IPv4 hosts so the app
  // keeps working when the router changes this PC's DHCP address. Patterns
  // are limited to RFC1918 ranges; Next.js applies this only in dev mode.
  allowedDevOrigins: [...PRIVATE_LAN_DEV_ORIGINS],
  experimental: {
    // Because proxy.ts matches /api/upload, Next clones the request body
    // through a size-capped stream. The default cap is 10MB and overflow is
    // *truncated*, not rejected — so without this the route's own 100MB limit
    // was unreachable and large uploads arrived as an unparseable multipart
    // body. Keep in sync with MAX_FILE_SIZE in app/api/upload/route.ts.
    proxyClientMaxBodySize: 100 * 1024 * 1024,
  },
  serverExternalPackages: [
    '@remotion/bundler',
    '@remotion/renderer',
  ],
  transpilePackages: ['@remotion/player'],
  webpack: (config, { isServer }) => {
    if (!isServer) {
      config.resolve.fallback = {
        ...config.resolve.fallback,
        fs: false,
        path: false,
        crypto: false,
      };
    } else {
      config.externals = config.externals || [];
      if (Array.isArray(config.externals)) {
        config.externals.push({
          '@remotion/bundler': 'commonjs @remotion/bundler',
          '@remotion/renderer': 'commonjs @remotion/renderer',
        });
      }
    }
    return config;
  },
  turbopack: {
    // Anchor Turbopack to this project directory. Without this, Turbopack
    // can climb to a higher directory if it finds another lockfile there
    // (e.g. ~/package-lock.json), which then triggers permission errors when
    // it tries to traverse the user's home directory.
    root: path.resolve(__dirname),
  },
};

export default withNextIntl(nextConfig);
