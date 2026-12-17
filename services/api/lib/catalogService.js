const axios = require("axios");

let Pool = null;
try {
  // Gracefully load pg module so absence of the package never prevents server startup
  Pool = require("pg").Pool;
} catch {
  // pg module not installed in this environment
}

let cachedPool = null;
let cachedPoolKey = null;

/**
 * Retrieves database connection options from Kubernetes secret 'eoapi-db' or environment variables.
 */
async function getDbCredentials(namespace = "default", coreV1Api = null) {
  // 1. Direct environment variable overrides
  if (process.env.EOAPI_DB_NAME || process.env.PGDATABASE) {
    return {
      database: process.env.EOAPI_DB_NAME || process.env.PGDATABASE,
      host: process.env.EOAPI_DB_HOST || process.env.PGHOST || "localhost",
      port: parseInt(
        process.env.EOAPI_DB_PORT || process.env.PGPORT || "5432",
        10,
      ),
      user: process.env.EOAPI_DB_USER || process.env.PGUSER || "postgres",
      password: process.env.EOAPI_DB_PASSWORD || process.env.PGPASSWORD || "",
    };
  }

  // 2. Read from Kubernetes Secret (default name: 'eoapi-db')
  const secretName = process.env.EOAPI_DB_SECRET_NAME || "eoapi-db";
  if (coreV1Api) {
    try {
      let secretRes = null;
      if (typeof coreV1Api.readNamespacedSecret === "function") {
        try {
          secretRes = await coreV1Api.readNamespacedSecret({
            name: secretName,
            namespace,
          });
        } catch (e1) {
          secretRes = await coreV1Api.readNamespacedSecret(
            secretName,
            namespace,
          );
        }
      }

      const secretData = secretRes?.body?.data || secretRes?.data;
      if (secretData) {
        const decode = (k) => {
          if (!secretData[k]) return "";
          try {
            return Buffer.from(secretData[k], "base64").toString("utf8").trim();
          } catch {
            return String(secretData[k]).trim();
          }
        };

        const dbname =
          decode("dbname") || decode("database") || decode("POSTGRES_DB");
        const host = decode("host") || decode("POSTGRES_HOST");
        const user =
          decode("user") || decode("username") || decode("POSTGRES_USER");
        const password = decode("password") || decode("POSTGRES_PASSWORD");
        const portStr = decode("port") || decode("POSTGRES_PORT") || "5432";

        if (dbname && host) {
          return {
            database: dbname,
            host,
            user: user || "postgres",
            password,
            port: parseInt(portStr, 10) || 5432,
          };
        }
      }
    } catch (err) {
      // Secret not found or permission denied
    }
  }

  return null;
}

/**
 * Returns a PostgreSQL connection pool configured strictly in READ-ONLY transaction mode.
 */
async function getPgstacPool(namespace = "default", coreV1Api = null) {
  if (!Pool) {
    try {
      Pool = require("pg").Pool;
    } catch {
      // Optional pg module is not installed in this container environment
      return null;
    }
  }

  const creds = await getDbCredentials(namespace, coreV1Api);
  if (!creds) return null;

  const poolKey = `${creds.user}@${creds.host}:${creds.port}/${creds.database}`;
  if (cachedPool && cachedPoolKey === poolKey) {
    return cachedPool;
  }

  if (cachedPool) {
    try {
      await cachedPool.end();
    } catch {}
  }

  const pool = new Pool({
    host: creds.host,
    port: creds.port,
    database: creds.database,
    user: creds.user,
    password: creds.password,
    max: 5,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 5000,
  });

  // Enforce read-only at the session level to prevent any mutations from GitArgo
  pool.on("connect", (client) => {
    client
      .query(
        "SET SESSION CHARACTERISTICS AS TRANSACTION READ ONLY; SET search_path TO pgstac, public;",
      )
      .catch((err) => {
        console.warn(
          "[PGSTAC DB] Warning: Failed to set session read-only and search_path:",
          err.message,
        );
      });
  });

  cachedPool = pool;
  cachedPoolKey = poolKey;
  return pool;
}

/**
 * Queries pgstac database for collections and item counts.
 */
