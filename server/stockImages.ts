const USER_AGENT = 'SceneFlowStudio/1.0 (https://sceneflow.local)';

const ALLOWED_IMAGE_HOSTS = new Set([
  'upload.wikimedia.org',
  'thumb.wikimedia.org',
  'images.metmuseum.org',
  'commons.wikimedia.org',
  'images-assets.nasa.gov',
]);

export interface StockImageResult {
  dataUrl: string;
  credit: string;
  title: string;
  sourceUrl: string;
  queryUsed: string;
}

interface CandidateImage {
  downloadUrl: string;
  sourceUrl: string;
  title: string;
  credit: string;
  searchContext: string;
}

const NOISE_TITLE_PATTERN =
  /(flag[_ ]of|coat[_ ]of[_ ]arms|locator[_ ]map|location[_ ]map|diagram|chart|graph|logo|icon|emblem|seal[_ ]of|signature|blank[_ ]map|screenshot|wikisource|wikimedia|wikipedia|qr[_ ]code|barcode|book[_ ]cover|title[_ ]page|\.svg$|\.pdf$|\.tif$)/i;

const NOISE_VIDEO_PATTERN =
  /(interview|speech|lecture|conference|press|election|speaking|webinar|seminar|presentation|news[_ ]conference|podcast|debate|parliament|hearing|briefing|symposium|panel[_ ]discussion|talk[_ ]show|vlog|unboxing|screencast|tutorial|q&a|q_and_a)/i;

const SPACE_VIDEO_HINT =
  /(space|galaxy|nebula|planet|star|telescope|nasa|orbit|mars|moon|cosmos|universe|solar|launch|webb|jwst|hubble|satellite|astronaut)/i;

const STOP_AND_GENERIC_WORDS = new Set([
  'the',
  'and',
  'for',
  'with',
  'from',
  'into',
  'that',
  'this',
  'what',
  'when',
  'where',
  'which',
  'about',
  'their',
  'there',
  'these',
  'those',
  'through',
  'across',
  'under',
  'over',
  'after',
  'before',
  'during',
  'between',
  'using',
  'used',
  'only',
  'also',
  'such',
  'more',
  'most',
  'some',
  'many',
  'much',
  'very',
  'how',
  'why',
  'who',
  'scene',
  'video',
  'film',
  'movie',
  'clip',
  'footage',
  'image',
  'photo',
  'picture',
  'still',
  'shot',
  'view',
  'angle',
  'close',
  'wide',
  'pan',
  'zoom',
  'camera',
  'slow',
  'fast',
  'motion',
  'cinematic',
  'realistic',
  'photorealistic',
  'dramatic',
  'golden',
  'hour',
  'light',
  'lighting',
  'dark',
  'shadow',
  'glow',
  'warm',
  'cool',
  'color',
  'style',
  'art',
  'history',
  'historical',
  'ancient',
  'modern',
  'world',
  'story',
  'documentary',
  'overview',
  'background',
  'abstract',
  'effect',
  'atmosphere',
  'landscape',
  'aerial',
  'time',
  'lapse',
  'timelapse',
]);

function extractKeywords(text: string): string[] {
  return Array.from(
    new Set(
      (text || '')
        .toLowerCase()
        .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
        .split(/[\s_-]+/)
        .map((w) => w.trim())
        .filter((w) => w.length >= 3 && !STOP_AND_GENERIC_WORDS.has(w))
    )
  );
}

