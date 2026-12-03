import fs from 'fs/promises';
import path from 'path';
import { buildSceneKeyframeSvg, type KeyframeSvgParams } from './svgBuilder.js';

export { buildSceneKeyframeSvg, type KeyframeSvgParams };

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
