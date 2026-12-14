const { queryLokiRange, queryLokiInstant } = require('../lokiService');

// Drops internal health probes, kube-probe, Go-http-client (blackbox/traefik probes), favicon, and CORS preflight OPTIONS requests
const NOISE_FILTER = '!~ `(?i)(?:_mgmt/ping|healthz|readyz|livez|favicon\\.ico|kube-probe|Go-http-client|OPTIONS )`';

/**
 * Plugin to extract granular analytics metrics for eoAPI services:
 * - STAC API (eoapi-stac): collection access, updates (PUT/PATCH), creates (POST), deletes (DELETE), searches
 * - TiTiler (eoapi-titiler): raster layer access, tile rendering
 * - TiPg (eoapi-tipg): vector collection access, OGC features
 */
const eoapiPlugin = {
  name: 'eoapi',
  appTypes: ['eoapi-stac', 'eoapi-titiler', 'eoapi-tipg'],

  /**
   * Extracts eoAPI metrics from Loki access logs and Prometheus Traefik router metrics.
   */
  async extractMetrics(namespace, options = {}) {
    const targetNamespace = namespace || process.env.ARGO_NAMESPACE || 'default';
    let startMs, endMs, targetMs;

    if (options.time) {
      const epochMs = options.time > 1e11 ? options.time : options.time * 1000;
      targetMs = epochMs;
      const d = new Date(epochMs);
      const isToday = d.toISOString().slice(0, 10) === new Date().toISOString().slice(0, 10);
      startMs = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 0, 0, 0, 0)).getTime();
      endMs = isToday ? Date.now() : new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 23, 59, 59, 999)).getTime();
    } else {
      const d = new Date();
      targetMs = d.getTime();
      startMs = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 0, 0, 0, 0)).getTime();
      endMs = Date.now();
    }

    const timestampIso = new Date(targetMs).toISOString();
    const records = [];
    const windowSec = Math.max(60, Math.round((endMs - startMs) / 1000));
    const LOKI_TIMEOUT = 4000;

    const parseInstantResult = (data) => {
      if (!data?.result || !Array.isArray(data.result)) return [];
      return data.result.map(stream => ({
        metric: stream.metric || {},
        count: parseInt(stream.value?.[1] || '0', 10)
      })).filter(item => item.count > 0);
    };

    const baseStream = `{namespace="${targetNamespace}", pod=~".*(stac|eoapi).*"} |~ \`HTTP/[0-9.]+" [0-9]{3}\` ${NOISE_FILTER}`;

    // 1. STAC API (eoapi-stac) Granular Tracking via Loki
    try {
      // 1.1 Collection-specific access & CRUD operations (/collections/{collection}, /collections/{collection}/items, queryables)
      const stacCollectionQuery = `sum by (collection, method) (count_over_time(${baseStream} |~ \`"[A-Z]+ (?:(?:/api)?/stac)?/collections/[^/ ?"]+\` | regexp \`"(?P<method>[A-Z]+) (?:(?:/api)?/stac)?/collections/(?P<collection>[a-zA-Z0-9_.-]+)\` | collection != "" | collection != "collections" [${windowSec}s]))`;
      const stacCollData = await queryLokiInstant(stacCollectionQuery, endMs, LOKI_TIMEOUT).catch(() => null);
      for (const item of parseInstantResult(stacCollData)) {
        const collection = item.metric.collection;
        const method = item.metric.method;
        if (!collection || collection === 'unknown' || !method) continue;

        records.push({
          timestamp: targetMs,
          timestamp_iso: timestampIso,
          namespace: targetNamespace,
          app_type: 'eoapi-stac',
          endpoint: `/collections/${collection}`,
          method: method,
          status_code: 200,
          request_count: item.count,
          event_category: 'collection_access',
          event_action: method,
          event_name: collection,
          details_json: JSON.stringify({
            collection,
            operation: method === 'POST' ? 'create' : method === 'DELETE' ? 'delete' : method === 'GET' ? 'read' : 'update'
          })
        });
      }

      // 1.2 Catalog Index Listing (/collections without search parameters)
      const stacListQuery = `sum by (method) (count_over_time(${baseStream} |~ \`"[A-Z]+ (?:(?:/api)?/stac)?/collections(?: HTTP/|[ ]|$)\` | regexp \`"(?P<method>[A-Z]+) [^ ?"]+\` | method != "" [${windowSec}s]))`;
      const stacListData = await queryLokiInstant(stacListQuery, endMs, LOKI_TIMEOUT).catch(() => null);
      for (const item of parseInstantResult(stacListData)) {
        const method = item.metric.method;
        if (!method) continue;
        records.push({
          timestamp: targetMs,
          timestamp_iso: timestampIso,
          namespace: targetNamespace,
          app_type: 'eoapi-stac',
          endpoint: '/collections',
          method: method,
          status_code: 200,
          request_count: item.count,
          event_category: 'catalog_browse',
          event_action: 'list_collections',
          event_name: 'collections_catalog',
          details_json: JSON.stringify({ type: 'catalog_list' })
        });
      }

      // 1.3 STAC Searches (/search or /collections with query parameters ?q=, ?bbox=, etc.)
      const stacSearchQuery = `sum by (method) (count_over_time(${baseStream} |~ \`"[A-Z]+ (?:(?:/api)?/stac)?(?:/search(?:[? ]|$)|/collections\\?[^ "]+)\` | regexp \`"(?P<method>[A-Z]+) [^ ?"]+\` | method != "" [${windowSec}s]))`;
      const stacSearchData = await queryLokiInstant(stacSearchQuery, endMs, LOKI_TIMEOUT).catch(() => null);
      for (const item of parseInstantResult(stacSearchData)) {
        const method = item.metric.method;
        if (!method) continue;
        records.push({
          timestamp: targetMs,
          timestamp_iso: timestampIso,
          namespace: targetNamespace,
          app_type: 'eoapi-stac',
          endpoint: '/search',
          method: method,
          status_code: 200,
          request_count: item.count,
          event_category: 'search',
          event_action: 'search_query',
          event_name: 'stac_search',
          details_json: JSON.stringify({ type: 'catalog_search', method })
        });
      }

      // 1.4 Items Query (/collections/{collection}/items)
      const stacItemsQuery = `sum by (method) (count_over_time(${baseStream} |~ \`"[A-Z]+ (?:(?:/api)?/stac)?/collections/[^/ ?"]+/items(?:[? ]|$)\` | regexp \`"(?P<method>[A-Z]+) [^ ?"]+\` | method != "" [${windowSec}s]))`;
      const stacItemsData = await queryLokiInstant(stacItemsQuery, endMs, LOKI_TIMEOUT).catch(() => null);
      for (const item of parseInstantResult(stacItemsData)) {
        const method = item.metric.method;
        if (!method) continue;
        records.push({
          timestamp: targetMs,
          timestamp_iso: timestampIso,
          namespace: targetNamespace,
          app_type: 'eoapi-stac',
          endpoint: '/items',
          method: method,
          status_code: 200,
          request_count: item.count,
          event_category: 'item_access',
          event_action: 'query_items',
          event_name: 'collection_items',
          details_json: JSON.stringify({ type: 'collection_items', method })
        });
      }
    } catch (err) {
      console.warn('[ANALYTICS] Could not query STAC logs from Loki:', err.message);
    }

    // 2. TiTiler (eoapi-titiler) Raster Tile & Layer Usage
    try {
      const titilerQuery = `sum by (layer) (count_over_time({namespace="${targetNamespace}", pod=~".*(titiler|raster).*"} |~ \`HTTP/[0-9.]+" [0-9]{3}\` ${NOISE_FILTER} | regexp "(?:/raster|/titiler)?/collections/(?P<layer>[a-zA-Z0-9_.-]+)" | layer != "tiles" | layer != "items" | layer != "collections" [${windowSec}s])) or sum by (layer) (count_over_time({namespace="${targetNamespace}", pod=~".*(titiler|raster).*"} |~ \`HTTP/[0-9.]+" [0-9]{3}\` ${NOISE_FILTER} | regexp "(?:/raster|/titiler)?/(?:cog|searches)/(?P<layer>[a-zA-Z0-9_.-]+)" [${windowSec}s]))`;
      const titilerData = await queryLokiInstant(titilerQuery, endMs, LOKI_TIMEOUT).catch(() => null);
      for (const item of parseInstantResult(titilerData)) {
        let layer = item.metric.layer;
        if (!layer || layer === 'unknown' || layer === 'tiles' || layer === 'items' || layer === 'collections') continue;
        records.push({
          timestamp: targetMs,
          timestamp_iso: timestampIso,
          namespace: targetNamespace,
          app_type: 'eoapi-titiler',
          endpoint: `/collections/${layer}`,
          method: 'GET',
          status_code: 200,
          request_count: item.count,
          event_category: 'raster_tile',
          event_action: 'render',
          event_name: layer,
          details_json: JSON.stringify({ layer, type: 'raster' })
        });
      }
    } catch (err) {
      console.warn('[ANALYTICS] Could not query TiTiler logs from Loki:', err.message);
    }

    // 3. TiPg (eoapi-tipg) Vector Layer Usage
    try {
      const tipgQuery = `sum by (collection) (count_over_time({namespace="${targetNamespace}", pod=~".*(tipg|vector).*"} |~ \`HTTP/[0-9.]+" [0-9]{3}\` ${NOISE_FILTER} | regexp "(?:/vector|/tipg)?/collections/(?P<collection>[a-zA-Z0-9_.-]+)" | collection != "collections" | collection != "items" | collection != "conformance" [${windowSec}s]))`;
      const tipgData = await queryLokiInstant(tipgQuery, endMs, LOKI_TIMEOUT).catch(() => null);
      for (const item of parseInstantResult(tipgData)) {
        const collection = item.metric.collection;
        if (!collection || collection === 'unknown' || collection === 'collections' || collection === 'items' || collection === 'conformance') continue;
        records.push({
          timestamp: targetMs,
          timestamp_iso: timestampIso,
          namespace: targetNamespace,
          app_type: 'eoapi-tipg',
          endpoint: `/collections/${collection}`,
          method: 'GET',
          status_code: 200,
          request_count: item.count,
          event_category: 'vector_feature',
          event_action: 'query',
          event_name: collection,
          details_json: JSON.stringify({ collection, type: 'vector' })
        });
      }
    } catch (err) {
      console.warn('[ANALYTICS] Could not query TiPg logs from Loki:', err.message);
    }

    // Only genuine Loki access events are returned; no extrapolated Prometheus counter increments.
    return records;
  }
};