function stripHtml(raw: string | undefined): string {
  return (raw || '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function computeRelevanceScore(
  candidateText: string,
  queryKeywords: string[],
  anchorKeywords: string[]
): number {
  const haystackWords = extractKeywords(candidateText);
  if (haystackWords.length === 0) return 0;

  const haystackSet = new Set(haystackWords);
  const haystackStr = ` ${haystackWords.join(' ')} `;

  const matchesTerm = (kw: string): boolean => {
    if (haystackSet.has(kw)) return true;
    if (kw.length >= 5 && haystackStr.includes(` ${kw.slice(0, -1)}`)) return true;
    if (kw.length >= 6) {
      const stem = kw.slice(0, 6);
      for (const hw of haystackWords) {
        if (hw.length >= 6 && hw.startsWith(stem)) return true;
      }
    }
    return false;
  };

  let queryHits = 0;
  for (const kw of queryKeywords) {
    if (matchesTerm(kw)) queryHits++;
  }

  let anchorHits = 0;
  for (const kw of anchorKeywords) {
    if (matchesTerm(kw)) anchorHits++;
  }

  // Strict subject-relevance gate:
  // When subject anchors exist, the candidate MUST hit at least one subject anchor
  // AND at least one query keyword (unless the query itself hits >=2 anchors).
  if (anchorKeywords.length > 0) {
    if (anchorHits === 0) return 0;
    if (queryHits === 0 && anchorHits < 2) return 0;
  } else if (queryHits === 0) {
    return 0;
  }

  return anchorHits * 4 + queryHits * 2;
}

function isSafeImageHost(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return (
      ALLOWED_IMAGE_HOSTS.has(host) ||
      host.endsWith('.wikimedia.org') ||
      host.endsWith('.metmuseum.org')
    );
  } catch {
    return false;
  }
}

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 3500): Promise<T | null> {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
      signal: ac.signal,
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function downloadImageAsDataUrl(imageUrl: string, timeoutMs = 4000): Promise<string | null> {
  if (!isSafeImageHost(imageUrl)) return null;
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await fetch(imageUrl, {
      headers: { 'User-Agent': USER_AGENT },
      signal: ac.signal,
    });
    if (!res.ok) return null;
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (!ct.startsWith('image/jpeg') && !ct.startsWith('image/png') && !ct.startsWith('image/webp')) {
      return null;
    }
    const buf = Buffer.from(await res.arrayBuffer());
    // Keep image size bounded for fast SVG/Canvas rendering and Vercel JSON response limits
    if (buf.length < 3000 || buf.length > 420_000) {
      return null;
    }
    const mime = ct.split(';')[0].trim();
    return `data:${mime};base64,${buf.toString('base64')}`;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function searchWikimediaCommons(query: string): Promise<CandidateImage[]> {
  const endpoint = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(
    query
  )}&gsrnamespace=6&gsrlimit=12&prop=imageinfo&iiprop=url|mime|size|extmetadata&iiurlwidth=800&format=json`;

  interface WmResponse {
    query?: {
      pages?: Record<
        string,
        {
          title?: string;
          index?: number;
          imageinfo?: Array<{
            thumburl?: string;
            url?: string;
            descriptionurl?: string;
            mime?: string;
            width?: number;
            height?: number;
            extmetadata?: {
              ObjectName?: { value?: string };
              ImageDescription?: { value?: string };
              Categories?: { value?: string };
            };
          }>;
        }
      >;
    };
  }

  const data = await fetchJsonWithTimeout<WmResponse>(endpoint);
  const pages = Object.values(data?.query?.pages || {}).sort(
    (a, b) => (a.index ?? 99) - (b.index ?? 99)
  );

  const candidates: CandidateImage[] = [];
  for (const page of pages) {
    const title = (page.title || '').replace(/^File:/i, '');
    const ii = page.imageinfo?.[0];
    if (!ii) continue;
    if (NOISE_TITLE_PATTERN.test(title)) continue;
    const mime = (ii.mime || '').toLowerCase();
    if (mime !== 'image/jpeg' && mime !== 'image/png' && mime !== 'image/webp') continue;
    if ((ii.width || 0) < 400 || (ii.height || 0) < 260) continue;

    const downloadUrl = ii.thumburl || ii.url;
    if (!downloadUrl || !isSafeImageHost(downloadUrl)) continue;
    const cleanTitle = title.replace(/\.[a-z0-9]+$/i, '').replace(/[_-]+/g, ' ').slice(0, 80);
    const metaDesc = [
      stripHtml(ii.extmetadata?.ObjectName?.value),
      stripHtml(ii.extmetadata?.ImageDescription?.value).slice(0, 260),
      stripHtml(ii.extmetadata?.Categories?.value).slice(0, 220),
    ]
      .filter(Boolean)
      .join(' ');

    candidates.push({
      downloadUrl,
      sourceUrl: ii.descriptionurl || `https://commons.wikimedia.org/wiki/${encodeURIComponent(page.title || '')}`,
      title: cleanTitle,
      credit: 'Wikimedia Commons',
      searchContext: `${cleanTitle} ${metaDesc}`,
    });
  }
  return candidates;
}

