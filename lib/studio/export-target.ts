import path from 'node:path';
import { PROJECT_ROOT, safeProjectSlug } from './project-fs';
import type { VideoResolution } from '@/src/types';

/** A Studio export can write only into its existing project's exports directory. */
export function studioExportTarget(slugInput: string, resolution: VideoResolution) {
  const slug = safeProjectSlug(slugInput);
  if (!['240p','360p','480p','720p','1080p'].includes(resolution)) throw new Error('Unsupported Studio export resolution.');
  const filename = 'final_' + slug + '_' + resolution + '.mp4';
  return {
    slug, filename,
    directory: path.join(PROJECT_ROOT, slug, 'exports'),
    file: path.join(PROJECT_ROOT, slug, 'exports', filename),
    url: '/projects/' + slug + '/exports/' + filename,
  };
}
export interface StudioExportRecord {
  url: string;
  filename: string;
  resolution: VideoResolution;
  timestamp: string;
}
export function studioExportRecord(slug: string, resolution: VideoResolution, timestamp: string): StudioExportRecord {
  const target = studioExportTarget(slug,resolution);
  return {url:target.url,filename:target.filename,resolution,timestamp};
}