// In-memory 24h rolling window buckets: Map<namespace, Map<bucketTimestamp, BucketData>>
const stac24hBuckets = new Map();
const stac24hTotals = new Map();
const FIVE_MIN_MS = 5 * 60 * 1000;
const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;
const STAC_CACHE_TTL_MS = 90000; // 90 seconds TTL

/**
 * Clears the in-memory STAC stats cache (used during clear historic telemetry).
 */
function clearStacStatsCache() {
  stac24hBuckets.clear();
  stac24hTotals.clear();
}

/**
 * Queries Loki for the last 5-minute delta and appends it to the in-memory rolling 24h window.
 */
async function syncStac24hDelta(namespace) {
  const targetNamespace = namespace || process.env.ARGO_NAMESPACE || 'default';
  const now = Date.now();
  const bucketTs = Math.floor(now / FIVE_MIN_MS) * FIVE_MIN_MS;
  const LOKI_TIMEOUT = 4000;

  const baseStream = `{namespace="${targetNamespace}", pod=~".*(stac|eoapi).*"} |~ \`HTTP/[0-9.]+" [0-9]{3}\` ${NOISE_FILTER}`;

  try {
    const statusQuery = `sum by (status) (count_over_time(${baseStream} | regexp \`(?P<client>\\\\S+):\\\\d+ - "(?P<method>[A-Z]+) (?P<path>[^ ?"]+)\\\\S* HTTP/[0-9.]+" (?P<status>[0-9]{3})\` [5m]))`;
    const searchQuery = `sum(count_over_time(${baseStream} |~ \`"[A-Z]+ (?:(?:/api)?/stac)?(?:/search(?:[? ]|$)|/collections\\?[^ "]+)\` [5m]))`;
    const collItemsQuery = `sum(count_over_time(${baseStream} |~ \`"[A-Z]+ (?:(?:/api)?/stac)?/collections/[^/ ?"]+/items(?:[? ]|$)\` [5m]))`;
    const singleItemQuery = `sum(count_over_time(${baseStream} |~ \`"[A-Z]+ (?:(?:/api)?/stac)?/collections/[^/ ?"]+/items/[^/ ?"]+(?:[? ]|$)\` [5m]))`;
    const collMetaQuery = `sum(count_over_time(${baseStream} |~ \`"[A-Z]+ (?:(?:/api)?/stac)?/collections/[^/ ?"]+(?:/queryables)?(?:[? ]|$)\` !~ \`/items\` [5m]))`;
    const collListQuery = `sum(count_over_time(${baseStream} |~ \`"[A-Z]+ (?:(?:/api)?/stac)?/(?:collections(?: HTTP/|[ ]|$)|conformance|queryables|api|(?:\\?| HTTP))\` [5m]))`;
    const otherQuery = `sum(count_over_time(${baseStream} !~ \`(?i)(?:/search|/collections|/conformance|/queryables|/api|/stac/ HTTP)\` [5m]))`;

    const collectionsQuery = `topk(10, sum by (collection) (count_over_time(${baseStream} |~ \`/collections/[^/ ?"]+\` | regexp \`/collections/(?P<collection>[^/ ?"]+)\` | collection != "" | collection != "items" | collection != "queryables" [5m])))`;
    const clientsQuery = `sum by (client) (count_over_time(${baseStream} | regexp \`(?P<client>\\\\S+):\\\\d+ - "(?P<method>[A-Z]+)\` | client != "" [5m]))`;
    const methodsQuery = `sum by (method) (count_over_time(${baseStream} | regexp \`"(?P<method>[A-Z]+) \` | method != "" [5m]))`;
    const pathsQuery = `topk(15, sum by (method, path) (count_over_time(${baseStream} | regexp \`"(?P<method>[A-Z]+) (?P<path>[^ ?"]+)\` | path != "" [5m])))`;
    const errorsQuery = `topk(15, sum by (status, method, path) (count_over_time(${baseStream} | regexp \`(?P<client>\\\\S+):\\\\d+ - "(?P<method>[A-Z]+) (?P<path>[^ ?"]+)\\\\S* HTTP/[0-9.]+" (?P<status>[0-9]{3})\` | status=~"[45].." [5m])))`;

    const [
      statusRes, searchRes, collItemsRes, singleItemRes, collMetaRes, collListRes, otherRes,
      collectionsRes, clientsRes, methodsRes, pathsRes, errorsRes
    ] = await Promise.all([
      queryLokiInstant(statusQuery, now, LOKI_TIMEOUT).catch(() => null),
      queryLokiInstant(searchQuery, now, LOKI_TIMEOUT).catch(() => null),
      queryLokiInstant(collItemsQuery, now, LOKI_TIMEOUT).catch(() => null),
      queryLokiInstant(singleItemQuery, now, LOKI_TIMEOUT).catch(() => null),
      queryLokiInstant(collMetaQuery, now, LOKI_TIMEOUT).catch(() => null),
      queryLokiInstant(collListQuery, now, LOKI_TIMEOUT).catch(() => null),
      queryLokiInstant(otherQuery, now, LOKI_TIMEOUT).catch(() => null),
      queryLokiInstant(collectionsQuery, now, LOKI_TIMEOUT).catch(() => null),
      queryLokiInstant(clientsQuery, now, LOKI_TIMEOUT).catch(() => null),
      queryLokiInstant(methodsQuery, now, LOKI_TIMEOUT).catch(() => null),
      queryLokiInstant(pathsQuery, now, LOKI_TIMEOUT).catch(() => null),
      queryLokiInstant(errorsQuery, now, LOKI_TIMEOUT).catch(() => null)
    ]);

    const getVal = (res) => parseInt(res?.result?.[0]?.value?.[1] || '0', 10);
    const parseMap = (res, keyProp) => {
      const map = {};
      if (res?.result && Array.isArray(res.result)) {
        for (const item of res.result) {
          const k = item.metric?.[keyProp];
          if (k) map[k] = (map[k] || 0) + (parseInt(item.value?.[1] || '0', 10));
        }
      }
      return map;
    };

    let s2xx = 0, s3xx = 0, s4xx = 0, s5xx = 0;
    if (statusRes?.result && Array.isArray(statusRes.result)) {
      for (const r of statusRes.result) {
        const code = parseInt(r.metric?.status || '0', 10);
        const val = parseInt(r.value?.[1] || '0', 10);
        if (code >= 200 && code < 300) s2xx += val;
        else if (code >= 300 && code < 400) s3xx += val;
        else if (code >= 400 && code < 500) s4xx += val;
        else if (code >= 500) s5xx += val;
      }
    }

    const bucketData = {
      timestamp: bucketTs,
      search: getVal(searchRes),
      collectionItems: getVal(collItemsRes),
      singleItem: getVal(singleItemRes),
      collectionMetadata: getVal(collMetaRes),
      collectionsList: getVal(collListRes),
      other: getVal(otherRes),
      status2xx: s2xx,
      status3xx: s3xx,
      status4xx: s4xx,
      status5xx: s5xx,
      collections: parseMap(collectionsRes, 'collection'),
      clients: parseMap(clientsRes, 'client'),
      methods: parseMap(methodsRes, 'method'),
      paths: {},
      errors: []
    };

    if (pathsRes?.result && Array.isArray(pathsRes.result)) {
      for (const r of pathsRes.result) {
        const m = r.metric?.method || 'GET';
        const p = r.metric?.path || '/';
        const count = parseInt(r.value?.[1] || '0', 10);
        bucketData.paths[`${m} ${p}`] = count;
      }
    }

    if (errorsRes?.result && Array.isArray(errorsRes.result)) {
      for (const r of errorsRes.result) {
        bucketData.errors.push({
          status: parseInt(r.metric?.status || '500', 10),
          method: r.metric?.method || 'GET',
          path: r.metric?.path || '/',
          requests: parseInt(r.value?.[1] || '0', 10)
        });
      }
    }

    // Append to namespace map
    if (!stac24hBuckets.has(targetNamespace)) {
      stac24hBuckets.set(targetNamespace, new Map());
    }
    const nsBuckets = stac24hBuckets.get(targetNamespace);
    nsBuckets.set(bucketTs, bucketData);

    // Prune buckets older than 24 hours
    const oldestAllowed = now - TWENTY_FOUR_HOURS_MS;
    for (const [ts] of nsBuckets) {
      if (ts < oldestAllowed) {
        nsBuckets.delete(ts);
      }
    }

    return bucketData;
  } catch (err) {
    console.warn('[EOAPI-CACHE] Delta fetch failed:', err.message);
    return null;
  }
}