async function searchWikipediaImages(query: string): Promise<CandidateImage[]> {
  const endpoint = `https://en.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(
    query
  )}&gsrlimit=6&prop=pageimages|extracts|info&exintro=1&explaintext=1&exchars=260&inprop=url&pithumbsize=800&format=json&origin=*`;

  interface WpResponse {
    query?: {
      pages?: Record<
        string,
        {
          pageid?: number;
          title?: string;
          index?: number;
          fullurl?: string;
          extract?: string;
          thumbnail?: {
            source?: string;
            width?: number;
            height?: number;
          };
        }
      >;
    };
  }

  const data = await fetchJsonWithTimeout<WpResponse>(endpoint);
  const pages = Object.values(data?.query?.pages || {}).sort(
    (a, b) => (a.index ?? 99) - (b.index ?? 99)
  );

  const candidates: CandidateImage[] = [];
  for (const page of pages) {
    const thumb = page.thumbnail?.source;
    if (!thumb || !isSafeImageHost(thumb)) continue;
    if (NOISE_TITLE_PATTERN.test(thumb) || NOISE_TITLE_PATTERN.test(page.title || '')) continue;
    if ((page.thumbnail?.width || 0) < 350 || (page.thumbnail?.height || 0) < 240) continue;
    const cleanTitle = (page.title || query).slice(0, 80);
    candidates.push({
      downloadUrl: thumb,
      sourceUrl: page.fullurl || `https://en.wikipedia.org/wiki/${encodeURIComponent(page.title || '')}`,
      title: cleanTitle,
      credit: 'Wikipedia Commons',
      searchContext: `${cleanTitle} ${page.extract || ''}`,
    });
  }

  // Pull additional in-article photos from the top matching Wikipedia page
  const topPage = pages[0];
  if (topPage?.title) {
    const galleryEndpoint = `https://en.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(
      topPage.title
    )}&generator=images&gimlimit=10&prop=imageinfo&iiprop=url|mime|size|extmetadata&iiurlwidth=800&format=json&origin=*`;
    interface WpGalleryResp {
      query?: {
        pages?: Record<
          string,
          {
            title?: string;
            imageinfo?: Array<{
              thumburl?: string;
              url?: string;
              descriptionurl?: string;
              mime?: string;
              width?: number;
              height?: number;
              extmetadata?: {
                ObjectName?: { value?: string };
                ImageDescription?: { value?: string };
              };
            }>;
          }
        >;
      };
    }
    const gData = await fetchJsonWithTimeout<WpGalleryResp>(galleryEndpoint, 3000);
    for (const gPage of Object.values(gData?.query?.pages || {})) {
      const rawTitle = (gPage.title || '').replace(/^File:/i, '');
      if (!rawTitle || NOISE_TITLE_PATTERN.test(rawTitle)) continue;
      const ii = gPage.imageinfo?.[0];
      if (!ii) continue;
      const mime = (ii.mime || '').toLowerCase();
      if (mime !== 'image/jpeg' && mime !== 'image/png' && mime !== 'image/webp') continue;
      if ((ii.width || 0) < 420 || (ii.height || 0) < 280) continue;
      const dl = ii.thumburl || ii.url;
      if (!dl || !isSafeImageHost(dl)) continue;
      const cleanTitle = rawTitle.replace(/\.[a-z0-9]+$/i, '').replace(/[_-]+/g, ' ').slice(0, 80);
      const desc = `${stripHtml(ii.extmetadata?.ObjectName?.value)} ${stripHtml(ii.extmetadata?.ImageDescription?.value).slice(0, 220)}`;
      candidates.push({
        downloadUrl: dl,
        sourceUrl: ii.descriptionurl || topPage.fullurl || 'https://en.wikipedia.org',
        title: cleanTitle,
        credit: 'Wikimedia Commons',
        searchContext: `${topPage.title} ${cleanTitle} ${desc}`,
      });
    }
  }

  return candidates;
}

