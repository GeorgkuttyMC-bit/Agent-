import type { Express } from 'express';
import path from 'path';
import type { VideoLanguage } from '../src/types/pipeline.js';

export function sanitizeVideoLanguage(raw: unknown): VideoLanguage {
  if (raw === 'ml' || raw === 'de' || raw === 'en') return raw;
  return 'en';
}

export function sanitizeExternalUrls(rawUrls: string[]): string[] {
  const valid: string[] = [];
  for (const raw of rawUrls) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch {
      throw new Error(`Invalid URL format: "${trimmed}"`);
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error(`Only HTTP/HTTPS URLs are supported: "${trimmed}"`);
    }
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '0.0.0.0' ||
      host.startsWith('169.254.') ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
      host.endsWith('.local') ||
      host.endsWith('.internal')
    ) {
      throw new Error(`Private or local network URLs are not allowed: "${trimmed}"`);
    }
    valid.push(parsed.toString());
  }
  return valid.slice(0, 8);
}

export function parseUrlsField(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.map(String);
  if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.map(String) : raw.split(/[\n,]+/);
    } catch {
      return raw.split(/[\n,]+/);
    }
  }
  return [];
}

export function sanitizePresenterStyle(
  raw: unknown
): import('../src/types/pipeline.js').PresenterAnimationStyle {
  return raw === '2d-illustrated' ? '2d-illustrated' : '3d-stylized';
}

const VALID_COSTUME_PRESETS = new Set<import('../src/types/pipeline.js').PresenterCostumePreset>([
  'exact-photo',
  'executive-suit',
  'casual-shirt',
  'hoodie-creator',
  'lab-coat',
  'traditional-kasavu',
  'academic-robe',
  'explorer-jacket',
]);

export function sanitizePresenterCostume(
  raw: unknown
): import('../src/types/pipeline.js').PresenterCostumePreset {
  if (typeof raw === 'string' && VALID_COSTUME_PRESETS.has(raw as import('../src/types/pipeline.js').PresenterCostumePreset)) {
    return raw as import('../src/types/pipeline.js').PresenterCostumePreset;
  }
  return 'exact-photo';
}

export function validatePdfUpload(file: Express.Multer.File | undefined): {
  pdfBuffer?: Buffer;
  pdfName?: string;
} {
  if (!file) return {};
  if (file.mimetype !== 'application/pdf' && !file.originalname.toLowerCase().endsWith('.pdf')) {
    throw new Error('Only PDF documents are supported for file upload.');
  }
  if (file.buffer.subarray(0, 5).toString('ascii') !== '%PDF-') {
    throw new Error('Uploaded file is not a valid PDF document.');
  }
  return {
    pdfBuffer: file.buffer,
    pdfName: path.basename(file.originalname).slice(0, 120),
  };
}

export function validatePersonImageUpload(file: Express.Multer.File | undefined): {
  imageBuffer?: Buffer;
  imageMimeType?: 'image/jpeg' | 'image/png' | 'image/webp';
  imageName?: string;
} {
  if (!file) return {};
  if (file.size > 8 * 1024 * 1024) {
    throw new Error('Person photo must be 8 MB or smaller.');
  }

  const buf = file.buffer;
  const isPng =
    buf.length > 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47;
  const isJpeg =
    buf.length > 3 &&
    buf[0] === 0xff &&
    buf[1] === 0xd8 &&
    buf[2] === 0xff;
  const isWebp =
    buf.length > 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP';

  let imageMimeType: 'image/jpeg' | 'image/png' | 'image/webp' | null = null;
  if (isPng) imageMimeType = 'image/png';
  else if (isJpeg) imageMimeType = 'image/jpeg';
  else if (isWebp) imageMimeType = 'image/webp';

  if (!imageMimeType) {
    throw new Error('Person attachment must be a valid JPEG, PNG, or WebP image.');
  }

  return {
    imageBuffer: buf,
    imageMimeType,
    imageName: path.basename(file.originalname).slice(0, 120),
  };
}

