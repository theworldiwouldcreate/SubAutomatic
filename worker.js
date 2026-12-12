/**
 * SubAutomatic v4.3 — Precision Background Auto-Sync + Syllable-Paced Lyric Spotlight
 * Languages: English, Telugu, Hindi, Tamil
 * Sources: OpenSubtitles v3 + OpenSubtitles Mirror + Gestdown (Addic7ed)
 */

const OPENSUBS_V3_BASE = "https://opensubtitles-v3.strem.io";
const OPENSUBS_MIRROR_BASE = "https://opensubtitles.strem.fun";
const GESTDOWN_BASE = "https://api.gestdown.info";

const LANGUAGES = [
  { code: "eng", aliases: ["eng", "en"], gestdown: "English", name: "English", region: "GLOBAL · DEFAULT" },
  { code: "tel", aliases: ["tel", "te"], gestdown: "Telugu", name: "Telugu", region: "INDIA · SOUTH" },
  { code: "hin", aliases: ["hin", "hi"], gestdown: "Hindi", name: "Hindi", region: "INDIA · NORTH" },
  { code: "tam", aliases: ["tam", "ta"], gestdown: "Tamil", name: "Tamil", region: "INDIA · SOUTH" }
];

const DEFAULT_CONFIG = {
  lyricMode: false,
  langs: ["eng", "tel"],
  backup: true,
  sdh: false,
  topPos: false
};

const STOP_WORDS = new Set([
  "that", "this", "with", "what", "your", "have", "just", "know", "like",
  "here", "there", "they", "them", "their", "from", "were", "been", "will",
  "would", "could", "should", "about", "into", "more", "some", "very", "when",
  "where", "which", "who", "whom", "whose", "why", "how", "all", "any", "both",
  "each", "few", "most", "other", "such", "only", "own", "same", "than", "too",
  "can", "did", "does", "doing", "done", "had", "has", "having", "are", "was",
  "for", "not", "but", "and", "the", "you", "she", "him", "her", "his", "its",
  "our", "out", "now", "way", "well", "yeah", "okay", "right", "come", "going"
]);

const WATERMARK_PATTERNS = [
  /opensubtitles/i,
  /subtitles?\s+by/i,
  /synced\s+by/i,
  /encoded\s+by/i,
  /captions?\s+by/i,
  /downloaded\s+from/i,
  /subdl\.com/i,
  /subscene/i,
  /addic7ed/i,
  /gestdown/i,
  /www\.[a-z0-9-]+\.[a-z]{2,}/i,
  /https?:\/\//i
];

const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type"
};

