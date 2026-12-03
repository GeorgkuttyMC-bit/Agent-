import fs from 'fs/promises';
import path from 'path';
import type { AspectRatio, LayoutVariant, StoryboardScene } from '../src/types/pipeline.ts';

function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function wrapLines(text: string, maxCharsPerLine: number, maxLines: number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (candidate.length <= maxCharsPerLine) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length === maxLines) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  if (lines.length === maxLines && words.join(' ').length > lines.join(' ').length) {
    const last = lines[maxLines - 1];
    lines[maxLines - 1] = last.length > 3 ? `${last.slice(0, last.length - 1)}…` : last;
  }
  return lines;
}

function sanitizeHexColor(color: string, fallback: string): string {
  const trimmed = (color || '').trim();
  return /^#[0-9a-fA-F]{6}$/.test(trimmed) ? trimmed : fallback;
}

export interface KeyframeSvgParams {
  scene: StoryboardScene;
  projectTitle: string;
  aspectRatio: AspectRatio;
  colorPalette: [string, string, string];
  layoutVariant: LayoutVariant;
}

export function buildSceneKeyframeSvg(params: KeyframeSvgParams): string {
  const { scene, projectTitle, aspectRatio, colorPalette, layoutVariant } = params;
  const width = aspectRatio === '16:9' ? 1280 : 720;
  const height = aspectRatio === '16:9' ? 720 : 1280;

  const bgPrimary = sanitizeHexColor(colorPalette[0], '#0D111A');
  const bgSecondary = sanitizeHexColor(colorPalette[1], '#172033');
  const accent = sanitizeHexColor(colorPalette[2], '#3B82F6');

  const safeProject = escapeXml(projectTitle.slice(0, 48));
  const safeTitleLines = wrapLines(scene.title, aspectRatio === '16:9' ? 28 : 20, 3);
  const safeDescLines = wrapLines(scene.visualDescription, aspectRatio === '16:9' ? 54 : 34, 3);
  const safeStatLabel = escapeXml((scene.keyStatLabel || 'Scene Focus').slice(0, 34));
  const safeStatValue = escapeXml((scene.keyStatValue || `0${scene.sceneNumber}`).slice(0, 22));
  const safeCaption = escapeXml((scene.onScreenCaption || scene.title).slice(0, 56));
  const sceneTag = `SCENE ${String(scene.sceneNumber).padStart(2, '0')}`;

  const cx = Math.round(width * (aspectRatio === '16:9' ? 0.77 : 0.5));
  const cy = Math.round(height * (aspectRatio === '16:9' ? 0.48 : 0.68));
  const rOuter = aspectRatio === '16:9' ? 210 : 190;

  let visualMotif = '';
  if (layoutVariant === 'metric-spotlight') {
    visualMotif = `
      <circle cx="${cx}" cy="${cy}" r="${rOuter}" fill="none" stroke="${accent}" stroke-opacity="0.22" stroke-width="1.5" />
      <circle cx="${cx}" cy="${cy}" r="${Math.round(rOuter * 0.72)}" fill="none" stroke="#FFFFFF" stroke-opacity="0.12" stroke-width="1" stroke-dasharray="6 8" />
      <circle cx="${cx}" cy="${cy}" r="${Math.round(rOuter * 0.45)}" fill="${accent}" fill-opacity="0.12" stroke="${accent}" stroke-opacity="0.55" stroke-width="2" />
      <text x="${cx}" y="${cy - 8}" text-anchor="middle" fill="#FFFFFF" font-family="Liberation Sans, sans-serif" font-size="${aspectRatio === '16:9' ? 44 : 40}" font-weight="700">${safeStatValue}</text>
      <text x="${cx}" y="${cy + 26}" text-anchor="middle" fill="#CBD5E1" font-family="Liberation Sans, sans-serif" font-size="16" letter-spacing="1.5">${safeStatLabel.toUpperCase()}</text>
    `;
  } else if (layoutVariant === 'timeline-frame') {
    const barBaseX = aspectRatio === '16:9' ? 760 : 96;
    const barBaseY = aspectRatio === '16:9' ? 500 : 980;
    const barWidths = [340, 280, 390, 240, 310];
    const bars = barWidths
      .map((bw, idx) => {
        const y = barBaseY - idx * 52;
        const active = idx === (scene.sceneNumber % barWidths.length);
        return `
          <rect x="${barBaseX}" y="${y}" width="${bw}" height="28" rx="6" fill="${active ? accent : '#FFFFFF'}" fill-opacity="${active ? '0.85' : '0.1'}" />
          <circle cx="${barBaseX - 24}" cy="${y + 14}" r="5" fill="${active ? accent : '#64748B'}" />
        `;
      })
      .join('');
    visualMotif = `
      <line x1="${barBaseX - 24}" y1="${barBaseY - 220}" x2="${barBaseX - 24}" y2="${barBaseY + 32}" stroke="#FFFFFF" stroke-opacity="0.14" stroke-width="1.5" />
      ${bars}
    `;
  } else if (layoutVariant === 'diagram-grid') {
    const startX = aspectRatio === '16:9' ? 740 : 100;
    const startY = aspectRatio === '16:9' ? 180 : 690;
    const cells: string[] = [];
    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 3; col++) {
        const x = startX + col * 144;
        const y = startY + row * 124;
        const highlight = (row + col + scene.sceneNumber) % 4 === 0;
        cells.push(
          `<rect x="${x}" y="${y}" width="124" height="104" rx="10" fill="${highlight ? accent : '#FFFFFF'}" fill-opacity="${highlight ? '0.24' : '0.05'}" stroke="${highlight ? accent : '#FFFFFF'}" stroke-opacity="${highlight ? '0.75' : '0.14'}" stroke-width="1.5" />`
        );
      }
    }
    visualMotif = cells.join('');
  } else {
    const cardX = aspectRatio === '16:9' ? 730 : 80;
    const cardY = aspectRatio === '16:9' ? 170 : 710;
    const cardW = aspectRatio === '16:9' ? 450 : 560;
    const cardH = aspectRatio === '16:9' ? 380 : 340;
    visualMotif = `
      <rect x="${cardX}" y="${cardY}" width="${cardW}" height="${cardH}" rx="16" fill="#FFFFFF" fill-opacity="0.04" stroke="#FFFFFF" stroke-opacity="0.15" stroke-width="1.5" />
      <path d="M ${cardX + 36} ${cardY + 260} Q ${cardX + 150} ${cardY + 120}, ${cardX + 260} ${cardY + 210} T ${cardX + cardW - 36} ${cardY + 140}" fill="none" stroke="${accent}" stroke-width="3.5" stroke-opacity="0.9" />
      <circle cx="${cardX + cardW - 36}" cy="${cardY + 140}" r="7" fill="${accent}" />
      <text x="${cardX + 36}" y="${cardY + 64}" fill="#94A3B8" font-family="Liberation Sans, sans-serif" font-size="14" letter-spacing="2">${safeStatLabel.toUpperCase()}</text>
      <text x="${cardX + 36}" y="${cardY + 116}" fill="#FFFFFF" font-family="Liberation Sans, sans-serif" font-size="38" font-weight="700">${safeStatValue}</text>
      <line x1="${cardX + 36}" y1="${cardY + cardH - 54}" x2="${cardX + cardW - 36}" y2="${cardY + cardH - 54}" stroke="#FFFFFF" stroke-opacity="0.1" />
      <text x="${cardX + 36}" y="${cardY + cardH - 26}" fill="#CBD5E1" font-family="Liberation Sans, sans-serif" font-size="15">${safeCaption}</text>
    `;
  }

  const titleStartY = aspectRatio === '16:9' ? 245 : 230;
  const titleFontSize = aspectRatio === '16:9' ? 48 : 44;
  const titleElements = safeTitleLines
    .map(
      (line, idx) =>
        `<text x="84" y="${titleStartY + idx * (titleFontSize + 10)}" fill="#F8FAFC" font-family="Liberation Sans, sans-serif" font-size="${titleFontSize}" font-weight="700">${escapeXml(line)}</text>`
    )
    .join('');

  const descStartY = titleStartY + safeTitleLines.length * (titleFontSize + 10) + 34;
  const descElements = safeDescLines
    .map(
      (line, idx) =>
        `<text x="84" y="${descStartY + idx * 28}" fill="#94A3B8" font-family="Liberation Sans, sans-serif" font-size="20">${escapeXml(line)}</text>`
    )
    .join('');

  const gridLines: string[] = [];
  for (let x = 160; x < width; x += 160) {
    gridLines.push(`<line x1="${x}" y1="0" x2="${x}" y2="${height}" stroke="#FFFFFF" stroke-opacity="0.035" stroke-width="1" />`);
  }
  for (let y = 160; y < height; y += 160) {
    gridLines.push(`<line x1="0" y1="${y}" x2="${width}" y2="${y}" stroke="#FFFFFF" stroke-opacity="0.035" stroke-width="1" />`);
  }

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
  <defs>
    <linearGradient id="bgGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="${bgPrimary}" />
      <stop offset="100%" stop-color="${bgSecondary}" />
    </linearGradient>
    <radialGradient id="glow" cx="75%" cy="35%" r="55%">
      <stop offset="0%" stop-color="${accent}" stop-opacity="0.24" />
      <stop offset="100%" stop-color="${accent}" stop-opacity="0" />
    </radialGradient>
  </defs>
  <rect width="${width}" height="${height}" fill="url(#bgGrad)" />
  <rect width="${width}" height="${height}" fill="url(#glow)" />
  ${gridLines.join('')}
  <rect x="44" y="44" width="${width - 88}" height="${height - 88}" rx="18" fill="none" stroke="#FFFFFF" stroke-opacity="0.1" stroke-width="1" />
  <text x="84" y="102" fill="${accent}" font-family="Liberation Sans, sans-serif" font-size="16" font-weight="700" letter-spacing="3">${sceneTag}</text>
  <text x="${width - 84}" y="102" text-anchor="end" fill="#64748B" font-family="Liberation Sans, sans-serif" font-size="15">${safeProject}</text>
  <line x1="84" y1="128" x2="${width - 84}" y2="128" stroke="#FFFFFF" stroke-opacity="0.09" stroke-width="1" />
  ${titleElements}
  ${descElements}
  ${visualMotif}
  <line x1="84" y1="${height - 96}" x2="${width - 84}" y2="${height - 96}" stroke="#FFFFFF" stroke-opacity="0.08" stroke-width="1" />
  <text x="84" y="${height - 64}" fill="#64748B" font-family="Liberation Sans, sans-serif" font-size="14">${escapeXml(scene.cameraDirection.slice(0, 72))}</text>
</svg>`;
}

export interface KeyframeRenderParams extends KeyframeSvgParams {
  outputPath: string;
}

export async function renderSceneKeyframePng(params: KeyframeRenderParams): Promise<void> {
  const width = params.aspectRatio === '16:9' ? 1280 : 720;
  const svg = buildSceneKeyframeSvg(params);
  const { Resvg } = await import('@resvg/resvg-js');
  const resvg = new Resvg(svg, {
    fitTo: { mode: 'width', value: width },
    font: {
      loadSystemFonts: true,
      defaultFontFamily: 'Liberation Sans',
    },
  });
  const rendered = resvg.render();
  const pngBuffer = rendered.asPng();
  await fs.mkdir(path.dirname(params.outputPath), { recursive: true });
  await fs.writeFile(params.outputPath, pngBuffer);
}
