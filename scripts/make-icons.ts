/**
 * Renders the Home Screen icons (public/icons/) from the app's mark: the favicon's barbell,
 * drawn on the app background. Run once, commit the PNGs:  node scripts/make-icons.ts
 *
 * The background is full-bleed and the mark stays inside the middle 60%, so one drawing works
 * for iOS (which rounds the corners itself) and for Android's "maskable" crop.
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';

const OUT = 'public/icons';
const COLORS = { bg: '#0f1113', bar: '#ff6a3d', plate: '#f2f0eb' } as const;

/** The favicon's geometry (a 32-unit square), scaled into the icon's safe zone. */
function markSvg(size: number): string {
  const safe = size * 0.6;
  const unit = safe / 22; // the mark is 22 units wide (x 5..27 of the favicon)
  const left = (size - safe) / 2;
  const top = (size - 14 * unit) / 2; // and 14 units tall (y 9..23)
  const x = (u: number) => left + (u - 5) * unit;
  const y = (u: number) => top + (u - 9) * unit;
  const rect = (ux: number, uy: number, w: number, h: number, fill: string) =>
    `<rect x="${x(ux)}" y="${y(uy)}" width="${w * unit}" height="${h * unit}" rx="${unit}" fill="${fill}"/>`;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">`,
    `<rect width="${size}" height="${size}" fill="${COLORS.bg}"/>`,
    rect(5, 13, 22, 6, COLORS.bar),
    rect(7, 9, 4, 14, COLORS.plate),
    rect(21, 9, 4, 14, COLORS.plate),
    '</svg>',
  ].join('');
}

const ICONS = [
  { file: 'icon-180.png', size: 180 }, // apple-touch-icon
  { file: 'icon-192.png', size: 192 },
  { file: 'icon-512.png', size: 512 },
] as const;

mkdirSync(OUT, { recursive: true });
for (const icon of ICONS) {
  await sharp(Buffer.from(markSvg(icon.size))).png({ compressionLevel: 9 }).toFile(join(OUT, icon.file));
  console.info(`wrote ${join(OUT, icon.file)}`);
}
