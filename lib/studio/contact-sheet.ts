import type { StudioAsset } from './plan';

export interface ContactSheet {
  mimeType: 'image/jpeg';
  data: string;
  indices: number[];
}

/**
 * Send at most 1 JPEG for every 6 imported images instead of N full images.
 * Six numbered thumbnails are arranged at 390x220 pixels each (3x2 grid).
 * The sheet is only for COARSE creative matching; detailed state changes may
 * still require viewing the source image or a separately editable layer.
 */
export async function makeContactSheets(
  assets: StudioAsset[],
  onProgress?: (message: string) => void,
): Promise<ContactSheet[]> {
  const sheets: ContactSheet[] = [];
  const perSheet = 6;
  for (let offset = 0; offset < assets.length; offset += perSheet) {
    const batch = assets.slice(offset, offset + perSheet);
    const canvas = document.createElement('canvas');
    const width = 390, height = 220;
    canvas.width = 3 * width;
    canvas.height = 2 * height;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('Browser canvas is unavailable.');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    for (let i = 0; i < batch.length; i++) {
      const asset = batch[i];
      const image = new Image();
      image.src = asset.url;
      try { await image.decode(); }
      catch { throw new Error('Image ' + (offset + i + 1) + ' (' + asset.name + ') could not be decoded. Remove and re-upload it.'); }

      const col = i % 3, row = Math.floor(i / 3);
      const x = col * width, y = row * height;
      const safeScale = Math.min(width / image.naturalWidth, (height - 26) / image.naturalHeight);
      const drawW = image.naturalWidth * safeScale, drawH = image.naturalHeight * safeScale;
      ctx.fillStyle = '#f7f7f7';
      ctx.fillRect(x, y, width, height);
      ctx.drawImage(image, x + (width - drawW) / 2, y + (height - 26 - drawH) / 2, drawW, drawH);
      ctx.fillStyle = '#121212';
      ctx.fillRect(x, y + height - 26, width, 26);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 15px sans-serif';
      ctx.fillText('ASSET ' + (offset + i) + ': ' + asset.name.slice(0, 31), x + 7, y + height - 8);
      onProgress?.('Preparing contact sheet: ' + (offset + i + 1) + '/' + assets.length + ' images');
    }
    sheets.push({
      mimeType: 'image/jpeg',
      data: canvas.toDataURL('image/jpeg', 0.67).split(',')[1],
      indices: batch.map((_, i) => offset + i),
    });
  }
  return sheets;
}
