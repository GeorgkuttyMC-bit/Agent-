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