async function fetchPgstacCollections(pool) {
  if (!pool) return [];

  try {
    // 1. Fetch collections table (checking pgstac.collections first, then fallback to public)
    let collectionsRes = null;
    try {
      collectionsRes = await pool.query(`
        SELECT 
          id, 
          content,
          content->>'title' as title,
          content->>'description' as description,
          COALESCE(content->>'created', content->'extent'->'temporal'->'interval'->0->>0) as created,
          content->>'updated' as updated
        FROM pgstac.collections
        ORDER BY id ASC
      `);
    } catch {
      collectionsRes = await pool.query(`
        SELECT 
          id, 
          content,
          content->>'title' as title,
          content->>'description' as description,
          COALESCE(content->>'created', content->'extent'->'temporal'->'interval'->0->>0) as created,
          content->>'updated' as updated
        FROM collections
        ORDER BY id ASC
      `);
    }

    // 2. Fetch item counts per collection (checking pgstac.items first)
    let itemCountsMap = {};
    try {
      let itemsRes = null;
      try {
        itemsRes = await pool.query(`
          SELECT collection, count(*)::int as count 
          FROM pgstac.items 
          GROUP BY collection
        `);
      } catch {
        itemsRes = await pool.query(`
          SELECT collection, count(*)::int as count 
          FROM items 
          GROUP BY collection
        `);
      }
      for (const row of itemsRes.rows) {
        itemCountsMap[row.collection] = parseInt(row.count, 10) || 0;
      }
    } catch (e) {
      console.warn(
        "[PGSTAC DB] Item counts query failed, fallback to content summaries:",
        e.message,
      );
    }

    return collectionsRes.rows.map((r) => {
      const content = r.content || {};
      const countFromSummary =
        content.summaries?.items || content["item:count"];
      const itemCount =
        itemCountsMap[r.id] ??
        (typeof countFromSummary === "number" ? countFromSummary : 0);

      return {
        id: r.id,
        title: r.title || r.id,
        description: r.description || "",
        created: r.created || null,
        updated: r.updated || null,
        itemCount,
        managed: true,
        source: "pgstac",
      };
    });
  } catch (err) {
    console.warn("[PGSTAC DB] Query failed:", err.message);
    return [];
  }
}

/**
 * Queries pgstac database directly for daily item additions and updates over the last 30 days.
 */
async function fetchPgstac30DayChanges(pool) {
  if (!pool) return new Map();

  const changesByDateAndCol = new Map();

  try {
    // 1. Query items added per day directly from postgres
    const addedRes = await pool.query(`
      SELECT 
        collection,
        date_trunc('day', COALESCE(
          NULLIF(content->'properties'->>'created', '')::timestamptz,
          NULLIF(content->>'created', '')::timestamptz,
          datetime
        ))::date::text as day,
        count(*)::int as count
      FROM items
      WHERE COALESCE(
        NULLIF(content->'properties'->>'created', '')::timestamptz,
        NULLIF(content->>'created', '')::timestamptz,
        datetime
      ) >= NOW() - INTERVAL '30 days'
      GROUP BY collection, day
    `);

    for (const row of addedRes.rows) {
      if (!row.collection || !row.day) continue;
      const key = `${row.day}::${row.collection}`;
      if (!changesByDateAndCol.has(key)) {
        changesByDateAndCol.set(key, { added: 0, updates: 0, deletions: 0 });
      }
      changesByDateAndCol.get(key).added += parseInt(row.count, 10) || 0;
    }
  } catch (err) {
    // Fallback using datetime column if jsonb created timestamp casting fails
    try {
      const fallbackRes = await pool.query(`
        SELECT 
          collection,
          date_trunc('day', datetime)::date::text as day,
          count(*)::int as count
        FROM items
        WHERE datetime >= NOW() - INTERVAL '30 days'
        GROUP BY collection, day
      `);
      for (const row of fallbackRes.rows) {
        if (!row.collection || !row.day) continue;
        const key = `${row.day}::${row.collection}`;
        if (!changesByDateAndCol.has(key)) {
          changesByDateAndCol.set(key, { added: 0, updates: 0, deletions: 0 });
        }
        changesByDateAndCol.get(key).added += parseInt(row.count, 10) || 0;
      }
    } catch {
      // Fallback query ignore
    }
  }

  try {
    // 2. Query items updated per day directly from postgres
    const updatedRes = await pool.query(`
      SELECT 
        collection,
        date_trunc('day', COALESCE(
          NULLIF(content->'properties'->>'updated', '')::timestamptz,
          NULLIF(content->>'updated', '')::timestamptz
        ))::date::text as day,
        count(*)::int as count
      FROM items
      WHERE COALESCE(
        NULLIF(content->'properties'->>'updated', '')::timestamptz,
        NULLIF(content->>'updated', '')::timestamptz
      ) >= NOW() - INTERVAL '30 days'
        AND (content->'properties'->>'updated') IS DISTINCT FROM (content->'properties'->>'created')
      GROUP BY collection, day
    `);

    for (const row of updatedRes.rows) {
      if (!row.collection || !row.day) continue;
      const key = `${row.day}::${row.collection}`;
      if (!changesByDateAndCol.has(key)) {
        changesByDateAndCol.set(key, { added: 0, updates: 0, deletions: 0 });
      }
      changesByDateAndCol.get(key).updates += parseInt(row.count, 10) || 0;
    }
  } catch {
    // Updates query optional
  }

  return changesByDateAndCol;
}