/**
 * Warms up the 24h rolling cache by querying Loki over the past 24 hours.
 * Populates all 24 hourly buckets so the chart is immediately full upon pod startup.
 */
async function warmupStac24h(namespace) {
  const targetNamespace = namespace || process.env.ARGO_NAMESPACE || 'default';
  const now = Date.now();
  const startMs = now - TWENTY_FOUR_HOURS_MS;
  const endMs = now;
  const LOKI_TIMEOUT = 5000;

  const baseStream = `{namespace="${targetNamespace}", pod=~".*(stac|eoapi).*"} |~ \`HTTP/[0-9.]+" [0-9]{3}\` ${NOISE_FILTER}`;

  try {
    const statusQuery = `sum by (status) (count_over_time(${baseStream} | regexp \`(?P<client>\\\\S+):\\\\d+ - "(?P<method>[A-Z]+) (?P<path>[^ ?"]+)\\\\S* HTTP/[0-9.]+" (?P<status>[0-9]{3})\` [24h]))`;
    const searchQuery = `sum(count_over_time(${baseStream} |~ \`"[A-Z]+ (?:(?:/api)?/stac)?(?:/search(?:[? ]|$)|/collections\\?[^ "]+)\` [24h]))`;
    const collectionsQuery = `topk(10, sum by (collection) (count_over_time(${baseStream} | regexp \`/collections/(?P<collection>[^/ ?"]+)\` | collection != "" [24h])))`;
    const clientsQuery = `sum by (client) (count_over_time(${baseStream} | regexp \`(?P<client>\\\\S+):\\\\d+ - "(?P<method>[A-Z]+) (?P<path>[^ ?"]+)\\\\S* HTTP/[0-9.]+" (?P<status>[0-9]{3})\` [24h]))`;
    const pathsQuery = `topk(15, sum by (method, path) (count_over_time(${baseStream} | regexp \`(?P<client>\\\\S+):\\\\d+ - "(?P<method>[A-Z]+) (?P<path>[^ ?"]+)\\\\S* HTTP/[0-9.]+" (?P<status>[0-9]{3})\` [24h])))`;

    const searchTsQuery = `sum(count_over_time(${baseStream} |~ \`"[A-Z]+ (?:(?:/api)?/stac)?(?:/search(?:[? ]|$)|/collections\\?[^ "]+)\` [1h]))`;
    const collItemsTsQuery = `sum(count_over_time(${baseStream} |~ \`"[A-Z]+ (?:(?:/api)?/stac)?/collections/[^/ ?"]+/items(?:[? ]|$)\` [1h]))`;
    const singleItemTsQuery = `sum(count_over_time(${baseStream} |~ \`"[A-Z]+ (?:(?:/api)?/stac)?/collections/[^/ ?"]+/items/[^/ ?"]+(?:[? ]|$)\` [1h]))`;
    const collMetaTsQuery = `sum(count_over_time(${baseStream} |~ \`"[A-Z]+ (?:(?:/api)?/stac)?/collections/[^/ ?"]+(?:/queryables)?(?:[? ]|$)\` !~ \`/items\` [1h]))`;
    const collListTsQuery = `sum(count_over_time(${baseStream} |~ \`"[A-Z]+ (?:(?:/api)?/stac)?/(?:collections(?: HTTP/|[ ]|$)|conformance|queryables|api|(?:\\?| HTTP))\` [1h]))`;
    const otherTsQuery = `sum(count_over_time(${baseStream} !~ \`(?i)(?:/search|/collections|/conformance|/queryables|/api|/stac/ HTTP)\` [1h]))`;
    const status2xxTsQuery = `sum(count_over_time(${baseStream} |~ \`HTTP/[0-9.]+" 2[0-9]{2}\` [1h]))`;
    const status3xxTsQuery = `sum(count_over_time(${baseStream} |~ \`HTTP/[0-9.]+" 3[0-9]{2}\` [1h]))`;
    const status4xxTsQuery = `sum(count_over_time(${baseStream} |~ \`HTTP/[0-9.]+" 4[0-9]{2}\` [1h]))`;
    const status5xxTsQuery = `sum(count_over_time(${baseStream} |~ \`HTTP/[0-9.]+" 5[0-9]{2}\` [1h]))`;

    const [
      [statusRes, searchRes, collectionsRes, clientsRes, pathsRes],
      [searchTsRes, collItemsTsRes, singleItemTsRes, collMetaTsRes, collListTsRes, otherTsRes, status2xxTsRes, status3xxTsRes, status4xxTsRes, status5xxTsRes]
    ] = await Promise.all([
      Promise.all([
        queryLokiInstant(statusQuery, now, LOKI_TIMEOUT).catch(() => null),
        queryLokiInstant(searchQuery, now, LOKI_TIMEOUT).catch(() => null),
        queryLokiInstant(collectionsQuery, now, LOKI_TIMEOUT).catch(() => null),
        queryLokiInstant(clientsQuery, now, LOKI_TIMEOUT).catch(() => null),
        queryLokiInstant(pathsQuery, now, LOKI_TIMEOUT).catch(() => null)
      ]),
      Promise.all([
        queryLokiRange(searchTsQuery, startMs, endMs, '1h', LOKI_TIMEOUT).catch(() => null),
        queryLokiRange(collItemsTsQuery, startMs, endMs, '1h', LOKI_TIMEOUT).catch(() => null),
        queryLokiRange(singleItemTsQuery, startMs, endMs, '1h', LOKI_TIMEOUT).catch(() => null),
        queryLokiRange(collMetaTsQuery, startMs, endMs, '1h', LOKI_TIMEOUT).catch(() => null),
        queryLokiRange(collListTsQuery, startMs, endMs, '1h', LOKI_TIMEOUT).catch(() => null),
        queryLokiRange(otherTsQuery, startMs, endMs, '1h', LOKI_TIMEOUT).catch(() => null),
        queryLokiRange(status2xxTsQuery, startMs, endMs, '1h', LOKI_TIMEOUT).catch(() => null),
        queryLokiRange(status3xxTsQuery, startMs, endMs, '1h', LOKI_TIMEOUT).catch(() => null),
        queryLokiRange(status4xxTsQuery, startMs, endMs, '1h', LOKI_TIMEOUT).catch(() => null),
        queryLokiRange(status5xxTsQuery, startMs, endMs, '1h', LOKI_TIMEOUT).catch(() => null)
      ])
    ]);

    const parseSeriesPoints = (data) => {
      if (!data?.result || !Array.isArray(data.result)) return {};
      const map = {};
      for (const stream of data.result) {
        if (Array.isArray(stream.values)) {
          for (const [secTs, countStr] of stream.values) {
            const ts = Math.floor(Number(secTs)) * 1000;
            map[ts] = (map[ts] || 0) + (parseInt(countStr, 10) || 0);
          }
        }
      }
      return map;
    };

    const parseMap = (res, keyProp) => {
      const map = {};
      if (res?.result && Array.isArray(res.result)) {
        for (const item of res.result) {
          const k = item.metric?.[keyProp];
          if (k) map[k] = (map[k] || 0) + (parseInt(item.value?.[1] || '0', 10));
        }
      }
      return map;
    };

    const searchMap = parseSeriesPoints(searchTsRes);
    const collItemsMap = parseSeriesPoints(collItemsTsRes);
    const singleItemMap = parseSeriesPoints(singleItemTsRes);
    const collMetaMap = parseSeriesPoints(collMetaTsRes);
    const collListMap = parseSeriesPoints(collListTsRes);
    const otherMap = parseSeriesPoints(otherTsRes);
    const s2xxMap = parseSeriesPoints(status2xxTsRes);
    const s3xxMap = parseSeriesPoints(status3xxTsRes);
    const s4xxMap = parseSeriesPoints(status4xxTsRes);
    const s5xxMap = parseSeriesPoints(status5xxTsRes);

    const parsedPaths = {};
    if (pathsRes?.result && Array.isArray(pathsRes.result)) {
      for (const r of pathsRes.result) {
        const m = r.metric?.method || 'GET';
        const p = r.metric?.path || '/';
        parsedPaths[`${m} ${p}`] = parseInt(r.value?.[1] || '0', 10);
      }
    }

    if (!stac24hBuckets.has(targetNamespace)) {
      stac24hBuckets.set(targetNamespace, new Map());
    }
    const nsBuckets = stac24hBuckets.get(targetNamespace);

    stac24hTotals.set(targetNamespace, {
      collections: parseMap(collectionsRes, 'collection'),
      clients: parseMap(clientsRes, 'client'),
      paths: parsedPaths,
      warmedAt: now
    });

    for (let i = 23; i >= 0; i--) {
      const hourTs = Math.floor((now - i * 3600 * 1000) / (3600 * 1000)) * (3600 * 1000);
      const findVal = (m) => {
        let val = m[hourTs] || 0;
        if (!val) {
          for (const [k, v] of Object.entries(m)) {
            if (Math.abs(Number(k) - hourTs) < 1800 * 1000) { val = v; break; }
          }
        }
        return val;
      };

      nsBuckets.set(hourTs, {
        timestamp: hourTs,
        search: findVal(searchMap),
        collectionItems: findVal(collItemsMap),
        singleItem: findVal(singleItemMap),
        collectionMetadata: findVal(collMetaMap),
        collectionsList: findVal(collListMap),
        other: findVal(otherMap),
        status2xx: findVal(s2xxMap),
        status3xx: findVal(s3xxMap),
        status4xx: findVal(s4xxMap),
        status5xx: findVal(s5xxMap),
        collections: {},
        clients: {},
        methods: {},
        paths: {},
        errors: []
      });
    }

    console.log(`[EOAPI-CACHE] Successfully warmed up 24h rolling cache (${nsBuckets.size} hourly buckets) for ${targetNamespace}`);
  } catch (err) {
    console.warn('[EOAPI-CACHE] Warmup failed:', err.message);
  }
}

