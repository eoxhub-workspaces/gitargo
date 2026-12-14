const axios = require('axios');

const LOKI_CANDIDATES = [
  process.env.LOKI_URL,
  "http://mon-loki-gateway.core.svc:80",
  "http://mon-loki.core.svc:3100",
  "http://loki-headless.core.svc:3100",
  "http://mon-loki-gateway.core:80",
  "http://loki-gateway.monitoring.svc:80",
  "http://loki.monitoring.svc:3100"
].filter(Boolean);

let cachedWorkingLokiUrl = null;
let lastLokiDiscoveryAttempt = 0;
const DISCOVERY_RETRY_INTERVAL_MS = 60000;

async function discoverLokiUrl() {
  if (cachedWorkingLokiUrl) return cachedWorkingLokiUrl;
  if (process.env.LOKI_URL) return process.env.LOKI_URL;

  const now = Date.now();
  if (now - lastLokiDiscoveryAttempt < DISCOVERY_RETRY_INTERVAL_MS) {
    return LOKI_CANDIDATES[0] || "http://mon-loki-gateway.core.svc:80";
  }
  lastLokiDiscoveryAttempt = now;

  for (const url of LOKI_CANDIDATES) {
    try {
      const res = await axios.get(`${url}/loki/api/v1/labels`, {
        timeout: 1500
      });
      if (res.status === 200) {
        console.log(`[LOKI] Auto-discovered working Loki service at: ${url}`);
        cachedWorkingLokiUrl = url;
        return url;
      }
    } catch (e) {
      // try next candidate
    }
  }

  return LOKI_CANDIDATES[0] || "http://mon-loki-gateway.core.svc:80";
}

function getLokiHeaders() {
  const headers = {};
  if (process.env.LOKI_BEARER_TOKEN) {
    headers['Authorization'] = `Bearer ${process.env.LOKI_BEARER_TOKEN}`;
  }
  return headers;
}

const DEFAULT_LOKI_TIMEOUT = parseInt(process.env.LOKI_TIMEOUT_MS || '30000', 10);

/**
 * Queries Loki query_range endpoint.
 */
async function queryLokiRange(query, startMs, endMs, step = '1h', timeoutMs = DEFAULT_LOKI_TIMEOUT) {
  const baseURL = await discoverLokiUrl();
  try {
    const sNs = `${BigInt(Math.floor(startMs)) * 1000000n}`;
    const eNs = `${BigInt(Math.floor(endMs)) * 1000000n}`;
    const params = {
      query,
      start: sNs,
      end: eNs,
      step
    };
    const response = await axios.get(`${baseURL}/loki/api/v1/query_range`, {
      params,
      headers: getLokiHeaders(),
      timeout: timeoutMs
    });
    if (response.data && response.data.status === 'success') {
      return response.data.data;
    }
    return null;
  } catch (err) {
    console.debug(`[LOKI] Range query failed for "${query}":`, err.message);
    return null;
  }
}

/**
 * Queries Loki instant query endpoint (/loki/api/v1/query).
 */
async function queryLokiInstant(query, timeMs = Date.now(), timeoutMs = DEFAULT_LOKI_TIMEOUT) {
  const baseURL = await discoverLokiUrl();
  try {
    const params = {
      query,
      time: `${BigInt(Math.floor(timeMs)) * 1000000n}`
    };
    const response = await axios.get(`${baseURL}/loki/api/v1/query`, {
      params,
      headers: getLokiHeaders(),
      timeout: timeoutMs
    });
    if (response.data && response.data.status === 'success') {
      return response.data.data;
    }
    return null;
  } catch (err) {
    console.debug(`[LOKI] Instant query failed for "${query}":`, err.message);
    return null;
  }
}

/**
 * Queries Loki query_range endpoint for raw log stream entries (resultType: streams).
 */
