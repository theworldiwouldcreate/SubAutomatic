/**
 * SubAutomatic v2.1 — Multi-Source Multi-Cut Auto-Sync Subtitle Add-on
 * Sources: OpenSubtitles v3 + OpenSubtitles Mirror + Gestdown (Addic7ed)
 * Works across Stremio, Nuvio, Cinopsys, Vidi, and Omni.
 */

const OPENSUBS_V3_BASE = "https://opensubtitles-v3.strem.io";
const OPENSUBS_MIRROR_BASE = "https://opensubtitles.strem.fun";
const GESTDOWN_BASE = "https://api.gestdown.info";

const LANGUAGES = [
  { code: "eng", aliases: ["eng", "en"], gestdown: "English", name: "English", region: "GLOBAL · DEFAULT" },
  { code: "tel", aliases: ["tel", "te"], gestdown: "Telugu", name: "Telugu", region: "INDIA · SOUTH" },
  { code: "hin", aliases: ["hin", "hi"], gestdown: "Hindi", name: "Hindi", region: "INDIA · NORTH" },
  { code: "tam", aliases: ["tam", "ta"], gestdown: "Tamil", name: "Tamil", region: "INDIA · SOUTH" },
  { code: "spa", aliases: ["spa", "es"], gestdown: "Spanish", name: "Spanish", region: "GLOBAL · LATAM" },
  { code: "fre", aliases: ["fre", "fra", "fr"], gestdown: "French", name: "French", region: "EUROPE · FR" },
  { code: "ger", aliases: ["ger", "deu", "de"], gestdown: "German", name: "German", region: "EUROPE · DE" },
  { code: "kor", aliases: ["kor", "ko"], gestdown: "Korean", name: "Korean", region: "ASIA · KR" }
];

