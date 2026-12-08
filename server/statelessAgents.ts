import { Type } from '@google/genai';
import {
  PRESENTER_COSTUME_OPTIONS,
  VIDEO_LANGUAGES,
  type ArtStyle,
  type AspectRatio,
  type CharacterScenePlan,
  type FactEntry,
  type MasterPlan,
  type PresenterAnimationStyle,
  type PresenterCostumePreset,
  type PresenterProfile,
  type PresentationAspectRatio,
  type PresentationDeck,
  type PresentationSlide,
  type PresentationThemeId,
  type SceneAnimationPlan,
  type ScenePromptAsset,
  type SlideElementAnimKind,
  type SlideLayoutKind,
  type SlideTransitionKind,
  type StoryboardScene,
  type VideoLanguage,
  type VoicePersona,
  type VoiceoverClip,
} from '../src/types/pipeline.js';
import {
  formatGeminiError,
  generateContentWithFreeFallback,
  generateLiteContentWithFreeFallback,
  generateVoiceoverAudioWithFreeFallback,
} from './geminiClient.js';
import { findFreeStockVideo, findSubjectStockImages } from './stockImages.js';
import {
  buildSceneKeyframeSvg,
  sanitizeAnimationPlan,
  sanitizeCharacterScene,
  sanitizePresenterProfile,
  sanitizeRealisticScene,
} from './svgBuilder.js';
import { sanitizeExternalUrls } from './urlUtils.js';
import type { RealisticSceneBlueprint } from '../src/types/pipeline.js';

function safeJsonParse<T>(rawText: string | undefined, fallback: T): T {
  if (!rawText) return fallback;
  const cleaned = rawText
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/```$/i, '')
    .trim();
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    return fallback;
  }
}

function getWavDurationSec(wavBuffer: Buffer): number {
  try {
    if (wavBuffer.length > 44 && wavBuffer.subarray(0, 4).toString('ascii') === 'RIFF') {
      const byteRate = wavBuffer.readUInt32LE(28);
      if (byteRate > 0) {
        return Math.max(1.5, Number(((wavBuffer.length - 44) / byteRate).toFixed(2)));
      }
    }
  } catch {
    // Fallback below
  }
  return 4.0;
}

function ensureWavBuffer(rawBuffer: Buffer, mimeType?: string): Buffer {
  if (
    rawBuffer.length > 12 &&
    rawBuffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    rawBuffer.subarray(8, 12).toString('ascii') === 'WAVE'
  ) {
    return rawBuffer;
  }

  const rateMatch = mimeType?.match(/rate=(\d+)/i);
  const chanMatch = mimeType?.match(/channels=(\d+)/i);
  const sampleRate = rateMatch ? Math.max(8000, parseInt(rateMatch[1], 10)) : 24000;
  const numChannels = chanMatch ? Math.max(1, parseInt(chanMatch[1], 10)) : 1;
  const bitsPerSample = 16;
  const byteRate = sampleRate * numChannels * (bitsPerSample / 8);
  const blockAlign = numChannels * (bitsPerSample / 8);
  const dataSize = rawBuffer.length;

  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + dataSize, 4);
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16); // PCM fmt chunk size
  header.writeUInt16LE(1, 20); // PCM format = 1
  header.writeUInt16LE(numChannels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(dataSize, 40);

  return Buffer.concat([header, rawBuffer]);
}

export async function statelessOrchestrate(params: {
  topic: string;
  urls: string[];
  pdfBuffer?: Buffer;
  pdfName?: string;
  personImageBuffer?: Buffer;
  personImageMimeType?: string;
  presenterName?: string;
  presenterStyle?: PresenterAnimationStyle;
  presenterCostume?: PresenterCostumePreset;
  language?: VideoLanguage;
  aspectRatio: AspectRatio;
  sceneCount: number;
  voiceStyle: string;
}): Promise<{ masterPlan: MasterPlan; urls: string[]; pdfBase64?: string }> {
  const language = params.language || 'en';
  const langInfo = VIDEO_LANGUAGES[language];
  const urls = sanitizeExternalUrls(params.urls);
  const hasPersonImage = Boolean(params.personImageBuffer && params.personImageMimeType);
  const presenterNameHint = params.presenterName?.trim() || '';
  const presenterStyle: PresenterAnimationStyle = params.presenterStyle || '3d-stylized';
  const presenterCostume: PresenterCostumePreset = params.presenterCostume || 'exact-photo';
  const costumeMeta = PRESENTER_COSTUME_OPTIONS.find((c) => c.id === presenterCostume);

  const baseSourceSummary = [
    params.topic ? `Topic Brief:\n${params.topic}` : '',
    urls.length > 0 ? `Reference URLs:\n${urls.join('\n')}` : '',
    params.pdfBuffer ? `Attached PDF Document: ${params.pdfName || 'document.pdf'}` : '',
    hasPersonImage
      ? `Attached Presenter Photo: Analyze the person in the attached image and design an animated presenter character modeled after them${presenterNameHint ? ` named "${presenterNameHint}"` : ''}.`
      : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  const pdfBase64 = params.pdfBuffer ? params.pdfBuffer.toString('base64') : undefined;
  const personImageBase64 = params.personImageBuffer
    ? params.personImageBuffer.toString('base64')
    : undefined;

  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
  if (pdfBase64) {
    parts.push({ inlineData: { mimeType: 'application/pdf', data: pdfBase64 } });
  }
  if (personImageBase64 && params.personImageMimeType) {
    parts.push({
      inlineData: { mimeType: params.personImageMimeType, data: personImageBase64 },
    });
  }

  parts.push({
    text: `You are the Gemini Master Orchestrator for a multi-agent video production pipeline.
Analyze the user's input sources and produce a cohesive production plan for ${params.sceneCount} scenes in ${params.aspectRatio} format.
TARGET VIDEO LANGUAGE: ${langInfo.promptName}.
Write projectTitle, thesis, targetAudience, narrativeArc, and agentDirectives strictly in ${langInfo.promptName}, even if the source brief or documents are in a different language.

${baseSourceSummary}

${
  hasPersonImage
    ? `ANIMATED PRESENTER EXPLAINER DIRECTIVE:
An image of a person is attached. Inspect the person's visual appearance carefully (skin tone, hair color & style, eyeglasses, beard/mustache, EXACT shirt/suit/dress primary outfitColor hex, secondary collar/tie/trim accentColor hex, garment outfitStyle, overall presenter aura) AND measure normalized [0..1] facial coordinates within the image (faceCenterX, faceCenterY, faceWidth, faceHeight, leftEyeX, leftEyeY, rightEyeX, rightEyeY, mouthCenterX, mouthCenterY, mouthWidth where 0,0 is top-left and 1,1 is bottom-right) so an exact-face animated host modeled after this person explains every scene.${
        presenterCostume !== 'exact-photo' && costumeMeta
          ? ` Requested wardrobe override: "${costumeMeta.label}" (${costumeMeta.outfitStyle}).`
          : ' Preserve the exact clothing/costume worn in the attached photo.'
      }`
    : ''
}

Keep projectTitle, thesis, narrativeArc, and every directive strictly anchored to the user's subject and provided sources. Do not introduce unrelated tangents or meta commentary about AI or video production.

Return JSON strictly matching the schema with clear, concrete directives for:
- subjectKeywords: 5 to 8 canonical English proper nouns, landmark names, people, artifacts, or technical terms strictly defining this exact subject (even if the output language is Malayalam or German, keep subjectKeywords in English so visual searches match accurately)
- Research Agent (what facts, metrics, and verifiable claims directly about this subject to extract)
- Script Agent (narrative arc, pacing, voice tone for ${params.voiceStyle} in ${langInfo.promptName}${hasPersonImage ? ', framed as an engaging animated host explaining the topic' : ''})
- Asset Agent (subject-specific visual art direction, color system, and motion prompt cues).`,
  });

  const baseProperties: Record<string, unknown> = {
    projectTitle: { type: Type.STRING },
    thesis: { type: Type.STRING },
    targetAudience: { type: Type.STRING },
    visualTone: { type: Type.STRING },
    subjectKeywords: { type: Type.ARRAY, items: { type: Type.STRING } },
    narrativeArc: { type: Type.ARRAY, items: { type: Type.STRING } },
    agentDirectives: {
      type: Type.OBJECT,
      properties: {
        researchFocus: { type: Type.STRING },
        scriptTone: { type: Type.STRING },
        assetStyle: { type: Type.STRING },
      },
      required: ['researchFocus', 'scriptTone', 'assetStyle'],
    },
  };

  if (hasPersonImage) {
    baseProperties.presenterProfile = {
      type: Type.OBJECT,
      properties: {
        name: { type: Type.STRING },
        appearanceSummary: { type: Type.STRING },
        skinTone: { type: Type.STRING },
        hairColor: { type: Type.STRING },
        outfitColor: { type: Type.STRING },
        accentColor: { type: Type.STRING },
        outfitStyle: { type: Type.STRING },
        headwear: { type: Type.STRING },
        facialHair: { type: Type.STRING },
        hasGlasses: { type: Type.BOOLEAN },
        archetype: { type: Type.STRING },
        faceLandmarks: {
          type: Type.OBJECT,
          properties: {
            faceCenterX: { type: Type.NUMBER },
            faceCenterY: { type: Type.NUMBER },
            faceWidth: { type: Type.NUMBER },
            faceHeight: { type: Type.NUMBER },
            leftEyeX: { type: Type.NUMBER },
            leftEyeY: { type: Type.NUMBER },
            rightEyeX: { type: Type.NUMBER },
            rightEyeY: { type: Type.NUMBER },
            mouthCenterX: { type: Type.NUMBER },
            mouthCenterY: { type: Type.NUMBER },
            mouthWidth: { type: Type.NUMBER },
          },
          required: [
            'faceCenterX',
            'faceCenterY',
            'faceWidth',
            'faceHeight',
            'leftEyeX',
            'leftEyeY',
            'rightEyeX',
            'rightEyeY',
            'mouthCenterX',
            'mouthCenterY',
            'mouthWidth',
          ],
        },
      },
      required: [
        'name',
        'appearanceSummary',
        'skinTone',
        'hairColor',
        'outfitColor',
        'accentColor',
        'outfitStyle',
        'headwear',
        'facialHair',
        'hasGlasses',
        'archetype',
        'faceLandmarks',
      ],
    };
  }

  let resp;
  try {
    resp = await generateLiteContentWithFreeFallback({
      contents: { parts },
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: baseProperties,
          required: [
            'projectTitle',
            'thesis',
            'targetAudience',
            'visualTone',
            'subjectKeywords',
            'narrativeArc',
            'agentDirectives',
            ...(hasPersonImage ? ['presenterProfile'] : []),
          ],
        },
      },
    });
  } catch (err) {
    throw new Error(formatGeminiError(err));
  }

  const parsedPlan = safeJsonParse<MasterPlan>(resp.text, {
    projectTitle: params.topic || params.pdfName || 'Untitled Production',
    thesis: params.topic || 'Visual documentary synthesis.',
    targetAudience: 'General curious audience',
    visualTone: hasPersonImage ? 'Animated Presenter Explainer' : 'Clean editorial documentary',
    subjectKeywords: params.topic ? [params.topic] : [],
    narrativeArc: Array.from({ length: params.sceneCount }, (_, i) => `Beat ${i + 1}`),
    agentDirectives: {
      researchFocus: 'Extract key verified facts and statistics.',
      scriptTone: params.voiceStyle,
      assetStyle: hasPersonImage
        ? 'Expressive animated character host presenting grounded topic visuals.'
        : 'Crisp high-contrast architectural motion graphics.',
    },
  });

  const masterPlan: MasterPlan = {
    ...parsedPlan,
    characterCostume: presenterCostume !== 'exact-photo' ? presenterCostume : undefined,
    presenterProfile: hasPersonImage
      ? sanitizePresenterProfile(parsedPlan.presenterProfile as Partial<PresenterProfile>, {
          overrideName: presenterNameHint || undefined,
          animationStyle: presenterStyle,
          costumePreset: presenterCostume,
        })
      : undefined,
  };

  return { masterPlan, urls, pdfBase64 };
}

export async function statelessResearch(params: {
  masterPlan: MasterPlan;
  topic: string;
  urls: string[];
  pdfBase64?: string;
  language?: VideoLanguage;
}): Promise<{ factDb: FactEntry[]; groundingSources: { title: string; uri: string }[] }> {
  const language = params.language || 'en';
  const langInfo = VIDEO_LANGUAGES[language];
  const urls = sanitizeExternalUrls(params.urls || []);
  const baseSourceSummary = [
    params.topic ? `Topic Brief:\n${params.topic}` : '',
    urls.length > 0 ? `Reference URLs:\n${urls.join('\n')}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
  if (params.pdfBase64) {
    parts.push({ inlineData: { mimeType: 'application/pdf', data: params.pdfBase64 } });
  }
  const rawParts = [
    ...parts.slice(0, -1),
    {
      text: `You are the Research Agent building a verified Fact DB.
Project: ${params.masterPlan.projectTitle}
Target Language: ${langInfo.promptName}
Research Focus: ${params.masterPlan.agentDirectives.researchFocus}

${baseSourceSummary}

Gather 6 to 8 concrete, factual, verifiable points strictly about this subject with exact figures, dates, or technical details. Exclude unrelated background trivia.
Write category, claim, and metricOrDetail in ${langInfo.promptName}.
Return ONLY a valid JSON array (no markdown fences) where every item has keys:
"id" ("FACT-01"...), "category", "claim", "metricOrDetail", "confidence" ("Verified"|"Source-Backed"|"Contextual"), "sourceTitle", "sourceUrl".`,
    },
  ];

  const tools: Array<{ googleSearch?: Record<string, never>; urlContext?: Record<string, never> }> = [
    { googleSearch: {} },
  ];
  if (urls.length > 0) tools.push({ urlContext: {} });

  const extractFactArray = (text: string | undefined): FactEntry[] => {
    const parsed = safeJsonParse<FactEntry[]>(text, []);
    if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    if (!text) return [];
    const match = text.match(/\[[\s\S]*\]/);
    if (match) {
      const inner = safeJsonParse<FactEntry[]>(match[0], []);
      if (Array.isArray(inner) && inner.length > 0) return inner;
    }
    return [];
  };

  let rawFacts: FactEntry[] = [];
  let groundedText = baseSourceSummary;
  const groundingSources: { title: string; uri: string }[] = [];

  try {
    const groundedResp = await generateContentWithFreeFallback(
      {
        contents: { parts: rawParts },
        config: { tools },
      },
      { maxFallbackRetries: 0 }
    );
    groundedText = groundedResp.text || baseSourceSummary;
    const chunks = groundedResp.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
    for (const chunk of chunks) {
      if (chunk.web?.uri) {
        groundingSources.push({
          title: chunk.web.title || chunk.web.uri,
          uri: chunk.web.uri,
        });
      }
    }
    rawFacts = extractFactArray(groundedText);
  } catch {
    // Search grounding failed or hit free-tier quota; fall through to single direct JSON call below
  }

  if (rawFacts.length === 0) {
    try {
      const structureResp = await generateLiteContentWithFreeFallback({
        contents: {
          parts: [
            ...parts.slice(0, -1),
            {
              text: `Compile a structured Fact DB JSON array of 6-8 verified factual entries for this project.
Write category, claim, and metricOrDetail in ${langInfo.promptName}.
Include sourceTitle and sourceUrl from the grounding sources or source context when available.

Project: ${params.masterPlan.projectTitle}
Research Focus: ${params.masterPlan.agentDirectives.researchFocus}
Notes / Source Context:
${groundedText}

Grounding Sources:
${JSON.stringify(groundingSources)}`,
            },
          ],
        },
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                id: { type: Type.STRING },
                category: { type: Type.STRING },
                claim: { type: Type.STRING },
                metricOrDetail: { type: Type.STRING },
                confidence: { type: Type.STRING },
                sourceTitle: { type: Type.STRING },
                sourceUrl: { type: Type.STRING },
              },
              required: ['id', 'category', 'claim', 'metricOrDetail', 'confidence', 'sourceTitle', 'sourceUrl'],
            },
          },
        },
      });
      rawFacts = extractFactArray(structureResp.text);
    } catch (err) {
      throw new Error(formatGeminiError(err));
    }
  }

  const factDb = rawFacts.map((f, idx) => {
    const fallbackSrc = groundingSources[idx % Math.max(1, groundingSources.length)];
    return {
      ...f,
      id: f.id || `FACT-${String(idx + 1).padStart(2, '0')}`,
      confidence:
        f.confidence === 'Verified' || f.confidence === 'Source-Backed' ? f.confidence : ('Contextual' as const),
      sourceTitle: f.sourceTitle || fallbackSrc?.title || 'Topic Context',
      sourceUrl: f.sourceUrl || fallbackSrc?.uri || '',
    };
  });

  return { factDb, groundingSources };
}