/**
 * Initializes the 24h rolling cache on startup.
 */
async function initStac24hCache(namespace) {
  const targetNamespace = namespace || process.env.ARGO_NAMESPACE || 'default';
  console.log(`[EOAPI-CACHE] Initializing 24h rolling STAC cache for namespace: ${targetNamespace}`);
  await warmupStac24h(targetNamespace);
}

/**
 * Extracts Grafana-aligned STAC access statistics and timeseries.
 * For 24h view: instantly aggregates the in-memory 5-minute sliding window buckets.
 * For 30d view: queries Loki range directly.
 */
async function getStacAccessStats(namespace, timeRange = '24h') {
  const targetNamespace = namespace || process.env.ARGO_NAMESPACE || 'default';
  const now = Date.now();

  // --- 24H IN-MEMORY SLIDING WINDOW AGGREGATION ---
  if (timeRange === '24h') {
    let nsBuckets = stac24hBuckets.get(targetNamespace);
    
    // If no buckets are stored yet or cache is unpopulated, warm up immediately
    if (!nsBuckets || nsBuckets.size < 2) {
      await warmupStac24h(targetNamespace);
      nsBuckets = stac24hBuckets.get(targetNamespace);
    }

    const buckets = Array.from((stac24hBuckets.get(targetNamespace) || new Map()).values());

    let totalRequests = 0;
    let searchRequests = 0;
    let clientErrors4xx = 0;
    let serverErrors5xx = 0;

    const baseTotals = stac24hTotals.get(targetNamespace) || { collections: {}, clients: {}, paths: {}, warmedAt: 0 };
    const allCollections = { ...baseTotals.collections };
    const allClients = { ...baseTotals.clients };
    const allMethods = {};
    const allPaths = { ...baseTotals.paths };
    const allErrors = [];

    // Group into 24 hourly buckets for the chart
    const hourlyMap = new Map();
    for (let i = 23; i >= 0; i--) {
      const hourTs = Math.floor((now - i * 3600 * 1000) / (3600 * 1000)) * (3600 * 1000);
      const d = new Date(hourTs);
      const label = `${String(d.getHours()).padStart(2, '0')}:00`;
      hourlyMap.set(hourTs, {
        time: label,
        timestamp: hourTs,
        search: 0,
        collectionItems: 0,
        singleItem: 0,
        collectionMetadata: 0,
        collectionsList: 0,
        other: 0,
        status2xx: 0,
        status3xx: 0,
        status4xx: 0,
        status5xx: 0
      });
    }

    for (const b of buckets) {
      const bTotal = (b.status2xx || 0) + (b.status3xx || 0) + (b.status4xx || 0) + (b.status5xx || 0);
      totalRequests += bTotal;
      searchRequests += b.search || 0;
      clientErrors4xx += b.status4xx || 0;
      serverErrors5xx += b.status5xx || 0;

      // Only merge delta maps from new 5m buckets recorded after warmup to avoid double-counting
      if (b.timestamp > (baseTotals.warmedAt || 0)) {
        for (const [col, c] of Object.entries(b.collections || {})) {
          allCollections[col] = (allCollections[col] || 0) + c;
        }
        for (const [cl, c] of Object.entries(b.clients || {})) {
          allClients[cl] = (allClients[cl] || 0) + c;
        }
        for (const [m, c] of Object.entries(b.methods || {})) {
          allMethods[m] = (allMethods[m] || 0) + c;
        }
        for (const [p, c] of Object.entries(b.paths || {})) {
          allPaths[p] = (allPaths[p] || 0) + c;
        }
        for (const err of (b.errors || [])) {
          allErrors.push(err);
        }
      }
      for (const err of (b.errors || [])) {
        allErrors.push(err);
      }

      // Find corresponding hourly bucket
      const hourTs = Math.floor(b.timestamp / (3600 * 1000)) * (3600 * 1000);
      const hBucket = hourlyMap.get(hourTs);
      if (hBucket) {
        hBucket.search += b.search || 0;
        hBucket.collectionItems += b.collectionItems || 0;
        hBucket.singleItem += b.singleItem || 0;
        hBucket.collectionMetadata += b.collectionMetadata || 0;
        hBucket.collectionsList += b.collectionsList || 0;
        hBucket.other += b.other || 0;
        hBucket.status2xx += b.status2xx || 0;
        hBucket.status3xx += b.status3xx || 0;
        hBucket.status4xx += b.status4xx || 0;
        hBucket.status5xx += b.status5xx || 0;
      }
    }

    const topCollections = Object.entries(allCollections)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([collection, requests]) => ({ collection, requests }));

    const topClients = Object.entries(allClients)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 10)
      .map(([client, requests]) => ({ client, requests }));

    const httpMethods = Object.entries(allMethods)
      .sort((a, b) => b[1] - a[1])
      .map(([method, count]) => ({ method, count }));

    const topPaths = Object.entries(allPaths)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 15)
      .map(([key, requests]) => {
        const [m, ...pParts] = key.split(' ');
        return { method: m, path: pParts.join(' '), requests };
      });

    return {
      overview: {
        totalRequests,
        avgReqPerMin: Number((totalRequests / (24 * 60)).toFixed(2)),
        uniqueClients: Object.keys(allClients).length,
        searchRequests,
        clientErrors4xx,
        serverErrors5xx
      },
      timeseries: Array.from(hourlyMap.values()),
      topCollections,
      topClients,
      httpMethods,
      topPaths,
      errors: allErrors.slice(0, 15)
    };
  }

  // --- 30D LOKI QUERY FALLBACK (if called directly) ---
  const is30d = true;
  const rangeMs = 30 * 24 * 3600 * 1000;
  const startMs = now - rangeMs;
  const endMs = now;
  const step = '1d';
  const rangeWindow = '30d';
  const windowMinutes = 30 * 24 * 60;

  const baseStream = `{namespace="${targetNamespace}", pod=~".*(stac|eoapi).*"} |~ \`HTTP/[0-9.]+" [0-9]{3}\` ${NOISE_FILTER}`;

  const parseVectorStreams = (data) => {
    if (!data?.result || !Array.isArray(data.result)) return [];
    return data.result;
  };

  const parseSeriesPoints = (data) => {
    if (!data?.result || !Array.isArray(data.result)) return {};
    const map = {};
    for (const stream of data.result) {
      if (Array.isArray(stream.values)) {
        for (const [secTs, countStr] of stream.values) {
          const ts = Math.floor(Number(secTs)) * 1000;
          map[ts] = (map[ts] || 0) + (parseInt(countStr, 10) || 0);
        }
      }
    }
    return map;
  };

  try {
    // 1. Overview & Tables Queries (evaluated over rangeWindow)
    const statusQuery = `sum by (status) (count_over_time(${baseStream} | regexp \`(?P<client>\\\\S+):\\\\d+ - "(?P<method>[A-Z]+) (?P<path>[^ ?"]+)\\\\S* HTTP/[0-9.]+" (?P<status>[0-9]{3})\` [${rangeWindow}]))`;
    const searchQuery = `sum(count_over_time(${baseStream} |~ \`"[A-Z]+ (?:(?:/api)?/stac)?(?:/search(?:[? ]|$)|/collections\\?[^ "]+)\` [${rangeWindow}]))`;
    const clientsQuery = `sum by (client) (count_over_time(${baseStream} | regexp \`(?P<client>\\\\S+):\\\\d+ - "(?P<method>[A-Z]+)\` | client != "" [${rangeWindow}]))`;
    const collectionsQuery = `topk(10, sum by (collection) (count_over_time(${baseStream} |~ \`/collections/[^/ ?"]+\` | regexp \`/collections/(?P<collection>[^/ ?"]+)\` | collection != "" | collection != "items" | collection != "queryables" [${rangeWindow}])))`;
    const methodsQuery = `sum by (method) (count_over_time(${baseStream} | regexp \`"(?P<method>[A-Z]+) \` | method != "" [${rangeWindow}]))`;
    const pathsQuery = `topk(15, sum by (method, path) (count_over_time(${baseStream} | regexp \`"(?P<method>[A-Z]+) (?P<path>[^ ?"]+)\` | path != "" [${rangeWindow}])))`;
    const errorsQuery = `topk(15, sum by (status, method, path) (count_over_time(${baseStream} | regexp \`(?P<client>\\\\S+):\\\\d+ - "(?P<method>[A-Z]+) (?P<path>[^ ?"]+)\\\\S* HTTP/[0-9.]+" (?P<status>[0-9]{3})\` | status=~"[45].." [${rangeWindow}])))`;

    // 2. Timeseries Queries (by endpoint type and status class)
    const searchTsQuery = `sum(count_over_time(${baseStream} |~ \`"[A-Z]+ (?:(?:/api)?/stac)?(?:/search(?:[? ]|$)|/collections\\?[^ "]+)\` [${step}]))`;
    const collItemsTsQuery = `sum(count_over_time(${baseStream} |~ \`"[A-Z]+ (?:(?:/api)?/stac)?/collections/[^/ ?"]+/items(?:[? ]|$)\` [${step}]))`;
    const singleItemTsQuery = `sum(count_over_time(${baseStream} |~ \`"[A-Z]+ (?:(?:/api)?/stac)?/collections/[^/ ?"]+/items/[^/ ?"]+(?:[? ]|$)\` [${step}]))`;
    const collMetaTsQuery = `sum(count_over_time(${baseStream} |~ \`"[A-Z]+ (?:(?:/api)?/stac)?/collections/[^/ ?"]+(?:/queryables)?(?:[? ]|$)\` !~ \`/items\` [${step}]))`;
    const collListTsQuery = `sum(count_over_time(${baseStream} |~ \`"[A-Z]+ (?:(?:/api)?/stac)?/(?:collections(?: HTTP/|[ ]|$)|conformance|queryables|api|(?:\\?| HTTP))\` [${step}]))`;
    const otherTsQuery = `sum(count_over_time(${baseStream} !~ \`(?i)(?:/search|/collections|/conformance|/queryables|/api|/stac/ HTTP)\` [${step}]))`;

    const status2xxTsQuery = `sum(count_over_time({namespace="${targetNamespace}", pod=~".*stac.*"} |~ \`HTTP/[0-9.]+" 2[0-9]{2}\` ${NOISE_FILTER} [${step}]))`;
    const status3xxTsQuery = `sum(count_over_time({namespace="${targetNamespace}", pod=~".*stac.*"} |~ \`HTTP/[0-9.]+" 3[0-9]{2}\` ${NOISE_FILTER} [${step}]))`;
    const status4xxTsQuery = `sum(count_over_time({namespace="${targetNamespace}", pod=~".*stac.*"} |~ \`HTTP/[0-9.]+" 4[0-9]{2}\` ${NOISE_FILTER} [${step}]))`;
    const status5xxTsQuery = `sum(count_over_time({namespace="${targetNamespace}", pod=~".*stac.*"} |~ \`HTTP/[0-9.]+" 5[0-9]{2}\` ${NOISE_FILTER} [${step}]))`;

    // Execute Loki queries in 2 concurrent groups with a strict 4s timeout
    const LOKI_TIMEOUT = 4000;

    const [
      [statusRes, searchRes, clientsRes, collectionsRes, methodsRes, pathsRes, errorsRes],
      [searchTsRes, collItemsTsRes, singleItemTsRes, collMetaTsRes, collListTsRes, otherTsRes, status2xxTsRes, status3xxTsRes, status4xxTsRes, status5xxTsRes]
    ] = await Promise.all([
      Promise.all([
        queryLokiInstant(statusQuery, endMs, LOKI_TIMEOUT).catch(() => null),
        queryLokiInstant(searchQuery, endMs, LOKI_TIMEOUT).catch(() => null),
        queryLokiInstant(clientsQuery, endMs, LOKI_TIMEOUT).catch(() => null),
        queryLokiInstant(collectionsQuery, endMs, LOKI_TIMEOUT).catch(() => null),
        queryLokiInstant(methodsQuery, endMs, LOKI_TIMEOUT).catch(() => null),
        queryLokiInstant(pathsQuery, endMs, LOKI_TIMEOUT).catch(() => null),
        queryLokiInstant(errorsQuery, endMs, LOKI_TIMEOUT).catch(() => null)
      ]),
      Promise.all([
        queryLokiRange(searchTsQuery, startMs, endMs, step, LOKI_TIMEOUT).catch(() => null),
        queryLokiRange(collItemsTsQuery, startMs, endMs, step, LOKI_TIMEOUT).catch(() => null),
        queryLokiRange(singleItemTsQuery, startMs, endMs, step, LOKI_TIMEOUT).catch(() => null),
        queryLokiRange(collMetaTsQuery, startMs, endMs, step, LOKI_TIMEOUT).catch(() => null),
        queryLokiRange(collListTsQuery, startMs, endMs, step, LOKI_TIMEOUT).catch(() => null),
        queryLokiRange(otherTsQuery, startMs, endMs, step, LOKI_TIMEOUT).catch(() => null),
        queryLokiRange(status2xxTsQuery, startMs, endMs, step, LOKI_TIMEOUT).catch(() => null),
        queryLokiRange(status3xxTsQuery, startMs, endMs, step, LOKI_TIMEOUT).catch(() => null),
        queryLokiRange(status4xxTsQuery, startMs, endMs, step, LOKI_TIMEOUT).catch(() => null),
        queryLokiRange(status5xxTsQuery, startMs, endMs, step, LOKI_TIMEOUT).catch(() => null)
      ])
    ]);

    // Parse Overview & Tables
    let totalRequests = 0;
    let clientErrors4xx = 0;
    let serverErrors5xx = 0;

    for (const r of parseVectorStreams(statusRes)) {
      const code = parseInt(r.metric?.status || '0', 10);
      const val = parseInt(r.value?.[1] || '0', 10);
      totalRequests += val;
      if (code >= 400 && code < 500) clientErrors4xx += val;
      if (code >= 500) serverErrors5xx += val;
    }

    const searchRequests = parseInt(searchRes?.result?.[0]?.value?.[1] || '0', 10);
    const clientStreams = parseVectorStreams(clientsRes);
    const uniqueClients = clientStreams.length;

    const topClients = clientStreams
      .map(r => ({
        client: r.metric?.client || 'unknown',
        requests: parseInt(r.value?.[1] || '0', 10)
      }))
      .filter(c => c.client !== 'unknown' && c.requests > 0)
      .sort((a, b) => b.requests - a.requests)
      .slice(0, 10);

    const topCollections = parseVectorStreams(collectionsRes)
      .map(r => ({
        collection: r.metric?.collection || 'unknown',
        requests: parseInt(r.value?.[1] || '0', 10)
      }))
      .filter(c => c.collection !== 'unknown' && c.requests > 0)
      .sort((a, b) => b.requests - a.requests)
      .slice(0, 10);

    const httpMethods = parseVectorStreams(methodsRes)
      .map(r => ({
        method: r.metric?.method || 'GET',
        count: parseInt(r.value?.[1] || '0', 10)
      }))
      .filter(m => m.count > 0)
      .sort((a, b) => b.count - a.count);

    const topPaths = parseVectorStreams(pathsRes)
      .map(r => ({
        method: r.metric?.method || 'GET',
        path: r.metric?.path || '/',
        requests: parseInt(r.value?.[1] || '0', 10)
      }))
      .filter(p => p.requests > 0)
      .sort((a, b) => b.requests - a.requests)
      .slice(0, 15);

    const errors = parseVectorStreams(errorsRes)
      .map(r => ({
        status: parseInt(r.metric?.status || '0', 10),
        method: r.metric?.method || 'GET',
        path: r.metric?.path || '/',
        requests: parseInt(r.value?.[1] || '0', 10)
      }))
      .filter(e => e.requests > 0)
      .sort((a, b) => b.requests - a.requests)
      .slice(0, 15);

    // Build Timeseries Points
    const searchMap = parseSeriesPoints(searchTsRes);
    const collItemsMap = parseSeriesPoints(collItemsTsRes);
    const singleItemMap = parseSeriesPoints(singleItemTsRes);
    const collMetaMap = parseSeriesPoints(collMetaTsRes);
    const collListMap = parseSeriesPoints(collListTsRes);
    const otherMap = parseSeriesPoints(otherTsRes);

    const s2xxMap = parseSeriesPoints(status2xxTsRes);
    const s3xxMap = parseSeriesPoints(status3xxTsRes);
    const s4xxMap = parseSeriesPoints(status4xxTsRes);
    const s5xxMap = parseSeriesPoints(status5xxTsRes);

    const timeBuckets = [];
    const numBuckets = is30d ? 30 : 24;
    const bucketDurationMs = is30d ? 24 * 3600 * 1000 : 3600 * 1000;

    for (let i = numBuckets - 1; i >= 0; i--) {
      const ts = endMs - i * bucketDurationMs;
      const d = new Date(ts);
      const label = is30d
        ? `${String(d.getUTCDate()).padStart(2, '0')}.${String(d.getUTCMonth() + 1).padStart(2, '0')}`
        : `${String(d.getHours()).padStart(2, '0')}:00`;

      const findVal = (map) => {
        let best = 0;
        for (const [mTs, val] of Object.entries(map)) {
          if (Math.abs(Number(mTs) - ts) <= bucketDurationMs / 2) {
            best += val;
          }
        }
        return best;
      };

      timeBuckets.push({
        time: label,
        timestamp: ts,
        search: findVal(searchMap),
        collectionItems: findVal(collItemsMap),
        singleItem: findVal(singleItemMap),
        collectionMetadata: findVal(collMetaMap),
        collectionsList: findVal(collListMap),
        other: findVal(otherMap),
        status2xx: findVal(s2xxMap),
        status3xx: findVal(s3xxMap),
        status4xx: findVal(s4xxMap),
        status5xx: findVal(s5xxMap)
      });
    }

    const result = {
      overview: {
        totalRequests,
        avgReqPerMin: Number((totalRequests / windowMinutes).toFixed(2)),
        uniqueClients,
        searchRequests,
        clientErrors4xx,
        serverErrors5xx
      },
      timeseries: timeBuckets,
      topCollections,
      topClients,
      httpMethods,
      topPaths,
      errors
    };

    // Store in cache if requests were found or if no previous cache exists
    if (totalRequests > 0 || !cached) {
      stacStatsCache.set(cacheKey, { data: result, timestamp: now });
    } else if (cached) {
      // Keep existing good cache and extend TTL
      cached.timestamp = now;
      return cached.data;
    }

    return result;
  } catch (err) {
    console.warn('[EOAPI] Failed to get STAC access stats from Loki:', err.message);
    if (cached) {
      cached.timestamp = now;
      return cached.data;
    }
    return {
      overview: { totalRequests: 0, avgReqPerMin: 0, uniqueClients: 0, searchRequests: 0, clientErrors4xx: 0, serverErrors5xx: 0 },
      timeseries: [],
      topCollections: [],
      topClients: [],
      httpMethods: [],
      topPaths: [],
      errors: []
    };
  }
}