/**
 * Queries pgstac database directly for item mutations on a specific date (YYYY-MM-DD).
 */
async function queryPgstacMutationsForDate(pool, dateStr) {
  if (!pool || !dateStr) return {};

  const result = {};

  try {
    const res = await pool.query(
      `
      SELECT 
        collection,
        count(*) FILTER (WHERE date_trunc('day', COALESCE(
          NULLIF(content->'properties'->>'created', '')::timestamptz,
          NULLIF(content->>'created', '')::timestamptz,
          datetime
        ))::date::text = $1)::int as added,
        count(*) FILTER (WHERE date_trunc('day', COALESCE(
          NULLIF(content->'properties'->>'updated', '')::timestamptz,
          NULLIF(content->>'updated', '')::timestamptz
        ))::date::text = $1 AND (content->'properties'->>'updated') IS DISTINCT FROM (content->'properties'->>'created'))::int as updates
      FROM items
      WHERE date_trunc('day', COALESCE(
        NULLIF(content->'properties'->>'created', '')::timestamptz,
        NULLIF(content->>'created', '')::timestamptz,
        datetime
      ))::date::text = $1
         OR date_trunc('day', COALESCE(
        NULLIF(content->'properties'->>'updated', '')::timestamptz,
        NULLIF(content->>'updated', '')::timestamptz
      ))::date::text = $1
      GROUP BY collection
    `,
      [dateStr],
    );

    for (const row of res.rows) {
      result[row.collection] = {
        added: parseInt(row.added, 10) || 0,
        updates: parseInt(row.updates, 10) || 0,
        deletions: 0,
      };
    }
  } catch (err) {
    console.warn(
      `[PGSTAC DB] queryPgstacMutationsForDate failed for ${dateStr}:`,
      err.message,
    );
  }

  return result;
}

/**
 * Fetches and parses external static STAC catalog.
 */