export async function statelessScript(params: {
  masterPlan: MasterPlan;
  topic: string;
  urls: string[];
  pdfBase64?: string;
  factDb?: FactEntry[];
  sceneCount: number;
  language?: VideoLanguage;
}): Promise<{ storyboard: StoryboardScene[] }> {
  const language = params.language || 'en';
  const langInfo = VIDEO_LANGUAGES[language];
  const urls = sanitizeExternalUrls(params.urls || []);
  const factsSummary =
    Array.isArray(params.factDb) && params.factDb.length > 0
      ? `Verified Subject Fact DB (anchor scenes directly to these facts):\n${params.factDb
          .slice(0, 8)
          .map((f) => `- [${f.id}] ${f.category}: ${f.claim} (${f.metricOrDetail})`)
          .join('\n')}`
      : '';
  const subjectAnchorList = (params.masterPlan.subjectKeywords || []).join(', ');
  const baseSourceSummary = [
    params.topic ? `Topic Brief:\n${params.topic}` : '',
    subjectAnchorList ? `Canonical Subject Entities:\n${subjectAnchorList}` : '',
    factsSummary,
    urls.length > 0 ? `Reference URLs:\n${urls.join('\n')}` : '',
  ]
    .filter(Boolean)
    .join('\n\n');

  const parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
  if (params.pdfBase64) {
    parts.push({ inlineData: { mimeType: 'application/pdf', data: params.pdfBase64 } });
  }
  const presenter = params.masterPlan.presenterProfile;
  const presenterScriptInstruction = presenter?.enabled
    ? `\n- ANIMATED PRESENTER HOST: An animated character named "${presenter.name}" (${presenter.appearanceSummary}) appears on screen explaining this topic to the audience. Write each scene's narration in a clear, direct, conversational explainer voice ("Here is why...", "Look closely at...", "What happens next...") as if the presenter is walking the viewer through the facts cleanly.`
    : '';

  parts.push({
    text: `You are the Script Agent producing a tight ${params.sceneCount}-scene video Storyboard.
TARGET OUTPUT LANGUAGE: ${langInfo.promptName}
Project Title: ${params.masterPlan.projectTitle}
Thesis: ${params.masterPlan.thesis}
Audience: ${params.masterPlan.targetAudience}
Script Tone: ${params.masterPlan.agentDirectives.scriptTone}
Narrative Arc Beats: ${params.masterPlan.narrativeArc.join(' -> ')}

Source Context:
${baseSourceSummary}

Rules for each scene:
- STRICT SUBJECT FOCUS: Every scene's title, narration, onScreenCaption, keyStatLabel, keyStatValue, and visualDescription must contain ONLY content directly about this exact subject and its verified Fact DB entries. Never add generic intros ("Welcome to this video", "Today we explore"), subscribe/outro filler, or off-topic analogies.${presenterScriptInstruction}
- Write title, narration, onScreenCaption (<= 65 chars), keyStatLabel, and keyStatValue strictly in ${langInfo.promptName}.
- Keep narration crisp, natural, and idiomatic for spoken voiceover in ${langInfo.promptName} (~18 to 32 words per scene, 6-11 seconds spoken).
- Write visualDescription and cameraDirection clearly in English naming exact places, people, mechanisms, or landmarks of this subject so realistic visual synthesis depicts the exact subject.`,
  });

  let resp;
  try {
    resp = await generateLiteContentWithFreeFallback({
      contents: { parts },
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              sceneNumber: { type: Type.INTEGER },
              title: { type: Type.STRING },
              targetDurationSec: { type: Type.NUMBER },
              narration: { type: Type.STRING },
              visualDescription: { type: Type.STRING },
              cameraDirection: { type: Type.STRING },
              onScreenCaption: { type: Type.STRING },
              keyStatLabel: { type: Type.STRING },
              keyStatValue: { type: Type.STRING },
            },
            required: [
              'sceneNumber',
              'title',
              'targetDurationSec',
              'narration',
              'visualDescription',
              'cameraDirection',
              'onScreenCaption',
              'keyStatLabel',
              'keyStatValue',
            ],
          },
        },
      },
    });
  } catch (err) {
    throw new Error(formatGeminiError(err));
  }

  const storyboard = safeJsonParse<StoryboardScene[]>(resp.text, [])
    .slice(0, params.sceneCount)
    .map((s, idx) => ({
      ...s,
      sceneNumber: idx + 1,
      targetDurationSec: Math.max(4, Math.min(14, Number(s.targetDurationSec) || 7)),
    }));

  if (storyboard.length === 0) {
    throw new Error('Script Agent returned an empty storyboard.');
  }
  return { storyboard };
}