async function searchMetArtworks(query: string): Promise<CandidateImage[]> {
  const searchUrl = `https://collectionapi.metmuseum.org/public/collection/v1/search?hasImages=true&q=${encodeURIComponent(
    query
  )}`;
  const searchRes = await fetchJsonWithTimeout<{ objectIDs?: number[] | null }>(searchUrl, 3200);
  const ids = (searchRes?.objectIDs || []).slice(0, 4);
  if (ids.length === 0) return [];

  interface MetObj {
    title?: string;
    artistDisplayName?: string;
    culture?: string;
    classification?: string;
    department?: string;
    primaryImageSmall?: string;
    objectURL?: string;
  }

  const objs = await Promise.all(
    ids.map((id) =>
      fetchJsonWithTimeout<MetObj>(
        `https://collectionapi.metmuseum.org/public/collection/v1/objects/${id}`,
        3000
      )
    )
  );

  const candidates: CandidateImage[] = [];
  for (const obj of objs) {
    if (!obj?.primaryImageSmall || !isSafeImageHost(obj.primaryImageSmall)) continue;
    const cleanTitle = `${obj.title || 'Artwork'}${obj.artistDisplayName ? ` · ${obj.artistDisplayName}` : ''}`.slice(0, 80);
    candidates.push({
      downloadUrl: obj.primaryImageSmall,
      sourceUrl: obj.objectURL || 'https://www.metmuseum.org/art/collection',
      title: cleanTitle,
      credit: 'The Met Open Access',
      searchContext: `${cleanTitle} ${obj.culture || ''} ${obj.classification || ''} ${obj.department || ''}`,
    });
  }
  return candidates;
}

export async function findSubjectStockImages(params: {
  queries: string[];
  fallbackQuery?: string;
  subjectAnchors?: string[];
  preferFineArt?: boolean;
  usedUrls?: Set<string>;
  maxResults?: number;
}): Promise<StockImageResult[]> {
  const maxResults = Math.max(1, Math.min(3, params.maxResults ?? 2));
  const anchorKeywords = extractKeywords((params.subjectAnchors || []).join(' '));
  const rawQueries = params.fallbackQuery
    ? [...params.queries, params.fallbackQuery]
    : [...params.queries];

  const uniqueQueries = Array.from(
    new Set(
      rawQueries
        .map((q) => q.replace(/[^\p{L}\p{N}\s-]/gu, ' ').trim())
        .filter((q) => q.length >= 3)
    )
  ).slice(0, 4);

  const results: StockImageResult[] = [];

  for (const query of uniqueQueries) {
    if (results.length >= maxResults) break;
    const queryKeywords = extractKeywords(query);
    if (queryKeywords.length === 0) continue;

    const [wmList, wpList, metList] = await Promise.all([
      searchWikimediaCommons(query),
      searchWikipediaImages(query),
      params.preferFineArt ? searchMetArtworks(query) : Promise.resolve([]),
    ]);

    const scoredPool = [...wmList, ...wpList, ...metList]
      .map((candidate) => ({
        candidate,
        score: computeRelevanceScore(candidate.searchContext, queryKeywords, anchorKeywords),
      }))
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score);

    for (const { candidate } of scoredPool) {
      if (results.length >= maxResults) break;
      if (params.usedUrls?.has(candidate.downloadUrl)) continue;
      params.usedUrls?.add(candidate.downloadUrl);
      const dataUrl = await downloadImageAsDataUrl(candidate.downloadUrl);
      if (dataUrl) {
        results.push({
          dataUrl,
          credit: candidate.credit,
          title: candidate.title,
          sourceUrl: candidate.sourceUrl,
          queryUsed: query,
        });
      }
    }
  }

  return results;
}