export default {
  async fetch(request, env, ctx) {
    if (request.method === "OPTIONS") {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    const pathname = url.pathname;

    try {
      // 1. Configuration Page
      if (pathname === "/" || pathname === "/configure") {
        return htmlResponse(renderConfigPage(DEFAULT_CONFIG));
      }

      const configPageMatch = pathname.match(/^\/([^/]+)\/configure\/?$/);
      if (configPageMatch) {
        const cfg = decodeConfig(configPageMatch[1]);
        return htmlResponse(renderConfigPage(cfg));
      }

      // 2. Manifest
      if (pathname === "/manifest.json") {
        return jsonResponse(buildManifest(DEFAULT_CONFIG));
      }

      const manifestMatch = pathname.match(/^\/([^/]+)\/manifest\.json$/);
      if (manifestMatch) {
        const cfg = decodeConfig(manifestMatch[1]);
        return jsonResponse(buildManifest(cfg));
      }

      // 3. Subtitles Endpoint
      const subMatch = pathname.match(
        /^(?:\/([^/]+))?\/subtitles\/(movie|series)\/([^/]+?)(?:\/([^/]+))?\.json$/
      );
      if (subMatch) {
        const [, rawCfg, type, rawId, rawExtra] = subMatch;
        const cfg = rawCfg ? decodeConfig(rawCfg) : DEFAULT_CONFIG;
        const extra = parseExtraArgs(rawExtra, url.searchParams);
        return await handleSubtitles(url, type, decodeURIComponent(rawId), extra, cfg);
      }

      // 4. Shifted / Animated WebVTT Delivery Endpoint
      if (pathname === "/sub.vtt") {
        return await handleVttDelivery(request, url, ctx);
      }

      return jsonResponse({ error: "Not Found" }, 404);
    } catch (err) {
      return jsonResponse({ subtitles: [], error: err.message }, 200);
    }
  }
};

/* -------------------------------------------------------------------------- */
/*  Config Encoding & Separate Manifest Generation                            */
/* -------------------------------------------------------------------------- */

function decodeConfig(encoded) {
  try {
    const json = atob(encoded.replace(/-/g, "+").replace(/_/g, "/"));
    const parsed = JSON.parse(json);
    const validCodes = new Set(LANGUAGES.map((l) => l.code));
    const langs = Array.isArray(parsed.langs)
      ? parsed.langs.filter((c) => validCodes.has(c))
      : DEFAULT_CONFIG.langs;

    return {
      lyricMode: Boolean(parsed.lyricMode),
      langs: langs.length > 0 ? langs : ["eng"],
      backup: parsed.backup !== false,
      sdh: Boolean(parsed.sdh),
      topPos: Boolean(parsed.topPos)
    };
  } catch {
    return DEFAULT_CONFIG;
  }
}

function buildManifest(cfg) {
  const activeNames = cfg.langs
    .map((code) => LANGUAGES.find((l) => l.code === code)?.name)
    .filter(Boolean)
    .join(", ");

  if (cfg.lyricMode) {
    return {
      id: "community.subautomatic.lyrics",
      version: "4.3.0",
      name: "SubAutomatic Lyrics",
      description: `Syllable-paced word-by-word synced subtitles (${activeNames})`,
      resources: [
        {
          name: "subtitles",
          types: ["movie", "series"],
          idPrefixes: ["tt"],
          extra: [
            { name: "videoHash", isRequired: false },
            { name: "videoSize", isRequired: false },
            { name: "filename", isRequired: false }
          ]
        }
      ],
      types: ["movie", "series"],
      catalogs: [],
      behaviorHints: {
        configurable: true,
        configurationRequired: false
      }
    };
  }

  return {
    id: "community.subautomatic.autosync",
    version: "4.3.0",
    name: "SubAutomatic",
    description: `Precision background auto-syncing subtitles (${activeNames})`,
    resources: [
      {
        name: "subtitles",
        types: ["movie", "series"],
        idPrefixes: ["tt"],
        extra: [
          { name: "videoHash", isRequired: false },
          { name: "videoSize", isRequired: false },
          { name: "filename", isRequired: false }
        ]
      }
    ],
    types: ["movie", "series"],
    catalogs: [],
    behaviorHints: {
      configurable: true,
      configurationRequired: false
    }
  };
}

function parseExtraArgs(rawExtra, searchParams) {
  const extra = {};
  if (rawExtra) {
    const decoded = decodeURIComponent(rawExtra);
    for (const pair of decoded.split("&")) {
      const idx = pair.indexOf("=");
      if (idx > 0) {
        extra[pair.slice(0, idx)] = decodeURIComponent(pair.slice(idx + 1));
      }
    }
  }
  for (const [k, v] of searchParams.entries()) {
    if (!extra[k]) extra[k] = v;
  }
  return extra;
}

/* -------------------------------------------------------------------------- */
/*  Multi-Source Discovery (OpenSubtitles v3 + Mirror + Gestdown)             */
/* -------------------------------------------------------------------------- */

async function fetchAllSources(type, id, extra, cfg) {
  const tasks = [
    fetchStremioSubAddon(OPENSUBS_V3_BASE, "OSv3", type, id, extra),
    fetchStremioSubAddon(OPENSUBS_MIRROR_BASE, "OSMirror", type, id, extra)
  ];

  if (type === "series") {
    tasks.push(fetchGestdownSeries(id, cfg.langs));
  }

  const settled = await Promise.allSettled(tasks);
  const combined = [];
  const seenUrls = new Set();

  for (const res of settled) {
    if (res.status !== "fulfilled" || !Array.isArray(res.value)) continue;
    for (const item of res.value) {
      if (!item || !item.url || seenUrls.has(item.url)) continue;
      seenUrls.add(item.url);
      combined.push(item);
    }
  }

  return combined;
}

async function fetchStremioSubAddon(baseUrl, sourceTag, type, id, extra) {
  const safeId = id
    .split(":")
    .map((part) => encodeURIComponent(part))
    .join(":");

  const params = [];
  if (extra.videoHash) params.push(`videoHash=${encodeURIComponent(extra.videoHash)}`);
  if (extra.videoSize) params.push(`videoSize=${encodeURIComponent(extra.videoSize)}`);
  if (extra.filename) params.push(`filename=${encodeURIComponent(extra.filename)}`);

  const endpoint =
    params.length > 0
      ? `${baseUrl}/subtitles/${type}/${safeId}/${params.join("&")}.json`
      : `${baseUrl}/subtitles/${type}/${safeId}.json`;

  const res = await fetchWithTimeout(endpoint, 4200);
  if (!res || !res.ok) return [];

  const data = await res.json();
  const subs = Array.isArray(data.subtitles) ? data.subtitles : [];
  return subs.map((s) => ({ ...s, source: sourceTag }));
}

async function fetchGestdownSeries(id, targetLangCodes) {
  const parts = id.split(":");
  if (parts.length < 3) return [];
  const [imdbId, season, episode] = parts;
  if (!imdbId.startsWith("tt")) return [];

  const showRes = await fetchWithTimeout(
    `${GESTDOWN_BASE}/shows/external/imdb/${encodeURIComponent(imdbId)}`,
    3000,
    {
      Accept: "application/json",
      Referer: "https://www.gestdown.info/"
    }
  );
  if (!showRes || !showRes.ok) return [];

  const showData = await showRes.json();
  const showUuid = showData?.shows?.[0]?.id;
  if (!showUuid) return [];

  const codesToQuery = new Set(["eng", ...targetLangCodes]);
  const results = [];

  await Promise.all(
    [...codesToQuery].map(async (code) => {
      const langObj = LANGUAGES.find((l) => l.code === code);
      if (!langObj || !langObj.gestdown) return;

      const epUrl = `${GESTDOWN_BASE}/subtitles/get/${encodeURIComponent(
        showUuid
      )}/${encodeURIComponent(season)}/${encodeURIComponent(episode)}/${encodeURIComponent(
        langObj.gestdown
      )}`;
      const epRes = await fetchWithTimeout(epUrl, 3000, {
        Accept: "application/json",
        Referer: "https://www.gestdown.info/"
      });
      if (!epRes || !epRes.ok) return;

      const epData = await epRes.json();
      const matches = Array.isArray(epData?.matchingSubtitles) ? epData.matchingSubtitles : [];

      for (const m of matches.slice(0, 6)) {
        if (m.completed === false || !m.downloadUri) continue;
        const fullUrl = m.downloadUri.startsWith("http")
          ? m.downloadUri
          : `${GESTDOWN_BASE}${m.downloadUri}`;
        results.push({
          id: `gestdown_${m.subtitleId}_${m.version || ""}${m.hearingImpaired ? "_SDH" : ""}`,
          url: fullUrl,
          lang: code,
          source: "Addic7ed"
        });
      }
    })
  );

  return results;
}

/* -------------------------------------------------------------------------- */
/*  Core Pipeline: Streaming WEB-DL Master Lock + Silent Word Regression      */
/* -------------------------------------------------------------------------- */

async function handleSubtitles(url, type, id, extra, cfg) {
  const rawSubs = await fetchAllSources(type, id, extra, cfg);
  if (rawSubs.length === 0) {
    return jsonResponse({ subtitles: [] });
  }

  const streamProfile = extractReleaseProfile(extra.filename || "");

  const normalized = rawSubs
    .filter((s) => s && s.url && s.lang)
    .map((s, index) => {
      const langObj = matchLanguage(s.lang);
      const isSdh = /sdh|hearing|cc|\bhi\b/i.test(`${s.id || ""} ${s.lang || ""} ${s.url || ""}`);
      const profile = extractReleaseProfile(`${s.id || ""} ${s.url || ""}`);
      return {
        index,
        rawId: s.id || `sub_${index}`,
        url: s.url,
        source: s.source || "OSv3",
        rawLang: s.lang.toLowerCase(),
        langObj,
        isSdh,
        profile
      };
    });

  // 1. Gather English reference candidates across all sources
  const engRefs = normalized
    .filter((s) => s.langObj && s.langObj.code === "eng")
    .sort((a, b) => scoreCandidateMatch(b, streamProfile) - scoreCandidateMatch(a, streamProfile))
    .slice(0, 10);

  // 2. Gather target candidates per configured language
  const targetsByLang = new Map();
  const urlsToFetch = new Set(engRefs.map((r) => r.url));

  for (const code of cfg.langs) {
    let pool = normalized.filter((s) => s.langObj && s.langObj.code === code);
    if (!cfg.sdh) {
      const nonSdh = pool.filter((s) => !s.isSdh);
      if (nonSdh.length >= 2) pool = nonSdh;
    }
    if (pool.length === 0) continue;

    pool.sort((a, b) => scoreCandidateMatch(b, streamProfile) - scoreCandidateMatch(a, streamProfile));
    const topCandidates = pool.slice(0, 10);
    targetsByLang.set(code, topCandidates);
    for (const c of topCandidates) urlsToFetch.add(c.url);
  }

  if (engRefs.length === 0) {
    for (const s of normalized.slice(0, 8)) {
      urlsToFetch.add(s.url);
    }
  }

  // 3. Download & parse SRT files in parallel (capped at 18 unique files)
  const cueMap = new Map();
  const sdhContentMap = new Map();
  const fingerprintMap = new Map();
  const fetchList = [...urlsToFetch].slice(0, 18);

  await Promise.all(
    fetchList.map(async (srtUrl) => {
      const text = await fetchSrtText(srtUrl);
      if (text && text.includes("-->")) {
        const cues = parseSRT(text);
        if (cues.length >= 5) {
          cueMap.set(srtUrl, cues);
          sdhContentMap.set(srtUrl, detectSdhFromCues(cues));
          fingerprintMap.set(srtUrl, computeTimingFingerprint(cues));
        }
      }
    })
  );

  // 4. Elect True Streaming (WEB-DL / 23.976fps) Master Reference
  const uniqueEngRefs = deduplicateByFingerprint(
    (engRefs.length > 0 ? engRefs : normalized.slice(0, 8)).filter((r) => cueMap.has(r.url)),
    fingerprintMap
  );
  const masterRef = electTrueStreamingMaster(uniqueEngRefs, cueMap, streamProfile);
  const masterCues = masterRef ? cueMap.get(masterRef.url) || [] : [];
  const masterIndex = masterRef ? buildWordIndex(masterCues) : null;

  const origin = url.origin;
  const outputSubtitles = [];
  const addonLabel = cfg.lyricMode ? "SubAutomatic Lyrics" : "SubAutomatic";

  for (const code of cfg.langs) {
    const langObj = LANGUAGES.find((l) => l.code === code);
    const rawLangCandidates = (targetsByLang.get(code) || []).filter((c) => cueMap.has(c.url));
    const candidates = deduplicateByFingerprint(rawLangCandidates, fingerprintMap);
    if (!langObj || candidates.length === 0) continue;

    const evaluated = [];

    for (const target of candidates) {
      const targetCues = cueMap.get(target.url);
      const isMaster = masterRef && target.url === masterRef.url;
      const detectedSdh = target.isSdh || Boolean(sdhContentMap.get(target.url));

      let syncResult;
      if (isMaster || masterCues.length < 5) {
        const baseAcc = extra.videoHash
          ? 99
          : masterRef && masterRef.peersAligned >= 2
          ? 98
          : streamProfile.cut
          ? 96
          : 95;
        syncResult = {
          offsetMs: 0,
          scale: 1,
          segOffsets: [0, 0, 0, 0],
          accuracy: baseAcc,
          isMaster: true
        };
      } else if (code === "eng" && masterIndex) {
        syncResult = computeWordMatchedSync(
          masterCues,
          masterIndex,
          targetCues,
          Boolean(extra.videoHash)
        );
      } else {
        syncResult = computeCrossLanguageSync(
          masterCues,
          targetCues,
          streamProfile,
          target.profile
        );
      }

      evaluated.push({ target, syncResult, detectedSdh });
    }

    // Sort: non-SDH first (unless SDH enabled), then highest accuracy first
    evaluated.sort((a, b) => {
      if (!cfg.sdh && a.detectedSdh !== b.detectedSdh) {
        return a.detectedSdh ? 1 : -1;
      }
      return b.syncResult.accuracy - a.syncResult.accuracy;
    });

    // Only keep 90%+ tracks whenever at least 2 exist
    const topPool = evaluated.filter((e) => e.syncResult.accuracy >= 90);
    const selectionPool = topPool.length >= 2 ? topPool : evaluated;

    let trackNum = 1;
    for (const { target, syncResult, detectedSdh } of selectionPool) {
      if (trackNum > 3) break;

      const offsetSec = (syncResult.offsetMs / 1000).toFixed(1);
      const sign = syncResult.offsetMs >= 0 ? "+" : "";
      const hasShift =
        Math.abs(syncResult.offsetMs) >= 120 ||
        Math.abs(syncResult.scale - 1) >= 0.0004 ||
        syncResult.segOffsets.some((s) => Math.abs(s) >= 250);

      const syncTag = syncResult.isMaster
        ? "Synced"
        : hasShift
        ? `Auto-Synced (${sign}${offsetSec}s)`
        : "Verified";

      const modeTag = cfg.lyricMode ? `Lyrics · ${syncTag}` : syncTag;
      const sdhTag = detectedSdh ? " [SDH]" : "";
      const badge = `${syncResult.accuracy}% · ${modeTag} · ${target.source}`;

      const hasActFix = syncResult.segOffsets.some((s) => Math.abs(s) >= 250);
      const segParam = hasActFix ? `&seg=${syncResult.segOffsets.join(",")}` : "";
      const posParam = cfg.topPos ? "&pos=top" : "";
      const lyricParam = cfg.lyricMode ? "&lyric=1" : "";

      const syncedVttUrl = `${origin}/sub.vtt?v=43&src=${encodeURIComponent(
        target.url
      )}&offset=${Math.round(syncResult.offsetMs)}&scale=${syncResult.scale.toFixed(
        6
      )}${segParam}${posParam}${lyricParam}`;

      outputSubtitles.push({
        id: `${addonLabel} #${trackNum} · ${badge}${sdhTag}`,
        url: syncedVttUrl,
        lang: `${langObj.name}${sdhTag} · ${addonLabel} #${trackNum} (${badge})`
      });

      trackNum++;
    }

    // Optional untouched Original Raw backup at the bottom (standard mode only)
    if (cfg.backup && !cfg.lyricMode && evaluated.length > 0) {
      const bestRaw = evaluated[0].target;
      const posParam = cfg.topPos ? "&pos=top" : "";
      const origVttUrl = `${origin}/sub.vtt?v=43&src=${encodeURIComponent(
        bestRaw.url
      )}&offset=0&scale=1${posParam}`;
      outputSubtitles.push({
        id: `Backup · Original Raw (${bestRaw.source})`,
        url: origVttUrl,
        lang: `${langObj.name} · SubAutomatic (Original Raw)`
      });
    }
  }

  return jsonResponse({ subtitles: outputSubtitles }, 200, "public, max-age=300");
}

/* -------------------------------------------------------------------------- */
/*  True Streaming WEB-DL Master Election                                     */
/* -------------------------------------------------------------------------- */

function electTrueStreamingMaster(candidates, cueMap, streamProfile) {
  if (candidates.length === 0) return null;
  if (candidates.length === 1) return { ...candidates[0], peersAligned: 1 };

  const indices = new Map();
  for (const c of candidates) {
    indices.set(c.url, buildWordIndex(cueMap.get(c.url)));
  }

  let bestMaster = null;
  let bestScore = -Infinity;

  for (const candA of candidates) {
    const cuesA = cueMap.get(candA.url);
    const idxA = indices.get(candA.url);
    let peersAligned = 1;
    let earlyCutPenalty = 0;

    for (const candB of candidates) {
      if (candA.url === candB.url) continue;
      const cuesB = cueMap.get(candB.url);
      const pairs = findWordMatchedPairs(cuesA, idxA, cuesB);
      if (pairs.length < 6) continue;

      const fit = fitLinearSync(pairs);

      if (fit.scale < 0.975) {
        earlyCutPenalty += 120;
      } else if (fit.scale > 1.025) {
        peersAligned += 1;
      } else if (Math.abs(fit.offsetMs) <= 450) {
        peersAligned += 1;
      } else if (fit.offsetMs < -2000 && candB.profile.cut === "WEB") {
        earlyCutPenalty += 85;
      }
    }

    let cutBonus = 0;
    if (streamProfile.cut) {
      cutBonus = candA.profile.cut === streamProfile.cut ? 75 : -25;
    } else {
      if (candA.profile.cut === "WEB") cutBonus = 70;
      else if (candA.profile.cut === "BLURAY") cutBonus = 25;
      else if (candA.profile.cut === "HDTV" || candA.profile.cut === "DVD") cutBonus = -35;
    }

    const totalScore =
      peersAligned * 45 + scoreCandidateMatch(candA, streamProfile) + cutBonus - earlyCutPenalty;

    if (totalScore > bestScore) {
      bestScore = totalScore;
      bestMaster = { ...candA, peersAligned };
    }
  }

  return bestMaster || { ...candidates[0], peersAligned: 1 };
}

/* -------------------------------------------------------------------------- */
/*  Word-Level Tokenization, Inverted Index & Linear Regression Sync          */
/* -------------------------------------------------------------------------- */

function tokenizeDialogue(text) {
  const clean = text
    .replace(/<[^>]+>/g, " ")
    .replace(/\{[^}]+\}/g, " ")
    .replace(/\[[^\]]*\]/g, " ")
    .replace(/\([^)]*\)/g, " ")
    .replace(/^[A-Z0-9\s]{2,20}:\s*/g, " ")
    .toLowerCase()
    .replace(/[^a-z\s']/g, " ");

  return clean
    .split(/\s+/)
    .map((w) => w.replace(/^'+|'+$/g, ""))
    .filter((w) => w.length >= 3 && !STOP_WORDS.has(w));
}

function buildWordIndex(cues) {
  const speech = cues.filter((c) => !c.isWatermark);
  const wordToIndices = new Map();
  const cueTokens = new Array(speech.length);

  for (let i = 0; i < speech.length; i++) {
    const tokens = tokenizeDialogue(speech[i].text);
    const set = new Set(tokens);
    cueTokens[i] = set;

    for (const w of set) {
      if (w.length < 4) continue;
      let list = wordToIndices.get(w);
      if (!list) {
        list = [];
        wordToIndices.set(w, list);
      }
      list.push(i);
    }
  }

  return { speech, wordToIndices, cueTokens };
}

function findWordMatchedPairs(masterCues, masterIndex, targetCues) {
  const { speech: mSpeech, wordToIndices, cueTokens: mTokens } = masterIndex;
  const tSpeech = targetCues.filter((c) => !c.isWatermark);
  const pairs = [];

  for (let ti = 0; ti < tSpeech.length; ti++) {
    const tSet = new Set(tokenizeDialogue(tSpeech[ti].text));
    if (tSet.size < 2) continue;

    const candidateIndices = new Set();
    for (const w of tSet) {
      if (w.length < 4) continue;
      const hits = wordToIndices.get(w);
      if (!hits || hits.length > 18) continue;
      for (const idx of hits) candidateIndices.add(idx);
    }

    let bestIdx = -1;
    let bestSim = 0;
    let bestTimeDiff = Infinity;

    for (const mi of candidateIndices) {
      const timeDiff = Math.abs(mSpeech[mi].start - tSpeech[ti].start);
      if (timeDiff > 90000) continue;

      const mSet = mTokens[mi];
      if (mSet.size < 2) continue;

      let inter = 0;
      for (const w of tSet) {
        if (mSet.has(w)) inter++;
      }
      const union = tSet.size + mSet.size - inter;
      const sim = union > 0 ? inter / union : 0;

      if (
        sim >= 0.55 &&
        (sim > bestSim + 0.05 || (Math.abs(sim - bestSim) <= 0.05 && timeDiff < bestTimeDiff))
      ) {
        bestSim = sim;
        bestIdx = mi;
        bestTimeDiff = timeDiff;
      }
    }

    if (bestIdx !== -1) {
      pairs.push({
        tTarget: tSpeech[ti].start,
        tMaster: mSpeech[bestIdx].start,
        sim: bestSim
      });
    }
  }

  return pairs;
}

function fitLinearSync(pairs) {
  const rawDeltas = pairs.map((p) => p.tMaster - p.tTarget);
  const medDelta = median(rawDeltas);

  const inliers = pairs.filter((p) => Math.abs(p.tMaster - p.tTarget - medDelta) <= 15000);
  if (inliers.length < 5) {
    return { offsetMs: medDelta, scale: 1.0, inliers: pairs };
  }

  let sumX = 0;
  let sumY = 0;
  for (const p of inliers) {
    sumX += p.tTarget;
    sumY += p.tMaster;
  }
  const meanX = sumX / inliers.length;
  const meanY = sumY / inliers.length;

  let num = 0;
  let den = 0;
  for (const p of inliers) {
    const dx = p.tTarget - meanX;
    const dy = p.tMaster - meanY;
    num += dx * dy;
    den += dx * dx;
  }

  let scale = den > 0 ? num / den : 1.0;
  let offsetMs = meanY - scale * meanX;

  if (Math.abs(scale - 1) < 0.0004 || scale < 0.95 || scale > 1.05) {
    scale = 1.0;
    offsetMs = median(inliers.map((p) => p.tMaster - p.tTarget));
  }

  if (Math.abs(offsetMs) < 100 && Math.abs(scale - 1) < 0.0004) {
    offsetMs = 0;
    scale = 1.0;
  }

  return { offsetMs, scale, inliers };
}

function computeWordMatchedSync(masterCues, masterIndex, targetCues, hasHash) {
  const pairs = findWordMatchedPairs(masterCues, masterIndex, targetCues);

  if (pairs.length < 6) {
    return computeCrossLanguageSync(masterCues, targetCues, { cut: null }, { cut: null });
  }

  const { offsetMs, scale, inliers } = fitLinearSync(pairs);
  const tSpeech = targetCues.filter((c) => !c.isWatermark);
  const firstTime = tSpeech[0].start;
  const lastTime = tSpeech[tSpeech.length - 1].start;
  const durationMs = Math.max(1, lastTime - firstTime);

  const segOffsets = [0, 0, 0, 0];
  if (inliers.length >= 20) {
    const buckets = [[], [], [], []];
    for (const p of inliers) {
      const q = Math.min(3, Math.floor(((p.tTarget - firstTime) / durationMs) * 4));
      const residual = p.tMaster - (p.tTarget * scale + offsetMs);
      buckets[q].push(residual);
    }

    for (let q = 0; q < 4; q++) {
      if (buckets[q].length >= 4) {
        const localMed = Math.round(median(buckets[q]));
        if (Math.abs(localMed) >= 250 && Math.abs(localMed) <= 10000) {
          segOffsets[q] = localMed;
        }
      }
    }
  }

  let points = 0;
  for (const p of inliers) {
    const q = Math.min(3, Math.floor(((p.tTarget - firstTime) / durationMs) * 4));
    const aligned = p.tTarget * scale + offsetMs + segOffsets[q];
    const err = Math.abs(aligned - p.tMaster);

    if (err <= 160) points += 1.0;
    else if (err <= 320) points += 0.85;
    else if (err <= 600) points += 0.5;
    else if (err <= 1000) points += 0.2;
  }

  const matchQuality = points / inliers.length;
  const coverageBonus = Math.min(1, inliers.length / 25) * 0.06 + (hasHash ? 0.04 : 0.02);
  const accuracy = Math.max(45, Math.min(99, Math.round((matchQuality * 0.92 + coverageBonus) * 100)));

  return {
    offsetMs,
    scale,
    segOffsets,
    accuracy,
    isMaster: false
  };
}

/* -------------------------------------------------------------------------- */
/*  Cross-Language Cadence & Span Alignment (Telugu / Hindi / Tamil)          */
/* -------------------------------------------------------------------------- */

function computeCrossLanguageSync(masterCues, targetCues, streamProfile, targetProfile) {
  const mSpeech = masterCues.filter((c) => !c.isWatermark);
  const tSpeech = targetCues.filter((c) => !c.isWatermark);

  if (mSpeech.length < 5 || tSpeech.length < 5) {
    return { offsetMs: 0, scale: 1, segOffsets: [0, 0, 0, 0], accuracy: 80, isMaster: false };
  }

  const mStart = mSpeech[0].start;
  const mEnd = mSpeech[mSpeech.length - 1].start;
  const tStart = tSpeech[0].start;
  const tEnd = tSpeech[tSpeech.length - 1].start;

  const mSpan = mEnd - mStart;
  const tSpan = tEnd - tStart;
  let scale = 1.0;

  if (mSpan > 600000 && tSpan > 600000) {
    const ratio = mSpan / tSpan;
    if (Math.abs(ratio - 1) >= 0.004 && ratio >= 0.952 && ratio <= 1.048) {
      scale = ratio;
    }
  }

  const earlyDeltas = [];
  for (const tCue of tSpeech.slice(0, 25)) {
    const scaledStart = tCue.start * scale;
    const nearest = findNearestCue(mSpeech, scaledStart, 90000);
    if (nearest) {
      earlyDeltas.push(nearest.start - scaledStart);
    }
  }

  let offsetMs = earlyDeltas.length >= 3 ? median(earlyDeltas) : mStart - tStart * scale;
  if (Math.abs(offsetMs) < 120 && Math.abs(scale - 1) < 0.0004) {
    offsetMs = 0;
    scale = 1.0;
  }

  const segOffsets = [0, 0, 0, 0];
  const durationMs = Math.max(1, tSpan);
  if (tSpeech.length >= 24) {
    const buckets = [[], [], [], []];
    for (const tCue of tSpeech) {
      const q = Math.min(3, Math.floor(((tCue.start - tStart) / durationMs) * 4));
      const baseAligned = tCue.start * scale + offsetMs;
      const nearest = findNearestCue(mSpeech, baseAligned, 10000);
      if (nearest) {
        buckets[q].push(nearest.start - baseAligned);
      }
    }

    for (let q = 0; q < 4; q++) {
      if (buckets[q].length >= 4) {
        const localMed = Math.round(median(buckets[q]));
        if (Math.abs(localMed) >= 250 && Math.abs(localMed) <= 10000) {
          segOffsets[q] = localMed;
        }
      }
    }
  }

  let overlapPoints = 0;
  for (const tCue of tSpeech) {
    const q = Math.min(3, Math.floor(((tCue.start - tStart) / durationMs) * 4));
    const aligned = tCue.start * scale + offsetMs + segOffsets[q];
    const nearest = findNearestCue(mSpeech, aligned, 1500);
    if (nearest) {
      const diff = Math.abs(aligned - nearest.start);
      if (diff <= 250) overlapPoints += 1.0;
      else if (diff <= 600) overlapPoints += 0.65;
      else if (diff <= 1100) overlapPoints += 0.25;
    }
  }

  const ratioScore = overlapPoints / tSpeech.length;
  const cutBonus = streamProfile.cut && targetProfile.cut === streamProfile.cut ? 0.06 : 0.03;
  const accuracy = Math.max(50, Math.min(97, Math.round((ratioScore * 0.9 + cutBonus) * 100)));

  return { offsetMs, scale, segOffsets, accuracy, isMaster: false };
}

/* -------------------------------------------------------------------------- */
/*  Helpers: Fingerprinting, SDH, Release Scoring & Math                      */
/* -------------------------------------------------------------------------- */

function computeTimingFingerprint(cues) {
  const speech = cues.filter((c) => !c.isWatermark);
  if (speech.length < 3) return `raw_${cues.length}`;
  const first = Math.round(speech[0].start / 250);
  const mid = Math.round(speech[Math.floor(speech.length / 2)].start / 250);
  const last = Math.round(speech[speech.length - 1].start / 250);
  return `${first}_${mid}_${last}_${speech.length}`;
}

function deduplicateByFingerprint(candidates, fingerprintMap) {
  const seen = new Set();
  const unique = [];
  for (const c of candidates) {
    const fp = fingerprintMap.get(c.url);
    if (!fp || seen.has(fp)) continue;
    seen.add(fp);
    unique.push(c);
  }
  return unique;
}

function detectSdhFromCues(cues) {
  if (!cues || cues.length === 0) return false;
  let sdhCount = 0;
  for (const c of cues) {
    const plain = c.text.replace(/<[^>]+>/g, "").trim();
    if (/\[[A-Z0-9\s,'".!?-]{3,}\]|\([A-Z0-9\s,'".!?-]{3,}\)/.test(plain)) {
      sdhCount++;
    }
  }
  return sdhCount / cues.length >= 0.12;
}

function extractReleaseProfile(text) {
  const upper = (text || "").toUpperCase();
  let cut = null;
  if (/WEB[-_. ]?DL|WEBRIP|AMZN|NF\b|DSNP|HMAX|ATVP|HULU|FLUX|NTB|SMURF|TEPES/.test(upper)) {
    cut = "WEB";
  } else if (/BLU[-_. ]?RAY|BDRIP|BRRIP|REMUX/.test(upper)) {
    cut = "BLURAY";
  } else if (/HDTV|PDTV|LOL\b|DIMENSION|2HD/.test(upper)) {
    cut = "HDTV";
  } else if (/DVDRIP|DVD|FOV\b|SAINTS/.test(upper)) {
    cut = "DVD";
  } else if (/HDCAM|CAMRIP|\bCAM\b|\bTS\b|TELESYNC/.test(upper)) {
    cut = "CAM";
  }

  const groupMatch = upper.match(/-([A-Z0-9]{2,12})(?:\.[A-Z0-9]{2,4})?$/);
  const group = groupMatch ? groupMatch[1] : null;
  return { cut, group };
}

function matchLanguage(rawLang) {
  const clean = (rawLang || "").toLowerCase().trim();
  for (const l of LANGUAGES) {
    if (l.aliases.includes(clean) || l.name.toLowerCase() === clean) {
      return l;
    }
  }
  return null;
}

function scoreCandidateMatch(sub, streamProfile) {
  let score = 100 - sub.index;
  if (!sub.isSdh) score += 10;

  if (streamProfile.group && sub.profile.group === streamProfile.group) {
    score += 50;
  }
  if (streamProfile.cut) {
    if (sub.profile.cut === streamProfile.cut) score += 45;
    else if (sub.profile.cut && sub.profile.cut !== streamProfile.cut) score -= 22;
  } else {
    if (sub.profile.cut === "WEB") score += 45;
    else if (sub.profile.cut === "HDTV" || sub.profile.cut === "DVD") score -= 18;
    else if (sub.profile.cut === "CAM") score -= 50;
  }
  if (sub.source === "Addic7ed") score += 12;
  return score;
}

function findNearestCue(sortedCues, targetTime, maxWindowMs) {
  let lo = 0;
  let hi = sortedCues.length - 1;

  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sortedCues[mid].start < targetTime) lo = mid + 1;
    else hi = mid;
  }

  let best = null;
  let bestDiff = maxWindowMs + 1;

  for (let i = Math.max(0, lo - 1); i <= Math.min(sortedCues.length - 1, lo + 1); i++) {
    const diff = Math.abs(sortedCues[i].start - targetTime);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = sortedCues[i];
    }
  }
  return best;
}