interface GeneratedArtSpec {
  sceneNumber: number;
  masterPrompt: string;
  negativePrompt: string;
  cameraMotion: ScenePromptAsset['cameraMotion'];
  lightingMood: string;
  colorPalette: string[];
  layoutVariant: ScenePromptAsset['layoutVariant'];
  artStyle?: ArtStyle;
  environmentEffect?: SceneAnimationPlan['environmentEffect'];
  animatedMotifs?: SceneAnimationPlan['animatedMotifs'];
  artisticSvgElements?: string;
  realisticScene?: Partial<RealisticSceneBlueprint>;
  videoQueries?: string[];
  stockQueries?: string[];
  characterScene?: Partial<CharacterScenePlan>;
}

export async function statelessAssets(params: {
  masterPlan: MasterPlan;
  storyboard: StoryboardScene[];
  factDb?: FactEntry[];
  aspectRatio: AspectRatio;
  videoProvider?: string;
}): Promise<{ assets: ScenePromptAsset[] }> {
  const { masterPlan, storyboard, factDb = [], aspectRatio, videoProvider = 'ai-generated' } = params;
  const presenterProfile = masterPlan.presenterProfile?.enabled ? masterPlan.presenterProfile : undefined;
  const is3dCharacterMode =
    Boolean(presenterProfile) ||
    ['character-3d', 'blender', 'blockbench', 'spline', 'mixamo', 'threejs'].includes(
      videoProvider
    );
  const subjectKeywords = (masterPlan.subjectKeywords || []).filter(Boolean);
  const factSummary =
    factDb.length > 0
      ? `\nVerified Subject Facts:\n${factDb
          .slice(0, 8)
          .map((f) => `- ${f.category}: ${f.claim} (${f.metricOrDetail})`)
          .join('\n')}`
      : '';
  const costumeDirective = masterPlan.characterCostume
    ? PRESENTER_COSTUME_OPTIONS.find((c) => c.id === masterPlan.characterCostume)
    : undefined;
  const presenterAssetNotes = presenterProfile
    ? `\nANIMATED PRESENTER EXPLAINER CASTING (MANDATORY FOR ALL SCENES):
- Cast "${presenterProfile.name}" as characters[0] in EVERY scene so the same animated presenter walks across the stage and explains the content continuously.
- Visual spec for characters[0]: skinTone=${presenterProfile.skinTone}, hairColor=${presenterProfile.hairColor}, outfitColor=${presenterProfile.outfitColor}, outfitStyle=${presenterProfile.outfitStyle}, costumePreset=${presenterProfile.costumePreset || 'exact-photo'}, headwear=${presenterProfile.headwear}, facialHair=${presenterProfile.facialHair}, hasGlasses=${presenterProfile.hasGlasses}, archetype=${presenterProfile.archetype}, facing="right", poseX=0.32.
- Vary characters[0].action cleanly across scenes, prioritizing "walking", "pointing", and "speaking" (with occasional "thinking" or "observing") so the presenter actively walks around and gestures toward the explainer board & storyObjects!\n`
    : costumeDirective
      ? `\nLEAD CHARACTER COSTUME & MOVEMENT DIRECTIVE:
- Dress characters[0] in "${costumeDirective.label}" (outfitColor=${costumeDirective.outfitColor}, outfitStyle=${costumeDirective.outfitStyle}).
- Prioritize dynamic locomotion ("walking", "pointing", "speaking") across scenes so the character visibly walks around the scene while presenting.\n`
      : '';
  let resp;
  try {
    if (is3dCharacterMode) {
      resp = await generateLiteContentWithFreeFallback({
        contents: `You are a 3D Animation Director & Character Rigger.
Design ${storyboard.length} stylized 3D animated scenes that match the EXACT story, setting, characters, clothing, props, weather, and action of each scene below.
Do NOT repeat generic defaults — every scene must visually depict what happens in its Narration and Visual Description in 3D space!
${presenterAssetNotes}
Project: ${masterPlan.projectTitle}
Thesis: ${masterPlan.thesis}
Visual Tone: ${masterPlan.visualTone}
Asset Style: ${masterPlan.agentDirectives.assetStyle}
Aspect Ratio: ${aspectRatio}

Scenes:
${storyboard
  .map(
    (s) =>
      `Scene ${s.sceneNumber} (${s.title}):
  Visual: ${s.visualDescription}
  Narration: ${s.narration}
  Camera: ${s.cameraDirection}`
  )
  .join('\n\n')}

For each scene, return JSON matching the schema:
- cameraMotion: "zoom-in" | "zoom-out" | "pan-left" | "pan-right" | "drift"
- layoutVariant: "editorial-split" | "metric-spotlight" | "timeline-frame" | "quote-card" | "diagram-grid"
- artStyle: "cinematic-film" | "oil-painting" | "watercolor-wash" | "mythic-glow" | "editorial-duo" | "noir-etching"
- environmentEffect: choose the exact atmosphere matching the scene ("mist-drift" | "rain-streaks" | "ember-sparks" | "fireflies" | "starfield" | "water-ripples" | "sunbeams" | "circuit-pulses")
- animatedMotifs: 2 to 4 simple animated accent elements in 1280x720 coordinates matching the scene (shape: "circle"|"ellipse", cx: 0..1280, cy: 0..720, r, rx, ry, fill hex, opacity 0.15..0.65, motion: "float"|"sway"|"orbit"|"rise"|"glide-x"|"pulse", amplitude: 12..60)
- colorPalette: exactly 3 hex colors [deepBackgroundHex, secondarySurfaceHex, vibrantAccentHex] fitting that scene's mood
- characterScene:
  - drawingStyle: "stylized-pbr" | "clay-3d" | "cel-3d" | "cinematic-cgi"
  - setting: exact scene place ("harbor" | "forest" | "palace" | "workshop" | "cosmos" | "classroom" | "city" | "temple" | "church" | "village" | "mountain" | "laboratory")
  - timeOfDay: "dawn" | "day" | "golden-hour" | "night"
  - storyObjects: 2 to 3 key background/foreground props matching the exact scene content from ["oil-lamp","church-altar","temple-gopuram","magic-aura","spirit-wisp","coconut-palm","houseboat","campfire","mountain-peak","rocket","planet-ringed","dna-helix","microscope","gear-machine","bookshelf","royal-throne","bridge-arch","banyan-tree","lightning-storm","spice-vessel"] with xNorm (0.12..0.88), yNorm (0.25..0.78), scale (0.75..1.35)
  - characters: 1-2 specific story characters with:
    - name, archetype ("narrator"|"explorer"|"scholar"|"artisan"|"monarch"|"scientist"|"astronaut"|"guide"|"priest"|"mystic"|"warrior")
    - action ("speaking"|"walking"|"pointing"|"thinking"|"celebrating"|"rowing"|"observing"|"blessing"|"casting"|"working")
    - facing ("left"|"right"), poseX (0.22..0.78)
    - outfitColor (hex), outfitStyle ("tunic"|"robe"|"suit"|"armor"|"drape"), facialHair ("none"|"beard"|"mustache"), hasGlasses (boolean)
    - headwear ("short"|"long"|"turban"|"crown"|"helmet"|"hat"|"bun"|"hood"|"mitre"|"veil")
    - prop ("none"|"scroll"|"lantern"|"book"|"telescope"|"staff"|"tools"|"ship-wheel"|"cross"|"lamp-oil"|"wand"|"flask"|"sword"|"document")
    - speechCue (2-4 word crisp phrase reflecting this scene's narration)
- videoQueries: 3 specific English Wikimedia Commons / NASA video search phrases that explicitly name the subject entity, place, or mechanism (never generic words like "nature", "city", "abstract", or "science")
- stockQueries: 3 specific English Wikimedia Commons / Wikipedia image search phrases explicitly naming the subject place, person, or artifact
- masterPrompt, negativePrompt, lightingMood`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                sceneNumber: { type: Type.INTEGER },
                masterPrompt: { type: Type.STRING },
                negativePrompt: { type: Type.STRING },
                cameraMotion: { type: Type.STRING },
                lightingMood: { type: Type.STRING },
                colorPalette: { type: Type.ARRAY, items: { type: Type.STRING } },
                layoutVariant: { type: Type.STRING },
                artStyle: { type: Type.STRING },
                environmentEffect: { type: Type.STRING },
                animatedMotifs: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      shape: { type: Type.STRING },
                      cx: { type: Type.NUMBER },
                      cy: { type: Type.NUMBER },
                      r: { type: Type.NUMBER },
                      rx: { type: Type.NUMBER },
                      ry: { type: Type.NUMBER },
                      fill: { type: Type.STRING },
                      opacity: { type: Type.NUMBER },
                      motion: { type: Type.STRING },
                      amplitude: { type: Type.NUMBER },
                    },
                    required: ['shape', 'cx', 'cy', 'motion'],
                  },
                },
                characterScene: {
                  type: Type.OBJECT,
                  properties: {
                    drawingStyle: { type: Type.STRING },
                    setting: { type: Type.STRING },
                    timeOfDay: { type: Type.STRING },
                    storyObjects: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          kind: { type: Type.STRING },
                          xNorm: { type: Type.NUMBER },
                          yNorm: { type: Type.NUMBER },
                          scale: { type: Type.NUMBER },
                        },
                        required: ['kind', 'xNorm', 'yNorm'],
                      },
                    },
                    characters: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          name: { type: Type.STRING },
                          archetype: { type: Type.STRING },
                          action: { type: Type.STRING },
                          facing: { type: Type.STRING },
                          poseX: { type: Type.NUMBER },
                          outfitColor: { type: Type.STRING },
                          outfitStyle: { type: Type.STRING },
                          facialHair: { type: Type.STRING },
                          hasGlasses: { type: Type.BOOLEAN },
                          headwear: { type: Type.STRING },
                          prop: { type: Type.STRING },
                          speechCue: { type: Type.STRING },
                        },
                        required: ['name', 'archetype', 'action'],
                      },
                    },
                  },
                  required: ['drawingStyle', 'setting', 'timeOfDay', 'storyObjects', 'characters'],
                },
                videoQueries: { type: Type.ARRAY, items: { type: Type.STRING } },
                stockQueries: { type: Type.ARRAY, items: { type: Type.STRING } },
              },
              required: [
                'sceneNumber',
                'masterPrompt',
                'negativePrompt',
                'cameraMotion',
                'lightingMood',
                'colorPalette',
                'layoutVariant',
                'artStyle',
                'environmentEffect',
                'characterScene',
              ],
            },
          },
        },
      });
    } else {
      resp = await generateLiteContentWithFreeFallback({
        contents: `You are an AI Film Director, Matte Painter & Generative Realistic Video Cinematographer.
Design ${storyboard.length} photorealistic, strictly on-subject AI-generated cinema shots matching the EXACT content, subject entities, era, location, lighting, and physical details of each scene below.
Do NOT invent cartoon characters or unrelated B-roll — craft live-action realistic AI cinema direction, bespoke realistic layered SVG scene artwork, 3D PBR realistic environmental direction, and exact subject search queries!

Project: ${masterPlan.projectTitle}
Thesis: ${masterPlan.thesis}
Canonical Subject Entities: ${subjectKeywords.join(', ') || masterPlan.projectTitle}
Visual Tone: ${masterPlan.visualTone}
Asset Style: ${masterPlan.agentDirectives.assetStyle}
Aspect Ratio: ${aspectRatio}${factSummary}

Scenes:
${storyboard
  .map(
    (s) =>
      `Scene ${s.sceneNumber} (${s.title}):
  Visual: ${s.visualDescription}
  Narration: ${s.narration}
  Camera: ${s.cameraDirection}`
  )
  .join('\n\n')}

For each scene, return JSON matching the schema:
- masterPrompt: hyper-detailed photorealistic live-action AI video generation prompt naming exact subject landmarks/objects, optical lens mm, volumetric lighting, physical motion, and natural textures
- negativePrompt: clean AI video negative prompt ("cartoon, anime, blurry, watermark, low-res, distorted, jitter, off-topic")
- cameraMotion: "dolly-zoom" | "orbit-360" | "crane-up" | "crash-zoom" | "bullet-time" | "handheld-cinema" | "zoom-in" | "zoom-out" | "pan-left" | "pan-right" | "drift" (choose the best cinematic camera preset for this scene's action)
- lightingMood: concise realistic cinematic lighting description (e.g. "Warm oil-lamp volumetric shafts in stone sanctuary", "Golden hour rim light over atmospheric mist")
- colorPalette: exactly 3 hex colors [deepBackgroundHex, secondarySurfaceHex, vibrantAccentHex] matching this scene's realistic film grade
- layoutVariant: "editorial-split" | "metric-spotlight" | "timeline-frame" | "quote-card" | "diagram-grid"
- artStyle: "cinematic-film" (prefer "cinematic-film" for realistic video)
- environmentEffect: choose exact atmospheric physics ("mist-drift" | "rain-streaks" | "ember-sparks" | "fireflies" | "starfield" | "water-ripples" | "sunbeams" | "circuit-pulses")
- animatedMotifs: 2 to 3 subtle atmospheric depth-of-field bokeh/light glow circles in 1280x720 coordinates (shape: "circle"|"ellipse", cx: 0..1280, cy: 0..720, r, rx, ry, fill hex, opacity 0.12..0.38, motion: "float"|"sway"|"orbit"|"rise"|"glide-x"|"pulse", amplitude: 10..40)
- artisticSvgElements: A string of 14 to 22 clean SVG primitives (<path>, <polygon>, <rect>, <ellipse>, <circle>, <line>) in 1280x720 coordinates (ONLY attributes d, points, cx, cy, r, rx, ry, x, y, width, height, x1, y1, x2, y2, fill, stroke, stroke-width, opacity, fill-opacity, stroke-opacity; NO <defs> or url()) forming a detailed, realistic architectural/landscape/object illustration of THIS EXACT SCENE'S SUBJECT with depth shadows and highlights!
- realisticScene:
  - environmentType: "architecture" | "heritage" | "cosmos" | "interior" | "landscape" | "laboratory" | "maritime" | "technology"
  - setting: "harbor" | "forest" | "palace" | "workshop" | "cosmos" | "classroom" | "city" | "temple" | "church" | "village" | "mountain" | "laboratory"
  - timeOfDay: "dawn" | "day" | "golden-hour" | "night"
  - lightingStyle: "golden-sunbeams" | "candlelit-warm" | "moonlit-mist" | "studio-rim" | "cosmic-nebula" | "overcast-rain"
  - colorGrade: "kodak-warm" | "teal-amber" | "silver-noir" | "emerald-mist"
  - storyObjects: 2 to 4 realistic physical props/landmarks strictly matching this scene from ["oil-lamp","church-altar","temple-gopuram","magic-aura","spirit-wisp","coconut-palm","houseboat","campfire","mountain-peak","rocket","planet-ringed","dna-helix","microscope","gear-machine","bookshelf","royal-throne","bridge-arch","banyan-tree","lightning-storm","spice-vessel"] with xNorm (0.12..0.88), yNorm (0.25..0.78), scale (0.8..1.35)
  - focalSubject: concise English description of the exact physical focal subject in this shot
- videoQueries: 3 specific English Wikimedia Commons / NASA video search phrases explicitly naming the subject, landmark, or mechanism in this scene (NEVER generic terms like "ocean", "forest", "city", "light", or "abstract")
- stockQueries: 3 specific English Wikimedia Commons / Wikipedia photography phrases explicitly naming the exact subject entity, monument, person, or artifact of this scene`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                sceneNumber: { type: Type.INTEGER },
                masterPrompt: { type: Type.STRING },
                negativePrompt: { type: Type.STRING },
                cameraMotion: { type: Type.STRING },
                lightingMood: { type: Type.STRING },
                colorPalette: { type: Type.ARRAY, items: { type: Type.STRING } },
                layoutVariant: { type: Type.STRING },
                artStyle: { type: Type.STRING },
                environmentEffect: { type: Type.STRING },
                artisticSvgElements: { type: Type.STRING },
                animatedMotifs: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      shape: { type: Type.STRING },
                      cx: { type: Type.NUMBER },
                      cy: { type: Type.NUMBER },
                      r: { type: Type.NUMBER },
                      rx: { type: Type.NUMBER },
                      ry: { type: Type.NUMBER },
                      fill: { type: Type.STRING },
                      opacity: { type: Type.NUMBER },
                      motion: { type: Type.STRING },
                      amplitude: { type: Type.NUMBER },
                    },
                    required: ['shape', 'cx', 'cy', 'motion'],
                  },
                },
                realisticScene: {
                  type: Type.OBJECT,
                  properties: {
                    environmentType: { type: Type.STRING },
                    setting: { type: Type.STRING },
                    timeOfDay: { type: Type.STRING },
                    lightingStyle: { type: Type.STRING },
                    colorGrade: { type: Type.STRING },
                    focalSubject: { type: Type.STRING },
                    storyObjects: {
                      type: Type.ARRAY,
                      items: {
                        type: Type.OBJECT,
                        properties: {
                          kind: { type: Type.STRING },
                          xNorm: { type: Type.NUMBER },
                          yNorm: { type: Type.NUMBER },
                          scale: { type: Type.NUMBER },
                        },
                        required: ['kind', 'xNorm', 'yNorm'],
                      },
                    },
                  },
                  required: ['environmentType', 'setting', 'timeOfDay', 'lightingStyle', 'colorGrade', 'storyObjects'],
                },
                videoQueries: { type: Type.ARRAY, items: { type: Type.STRING } },
                stockQueries: { type: Type.ARRAY, items: { type: Type.STRING } },
              },
              required: [
                'sceneNumber',
                'masterPrompt',
                'negativePrompt',
                'cameraMotion',
                'lightingMood',
                'colorPalette',
                'layoutVariant',
                'artStyle',
                'environmentEffect',
                'artisticSvgElements',
                'realisticScene',
                'videoQueries',
                'stockQueries',
              ],
            },
          },
        },
      });
    }
  } catch (err) {
    throw new Error(formatGeminiError(err));
  }

  const specs = safeJsonParse<GeneratedArtSpec[]>(resp.text, []);
  const validMotions = new Set([
    'zoom-in',
    'zoom-out',
    'pan-left',
    'pan-right',
    'drift',
    'dolly-zoom',
    'orbit-360',
    'crane-up',
    'crash-zoom',
    'bullet-time',
    'handheld-cinema',
  ]);
  const validVariants = new Set([
    'editorial-split',
    'metric-spotlight',
    'timeline-frame',
    'quote-card',
    'diagram-grid',
  ]);
  const validArtStyles = new Set<ArtStyle>([
    'cinematic-film',
    'oil-painting',
    'watercolor-wash',
    'mythic-glow',
    'editorial-duo',
    'noir-etching',
  ]);

  const usedImageUrls = new Set<string>();
  const usedVideoUrls = new Set<string>();
  const assets: ScenePromptAsset[] = await Promise.all(
    storyboard.map(async (scene, i) => {
      const spec = specs[i] || specs[0];
      const palette: [string, string, string] = [
        spec?.colorPalette?.[0] || '#0D111A',
        spec?.colorPalette?.[1] || '#172033',
        spec?.colorPalette?.[2] || '#F59E0B',
      ];
      const fallbackMotions: ScenePromptAsset['cameraMotion'][] = is3dCharacterMode
        ? ['zoom-in', 'pan-right', 'orbit-360', 'crane-up', 'drift']
        : ['dolly-zoom', 'orbit-360', 'crane-up', 'handheld-cinema', 'zoom-in'];
      const cameraMotion =
        spec && validMotions.has(spec.cameraMotion)
          ? spec.cameraMotion
          : fallbackMotions[i % fallbackMotions.length];
      const layoutVariant =
        spec && validVariants.has(spec.layoutVariant)
          ? spec.layoutVariant
          : (['editorial-split', 'metric-spotlight', 'timeline-frame', 'diagram-grid'][
              i % 4
            ] as ScenePromptAsset['layoutVariant']);
      const artStyle: ArtStyle =
        spec?.artStyle && validArtStyles.has(spec.artStyle)
          ? spec.artStyle
          : (is3dCharacterMode
              ? (['cinematic-film', 'oil-painting', 'mythic-glow', 'watercolor-wash'][i % 4] as ArtStyle)
              : 'cinematic-film');

      const preferFineArt =
        artStyle === 'oil-painting' || artStyle === 'watercolor-wash' || artStyle === 'noir-etching';
      const fallbackQuery =
        scene.visualDescription
          .replace(/[^\p{L}\p{N}\s]/gu, ' ')
          .split(/\s+/)
          .filter((w) => w.length > 3)
          .slice(0, 4)
          .join(' ') || masterPlan.projectTitle;

      const animationPlan = sanitizeAnimationPlan(
        { environmentEffect: spec?.environmentEffect, animatedMotifs: spec?.animatedMotifs },
        palette[2],
        i
      );
      const characterScene = is3dCharacterMode
        ? sanitizeCharacterScene(
            spec?.characterScene,
            palette[2],
            i,
            presenterProfile,
            masterPlan.characterCostume
          )
        : undefined;
      const realisticScene = !is3dCharacterMode
        ? sanitizeRealisticScene(spec?.realisticScene, palette[2], i)
        : undefined;

      const settingMediaHints: Record<string, string> = {
        church: 'church candle interior',
        temple: 'ancient temple architecture',
        harbor: 'sailing boat ocean',
        forest: 'forest mist trees',
        palace: 'historic palace architecture',
        workshop: 'artisan craft workshop',
        cosmos: 'galaxy nebula stars',
        classroom: 'historic library books',
        city: 'historic city street',
        village: 'rural village palms',
        mountain: 'mountain mist clouds',
        laboratory: 'science laboratory',
      };
      const settingFallback = is3dCharacterMode
        ? (characterScene?.setting && settingMediaHints[characterScene.setting]) || masterPlan.projectTitle
        : undefined;
      const subjectAnchors = [
        masterPlan.projectTitle,
        ...subjectKeywords,
        scene.title,
        fallbackQuery,
      ].filter(Boolean);

      const [stockVideo, stockMatches] = await Promise.all([
        findFreeStockVideo({
          queries: [
            ...(Array.isArray(spec?.videoQueries) ? spec.videoQueries : []),
            ...(Array.isArray(spec?.stockQueries) ? spec.stockQueries : []),
            ...subjectKeywords.slice(0, 2),
            fallbackQuery,
          ],
          fallbackQuery: settingFallback,
          subjectAnchors,
          usedVideoUrls,
          requireCors: true,
        }),
        findSubjectStockImages({
          queries: [
            ...(Array.isArray(spec?.stockQueries) ? spec.stockQueries : []),
            ...subjectKeywords.slice(0, 2),
            fallbackQuery,
          ],
          fallbackQuery: settingFallback,
          subjectAnchors,
          preferFineArt,
          usedUrls: usedImageUrls,
          maxResults: is3dCharacterMode ? 1 : 2,
        }),
      ]);

      const stockMatch = stockMatches[0] ?? null;
      const secondaryMatch = stockMatches[1] ?? null;

      const svg = buildSceneKeyframeSvg({
        scene,
        projectTitle: masterPlan.projectTitle,
        aspectRatio,
        colorPalette: palette,
        layoutVariant,
        artStyle,
        stockImageDataUrl: is3dCharacterMode ? undefined : stockMatch?.dataUrl,
        artisticSvgElements: spec?.artisticSvgElements,
        characterScene,
        animationPlan,
      });
      const svgDataUrl = `data:image/svg+xml;base64,${Buffer.from(svg, 'utf8').toString('base64')}`;

      let aiArtworkUrl: string | undefined;
      if (!is3dCharacterMode) {
        const cleanArtworkSvg = buildSceneKeyframeSvg({
          scene,
          projectTitle: masterPlan.projectTitle,
          aspectRatio,
          colorPalette: palette,
          layoutVariant,
          artStyle,
          artisticSvgElements: spec?.artisticSvgElements,
          animationPlan,
          cleanPlateOnly: true,
        });
        aiArtworkUrl = `data:image/svg+xml;base64,${Buffer.from(cleanArtworkSvg, 'utf8').toString('base64')}`;
      }

      const castNames =
        characterScene?.characters.map((c) => `${c.name} (${c.action})`).join(', ') || 'narrator character';
      const corePrompt = spec?.masterPrompt || scene.visualDescription;
      const styleLabel = characterScene?.drawingStyle || 'stylized-pbr';
      const settingLabel = characterScene?.setting || 'cinematic';
      const lighting = spec?.lightingMood || 'Cinematic anamorphic golden-hour lighting';

      const providerPrompts = is3dCharacterMode
        ? {
            higgsfield: `Higgsfield Cinema Studio [Camera: ${cameraMotion}] 3D CGI scene, ${corePrompt}, cast: ${castNames}, ${lighting}, 35mm anamorphic lens`,
            blender: `Blender 3D animation (${scene.targetDurationSec}s): rig & animate ${castNames} inside a ${settingLabel} 3D environment (${styleLabel}, EEVEE/Cycles PBR lighting, ${cameraMotion} camera). Scene cue: ${corePrompt}`,
            blockbench: `Blockbench 3D low-poly scene: model stylized ${castNames} with 3D props in ${settingLabel}, keyframe bone rigs for ${scene.cameraDirection} (${styleLabel}).`,
            spline: `Spline 3D interactive scene: compose 3D characters (${castNames}) and glowing volumetric landmarks in ${settingLabel} backdrop with smooth ${cameraMotion} camera orbit.`,
            mixamo: `Adobe Mixamo 3D auto-rig: apply stylized humanoid animations matching ${castNames} onto your 3D character mesh and import FBX into Blender/Three.js (${settingLabel}).`,
            threejs: `Three.js WebGL 3D Editor: stage articulated 3D character meshes (${castNames}) with ACES Filmic lighting and procedural materials in ${settingLabel} for "${scene.title}".`,
            haiper: `Stylized 3D CGI animation, Pixar-grade PBR materials, ${corePrompt}, expressive 3D animated characters (${castNames}), ${lighting}`,
            pixverse: `3D CGI animated film shot, ${corePrompt}, soft subsurface scattering, dynamic 3D character motion`,
            ltx: `3D animated diorama scene, ${corePrompt}, smooth 3D camera dolly (${cameraMotion})`,
            pika: `Stylized 3D clay/CGI character animation, ${corePrompt} -camera ${cameraMotion}`,
            hailuo: `Cinematic 3D animated short film, ${corePrompt}, expressive 3D character performance`,
            kling: `3D animated documentary film shot, ${corePrompt}, ${scene.cameraDirection}`,
          }
        : {
            higgsfield: `Higgsfield Cinema Studio [Camera Preset: ${cameraMotion}] (${scene.targetDurationSec}s, ${aspectRatio}): ${corePrompt}. Optics: 35mm anamorphic f/1.4, Kodak film grain, ${lighting}. Motion: ${scene.cameraDirection}.`,
            ltx: `LTX Studio / Open LTX-Video (${scene.targetDurationSec}s, ${aspectRatio}): ${corePrompt}. Camera: ${cameraMotion} (${scene.cameraDirection}). Lighting: ${lighting}. Ultra-clean 24fps film motion, shallow depth of field.`,
            haiper: `Cinematic photorealistic AI video, 35mm anamorphic lens, ${corePrompt}, natural physical motion, ${lighting}, smooth ${cameraMotion} camera`,
            pixverse: `High-realism AI film sequence, ${corePrompt}, rich atmospheric depth, ${lighting}, fluid camera movement (${scene.cameraDirection})`,
            pika: `Photorealistic cinematic AI video shot, ${corePrompt}, ${lighting} -camera ${cameraMotion}`,
            hailuo: `Cinematic AI documentary film shot (${scene.targetDurationSec}s), ${corePrompt}, realistic textures, ${lighting}, ${scene.cameraDirection}`,
            kling: `Realistic live-action AI video generation, ${corePrompt}, natural motion physics, 50mm f/1.4 shallow depth of field, ${lighting}, ${scene.cameraDirection}`,
            blender: `Blender photorealistic Cycles film shot (${scene.targetDurationSec}s): ${corePrompt}, ${lighting}, ${cameraMotion}`,
            blockbench: `Low-poly cinematic scene: ${corePrompt}`,
            spline: `Interactive 3D backdrop: ${corePrompt}`,
            mixamo: `Character motion reference: ${corePrompt}`,
            threejs: `WebGL cinematic scene: ${corePrompt}`,
          };

      return {
        sceneNumber: scene.sceneNumber,
        masterPrompt: corePrompt,
        negativePrompt: spec?.negativePrompt || 'blurry, distorted anatomy, jitter, text artifacts, watermark',
        cameraMotion,
        lightingMood: lighting,
        colorPalette: palette,
        providerPrompts,
        layoutVariant,
        artStyle,
        characterScene,
        realisticScene,
        stockQuery: stockMatch?.queryUsed || spec?.stockQueries?.[0],
        stockCredit: is3dCharacterMode
          ? stockMatch?.credit
            ? `3D Characters + ${stockMatch.credit}`
            : '3D Animated Character Scene'
          : stockMatch?.credit || 'AI Generated Realistic Cinema',
        stockSourceTitle: stockMatch?.title,
        stockSourceUrl: stockMatch?.sourceUrl,
        stockImageUrl: stockMatch?.dataUrl,
        secondaryStockImageUrl: secondaryMatch?.dataUrl,
        stockVideoUrl: stockVideo?.videoUrl,
        stockVideoTitle: stockVideo?.title,
        stockVideoPageUrl: stockVideo?.pageUrl,
        stockVideoCredit: stockVideo?.credit,
        animationPlan,
        aiArtworkUrl,
        keyframeFile: `keyframe_${String(scene.sceneNumber).padStart(2, '0')}.svg`,
        keyframeUrl: svgDataUrl,
      };
    })
  );

  return { assets };
}