const titilerStatsCache = new Map();
const tipgStatsCache = new Map();

/**
 * Extracts 24h access stats and timeseries for TiTiler raster rendering.
 */
async function getTitilerAccessStats(namespace, timeRange = '24h') {
  const targetNamespace = namespace || process.env.ARGO_NAMESPACE || 'default';
  const now = Date.now();
  const cacheKey = `${targetNamespace}:${timeRange}`;
  const cached = titilerStatsCache.get(cacheKey);

  if (cached && (now - cached.timestamp < STAC_CACHE_TTL_MS)) {
    return cached.data;
  }

  const LOKI_TIMEOUT = 4000;
  const startMs = now - TWENTY_FOUR_HOURS_MS;
  const endMs = now;
  const baseStream = `{namespace="${targetNamespace}", pod=~".*(titiler|raster).*"} |~ \`HTTP/[0-9.]+" [0-9]{3}\` ${NOISE_FILTER}`;

  try {
    const totalQuery = `sum(count_over_time(${baseStream} [24h]))`;
    const layersQuery = `topk(10, sum by (layer) (count_over_time(${baseStream} | regexp "(?:/raster|/titiler)?/collections/(?P<layer>[a-zA-Z0-9_.-]+)" | layer != "tiles" | layer != "items" | layer != "collections" [24h]))) or topk(10, sum by (layer) (count_over_time(${baseStream} | regexp "(?:/raster|/titiler)?/(?:cog|searches)/(?P<layer>[a-zA-Z0-9_.-]+)" [24h])))`;
    const timeseriesQuery = `sum(count_over_time(${baseStream} [1h]))`;

    const [totalRes, layersRes, tsRes] = await Promise.all([
      queryLokiInstant(totalQuery, now, LOKI_TIMEOUT).catch(() => null),
      queryLokiInstant(layersQuery, now, LOKI_TIMEOUT).catch(() => null),
      queryLokiRange(timeseriesQuery, startMs, endMs, '1h', LOKI_TIMEOUT).catch(() => null)
    ]);

    const totalRenders = parseInt(totalRes?.result?.[0]?.value?.[1] || '0', 10);

    const topLayers = [];
    if (layersRes?.result && Array.isArray(layersRes.result)) {
      for (const r of layersRes.result) {
        const layer = r.metric?.layer;
        const count = parseInt(r.value?.[1] || '0', 10);
        if (layer && count > 0 && layer !== 'tiles' && layer !== 'items') {
          topLayers.push({ layer, count });
        }
      }
      topLayers.sort((a, b) => b.count - a.count);
    }

    const tsMap = {};
    if (tsRes?.result && Array.isArray(tsRes.result)) {
      for (const stream of tsRes.result) {
        if (Array.isArray(stream.values)) {
          for (const [secTs, countStr] of stream.values) {
            const ts = Math.floor(Number(secTs)) * 1000;
            tsMap[ts] = (tsMap[ts] || 0) + (parseInt(countStr, 10) || 0);
          }
        }
      }
    }

    const timeseries = [];
    for (let i = 23; i >= 0; i--) {
      const hourTs = Math.floor((now - i * 3600 * 1000) / (3600 * 1000)) * (3600 * 1000);
      const d = new Date(hourTs);
      const label = `${String(d.getHours()).padStart(2, '0')}:00`;
      let val = tsMap[hourTs] || 0;
      if (!val) {
        for (const [k, v] of Object.entries(tsMap)) {
          if (Math.abs(Number(k) - hourTs) < 1800 * 1000) { val = v; break; }
        }
      }
      timeseries.push({
        time: label,
        timestamp: hourTs,
        renders: val
      });
    }

    const result = {
      overview: {
        totalRenders,
        avgReqPerMin: Number((totalRenders / 1440).toFixed(2)),
        activeLayers: topLayers.length
      },
      timeseries,
      topLayers
    };

    titilerStatsCache.set(cacheKey, { data: result, timestamp: now });
    return result;
  } catch (err) {
    console.warn('[TITILER-STATS] Failed to fetch 24h stats:', err.message);
    return {
      overview: { totalRenders: 0, avgReqPerMin: 0, activeLayers: 0 },
      timeseries: [],
      topLayers: []
    };
  }
}