function median(arr) {
  const sorted = [...arr].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 !== 0 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/* -------------------------------------------------------------------------- */
/*  SRT Parser, Syllable-Paced Lyric Spotlight & Edge-Cached WebVTT           */
/* -------------------------------------------------------------------------- */

function countSyllables(word) {
  const clean = word.toLowerCase().replace(/[^a-z]/g, "");
  if (!clean) return Math.max(1, Math.ceil(word.length / 2.5)); // Indic/non-Latin scripts
  if (clean.length <= 3) return 1;
  const trimmed = clean
    .replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, "")
    .replace(/^y/, "")
    .replace(/(ia|io|iu|eo|ua|uo|oing)/g, "a-a");
  const matches = trimmed.match(/[aeiouy]{1,2}/g);
  return matches ? Math.max(1, matches.length) : 1;
}

async function handleVttDelivery(request, url, ctx) {
  const cache = caches.default;
  const cached = await cache.match(request);
  if (cached) return cached;

  const src = url.searchParams.get("src");
  const offset = parseFloat(url.searchParams.get("offset") || "0") || 0;
  const scale = parseFloat(url.searchParams.get("scale") || "1") || 1;
  const topPos = url.searchParams.get("pos") === "top";
  const lyricMode = url.searchParams.get("lyric") === "1";
  const segRaw = url.searchParams.get("seg");
  const segOffsets = segRaw
    ? segRaw.split(",").map((n) => parseInt(n, 10) || 0)
    : [0, 0, 0, 0];

  if (!src || !isValidHttpUrl(src)) {
    return new Response("WEBVTT\n\n", {
      status: 200,
      headers: { ...CORS_HEADERS, "Content-Type": "text/vtt; charset=utf-8" }
    });
  }

  const srtText = await fetchSrtText(src);
  if (!srtText || !srtText.includes("-->")) {
    return new Response("WEBVTT\n\n", {
      status: 200,
      headers: { ...CORS_HEADERS, "Content-Type": "text/vtt; charset=utf-8" }
    });
  }

  const cues = parseSRT(srtText).filter((c) => !c.isWatermark);
  const vttLines = ["WEBVTT", ""];

  if (cues.length > 0) {
    const firstTime = cues[0].start;
    const lastTime = cues[cues.length - 1].start;
    const durationMs = Math.max(1, lastTime - firstTime);

    const aligned = cues.map((c) => {
      const q = Math.min(3, Math.floor(((c.start - firstTime) / durationMs) * 4));
      const actShift = segOffsets[q] || 0;
      const start = Math.max(0, Math.round(c.start * scale + offset + actShift));
      const end = Math.max(start + 250, Math.round(c.end * scale + offset + actShift));
      return { start, end, text: c.text };
    });

    for (let i = 0; i < aligned.length; i++) {
      const curr = aligned[i];
      const next = aligned[i + 1];
      const safeEnd =
        next && curr.end > next.start - 20
          ? Math.max(curr.start + 200, next.start - 20)
          : curr.end;
      const cueSettings = topPos ? " line:10%" : "";

      if (lyricMode) {
        const spotlightBlocks = buildWordSpotlightCues(
          curr.start,
          safeEnd,
          curr.text,
          cueSettings
        );
        vttLines.push(...spotlightBlocks);
      } else {
        vttLines.push(`${formatVttTime(curr.start)} --> ${formatVttTime(safeEnd)}${cueSettings}`);
        vttLines.push(curr.text);
        vttLines.push("");
      }
    }
  }

  const response = new Response(vttLines.join("\n"), {
    status: 200,
    headers: {
      ...CORS_HEADERS,
      "Content-Type": "text/vtt; charset=utf-8",
      "Cache-Control": "public, max-age=86400"
    }
  });

  ctx.waitUntil(cache.put(request, response.clone()));
  return response;
}