export async function statelessVoiceover(params: {
  sceneNumber: number;
  narration: string;
  voiceName: VoicePersona;
  voiceStyle: string;
  language?: VideoLanguage;
}): Promise<{
  sceneNumber: number;
  voiceName: VoicePersona;
  styleUsed: string;
  durationSec: number;
  fileSizeBytes: number;
  audioUrl: string;
  audioFile: string;
}> {
  const language = params.language || 'en';
  const langInfo = VIDEO_LANGUAGES[language];
  const combinedStyle = `${langInfo.ttsDirective} ${params.voiceStyle || 'Clear, authoritative documentary narrator'}`.trim();
  try {
    const audio = await generateVoiceoverAudioWithFreeFallback({
      narration: params.narration,
      voiceName: params.voiceName || 'Kore',
      style: combinedStyle,
      language,
      sceneIndex: params.sceneNumber,
    });

    const base64Audio = audio.buffer.toString('base64');
    return {
      sceneNumber: params.sceneNumber,
      voiceName: params.voiceName,
      styleUsed: params.voiceStyle,
      durationSec: audio.durationSec,
      fileSizeBytes: audio.buffer.length,
      audioFile: `voice_${String(params.sceneNumber).padStart(2, '0')}.${audio.ext}`,
      audioUrl: `data:${audio.mimeType};base64,${base64Audio}`,
    };
  } catch (err) {
    throw new Error(formatGeminiError(err));
  }
}

