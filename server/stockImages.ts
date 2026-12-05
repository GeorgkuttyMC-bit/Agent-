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
}

const NOISE_TITLE_PATTERN =
  /(flag[_ ]of|coat[_ ]of[_ ]arms|locator[_ ]map|location[_ ]map|diagram|chart|logo|icon|emblem|seal[_ ]of|signature|blank[_ ]map|\.svg$|\.pdf$|\.tif$)/i;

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
    if (buf.length < 3000 || buf.length > 340_000) {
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
  )}&gsrnamespace=6&gsrlimit=6&prop=imageinfo&iiprop=url|mime|size&iiurlwidth=640&format=json`;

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
    candidates.push({
      downloadUrl,
      sourceUrl: ii.descriptionurl || `https://commons.wikimedia.org/wiki/${encodeURIComponent(page.title || '')}`,
      title: title.replace(/\.[a-z0-9]+$/i, '').replace(/[_-]+/g, ' ').slice(0, 80),
      credit: 'Wikimedia Commons',
    });
  }
  return candidates;
}

async function searchWikipediaImages(query: string): Promise<CandidateImage[]> {
  const endpoint = `https://en.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(
    query
  )}&gsrlimit=5&prop=pageimages|info&inprop=url&pithumbsize=640&format=json&origin=*`;

  interface WpResponse {
    query?: {
      pages?: Record<
        string,
        {
          title?: string;
          index?: number;
          fullurl?: string;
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
    candidates.push({
      downloadUrl: thumb,
      sourceUrl: page.fullurl || `https://en.wikipedia.org/wiki/${encodeURIComponent(page.title || '')}`,
      title: (page.title || query).slice(0, 80),
      credit: 'Wikipedia Commons',
    });
  }
  return candidates;
}

async function searchMetArtworks(query: string): Promise<CandidateImage[]> {
  const searchUrl = `https://collectionapi.metmuseum.org/public/collection/v1.1/search?hasImages=true&q=${encodeURIComponent(
    query
  )}`;
  const searchRes = await fetchJsonWithTimeout<{ objectIDs?: number[] | null }>(searchUrl, 3200);
  const ids = (searchRes?.objectIDs || []).slice(0, 4);
  if (ids.length === 0) return [];

  interface MetObj {
    title?: string;
    artistDisplayName?: string;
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
    candidates.push({
      downloadUrl: obj.primaryImageSmall,
      sourceUrl: obj.objectURL || 'https://www.metmuseum.org/art/collection',
      title: `${obj.title || 'Artwork'}${obj.artistDisplayName ? ` · ${obj.artistDisplayName}` : ''}`.slice(0, 80),
      credit: 'The Met Open Access',
    });
  }
  return candidates;
}

export async function findArtisticStockImage(params: {
  queries: string[];
  fallbackQuery: string;
  preferFineArt?: boolean;
  usedUrls?: Set<string>;
}): Promise<StockImageResult | null> {
  const uniqueQueries = Array.from(
    new Set(
      [...params.queries, params.fallbackQuery]
        .map((q) => q.replace(/[^\p{L}\p{N}\s-]/gu, ' ').trim())
        .filter((q) => q.length >= 3)
    )
  ).slice(0, 4);

  for (const query of uniqueQueries) {
    // Query Wikimedia, Wikipedia, and Met Open Access in parallel; prioritize
    // content-accurate Wikimedia/Wikipedia matches first, then Met fine-art fallback.
    const [wmList, wpList, metList] = await Promise.all([
      searchWikimediaCommons(query),
      searchWikipediaImages(query),
      params.preferFineArt ? searchMetArtworks(query) : Promise.resolve([]),
    ]);

    const orderedPool = [...wmList, ...wpList, ...metList];

    for (const candidate of orderedPool) {
      if (params.usedUrls?.has(candidate.downloadUrl)) continue;
      params.usedUrls?.add(candidate.downloadUrl);
      const dataUrl = await downloadImageAsDataUrl(candidate.downloadUrl);
      if (dataUrl) {
        return {
          dataUrl,
          credit: candidate.credit,
          title: candidate.title,
          sourceUrl: candidate.sourceUrl,
          queryUsed: query,
        };
      }
    }
  }

  // Final pass with Met Open Access even if preferFineArt was false
  if (!params.preferFineArt && uniqueQueries[0]) {
    const metFallback = await searchMetArtworks(uniqueQueries[0]);
    for (const candidate of metFallback) {
      if (params.usedUrls?.has(candidate.downloadUrl)) continue;
      params.usedUrls?.add(candidate.downloadUrl);
      const dataUrl = await downloadImageAsDataUrl(candidate.downloadUrl);
      if (dataUrl) {
        return {
          dataUrl,
          credit: candidate.credit,
          title: candidate.title,
          sourceUrl: candidate.sourceUrl,
          queryUsed: uniqueQueries[0],
        };
      }
    }
  }

  return null;
}

export interface StockVideoResult {
  videoUrl: string;
  title: string;
  pageUrl: string;
  credit: string;
  queryUsed: string;
}

const NOISE_VIDEO_PATTERN =
  /(interview|speech|lecture|conference|press|election|speaking|webinar|seminar|presentation|news[_ ]conference|podcast|debate|parliament|hearing|briefing|symposium|panel[_ ]discussion|q&a|q_and_a)/i;

const SPACE_VIDEO_HINT = /(space|galaxy|nebula|planet|star|telescope|nasa|orbit|mars|moon|cosmos|universe|solar|launch)/i;

async function searchWikimediaVideos(query: string): Promise<Array<StockVideoResult>> {
  const endpoint = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(
    `filetype:video ${query}`
  )}&gsrnamespace=6&gsrlimit=6&prop=videoinfo&viprop=url|mime|size|duration|derivatives&format=json`;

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

  const results: StockVideoResult[] = [];
  for (const page of pages) {
    const rawTitle = (page.title || '').replace(/^File:/i, '');
    if (!rawTitle || NOISE_TITLE_PATTERN.test(rawTitle) || NOISE_VIDEO_PATTERN.test(rawTitle)) continue;

    const vi = page.videoinfo?.[0];
    if (!vi) continue;
    if ((vi.duration ?? 0) < 3) continue;

    const derivs = vi.derivatives || [];
    // Prefer 480p or 720p WebM VP9 derivatives for fast CORS-enabled streaming & FFmpeg compat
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
    // Strip optional tracking query params Wikimedia sometimes attaches on originals
    const cleanUrl = videoUrl.split('?')[0];
    if (!cleanUrl.endsWith('.webm') && !cleanUrl.endsWith('.mp4')) continue;

    results.push({
      videoUrl: cleanUrl,
      title: rawTitle.replace(/\.[a-z0-9]+$/i, '').replace(/[_-]+/g, ' ').slice(0, 80),
      pageUrl: vi.descriptionurl || `https://commons.wikimedia.org/wiki/${encodeURIComponent(page.title || '')}`,
      credit: 'Wikimedia Commons Video',
      queryUsed: query,
    });
  }
  return results;
}