function buildWordSpotlightCues(startMs, endMs, rawText, cueSettings) {
  const cleanText = rawText.replace(/<[^>]+>/g, "").replace(/\{[^}]+\}/g, "").trim();
  const totalDuration = endMs - startMs;

  if (
    totalDuration < 400 ||
    /^\[.*\]$/.test(cleanText) ||
    /^\(.*\)$/.test(cleanText)
  ) {
    return [
      `${formatVttTime(startMs)} --> ${formatVttTime(endMs)}${cueSettings}`,
      cleanText,
      ""
    ];
  }

  // Split preserving spaces and newlines
  const tokens = cleanText.split(/(\s+)/);
  const wordTokenIndices = [];

  for (let i = 0; i < tokens.length; i++) {
    if (tokens[i] && !/^\s+$/.test(tokens[i]) && /[\p{L}\p{N}]/u.test(tokens[i])) {
      wordTokenIndices.push(i);
    }
  }

  if (wordTokenIndices.length <= 1) {
    return [
      `${formatVttTime(startMs)} --> ${formatVttTime(endMs)}${cueSettings}`,
      `<font color="#FFB800"><b><u>${cleanText}</u></b></font>`,
      ""
    ];
  }

  // Compute realistic spoken duration per word (~205ms/syllable + clause/speaker pauses)
  // This prevents stretching a 1.5s line across 4s of empty SRT reading-dwell time!
  const wordDurations = [];
  const pauseAfter = [];

  for (let wIdx = 0; wIdx < wordTokenIndices.length; wIdx++) {
    const tokPos = wordTokenIndices[wIdx];
    const word = tokens[tokPos];
    const syllables = countSyllables(word);

    // Base spoken duration for this word
    let dur = 75 + syllables * 195;
    wordDurations.push(dur);

    // Check pause after this word (punctuation or newline/speaker turn before next word)
    let pause = 0;
    if (/\.{2,}|—|--/.test(word)) pause += 340;
    else if (/[.!?…]$/.test(word)) pause += 240;
    else if (/[,;:]$/.test(word)) pause += 130;

    if (wIdx < wordTokenIndices.length - 1) {
      const nextTokPos = wordTokenIndices[wIdx + 1];
      const between = tokens.slice(tokPos + 1, nextTokPos).join("");
      const nextWord = tokens[nextTokPos];
      if (between.includes("\n") && /^[-–—]/.test(nextWord)) {
        pause += 300; // Second character speaker switch
      } else if (between.includes("\n")) {
        pause += 110;
      }
    }
    pauseAfter.push(pause);
  }

  const rawSpeechTotal =
    wordDurations.reduce((a, b) => a + b, 0) + pauseAfter.reduce((a, b) => a + b, 0);

  // Small 45ms speech-onset lead-in, then clamp active sweep to realistic spoken time
  const leadMs = totalDuration > 600 ? 45 : 0;
  const availableMs = Math.max(250, totalDuration - leadMs);
  const activeSweepMs = Math.min(availableMs, Math.max(420, rawSpeechTotal));
  const timeScale = activeSweepMs / Math.max(1, rawSpeechTotal);

  const out = [];
  if (leadMs > 0) {
    out.push(`${formatVttTime(startMs)} --> ${formatVttTime(startMs + leadMs)}${cueSettings}`);
    out.push(cleanText);
    out.push("");
  }

  let cursorMs = startMs + leadMs;
  const sweepEndTarget = startMs + leadMs + activeSweepMs;

  for (let wIdx = 0; wIdx < wordTokenIndices.length; wIdx++) {
    const isLastWord = wIdx === wordTokenIndices.length - 1;
    const scaledWordMs = Math.max(110, Math.round(wordDurations[wIdx] * timeScale));
    const scaledPauseMs = Math.round(pauseAfter[wIdx] * timeScale);

    const wordEnd = isLastWord
      ? sweepEndTarget
      : Math.min(sweepEndTarget, cursorMs + scaledWordMs);

    if (wordEnd > cursorMs) {
      const activeTokPos = wordTokenIndices[wIdx];
      const rendered = tokens
        .map((tok, idx) =>
          idx === activeTokPos
            ? `<font color="#FFB800"><b><u>${tok}</u></b></font>`
            : tok
        )
        .join("");

      out.push(`${formatVttTime(cursorMs)} --> ${formatVttTime(wordEnd)}${cueSettings}`);
      out.push(rendered);
      out.push("");
      cursorMs = wordEnd;
    }

    // Insert clean un-underlined pause during speaker turns / dramatic ellipses
    if (!isLastWord && scaledPauseMs >= 140 && cursorMs + scaledPauseMs < sweepEndTarget) {
      out.push(`${formatVttTime(cursorMs)} --> ${formatVttTime(cursorMs + scaledPauseMs)}${cueSettings}`);
      out.push(cleanText);
      out.push("");
      cursorMs += scaledPauseMs;
    }
  }

  // Keep full sentence visible cleanly during any remaining reading-dwell tail
  if (endMs - cursorMs >= 80) {
    out.push(`${formatVttTime(cursorMs)} --> ${formatVttTime(endMs)}${cueSettings}`);
    out.push(cleanText);
    out.push("");
  }

  return out.length > 0
    ? out
    : [`${formatVttTime(startMs)} --> ${formatVttTime(endMs)}${cueSettings}`, cleanText, ""];
}

function isValidHttpUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    return u.protocol === "https:" || u.protocol === "http:";
  } catch {
    return false;
  }
}

function parseSRT(raw) {
  const clean = raw.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n").trim();
  const blocks = clean.split(/\n{2,}/);
  const cues = [];

  for (const block of blocks) {
    const lines = block.split("\n");
    const timeIdx = lines.findIndex((l) => l.includes("-->"));
    if (timeIdx === -1) continue;

    const match = lines[timeIdx].match(
      /(\d{1,2}):(\d{2}):(\d{2})[,.](\d{3})\s*-->\s*(\d{1,2}):(\d{2}):(\d{2})[,.](\d{3})/
    );
    if (!match) continue;

    const start =
      Number(match[1]) * 3600000 +
      Number(match[2]) * 60000 +
      Number(match[3]) * 1000 +
      Number(match[4]);
    const end =
      Number(match[5]) * 3600000 +
      Number(match[6]) * 60000 +
      Number(match[7]) * 1000 +
      Number(match[8]);

    const text = lines
      .slice(timeIdx + 1)
      .join("\n")
      .trim();
    if (!text) continue;

    const plainText = text.replace(/<[^>]+>/g, "").replace(/\{[^}]+\}/g, "").trim();
    const isWatermark = WATERMARK_PATTERNS.some((rx) => rx.test(plainText));

    cues.push({ start, end, text, isWatermark });
  }

  return cues;
}

