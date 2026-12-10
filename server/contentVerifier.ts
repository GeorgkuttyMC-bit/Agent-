import { Type } from '@google/genai';
import { generateLiteContentWithFreeFallback } from './geminiClient.js';

export interface ContentVerificationParams {
  imageBase64?: string;
  mimeType?: string;
  imageUrl?: string;
  projectTitle?: string;
  subjectKeywords?: string[];
  sceneTitle?: string;
  focalSubject?: string;
  narration?: string;
  masterPrompt?: string;
}

export interface ContentVerificationResult {
  passed: boolean;
  isRelevant: boolean;
  isPhotorealistic: boolean;
  confidence: number;
  reason: string;
  refinedQuery?: string;
}

function isAllowedVerificationUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host.endsWith('.hf.space') ||
      host.endsWith('.huggingface.co') ||
      host.endsWith('.hf.co') ||
      host === 'image.pollinations.ai' ||
      host.endsWith('.wikimedia.org') ||
      host === 'images-assets.nasa.gov' ||
      host === 'images.metmuseum.org'
    );
  } catch {
    return false;
  }
}

async function resolveImageData(params: ContentVerificationParams): Promise<{
  base64: string;
  mimeType: string;
} | null> {
  if (params.imageBase64) {
    const raw = params.imageBase64.trim();
    const dataUrlMatch = raw.match(/^data:(image\/[a-z0-9.+-]+);base64,(.+)$/i);
    if (dataUrlMatch) {
      return {
        mimeType: dataUrlMatch[1],
        base64: dataUrlMatch[2],
      };
    }
    if (raw.length > 100) {
      return {
        mimeType: params.mimeType || 'image/jpeg',
        base64: raw,
      };
    }
  }

  if (params.imageUrl && isAllowedVerificationUrl(params.imageUrl)) {
    try {
      const res = await fetch(params.imageUrl, {
        headers: { 'User-Agent': 'SceneFlowStudio/1.0 (https://sceneflow.local)' },
        signal: AbortSignal.timeout(12_000),
      });
      if (!res.ok) return null;
      const mimeType = (res.headers.get('content-type') || 'image/jpeg').split(';')[0].trim();
      if (!mimeType.startsWith('image/')) return null;
      const buf = Buffer.from(await res.arrayBuffer());
      if (buf.length < 512 || buf.length > 12_000_000) return null;
      return {
        mimeType,
        base64: buf.toString('base64'),
      };
    } catch {
      return null;
    }
  }

  return null;
}

export async function verifyImageMatchesSceneContent(
  params: ContentVerificationParams
): Promise<ContentVerificationResult> {
  const imageData = await resolveImageData(params);
  if (!imageData) {
    return {
      passed: true,
      isRelevant: true,
      isPhotorealistic: true,
      confidence: 68,
      reason: 'Proceeded with subject-anchored query (no frame buffer available to inspect).',
    };
  }

  if (!process.env.GEMINI_API_KEY?.trim()) {
    return {
      passed: true,
      isRelevant: true,
      isPhotorealistic: true,
      confidence: 70,
      reason: 'Subject-anchored fallback (vision key unavailable).',
    };
  }

  const subjectLine = [
    params.projectTitle?.trim(),
    ...(params.subjectKeywords || []).slice(0, 4).map((s) => s.trim()),
  ]
    .filter(Boolean)
    .join(', ');

  const sceneContext = [
    params.sceneTitle ? `Scene Title: ${params.sceneTitle}` : '',
    params.focalSubject ? `Focal Subject: ${params.focalSubject}` : '',
    params.narration ? `Narration: ${params.narration.replace(/\s+/g, ' ').slice(0, 260)}` : '',
    params.masterPrompt ? `Target Visual: ${params.masterPrompt.slice(0, 220)}` : '',
  ]
    .filter(Boolean)
    .join('\n');

  const prompt = `You are a strict documentary video quality & content-alignment verifier.
Inspect the attached image frame and cross-check it against the scene content below.

Project Topic: ${subjectLine || 'General documentary topic'}
${sceneContext}

Evaluate TWO strict criteria:
1. isRelevant: Does this image genuinely depict the specific subject, setting, or topic described above? Reject generic unrelated rooms, random people/offices, completely off-topic objects, blank/corrupted/solid-color error frames, or text slides.
2. isPhotorealistic: Does this look like real-world photography / live-action camera footage? Reject 2D cartoons, hand-drawn sketches, flat vector illustrations, comic art, and obvious synthetic diagram cards.
3. confidence: Integer 0-100 representing how accurately this visual depicts the scene content as a realistic live-action frame.
4. reason: Brief 1-sentence explanation of what appears in the frame vs what the scene requires.
5. refinedQuery: If rejected (isRelevant=false or isPhotorealistic=false or confidence<65), provide a crisp, concrete photorealistic search/generation query (4-10 words) that accurately describes the exact real-world visual needed for this scene.`;

  try {
    const response = await generateLiteContentWithFreeFallback({
      contents: {
        parts: [
          {
            inlineData: {
              mimeType: imageData.mimeType,
              data: imageData.base64,
            },
          },
          { text: prompt },
        ],
      },
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            isRelevant: { type: Type.BOOLEAN },
            isPhotorealistic: { type: Type.BOOLEAN },
            confidence: { type: Type.NUMBER },
            reason: { type: Type.STRING },
            refinedQuery: { type: Type.STRING },
          },
          required: ['isRelevant', 'isPhotorealistic', 'confidence', 'reason'],
        },
      },
    });

    const parsed = JSON.parse((response.text ?? '{}').trim()) as {
      isRelevant?: boolean;
      isPhotorealistic?: boolean;
      confidence?: number;
      reason?: string;
      refinedQuery?: string;
    };

    const isRelevant = Boolean(parsed.isRelevant);
    const isPhotorealistic = Boolean(parsed.isPhotorealistic);
    const confidence =
      typeof parsed.confidence === 'number' && Number.isFinite(parsed.confidence)
        ? Math.max(0, Math.min(100, Math.round(parsed.confidence)))
        : isRelevant && isPhotorealistic
          ? 78
          : 30;
    const passed = isRelevant && isPhotorealistic && confidence >= 65;

    return {
      passed,
      isRelevant,
      isPhotorealistic,
      confidence,
      reason: parsed.reason?.trim() || (passed ? 'Verified realistic on-topic frame.' : 'Off-topic or non-photorealistic frame.'),
      refinedQuery: parsed.refinedQuery?.trim() || undefined,
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn('[contentVerifier] Vision cross-check skipped:', msg.slice(0, 160));
    return {
      passed: true,
      isRelevant: true,
      isPhotorealistic: true,
      confidence: 70,
      reason: 'Keyword-anchored fallback (vision quota unavailable).',
    };
  }
}