async function queryLokiLogs(query, startMs, endMs, limit = 5000, timeoutMs = DEFAULT_LOKI_TIMEOUT) {
  const baseURL = await discoverLokiUrl();
  try {
    const sNs = `${BigInt(Math.floor(startMs)) * 1000000n}`;
    const eNs = `${BigInt(Math.floor(endMs)) * 1000000n}`;
    const params = {
      query,
      start: sNs,
      end: eNs,
      limit
    };
    const response = await axios.get(`${baseURL}/loki/api/v1/query_range`, {
      params,
      headers: getLokiHeaders(),
      timeout: timeoutMs
    });
    if (response.data && response.data.status === 'success') {
      return response.data.data;
    }
    return null;
  } catch (err) {
    console.debug(`[LOKI] Log stream query failed for "${query}":`, err.message);
    return null;
  }
}

function simplifyPodName(podName) {
  if (!podName || podName === 'unknown') return '';
  // Strip standard deployment hash suffix: -[a-z0-9]{8,10}-[a-z0-9]{4,6}$
  let simplified = podName.replace(/-[a-f0-9]{8,10}-[a-z0-9]{4,6}$/i, '');
  // Strip statefulset/job random suffix: -[a-z0-9]{5}$
  simplified = simplified.replace(/-[a-z0-9]{5}$/i, '');
  // Normalize eoapi-ro- and eoapi-rw- to eoapi-
  simplified = simplified.replace(/^eoapi-(?:ro|rw)-/i, 'eoapi-');
  return simplified || podName;
}

const errorTrendsCache = new Map();
const podLogErrorsCache = new Map();
const LOKI_CACHE_TTL_MS = 90000; // 90 seconds

/**
 * Extracts chronological log error count over 24 hours (hourly) or 30 days (daily) for a namespace, grouped by workload/pod.
 * @param {string} namespace
 * @param {string} timeRange - '24h' or '30d'
 * @returns {Promise<{ points: Array<Object>, pods: Array<string> }>}
 */
