import fs from 'fs/promises';
import path from 'path';
import type { AspectRatio } from '../src/types/pipeline.js';
import {
  buildCharacter3dSceneSvg,
  buildCinematicPosterSvg,
  buildSceneKeyframeSvg,
  sanitizeCharacterScene,
  type KeyframeSvgParams,
} from './svgBuilder.js';

export { buildSceneKeyframeSvg, sanitizeCharacterScene, type KeyframeSvgParams };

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

export async function renderCharacter3dCelFrames(params: {
  frameDir: string;
  frameCount?: number;
  keyframeParams: KeyframeSvgParams;
}): Promise<number> {
  const { frameDir, frameCount = 16, keyframeParams } = params;
  const width = keyframeParams.aspectRatio === '16:9' ? 1280 : 720;
  const { Resvg } = await import('@resvg/resvg-js');
  await fs.mkdir(frameDir, { recursive: true });

  for (let i = 0; i < frameCount; i++) {
    const phase = i / frameCount;
    const svg = buildCharacter3dSceneSvg({ ...keyframeParams, animPhase: phase });
    const resvg = new Resvg(svg, {
      fitTo: { mode: 'width', value: width },
      font: {
        loadSystemFonts: true,
        defaultFontFamily: 'Liberation Sans',
      },
    });
    const pngBuffer = resvg.render().asPng();
    const frameFile = path.join(frameDir, `frame_${String(i).padStart(3, '0')}.png`);
    await fs.writeFile(frameFile, pngBuffer);
  }
  return frameCount;
}

export interface PosterRenderParams {
  projectTitle: string;
  thesis: string;
  visualTone: string;
  sceneCount: number;
  languageLabel: string;
  aspectRatio: AspectRatio;
  colorPalette: [string, string, string];
  outputPath: string;
}

export async function renderCinematicPosterPng(params: PosterRenderParams): Promise<void> {
  const width = params.aspectRatio === '16:9' ? 1280 : 720;
  const svg = buildCinematicPosterSvg(params);
  const { Resvg } = await import('@resvg/resvg-js');
  const resvg = new Resvg(svg, {
    fitTo: { mode: 'width', value: width },
    font: {
      loadSystemFonts: true,
      defaultFontFamily: 'Liberation Sans',
    },
  });
  const rendered = resvg.render();
  await fs.mkdir(path.dirname(params.outputPath), { recursive: true });
  await fs.writeFile(params.outputPath, rendered.asPng());
}