async function fetchExternalCatalog(catalogUrl) {
  if (!catalogUrl) return null;

  try {
    const res = await axios.get(catalogUrl, {
      timeout: 10000,
      headers: { Accept: "application/json" },
    });

    const catalogData = res.data;
    if (!catalogData || !Array.isArray(catalogData.links)) {
      return null;
    }

    const childLinks = catalogData.links.filter(
      (link) =>
        link &&
        (link.rel === "child" || link.rel === "item") &&
        (link.id || link.href),
    );

    const collections = childLinks.map((link) => {
      const id =
        link.id ||
        link.href.replace(/^\.\//, "").replace(/\/collection\.json$/, "");
      const asArray = (v) => (Array.isArray(v) ? v : v ? [v] : []);

      return {
        id,
        title: link.title || id,
        subtitle: link.subtitle || "",
        description: link.description || "",
        code: link.code || "",
        themes: asArray(link.themes),
        providers: asArray(link.providers),
        agency: asArray(link.agency),
        satellite: asArray(link.satellite),
        sensor: asArray(link.sensor),
        tags: asArray(link.tags),
        href: link.href || "",
        created: link.created || null,
        updated: link.updated || null,
        itemCount: typeof link.items === "number" ? link.items : null,
        source: "external-catalog",
      };
    });

    return {
      title: catalogData.title || "External Catalog",
      description: catalogData.description || "",
      stacVersion: catalogData.stac_version || "1.0.0",
      collections,
    };
  } catch (err) {
    console.warn(
      `[EXTERNAL CATALOG] Failed to fetch catalog from ${catalogUrl}:`,
      err.message,
    );
    return null;
  }
}

/**
 * Extracts collection mappings from Argo Workflows annotations (gitargo.eox.at/collections).
 */
async function extractWorkflowCollectionMappings(
  customObjectsApi,
  namespace = "default",
) {
  const mapping = new Map(); // collectionId -> Array<workflowInfo>

  if (
    !customObjectsApi ||
    typeof customObjectsApi.listNamespacedCustomObject !== "function"
  ) {
    return mapping;
  }

  try {
    let wfRes = null;
    try {
      wfRes = await customObjectsApi.listNamespacedCustomObject({
        group: "argoproj.io",
        version: "v1alpha1",
        namespace,
        plural: "workflows",
      });
    } catch (e1) {
      wfRes = await customObjectsApi.listNamespacedCustomObject(
        "argoproj.io",
        "v1alpha1",
        namespace,
        "workflows",
      );
    }

    const wfItems = wfRes?.items || wfRes?.body?.items || [];
    for (const wf of wfItems) {
      const annotations = wf.metadata?.annotations || {};
      const labels = wf.metadata?.labels || {};
      const rawCollAnnotation =
        annotations["gitargo.eox.at/collections"] ||
        annotations["gitargo.eox.at/managed-collections"] ||
        annotations["workflows.argoproj.io/collections"];

      if (!rawCollAnnotation) continue;

      let collIds = [];
      const trimmed = String(rawCollAnnotation).trim();
      if (trimmed.startsWith("[") && trimmed.endsWith("]")) {
        try {
          collIds = JSON.parse(trimmed);
        } catch {
          collIds = [trimmed];
        }
      } else {
        collIds = trimmed
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean);
      }

      const wfInfo = {
        name: wf.metadata?.name || "",
        phase: wf.status?.phase || "Unknown",
        user:
          labels["workflows.argoproj.io/creator-preferred-username"] ||
          labels["workflows.argoproj.io/creator"] ||
          "system",
        startedAt:
          wf.status?.startedAt || wf.metadata?.creationTimestamp || null,
        templateName:
          labels["workflows.argoproj.io/workflow-template"] ||
          labels["workflows.argoproj.io/workflow"] ||
          null,
        workflowFile:
          annotations["gitargo.eox.at/workflow-file"] ||
          labels["gitargo.eox.at/workflow-file"] ||
          null,
      };

      for (const cid of collIds) {
        if (!mapping.has(cid)) mapping.set(cid, []);
        mapping.get(cid).push(wfInfo);
      }
    }
  } catch (err) {
    // Argo workflows API might not be accessible or CRD missing
  }

  return mapping;
}

/**
 * Consolidates Catalog Collections data from pgstac DB, external static catalog,
 * Argo workflow annotations, and telemetry STAC access statistics.
 */
