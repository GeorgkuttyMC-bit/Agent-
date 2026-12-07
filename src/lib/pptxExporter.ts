import JSZip from 'jszip';
import PptxGenJS from 'pptxgenjs';
import type {
  PresentationAspectRatio,
  PresentationDeck,
  PresentationSlide,
  PresentationThemeId,
  SlideElementAnimKind,
  SlideTransitionKind,
} from '../types/pipeline';

export interface PresentationThemeTokens {
  id: PresentationThemeId;
  name: string;
  bgHex: string;
  surfaceHex: string;
  accentHex: string;
  secondaryAccentHex: string;
  titleHex: string;
  bodyHex: string;
  mutedHex: string;
  borderHex: string;
  isLight: boolean;
}

export const PRESENTATION_THEMES: Record<PresentationThemeId, PresentationThemeTokens> = {
  'obsidian-gold': {
    id: 'obsidian-gold',
    name: 'Obsidian Gold',
    bgHex: '0B0E14',
    surfaceHex: '151B26',
    accentHex: 'F59E0B',
    secondaryAccentHex: 'FBBF24',
    titleHex: 'F8FAFC',
    bodyHex: 'E2E8F0',
    mutedHex: '94A3B8',
    borderHex: '283244',
    isLight: false,
  },
  'editorial-ivory': {
    id: 'editorial-ivory',
    name: 'Editorial Ivory',
    bgHex: 'F5F1E8',
    surfaceHex: 'EAE2D0',
    accentHex: 'B45309',
    secondaryAccentHex: 'D97706',
    titleHex: '1C1917',
    bodyHex: '292524',
    mutedHex: '78716C',
    borderHex: 'D6CCB8',
    isLight: true,
  },
  'cobalt-kinetic': {
    id: 'cobalt-kinetic',
    name: 'Cobalt Kinetic',
    bgHex: '091224',
    surfaceHex: '11224D',
    accentHex: '38BDF8',
    secondaryAccentHex: '818CF8',
    titleHex: 'F8FAFC',
    bodyHex: 'DBEAFE',
    mutedHex: '93C5FD',
    borderHex: '1E3A8A',
    isLight: false,
  },
  'emerald-atlas': {
    id: 'emerald-atlas',
    name: 'Emerald Atlas',
    bgHex: '071713',
    surfaceHex: '0F2C22',
    accentHex: '10B981',
    secondaryAccentHex: '34D399',
    titleHex: 'F0FDF4',
    bodyHex: 'D1FAE5',
    mutedHex: '6EE7B7',
    borderHex: '164E3B',
    isLight: false,
  },
  'crimson-editorial': {
    id: 'crimson-editorial',
    name: 'Crimson Editorial',
    bgHex: '150A0E',
    surfaceHex: '29131B',
    accentHex: 'F43F5E',
    secondaryAccentHex: 'FB7185',
    titleHex: 'FFF1F2',
    bodyHex: 'FFE4E6',
    mutedHex: 'FDA4AF',
    borderHex: '4C1D2B',
    isLight: false,
  },
};

/**
 * Converts SVG data URLs (which desktop PowerPoint does not always render inline)
 * or remote images into clean PNG/JPEG data URLs via offscreen HTML Canvas.
 */
async function ensurePptxRasterImage(src?: string): Promise<string | null> {
  if (!src || !src.trim()) return null;
  if (/^data:image\/(png|jpeg|jpg|webp);base64,/i.test(src)) {
    if (!src.startsWith('data:image/webp')) {
      return src;
    }
  }
  if (typeof document === 'undefined' || typeof Image === 'undefined') {
    return /^data:image\/(png|jpeg|jpg);base64,/i.test(src) ? src : null;
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timer = window.setTimeout(() => resolve(null), 5000);
    img.onload = () => {
      window.clearTimeout(timer);
      try {
        const w = img.naturalWidth || 1280;
        const h = img.naturalHeight || 720;
        const canvas = document.createElement('canvas');
        canvas.width = Math.min(1280, Math.max(640, w));
        canvas.height = Math.round((canvas.width / Math.max(1, w)) * Math.max(1, h));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/png'));
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };
    img.src = src;
  });
}

function buildOoxmlTransitionXml(transition: SlideTransitionKind): string {
  switch (transition) {
    case 'kinetic-push':
      return '<p:transition spd="med" advClick="1"><p:push dir="l"/></p:transition>';
    case 'curtain-wipe':
      return '<p:transition spd="med" advClick="1"><p:wipe dir="l"/></p:transition>';
    case 'zoom-reveal':
      return '<p:transition spd="med" advClick="1"><p:zoom dir="out"/></p:transition>';
    case 'split-unveil':
      return '<p:transition spd="med" advClick="1"><p:split orient="vert" dir="out"/></p:transition>';
    case 'morph-fade':
    default:
      return '<p:transition spd="med" advClick="1"><p:fade thruBlk="0"/></p:transition>';
  }
}