const PRESENTATION_THEME_PALETTES: Record<PresentationThemeId, [string, string, string]> = {
  'obsidian-gold': ['#0B0E14', '#161C28', '#F59E0B'],
  'editorial-ivory': ['#F5F1E8', '#E6DEC8', '#B45309'],
  'cobalt-kinetic': ['#091224', '#12244D', '#38BDF8'],
  'emerald-atlas': ['#071713', '#102F25', '#10B981'],
  'crimson-editorial': ['#150A0E', '#2B131B', '#F43F5E'],
};

interface RawPresentationSlideSpec {
  sceneNumber?: number;
  layout?: string;
  kicker?: string;
  title?: string;
  subtitle?: string;
  bullets?: string[];
  keyMetricValue?: string;
  keyMetricLabel?: string;
  secondaryMetricValue?: string;
  secondaryMetricLabel?: string;
  timelineSteps?: { stepLabel?: string; title?: string; detail?: string }[];
  pillarCards?: { label?: string; headline?: string; detail?: string; metric?: string }[];
  quoteText?: string;
  quoteAttribution?: string;
  takeaway?: string;
  speakerNotes?: string;
  transition?: string;
  elementAnimation?: string;
  stockQuery?: string;
  artisticSvgElements?: string;
}

export async function statelessPresentation(params: {
  topic?: string;
  masterPlan?: MasterPlan;
  factDb?: FactEntry[];
  storyboard?: StoryboardScene[];
  assets?: ScenePromptAsset[];
  voiceovers?: VoiceoverClip[];
  themeId?: PresentationThemeId;
  aspectRatio?: PresentationAspectRatio;
  slideCount?: number;
  language?: VideoLanguage;
}): Promise<{ deck: PresentationDeck }> {
  const language = params.language || 'en';
  const langInfo = VIDEO_LANGUAGES[language];
  const themeId: PresentationThemeId =
    params.themeId && params.themeId in PRESENTATION_THEME_PALETTES
      ? params.themeId
      : 'obsidian-gold';
  const aspectRatio: PresentationAspectRatio =
    params.aspectRatio === '9:16' || params.aspectRatio === '4:3'
      ? params.aspectRatio
      : '16:9';
  const palette = PRESENTATION_THEME_PALETTES[themeId];

  const hasRunContent = Boolean(
    params.masterPlan && Array.isArray(params.storyboard) && params.storyboard.length > 0
  );
  const sourceMode: PresentationDeck['sourceMode'] = hasRunContent ? 'from-run' : 'standalone';

  const targetSlides = Math.max(
    4,
    Math.min(
      8,
      Number(params.slideCount) || (hasRunContent ? Math.min(8, (params.storyboard?.length || 4) + 2) : 6)
    )
  );

  const subjectContext = hasRunContent
    ? `EXISTING PRODUCTION CONTENT (USE THIS EXACT CONTENT, FACTS, AND SCENES):
Project Title: ${params.masterPlan!.projectTitle}
Thesis: ${params.masterPlan!.thesis}
Target Audience: ${params.masterPlan!.targetAudience}
Subject Keywords: ${(params.masterPlan!.subjectKeywords || []).join(', ')}

Verified Fact DB:
${(params.factDb || [])
  .slice(0, 8)
  .map((f) => `- [${f.id}] ${f.claim} (${f.metricOrDetail})`)
  .join('\n')}

Storyboard Scenes:
${(params.storyboard || [])
  .map(
    (s) =>
      `Scene ${s.sceneNumber}: "${s.title}"
   Caption: ${s.onScreenCaption}
   Stat: ${s.keyStatValue || 'N/A'} (${s.keyStatLabel || 'N/A'})
   Narration: ${s.narration}
   Visual: ${s.visualDescription}`
  )
  .join('\n\n')}`
    : `USER PRESENTATION TOPIC / BRIEF:
${(params.topic || '').trim()}`;

  const prompt = `You are an elite Keynote Presentation Architect & Visual Director.
Design an ultra-creative, executive-grade ${targetSlides}-slide animated PowerPoint deck strictly centered on the provided subject.
TARGET LANGUAGE: ${langInfo.promptName}. Write ALL visible text (deck title, subtitle, kicker, slide titles, bullets, metrics, timelineSteps, pillarCards, quoteText, takeaway, speakerNotes) strictly in ${langInfo.promptName}. Keep subjectKeywords and stockQuery in concise English for visual search accuracy.

${subjectContext}

DESIGN & LAYOUT RULES FOR ULTRA-CREATIVE VARIETY:
1. Slide 1 MUST use layout "cover-hero" (bold opening thesis, subtitle, subject hook).
2. Final slide (${targetSlides}) MUST use layout "closing-synthesis" (core synthesis, 3 decisive bullets, closing takeaway).
3. Middle slides MUST vary rhythm across at least 3 distinct architectural layouts:
   - "split-visual": crisp headline + 3 punchy bullets on left + framed visual on right.
   - "metric-spotlight": monumental KPI number (keyMetricValue, e.g. "99.8%" or "1,400 km") + keyMetricLabel + secondaryMetricValue/Label + context bullets. Populate keyMetricValue & keyMetricLabel!
   - "timeline-arc": 3 to 4 sequential phases in timelineSteps (each with stepLabel like "01", title, and 1-line detail). Populate timelineSteps!
   - "comparison-grid": 3 distinct architectural pillarCards (label, headline, 1-line detail, metric). Populate pillarCards!
   - "quote-impact": striking memorable quote or core principle in quoteText + quoteAttribution + takeaway. Populate quoteText & quoteAttribution!
4. NEVER put walls of text on slides: keep bullets to 2-4 crisp lines (max 14 words each) and titles punchy (4-9 words).
5. ${
    hasRunContent
      ? 'Set sceneNumber on content slides to the matching Scene number (1..N) from Storyboard Scenes so visuals and audio align with the exact video scenes. Preserve every verified fact, metric, and narrative point accurately.'
      : 'Ensure every slide fact, timeline, and metric is strictly accurate and tailored to this exact topic.'
  }
6. Assign a diverse transition per slide ("morph-fade" | "kinetic-push" | "curtain-wipe" | "zoom-reveal" | "split-unveil") and elementAnimation ("stagger-rise" | "slide-cascade" | "scale-pop" | "parallax-drift").
7. For each slide, generate "artisticSvgElements": 8 to 14 crisp layered SVG geometric/illustrative primitives (<path>, <circle>, <ellipse>, <rect>, <polygon>, <polyline>, <line>) in 1280x720 viewBox coordinates using palette colors (${palette[2]} accent, #FFFFFF subtle strokes/fills) that artistically reinforce the slide's subject without any text or <text> tags.`;

  let resp;
  try {
    resp = await generateLiteContentWithFreeFallback({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            title: { type: Type.STRING },
            subtitle: { type: Type.STRING },
            subjectKeywords: { type: Type.ARRAY, items: { type: Type.STRING } },
            slides: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  sceneNumber: { type: Type.INTEGER },
                  layout: { type: Type.STRING },
                  kicker: { type: Type.STRING },
                  title: { type: Type.STRING },
                  subtitle: { type: Type.STRING },
                  bullets: { type: Type.ARRAY, items: { type: Type.STRING } },
                  keyMetricValue: { type: Type.STRING },
                  keyMetricLabel: { type: Type.STRING },
                  secondaryMetricValue: { type: Type.STRING },
                  secondaryMetricLabel: { type: Type.STRING },
                  timelineSteps: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        stepLabel: { type: Type.STRING },
                        title: { type: Type.STRING },
                        detail: { type: Type.STRING },
                      },
                      required: ['stepLabel', 'title', 'detail'],
                    },
                  },
                  pillarCards: {
                    type: Type.ARRAY,
                    items: {
                      type: Type.OBJECT,
                      properties: {
                        label: { type: Type.STRING },
                        headline: { type: Type.STRING },
                        detail: { type: Type.STRING },
                        metric: { type: Type.STRING },
                      },
                      required: ['label', 'headline', 'detail'],
                    },
                  },
                  quoteText: { type: Type.STRING },
                  quoteAttribution: { type: Type.STRING },
                  takeaway: { type: Type.STRING },
                  speakerNotes: { type: Type.STRING },
                  transition: { type: Type.STRING },
                  elementAnimation: { type: Type.STRING },
                  stockQuery: { type: Type.STRING },
                  artisticSvgElements: { type: Type.STRING },
                },
                required: [
                  'layout',
                  'kicker',
                  'title',
                  'subtitle',
                  'bullets',
                  'takeaway',
                  'speakerNotes',
                  'transition',
                  'elementAnimation',
                  'stockQuery',
                ],
              },
            },
          },
          required: ['title', 'subtitle', 'subjectKeywords', 'slides'],
        },
      },
    });
  } catch (err) {
    throw new Error(formatGeminiError(err));
  }

  const parsed = safeJsonParse<{
    title?: string;
    subtitle?: string;
    subjectKeywords?: string[];
    slides?: RawPresentationSlideSpec[];
  }>(resp.text, {});

  const validLayouts = new Set<SlideLayoutKind>([
    'cover-hero',
    'split-visual',
    'metric-spotlight',
    'timeline-arc',
    'comparison-grid',
    'quote-impact',
    'closing-synthesis',
  ]);
  const validTransitions = new Set<SlideTransitionKind>([
    'morph-fade',
    'kinetic-push',
    'curtain-wipe',
    'zoom-reveal',
    'split-unveil',
  ]);
  const validAnims = new Set<SlideElementAnimKind>([
    'stagger-rise',
    'slide-cascade',
    'scale-pop',
    'parallax-drift',
  ]);

  const rawSlides = Array.isArray(parsed.slides) ? parsed.slides.slice(0, 8) : [];
  const fallbackSlides: RawPresentationSlideSpec[] =
    rawSlides.length > 0
      ? rawSlides
      : [
          {
            layout: 'cover-hero',
            kicker: 'KEYNOTE OVERVIEW',
            title: params.masterPlan?.projectTitle || params.topic || 'Subject Presentation',
            subtitle: params.masterPlan?.thesis || 'Structured visual synthesis powered by free AI.',
            bullets: (params.factDb || []).slice(0, 3).map((f) => f.claim),
            takeaway: params.masterPlan?.thesis || 'Core subject synthesis.',
            speakerNotes: params.masterPlan?.thesis || params.topic || '',
            transition: 'morph-fade',
            elementAnimation: 'stagger-rise',
            stockQuery: (params.masterPlan?.subjectKeywords || [params.topic || 'editorial']).slice(0, 2).join(' '),
          },
          ...(params.storyboard || []).slice(0, 4).map((sc, idx) => ({
            sceneNumber: sc.sceneNumber,
            layout: (['split-visual', 'metric-spotlight', 'timeline-arc', 'comparison-grid'][idx % 4] as SlideLayoutKind),
            kicker: `CHAPTER ${String(sc.sceneNumber).padStart(2, '0')}`,
            title: sc.title,
            subtitle: sc.onScreenCaption,
            bullets: [sc.narration.slice(0, 120)],
            keyMetricValue: sc.keyStatValue,
            keyMetricLabel: sc.keyStatLabel,
            takeaway: sc.onScreenCaption,
            speakerNotes: sc.narration,
            transition: 'kinetic-push',
            elementAnimation: 'slide-cascade',
            stockQuery: sc.title,
          })),
          {
            layout: 'closing-synthesis',
            kicker: 'SYNTHESIS',
            title: 'Key Takeaways',
            subtitle: params.masterPlan?.projectTitle || params.topic || 'Summary',
            bullets: (params.factDb || []).slice(0, 3).map((f) => `${f.category}: ${f.metricOrDetail}`),
            takeaway: params.masterPlan?.thesis || 'Conclusion',
            speakerNotes: params.masterPlan?.thesis || 'Closing summary.',
            transition: 'zoom-reveal',
            elementAnimation: 'scale-pop',
            stockQuery: params.masterPlan?.projectTitle || params.topic || 'architecture',
          },
        ];

  const subjectKeywords = (
    Array.isArray(parsed.subjectKeywords) && parsed.subjectKeywords.length > 0
      ? parsed.subjectKeywords
      : params.masterPlan?.subjectKeywords || (params.topic ? [params.topic] : [])
  )
    .map((k) => String(k).trim())
    .filter(Boolean)
    .slice(0, 8);

  const usedImageUrls = new Set<string>();
  const assetByScene = new Map<number, ScenePromptAsset>();
  for (const a of params.assets || []) {
    assetByScene.set(a.sceneNumber, a);
  }
  const voByScene = new Map<number, VoiceoverClip>();
  for (const v of params.voiceovers || []) {
    voByScene.set(v.sceneNumber, v);
  }

  const defaultLayoutOrder: SlideLayoutKind[] = [
    'cover-hero',
    'split-visual',
    'metric-spotlight',
    'timeline-arc',
    'comparison-grid',
    'quote-impact',
    'split-visual',
    'closing-synthesis',
  ];
  const transitionPool: SlideTransitionKind[] = [
    'morph-fade',
    'kinetic-push',
    'curtain-wipe',
    'zoom-reveal',
    'split-unveil',
  ];
  const animPool: SlideElementAnimKind[] = [
    'stagger-rise',
    'slide-cascade',
    'scale-pop',
    'parallax-drift',
  ];

  const slides: PresentationSlide[] = await Promise.all(
    fallbackSlides.map(async (raw, idx) => {
      const slideNumber = idx + 1;
      const isFirst = idx === 0;
      const isLast = idx === fallbackSlides.length - 1;
      const rawLayout = raw.layout as SlideLayoutKind;
      const layout: SlideLayoutKind = isFirst
        ? 'cover-hero'
        : isLast
          ? 'closing-synthesis'
          : validLayouts.has(rawLayout)
            ? rawLayout
            : defaultLayoutOrder[idx % defaultLayoutOrder.length];

      const transition: SlideTransitionKind = validTransitions.has(raw.transition as SlideTransitionKind)
        ? (raw.transition as SlideTransitionKind)
        : transitionPool[idx % transitionPool.length];
      const elementAnimation: SlideElementAnimKind = validAnims.has(
        raw.elementAnimation as SlideElementAnimKind
      )
        ? (raw.elementAnimation as SlideElementAnimKind)
        : animPool[idx % animPool.length];

      const matchedSceneNum =
        typeof raw.sceneNumber === 'number' && raw.sceneNumber > 0
          ? raw.sceneNumber
          : hasRunContent && params.storyboard && params.storyboard.length > 0
            ? params.storyboard[Math.min(idx, params.storyboard.length - 1)].sceneNumber
            : undefined;
      const matchedAsset = matchedSceneNum ? assetByScene.get(matchedSceneNum) : undefined;
      const matchedVo = matchedSceneNum ? voByScene.get(matchedSceneNum) : undefined;

      let stockImageUrl = matchedAsset?.stockImageUrl;
      let secondaryStockImageUrl = matchedAsset?.secondaryStockImageUrl;
      let stockCredit = matchedAsset?.stockCredit;

      if (!stockImageUrl) {
        const subjectAnchors = [
          parsed.title || params.masterPlan?.projectTitle || params.topic || '',
          ...subjectKeywords,
          raw.title || '',
        ].filter(Boolean);
        const fetched = await findSubjectStockImages({
          queries: [
            raw.stockQuery || '',
            ...subjectKeywords.slice(0, 2),
            raw.title || '',
          ].filter(Boolean),
          subjectAnchors,
          usedUrls: usedImageUrls,
          maxResults: 1,
        });
        if (fetched[0]) {
          stockImageUrl = fetched[0].dataUrl;
          stockCredit = fetched[0].credit;
        }
      } else {
        usedImageUrls.add(stockImageUrl);
      }

      const syntheticScene: StoryboardScene = {
        sceneNumber: slideNumber,
        title: (raw.title || `Slide ${slideNumber}`).slice(0, 80),
        narration: raw.speakerNotes || raw.subtitle || '',
        visualDescription: raw.subtitle || raw.title || '',
        onScreenCaption: raw.takeaway || raw.subtitle || '',
        cameraDirection: 'editorial presentation frame',
        targetDurationSec: matchedVo?.durationSec || 6,
        keyStatLabel: raw.keyMetricLabel || '',
        keyStatValue: raw.keyMetricValue || '',
      };

      const svgArtwork = buildSceneKeyframeSvg({
        scene: syntheticScene,
        projectTitle: parsed.title || params.masterPlan?.projectTitle || params.topic || 'Presentation',
        aspectRatio: aspectRatio === '9:16' ? '9:16' : '16:9',
        colorPalette: palette,
        layoutVariant: 'editorial-split',
        artStyle: 'cinematic-film',
        stockImageDataUrl: stockImageUrl,
        artisticSvgElements: raw.artisticSvgElements,
        cleanPlateOnly: true,
      });
      const aiArtworkUrl = `data:image/svg+xml;base64,${Buffer.from(svgArtwork, 'utf8').toString('base64')}`;

      const bullets = Array.isArray(raw.bullets)
        ? raw.bullets.map((b) => String(b).trim()).filter(Boolean).slice(0, 4)
        : [];

      const timelineSteps =
        Array.isArray(raw.timelineSteps) && raw.timelineSteps.length > 0
          ? raw.timelineSteps.slice(0, 4).map((t, tIdx) => ({
              stepLabel: (t.stepLabel || `0${tIdx + 1}`).trim(),
              title: (t.title || `Phase ${tIdx + 1}`).trim(),
              detail: (t.detail || '').trim(),
            }))
          : layout === 'timeline-arc'
            ? bullets.slice(0, 3).map((b, tIdx) => ({
                stepLabel: `0${tIdx + 1}`,
                title: `Stage ${tIdx + 1}`,
                detail: b,
              }))
            : undefined;

      const pillarCards =
        Array.isArray(raw.pillarCards) && raw.pillarCards.length > 0
          ? raw.pillarCards.slice(0, 3).map((p, pIdx) => ({
              label: (p.label || `PILLAR 0${pIdx + 1}`).trim(),
              headline: (p.headline || `Insight ${pIdx + 1}`).trim(),
              detail: (p.detail || '').trim(),
              metric: p.metric?.trim() || undefined,
            }))
          : layout === 'comparison-grid'
            ? bullets.slice(0, 3).map((b, pIdx) => ({
                label: `PILLAR 0${pIdx + 1}`,
                headline: b.split(':')[0]?.slice(0, 36) || `Pillar ${pIdx + 1}`,
                detail: b,
              }))
            : undefined;

      return {
        slideNumber,
        sceneNumber: matchedSceneNum,
        layout,
        kicker: (raw.kicker || `SLIDE ${String(slideNumber).padStart(2, '0')}`).trim().toUpperCase(),
        title: (raw.title || `Slide ${slideNumber}`).trim(),
        subtitle: (raw.subtitle || '').trim(),
        bullets: bullets.length > 0 ? bullets : [(raw.takeaway || raw.subtitle || '').trim()].filter(Boolean),
        keyMetricValue: raw.keyMetricValue?.trim() || undefined,
        keyMetricLabel: raw.keyMetricLabel?.trim() || undefined,
        secondaryMetricValue: raw.secondaryMetricValue?.trim() || undefined,
        secondaryMetricLabel: raw.secondaryMetricLabel?.trim() || undefined,
        timelineSteps,
        pillarCards,
        quoteText: raw.quoteText?.trim() || undefined,
        quoteAttribution: raw.quoteAttribution?.trim() || undefined,
        takeaway: (raw.takeaway || raw.subtitle || raw.title || '').trim(),
        speakerNotes: (raw.speakerNotes || raw.subtitle || '').trim(),
        transition,
        elementAnimation,
        colorPalette: palette,
        stockImageUrl,
        secondaryStockImageUrl,
        stockCredit,
        aiArtworkUrl,
        audioUrl: !isFirst && !isLast ? matchedVo?.audioUrl : undefined,
        durationSec: Math.max(5, Math.round(matchedVo?.durationSec || 6)),
      };
    })
  );

  const deck: PresentationDeck = {
    deckId: `deck_${Date.now().toString(36)}`,
    title: (parsed.title || params.masterPlan?.projectTitle || params.topic || 'Creative Presentation').trim(),
    subtitle: (parsed.subtitle || params.masterPlan?.thesis || '').trim(),
    themeId,
    aspectRatio,
    language,
    sourceMode,
    subjectKeywords,
    generatedWithModel: (resp as { modelVersion?: string }).modelVersion || 'gemini-free-tier',
    createdAt: new Date().toISOString(),
    slides,
  };

  return { deck };
}