async function getCatalogCollectionsData({
  namespace = "default",
  coreV1Api = null,
  customObjectsApi = null,
  externalCatalogUrl = process.env.EXTERNAL_CATALOG_URL || null,
  stacAccessCounts = {},
}) {
  const pool = await getPgstacPool(namespace, coreV1Api);
  const [pgstacCollections, externalCatalog, workflowMappings] =
    await Promise.all([
      fetchPgstacCollections(pool),
      fetchExternalCatalog(externalCatalogUrl),
      extractWorkflowCollectionMappings(customObjectsApi, namespace),
    ]);

  const hasPgstacDb = Boolean(
    pool && (pgstacCollections.length > 0 || pool.totalCount !== undefined),
  );
  const hasExternalCatalog = Boolean(
    externalCatalog && externalCatalog.collections.length > 0,
  );

  // If neither is configured/available, return unconfigured
  if (!hasPgstacDb && !hasExternalCatalog) {
    return {
      configured: false,
      hasExternalCatalog: false,
      externalCatalogUrl: null,
      hasPgstacDb: false,
      collections: [],
    };
  }

  const pgstacMap = new Map();
  for (const pc of pgstacCollections) {
    pgstacMap.set(pc.id, pc);
  }

  const consolidatedList = [];
  const processedIds = new Set();

  // If external catalog is available, its collections form the primary list
  if (hasExternalCatalog) {
    for (const ec of externalCatalog.collections) {
      processedIds.add(ec.id);
      const pgMatch = pgstacMap.get(ec.id);
      const isManaged = Boolean(pgMatch);

      const accessCount = stacAccessCounts[ec.id] || 0;
      const managingWorkflows = workflowMappings.get(ec.id) || [];

      consolidatedList.push({
        id: ec.id,
        title: ec.title || pgMatch?.title || ec.id,
        subtitle: ec.subtitle || "",
        description: ec.description || pgMatch?.description || "",
        code: ec.code || "",
        themes: ec.themes || [],
        providers: ec.providers || [],
        agency: ec.agency || [],
        satellite: ec.satellite || [],
        sensor: ec.sensor || [],
        tags: ec.tags || [],
        href: ec.href || "",
        // Show pgstac dates or external dates
        created: pgMatch?.created || ec.created || null,
        updated: pgMatch?.updated || ec.updated || null,
        itemCount: pgMatch?.itemCount ?? ec.itemCount ?? 0,
        managed: isManaged,
        inExternalCatalog: true,
        accessCount,
        managingWorkflows,
      });
    }
  }

  // Include any additional pgstac collections that weren't in the external catalog
  for (const [id, pc] of pgstacMap.entries()) {
    if (!processedIds.has(id)) {
      processedIds.add(id);
      const accessCount = stacAccessCounts[id] || 0;
      const managingWorkflows = workflowMappings.get(id) || [];

      consolidatedList.push({
        id: pc.id,
        title: pc.title || pc.id,
        subtitle: "",
        description: pc.description || "",
        code: "",
        themes: [],
        providers: [],
        agency: [],
        satellite: [],
        sensor: [],
        tags: [],
        href: "",
        created: pc.created || null,
        updated: pc.updated || null,
        itemCount: pc.itemCount || 0,
        managed: true,
        inExternalCatalog: false,
        accessCount,
        managingWorkflows,
      });
    }
  }

  // 30-Day Timeline extraction (from postgres changes or archived parquet)
  const [archivedRecords, pgChangesMap] = await Promise.all([
    (async () => {
      try {
        const { getArchivedCollections } = require("./telemetryArchiver");
        if (typeof getArchivedCollections === "function") {
          return await getArchivedCollections(namespace, 30);
        }
      } catch (e) {
        // Parquet reader fallback
      }
      return [];
    })(),
    fetchPgstac30DayChanges(pool),
  ]);

  const archivedByDateAndCol = new Map();
  for (const r of archivedRecords) {
    const key = `${r.date}::${r.collectionId}`;
    archivedByDateAndCol.set(key, r);
  }

  const now = new Date();
  const todayUtc = new Date(
    Date.UTC(
      now.getUTCFullYear(),
      now.getUTCMonth(),
      now.getUTCDate(),
      0,
      0,
      0,
      0,
    ),
  );
  const ONE_DAY_MS = 24 * 60 * 60 * 1000;

  // Build 30-day timeline array (from 29 days ago up to today)
  const summaryTrend = [];
  const days30 = [];
  for (let offset = 29; offset >= 0; offset--) {
    const targetDate = new Date(todayUtc.getTime() - offset * ONE_DAY_MS);
    const dateStr = targetDate.toISOString().slice(0, 10);
    const label = `${String(targetDate.getUTCDate()).padStart(2, "0")}.${String(targetDate.getUTCMonth() + 1).padStart(2, "0")}`;
    days30.push({ date: dateStr, label, timestamp: targetDate.getTime() });
  }

  const managedCollectionsCount = consolidatedList.filter(
    (c) => c.managed,
  ).length;
  const externalCollectionsCount = consolidatedList.filter(
    (c) => c.inExternalCatalog,
  ).length;
  const currentTotalItems = consolidatedList.reduce(
    (acc, c) => acc + (c.itemCount || 0),
    0,
  );

  // Populate per-collection 30-day history with direct postgres changes
  for (const col of consolidatedList) {
    const currentCount = col.itemCount || 0;

    const dailyDeltas = days30.map((d) => {
      const rec = archivedByDateAndCol.get(`${d.date}::${col.id}`);
      const pgChange = pgChangesMap.get(`${d.date}::${col.id}`);

      const itemsAdded = pgChange?.added ?? rec?.itemsAdded ?? 0;
      const updates = pgChange?.updates ?? rec?.updates ?? 0;
      const deletions = pgChange?.deletions ?? rec?.deletions ?? 0;
      return {
        date: d.date,
        label: d.label,
        timestamp: d.timestamp,
        itemsAdded,
        updates,
        deletions,
        rawItemCount: rec?.itemCount,
      };
    });

    // Calculate monotonic/accurate daily item counts across the 30-day window
    // Start at currentCount today (offset 0, index 29) and work backwards
    let runningCount = currentCount;
    for (let idx = dailyDeltas.length - 1; idx >= 0; idx--) {
      dailyDeltas[idx].itemCount =
        dailyDeltas[idx].rawItemCount ?? runningCount;
      runningCount = Math.max(
        0,
        runningCount - dailyDeltas[idx].itemsAdded + dailyDeltas[idx].deletions,
      );
    }

    col.history = dailyDeltas.map((d) => ({
      date: d.date,
      label: d.label,
      timestamp: d.timestamp,
      itemCount: d.itemCount,
      itemsAdded: d.itemsAdded,
      updates: d.updates,
      deletions: d.deletions,
    }));
  }

  for (const d of days30) {
    const dayRecords = archivedRecords.filter((r) => r.date === d.date);
    if (dayRecords.length > 0) {
      const managedCount =
        dayRecords[0].totalManagedCollections ||
        dayRecords.filter((r) => r.managed).length;
      const extCount =
        dayRecords[0].totalExternalCollections ||
        dayRecords.filter((r) => r.inExternalCatalog).length;
      const totalItems = dayRecords.reduce(
        (sum, r) => sum + (r.itemCount || 0),
        0,
      );
      summaryTrend.push({
        date: d.date,
        label: d.label,
        timestamp: d.timestamp,
        managedCollections: managedCount,
        externalCollections: extCount,
        totalItems,
      });
    } else {
      // Calculate total items from per-collection history on this date
      const totalManagedItemsOnDay = consolidatedList
        .filter((c) => c.managed)
        .reduce((sum, c) => {
          const h = c.history?.find((item) => item.date === d.date);
          return sum + (h?.itemCount || 0);
        }, 0);

      summaryTrend.push({
        date: d.date,
        label: d.label,
        timestamp: d.timestamp,
        managedCollections: managedCollectionsCount,
        externalCollections: externalCollectionsCount,
        totalItems:
          totalManagedItemsOnDay > 0
            ? totalManagedItemsOnDay
            : currentTotalItems,
      });
    }
  }

  return {
    configured: true,
    hasExternalCatalog,
    externalCatalogUrl,
    externalCatalogTitle: externalCatalog?.title || null,
    hasPgstacDb,
    collections: consolidatedList,
    summaryTrend,
  };
}

module.exports = {
  getDbCredentials,
  getPgstacPool,
  fetchPgstacCollections,
  fetchPgstac30DayChanges,
  queryPgstacMutationsForDate,
  fetchExternalCatalog,
  extractWorkflowCollectionMappings,
  getCatalogCollectionsData,
};