function buildOoxmlTimingXml(shapeIds: number[], animKind: SlideElementAnimKind): string {
  if (shapeIds.length === 0) return '';
  const targetIds = shapeIds.slice(0, 12);
  let nextId = 3;

  const animEffectFilter =
    animKind === 'slide-cascade'
      ? 'wipe(right)'
      : animKind === 'scale-pop'
        ? 'zoom(in)'
        : animKind === 'parallax-drift'
          ? 'wipe(up)'
          : 'fade';
  const presetId = animKind === 'scale-pop' ? '23' : animKind === 'slide-cascade' ? '22' : '10';

  const parNodes = targetIds
    .map((spid, idx) => {
      const outerParId = nextId++;
      const innerParId = nextId++;
      const setId = nextId++;
      const animId = nextId++;
      const delayMs = idx * 180;

      return `<p:par>
        <p:cTn id="${outerParId}" fill="hold">
          <p:stCondLst><p:cond delay="${delayMs}"/></p:stCondLst>
          <p:childTnLst>
            <p:par>
              <p:cTn id="${innerParId}" presetID="${presetId}" presetClass="entr" presetSubtype="0" fill="hold" nodeType="withEffect">
                <p:stCondLst><p:cond delay="0"/></p:stCondLst>
                <p:childTnLst>
                  <p:set>
                    <p:cBhvr>
                      <p:cTn id="${setId}" dur="1" fill="hold">
                        <p:stCondLst><p:cond delay="0"/></p:stCondLst>
                      </p:cTn>
                      <p:tgtEl><p:spTgt spid="${spid}"/></p:tgtEl>
                      <p:attrNameLst><p:attrName>style.visibility</p:attrName></p:attrNameLst>
                    </p:cBhvr>
                    <p:to><p:strVal val="visible"/></p:to>
                  </p:set>
                  <p:animEffect transition="in" filter="${animEffectFilter}">
                    <p:cBhvr>
                      <p:cTn id="${animId}" dur="480"/>
                      <p:tgtEl><p:spTgt spid="${spid}"/></p:tgtEl>
                    </p:cBhvr>
                  </p:animEffect>
                </p:childTnLst>
              </p:cTn>
            </p:par>
          </p:childTnLst>
        </p:cTn>
      </p:par>`;
    })
    .join('');

  const bldP = targetIds
    .map((spid) => `<p:bldP spid="${spid}" grpId="0"/>`)
    .join('');

  return `<p:timing>
    <p:tnLst>
      <p:par>
        <p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot">
          <p:childTnLst>
            <p:seq concurrent="1" nextAc="seek">
              <p:cTn id="2" dur="indefinite" nodeType="mainSeq">
                <p:childTnLst>
                  <p:par>
                    <p:cTn id="${nextId++}" fill="hold">
                      <p:stCondLst><p:cond delay="0"/></p:stCondLst>
                      <p:childTnLst>${parNodes}</p:childTnLst>
                    </p:cTn>
                  </p:par>
                </p:childTnLst>
              </p:cTn>
              <p:prevCondLst><p:cond evt="onPrev" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:prevCondLst>
              <p:nextCondLst><p:cond evt="onNext" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:nextCondLst>
            </p:seq>
          </p:childTnLst>
        </p:cTn>
      </p:par>
    </p:tnLst>
    <p:bldLst>${bldP}</p:bldLst>
  </p:timing>`;
}

function addChromeFooter(
  pptxSlide: PptxGenJS.Slide,
  deckTitle: string,
  slideNumber: number,
  totalSlides: number,
  tokens: PresentationThemeTokens,
  slideW: number,
  slideH: number,
  marginX: number
) {
  const lineY = slideH - 0.55;
  const textY = slideH - 0.48;
  const usableW = slideW - marginX * 2;
  const counterW = 1.4;

  pptxSlide.addShape('rect', {
    x: marginX,
    y: lineY,
    w: usableW,
    h: 0.015,
    fill: { color: tokens.borderHex },
    line: { color: tokens.borderHex, width: 0 },
  });
  pptxSlide.addText(deckTitle.toUpperCase().slice(0, slideW < 7 ? 38 : 64), {
    x: marginX,
    y: textY,
    w: usableW - counterW - 0.2,
    h: 0.3,
    fontFace: 'Plus Jakarta Sans',
    fontSize: slideW < 7 ? 8 : 9,
    color: tokens.mutedHex,
    bold: true,
    charSpacing: 1.5,
  });
  pptxSlide.addText(
    `${String(slideNumber).padStart(2, '0')} / ${String(totalSlides).padStart(2, '0')}`,
    {
      x: slideW - marginX - counterW,
      y: textY,
      w: counterW,
      h: 0.3,
      fontFace: 'JetBrains Mono',
      fontSize: slideW < 7 ? 8.5 : 9.5,
      color: tokens.accentHex,
      align: 'right',
      bold: true,
    }
  );
}