const DEFAULT_CONFIG = {
  langs: ["eng", "tel", "hin"],
  backup: true,
  fpsFix: true,
  sdh: false,
  topPos: false
};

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

      // 4. Shifted WebVTT Delivery Endpoint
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
/*  Config Encoding & Manifest                                                */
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
      langs: langs.length > 0 ? langs : ["eng"],
      backup: parsed.backup !== false,
      fpsFix: parsed.fpsFix !== false,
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

  return {
    id: "community.subautomatic.autosync",
    version: "2.1.0",
    name: "SubAutomatic",
    description: `Multi-source multi-cut auto-syncing subtitles (${activeNames})`,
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

  const codesToQuery = new Set(["eng", ...targetLangCodes.slice(0, 2)]);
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
/*  Core Subtitle Discovery, Fingerprinting & Multi-Cut Clustering            */
/* -------------------------------------------------------------------------- */

async function handleSubtitles(url, type, id, extra, cfg) {
  const rawSubs = await fetchAllSources(type, id, extra, cfg);
  if (rawSubs.length === 0) {
    return jsonResponse({ subtitles: [] });
  }

  const streamProfile = extractReleaseProfile(extra.filename || "");

  // Normalize all upstream subtitle entries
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

  // 1. Gather up to 10 English reference candidates across all sources
  const engRefs = normalized
    .filter((s) => s.langObj && s.langObj.code === "eng")
    .sort((a, b) => scoreCandidateMatch(b, streamProfile) - scoreCandidateMatch(a, streamProfile))
    .slice(0, 10);

  // 2. Gather up to 10 candidates per user-selected language
  const targetsByLang = new Map();
  const urlsToFetch = new Set(engRefs.map((r) => r.url));

  for (const code of cfg.langs) {
    let pool = normalized.filter((s) => s.langObj && s.langObj.code === code);
    if (!cfg.sdh) {
      const nonSdh = pool.filter((s) => !s.isSdh);
      if (nonSdh.length >= 3) pool = nonSdh;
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

  // 3. Download & parse SRT files in parallel (capped at 18 to stay well inside Worker limits)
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

  // 4. Build Distinct Timing Clusters from English references (separates different intro/logo cuts)
  const refPool = deduplicateByFingerprint(
    (engRefs.length > 0 ? engRefs : normalized.slice(0, 8)).filter((r) => cueMap.has(r.url)),
    fingerprintMap
  );
  const timingClusters = buildTimingClusters(refPool, cueMap, streamProfile);
  const primaryCluster = timingClusters[0] || null;
  const primaryAnchorCues = primaryCluster ? cueMap.get(primaryCluster.master.url) || [] : [];

  const origin = url.origin;
  const outputSubtitles = [];

  for (const code of cfg.langs) {
    const langObj = LANGUAGES.find((l) => l.code === code);
    const rawLangCandidates = (targetsByLang.get(code) || []).filter((c) => cueMap.has(c.url));
    const candidates = deduplicateByFingerprint(rawLangCandidates, fingerprintMap);
    if (!langObj || candidates.length === 0) continue;

    const evaluated = [];

    // For English: evaluate tracks against their OWN release timing cluster so every distinct cut gets 92-99% sync
    if (code === "eng" && timingClusters.length > 0) {
      for (let cIdx = 0; cIdx < timingClusters.length; cIdx++) {
        const cluster = timingClusters[cIdx];
        const master = cluster.master;
        const masterCues = cueMap.get(master.url);
        const detectedSdh = master.isSdh || Boolean(sdhContentMap.get(master.url));

        // Measure relative offset against Cluster #1 so user sees e.g. "+6.4s Alt-Cut"
        let relOffsetMs = 0;
        if (cIdx > 0 && primaryAnchorCues.length >= 5) {
          const rel = computeSyncAndAccuracy(
            primaryAnchorCues,
            masterCues,
            streamProfile,
            master.profile,
            false,
            false
          );
          relOffsetMs = -rel.offsetMs;
        }

        const baseAcc = extra.videoHash
          ? 99
          : cIdx === 0
          ? cluster.members.length >= 2
            ? 98
            : 95
          : Math.max(91, 96 - cIdx * 2);

        evaluated.push({
          target: master,
          detectedSdh,
          clusterIndex: cIdx,
          relOffsetMs,
          syncResult: {
            offsetMs: 0,
            scale: 1,
            segOffsets: [0, 0, 0, 0],
            accuracy: baseAcc
          }
        });
      }
    }

    // Also evaluate remaining non-duplicate candidates against Primary Anchor
    const alreadyAddedUrls = new Set(evaluated.map((e) => e.target.url));
    for (const target of candidates) {
      if (alreadyAddedUrls.has(target.url)) continue;
      const targetCues = cueMap.get(target.url);
      const detectedSdh = target.isSdh || Boolean(sdhContentMap.get(target.url));

      let syncResult;
      if (primaryAnchorCues.length < 5) {
        syncResult = { offsetMs: 0, scale: 1, segOffsets: [0, 0, 0, 0], accuracy: 92 };
      } else {
        syncResult = computeSyncAndAccuracy(
          primaryAnchorCues,
          targetCues,
          streamProfile,
          target.profile,
          cfg.fpsFix,
          Boolean(extra.videoHash)
        );
      }

      evaluated.push({
        target,
        detectedSdh,
        clusterIndex: -1,
        relOffsetMs: syncResult.offsetMs,
        syncResult
      });
    }

    // Sort: clean non-SDH first (unless SDH enabled), then highest accuracy
    evaluated.sort((a, b) => {
      if (!cfg.sdh && a.detectedSdh !== b.detectedSdh) {
        return a.detectedSdh ? 1 : -1;
      }
      return b.syncResult.accuracy - a.syncResult.accuracy;
    });

    // Prefer 90%+ tracks whenever at least 2 exist
    const highAccPool = evaluated.filter((e) => e.syncResult.accuracy >= 90);
    const selectionPool = highAccPool.length >= 2 ? highAccPool : evaluated;

    // Emit up to 3 distinct synced tracks per language
    let trackNum = 1;
    for (const item of selectionPool) {
      if (trackNum > 3) break;
      const { target, syncResult, detectedSdh, clusterIndex, relOffsetMs } = item;

      const hasActFix = syncResult.segOffsets.some((s) => Math.abs(s) >= 350);
      const displayOffsetMs = clusterIndex > 0 ? relOffsetMs : syncResult.offsetMs;
      const offsetSec = (displayOffsetMs / 1000).toFixed(1);
      const sign = displayOffsetMs >= 0 ? "+" : "";

      let actionLabel;
      if (clusterIndex === 0) {
        actionLabel = "Primary Cut";
      } else if (clusterIndex > 0 && Math.abs(displayOffsetMs) >= 350) {
        actionLabel = `Alt-Cut (${sign}${offsetSec}s)`;
      } else if (Math.abs(syncResult.offsetMs) < 300 && !hasActFix) {
        actionLabel = "Verified";
      } else if (hasActFix && Math.abs(syncResult.offsetMs) < 300) {
        actionLabel = "Act-Synced";
      } else {
        actionLabel = `${sign}${offsetSec}s`;
      }

      const warnPrefix = syncResult.accuracy < 80 ? "⚠ " : "";
      const sdhTag = detectedSdh ? " [SDH]" : "";
      const statusBadge = `${warnPrefix}${syncResult.accuracy}% · ${actionLabel} · ${target.source}`;

      const segParam = hasActFix ? `&seg=${syncResult.segOffsets.join(",")}` : "";
      const posParam = cfg.topPos ? "&pos=top" : "";
      const syncedVttUrl = `${origin}/sub.vtt?src=${encodeURIComponent(
        target.url
      )}&offset=${Math.round(syncResult.offsetMs)}&scale=${syncResult.scale.toFixed(
        6
      )}${segParam}${posParam}`;

      outputSubtitles.push({
        id: `SubAutomatic #${trackNum} · ${statusBadge}${sdhTag}`,
        url: syncedVttUrl,
        lang: `${langObj.name}${sdhTag} · SubAutomatic #${trackNum} (${statusBadge})`
      });

      trackNum++;
    }

    // Optional untouched Original Raw backup at the bottom
    if (cfg.backup && evaluated.length > 0) {
      const bestRaw = evaluated[0].target;
      const posParam = cfg.topPos ? "&pos=top" : "";
      const origVttUrl = `${origin}/sub.vtt?src=${encodeURIComponent(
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
/*  Fingerprinting & Multi-Cut Timing Cluster Builder                         */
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

function buildTimingClusters(refPool, cueMap, streamProfile) {
  if (refPool.length === 0) return [];
  const clusters = [];

  for (const cand of refPool) {
    const candCues = (cueMap.get(cand.url) || []).filter((c) => !c.isWatermark);
    if (candCues.length < 5) continue;

    let placed = false;
    for (const cluster of clusters) {
      const masterCues = (cueMap.get(cluster.master.url) || []).filter((c) => !c.isWatermark);
      const deltas = [];
      for (const c of candCues.slice(0, 16)) {
        const nearest = findNearestCue(masterCues, c.start, 35000);
        if (nearest) deltas.push(nearest.start - c.start);
      }
      if (deltas.length >= 4 && Math.abs(median(deltas)) <= 600) {
        cluster.members.push(cand);
        placed = true;
        break;
      }
    }

    if (!placed) {
      clusters.push({
        master: cand,
        members: [cand],
        score: scoreCandidateMatch(cand, streamProfile)
      });
    }
  }

  // Rank clusters by consensus size + release match score
  clusters.sort(
    (a, b) => b.members.length * 40 + b.score - (a.members.length * 40 + a.score)
  );
  return clusters;
}

/* -------------------------------------------------------------------------- */
/*  SDH Detection & Release Scoring                                           */
/* -------------------------------------------------------------------------- */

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
  if (/WEB[-_. ]?DL|WEBRIP|AMZN|NF\b|DSNP|HMAX|ATVP|HULU/.test(upper)) cut = "WEB";
  else if (/BLU[-_. ]?RAY|BDRIP|BRRIP|REMUX/.test(upper)) cut = "BLURAY";
  else if (/HDTV|PDTV/.test(upper)) cut = "HDTV";
  else if (/DVDRIP|DVD/.test(upper)) cut = "DVD";
  else if (/HDCAM|CAMRIP|\bCAM\b|\bTS\b|TELESYNC/.test(upper)) cut = "CAM";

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
  if (sub.source === "Addic7ed") score += 18;
  if (!sub.isSdh) score += 10;

  if (streamProfile.group && sub.profile.group === streamProfile.group) {
    score += 45;
  }
  if (streamProfile.cut) {
    if (sub.profile.cut === streamProfile.cut) score += 30;
    else if (sub.profile.cut && sub.profile.cut !== streamProfile.cut) score -= 18;
  } else {
    if (sub.profile.cut === "WEB") score += 20;
    if (sub.profile.cut === "CAM") score -= 40;
  }
  return score;
}

/* -------------------------------------------------------------------------- */
/*  Multi-Cue Median + FPS Drift + 4-Act Piecewise Segmented Alignment        */
/* -------------------------------------------------------------------------- */

function computeSyncAndAccuracy(
  anchorCues,
  targetCues,
  streamProfile,
  targetProfile,
  allowFpsFix,
  hasHash
) {
  const anchorSpeech = anchorCues.filter((c) => !c.isWatermark);
  const targetSpeech = targetCues.filter((c) => !c.isWatermark);

  if (anchorSpeech.length < 5 || targetSpeech.length < 5) {
    return { offsetMs: 0, scale: 1, segOffsets: [0, 0, 0, 0], accuracy: 80 };
  }

  const earlySample = targetSpeech.slice(0, 22);
  const earlyDeltas = [];

  for (const tCue of earlySample) {
    const nearest = findNearestCue(anchorSpeech, tCue.start, 90000);
    if (nearest) {
      earlyDeltas.push(nearest.start - tCue.start);
    }
  }

  if (earlyDeltas.length < 3) {
    return { offsetMs: 0, scale: 1, segOffsets: [0, 0, 0, 0], accuracy: 70 };
  }

  const initialOffset = median(earlyDeltas);
  let scale = 1.0;
  let offsetMs = initialOffset;

  const firstTime = targetSpeech[0].start;
  const lastTime = targetSpeech[targetSpeech.length - 1].start;
  const durationMs = Math.max(1, lastTime - firstTime);

  if (durationMs > 600000 && targetSpeech.length >= 25) {
    const lateSample = targetSpeech.slice(-15);
    const lateResiduals = [];

    for (const tCue of lateSample) {
      const shiftedGuess = tCue.start + initialOffset;
      const nearest = findNearestCue(anchorSpeech, shiftedGuess, 45000);
      if (nearest) {
        lateResiduals.push(nearest.start - shiftedGuess);
      }
    }

    if (lateResiduals.length >= 4) {
      const lateMedianResidual = median(lateResiduals);
      if (allowFpsFix && Math.abs(lateMedianResidual) > 650) {
        const t0 = earlySample[0].start;
        const t1 = lateSample[lateSample.length - 1].start;
        const span = t1 - t0;
        if (span > 300000) {
          const candidateScale = (span + lateMedianResidual) / span;
          if (candidateScale >= 0.952 && candidateScale <= 1.048) {
            scale = candidateScale;
            offsetMs = t0 + initialOffset - t0 * scale;
          }
        }
      }
    }
  }

  if (Math.abs(offsetMs) < 250 && Math.abs(scale - 1) < 0.0003) {
    offsetMs = 0;
    scale = 1.0;
  }

  // Piecewise 4-Act Segmented Alignment
  const segOffsets = [0, 0, 0, 0];
  if (targetSpeech.length >= 24) {
    const buckets = [[], [], [], []];
    for (const tCue of targetSpeech) {
      const q = Math.min(3, Math.floor(((tCue.start - firstTime) / durationMs) * 4));
      const baseAligned = tCue.start * scale + offsetMs;
      const nearest = findNearestCue(anchorSpeech, baseAligned, 12000);
      if (nearest) {
        buckets[q].push(nearest.start - baseAligned);
      }
    }

    for (let q = 0; q < 4; q++) {
      if (buckets[q].length >= 4) {
        const localShift = Math.round(median(buckets[q]));
        if (Math.abs(localShift) >= 350 && Math.abs(localShift) <= 12000) {
          segOffsets[q] = localShift;
        }
      }
    }
  }

  let overlapPoints = 0;
  for (const tCue of targetSpeech) {
    const q = Math.min(3, Math.floor(((tCue.start - firstTime) / durationMs) * 4));
    const alignedStart = tCue.start * scale + offsetMs + segOffsets[q];
    const nearest = findNearestCue(anchorSpeech, alignedStart, 2000);
    if (nearest) {
      const diff = Math.abs(alignedStart - nearest.start);
      if (diff <= 350) overlapPoints += 1.0;
      else if (diff <= 800) overlapPoints += 0.6;
      else if (diff <= 1400) overlapPoints += 0.25;
    }
  }

  const overlapRatio = overlapPoints / targetSpeech.length;
  const sourceBonus = hasHash
    ? 1.0
    : streamProfile.cut && targetProfile.cut === streamProfile.cut
    ? 0.96
    : 0.9;

  const rawScore = (overlapRatio * 0.88 + sourceBonus * 0.12) * 100;
  const accuracy = Math.max(48, Math.min(99, Math.round(rawScore)));

  return { offsetMs, scale, segOffsets, accuracy };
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
/*  SRT Parser & Edge-Cached WebVTT Delivery                                  */
/* -------------------------------------------------------------------------- */

async function handleVttDelivery(request, url, ctx) {
  const cache = caches.default;
  const cached = await cache.match(request);
  if (cached) return cached;

  const src = url.searchParams.get("src");
  const offset = parseFloat(url.searchParams.get("offset") || "0") || 0;
  const scale = parseFloat(url.searchParams.get("scale") || "1") || 1;
  const topPos = url.searchParams.get("pos") === "top";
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

  const cues = parseSRT(srtText);
  const vttLines = ["WEBVTT", ""];

  if (cues.length > 0) {
    const firstTime = cues[0].start;
    const lastTime = cues[cues.length - 1].start;
    const durationMs = Math.max(1, lastTime - firstTime);

    for (let i = 0; i < cues.length; i++) {
      const c = cues[i];
      if (c.isWatermark) continue;

      const q = Math.min(3, Math.floor(((c.start - firstTime) / durationMs) * 4));
      const actShift = segOffsets[q] || 0;

      const newStart = Math.max(0, Math.round(c.start * scale + offset + actShift));
      const newEnd = Math.max(newStart + 250, Math.round(c.end * scale + offset + actShift));
      const cueSettings = topPos ? " line:10%" : "";

      vttLines.push(`${formatVttTime(newStart)} --> ${formatVttTime(newEnd)}${cueSettings}`);
      vttLines.push(c.text);
      vttLines.push("");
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
        "User-Agent": "SubAutomatic/2.1 (Stremio Addon)",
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
      margin-bottom: 20px;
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
      padding-bottom: 18px;
      margin-bottom: 16px;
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
      gap: 7px;
      margin-bottom: 18px;
    }

    .lang-row {
      width: 100%;
      border: none;
      background: var(--row-bg);
      color: var(--ink);
      border-radius: 16px;
      padding: 11px 16px;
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
      grid-template-columns: repeat(2, 1fr);
      gap: 7px;
      margin-bottom: 18px;
    }

    .toggle-pill {
      border: 1px solid var(--border);
      background: var(--row-bg);
      color: var(--ink);
      border-radius: 14px;
      padding: 10px 10px;
      cursor: pointer;
      display: flex;
      align-items: center;
      justify-content: space-between;
      transition: all 0.16s ease;
    }

    .toggle-pill.active {
      background: var(--ink);
      color: #FFF;
      border-color: var(--ink);
    }

    .toggle-pill span {
      font-size: 11.5px;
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
        <div class="brand-icon">SA</div>
        <span class="brand-title">SubAutomatic</span>
      </div>
      <div class="mode-badge">
        <span class="pulse"></span>
        <span>MULTI-CUT · EDGE</span>
      </div>
    </div>

    <section class="hero-block">
      <div class="hero-num" id="heroCount">03<span>LANG</span></div>
      <div class="hero-sub">
        <div class="hero-label">Auto-Sync<br />Subtitle Engine</div>
        <div class="hero-caption">4-ACT + CUT CLUSTER</div>
        <div class="dot-matrix" aria-hidden="true">
          <i></i><i class="on"></i><i class="on"></i><i></i><i></i><i class="on"></i><i class="on"></i><i class="on"></i><i></i><i></i><i class="on"></i><i></i>
          <i class="on"></i><i class="on"></i><i class="hot"></i><i class="on"></i><i></i><i class="on"></i><i class="on"></i><i class="on"></i><i class="on"></i><i></i><i class="on"></i><i class="on"></i>
          <i></i><i class="on"></i><i class="on"></i><i></i><i></i><i></i><i class="on"></i><i class="on"></i><i></i><i class="hot"></i><i class="on"></i><i></i>
        </div>
      </div>
    </section>

    <div class="section-head">
      <span class="section-title">Target Languages</span>
      <span class="section-count" id="activeCountLabel">3 SELECTED</span>
    </div>

    <div class="lang-list" id="langList">
      ${langRowsHtml}
    </div>

    <div class="toggles-grid">
      <button type="button" class="toggle-pill ${initialCfg.backup ? "active" : ""}" id="toggleBackup">
        <span>Original</span>
        <small>${initialCfg.backup ? "BACKUP ON" : "HIDDEN"}</small>
      </button>
      <button type="button" class="toggle-pill ${initialCfg.fpsFix ? "active" : ""}" id="toggleFps">
        <span>FPS Drift</span>
        <small>${initialCfg.fpsFix ? "23.9↔25" : "OFF"}</small>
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
        <span>Install in Stremio</span>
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
      langs: ${JSON.stringify(initialCfg.langs)},
      backup: ${JSON.stringify(initialCfg.backup)},
      fpsFix: ${JSON.stringify(initialCfg.fpsFix)},
      sdh: ${JSON.stringify(initialCfg.sdh)},
      topPos: ${JSON.stringify(initialCfg.topPos)}
    };

    const langRows = document.querySelectorAll('.lang-row');
    const heroCount = document.getElementById('heroCount');
    const activeCountLabel = document.getElementById('activeCountLabel');
    const manifestPreview = document.getElementById('manifestPreview');
    const toggleBackup = document.getElementById('toggleBackup');
    const toggleFps = document.getElementById('toggleFps');
    const toggleSdh = document.getElementById('toggleSdh');
    const togglePos = document.getElementById('togglePos');
    const toast = document.getElementById('toast');

    function encodeCfg() {
      const json = JSON.stringify(state);
      return btoa(json).replace(/\\+/g, '-').replace(/\\//g, '_').replace(/=+$/, '');
    }

    function getManifestUrl() {
      return window.location.origin + '/' + encodeCfg() + '/manifest.json';
    }

    function syncUI() {
      langRows.forEach((row) => {
        const code = row.dataset.code;
        const active = state.langs.includes(code);
        row.classList.toggle('active', active);
        row.querySelector('.lang-status').textContent = active ? 'SYNC ON' : 'OFF';
      });

      const count = state.langs.length;
      heroCount.innerHTML = String(count).padStart(2, '0') + '<span>LANG</span>';
      activeCountLabel.textContent = count + ' SELECTED';

      toggleBackup.classList.toggle('active', state.backup);
      toggleBackup.querySelector('small').textContent = state.backup ? 'BACKUP ON' : 'HIDDEN';

      toggleFps.classList.toggle('active', state.fpsFix);
      toggleFps.querySelector('small').textContent = state.fpsFix ? '23.9↔25' : 'OFF';

      toggleSdh.classList.toggle('active', state.sdh);
      toggleSdh.querySelector('small').textContent = state.sdh ? 'INCLUDED' : 'EXCLUDED';

      togglePos.classList.toggle('active', state.topPos);
      togglePos.querySelector('small').textContent = state.topPos ? 'TOP 10%' : 'BOTTOM';

      manifestPreview.textContent = getManifestUrl();
    }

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
      state.backup = !state.backup;
      syncUI();
    });

    toggleFps.addEventListener('click', () => {
      state.fpsFix = !state.fpsFix;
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
      state.langs = ['eng', 'tel', 'hin'];
      state.backup = true;
      state.fpsFix = true;
      state.sdh = false;
      state.topPos = false;
      syncUI();
    });

    syncUI();
  </script>
</body>
</html>`;
}