export async function findArtisticStockImage(params: {
  queries: string[];
  fallbackQuery?: string;
  subjectAnchors?: string[];
  preferFineArt?: boolean;
  usedUrls?: Set<string>;
}): Promise<StockImageResult | null> {
  const matches = await findSubjectStockImages({ ...params, maxResults: 1 });
  return matches[0] ?? null;
}

export interface StockVideoResult {
  videoUrl: string;
  title: string;
  pageUrl: string;
  credit: string;
  queryUsed: string;
}

interface ScoredVideoCandidate extends StockVideoResult {
  searchContext: string;
}

async function searchWikimediaVideos(query: string): Promise<Array<ScoredVideoCandidate>> {
  const endpoint = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(
    `filetype:video ${query}`
  )}&gsrnamespace=6&gsrlimit=8&prop=videoinfo&viprop=url|mime|size|duration|derivatives|extmetadata&format=json`;

  interface WmVideoResp {
    query?: {
      pages?: Record<
        string,
        {
          title?: string;
          index?: number;
          videoinfo?: Array<{
            url?: string;
            descriptionurl?: string;
            mime?: string;
            size?: number;
            duration?: number;
            extmetadata?: {
              ObjectName?: { value?: string };
              ImageDescription?: { value?: string };
              Categories?: { value?: string };
            };
            derivatives?: Array<{
              src?: string;
              type?: string;
              width?: number;
              height?: number;
            }>;
          }>;
        }
      >;
    };
  }

  const data = await fetchJsonWithTimeout<WmVideoResp>(endpoint, 3800);
  const pages = Object.values(data?.query?.pages || {}).sort(
    (a, b) => (a.index ?? 99) - (b.index ?? 99)
  );

  const results: ScoredVideoCandidate[] = [];
  for (const page of pages) {
    const rawTitle = (page.title || '').replace(/^File:/i, '');
    if (!rawTitle || NOISE_TITLE_PATTERN.test(rawTitle) || NOISE_VIDEO_PATTERN.test(rawTitle)) continue;

    const vi = page.videoinfo?.[0];
    if (!vi) continue;
    if ((vi.duration ?? 0) < 3) continue;

    const derivs = vi.derivatives || [];
    const preferredDeriv =
      derivs.find((d) => d.type?.includes('webm') && (d.width || 0) >= 640 && (d.width || 0) <= 1280) ||
      derivs.find((d) => d.type?.includes('webm') && (d.width || 0) >= 360) ||
      derivs.find((d) => d.type?.includes('webm')) ||
      (vi.mime?.includes('webm') || vi.mime?.includes('mp4')
        ? (vi.size ?? 0) <= 22_000_000
          ? { src: vi.url }
          : undefined
        : undefined);

    const videoUrl = preferredDeriv?.src;
    if (!videoUrl || !isSafeImageHost(videoUrl)) continue;
    const cleanUrl = videoUrl.split('?')[0];
    if (!cleanUrl.endsWith('.webm') && !cleanUrl.endsWith('.mp4')) continue;

    const cleanTitle = rawTitle.replace(/\.[a-z0-9]+$/i, '').replace(/[_-]+/g, ' ').slice(0, 80);
    const metaDesc = [
      stripHtml(vi.extmetadata?.ObjectName?.value),
      stripHtml(vi.extmetadata?.ImageDescription?.value).slice(0, 260),
      stripHtml(vi.extmetadata?.Categories?.value).slice(0, 220),
    ]
      .filter(Boolean)
      .join(' ');

    if (NOISE_VIDEO_PATTERN.test(metaDesc)) continue;

    results.push({
      videoUrl: cleanUrl,
      title: cleanTitle,
      pageUrl: vi.descriptionurl || `https://commons.wikimedia.org/wiki/${encodeURIComponent(page.title || '')}`,
      credit: 'Wikimedia Commons Video',
      queryUsed: query,
      searchContext: `${cleanTitle} ${metaDesc}`,
    });
  }
  return results;
}