async function getLokiErrorTrends(namespace, timeRange = '24h') {
  const targetNs = namespace || process.env.ARGO_NAMESPACE || 'default';
  const cacheKey = `${targetNs}:${timeRange}`;
  const now = Date.now();
  const cached = errorTrendsCache.get(cacheKey);

  if (cached && (now - cached.timestamp < LOKI_CACHE_TTL_MS)) {
    return cached.data;
  }

  const isDaily = timeRange === '30d' || timeRange === 'daily';
  const totalHours = isDaily ? 30 * 24 : 24;
  const step = isDaily ? '24h' : '1h';
  const countWindow = isDaily ? '24h' : '1h';
  const timeoutMs = 5000; // Strict 5s timeout to prevent overwhelming Loki

  const startMs = now - totalHours * 3600 * 1000;
  // Refined regex targeting true error severity without matching noisy 'fail' strings in metadata
  const query = `sum by (pod) (count_over_time({namespace="${targetNs}"} |~ "(?i)error|exception|fatal"[${countWindow}]))`;

  let data = null;
  try {
    data = await queryLokiRange(query, startMs, now, step, timeoutMs);
  } catch (err) {
    if (cached) return cached.data;
  }

  const pointsMap = {};
  const podTotals = {};

  // Initialize time buckets
  if (isDaily) {
    for (let i = 29; i >= 0; i--) {
      const ts = now - i * 24 * 3600 * 1000;
      const d = new Date(ts);
      const timeStr = `${String(d.getUTCDate()).padStart(2, '0')}.${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
      pointsMap[timeStr] = { time: timeStr, timestamp: ts, totalErrors: 0 };
    }
  } else {
    for (let i = 24; i >= 0; i--) {
      const ts = now - i * 3600 * 1000;
      const d = new Date(ts);
      const timeStr = `${String(d.getHours()).padStart(2, '0')}:00`;
      pointsMap[timeStr] = { time: timeStr, timestamp: ts, totalErrors: 0 };
    }
  }

  if (data?.result && Array.isArray(data.result)) {
    for (const stream of data.result) {
      const rawPod = stream.metric?.pod;
      if (!rawPod || rawPod === 'unknown') continue;
      const cleanName = simplifyPodName(rawPod);
      if (!cleanName || cleanName === 'unknown') continue;

      if (Array.isArray(stream.values)) {
        for (const [secTs, countStr] of stream.values) {
          const rawVal = Number(secTs);
          if (isNaN(rawVal)) continue;
          // Handle nanoseconds (19-digit), milliseconds (13-digit), or seconds (10-digit)
          const ts = rawVal > 1e14 ? Math.floor(rawVal / 1000000) : rawVal < 1e11 ? rawVal * 1000 : rawVal;
          const count = parseInt(countStr, 10) || 0;
          if (count > 0) {
            const d = new Date(ts);
            let timeStr = isDaily
              ? `${String(d.getUTCDate()).padStart(2, '0')}.${String(d.getUTCMonth() + 1).padStart(2, '0')}`
              : `${String(d.getHours()).padStart(2, '0')}:00`;

            // If timeStr is not directly in map (e.g. UTC boundary offset), find closest bucket
            if (!pointsMap[timeStr] && isDaily) {
              const dateStr = d.toISOString().slice(0, 10);
              const matchingKey = Object.keys(pointsMap).find(k => {
                const bucketDate = new Date(pointsMap[k].timestamp).toISOString().slice(0, 10);
                return bucketDate === dateStr;
              });
              if (matchingKey) timeStr = matchingKey;
            }

            if (!pointsMap[timeStr]) {
              pointsMap[timeStr] = { time: timeStr, timestamp: ts, totalErrors: 0 };
            }
            pointsMap[timeStr][cleanName] = (pointsMap[timeStr][cleanName] || 0) + count;
            pointsMap[timeStr].totalErrors += count;
            podTotals[cleanName] = (podTotals[cleanName] || 0) + count;
          }
        }
      }
    }
  }

  // Convert pointsMap to sorted array
  const points = Object.values(pointsMap).sort((a, b) => a.timestamp - b.timestamp);

  // Only include pods that actually had errors > 0, sorted descending by total errors
  const activePodsWithErrors = Object.keys(podTotals)
    .filter(name => podTotals[name] > 0)
    .sort((a, b) => podTotals[b] - podTotals[a]);

  const result = {
    points,
    pods: activePodsWithErrors
  };

  errorTrendsCache.set(cacheKey, { data: result, timestamp: now });
  return result;
}

/**
 * Queries Loki for total log error counts grouped by pod for a 24-hour window ending at targetTimeMs.
 * Evaluates as an instant query at targetTimeMs rather than a heavy range scan.
 * @param {string} namespace
 * @param {number} targetTimeMs - timestamp in ms ending the 24h window
 * @returns {Promise<Record<string, number>>} - map of podName -> errorCount
 */
async function getPodLogErrorsForDay(namespace, targetTimeMs) {
  const targetNs = namespace || process.env.ARGO_NAMESPACE || 'default';
  const now = Date.now();
  const cacheKey = `${targetNs}:${Math.floor(targetTimeMs / 60000)}`;
  const cached = podLogErrorsCache.get(cacheKey);

  if (cached && (now - cached.timestamp < LOKI_CACHE_TTL_MS)) {
    return cached.data;
  }

  // Use queryLokiInstant: evaluates [24h] only once at targetTimeMs instead of range scanning
  const query = `sum by (pod) (count_over_time({namespace="${targetNs}"} |~ "(?i)error|exception|fatal"[24h]))`;
  const isHistorical = (Date.now() - targetTimeMs) > 48 * 3600 * 1000;
  const LOKI_ERROR_TIMEOUT = isHistorical ? 2000 : 5000;

  try {
    const data = await queryLokiInstant(query, targetTimeMs, LOKI_ERROR_TIMEOUT);
    const result = {};
    if (data?.result && Array.isArray(data.result)) {
      for (const stream of data.result) {
        const rawPod = stream.metric?.pod;
        if (!rawPod || rawPod === 'unknown') continue;
        const valStr = stream.value?.[1];
        const count = parseInt(valStr, 10) || 0;
        if (count > 0) {
          result[rawPod] = count;
        }
      }
    }
    podLogErrorsCache.set(cacheKey, { data: result, timestamp: now });
    return result;
  } catch (err) {
    console.debug(`[LOKI] Daily log error query skipped or timed out:`, err.message);
    return cached ? cached.data : {};
  }
}

module.exports = {
  discoverLokiUrl,
  queryLokiRange,
  queryLokiInstant,
  queryLokiLogs,
  simplifyPodName,
  getLokiErrorTrends,
  getPodLogErrorsForDay
};