function formatVttTime(ms) {
  const hrs = Math.floor(ms / 3600000);
  const mins = Math.floor((ms % 3600000) / 60000);
  const secs = Math.floor((ms % 60000) / 1000);
  const millis = ms % 1000;
  return `${String(hrs).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(secs).padStart(
    2,
    "0"
  )}.${String(millis).padStart(3, "0")}`;
}

async function fetchSrtText(srtUrl) {
  const extraHeaders = {
    Accept: "text/plain, application/octet-stream, */*"
  };
  if (srtUrl.includes("gestdown.info")) {
    extraHeaders.Referer = "https://www.gestdown.info/";
  }
  const res = await fetchWithTimeout(srtUrl, 4200, extraHeaders);
  if (!res || !res.ok) return null;
  return await res.text();
}

async function fetchWithTimeout(resource, timeoutMs, extraHeaders = {}) {
  const controller = new AbortController();
  const id = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(resource, {
      signal: controller.signal,
      headers: {
        "User-Agent": "SubAutomatic/4.3 (Stremio Addon)",
        ...extraHeaders
      }
    });
  } catch {
    return null;
  } finally {
    clearTimeout(id);
  }
}

function jsonResponse(data, status = 200, cacheControl = "no-cache") {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...CORS_HEADERS,
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": cacheControl
    }
  });
}

function htmlResponse(html) {
  return new Response(html, {
    status: 200,
    headers: {
      ...CORS_HEADERS,
      "Content-Type": "text/html; charset=utf-8"
    }
  });
}

/* -------------------------------------------------------------------------- */
/*  Monochrome Tactile Configuration UI (Nixtio World-Time Inspired)          */
/* -------------------------------------------------------------------------- */