export async function exportPresentationToPptx(
  deck: PresentationDeck
): Promise<{ blob: Blob; fileName: string }> {
  const tokens = PRESENTATION_THEMES[deck.themeId] || PRESENTATION_THEMES['obsidian-gold'];
  const aspectRatio: PresentationAspectRatio =
    deck.aspectRatio === '9:16' || deck.aspectRatio === '4:3' ? deck.aspectRatio : '16:9';

  const pptx = new PptxGenJS();
  let slideW = 13.333;
  let slideH = 7.5;
  let m = 0.6;

  if (aspectRatio === '9:16') {
    slideW = 5.625;
    slideH = 10.0;
    m = 0.4;
    pptx.defineLayout({ name: 'PORTRAIT_9_16', width: slideW, height: slideH });
    pptx.layout = 'PORTRAIT_9_16';
  } else if (aspectRatio === '4:3') {
    slideW = 10.0;
    slideH = 7.5;
    m = 0.52;
    pptx.layout = 'LAYOUT_4x3';
  } else {
    pptx.layout = 'LAYOUT_WIDE'; // 13.333" x 7.5" widescreen 16:9
  }

  const usableW = slideW - m * 2;
  const isPortrait = aspectRatio === '9:16';
  const isClassic43 = aspectRatio === '4:3';
  const titleFontSize = isPortrait ? 23 : isClassic43 ? 25 : 28;

  pptx.title = deck.title;
  pptx.subject = deck.subtitle || deck.title;
  pptx.author = 'SceneFlow Presentation Studio';

  // Rasterize each slide's hero visual up front
  const slideImages = await Promise.all(
    deck.slides.map(async (s) => {
      const primary = await ensurePptxRasterImage(s.stockImageUrl || s.aiArtworkUrl);
      const artwork = await ensurePptxRasterImage(s.aiArtworkUrl);
      return { primary, artwork };
    })
  );

  deck.slides.forEach((slide, idx) => {
    const pptxSlide = pptx.addSlide();
    pptxSlide.background = { color: tokens.bgHex };
    const img = slideImages[idx]?.primary || slideImages[idx]?.artwork;
    const total = deck.slides.length;

    // Decorative corner accent rule
    pptxSlide.addShape('rect', {
      x: m,
      y: 0.45,
      w: isPortrait ? 0.45 : 0.65,
      h: 0.06,
      fill: { color: tokens.accentHex },
      line: { color: tokens.accentHex, width: 0 },
    });

    pptxSlide.addText(slide.kicker.toUpperCase(), {
      x: m + (isPortrait ? 0.6 : 0.8),
      y: 0.35,
      w: usableW - (isPortrait ? 0.6 : 0.8),
      h: 0.28,
      fontFace: 'JetBrains Mono',
      fontSize: isPortrait ? 9 : 10,
      color: tokens.accentHex,
      bold: true,
      charSpacing: isPortrait ? 1.5 : 2,
    });

    if (isPortrait) {
      // 9:16 PORTRAIT VERTICAL STACKED LAYOUTS (5.625" x 10.0")
      if (slide.layout === 'cover-hero') {
        pptxSlide.addText(slide.title, {
          x: m,
          y: 0.85,
          w: usableW,
          h: 1.8,
          fontFace: 'Bricolage Grotesque',
          fontSize: 27,
          bold: true,
          color: tokens.titleHex,
          valign: 'top',
        });
        pptxSlide.addText(slide.subtitle, {
          x: m,
          y: 2.72,
          w: usableW,
          h: 1.3,
          fontFace: 'Plus Jakarta Sans',
          fontSize: 13.5,
          color: tokens.bodyHex,
          valign: 'top',
        });
        if (img) {
          pptxSlide.addImage({
            data: img,
            x: m,
            y: 4.15,
            w: usableW,
            h: 3.75,
            sizing: { type: 'cover', w: usableW, h: 3.75 },
          });
          pptxSlide.addShape('rect', {
            x: m,
            y: 4.15,
            w: usableW,
            h: 3.75,
            fill: { type: 'none' },
            line: { color: tokens.accentHex, width: 1.5 },
          });
        }
        const boxY = img ? 8.15 : 4.55;
        pptxSlide.addShape('rect', {
          x: m,
          y: boxY,
          w: usableW,
          h: 0.95,
          fill: { color: tokens.surfaceHex },
          line: { color: tokens.borderHex, width: 1 },
        });
        pptxSlide.addText(slide.takeaway, {
          x: m + 0.18,
          y: boxY + 0.08,
          w: usableW - 0.36,
          h: 0.78,
          fontFace: 'Plus Jakarta Sans',
          fontSize: 11.5,
          color: tokens.accentHex,
          bold: true,
          valign: 'middle',
        });
      } else if (slide.layout === 'metric-spotlight') {
        pptxSlide.addText(slide.title, {
          x: m,
          y: 0.82,
          w: usableW,
          h: 0.85,
          fontFace: 'Bricolage Grotesque',
          fontSize: titleFontSize,
          bold: true,
          color: tokens.titleHex,
        });
        pptxSlide.addShape('rect', {
          x: m,
          y: 1.8,
          w: usableW,
          h: 2.45,
          fill: { color: tokens.surfaceHex },
          line: { color: tokens.accentHex, width: 1.5 },
        });
        pptxSlide.addText(slide.keyMetricValue || '100%', {
          x: m + 0.25,
          y: 1.98,
          w: usableW - 0.5,
          h: 1.15,
          fontFace: 'Bricolage Grotesque',
          fontSize: 42,
          bold: true,
          color: tokens.accentHex,
        });
        pptxSlide.addText((slide.keyMetricLabel || slide.subtitle).toUpperCase(), {
          x: m + 0.25,
          y: 3.15,
          w: usableW - 0.5,
          h: 0.58,
          fontFace: 'Plus Jakarta Sans',
          fontSize: 12,
          bold: true,
          color: tokens.titleHex,
        });
        if (slide.secondaryMetricValue) {
          pptxSlide.addText(`${slide.secondaryMetricValue}  ${slide.secondaryMetricLabel || ''}`, {
            x: m + 0.25,
            y: 3.76,
            w: usableW - 0.5,
            h: 0.35,
            fontFace: 'JetBrains Mono',
            fontSize: 10.5,
            color: tokens.mutedHex,
          });
        }
        const bulletRuns = slide.bullets.slice(0, 4).map((b) => ({
          text: b,
          options: { bullet: { indent: 12 }, breakLine: true, paraSpaceAfter: 10 },
        }));
        pptxSlide.addText(bulletRuns, {
          x: m,
          y: 4.5,
          w: usableW,
          h: 3.45,
          fontFace: 'Plus Jakarta Sans',
          fontSize: 13,
          color: tokens.bodyHex,
          valign: 'top',
        });
        pptxSlide.addShape('rect', {
          x: m,
          y: 8.15,
          w: usableW,
          h: 0.95,
          fill: { color: tokens.surfaceHex },
          line: { color: tokens.borderHex, width: 1 },
        });
        pptxSlide.addText(slide.takeaway, {
          x: m + 0.18,
          y: 8.23,
          w: usableW - 0.36,
          h: 0.8,
          fontFace: 'Plus Jakarta Sans',
          fontSize: 11.5,
          color: tokens.titleHex,
          valign: 'middle',
        });
      } else if (slide.layout === 'timeline-arc') {
        pptxSlide.addText(slide.title, {
          x: m,
          y: 0.82,
          w: usableW,
          h: 0.78,
          fontFace: 'Bricolage Grotesque',
          fontSize: titleFontSize,
          bold: true,
          color: tokens.titleHex,
        });
        pptxSlide.addText(slide.subtitle, {
          x: m,
          y: 1.62,
          w: usableW,
          h: 0.45,
          fontFace: 'Plus Jakarta Sans',
          fontSize: 11.5,
          color: tokens.mutedHex,
        });
        const steps = (slide.timelineSteps || []).slice(0, 4);
        const rowH = steps.length > 3 ? 1.48 : 1.85;
        const rowGap = 0.16;
        steps.forEach((step, sIdx) => {
          const yPos = 2.22 + sIdx * (rowH + rowGap);
          pptxSlide.addShape('rect', {
            x: m,
            y: yPos,
            w: usableW,
            h: rowH,
            fill: { color: tokens.surfaceHex },
            line: { color: tokens.borderHex, width: 1 },
          });
          pptxSlide.addText(step.stepLabel, {
            x: m + 0.16,
            y: yPos + 0.18,
            w: 0.72,
            h: 0.36,
            fontFace: 'JetBrains Mono',
            fontSize: 10.5,
            bold: true,
            color: tokens.bgHex,
            fill: { color: tokens.accentHex },
            align: 'center',
            valign: 'middle',
          });
          pptxSlide.addText(step.title, {
            x: m + 1.02,
            y: yPos + 0.16,
            w: usableW - 1.2,
            h: 0.42,
            fontFace: 'Bricolage Grotesque',
            fontSize: 13.5,
            bold: true,
            color: tokens.titleHex,
          });
          pptxSlide.addText(step.detail, {
            x: m + 0.18,
            y: yPos + 0.64,
            w: usableW - 0.36,
            h: rowH - 0.74,
            fontFace: 'Plus Jakarta Sans',
            fontSize: 11,
            color: tokens.bodyHex,
            valign: 'top',
          });
        });
        pptxSlide.addText(slide.takeaway, {
          x: m,
          y: 8.65,
          w: usableW,
          h: 0.55,
          fontFace: 'Plus Jakarta Sans',
          fontSize: 11.5,
          color: tokens.accentHex,
          bold: true,
        });
      } else if (slide.layout === 'comparison-grid') {
        pptxSlide.addText(slide.title, {
          x: m,
          y: 0.82,
          w: usableW,
          h: 0.78,
          fontFace: 'Bricolage Grotesque',
          fontSize: titleFontSize,
          bold: true,
          color: tokens.titleHex,
        });
        pptxSlide.addText(slide.subtitle, {
          x: m,
          y: 1.62,
          w: usableW,
          h: 0.45,
          fontFace: 'Plus Jakarta Sans',
          fontSize: 11.5,
          color: tokens.mutedHex,
        });
        const cards = (slide.pillarCards || []).slice(0, 3);
        const cardH = 1.9;
        const cardGap = 0.2;
        cards.forEach((card, cIdx) => {
          const yPos = 2.22 + cIdx * (cardH + cardGap);
          pptxSlide.addShape('rect', {
            x: m,
            y: yPos,
            w: usableW,
            h: cardH,
            fill: { color: tokens.surfaceHex },
            line: { color: tokens.borderHex, width: 1 },
          });
          pptxSlide.addShape('rect', {
            x: m,
            y: yPos,
            w: usableW,
            h: 0.06,
            fill: { color: tokens.accentHex },
            line: { color: tokens.accentHex, width: 0 },
          });
          pptxSlide.addText(card.label.toUpperCase(), {
            x: m + 0.18,
            y: yPos + 0.14,
            w: usableW - 1.6,
            h: 0.28,
            fontFace: 'JetBrains Mono',
            fontSize: 9,
            bold: true,
            color: tokens.accentHex,
          });
          if (card.metric) {
            pptxSlide.addText(card.metric, {
              x: m + usableW - 1.5,
              y: yPos + 0.14,
              w: 1.32,
              h: 0.28,
              fontFace: 'JetBrains Mono',
              fontSize: 10,
              bold: true,
              align: 'right',
              color: tokens.accentHex,
            });
          }
          pptxSlide.addText(card.headline, {
            x: m + 0.18,
            y: yPos + 0.45,
            w: usableW - 0.36,
            h: 0.42,
            fontFace: 'Bricolage Grotesque',
            fontSize: 14.5,
            bold: true,
            color: tokens.titleHex,
          });
          pptxSlide.addText(card.detail, {
            x: m + 0.18,
            y: yPos + 0.9,
            w: usableW - 0.36,
            h: 0.9,
            fontFace: 'Plus Jakarta Sans',
            fontSize: 11.5,
            color: tokens.bodyHex,
          });
        });
        pptxSlide.addText(slide.takeaway, {
          x: m,
          y: 8.6,
          w: usableW,
          h: 0.55,
          fontFace: 'Plus Jakarta Sans',
          fontSize: 11.5,
          color: tokens.mutedHex,
        });
      } else if (slide.layout === 'quote-impact') {
        if (img) {
          pptxSlide.addImage({
            data: img,
            x: m,
            y: 0.9,
            w: usableW,
            h: 3.1,
            sizing: { type: 'cover', w: usableW, h: 3.1 },
          });
        }
        const qy = img ? 4.25 : 2.1;
        pptxSlide.addText(`“${slide.quoteText || slide.subtitle || slide.title}”`, {
          x: m,
          y: qy,
          w: usableW,
          h: 2.8,
          fontFace: 'Bricolage Grotesque',
          fontSize: 21,
          bold: true,
          color: tokens.titleHex,
          valign: 'middle',
        });
        if (slide.quoteAttribution || slide.title) {
          pptxSlide.addText(`— ${slide.quoteAttribution || slide.title}`, {
            x: m,
            y: qy + 2.9,
            w: usableW,
            h: 0.45,
            fontFace: 'Plus Jakarta Sans',
            fontSize: 13,
            bold: true,
            color: tokens.accentHex,
          });
        }
        pptxSlide.addText(slide.takeaway, {
          x: m,
          y: qy + 3.45,
          w: usableW,
          h: 1.0,
          fontFace: 'Plus Jakarta Sans',
          fontSize: 12,
          color: tokens.bodyHex,
        });
      } else if (slide.layout === 'closing-synthesis') {
        pptxSlide.addText(slide.title, {
          x: m,
          y: 0.85,
          w: usableW,
          h: 0.85,
          fontFace: 'Bricolage Grotesque',
          fontSize: 24,
          bold: true,
          color: tokens.titleHex,
        });
        pptxSlide.addText(slide.subtitle, {
          x: m,
          y: 1.72,
          w: usableW,
          h: 0.6,
          fontFace: 'Plus Jakarta Sans',
          fontSize: 12.5,
          color: tokens.mutedHex,
        });
        const cards = slide.bullets.slice(0, 3);
        cards.forEach((b, bIdx) => {
          const yPos = 2.45 + bIdx * 1.02;
          pptxSlide.addShape('rect', {
            x: m,
            y: yPos,
            w: usableW,
            h: 0.88,
            fill: { color: tokens.surfaceHex },
            line: { color: tokens.borderHex, width: 1 },
          });
          pptxSlide.addText(`0${bIdx + 1}`, {
            x: m + 0.14,
            y: yPos + 0.22,
            w: 0.45,
            h: 0.4,
            fontFace: 'JetBrains Mono',
            fontSize: 11,
            bold: true,
            color: tokens.accentHex,
          });
          pptxSlide.addText(b, {
            x: m + 0.65,
            y: yPos + 0.1,
            w: usableW - 0.8,
            h: 0.68,
            fontFace: 'Plus Jakarta Sans',
            fontSize: 11.5,
            color: tokens.bodyHex,
            valign: 'middle',
          });
        });
        if (img) {
          pptxSlide.addImage({
            data: img,
            x: m,
            y: 5.65,
            w: usableW,
            h: 2.45,
            sizing: { type: 'cover', w: usableW, h: 2.45 },
          });
        }
        pptxSlide.addText(slide.takeaway, {
          x: m,
          y: img ? 8.3 : 5.9,
          w: usableW,
          h: 0.85,
          fontFace: 'Plus Jakarta Sans',
          fontSize: 12.5,
          bold: true,
          color: tokens.accentHex,
        });
      } else {
        // Portrait split-visual stacked
        pptxSlide.addText(slide.title, {
          x: m,
          y: 0.82,
          w: usableW,
          h: 0.95,
          fontFace: 'Bricolage Grotesque',
          fontSize: titleFontSize,
          bold: true,
          color: tokens.titleHex,
          valign: 'top',
        });
        pptxSlide.addText(slide.subtitle, {
          x: m,
          y: 1.82,
          w: usableW,
          h: 0.65,
          fontFace: 'Plus Jakarta Sans',
          fontSize: 12,
          color: tokens.mutedHex,
          valign: 'top',
        });
        const bulletRuns = slide.bullets.slice(0, 4).map((b) => ({
          text: b,
          options: { bullet: { indent: 12 }, breakLine: true, paraSpaceAfter: 9 },
        }));
        pptxSlide.addText(bulletRuns, {
          x: m,
          y: 2.55,
          w: usableW,
          h: img ? 2.65 : 4.8,
          fontFace: 'Plus Jakarta Sans',
          fontSize: 12.5,
          color: tokens.bodyHex,
          valign: 'top',
        });
        if (img) {
          pptxSlide.addImage({
            data: img,
            x: m,
            y: 5.3,
            w: usableW,
            h: 2.8,
            sizing: { type: 'cover', w: usableW, h: 2.8 },
          });
          pptxSlide.addShape('rect', {
            x: m,
            y: 5.3,
            w: usableW,
            h: 2.8,
            fill: { type: 'none' },
            line: { color: tokens.borderHex, width: 1.5 },
          });
        }
        const tkY = img ? 8.28 : 7.6;
        pptxSlide.addShape('rect', {
          x: m,
          y: tkY,
          w: usableW,
          h: 0.82,
          fill: { color: tokens.surfaceHex },
          line: { color: tokens.borderHex, width: 1 },
        });
        pptxSlide.addText(slide.takeaway, {
          x: m + 0.16,
          y: tkY + 0.08,
          w: usableW - 0.32,
          h: 0.66,
          fontFace: 'Plus Jakarta Sans',
          fontSize: 11,
          bold: true,
          color: tokens.accentHex,
          valign: 'middle',
        });
      }
    } else {
      // LANDSCAPE LAYOUTS (16:9 @ 13.333x7.5 and 4:3 @ 10.0x7.5)
      const splitGap = 0.38;
      const leftColW = img ? Math.round(usableW * 0.51 * 100) / 100 : usableW;
      const rightColX = m + leftColW + splitGap;
      const rightColW = usableW - leftColW - splitGap;

      if (slide.layout === 'cover-hero') {
        if (img) {
          const heroImgW = Math.min(5.65, rightColW);
          const heroImgH = isClassic43 ? 4.75 : 5.65;
          const heroImgX = slideW - m - heroImgW;
          const heroImgY = isClassic43 ? 1.1 : 0.85;
          pptxSlide.addImage({
            data: img,
            x: heroImgX,
            y: heroImgY,
            w: heroImgW,
            h: heroImgH,
            sizing: { type: 'cover', w: heroImgW, h: heroImgH },
          });
          pptxSlide.addShape('rect', {
            x: heroImgX - 0.08,
            y: heroImgY - 0.08,
            w: heroImgW + 0.16,
            h: heroImgH + 0.16,
            fill: { type: 'none' },
            line: { color: tokens.accentHex, width: 1.5 },
          });
        }

        pptxSlide.addText(slide.title, {
          x: m,
          y: 1.15,
          w: leftColW,
          h: 2.3,
          fontFace: 'Bricolage Grotesque',
          fontSize: isClassic43 ? 32 : 38,
          bold: true,
          color: tokens.titleHex,
          valign: 'top',
        });

        pptxSlide.addText(slide.subtitle, {
          x: m,
          y: 3.65,
          w: leftColW,
          h: 1.5,
          fontFace: 'Plus Jakarta Sans',
          fontSize: isClassic43 ? 14.5 : 16,
          color: tokens.bodyHex,
          valign: 'top',
        });

        pptxSlide.addShape('rect', {
          x: m,
          y: 5.45,
          w: leftColW,
          h: 0.95,
          fill: { color: tokens.surfaceHex },
          line: { color: tokens.borderHex, width: 1 },
        });
        pptxSlide.addText(slide.takeaway, {
          x: m + 0.22,
          y: 5.58,
          w: leftColW - 0.44,
          h: 0.7,
          fontFace: 'Plus Jakarta Sans',
          fontSize: isClassic43 ? 11.5 : 12.5,
          color: tokens.accentHex,
          bold: true,
          valign: 'middle',
        });
      } else if (slide.layout === 'metric-spotlight') {
        pptxSlide.addText(slide.title, {
          x: m,
          y: 0.85,
          w: usableW,
          h: 0.85,
          fontFace: 'Bricolage Grotesque',
          fontSize: titleFontSize,
          bold: true,
          color: tokens.titleHex,
        });

        const kpiW = Math.round(usableW * 0.47 * 100) / 100;
        const bulletsX = m + kpiW + 0.4;
        const bulletsW = usableW - kpiW - 0.4;

        pptxSlide.addShape('rect', {
          x: m,
          y: 1.9,
          w: kpiW,
          h: 3.4,
          fill: { color: tokens.surfaceHex },
          line: { color: tokens.accentHex, width: 1.5 },
        });
        pptxSlide.addText(slide.keyMetricValue || '100%', {
          x: m + 0.28,
          y: 2.25,
          w: kpiW - 0.56,
          h: 1.5,
          fontFace: 'Bricolage Grotesque',
          fontSize: isClassic43 ? 44 : 54,
          bold: true,
          color: tokens.accentHex,
        });
        pptxSlide.addText((slide.keyMetricLabel || slide.subtitle).toUpperCase(), {
          x: m + 0.28,
          y: 3.85,
          w: kpiW - 0.56,
          h: 0.8,
          fontFace: 'Plus Jakarta Sans',
          fontSize: isClassic43 ? 12.5 : 14,
          bold: true,
          color: tokens.titleHex,
        });

        if (slide.secondaryMetricValue) {
          pptxSlide.addText(`${slide.secondaryMetricValue}  ${slide.secondaryMetricLabel || ''}`, {
            x: m + 0.28,
            y: 4.68,
            w: kpiW - 0.56,
            h: 0.45,
            fontFace: 'JetBrains Mono',
            fontSize: isClassic43 ? 11 : 12,
            color: tokens.mutedHex,
          });
        }

        const bulletRuns = slide.bullets.slice(0, 4).map((b) => ({
          text: b,
          options: { bullet: { indent: 14 }, breakLine: true, paraSpaceAfter: 12 },
        }));
        pptxSlide.addText(bulletRuns, {
          x: bulletsX,
          y: 1.95,
          w: bulletsW,
          h: 3.5,
          fontFace: 'Plus Jakarta Sans',
          fontSize: isClassic43 ? 13.5 : 15,
          color: tokens.bodyHex,
          valign: 'top',
        });

        pptxSlide.addShape('rect', {
          x: m,
          y: 5.6,
          w: usableW,
          h: 0.95,
          fill: { color: tokens.surfaceHex },
          line: { color: tokens.borderHex, width: 1 },
        });
        pptxSlide.addText(slide.takeaway, {
          x: m + 0.25,
          y: 5.72,
          w: usableW - 0.5,
          h: 0.72,
          fontFace: 'Plus Jakarta Sans',
          fontSize: isClassic43 ? 12.5 : 13.5,
          color: tokens.titleHex,
          valign: 'middle',
        });
      } else if (slide.layout === 'timeline-arc') {
        pptxSlide.addText(slide.title, {
          x: m,
          y: 0.85,
          w: usableW,
          h: 0.8,
          fontFace: 'Bricolage Grotesque',
          fontSize: titleFontSize,
          bold: true,
          color: tokens.titleHex,
        });
        pptxSlide.addText(slide.subtitle, {
          x: m,
          y: 1.65,
          w: usableW,
          h: 0.55,
          fontFace: 'Plus Jakarta Sans',
          fontSize: isClassic43 ? 13 : 14,
          color: tokens.mutedHex,
        });

        const steps = (slide.timelineSteps || []).slice(0, 4);
        const count = Math.max(1, steps.length);
        const gap = isClassic43 ? 0.26 : 0.35;
        const cardW = (usableW - gap * (count - 1)) / count;

        pptxSlide.addShape('rect', {
          x: m + 0.3,
          y: 2.65,
          w: usableW - 0.6,
          h: 0.04,
          fill: { color: tokens.accentHex },
          line: { color: tokens.accentHex, width: 0 },
        });

        steps.forEach((step, sIdx) => {
          const xPos = m + sIdx * (cardW + gap);
          pptxSlide.addShape('rect', {
            x: xPos,
            y: 2.95,
            w: cardW,
            h: 2.8,
            fill: { color: tokens.surfaceHex },
            line: { color: tokens.borderHex, width: 1 },
          });
          pptxSlide.addText(step.stepLabel, {
            x: xPos + 0.18,
            y: 2.38,
            w: isClassic43 ? 0.8 : 0.9,
            h: 0.42,
            fontFace: 'JetBrains Mono',
            fontSize: isClassic43 ? 11 : 12,
            bold: true,
            color: tokens.bgHex,
            fill: { color: tokens.accentHex },
            align: 'center',
            valign: 'middle',
          });
          pptxSlide.addText(step.title, {
            x: xPos + 0.18,
            y: 3.15,
            w: cardW - 0.36,
            h: 0.65,
            fontFace: 'Bricolage Grotesque',
            fontSize: isClassic43 ? 14 : 16,
            bold: true,
            color: tokens.titleHex,
          });
          pptxSlide.addText(step.detail, {
            x: xPos + 0.18,
            y: 3.9,
            w: cardW - 0.36,
            h: 1.65,
            fontFace: 'Plus Jakarta Sans',
            fontSize: isClassic43 ? 11.5 : 12.5,
            color: tokens.bodyHex,
            valign: 'top',
          });
        });

        pptxSlide.addText(slide.takeaway, {
          x: m,
          y: 6.05,
          w: usableW,
          h: 0.65,
          fontFace: 'Plus Jakarta Sans',
          fontSize: isClassic43 ? 12 : 13,
          color: tokens.accentHex,
          bold: true,
        });
      } else if (slide.layout === 'comparison-grid') {
        pptxSlide.addText(slide.title, {
          x: m,
          y: 0.85,
          w: usableW,
          h: 0.8,
          fontFace: 'Bricolage Grotesque',
          fontSize: titleFontSize,
          bold: true,
          color: tokens.titleHex,
        });
        pptxSlide.addText(slide.subtitle, {
          x: m,
          y: 1.65,
          w: usableW,
          h: 0.5,
          fontFace: 'Plus Jakarta Sans',
          fontSize: isClassic43 ? 13 : 14,
          color: tokens.mutedHex,
        });

        const cards = (slide.pillarCards || []).slice(0, 3);
        const count = Math.max(1, cards.length);
        const gap = isClassic43 ? 0.3 : 0.4;
        const cardW = (usableW - gap * (count - 1)) / count;

        cards.forEach((card, cIdx) => {
          const xPos = m + cIdx * (cardW + gap);
          pptxSlide.addShape('rect', {
            x: xPos,
            y: 2.4,
            w: cardW,
            h: 3.6,
            fill: { color: tokens.surfaceHex },
            line: { color: tokens.borderHex, width: 1 },
          });
          pptxSlide.addShape('rect', {
            x: xPos,
            y: 2.4,
            w: cardW,
            h: 0.08,
            fill: { color: tokens.accentHex },
            line: { color: tokens.accentHex, width: 0 },
          });
          pptxSlide.addText(card.label.toUpperCase(), {
            x: xPos + 0.2,
            y: 2.65,
            w: cardW - 0.4,
            h: 0.35,
            fontFace: 'JetBrains Mono',
            fontSize: 9.5,
            bold: true,
            color: tokens.accentHex,
          });
          pptxSlide.addText(card.headline, {
            x: xPos + 0.2,
            y: 3.1,
            w: cardW - 0.4,
            h: 0.8,
            fontFace: 'Bricolage Grotesque',
            fontSize: isClassic43 ? 15.5 : 18,
            bold: true,
            color: tokens.titleHex,
          });
          pptxSlide.addText(card.detail, {
            x: xPos + 0.2,
            y: 4.0,
            w: cardW - 0.4,
            h: 1.3,
            fontFace: 'Plus Jakarta Sans',
            fontSize: isClassic43 ? 11.5 : 13,
            color: tokens.bodyHex,
          });
          if (card.metric) {
            pptxSlide.addText(card.metric, {
              x: xPos + 0.2,
              y: 5.38,
              w: cardW - 0.4,
              h: 0.45,
              fontFace: 'JetBrains Mono',
              fontSize: isClassic43 ? 12.5 : 14,
              bold: true,
              color: tokens.accentHex,
            });
          }
        });

        pptxSlide.addText(slide.takeaway, {
          x: m,
          y: 6.2,
          w: usableW,
          h: 0.5,
          fontFace: 'Plus Jakarta Sans',
          fontSize: isClassic43 ? 11.5 : 12.5,
          color: tokens.mutedHex,
        });
      } else if (slide.layout === 'quote-impact') {
        const imgW = isClassic43 ? 3.2 : 4.3;
        if (img) {
          pptxSlide.addImage({
            data: img,
            x: m,
            y: 1.0,
            w: imgW,
            h: 5.3,
            sizing: { type: 'cover', w: imgW, h: 5.3 },
          });
        }
        const qx = img ? m + imgW + 0.45 : m + 0.4;
        const qw = img ? slideW - m - qx : usableW - 0.8;
        pptxSlide.addText(`“${slide.quoteText || slide.subtitle || slide.title}”`, {
          x: qx,
          y: 1.45,
          w: qw,
          h: 3.2,
          fontFace: 'Bricolage Grotesque',
          fontSize: isClassic43 ? 25 : 30,
          bold: true,
          color: tokens.titleHex,
          valign: 'middle',
        });
        if (slide.quoteAttribution || slide.title) {
          pptxSlide.addText(`— ${slide.quoteAttribution || slide.title}`, {
            x: qx,
            y: 4.85,
            w: qw,
            h: 0.5,
            fontFace: 'Plus Jakarta Sans',
            fontSize: isClassic43 ? 13.5 : 15,
            bold: true,
            color: tokens.accentHex,
          });
        }
        pptxSlide.addText(slide.takeaway, {
          x: qx,
          y: 5.55,
          w: qw,
          h: 0.85,
          fontFace: 'Plus Jakarta Sans',
          fontSize: isClassic43 ? 12.5 : 13.5,
          color: tokens.bodyHex,
        });
      } else if (slide.layout === 'closing-synthesis') {
        pptxSlide.addText(slide.title, {
          x: m,
          y: 0.9,
          w: usableW,
          h: 1.0,
          fontFace: 'Bricolage Grotesque',
          fontSize: isClassic43 ? 29 : 34,
          bold: true,
          color: tokens.titleHex,
        });
        pptxSlide.addText(slide.subtitle, {
          x: m,
          y: 1.95,
          w: usableW,
          h: 0.7,
          fontFace: 'Plus Jakarta Sans',
          fontSize: isClassic43 ? 14.5 : 16,
          color: tokens.mutedHex,
        });

        const imgW = isClassic43 ? 3.2 : 4.48;
        const cardListW = img ? usableW - imgW - 0.35 : usableW;
        const cards = slide.bullets.slice(0, 3);
        cards.forEach((b, bIdx) => {
          const yPos = 2.85 + bIdx * 0.98;
          pptxSlide.addShape('rect', {
            x: m,
            y: yPos,
            w: cardListW,
            h: 0.82,
            fill: { color: tokens.surfaceHex },
            line: { color: tokens.borderHex, width: 1 },
          });
          pptxSlide.addText(`0${bIdx + 1}`, {
            x: m + 0.2,
            y: yPos + 0.18,
            w: 0.55,
            h: 0.45,
            fontFace: 'JetBrains Mono',
            fontSize: 13,
            bold: true,
            color: tokens.accentHex,
          });
          pptxSlide.addText(b, {
            x: m + 0.85,
            y: yPos + 0.12,
            w: cardListW - 1.05,
            h: 0.58,
            fontFace: 'Plus Jakarta Sans',
            fontSize: isClassic43 ? 12.5 : 14,
            color: tokens.bodyHex,
            valign: 'middle',
          });
        });

        if (img) {
          const imgX = slideW - m - imgW;
          pptxSlide.addImage({
            data: img,
            x: imgX,
            y: 2.85,
            w: imgW,
            h: 2.8,
            sizing: { type: 'cover', w: imgW, h: 2.8 },
          });
        }

        pptxSlide.addText(slide.takeaway, {
          x: m,
          y: 5.95,
          w: usableW,
          h: 0.7,
          fontFace: 'Plus Jakarta Sans',
          fontSize: isClassic43 ? 13.5 : 15,
          bold: true,
          color: tokens.accentHex,
        });
      } else {
        // 'split-visual' (editorial split)
        pptxSlide.addText(slide.title, {
          x: m,
          y: 0.85,
          w: leftColW,
          h: 1.15,
          fontFace: 'Bricolage Grotesque',
          fontSize: titleFontSize,
          bold: true,
          color: tokens.titleHex,
          valign: 'top',
        });
        pptxSlide.addText(slide.subtitle, {
          x: m,
          y: 2.08,
          w: leftColW,
          h: 0.85,
          fontFace: 'Plus Jakarta Sans',
          fontSize: isClassic43 ? 13 : 14,
          color: tokens.mutedHex,
          valign: 'top',
        });

        const bulletRuns = slide.bullets.slice(0, 4).map((b) => ({
          text: b,
          options: { bullet: { indent: 14 }, breakLine: true, paraSpaceAfter: 12 },
        }));
        pptxSlide.addText(bulletRuns, {
          x: m,
          y: 3.1,
          w: leftColW,
          h: 2.7,
          fontFace: 'Plus Jakarta Sans',
          fontSize: isClassic43 ? 13 : 14.5,
          color: tokens.bodyHex,
          valign: 'top',
        });

        pptxSlide.addShape('rect', {
          x: m,
          y: 5.95,
          w: leftColW,
          h: 0.72,
          fill: { color: tokens.surfaceHex },
          line: { color: tokens.borderHex, width: 1 },
        });
        pptxSlide.addText(slide.takeaway, {
          x: m + 0.2,
          y: 6.02,
          w: leftColW - 0.4,
          h: 0.58,
          fontFace: 'Plus Jakarta Sans',
          fontSize: isClassic43 ? 11 : 12,
          bold: true,
          color: tokens.accentHex,
          valign: 'middle',
        });

        if (img) {
          pptxSlide.addImage({
            data: img,
            x: rightColX,
            y: 0.9,
            w: rightColW,
            h: 5.77,
            sizing: { type: 'cover', w: rightColW, h: 5.77 },
          });
          pptxSlide.addShape('rect', {
            x: rightColX,
            y: 0.9,
            w: rightColW,
            h: 5.77,
            fill: { type: 'none' },
            line: { color: tokens.borderHex, width: 1.5 },
          });
        }
      }
    }

    addChromeFooter(pptxSlide, deck.title, slide.slideNumber, total, tokens, slideW, slideH, m);
    if (slide.speakerNotes) {
      pptxSlide.addNotes(slide.speakerNotes);
    }
  });

  // Post-process OOXML slides via JSZip to attach genuine PowerPoint transitions + entrance animations
  const arrayBuffer = (await pptx.write({ outputType: 'arraybuffer' })) as ArrayBuffer;
  const zip = await JSZip.loadAsync(arrayBuffer);

  for (let i = 0; i < deck.slides.length; i++) {
    const slidePath = `ppt/slides/slide${i + 1}.xml`;
    const file = zip.file(slidePath);
    if (!file) continue;
    const xml = await file.async('string');
    const slideSpec = deck.slides[i];

    // Collect every shape/picture cNvPr id > 1 on the slide
    const spIds: number[] = [];
    const idRegex = /<p:cNvPr\s+id="(\d+)"/g;
    let match: RegExpExecArray | null;
    while ((match = idRegex.exec(xml)) !== null) {
      const idNum = parseInt(match[1], 10);
      if (Number.isFinite(idNum) && idNum > 1 && !spIds.includes(idNum)) {
        spIds.push(idNum);
      }
    }

    const transitionXml = buildOoxmlTransitionXml(slideSpec.transition);
    const timingXml = buildOoxmlTimingXml(spIds, slideSpec.elementAnimation);

    if (xml.includes('</p:sld>')) {
      const cleanXml = xml
        .replace(/<p:transition[\s\S]*?<\/p:transition>/g, '')
        .replace(/<p:timing[\s\S]*?<\/p:timing>/g, '');
      const updated = cleanXml.replace('</p:sld>', `${transitionXml}${timingXml}</p:sld>`);
      zip.file(slidePath, updated);
    }
  }

  const blob = await zip.generateAsync({
    type: 'blob',
    mimeType: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  });

  const safeSlug =
    deck.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 48) || 'presentation';

  const ratioTag = aspectRatio.replace(':', 'x');

  return {
    blob,
    fileName: `${safeSlug}-${ratioTag}-animated.pptx`,
  };
}