/**
 * Extracts 24h access stats and timeseries for TiPg vector queries.
 */
async function getTipgAccessStats(namespace, timeRange = '24h') {
  const targetNamespace = namespace || process.env.ARGO_NAMESPACE || 'default';
  const now = Date.now();
  const cacheKey = `${targetNamespace}:${timeRange}`;
  const cached = tipgStatsCache.get(cacheKey);

  if (cached && (now - cached.timestamp < STAC_CACHE_TTL_MS)) {
    return cached.data;
  }

  const LOKI_TIMEOUT = 4000;
  const startMs = now - TWENTY_FOUR_HOURS_MS;
  const endMs = now;
  const baseStream = `{namespace="${targetNamespace}", pod=~".*(tipg|vector).*"} |~ \`HTTP/[0-9.]+" [0-9]{3}\` ${NOISE_FILTER}`;

  try {
    const totalQuery = `sum(count_over_time(${baseStream} [24h]))`;
    const collsQuery = `topk(10, sum by (collection) (count_over_time(${baseStream} | regexp "(?:/vector|/tipg)?/collections/(?P<collection>[a-zA-Z0-9_.-]+)" | collection != "collections" | collection != "items" | collection != "conformance" [24h])))`;
    const timeseriesQuery = `sum(count_over_time(${baseStream} [1h]))`;

    const [totalRes, collsRes, tsRes] = await Promise.all([
      queryLokiInstant(totalQuery, now, LOKI_TIMEOUT).catch(() => null),
      queryLokiInstant(collsQuery, now, LOKI_TIMEOUT).catch(() => null),
      queryLokiRange(timeseriesQuery, startMs, endMs, '1h', LOKI_TIMEOUT).catch(() => null)
    ]);

    const totalQueries = parseInt(totalRes?.result?.[0]?.value?.[1] || '0', 10);

    const topCollections = [];
    if (collsRes?.result && Array.isArray(collsRes.result)) {
      for (const r of collsRes.result) {
        const collection = r.metric?.collection;
        const count = parseInt(r.value?.[1] || '0', 10);
        if (collection && count > 0 && collection !== 'collections' && collection !== 'items') {
          topCollections.push({ collection, count });
        }
      }
      topCollections.sort((a, b) => b.count - a.count);
    }

    const tsMap = {};
    if (tsRes?.result && Array.isArray(tsRes.result)) {
      for (const stream of tsRes.result) {
        if (Array.isArray(stream.values)) {
          for (const [secTs, countStr] of stream.values) {
            const ts = Math.floor(Number(secTs)) * 1000;
            tsMap[ts] = (tsMap[ts] || 0) + (parseInt(countStr, 10) || 0);
          }
        }
      }
    }

    const timeseries = [];
    for (let i = 23; i >= 0; i--) {
      const hourTs = Math.floor((now - i * 3600 * 1000) / (3600 * 1000)) * (3600 * 1000);
      const d = new Date(hourTs);
      const label = `${String(d.getHours()).padStart(2, '0')}:00`;
      let val = tsMap[hourTs] || 0;
      if (!val) {
        for (const [k, v] of Object.entries(tsMap)) {
          if (Math.abs(Number(k) - hourTs) < 1800 * 1000) { val = v; break; }
        }
      }
      timeseries.push({
        time: label,
        timestamp: hourTs,
        queries: val
      });
    }

    const result = {
      overview: {
        totalQueries,
        avgReqPerMin: Number((totalQueries / 1440).toFixed(2)),
        activeCollections: topCollections.length
      },
      timeseries,
      topCollections
    };

    tipgStatsCache.set(cacheKey, { data: result, timestamp: now });
    return result;
  } catch (err) {
    console.warn('[TIPG-STATS] Failed to fetch 24h stats:', err.message);
    return {
      overview: { totalQueries: 0, avgReqPerMin: 0, activeCollections: 0 },
      timeseries: [],
      topCollections: []
    };
  }
}

eoapiPlugin.getStacAccessStats = getStacAccessStats;
eoapiPlugin.getTitilerAccessStats = getTitilerAccessStats;
eoapiPlugin.getTipgAccessStats = getTipgAccessStats;
eoapiPlugin.clearStacStatsCache = () => {
  clearStacStatsCache();
  titilerStatsCache.clear();
  tipgStatsCache.clear();
};
eoapiPlugin.syncStac24hDelta = syncStac24hDelta;
eoapiPlugin.initStac24hCache = initStac24hCache;

module.exports = eoapiPlugin;