function renderConfigPage(initialCfg) {
  const langRowsHtml = LANGUAGES.map((l) => {
    const isSelected = initialCfg.langs.includes(l.code);
    return `
      <button type="button" class="lang-row ${isSelected ? "active" : ""}" data-code="${l.code}">
        <div class="lang-meta">
          <span class="lang-region">${l.region}</span>
          <span class="lang-name">${l.name}</span>
        </div>
        <div class="lang-right">
          <span class="lang-dot"></span>
          <span class="lang-status">${isSelected ? "SYNC ON" : "OFF"}</span>
        </div>
      </button>
    `;
  }).join("");

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>SubAutomatic — Precision Subtitle Sync</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=JetBrains+Mono:wght@500;600&display=swap" rel="stylesheet" />
  <style>
    :root {
      --backdrop: #D6D6D3;
      --shell: #F5F5F3;
      --row-bg: #EAEAE7;
      --row-hover: #E1E1DD;
      --ink: #0E0E0E;
      --muted: #767672;
      --amber: #FF8A00;
      --border: rgba(14, 14, 14, 0.08);
    }

    * {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
      -webkit-tap-highlight-color: transparent;
    }

    body {
      min-height: 100vh;
      background: var(--backdrop);
      color: var(--ink);
      font-family: 'Inter', -apple-system, BlinkMacSystemFont, sans-serif;
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 20px 14px;
    }

    .device-card {
      width: 100%;
      max-width: 430px;
      background: var(--shell);
      border-radius: 34px;
      padding: 24px 22px 26px;
      box-shadow:
        0 28px 60px rgba(0, 0, 0, 0.14),
        0 2px 6px rgba(0, 0, 0, 0.06),
        inset 0 1px 0 rgba(255, 255, 255, 0.9);
      border: 1px solid rgba(255, 255, 255, 0.65);
    }

    .top-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 18px;
    }

    .brand-pill {
      display: flex;
      align-items: center;
      gap: 9px;
    }

    .brand-icon {
      width: 30px;
      height: 30px;
      border-radius: 50%;
      background: var(--ink);
      color: #FFF;
      display: grid;
      place-items: center;
      font-family: 'JetBrains Mono', monospace;
      font-size: 12px;
      font-weight: 600;
    }

    .brand-title {
      font-size: 15px;
      font-weight: 700;
      letter-spacing: -0.02em;
    }

    .mode-badge {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      background: var(--ink);
      color: #FFF;
      font-family: 'JetBrains Mono', monospace;
      font-size: 10px;
      font-weight: 600;
      padding: 5px 10px;
      border-radius: 999px;
      letter-spacing: 0.04em;
    }

    .mode-badge .pulse {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: var(--amber);
    }

    .hero-block {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding-bottom: 16px;
      margin-bottom: 14px;
      border-bottom: 1px solid var(--border);
    }

    .hero-num {
      font-size: 58px;
      font-weight: 800;
      line-height: 0.95;
      letter-spacing: -0.05em;
      font-variant-numeric: tabular-nums;
      color: var(--ink);
    }

    .hero-num span {
      font-size: 24px;
      font-weight: 700;
      letter-spacing: -0.02em;
      margin-left: 2px;
    }

    .hero-sub {
      text-align: right;
      display: flex;
      flex-direction: column;
      align-items: flex-end;
      gap: 6px;
    }

    .hero-label {
      font-size: 13px;
      font-weight: 600;
      line-height: 1.25;
      color: var(--ink);
    }

    .hero-caption {
      font-family: 'JetBrains Mono', monospace;
      font-size: 10px;
      color: var(--muted);
      text-transform: uppercase;
    }

    .dot-matrix {
      display: grid;
      grid-template-columns: repeat(12, 4px);
      gap: 3px;
      margin-top: 2px;
    }

    .dot-matrix i {
      width: 4px;
      height: 4px;
      border-radius: 50%;
      background: #C4C4C0;
      display: block;
    }

    .dot-matrix i.on {
      background: var(--ink);
    }

    .dot-matrix i.hot {
      background: var(--amber);
    }

    .addon-switch {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 7px;
      background: var(--row-bg);
      padding: 5px;
      border-radius: 18px;
      margin-bottom: 16px;
      border: 1px solid var(--border);
    }

    .addon-tab {
      border: none;
      background: transparent;
      color: var(--muted);
      border-radius: 14px;
      padding: 10px 10px;
      cursor: pointer;
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      gap: 2px;
      transition: all 0.16s ease;
      text-align: left;
    }

    .addon-tab.active {
      background: var(--ink);
      color: #FFFFFF;
      box-shadow: 0 4px 12px rgba(0, 0, 0, 0.12);
    }

    .addon-tab small {
      font-family: 'JetBrains Mono', monospace;
      font-size: 9px;
      letter-spacing: 0.04em;
      color: var(--muted);
    }

    .addon-tab.active small {
      color: var(--amber);
    }

    .addon-tab span {
      font-size: 13px;
      font-weight: 700;
      letter-spacing: -0.01em;
    }

    .section-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      margin-bottom: 10px;
    }

    .section-title {
      font-size: 12px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--muted);
    }

    .section-count {
      font-family: 'JetBrains Mono', monospace;
      font-size: 11px;
      font-weight: 600;
      color: var(--ink);
    }

    .lang-list {
      display: flex;
      flex-direction: column;
      gap: 8px;
      margin-bottom: 16px;
    }

    .lang-row {
      width: 100%;
      border: none;
      background: var(--row-bg);
      color: var(--ink);
      border-radius: 16px;
      padding: 12px 16px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      cursor: pointer;
      transition: background 0.16s ease, color 0.16s ease, transform 0.1s ease;
      text-align: left;
    }

    .lang-row:hover {
      background: var(--row-hover);
    }

    .lang-row:active {
      transform: scale(0.99);
    }

    .lang-row.active {
      background: var(--ink);
      color: #FFFFFF;
    }

    .lang-meta {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }

    .lang-region {
      font-family: 'JetBrains Mono', monospace;
      font-size: 9.5px;
      letter-spacing: 0.05em;
      color: var(--muted);
    }

    .lang-row.active .lang-region {
      color: #9A9A96;
    }

    .lang-name {
      font-size: 15px;
      font-weight: 600;
      letter-spacing: -0.01em;
    }

    .lang-right {
      display: flex;
      align-items: center;
      gap: 8px;
    }

    .lang-dot {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: transparent;
    }

    .lang-row.active .lang-dot {
      background: var(--amber);
    }

    .lang-status {
      font-family: 'JetBrains Mono', monospace;
      font-size: 13px;
      font-weight: 600;
      font-variant-numeric: tabular-nums;
      letter-spacing: -0.02em;
    }

    .toggles-grid {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 7px;
      margin-bottom: 16px;
    }

    .toggle-pill {
      border: 1px solid var(--border);
      background: var(--row-bg);
      color: var(--ink);
      border-radius: 14px;
      padding: 10px 8px;
      cursor: pointer;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 4px;
      transition: all 0.16s ease;
    }

    .toggle-pill.active {
      background: var(--ink);
      color: #FFF;
      border-color: var(--ink);
    }

    .toggle-pill span {
      font-size: 11px;
      font-weight: 600;
      letter-spacing: -0.01em;
    }

    .toggle-pill small {
      font-family: 'JetBrains Mono', monospace;
      font-size: 9.5px;
      color: var(--muted);
    }

    .toggle-pill.active small {
      color: var(--amber);
    }

    .url-box {
      background: var(--row-bg);
      border-radius: 12px;
      padding: 9px 12px;
      font-family: 'JetBrains Mono', monospace;
      font-size: 10.5px;
      color: var(--muted);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      margin-bottom: 12px;
      border: 1px solid var(--border);
    }

    .dock {
      display: flex;
      align-items: center;
      gap: 8px;
    }

    .btn-primary {
      flex: 1;
      height: 46px;
      border: none;
      border-radius: 999px;
      background: var(--ink);
      color: #FFFFFF;
      font-family: 'Inter', sans-serif;
      font-size: 13.5px;
      font-weight: 600;
      letter-spacing: -0.01em;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: center;
      gap: 8px;
      transition: opacity 0.15s ease, transform 0.1s ease;
    }

    .btn-primary:hover {
      opacity: 0.92;
    }

    .btn-primary:active {
      transform: scale(0.98);
    }

    .btn-circle {
      width: 46px;
      height: 46px;
      border-radius: 50%;
      border: 1px solid var(--border);
      background: #FFFFFF;
      color: var(--ink);
      cursor: pointer;
      display: grid;
      place-items: center;
      transition: background 0.15s ease, transform 0.1s ease;
      flex-shrink: 0;
    }

    .btn-circle:hover {
      background: var(--row-bg);
    }

    .btn-circle.copied {
      background: var(--ink);
      color: var(--amber);
    }

    .toast {
      text-align: center;
      font-family: 'JetBrains Mono', monospace;
      font-size: 10.5px;
      color: var(--ink);
      height: 16px;
      margin-top: 8px;
      opacity: 0;
      transition: opacity 0.2s ease;
    }

    .toast.show {
      opacity: 1;
    }
  </style>