async function searchNasaVideos(query: string): Promise<Array<ScoredVideoCandidate>> {
  const endpoint = `https://images-api.nasa.gov/search?q=${encodeURIComponent(query)}&media_type=video&page_size=4`;
  interface NasaSearchResp {
    collection?: {
      items?: Array<{
        href?: string;
        data?: Array<{ title?: string; nasa_id?: string; description?: string; keywords?: string[] }>;
      }>;
    };
  }
  const data = await fetchJsonWithTimeout<NasaSearchResp>(endpoint, 3200);
  const items = (data?.collection?.items || []).slice(0, 3);
  const results: ScoredVideoCandidate[] = [];

  await Promise.all(
    items.map(async (item) => {
      if (!item.href) return;
      const manifest = await fetchJsonWithTimeout<string[]>(item.href, 2800);
      if (!Array.isArray(manifest)) return;
      const mp4 =
        manifest.find((u) => /~medium\.mp4$/i.test(u)) ||
        manifest.find((u) => /~small\.mp4$/i.test(u)) ||
        manifest.find((u) => /\.mp4$/i.test(u));
      if (!mp4) return;
      const httpsUrl = mp4.replace(/^http:\/\//i, 'https://');
      if (!isSafeImageHost(httpsUrl)) return;
      const meta = item.data?.[0];
      if (NOISE_VIDEO_PATTERN.test(meta?.title || '')) return;
      const cleanTitle = (meta?.title || query).slice(0, 80);
      results.push({
        videoUrl: httpsUrl,
        title: cleanTitle,
        pageUrl: meta?.nasa_id ? `https://images.nasa.gov/details/${encodeURIComponent(meta.nasa_id)}` : 'https://images.nasa.gov',
        credit: 'NASA Video Archive',
        queryUsed: query,
        searchContext: `${cleanTitle} ${meta?.description || ''} ${(meta?.keywords || []).join(' ')}`,
      });
    })
  );
  return results;
}

export async function findFreeStockVideo(params: {
  queries: string[];
  fallbackQuery?: string;
  subjectAnchors?: string[];
  usedVideoUrls?: Set<string>;
  requireCors?: boolean;
}): Promise<StockVideoResult | null> {
  const anchorKeywords = extractKeywords((params.subjectAnchors || []).join(' '));
  const rawQueries = params.fallbackQuery
    ? [...params.queries, params.fallbackQuery]
    : [...params.queries];

  const uniqueQueries = Array.from(
    new Set(
      rawQueries
        .map((q) => q.replace(/[^\p{L}\p{N}\s-]/gu, ' ').trim())
        .filter((q) => q.length >= 3)
    )
  ).slice(0, 4);

  for (const query of uniqueQueries) {
    const queryKeywords = extractKeywords(query);
    if (queryKeywords.length === 0) continue;

    const useNasa = !params.requireCors && SPACE_VIDEO_HINT.test(`${query} ${(params.subjectAnchors || []).join(' ')}`);
    const [wmVideos, nasaVideos] = await Promise.all([
      searchWikimediaVideos(query),
      useNasa ? searchNasaVideos(query) : Promise.resolve([]),
    ]);

    const scoredPool = [...wmVideos, ...nasaVideos]
      .map((candidate) => ({
        candidate,
        score: computeRelevanceScore(candidate.searchContext, queryKeywords, anchorKeywords),
      }))
      .filter((entry) => entry.score > 0)
      .sort((a, b) => b.score - a.score);

    for (const { candidate } of scoredPool) {
      if (params.usedVideoUrls?.has(candidate.videoUrl)) continue;
      params.usedVideoUrls?.add(candidate.videoUrl);
      return {
        videoUrl: candidate.videoUrl,
        title: candidate.title,
        pageUrl: candidate.pageUrl,
        credit: candidate.credit,
        queryUsed: candidate.queryUsed,
      };
    }
  }
  return null;
}