export async function statelessExplainerAudio(params: {
  language: VideoLanguage;
  narration: string;
  voiceName?: VoicePersona;
  voiceStyle?: string;
}): Promise<{
  language: VideoLanguage;
  voiceName: VoicePersona;
  durationSec: number;
  fileSizeBytes: number;
  audioUrl: string;
}> {
  const language = params.language || 'en';
  const langInfo = VIDEO_LANGUAGES[language];
  const allowedVoices: VoicePersona[] = ['Charon', 'Kore', 'Fenrir', 'Puck', 'Zephyr'];
  const safeVoice: VoicePersona =
    params.voiceName && allowedVoices.includes(params.voiceName) ? params.voiceName : 'Charon';

  const defaultBoldDirective =
    'Bold, authoritative, commanding broadcast voice with deep studio resonance, crisp diction, and confident executive pacing.';
  const combinedStyle = `${langInfo.ttsDirective} ${params.voiceStyle?.trim() || defaultBoldDirective}`.trim();

  try {
    const audio = await generateVoiceoverAudioWithFreeFallback({
      narration: params.narration.trim(),
      voiceName: safeVoice,
      style: combinedStyle,
      language,
      sceneIndex: safeVoice === 'Charon' ? 1 : 2,
    });

    const base64Audio = audio.buffer.toString('base64');
    return {
      language,
      voiceName: safeVoice,
      durationSec: audio.durationSec,
      fileSizeBytes: audio.buffer.length,
      audioUrl: `data:${audio.mimeType};base64,${base64Audio}`,
    };
  } catch (err) {
    throw new Error(formatGeminiError(err));
  }
}