</head>
<body>
  <main class="device-card">
    <div class="top-bar">
      <div class="brand-pill">
        <div class="brand-icon" id="brandIcon">SA</div>
        <span class="brand-title" id="brandTitle">SubAutomatic</span>
      </div>
      <div class="mode-badge">
        <span class="pulse"></span>
        <span id="badgeText">AUTO-SYNC · EDGE</span>
      </div>
    </div>

    <section class="hero-block">
      <div class="hero-num" id="heroCount">02<span>LANG</span></div>
      <div class="hero-sub">
        <div class="hero-label" id="heroLabel">Auto-Sync<br />Subtitle Engine</div>
        <div class="hero-caption" id="heroCaption">STREAM-LOCKED</div>
        <div class="dot-matrix" aria-hidden="true">
          <i></i><i class="on"></i><i class="on"></i><i></i><i></i><i class="on"></i><i class="on"></i><i class="on"></i><i></i><i></i><i class="on"></i><i></i>
          <i class="on"></i><i class="on"></i><i class="hot"></i><i class="on"></i><i></i><i class="on"></i><i class="on"></i><i class="on"></i><i class="on"></i><i></i><i class="on"></i><i class="on"></i>
          <i></i><i class="on"></i><i class="on"></i><i></i><i></i><i></i><i class="on"></i><i class="on"></i><i></i><i class="hot"></i><i class="on"></i><i></i>
        </div>
      </div>
    </section>

    <div class="addon-switch" role="tablist" aria-label="Add-on Edition">
      <button type="button" class="addon-tab ${!initialCfg.lyricMode ? "active" : ""}" id="modeSyncBtn">
        <small>01 · PRIMARY ADD-ON</small>
        <span>SubAutomatic</span>
      </button>
      <button type="button" class="addon-tab ${initialCfg.lyricMode ? "active" : ""}" id="modeLyricBtn">
        <small>02 · SEPARATE ADD-ON</small>
        <span>Lyric Spotlight</span>
      </button>
    </div>

    <div class="section-head">
      <span class="section-title">Languages</span>
      <span class="section-count" id="activeCountLabel">2 SELECTED</span>
    </div>

    <div class="lang-list" id="langList">
      ${langRowsHtml}
    </div>

    <div class="toggles-grid">
      <button type="button" class="toggle-pill ${initialCfg.backup ? "active" : ""}" id="toggleBackup">
        <span>Original</span>
        <small>${initialCfg.backup ? "BACKUP ON" : "HIDDEN"}</small>
      </button>
      <button type="button" class="toggle-pill ${initialCfg.sdh ? "active" : ""}" id="toggleSdh">
        <span>SDH Subs</span>
        <small>${initialCfg.sdh ? "INCLUDED" : "EXCLUDED"}</small>
      </button>
      <button type="button" class="toggle-pill ${initialCfg.topPos ? "active" : ""}" id="togglePos">
        <span>Position</span>
        <small>${initialCfg.topPos ? "TOP 10%" : "BOTTOM"}</small>
      </button>
    </div>

    <div class="url-box" id="manifestPreview"></div>

    <div class="dock">
      <button type="button" class="btn-primary" id="installBtn">
        <span id="installBtnLabel">Install SubAutomatic</span>
      </button>
      <button type="button" class="btn-circle" id="copyBtn" title="Copy Manifest URL">
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
          <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
          <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
        </svg>
      </button>
      <button type="button" class="btn-circle" id="resetBtn" title="Reset Defaults">
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"></path>
          <path d="M3 3v5h5"></path>
        </svg>
      </button>
    </div>
    <div class="toast" id="toast">MANIFEST URL COPIED</div>
  </main>

  <script>
    const state = {
      lyricMode: ${JSON.stringify(initialCfg.lyricMode)},
      langs: ${JSON.stringify(initialCfg.langs)},
      backup: ${JSON.stringify(initialCfg.backup)},
      sdh: ${JSON.stringify(initialCfg.sdh)},
      topPos: ${JSON.stringify(initialCfg.topPos)}
    };

    const langRows = document.querySelectorAll('.lang-row');
    const heroCount = document.getElementById('heroCount');
    const activeCountLabel = document.getElementById('activeCountLabel');
    const manifestPreview = document.getElementById('manifestPreview');
    const toggleBackup = document.getElementById('toggleBackup');
    const toggleSdh = document.getElementById('toggleSdh');
    const togglePos = document.getElementById('togglePos');
    const modeSyncBtn = document.getElementById('modeSyncBtn');
    const modeLyricBtn = document.getElementById('modeLyricBtn');
    const brandIcon = document.getElementById('brandIcon');
    const brandTitle = document.getElementById('brandTitle');
    const badgeText = document.getElementById('badgeText');
    const heroLabel = document.getElementById('heroLabel');
    const heroCaption = document.getElementById('heroCaption');
    const installBtnLabel = document.getElementById('installBtnLabel');
    const toast = document.getElementById('toast');

    function encodeCfg() {
      const json = JSON.stringify(state);
      return btoa(json).replace(/\\+/g, '-').replace(/\\//g, '_').replace(/=+$/, '');
    }

    function getManifestUrl() {
      return window.location.origin + '/' + encodeCfg() + '/manifest.json';
    }

    function syncUI() {
      modeSyncBtn.classList.toggle('active', !state.lyricMode);
      modeLyricBtn.classList.toggle('active', state.lyricMode);

      if (state.lyricMode) {
        brandIcon.textContent = 'SL';
        brandTitle.textContent = 'SubAutomatic Lyrics';
        badgeText.textContent = 'LYRIC-SYNC · SEPARATE';
        heroLabel.innerHTML = 'Word-Spotlight<br />Lyric Engine';
        heroCaption.textContent = 'SYLLABLE-PACED';
        installBtnLabel.textContent = 'Install SubAutomatic Lyrics';
      } else {
        brandIcon.textContent = 'SA';
        brandTitle.textContent = 'SubAutomatic';
        badgeText.textContent = 'AUTO-SYNC · EDGE';
        heroLabel.innerHTML = 'Auto-Sync<br />Subtitle Engine';
        heroCaption.textContent = 'STREAM-LOCKED';
        installBtnLabel.textContent = 'Install SubAutomatic';
      }

      langRows.forEach((row) => {
        const code = row.dataset.code;
        const active = state.langs.includes(code);
        row.classList.toggle('active', active);
        row.querySelector('.lang-status').textContent = active ? 'SYNC ON' : 'OFF';
      });

      const count = state.langs.length;
      heroCount.innerHTML = String(count).padStart(2, '0') + '<span>LANG</span>';
      activeCountLabel.textContent = count + ' SELECTED';

      toggleBackup.classList.toggle('active', state.backup && !state.lyricMode);
      toggleBackup.querySelector('small').textContent = state.lyricMode
        ? 'SYNC MODE'
        : state.backup
        ? 'BACKUP ON'
        : 'HIDDEN';

      toggleSdh.classList.toggle('active', state.sdh);
      toggleSdh.querySelector('small').textContent = state.sdh ? 'INCLUDED' : 'EXCLUDED';

      togglePos.classList.toggle('active', state.topPos);
      togglePos.querySelector('small').textContent = state.topPos ? 'TOP 10%' : 'BOTTOM';

      manifestPreview.textContent = getManifestUrl();
    }

    modeSyncBtn.addEventListener('click', () => {
      state.lyricMode = false;
      syncUI();
    });

    modeLyricBtn.addEventListener('click', () => {
      state.lyricMode = true;
      syncUI();
    });

    langRows.forEach((row) => {
      row.addEventListener('click', () => {
        const code = row.dataset.code;
        if (state.langs.includes(code)) {
          if (state.langs.length === 1) return;
          state.langs = state.langs.filter((c) => c !== code);
        } else {
          state.langs.push(code);
        }
        syncUI();
      });
    });

    toggleBackup.addEventListener('click', () => {
      if (state.lyricMode) return;
      state.backup = !state.backup;
      syncUI();
    });

    toggleSdh.addEventListener('click', () => {
      state.sdh = !state.sdh;
      syncUI();
    });

    togglePos.addEventListener('click', () => {
      state.topPos = !state.topPos;
      syncUI();
    });

    document.getElementById('installBtn').addEventListener('click', () => {
      const stremioUrl = getManifestUrl().replace(/^https?:\\/\\//, 'stremio://');
      window.location.href = stremioUrl;
    });

    document.getElementById('copyBtn').addEventListener('click', async () => {
      const btn = document.getElementById('copyBtn');
      try {
        await navigator.clipboard.writeText(getManifestUrl());
        btn.classList.add('copied');
        toast.classList.add('show');
        setTimeout(() => {
          btn.classList.remove('copied');
          toast.classList.remove('show');
        }, 1800);
      } catch {
        prompt('Copy Manifest URL:', getManifestUrl());
      }
    });

    document.getElementById('resetBtn').addEventListener('click', () => {
      state.lyricMode = false;
      state.langs = ['eng', 'tel'];
      state.backup = true;
      state.sdh = false;
      state.topPos = false;
      syncUI();
    });

    syncUI();
  </script>
</body>
</html>`;
}