async function searchNasaVideos(query: string): Promise<Array<StockVideoResult>> {
  const endpoint = `https://images-api.nasa.gov/search?q=${encodeURIComponent(query)}&media_type=video&page_size=3`;
  interface NasaSearchResp {
    collection?: {
      items?: Array<{
        href?: string;
        data?: Array<{ title?: string; nasa_id?: string }>;
      }>;
    };
  }
  const data = await fetchJsonWithTimeout<NasaSearchResp>(endpoint, 3200);
  const items = (data?.collection?.items || []).slice(0, 2);
  const results: StockVideoResult[] = [];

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
      results.push({
        videoUrl: httpsUrl,
        title: (meta?.title || query).slice(0, 80),
        pageUrl: meta?.nasa_id ? `https://images.nasa.gov/details/${encodeURIComponent(meta.nasa_id)}` : 'https://images.nasa.gov',
        credit: 'NASA Video Archive',
        queryUsed: query,
      });
    })
  );
  return results;
}

export async function findFreeStockVideo(params: {
  queries: string[];
  fallbackQuery: string;
  usedVideoUrls?: Set<string>;
  requireCors?: boolean;
}): Promise<StockVideoResult | null> {
  const uniqueQueries = Array.from(
    new Set(
      [...params.queries, params.fallbackQuery]
        .map((q) => q.replace(/[^\p{L}\p{N}\s-]/gu, ' ').trim())
        .filter((q) => q.length >= 3)
    )
  ).slice(0, 4);

  for (const query of uniqueQueries) {
    const useNasa = !params.requireCors && SPACE_VIDEO_HINT.test(query);
    const [wmVideos, nasaVideos] = await Promise.all([
      searchWikimediaVideos(query),
      useNasa ? searchNasaVideos(query) : Promise.resolve([]),
    ]);
    // Always prefer Wikimedia Commons VP9 WebM first (verified Access-Control-Allow-Origin: *)
    const pool = [...wmVideos, ...nasaVideos];
    for (const candidate of pool) {
      if (params.usedVideoUrls?.has(candidate.videoUrl)) continue;
      params.usedVideoUrls?.add(candidate.videoUrl);
      return candidate;
    }
  }
  return null;
}