export type ExplainerChatStepId =
  | 'overview'
  | 'topic-input'
  | 'research'
  | 'storyboard-assets'
  | 'voice-video'
  | 'final-video'
  | 'presentations';

const VALID_EXPLAINER_STEP_IDS: ExplainerChatStepId[] = [
  'overview',
  'topic-input',
  'research',
  'storyboard-assets',
  'voice-video',
  'final-video',
  'presentations',
];

export async function statelessExplainerChat(params: {
  language: VideoLanguage;
  message: string;
  currentStepId?: string;
  history?: Array<{ role: 'user' | 'bot'; text: string }>;
  activeProjectTitle?: string;
  hasFinalVideo?: boolean;
  hasStoryboard?: boolean;
}): Promise<{
  reply: string;
  targetStepId: ExplainerChatStepId;
  suggestedQuestions: string[];
}> {
  const language = params.language || 'en';
  const langInfo = VIDEO_LANGUAGES[language];
  const fallbackStep: ExplainerChatStepId = VALID_EXPLAINER_STEP_IDS.includes(
    params.currentStepId as ExplainerChatStepId
  )
    ? (params.currentStepId as ExplainerChatStepId)
    : 'overview';

  const recentHistory = Array.isArray(params.history)
    ? params.history
        .slice(-6)
        .map((h) => `${h.role === 'user' ? 'User' : 'Guide Bot'}: ${String(h.text || '').slice(0, 260)}`)
        .join('\n')
    : '';

  const contextLines = [
    `Active UI Section: ${fallbackStep}`,
    params.activeProjectTitle ? `Current Loaded Project: "${params.activeProjectTitle}"` : 'No active project loaded yet.',
    params.hasStoryboard ? 'Storyboard is generated and ready for Presentations.' : '',
    params.hasFinalVideo ? 'Final MP4 video is already assembled.' : '',
  ]
    .filter(Boolean)
    .join(' | ');

  const prompt = `You are the bold, authoritative, helpful Interactive Guide Chatbot inside "SceneFlow Studio", an AI video & animated presentation production web app developed by Georgekutty M C (LinkedIn profile linked in the website footer: https://www.linkedin.com/in/georgekutty-m-c-16886193).
REPLY LANGUAGE: Strictly respond in ${langInfo.promptName}, regardless of what language the user typed in (unless they explicitly ask about an English term like "MP4", "PDF", "Higgsfield", "LTX-Video", or ".pptx", which you keep clear).

SECTIONS YOU CAN NAVIGATE TO (targetStepId):
1. "overview": Website Overview & Purpose — introduces SceneFlow Studio, a 7-agent autonomous AI platform used to transform any topic brief, PDF, or URL into fact-checked, narrated AI videos and animated PowerPoint (.pptx) presentations in English, Malayalam, or German.
2. "topic-input": Topic Input & Production Setup — enter topic brief, attach PDF, add reference URLs, choose language (English/Malayalam/German), voice persona, scene count, and visual engine (Higgsfield-Style Cinema AI / Free LTX-Video diffusion, 3D Characters with Three.js/Blender/Mixamo, or Stock + AI Cinema).
3. "research": Agents > Research & Master Plan — Master Orchestrator locks thesis & canonical subject keywords; Research Agent verifies claims, dates, and figures using Google Search & URL grounding into a Fact DB.
4. "storyboard-assets": Agents > Assets & Storyboard — Script Agent drafts timed scenes with captions; Asset Agent matches strictly on-subject Wikimedia/NASA photography & videos, builds vector keyframe plates, and prepares Higgsfield, LTX, Kling & 3D prompts.
5. "voice-video": Voice & Video — Gemini TTS voiceover tracks per scene, LTX-Video AI diffusion / 3D animated scene previews, and custom clip upload slots.
6. "final-video": Final Video — 1-second cinematic poster intro, burned-in subtitles, chaptered MP4 assembly, playback & direct download.
7. "presentations": Presentations Studio — turns the exact video production content OR a standalone brief into ultra-creative multi-layout animated slides (5 themes, motion choreography, narration playback) and exports a real animated PowerPoint (.pptx) file.

CURRENT APP STATE: ${contextLines}
${recentHistory ? `\nRECENT CHAT:\n${recentHistory}\n` : ''}
USER MESSAGE: "${params.message.trim()}"

INSTRUCTIONS:
- Decide which section ("targetStepId") the app should immediately navigate to so the user sees what you are explaining. If the user asks about a different section or says "go to...", switch "targetStepId" to that section. Otherwise keep "${fallbackStep}".
- Write "reply": a crisp, commanding, conversational 2 to 4 sentence explanation directly answering the user and referencing what is visible in that section. Keep it natural for both reading in chat AND speaking aloud cleanly (avoid markdown bullets, asterisks, or raw URLs).
- Write "suggestedQuestions": 2 short, helpful follow-up questions the user might click next in ${langInfo.promptName} (max 9 words each).`;

  try {
    const resp = await generateLiteContentWithFreeFallback({
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            reply: { type: Type.STRING },
            targetStepId: { type: Type.STRING },
            suggestedQuestions: { type: Type.ARRAY, items: { type: Type.STRING } },
          },
          required: ['reply', 'targetStepId', 'suggestedQuestions'],
        },
      },
    });

    const parsed = safeJsonParse<{
      reply?: string;
      targetStepId?: string;
      suggestedQuestions?: string[];
    }>(resp.text, {});

    const targetStepId = VALID_EXPLAINER_STEP_IDS.includes(
      parsed.targetStepId as ExplainerChatStepId
    )
      ? (parsed.targetStepId as ExplainerChatStepId)
      : fallbackStep;

    const reply =
      typeof parsed.reply === 'string' && parsed.reply.trim()
        ? parsed.reply.trim()
        : 'Let me walk you through this section right here.';

    const suggestedQuestions = Array.isArray(parsed.suggestedQuestions)
      ? parsed.suggestedQuestions
          .map((q) => String(q).trim())
          .filter(Boolean)
          .slice(0, 2)
      : [];

    return { reply, targetStepId, suggestedQuestions };
  } catch (err) {
    throw new Error(formatGeminiError(err));
  }
}


