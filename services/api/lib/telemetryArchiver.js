let cron = null;
try {
  cron = require("node-cron");
} catch (e) {
  // node-cron not installed in container yet; native fallback scheduler will be used
}

const {
  S3Client,
  PutObjectCommand,
  HeadObjectCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  DeleteObjectsCommand,
  DeleteObjectCommand,
} = require("@aws-sdk/client-s3");
const {
  isParquetAvailable,
  operationsSchema,
  analyticsSchema,
  workflowsSchema,
  collectionsSchema,
  recordsToParquetBuffer,
} = require("./parquetHelper");
const {
  extractOperationsMetrics,
} = require("./extractors/operationsExtractor");
const { extractAnalyticsMetrics } = require("./extractors/analyticsExtractor");
const {
  getLokiErrorTrends,
  simplifyPodName,
  queryLokiInstant,
  queryLokiLogs,
} = require("./lokiService");
const {
  queryPrometheus,
  queryPrometheusRange,
  extractRouterServiceName,
} = require("./prometheusService");
const eoapiPlugin = require("./plugins/eoapiPlugin");

function simplifyServiceName(rawService) {
  if (!rawService || rawService === "unknown") return "";
  // Exclude Traefik internal infrastructure endpoints
  if (
    /^traefik(?:@|$)/i.test(rawService) ||
    /^api@internal$/i.test(rawService) ||
    /^noop@/i.test(rawService) ||
    /^prometheus/i.test(rawService)
  ) {
    return "";
  }
  let s = rawService.split("@")[0];
  s = s.replace(/-\d+$/, "");
  s = s.replace(/-(?:service|svc)$/i, "");
  return simplifyPodName(s) || s;
}

// Standard S3 bucket resolution using existing environment variables
function getTelemetryBucket() {
  return (
    process.env.S3_BUCKET ||
    process.env.BUCKET_NAME ||
    process.env.AWS_S3_BUCKET ||
    null
  );
}

// S3 Client configuration for Telemetry Archiver using standard existing environment variables
function getTelemetryS3Client() {
  const endpoint =
    process.env.S3_ENDPOINT ||
    process.env.AWS_ENDPOINT_URL ||
    process.env.AWS_S3_ENDPOINT;
  const accessKeyId =
    process.env.AWS_ACCESS_KEY_ID || process.env.S3_ACCESS_KEY;
  const secretAccessKey =
    process.env.AWS_SECRET_ACCESS_KEY || process.env.S3_SECRET_KEY;
  const region = process.env.AWS_REGION || "eu-nl";

  if (!accessKeyId || !secretAccessKey) {
    return null;
  }

  const clientConfig = {
    region,
    credentials: { accessKeyId, secretAccessKey },
    forcePathStyle: true,
  };

  if (endpoint) {
    let ep = endpoint;
    if (!ep.startsWith("http://") && !ep.startsWith("https://")) {
      ep = "https://" + ep;
    }
    clientConfig.endpoint = ep;
  }

  return new S3Client(clientConfig);
}

const BACKFILL_DAYS = parseInt(process.env.TELEMETRY_BACKFILL_DAYS || "30", 10);

/**
 * Returns Hive-partitioned path for a given date and telemetry type.
 * e.g., telemetry/operations/year=2026/month=11/day=30/operations.parquet
 */
function getPartitionKey(type, date) {
  const d = new Date(date);
  const year = d.getUTCFullYear();
  const month = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `telemetry/${type}/year=${year}/month=${month}/day=${day}/${type}.parquet`;
}

/**
 * Checks if a Parquet object exists in the S3 bucket.
 */
async function checkObjectExists(s3Client, bucket, key) {
  try {
    await s3Client.send(
      new HeadObjectCommand({
        Bucket: bucket,
        Key: key,
      }),
    );
    return true;
  } catch (err) {
    if (err.name === "NotFound" || err.$metadata?.httpStatusCode === 404) {
      return false;
    }
    // If permission or other error, assume not found or rethrow
    return false;
  }
}

/**
 * Backfills or archives telemetry data into cold Parquet storage in S3.
 * Checks up to BACKFILL_DAYS in the past for missing Parquet files and generates them.
 */
async function archiveTelemetry(options = {}) {
  const {
    s3Client = getTelemetryS3Client(),
    bucket = getTelemetryBucket(),
    namespace = process.env.ARGO_NAMESPACE || "default",
    backfillDays = BACKFILL_DAYS,
    k8sContext = {},
    force = false,
  } = options;

  if (!s3Client || !bucket) {
    return {
      success: false,
      coldStorageConfigured: false,
      reason:
        "S3 bucket not configured. Cold storage archiving inactive; hot telemetry remains active.",
      operationsArchived: 0,
      analyticsArchived: 0,
    };
  }

  if (!isParquetAvailable) {
    return {
      success: false,
      coldStorageConfigured: false,
      reason:
        "Parquet library not installed. Cold storage archiving inactive; hot telemetry remains active.",
      operationsArchived: 0,
      analyticsArchived: 0,
    };
  }

  const results = {
    success: true,
    coldStorageConfigured: true,
    operationsArchived: 0,
    analyticsArchived: 0,
    workflowsArchived: 0,
    errors: [],
  };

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

  // Iterate backwards from today to BACKFILL_DAYS ago
  for (let offset = 0; offset <= backfillDays; offset++) {
    const targetDate = new Date(todayUtc.getTime() - offset * ONE_DAY_MS);
    const dateStr = targetDate.toISOString().slice(0, 10);

    // 1. Operations Archiving
    const opsKey = getPartitionKey("operations", targetDate);
    const opsExists =
      !force && offset > 0
        ? await checkObjectExists(s3Client, bucket, opsKey)
        : false;

    if (!opsExists) {
      try {
        const opsRecords = await extractOperationsMetrics(namespace, {
          ...k8sContext,
          time: Math.floor(targetDate.getTime() / 1000),
        });
        const opsBuffer = await recordsToParquetBuffer(
          operationsSchema,
          opsRecords,
        );
        await s3Client.send(
          new PutObjectCommand({
            Bucket: bucket,
            Key: opsKey,
            Body: opsBuffer,
            ContentType: "application/vnd.apache.parquet",
          }),
        );
        results.operationsArchived++;
        console.log(
          `[ARCHIVER] Successfully archived operations parquet to s3://${bucket}/${opsKey}`,
        );
      } catch (err) {
        console.error(
          `[ARCHIVER] Error archiving operations for ${dateStr}:`,
          err.message,
        );
        results.errors.push({
          type: "operations",
          date: dateStr,
          error: err.message,
        });
      }
    }

    // 2. Analytics Archiving
    const analyticsKey = getPartitionKey("analytics", targetDate);
    const analyticsExists =
      !force && offset > 0
        ? await checkObjectExists(s3Client, bucket, analyticsKey)
        : false;

    if (!analyticsExists) {
      try {
        const analyticsRecords = await extractAnalyticsMetrics(namespace, {
          ...k8sContext,
          time: Math.floor(targetDate.getTime() / 1000),
        });
        const analyticsBuffer = await recordsToParquetBuffer(
          analyticsSchema,
          analyticsRecords,
        );
        await s3Client.send(
          new PutObjectCommand({
            Bucket: bucket,
            Key: analyticsKey,
            Body: analyticsBuffer,
            ContentType: "application/vnd.apache.parquet",
          }),
        );
        results.analyticsArchived++;
        console.log(
          `[ARCHIVER] Successfully archived analytics parquet to s3://${bucket}/${analyticsKey}`,
        );
      } catch (err) {
        console.error(
          `[ARCHIVER] Error archiving analytics for ${dateStr}:`,
          err.message,
        );
        results.errors.push({
          type: "analytics",
          date: dateStr,
          error: err.message,
        });
      }
    }

    // 3. Workflows Archiving
    const workflowsKey = getPartitionKey("workflows", targetDate);
    const workflowsExists =
      !force && offset > 0
        ? await checkObjectExists(s3Client, bucket, workflowsKey)
        : false;

    if (!workflowsExists && k8sContext.customObjectsApi) {
      try {
        const wfRecords = await extractWorkflowMetricsForDate(
          namespace,
          targetDate,
          k8sContext,
        );
        if (wfRecords && wfRecords.length > 0) {
          const wfBuffer = await recordsToParquetBuffer(
            workflowsSchema,
            wfRecords,
          );
          await s3Client.send(
            new PutObjectCommand({
              Bucket: bucket,
              Key: workflowsKey,
              Body: wfBuffer,
              ContentType: "application/vnd.apache.parquet",
            }),
          );
          results.workflowsArchived = (results.workflowsArchived || 0) + 1;
          console.log(
            `[ARCHIVER] Successfully archived workflows parquet to s3://${bucket}/${workflowsKey}`,
          );
        }
      } catch (err) {
        console.error(
          `[ARCHIVER] Error archiving workflows for ${dateStr}:`,
          err.message,
        );
        results.errors.push({
          type: "workflows",
          date: dateStr,
          error: err.message,
        });
      }
    }

    // 4. Collections Archiving
    const collectionsKey = getPartitionKey("collections", targetDate);
    const collectionsExists =
      !force && offset > 0
        ? await checkObjectExists(s3Client, bucket, collectionsKey)
        : false;

    if (!collectionsExists) {
      try {
        const collectionRecords = await extractCollectionsMetricsForDate(
          namespace,
          targetDate,
          k8sContext,
        );
        if (collectionRecords && collectionRecords.length > 0) {
          const collectionsBuffer = await recordsToParquetBuffer(
            collectionsSchema,
            collectionRecords,
          );
          await s3Client.send(
            new PutObjectCommand({
              Bucket: bucket,
              Key: collectionsKey,
              Body: collectionsBuffer,
              ContentType: "application/vnd.apache.parquet",
            }),
          );
          results.collectionsArchived = (results.collectionsArchived || 0) + 1;
          console.log(
            `[ARCHIVER] Successfully archived collections parquet to s3://${bucket}/${collectionsKey}`,
          );
        }
      } catch (err) {
        console.error(
          `[ARCHIVER] Error archiving collections for ${dateStr}:`,
          err.message,
        );
        results.errors.push({
          type: "collections",
          date: dateStr,
          error: err.message,
        });
      }
    }
  }

  return { success: true, ...results };
}

/**
 * Extracts Argo Workflow execution records for a target date to archive into Parquet.
 */
async function extractWorkflowMetricsForDate(
  namespace,
  targetDate,
  k8sContext = {},
) {
  const { customObjectsApi } = k8sContext;
  if (
    !customObjectsApi ||
    typeof customObjectsApi.listNamespacedCustomObject !== "function"
  )
    return [];

  const targetDateStartMs = new Date(
    Date.UTC(
      targetDate.getUTCFullYear(),
      targetDate.getUTCMonth(),
      targetDate.getUTCDate(),
      0,
      0,
      0,
      0,
    ),
  ).getTime();
  const targetDateEndMs = targetDateStartMs + 24 * 60 * 60 * 1000;

  try {
    let wfRes = null;
    try {
      wfRes = await customObjectsApi.listNamespacedCustomObject({
        group: "argoproj.io",
        version: "v1alpha1",
        namespace: namespace,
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

    const items = wfRes?.items || wfRes?.body?.items || [];
    const parseDurationSec = (val) => {
      if (!val) return 0;
      if (typeof val === "number") return val;
      const s = String(val).toLowerCase();
      if (s.endsWith("s")) return parseFloat(s);
      if (s.endsWith("m")) return parseFloat(s) * 60;
      if (s.endsWith("h")) return parseFloat(s) * 3600;
      return parseFloat(s) || 0;
    };

    const matchingRecords = [];
    for (const wf of items) {
      const startedAt = wf.status?.startedAt || wf.metadata?.creationTimestamp;
      if (!startedAt) continue;
      const startMs = new Date(startedAt).getTime();
      if (startMs < targetDateStartMs || startMs >= targetDateEndMs) continue;

      const finishedAt = wf.status?.finishedAt;
      let durationSeconds = 0;
      if (startedAt) {
        const endMs = finishedAt ? new Date(finishedAt).getTime() : Date.now();
        durationSeconds = Math.max(0, Math.floor((endMs - startMs) / 1000));
      }

      const cpuSec = parseDurationSec(wf.status?.resourcesDuration?.cpu);
      const rawMemSec = parseDurationSec(wf.status?.resourcesDuration?.memory);
      // Argo stores memory duration in MB-seconds. Scale to byte-seconds for Parquet and UI formatBytes compatibility
      const memByteSec = rawMemSec * (1024 * 1024);

      matchingRecords.push({
        timestamp: startMs,
        timestamp_iso: new Date(startMs).toISOString(),
        namespace: namespace,
        name: wf.metadata?.name || "",
        user:
          wf.metadata?.labels?.[
            "workflows.argoproj.io/creator-preferred-username"
          ] ||
          wf.metadata?.labels?.["workflows.argoproj.io/creator"] ||
          "system",
        phase: wf.status?.phase || "Unknown",
        progress: wf.status?.progress || "1/1",
        started_at: startedAt,
        finished_at: finishedAt || "",
        duration_seconds: durationSeconds,
        cpu_duration_seconds: cpuSec,
        memory_duration_bytes: memByteSec,
        details_json: JSON.stringify({
          nodeCount: Object.keys(wf.status?.nodes || {}).length,
          template:
            wf.spec?.workflowTemplateRef?.name || wf.spec?.entrypoint || "",
        }),
      });
    }

    return matchingRecords;
  } catch (err) {
    console.warn(
      `[ARCHIVER] Failed to extract workflows for ${targetDate.toISOString().slice(0, 10)}:`,
      err.message,
    );
    return [];
  }
}

/**
 * Loads historical workflows from S3 Parquet partitions for the last N days.
 */
async function getArchivedWorkflows(namespace, days = 30) {
  const s3Client = getTelemetryS3Client();
  const bucket = getTelemetryBucket();
  if (!s3Client || !bucket || !isParquetAvailable) return [];

  let parquetMod = null;
  try {
    parquetMod = require("parquetjs-lite");
  } catch (e) {
    return [];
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
  const offsets = Array.from({ length: days }, (_, i) => i);

  const readDayWorkflows = async (offset) => {
    const targetDate = new Date(todayUtc.getTime() - offset * ONE_DAY_MS);
    const wfKey = getPartitionKey("workflows", targetDate);

    try {
      const getRes = await s3Client.send(
        new GetObjectCommand({
          Bucket: bucket,
          Key: wfKey,
        }),
      );

      const chunks = [];
      for await (const chunk of getRes.Body) {
        chunks.push(chunk);
      }
      const buffer = Buffer.concat(chunks);
      const reader = await parquetMod.ParquetReader.openBuffer(buffer);
      const cursor = reader.getCursor();
      let record = null;
      const dayWfs = [];

      while ((record = await cursor.next())) {
        dayWfs.push({
          name: record.name,
          user: record.user,
          phase: record.phase,
          progress: record.progress,
          startedAt: record.started_at,
          finishedAt: record.finished_at,
          durationSeconds: Number(record.duration_seconds || 0),
          cpuDurationSeconds: Number(record.cpu_duration_seconds || 0),
          memoryDurationBytes: Number(record.memory_duration_bytes || 0),
          source: "parquet",
        });
      }
      await reader.close();
      return dayWfs;
    } catch (e) {
      return [];
    }
  };

  const results = await Promise.all(offsets.map(readDayWorkflows));
  return results.flat();
}

/**
 * Extracts STAC Catalog Collection records for a target date to archive into Parquet.
 */
async function extractCollectionsMetricsForDate(
  namespace,
  targetDate,
  k8sContext = {},
) {
  const { coreV1Api, customObjectsApi } = k8sContext;
  const targetDateStartMs = new Date(
    Date.UTC(
      targetDate.getUTCFullYear(),
      targetDate.getUTCMonth(),
      targetDate.getUTCDate(),
      0,
      0,
      0,
      0,
    ),
  ).getTime();
  const targetDateEndMs = targetDateStartMs + 24 * 60 * 60 * 1000;

  try {
    const { getCatalogCollectionsData } = require("./catalogService");
    const colsData = await getCatalogCollectionsData({
      namespace,
      coreV1Api,
      customObjectsApi,
      externalCatalogUrl: process.env.EXTERNAL_CATALOG_URL || null,
      stacAccessCounts: {},
    });

    if (
      !colsData ||
      !colsData.configured ||
      !colsData.collections ||
      colsData.collections.length === 0
    ) {
      return [];
    }

    const managedCols = colsData.collections.filter((c) => c.managed);
    const externalCols = colsData.collections.filter(
      (c) => c.inExternalCatalog,
    );

    // Query Postgres database directly for changes on this target date
    const {
      getPgstacPool,
      queryPgstacMutationsForDate,
    } = require("./catalogService");
    const pool = await getPgstacPool(namespace, coreV1Api);
    const dateStr = targetDate.toISOString().slice(0, 10);
    const dbMutationsMap = await queryPgstacMutationsForDate(pool, dateStr);

    const records = [];
    for (const c of colsData.collections) {
      const mut = dbMutationsMap[c.id] || {
        added: 0,
        updates: 0,
        deletions: 0,
      };
      records.push({
        timestamp: targetDateStartMs,
        timestamp_iso: new Date(targetDateStartMs).toISOString(),
        namespace,
        collection_id: c.id,
        title: c.title || c.id,
        managed: Boolean(c.managed),
        in_external_catalog: Boolean(c.inExternalCatalog),
        item_count: Number(c.itemCount || 0),
        items_added: Number(mut.added || 0),
        updates: Number(mut.updates || 0),
        deletions: Number(mut.deletions || 0),
        total_managed_collections: managedCols.length,
        total_external_collections: externalCols.length,
        details_json: JSON.stringify({
          themes: c.themes || [],
          providers: c.providers || [],
          agency: c.agency || [],
          sensor: c.sensor || [],
          satellite: c.satellite || [],
        }),
      });
    }

    return records;
  } catch (err) {
    console.warn(
      `[ARCHIVER] Failed to extract collections for ${targetDate.toISOString().slice(0, 10)}:`,
      err.message,
    );
    return [];
  }
}

/**
 * Loads historical collections from S3 Parquet partitions for the last N days.
 */
async function getArchivedCollections(namespace, days = 30) {
  const s3Client = getTelemetryS3Client();
  const bucket = getTelemetryBucket();
  if (!s3Client || !bucket || !isParquetAvailable) return [];

  let parquetMod = null;
  try {
    parquetMod = require("parquetjs-lite");
  } catch (e) {
    return [];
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
  const offsets = Array.from({ length: days }, (_, i) => i);

  const readDayCollections = async (offset) => {
    const targetDate = new Date(todayUtc.getTime() - offset * ONE_DAY_MS);
    const colKey = getPartitionKey("collections", targetDate);

    try {
      const getRes = await s3Client.send(
        new GetObjectCommand({
          Bucket: bucket,
          Key: colKey,
        }),
      );

      const chunks = [];
      for await (const chunk of getRes.Body) {
        chunks.push(chunk);
      }
      const buffer = Buffer.concat(chunks);
      const reader = await parquetMod.ParquetReader.openBuffer(buffer);
      const cursor = reader.getCursor();
      let record = null;
      const dayCols = [];

      while ((record = await cursor.next())) {
        dayCols.push({
          timestamp: Number(record.timestamp || targetDate.getTime()),
          date: new Date(Number(record.timestamp || targetDate.getTime()))
            .toISOString()
            .slice(0, 10),
          collectionId: String(record.collection_id || ""),
          title: String(record.title || ""),
          managed: Boolean(record.managed),
          inExternalCatalog: Boolean(record.in_external_catalog),
          itemCount: Number(record.item_count || 0),
          itemsAdded: Number(record.items_added || 0),
          updates: Number(record.updates || 0),
          deletions: Number(record.deletions || 0),
          totalManagedCollections: Number(
            record.total_managed_collections || 0,
          ),
          totalExternalCollections: Number(
            record.total_external_collections || 0,
          ),
          source: "parquet",
        });
      }
      await reader.close();
      return dayCols;
    } catch {
      return [];
    }
  };

  const results = await Promise.all(offsets.map(readDayCollections));
  return results.flat();
}

let scheduledTask = null;

/**
 * Initializes the internal cron schedule for telemetry archiving.
 */
function initTelemetryScheduler(k8sContext = {}) {
  const cronSchedule = process.env.TELEMETRY_CRON_SCHEDULE || "0 2 * * *"; // Default 2:00 AM daily
  const isEnabled =
    process.env.ENABLE_OPERATIONS === "true" ||
    process.env.ENABLE_ANALYTICS === "true";

  if (!isEnabled) {
    console.log(
      "[ARCHIVER] Dashboards not enabled. Telemetry scheduler inactive.",
    );
    return null;
  }

  const s3Client = getTelemetryS3Client();
  const bucket = getTelemetryBucket();

  if (!s3Client || !bucket) {
    console.log(
      "[ARCHIVER] No S3 bucket or credentials configured; cold Parquet archiving inactive. Hot telemetry remains active.",
    );
    return null;
  }

  if (!isParquetAvailable) {
    console.log(
      "[ARCHIVER] Parquet library not installed; cold Parquet archiving inactive. Hot telemetry remains active.",
    );
    return null;
  }

  if (scheduledTask && typeof scheduledTask.stop === "function") {
    scheduledTask.stop();
  }

  if (cron && typeof cron.schedule === "function") {
    console.log(
      `[ARCHIVER] Initializing Telemetry Archiver cron schedule: "${cronSchedule}" for bucket "${bucket}"`,
    );
    scheduledTask = cron.schedule(cronSchedule, async () => {
      console.log(
        "[ARCHIVER] Starting scheduled telemetry backfill & archiving job...",
      );
      try {
        await archiveTelemetry({ k8sContext });
        console.log("[ARCHIVER] Scheduled telemetry archiving job completed.");
      } catch (err) {
        console.error("[ARCHIVER] Scheduled job failed:", err.message);
      }
    });

    // 5-Minute Delta Cache Synchronizer for live 24h rolling window
    console.log(
      "[ARCHIVER] Initializing 5-minute telemetry delta synchronizer",
    );
    cron.schedule("*/5 * * * *", async () => {
      try {
        const namespace = process.env.ARGO_NAMESPACE || "default";
        if (typeof eoapiPlugin.syncStac24hDelta === "function") {
          await eoapiPlugin.syncStac24hDelta(namespace);
        }
      } catch (err) {
        console.warn(
          "[DELTA-SYNC] 5-minute telemetry delta sync error:",
          err.message,
        );
      }
    });

    // Run initial warm-up sync asynchronously
    setTimeout(async () => {
      try {
        const namespace = process.env.ARGO_NAMESPACE || "default";
        if (typeof eoapiPlugin.initStac24hCache === "function") {
          await eoapiPlugin.initStac24hCache(namespace);
        }
      } catch (e) {}
    }, 1000);
  } else {
    // Zero-dependency native daily fallback scheduler
    console.log(
      `[ARCHIVER] node-cron not installed; using native daily scheduler for bucket "${bucket}"`,
    );
    const scheduleNextDaily = () => {
      const now = new Date();
      const next = new Date(now);
      next.setUTCHours(2, 0, 0, 0); // 02:00 UTC
      if (next <= now) next.setUTCDate(next.getUTCDate() + 1);
      const delayMs = next.getTime() - now.getTime();

      const timerId = setTimeout(async () => {
        try {
          await archiveTelemetry({ k8sContext });
        } catch (err) {
          console.error("[ARCHIVER] Scheduled job failed:", err.message);
        } finally {
          scheduleNextDaily();
        }
      }, delayMs);

      return { stop: () => clearTimeout(timerId) };
    };
    scheduledTask = scheduleNextDaily();
  }

  // Run an initial backfill check upon server start after a brief delay
  setTimeout(() => {
    console.log(
      "[ARCHIVER] Executing initial boot-time backfill check (last 10 days)...",
    );
    archiveTelemetry({ k8sContext }).catch((e) =>
      console.warn("[ARCHIVER] Boot backfill warning:", e.message),
    );
  }, 10000);

  return scheduledTask;
}

/**
 * Deletes archived telemetry Parquet files from S3 and optionally triggers a fresh backfill.
 */
async function deleteHistoricTelemetry(options = {}) {
  const {
    s3Client = getTelemetryS3Client(),
    bucket = getTelemetryBucket(),
    namespace = process.env.ARGO_NAMESPACE || "default",
    type = "all", // 'all', 'operations', 'analytics'
    rearchive = true,
    backfillDays = BACKFILL_DAYS,
    k8sContext = {},
  } = options;

  if (!s3Client || !bucket) {
    return {
      success: false,
      coldStorageConfigured: false,
      reason: "S3 bucket not configured. Cold storage inactive.",
    };
  }

  const prefixes =
    type === "all"
      ? ["telemetry/"]
      : type === "analytics"
        ? ["telemetry/analytics/", "telemetry/collections/"]
        : [`telemetry/${type}/`];

  let totalDeleted = 0;

  for (const prefix of prefixes) {
    let isTruncated = true;
    let continuationToken = undefined;

    while (isTruncated) {
      const listRes = await s3Client.send(
        new ListObjectsV2Command({
          Bucket: bucket,
          Prefix: prefix,
          ContinuationToken: continuationToken,
        }),
      );

      const contents = listRes.Contents || [];
      if (contents.length > 0) {
        const objectsToDelete = contents.map((c) => ({ Key: c.Key }));
        try {
          await s3Client.send(
            new DeleteObjectsCommand({
              Bucket: bucket,
              Delete: { Objects: objectsToDelete },
            }),
          );
          totalDeleted += objectsToDelete.length;
        } catch (delErr) {
          // Fallback to sequential DeleteObjectCommand if DeleteObjectsCommand is unsupported
          for (const obj of objectsToDelete) {
            try {
              await s3Client.send(
                new DeleteObjectCommand({
                  Bucket: bucket,
                  Key: obj.Key,
                }),
              );
              totalDeleted++;
            } catch (e) {
              // ignore individual key delete error
            }
          }
        }
      }

      isTruncated = Boolean(listRes.IsTruncated);
      continuationToken = listRes.NextContinuationToken;
    }
  }

  console.log(
    `[ARCHIVER] Deleted ${totalDeleted} telemetry objects under prefixes ${prefixes.join(", ")} in bucket "${bucket}"`,
  );

  let rearchiveResult = null;
  if (rearchive) {
    rearchiveResult = await archiveTelemetry({
      s3Client,
      bucket,
      namespace,
      backfillDays,
      k8sContext,
      force: true,
    });
  }

  return {
    success: true,
    deletedCount: totalDeleted,
    rearchived: Boolean(rearchive),
    rearchiveResult,
  };
}

/**
 * Reads historical trend metrics from cold Parquet S3 files and Loki log error rates.
 */
async function getOperationsTrends(
  namespace,
  timeRange = "24h",
  liveRecords = [],
) {
  const targetNs = namespace || process.env.ARGO_NAMESPACE || "default";
  const isDaily =
    timeRange === "30d" || timeRange === "daily" || timeRange === "90d";
  const trends = {
    hourlyLogErrors: { points: [], pods: [] },
    latencyTrend: { points: [], services: [] },
    egressTrend: { points: [], workloads: [] },
    dailyHistory: [],
  };

  const s3Client = getTelemetryS3Client();
  const bucket = getTelemetryBucket();

  let parquet = null;
  try {
    parquet = require("parquetjs-lite");
  } catch (e) {
    // Parquet reader not installed in this environment
  }

  const now = Date.now();
  const ONE_DAY_MS = 24 * 60 * 60 * 1000;
  const days = timeRange === "90d" ? 90 : 30;

  const offsets = [];
  for (let offset = days - 1; offset >= 0; offset--) {
    offsets.push(offset);
  }

  // 1. Fetch Multi-day Historical Trends from cold Parquet in S3 (concurrently)
  let dayResults = [];
  if (s3Client && bucket && parquet && parquet.ParquetReader) {
    const readDay = async (offset) => {
      const targetDate = new Date(now - offset * ONE_DAY_MS);
      const dateStr = targetDate.toISOString().slice(0, 10);
      const dayLabel = `${String(targetDate.getUTCDate()).padStart(2, "0")}.${String(targetDate.getUTCMonth() + 1).padStart(2, "0")}`;
      const opsKey = getPartitionKey("operations", targetDate);

      try {
        const getRes = await s3Client.send(
          new GetObjectCommand({
            Bucket: bucket,
            Key: opsKey,
          }),
        );

        const chunks = [];
        for await (const chunk of getRes.Body) {
          chunks.push(chunk);
        }
        const buffer = Buffer.concat(chunks);

        const reader = await parquet.ParquetReader.openBuffer(buffer);
        const cursor = reader.getCursor();
        let record = null;
        let dayPods = 0;
        let dayErrors = 0;
        let dayRestarts = 0;
        let dayCpu = 0;
        let dayMemory = 0;
        let dayCrit = 0;
        let dayHigh = 0;
        let dayMed = 0;
        let dayLow = 0;
        let totalLatencyMs = 0;
        let latencySamples = 0;
        let unreadyContainers = 0;
        let dayEgress = 0;
        const podErrors = {};
        const podImages = {};
        const podLatencies = {};
        const podEgress = {};
        const jupyter = {
          sessions: 0,
          cpuLimit: 0,
          memLimitGb: 0,
          cpuUsage: 0,
          memUsageGb: 0,
          gpus: 0,
          users: new Set(),
          items: [],
        };

        while ((record = await cursor.next())) {
          dayPods++;
          const errCount = Number(record.error_count || 0);
          dayErrors += errCount;
          if (errCount > 0 && record.pod && record.pod !== "unknown") {
            const cleanPod = simplifyPodName(record.pod);
            if (cleanPod && cleanPod !== "unknown") {
              podErrors[cleanPod] = (podErrors[cleanPod] || 0) + errCount;
            }
          }
          dayRestarts += Number(record.restart_count || 0);
          dayCpu += Number(record.cpu_usage_cores || 0);
          dayMemory += Number(record.memory_usage_bytes || 0);
          dayCrit += Number(record.vulnerabilities_critical || 0);
          dayHigh += Number(record.vulnerabilities_high || 0);
          dayMed += Number(record.vulnerabilities_medium || 0);
          dayLow += Number(record.vulnerabilities_low || 0);

          const eBytes = Number(record.egress_bytes || 0);
          dayEgress += eBytes;
          if (eBytes > 0 && record.pod && record.pod !== "unknown") {
            const cleanPod = simplifyPodName(record.pod);
            if (cleanPod && cleanPod !== "unknown") {
              podEgress[cleanPod] = (podEgress[cleanPod] || 0) + eBytes;
            }
          }

          if (record.is_ready === false) {
            unreadyContainers++;
          }
          if (
            record.avg_response_time_ms &&
            Number(record.avg_response_time_ms) > 0
          ) {
            const lat = Number(record.avg_response_time_ms);
            totalLatencyMs += lat;
            latencySamples++;
            if (record.pod && record.pod !== "unknown") {
              const cleanPod = simplifyPodName(record.pod);
              if (cleanPod && cleanPod !== "unknown") {
                podLatencies[cleanPod] = lat;
              }
            }
          }
          if (
            record.pod &&
            record.image_version &&
            record.image_version !== "unknown"
          ) {
            const cleanPod = simplifyPodName(record.pod);
            if (cleanPod && cleanPod !== "unknown") {
              podImages[cleanPod] = String(record.image_version);
            }
          }

          if (errCount > 0 && record.pod) {
            const cleanPod = simplifyPodName(record.pod);
            if (cleanPod && cleanPod !== "unknown") {
              podErrors[cleanPod] = (podErrors[cleanPod] || 0) + errCount;
            }
          }

          if (
            record.pod &&
            (record.pod.startsWith("jupyter-") || record.jupyter_user)
          ) {
            jupyter.sessions++;
            const u =
              record.jupyter_user ||
              record.pod.match(/^jupyter-(.+?)(?:-worker)?$/)?.[1] ||
              "user";
            jupyter.users.add(u);

            const cpuStr = record.cpu_limit || record.cpu_request || "";
            if (cpuStr) {
              const str = String(cpuStr).trim();
              const v = parseFloat(str);
              if (!isNaN(v)) {
                jupyter.cpuLimit += str.endsWith("m") ? v / 1000 : v;
              }
            }
            const memStr = record.memory_limit || record.memory_request || "";
            if (memStr) {
              const str = String(memStr).trim();
              const num = parseFloat(str);
              if (!isNaN(num)) {
                if (str.endsWith("Gi") || str.endsWith("G"))
                  jupyter.memLimitGb += num;
                else if (str.endsWith("Mi") || str.endsWith("M"))
                  jupyter.memLimitGb += num / 1024;
                else if (str.endsWith("Ki") || str.endsWith("K"))
                  jupyter.memLimitGb += num / (1024 * 1024);
                else jupyter.memLimitGb += num / (1024 * 1024 * 1024);
              }
            }
            if (record.gpu_limit) {
              const g = parseInt(String(record.gpu_limit), 10);
              if (!isNaN(g)) jupyter.gpus += g;
            }

            if (record.cpu_usage_cores) {
              jupyter.cpuUsage += Number(record.cpu_usage_cores || 0);
            }
            if (record.memory_usage_bytes) {
              jupyter.memUsageGb +=
                Number(record.memory_usage_bytes || 0) / (1024 * 1024 * 1024);
            }

            jupyter.items.push({
              pod: record.pod,
              jupyter_user: u,
              status: record.status || "Completed",
              cpu_request: record.cpu_request || "",
              cpu_limit: record.cpu_limit || "",
              memory_request: record.memory_request || "",
              memory_limit: record.memory_limit || "",
              gpu_limit: record.gpu_limit || "",
              cpu_usage_cores: Number(record.cpu_usage_cores || 0),
              memory_usage_bytes: Number(record.memory_usage_bytes || 0),
              image_version: record.image_version || "default",
              uptime_seconds: Number(record.uptime_seconds || 0),
              date: dateStr,
              isLive: offset === 0,
            });
          }
        }
        await reader.close();

        // If this is today (offset 0), merge today's live records so fresh sessions are included immediately
        if (
          offset === 0 &&
          Array.isArray(liveRecords) &&
          liveRecords.length > 0
        ) {
          for (const record of liveRecords) {
            if (
              record.pod &&
              (record.pod.startsWith("jupyter-") || record.jupyter_user)
            ) {
              const u =
                record.jupyter_user ||
                record.pod.match(/^jupyter-(.+?)(?:-worker)?$/)?.[1] ||
                "user";
              const isNewUser = !jupyter.users.has(u);
              if (isNewUser) {
                jupyter.sessions++;
                jupyter.users.add(u);
              }

              if (!jupyter.items.some((it) => it.pod === record.pod)) {
                jupyter.items.push({
                  pod: record.pod,
                  jupyter_user: u,
                  status: record.status || "Running",
                  cpu_request: record.cpu_request || "",
                  cpu_limit: record.cpu_limit || "",
                  memory_request: record.memory_request || "",
                  memory_limit: record.memory_limit || "",
                  gpu_limit: record.gpu_limit || "",
                  cpu_usage_cores: Number(record.cpu_usage_cores || 0),
                  memory_usage_bytes: Number(record.memory_usage_bytes || 0),
                  image_version: record.image_version || "default",
                  uptime_seconds: Number(record.uptime_seconds || 0),
                  date: dateStr,
                  isLive: true,
                });
              }

              const cpuStr = record.cpu_limit || record.cpu_request;
              if (cpuStr && (isNewUser || jupyter.cpuLimit === 0)) {
                const str = String(cpuStr).trim();
                const v = parseFloat(str);
                if (!isNaN(v))
                  jupyter.cpuLimit += str.endsWith("m") ? v / 1000 : v;
              }
              const memStr = record.memory_limit || record.memory_request;
              if (memStr && (isNewUser || jupyter.memLimitGb === 0)) {
                const str = String(memStr).trim();
                const num = parseFloat(str);
                if (!isNaN(num)) {
                  if (str.endsWith("Gi") || str.endsWith("G"))
                    jupyter.memLimitGb += num;
                  else if (str.endsWith("Mi") || str.endsWith("M"))
                    jupyter.memLimitGb += num / 1024;
                  else if (str.endsWith("Ki") || str.endsWith("K"))
                    jupyter.memLimitGb += num / (1024 * 1024);
                  else jupyter.memLimitGb += num / (1024 * 1024 * 1024);
                }
              }
              if (record.gpu_limit && (isNewUser || jupyter.gpus === 0)) {
                const g = parseInt(String(record.gpu_limit), 10);
                if (!isNaN(g)) jupyter.gpus += g;
              }

              if (record.cpu_usage_cores) {
                jupyter.cpuUsage = Number(record.cpu_usage_cores || 0);
              }
              if (record.memory_usage_bytes) {
                jupyter.memUsageGb =
                  Number(record.memory_usage_bytes || 0) / (1024 * 1024 * 1024);
              }
            }
          }
        }

        const avgLatencyMs =
          latencySamples > 0
            ? Number((totalLatencyMs / latencySamples).toFixed(1))
            : 0;

        return {
          date: dateStr,
          label: dayLabel,
          timestamp: targetDate.getTime(),
          activePods: dayPods,
          errorCount: dayErrors,
          restartCount: dayRestarts,
          cpuCores: Number(dayCpu.toFixed(2)),
          memoryMb: Math.round(dayMemory / (1024 * 1024)),
          avgResponseTimeMs: avgLatencyMs,
          unreadyContainers,
          podImages,
          podLatencies,
          totalEgressBytes: dayEgress,
          podEgress,
          vulnerabilities: {
            critical: dayCrit,
            high: dayHigh,
            medium: dayMed,
            low: dayLow,
          },
          podErrors,
          jupyter: {
            sessions: jupyter.sessions,
            cpuLimit: Number(jupyter.cpuLimit.toFixed(1)),
            memLimitGb: Number(jupyter.memLimitGb.toFixed(1)),
            cpuUsage: Number(jupyter.cpuUsage.toFixed(2)),
            memUsageGb: Number(jupyter.memUsageGb.toFixed(2)),
            gpus: jupyter.gpus,
            users: Array.from(jupyter.users),
            items: jupyter.items,
          },
          source: "parquet",
        };
      } catch (err) {
        if (
          offset === 0 &&
          Array.isArray(liveRecords) &&
          liveRecords.length > 0
        ) {
          const jupyter = {
            sessions: 0,
            cpuLimit: 0,
            memLimitGb: 0,
            cpuUsage: 0,
            memUsageGb: 0,
            gpus: 0,
            users: new Set(),
            items: [],
          };
          for (const record of liveRecords) {
            if (
              record.pod &&
              (record.pod.startsWith("jupyter-") || record.jupyter_user)
            ) {
              const u =
                record.jupyter_user ||
                record.pod.match(/^jupyter-(.+?)(?:-worker)?$/)?.[1] ||
                "user";
              const isNewUser = !jupyter.users.has(u);
              if (isNewUser) {
                jupyter.sessions++;
                jupyter.users.add(u);
              }

              const cpuStr = record.cpu_limit || record.cpu_request;
              if (cpuStr && (isNewUser || jupyter.cpuLimit === 0)) {
                const str = String(cpuStr).trim();
                const v = parseFloat(str);
                if (!isNaN(v))
                  jupyter.cpuLimit += str.endsWith("m") ? v / 1000 : v;
              }
              const memStr = record.memory_limit || record.memory_request;
              if (memStr && (isNewUser || jupyter.memLimitGb === 0)) {
                const str = String(memStr).trim();
                const num = parseFloat(str);
                if (!isNaN(num)) {
                  if (str.endsWith("Gi") || str.endsWith("G"))
                    jupyter.memLimitGb += num;
                  else if (str.endsWith("Mi") || str.endsWith("M"))
                    jupyter.memLimitGb += num / 1024;
                  else if (str.endsWith("Ki") || str.endsWith("K"))
                    jupyter.memLimitGb += num / (1024 * 1024);
                  else jupyter.memLimitGb += num / (1024 * 1024 * 1024);
                }
              }
              if (record.gpu_limit && (isNewUser || jupyter.gpus === 0)) {
                const g = parseInt(String(record.gpu_limit), 10);
                if (!isNaN(g)) jupyter.gpus += g;
              }

              if (record.cpu_usage_cores) {
                jupyter.cpuUsage += Number(record.cpu_usage_cores || 0);
              }
              if (record.memory_usage_bytes) {
                jupyter.memUsageGb =
                  Number(record.memory_usage_bytes || 0) / (1024 * 1024 * 1024);
              }

              jupyter.items.push({
                pod: record.pod,
                jupyter_user: u,
                status: record.status || "Running",
                cpu_request: record.cpu_request || "",
                cpu_limit: record.cpu_limit || "",
                memory_request: record.memory_request || "",
                memory_limit: record.memory_limit || "",
                gpu_limit: record.gpu_limit || "",
                cpu_usage_cores: Number(record.cpu_usage_cores || 0),
                memory_usage_bytes: Number(record.memory_usage_bytes || 0),
                image_version: record.image_version || "default",
                uptime_seconds: Number(record.uptime_seconds || 0),
                date: dateStr,
                isLive: true,
              });
            }
          }

          let liveCrit = 0;
          let liveHigh = 0;
          let liveMed = 0;
          let liveLow = 0;
          let liveCpu = 0;
          let liveMem = 0;
          let liveRestarts = 0;
          let liveErrors = 0;
          let liveEgress = 0;
          const livePodErrors = {};
          const livePodEgress = {};

          for (const record of liveRecords) {
            liveCrit += Number(record.vulnerabilities_critical || 0);
            liveHigh += Number(record.vulnerabilities_high || 0);
            liveMed += Number(record.vulnerabilities_medium || 0);
            liveLow += Number(record.vulnerabilities_low || 0);
            liveCpu += Number(record.cpu_usage_cores || 0);
            liveMem += Number(record.memory_usage_bytes || 0);
            liveRestarts += Number(record.restart_count || 0);
            liveErrors += Number(record.error_count || 0);
            const eg = Number(record.egress_bytes || 0);
            liveEgress += eg;
            if (eg > 0 && record.pod && record.pod !== "unknown") {
              const cleanPod = simplifyPodName(record.pod);
              livePodEgress[cleanPod] = (livePodEgress[cleanPod] || 0) + eg;
            }
            if (
              record.error_count > 0 &&
              record.pod &&
              record.pod !== "unknown"
            ) {
              const cleanPod = simplifyPodName(record.pod);
              livePodErrors[cleanPod] =
                (livePodErrors[cleanPod] || 0) + record.error_count;
            }
          }

          return {
            date: dateStr,
            label: dayLabel,
            timestamp: targetDate.getTime(),
            activePods: liveRecords.length,
            errorCount: liveErrors,
            restartCount: liveRestarts,
            cpuCores: Number(liveCpu.toFixed(2)),
            memoryMb: Math.round(liveMem / (1024 * 1024)),
            avgResponseTimeMs: 0,
            unreadyContainers: liveRecords.filter((r) => r.is_ready === false)
              .length,
            podImages: {},
            podLatencies: {},
            totalEgressBytes: liveEgress,
            podEgress: livePodEgress,
            vulnerabilities: {
              critical: liveCrit,
              high: liveHigh,
              medium: liveMed,
              low: liveLow,
            },
            podErrors: livePodErrors,
            jupyter: {
              sessions: jupyter.sessions,
              cpuLimit: Number(jupyter.cpuLimit.toFixed(1)),
              memLimitGb: Number(jupyter.memLimitGb.toFixed(1)),
              cpuUsage: Number(jupyter.cpuUsage.toFixed(2)),
              memUsageGb: Number(jupyter.memUsageGb.toFixed(2)),
              gpus: jupyter.gpus,
              users: Array.from(jupyter.users),
              items: jupyter.items,
            },
            source: "live",
          };
        }

        return {
          date: dateStr,
          label: dayLabel,
          timestamp: targetDate.getTime(),
          activePods: 0,
          errorCount: 0,
          restartCount: 0,
          cpuCores: 0,
          memoryMb: 0,
          avgResponseTimeMs: 0,
          unreadyContainers: 0,
          podImages: {},
          podLatencies: {},
          totalEgressBytes: 0,
          podEgress: {},
          vulnerabilities: { critical: 0, high: 0, medium: 0, low: 0 },
          podErrors: {},
          jupyter: {
            sessions: 0,
            cpuLimit: 0,
            memLimitGb: 0,
            cpuUsage: 0,
            memUsageGb: 0,
            gpus: 0,
            users: [],
            items: [],
          },
          source: "none",
        };
      }
    };

    dayResults = await Promise.all(offsets.map(readDay));
    trends.dailyHistory = dayResults.filter(
      (d) => d.source === "parquet" || d.source === "live",
    );
  }

  if (!dayResults || dayResults.length === 0) {
    dayResults = offsets.map((offset) => {
      const targetDate = new Date(now - offset * ONE_DAY_MS);
      const dateStr = targetDate.toISOString().slice(0, 10);
      const dayLabel = `${String(targetDate.getUTCDate()).padStart(2, "0")}.${String(targetDate.getUTCMonth() + 1).padStart(2, "0")}`;
      return {
        date: dateStr,
        label: dayLabel,
        timestamp: targetDate.getTime(),
        activePods: 0,
        errorCount: 0,
        restartCount: 0,
        cpuCores: 0,
        memoryMb: 0,
        avgResponseTimeMs: 0,
        unreadyContainers: 0,
        podImages: {},
        podLatencies: {},
        totalEgressBytes: 0,
        podEgress: {},
        vulnerabilities: { critical: 0, high: 0, medium: 0, low: 0 },
        podErrors: {},
        jupyter: {
          sessions: 0,
          cpuLimit: 0,
          memLimitGb: 0,
          cpuUsage: 0,
          memUsageGb: 0,
          gpus: 0,
          users: [],
          items: [],
        },
        source: "none",
      };
    });
  }

  const liveJupyter = (Array.isArray(liveRecords) ? liveRecords : []).filter(
    (r) => r.pod && (r.pod.startsWith("jupyter-") || r.jupyter_user),
  );

  // 1. UID-based Session Extraction
  const sessionsByUid = new Map();

  // Register live pods from K8s API
  for (const r of liveJupyter) {
    const liveStartMs = r.start_time
      ? new Date(r.start_time).getTime()
      : now - (r.uptime_seconds || 0) * 1000;
    const u =
      r.jupyter_user || r.pod.replace(/^jupyter-(.+?)(?:-worker)?$/, "$1");
    const uid = r.uid || `${r.pod}-${Math.floor(liveStartMs / 60000)}`;

    sessionsByUid.set(uid, {
      id: uid,
      uid,
      pod: r.pod,
      jupyter_user: u,
      status: r.status || "Running",
      startedAt: new Date(liveStartMs).toISOString(),
      startMs: liveStartMs,
      uptime_seconds: Number(r.uptime_seconds || 0),
      cpu_request: r.cpu_request || "",
      cpu_limit: r.cpu_limit || "",
      memory_request: r.memory_request || "",
      memory_limit: r.memory_limit || "",
      gpu_limit: r.gpu_limit || "",
      cpu_usage_cores: Number(r.cpu_usage_cores || 0),
      memory_usage_bytes: Number(r.memory_usage_bytes || 0),
      image_version: r.image_version || "default",
      isLive: true,
      in24h: true,
    });
  }

  // Query Prometheus for all historical pod UIDs across 30 days
  try {
    const [
      promPodInfoRes,
      promPodCreatedRes,
      promPodLimitsRes,
      promPodRequestsRes,
      promPodImagesRes,
      promPodContainerInfoRes,
      promPodMemUsageRes,
      promLastSeenRes,
      promPhaseScrapesRes,
    ] = await Promise.all([
      queryPrometheus(
        `last_over_time(kube_pod_info{namespace="${targetNs}",pod=~"jupyter-.*"}[30d])`,
      ),
      queryPrometheus(
        `last_over_time(kube_pod_created{namespace="${targetNs}",pod=~"jupyter-.*"}[30d])`,
      ),
      queryPrometheus(
        `last_over_time(kube_pod_container_resource_limits{namespace="${targetNs}",pod=~"jupyter-.*",container="notebook"}[30d])`,
      ),
      queryPrometheus(
        `last_over_time(kube_pod_container_resource_requests{namespace="${targetNs}",pod=~"jupyter-.*",container="notebook"}[30d])`,
      ),
      queryPrometheus(
        `last_over_time(container_cpu_usage_seconds_total{namespace="${targetNs}",pod=~"jupyter-.*",container="notebook"}[30d])`,
      ),
      queryPrometheus(
        `last_over_time(kube_pod_container_info{namespace="${targetNs}",pod=~"jupyter-.*",container="notebook"}[30d])`,
      ),
      queryPrometheus(
        `max by (uid, pod) (max_over_time(container_memory_working_set_bytes{namespace="${targetNs}",pod=~"jupyter-.*",container="notebook"}[30d]))`,
      ),
      queryPrometheus(
        `last_over_time(container_last_seen{namespace="${targetNs}",pod=~"jupyter-.*",container="notebook"}[30d])`,
      ),
      queryPrometheus(
        `count_over_time(kube_pod_status_phase{namespace="${targetNs}",pod=~"jupyter-.*",phase="Running"}[30d])`,
      ),
    ]);

    // Helper to extract UID from metric label or cAdvisor id/name
    const getUid = (item) => {
      return (
        item.metric?.uid ||
        item.metric?.id?.match(/pod([a-f0-9-]{36})/)?.[1] ||
        item.metric?.name?.match(/_([a-f0-9-]{36})_/)?.[1]
      );
    };

    // A. Register UIDs from kube_pod_info
    if (promPodInfoRes?.result) {
      for (const item of promPodInfoRes.result) {
        const podName = item.metric?.pod;
        const uid = item.metric?.uid;
        if (!podName || !uid) continue;

        if (!sessionsByUid.has(uid)) {
          const u = podName.replace(/^jupyter-(.+?)(?:-worker)?$/, "$1");
          sessionsByUid.set(uid, {
            id: uid,
            uid,
            pod: podName,
            jupyter_user: u,
            status: "Completed",
            startedAt: "",
            startMs: 0,
            uptime_seconds: 0,
            cpu_request: "",
            cpu_limit: "",
            memory_request: "",
            memory_limit: "",
            gpu_limit: "",
            cpu_usage_cores: 0,
            memory_usage_bytes: 0,
            image_version: "default",
            isLive: false,
            in24h: false,
          });
        }
      }
    }

    // B. Set exact creation start timestamps from kube_pod_created
    if (promPodCreatedRes?.result) {
      for (const item of promPodCreatedRes.result) {
        const uid = item.metric?.uid;
        const createdSec = parseFloat(item.value?.[1]);
        if (!uid || isNaN(createdSec) || createdSec <= 0) continue;

        const startMs = createdSec * 1000;
        if (!sessionsByUid.has(uid)) {
          const podName = item.metric?.pod || "jupyter-notebook";
          const u = podName.replace(/^jupyter-(.+?)(?:-worker)?$/, "$1");
          sessionsByUid.set(uid, {
            id: uid,
            uid,
            pod: podName,
            jupyter_user: u,
            status: "Completed",
            startedAt: new Date(startMs).toISOString(),
            startMs,
            uptime_seconds: 0,
            cpu_request: "",
            cpu_limit: "",
            memory_request: "",
            memory_limit: "",
            gpu_limit: "",
            cpu_usage_cores: 0,
            memory_usage_bytes: 0,
            image_version: "default",
            isLive: false,
            in24h: startMs >= now - 24 * 3600 * 1000,
          });
        } else {
          const s = sessionsByUid.get(uid);
          s.startMs = startMs;
          s.startedAt = new Date(startMs).toISOString();
          s.in24h = startMs >= now - 24 * 3600 * 1000;
        }
      }
    }

    // C1. Container images from kube_pod_container_info
    if (promPodContainerInfoRes?.result) {
      for (const item of promPodContainerInfoRes.result) {
        const uid = item.metric?.uid;
        const img = item.metric?.image || item.metric?.image_spec;
        if (uid && img && sessionsByUid.has(uid)) {
          sessionsByUid.get(uid).image_version = img;
        }
      }
    }

    // C2. Container images from cAdvisor (with UID regex matching)
    if (promPodImagesRes?.result) {
      for (const item of promPodImagesRes.result) {
        const uid = getUid(item);
        const img = item.metric?.image;
        if (uid && img && sessionsByUid.has(uid)) {
          const s = sessionsByUid.get(uid);
          if (!s.image_version || s.image_version === "default") {
            s.image_version = img;
          }
        }
      }
    }

    // D. Container limits
    if (promPodLimitsRes?.result) {
      for (const item of promPodLimitsRes.result) {
        const uid = item.metric?.uid;
        const res = item.metric?.resource;
        const val = item.value?.[1];
        if (uid && res && val && sessionsByUid.has(uid)) {
          const s = sessionsByUid.get(uid);
          if (res === "cpu") s.cpu_limit = String(val);
          if (res === "memory") s.memory_limit = String(val);
        }
      }
    }

    // E. Container requests
    if (promPodRequestsRes?.result) {
      for (const item of promPodRequestsRes.result) {
        const uid = item.metric?.uid;
        const res = item.metric?.resource;
        const val = item.value?.[1];
        if (uid && res && val && sessionsByUid.has(uid)) {
          const s = sessionsByUid.get(uid);
          if (res === "cpu") s.cpu_request = String(val);
          if (res === "memory") s.memory_request = String(val);
        }
      }
    }

    // F. Memory working set usage
    if (promPodMemUsageRes?.result) {
      for (const item of promPodMemUsageRes.result) {
        const uid = item.metric?.uid;
        const val = parseFloat(item.value?.[1]);
        if (uid && !isNaN(val) && val > 0 && sessionsByUid.has(uid)) {
          sessionsByUid.get(uid).memory_usage_bytes = Math.round(val);
        }
      }
    }

    // G. Compute session wall-clock duration from container_last_seen
    if (promLastSeenRes?.result) {
      for (const item of promLastSeenRes.result) {
        const uid = getUid(item);
        const lastSeenSec = parseFloat(item.value?.[1]);
        if (
          uid &&
          !isNaN(lastSeenSec) &&
          lastSeenSec > 0 &&
          sessionsByUid.has(uid)
        ) {
          const s = sessionsByUid.get(uid);
          if (!s.isLive && s.startMs > 0) {
            const durSec = Math.round((lastSeenSec * 1000 - s.startMs) / 1000);
            if (durSec > 0) {
              s.uptime_seconds = durSec;
            }
          }
        }
      }
    }

    // H. Fallback duration from active running scrape counts
    if (promPhaseScrapesRes?.result) {
      for (const item of promPhaseScrapesRes.result) {
        const uid = item.metric?.uid;
        const scrapes = parseFloat(item.value?.[1]);
        if (uid && !isNaN(scrapes) && scrapes > 0 && sessionsByUid.has(uid)) {
          const s = sessionsByUid.get(uid);
          if (!s.isLive && s.uptime_seconds === 0) {
            s.uptime_seconds = Math.max(60, Math.round(scrapes * 60));
          }
        }
      }
    }

    // If any completed session still has 0 duration, set a reasonable default
    for (const s of sessionsByUid.values()) {
      if (!s.isLive && s.uptime_seconds === 0 && s.startMs > 0) {
        s.uptime_seconds = 1800; // default 30 mins
      }
    }
  } catch (err) {
    console.warn(
      "[OPERATIONS] Failed to extract UID-based jupyter metrics from Prometheus:",
      err.message,
    );
  }

  // Merge Parquet sessions from cold storage (excluding today to prevent duplicate entries)
  const todayDateStr = new Date(now).toISOString().slice(0, 10);
  for (const d of dayResults) {
    if (d.source === "live" || d.date === todayDateStr) continue;
    for (const it of d.jupyter?.items || []) {
      const itStartMs = it.start_time
        ? new Date(it.start_time).getTime()
        : new Date(`${d.date}T12:00:00Z`).getTime();
      const sKey = it.uid || `${it.pod}-${Math.floor(itStartMs / 60000)}`;
      if (!sessionsByUid.has(sKey)) {
        sessionsByUid.set(sKey, {
          id: sKey,
          ...it,
          status: "Completed",
          startMs: itStartMs,
          startedAt: it.start_time || new Date(itStartMs).toISOString(),
          isLive: false,
          in24h: false,
        });
      }
    }
  }

  const allSessions = Array.from(sessionsByUid.values()).sort(
    (a, b) => (b.startMs || 0) - (a.startMs || 0),
  );
  const sessions24h = allSessions.filter(
    (s) =>
      s.isLive || s.in24h || (s.startMs && s.startMs >= now - 24 * 3600 * 1000),
  );
  const sessions30d = allSessions;

  // 2. Build 24-Hour Timeline from active session lifespans
  const hourlyJupyterPoints = [];
  for (let i = 24; i >= 0; i--) {
    const ts = now - i * 3600 * 1000;
    const d = new Date(ts);
    const timeStr = `${String(d.getHours()).padStart(2, "0")}:00`;
    const hourStart = ts;
    const hourEnd = ts + 3600 * 1000;

    let hourSessions = 0;
    let hourCpuLim = 0;
    let hourMemLim = 0;
    let hourCpuUsage = 0;
    let hourMemUsage = 0;
    let hourGpus = 0;
    const hourUsers = new Set();

    for (const s of allSessions) {
      const sStart = s.startMs || 0;
      if (!sStart) continue;
      const sEnd = s.isLive
        ? now
        : s.uptime_seconds > 0
          ? sStart + s.uptime_seconds * 1000
          : sStart + 3600 * 1000;
      // Overlaps if sStart <= hourEnd and sEnd >= hourStart
      if (sStart <= hourEnd && sEnd >= hourStart) {
        hourSessions++;
        const limC = parseFloat(s.cpu_limit || "0");
        hourCpuLim += isNaN(limC) ? 0 : limC;
        const limM = parseFloat(s.memory_limit || "0");
        hourMemLim += isNaN(limM)
          ? 0
          : limM > 10 * 1024 * 1024
            ? limM / (1024 * 1024 * 1024)
            : limM;
        hourCpuUsage += Number(s.cpu_usage_cores || 0);
        hourMemUsage +=
          Number(s.memory_usage_bytes || 0) / (1024 * 1024 * 1024);
        const g = parseInt(String(s.gpu_limit || "0"), 10);
        hourGpus += isNaN(g) ? 0 : g;
        if (s.jupyter_user || s.pod) hourUsers.add(s.jupyter_user || s.pod);
      }
    }

    hourlyJupyterPoints.push({
      time: timeStr,
      date: d.toISOString().slice(0, 10),
      timestamp: ts,
      sessions: hourSessions,
      cpuLimit: Number(hourCpuLim.toFixed(1)),
      memLimitGb: Number(hourMemLim.toFixed(1)),
      cpuUsage: Number(hourCpuUsage.toFixed(2)),
      memUsageGb: Number(hourMemUsage.toFixed(2)),
      gpus: hourGpus,
      usersCount: hourUsers.size,
    });
  }

  // 3. Build 30-Day Timeline from active sessions
  const dailyJupyterPoints = dayResults.map((d) => {
    const daySessions = allSessions.filter((s) => {
      if (!s.startMs) return false;
      const dStr = new Date(s.startMs).toISOString().slice(0, 10);
      return dStr === d.date;
    });

    let dayLimCpu = d.jupyter?.cpuLimit || 0;
    let dayLimMem = d.jupyter?.memLimitGb || 0;
    let dayUsedCpu = d.jupyter?.cpuUsage || 0;
    let dayUsedMem = d.jupyter?.memUsageGb || 0;
    let dayGpus = d.jupyter?.gpus || 0;
    const dayUsers = new Set(d.jupyter?.users || []);

    for (const s of daySessions) {
      const cLim = parseFloat(s.cpu_limit || "0");
      if (!isNaN(cLim) && cLim > 0) dayLimCpu = Math.max(dayLimCpu, cLim);
      const mLim = parseFloat(s.memory_limit || "0");
      if (!isNaN(mLim) && mLim > 0) {
        const mGb =
          mLim > 10 * 1024 * 1024 ? mLim / (1024 * 1024 * 1024) : mLim;
        dayLimMem = Math.max(dayLimMem, mGb);
      }
      if (s.cpu_usage_cores > 0)
        dayUsedCpu = Math.max(dayUsedCpu, s.cpu_usage_cores);
      if (s.memory_usage_bytes > 0)
        dayUsedMem = Math.max(
          dayUsedMem,
          s.memory_usage_bytes / (1024 * 1024 * 1024),
        );
      const g = parseInt(String(s.gpu_limit || "0"), 10);
      if (!isNaN(g)) dayGpus = Math.max(dayGpus, g);
      if (s.jupyter_user) dayUsers.add(s.jupyter_user);
    }

    return {
      time: d.label,
      date: d.date,
      timestamp: d.timestamp,
      sessions: Math.max(d.jupyter?.sessions || 0, daySessions.length),
      cpuLimit: Number(dayLimCpu.toFixed(1)),
      memLimitGb: Number(dayLimMem.toFixed(1)),
      cpuUsage: Number(dayUsedCpu.toFixed(2)),
      memUsageGb: Number(dayUsedMem.toFixed(2)),
      gpus: dayGpus,
      usersCount: dayUsers.size,
    };
  });

  trends.hourlyJupyterSessions = {
    points: hourlyJupyterPoints,
    items: sessions24h,
  };
  trends.dailyJupyterSessions = {
    points: dailyJupyterPoints,
    items: sessions30d,
  };
  trends.jupyterSessions = {
    points: dailyJupyterPoints,
    items: sessions30d,
    items24h: sessions24h,
    items30d: sessions30d,
  };

  // 2. Multi-day Historical Daily Datasets from cold Parquet storage
  const activeDailyPodsSet = new Set();
  const activeDailyLatencyServicesSet = new Set();
  const dailyErrorPoints = [];
  const dailyLatencyPoints = [];

  for (let offset = days - 1; offset >= 0; offset--) {
    const targetDate = new Date(now - offset * ONE_DAY_MS);
    const dayLabel = `${String(targetDate.getUTCDate()).padStart(2, "0")}.${String(targetDate.getUTCMonth() + 1).padStart(2, "0")}`;
    const dayResult = dayResults.find((d) => d.label === dayLabel);

    const point = {
      time: dayLabel,
      date: dayResult?.date || targetDate.toISOString().slice(0, 10),
      timestamp: targetDate.getTime(),
      totalErrors: dayResult?.errorCount || 0,
    };

    const latPoint = {
      time: dayLabel,
      date: dayResult?.date || targetDate.toISOString().slice(0, 10),
      timestamp: targetDate.getTime(),
      avgLatency: dayResult?.avgResponseTimeMs || 0,
    };

    if (dayResult?.podErrors && Object.keys(dayResult.podErrors).length > 0) {
      for (const [podName, count] of Object.entries(dayResult.podErrors)) {
        if (!podName || podName === "unknown") continue;
        point[podName] = count;
        activeDailyPodsSet.add(podName);
      }
    }

    if (
      dayResult?.podLatencies &&
      Object.keys(dayResult.podLatencies).length > 0
    ) {
      for (const [sName, sLat] of Object.entries(dayResult.podLatencies)) {
        if (!sName || sName === "unknown") continue;
        latPoint[sName] = sLat;
        activeDailyLatencyServicesSet.add(sName);
      }
    }

    dailyErrorPoints.push(point);
    dailyLatencyPoints.push(latPoint);
  }

  const activeDailyEgressServicesSet = new Set();
  const dailyEgressPoints = [];
  for (let offset = days - 1; offset >= 0; offset--) {
    const targetDate = new Date(now - offset * ONE_DAY_MS);
    const dayLabel = `${String(targetDate.getUTCDate()).padStart(2, "0")}.${String(targetDate.getUTCMonth() + 1).padStart(2, "0")}`;
    const dayResult = dayResults.find((d) => d.label === dayLabel);

    const ePoint = {
      time: dayLabel,
      date: dayResult?.date || targetDate.toISOString().slice(0, 10),
      timestamp: targetDate.getTime(),
      totalEgressBytes: dayResult?.totalEgressBytes || 0,
    };

    if (dayResult?.podEgress && Object.keys(dayResult.podEgress).length > 0) {
      for (const [wName, bytes] of Object.entries(dayResult.podEgress)) {
        if (!wName || wName === "unknown") continue;
        ePoint[wName] = bytes;
        activeDailyEgressServicesSet.add(wName);
      }
    }
    dailyEgressPoints.push(ePoint);
  }

  trends.dailyLogErrors = {
    points: dailyErrorPoints,
    pods: Array.from(activeDailyPodsSet).filter((p) => p && p !== "unknown"),
  };

  trends.dailyLatency = {
    points: dailyLatencyPoints,
    services: Array.from(activeDailyLatencyServicesSet),
  };

  trends.dailyEgress = {
    points: dailyEgressPoints,
    workloads: Array.from(activeDailyEgressServicesSet),
  };

  // If daily / 30-day mode requested as default, map daily to primary trends:
  if (isDaily) {
    trends.hourlyLogErrors = trends.dailyLogErrors;
    trends.latencyTrend = trends.dailyLatency;
    trends.egressTrend = trends.dailyEgress;
  } else {
    // 3. Past 24 Hours: query live Loki for hourly microservice error rates
    try {
      trends.hourlyLogErrors = await getLokiErrorTrends(targetNs, "24h");
      trends.hourlyLogErrors.pods = (trends.hourlyLogErrors.pods || []).filter(
        (p) => p && p !== "unknown",
      );
    } catch (err) {
      console.debug(
        "[ARCHIVER] Failed to query Loki hourly error trends:",
        err.message,
      );
    }

    // 24-hour latency points from Prometheus by service
    const latencyPoints = [];
    const activeLatencyServicesSet = new Set();
    for (let i = 24; i >= 0; i--) {
      const ts = now - i * 3600 * 1000;
      const d = new Date(ts);
      const timeStr = `${String(d.getHours()).padStart(2, "0")}:00`;
      latencyPoints.push({
        time: timeStr,
        timestamp: ts,
        avgLatency: 0,
      });
    }

    try {
      const startTs = Math.floor((now - 24 * 3600 * 1000) / 1000);
      const endTs = Math.floor(now / 1000);

      // 1. Primary: Traefik router request durations by router (per ingress rule)
      const rLatQuery = `(sum by (router) (rate(traefik_router_request_duration_seconds_sum[1h])) / sum by (router) (rate(traefik_router_request_duration_seconds_count[1h]))) * 1000`;
      let latData = await queryPrometheusRange(rLatQuery, startTs, endTs, "1h");

      if (
        latData?.result &&
        Array.isArray(latData.result) &&
        latData.result.length > 0
      ) {
        for (const stream of latData.result) {
          const rawRouter = stream.metric?.router;
          const cleanService = extractRouterServiceName(rawRouter, targetNs);
          if (!cleanService) continue;

          if (Array.isArray(stream.values)) {
            for (const [secTs, valStr] of stream.values) {
              const ptTs = Number(secTs) * 1000;
              const val = parseFloat(valStr) || 0;
              if (val > 0) {
                const ptHour = `${String(new Date(ptTs).getHours()).padStart(2, "0")}:00`;
                const pt = latencyPoints.find((p) => p.time === ptHour);
                if (pt) {
                  pt[cleanService] = Number(val.toFixed(1));
                  activeLatencyServicesSet.add(cleanService);
                }
              }
            }
          }
        }
      } else {
        // 2. Fallback: Traefik service request durations
        const latQuery = `(sum by (service) (rate(traefik_service_request_duration_seconds_sum[1h])) / sum by (service) (rate(traefik_service_request_duration_seconds_count[1h]))) * 1000`;
        latData = await queryPrometheusRange(latQuery, startTs, endTs, "1h");
        if (latData?.result && Array.isArray(latData.result)) {
          for (const stream of latData.result) {
            const rawService = stream.metric?.service;
            const cleanService = simplifyServiceName(rawService);
            if (!cleanService || cleanService === "unknown") continue;

            if (Array.isArray(stream.values)) {
              for (const [secTs, valStr] of stream.values) {
                const ptTs = Number(secTs) * 1000;
                const val = parseFloat(valStr) || 0;
                if (val > 0) {
                  const ptHour = `${String(new Date(ptTs).getHours()).padStart(2, "0")}:00`;
                  const pt = latencyPoints.find((p) => p.time === ptHour);
                  if (pt) {
                    pt[cleanService] = Number(val.toFixed(1));
                    activeLatencyServicesSet.add(cleanService);
                  }
                }
              }
            }
          }
        }
      }
    } catch (e) {
      // Prometheus range query optional
    }

    trends.latencyTrend = {
      points: latencyPoints,
      services: Array.from(activeLatencyServicesSet),
    };

    // 24-hour NetObserv eBPF external egress points by workload
    const egressPoints = [];
    const activeEgressServicesSet = new Set();
    for (let i = 24; i >= 0; i--) {
      const ts = now - i * 3600 * 1000;
      const d = new Date(ts);
      const timeStr = `${String(d.getHours()).padStart(2, "0")}:00`;
      egressPoints.push({
        time: timeStr,
        timestamp: ts,
        totalEgressBytes: 0,
      });
    }

    try {
      const startTs = Math.floor((now - 24 * 3600 * 1000) / 1000);
      const endTs = Math.floor(now / 1000);
      const eQuery = `sum by (SrcK8S_OwnerName) (increase(netobserv_cluster_external_egress_by_workload_bytes_total{SrcK8S_Namespace="${targetNs}"}[1h]))`;
      let eData = await queryPrometheusRange(eQuery, startTs, endTs, "1h");
      if (!eData?.result || eData.result.length === 0) {
        const clusterEQuery = `sum by (SrcK8S_OwnerName) (increase(netobserv_cluster_external_egress_by_workload_bytes_total[1h]))`;
        eData = await queryPrometheusRange(clusterEQuery, startTs, endTs, "1h");
      }

      if (eData?.result && Array.isArray(eData.result)) {
        for (const stream of eData.result) {
          const rawOwner = stream.metric?.SrcK8S_OwnerName;
          const cleanOwner = simplifyPodName(rawOwner);
          if (!cleanOwner || cleanOwner === "unknown") continue;

          if (Array.isArray(stream.values)) {
            for (const [secTs, valStr] of stream.values) {
              const ptTs = Number(secTs) * 1000;
              const val = Math.round(parseFloat(valStr) || 0);
              if (val > 0) {
                const ptHour = `${String(new Date(ptTs).getHours()).padStart(2, "0")}:00`;
                const pt = egressPoints.find((p) => p.time === ptHour);
                if (pt) {
                  pt[cleanOwner] = (pt[cleanOwner] || 0) + val;
                  pt.totalEgressBytes = (pt.totalEgressBytes || 0) + val;
                  activeEgressServicesSet.add(cleanOwner);
                }
              }
            }
          }
        }
      }
    } catch (e) {
      // Prometheus range query optional
    }

    trends.egressTrend = {
      points: egressPoints,
      workloads: Array.from(activeEgressServicesSet),
    };
  }

  if (!trends.jupyterSessions) {
    trends.jupyterSessions = {
      points: offsets.map((offset) => {
        const d = new Date(now - offset * ONE_DAY_MS);
        const dayLabel = `${String(d.getUTCDate()).padStart(2, "0")}.${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
        return {
          time: dayLabel,
          date: d.toISOString().slice(0, 10),
          timestamp: d.getTime(),
          sessions: 0,
          cpuLimit: 0,
          memLimitGb: 0,
          cpuUsage: 0,
          memUsageGb: 0,
          gpus: 0,
          usersCount: 0,
        };
      }),
    };
    trends.dailyJupyterSessions = trends.jupyterSessions;
  }

  if (!trends.hourlyJupyterSessions) {
    const defaultHourly = [];
    for (let i = 24; i >= 0; i--) {
      const ts = now - i * 3600 * 1000;
      const d = new Date(ts);
      const timeStr = `${String(d.getHours()).padStart(2, "0")}:00`;
      defaultHourly.push({
        time: timeStr,
        date: d.toISOString().slice(0, 10),
        timestamp: ts,
        sessions: 0,
        cpuLimit: 0,
        memLimitGb: 0,
        cpuUsage: 0,
        memUsageGb: 0,
        gpus: 0,
        usersCount: 0,
      });
    }
    trends.hourlyJupyterSessions = { points: defaultHourly };
  }

  return trends;
}

/**
 * Reads multi-day historical analytics trends from cold Parquet S3 files.
 * Aggregates STAC collection mutations, searches, raster/vector accesses, and traffic by application.
 */
async function getAnalyticsTrends(
  namespace,
  timeRange = "30d",
  liveRecords = [],
) {
  const targetNs = namespace || process.env.ARGO_NAMESPACE || "default";
  const trends = {
    dailyHistory: [],
    stacMutations: { points: [] },
    topCollections: [],
    fileBrowser: { totalPresigned: 0, points: [], topFiles: [] },
  };

  const s3Client = getTelemetryS3Client();
  const bucket = getTelemetryBucket();

  let parquet = null;
  try {
    parquet = require("parquetjs-lite");
  } catch (e) {
    // Parquet reader not installed in this environment
  }

  const now = Date.now();
  const ONE_DAY_MS = 24 * 60 * 60 * 1000;
  const days = timeRange === "90d" ? 90 : 30;

  const offsets = [];
  for (let offset = days - 1; offset >= 0; offset--) {
    offsets.push(offset);
  }

  let dayResults = [];
  const allCollectionsMap = {};

  if (s3Client && bucket && parquet && parquet.ParquetReader) {
    const readAnalyticsDay = async (offset) => {
      const targetDate = new Date(now - offset * ONE_DAY_MS);
      const dateStr = targetDate.toISOString().slice(0, 10);
      const dayLabel = `${String(targetDate.getUTCDate()).padStart(2, "0")}.${String(targetDate.getUTCMonth() + 1).padStart(2, "0")}`;
      const analyticsKey = getPartitionKey("analytics", targetDate);

      try {
        const getRes = await s3Client.send(
          new GetObjectCommand({
            Bucket: bucket,
            Key: analyticsKey,
          }),
        );

        const chunks = [];
        for await (const chunk of getRes.Body) {
          chunks.push(chunk);
        }
        const buffer = Buffer.concat(chunks);

        const reader = await parquet.ParquetReader.openBuffer(buffer);
        const cursor = reader.getCursor();
        let record = null;
        let dayTotal = 0;
        const byAppType = {};
        const stac = {
          searches: 0,
          collectionItems: 0,
          singleItem: 0,
          collectionMetadata: 0,
          collectionsList: 0,
          other: 0,
          status2xx: 0,
          status3xx: 0,
          status4xx: 0,
          status5xx: 0,
          creates: 0,
          updates: 0,
          deletes: 0,
          totalMutations: 0,
          collections: {},
          methods: {},
          paths: {},
          errors: {},
        };
        const titiler = { renders: 0, layers: {} };
        const tipg = { queries: 0, collections: {} };
        const fileBrowser = { totalPresigned: 0, files: {} };
        const matomo = {
          visits: 0,
          pageviews: 0,
          uniqueVisitors: 0,
          events: 0,
          pages: {},
          eventsMap: {},
        };

        while ((record = await cursor.next())) {
          if (record.namespace && record.namespace !== targetNs) {
            continue;
          }

          // Ignore legacy extrapolated Prometheus router records to ensure 100% factual log counts
          if (record.event_category === "ingress_traffic") {
            continue;
          }

          const count = Number(record.request_count || 0);
          dayTotal += count;

          const app = record.app_type || "unknown";
          byAppType[app] = (byAppType[app] || 0) + count;

          if (app === "eoapi-stac") {
            const ep = record.endpoint || "";
            const m = record.method || "GET";
            const code = Number(record.status_code || 200);

            // Classification by endpoint type
            if (
              record.event_category === "search" ||
              ep.includes("/search") ||
              ep.includes("/collections?")
            ) {
              stac.searches += count;
            } else if (ep.includes("/items/") || ep.includes("/queryables")) {
              stac.singleItem += count;
            } else if (
              ep.includes("/items") ||
              record.event_category === "item_access"
            ) {
              stac.collectionItems += count;
            } else if (
              ep.endsWith("/collections") ||
              ep === "/collections" ||
              record.event_category === "catalog_browse"
            ) {
              stac.collectionsList += count;
            } else if (record.event_category === "collection_access") {
              stac.collectionMetadata += count;
            } else {
              stac.other += count;
            }

            // Classification by status class
            if (code >= 200 && code < 300) stac.status2xx += count;
            else if (code >= 300 && code < 400) stac.status3xx += count;
            else if (code >= 400 && code < 500) stac.status4xx += count;
            else if (code >= 500) stac.status5xx += count;

            // Methods
            stac.methods[m] = (stac.methods[m] || 0) + count;

            // Paths
            const pKey = `${m} ${ep}`;
            stac.paths[pKey] = (stac.paths[pKey] || 0) + count;

            // Errors
            if (code >= 400) {
              const errKey = `${code} ${m} ${ep}`;
              stac.errors[errKey] = (stac.errors[errKey] || 0) + count;
            }

            // Collection attribution
            if (
              record.event_category === "collection_access" ||
              ep.includes("/collections/")
            ) {
              const colName =
                record.event_name ||
                ep
                  .replace(/^\/(?:(?:api\/)?stac\/)?collections\//, "")
                  .split("/")[0];
              if (colName && colName !== "default") {
                stac.collections[colName] =
                  (stac.collections[colName] || 0) + count;
              }

              if (m === "POST" || record.event_action === "POST")
                stac.creates += count;
              else if (
                m === "PUT" ||
                m === "PATCH" ||
                record.event_action === "PUT"
              )
                stac.updates += count;
              else if (m === "DELETE" || record.event_action === "DELETE")
                stac.deletes += count;
            }
          } else if (app === "eoapi-titiler") {
            titiler.renders += count;
            const lName =
              record.event_name ||
              (record.endpoint
                ? record.endpoint.replace("/tiles/", "")
                : "raster");
            titiler.layers[lName] = (titiler.layers[lName] || 0) + count;
          } else if (app === "eoapi-tipg") {
            tipg.queries += count;
            const cName =
              record.event_name ||
              (record.endpoint
                ? record.endpoint.replace("/collections/", "")
                : "vector");
            tipg.collections[cName] = (tipg.collections[cName] || 0) + count;
          } else if (app === "workspace-ui") {
            const fName = record.event_name || record.endpoint || "public";
            fileBrowser.files[fName] = (fileBrowser.files[fName] || 0) + count;
            fileBrowser.totalPresigned += count;
          } else if (app === "matomo-spa") {
            if (record.event_category === "visit_summary") {
              let details = {};
              try {
                details = JSON.parse(record.details_json || "{}");
              } catch (e) {}
              matomo.visits += Number(details.nb_visits || count || 0);
              matomo.uniqueVisitors = Math.max(
                matomo.uniqueVisitors,
                Number(details.nb_uniq_visitors || 0),
              );
              matomo.pageviews += Number(details.nb_actions || 0);
            } else if (record.event_category === "pageview") {
              const url = record.event_name || record.endpoint || "/";
              matomo.pages[url] = (matomo.pages[url] || 0) + count;
              matomo.pageviews += count;
            } else if (record.event_category === "custom_event") {
              const cat = record.event_name || "event";
              matomo.eventsMap[cat] = (matomo.eventsMap[cat] || 0) + count;
              matomo.events += count;
            }
          }
        }
        await reader.close();

        stac.totalMutations = stac.creates + stac.updates + stac.deletes;

        // If this is today (offset 0), always merge today's live records so fresh hits are included immediately
        if (
          offset === 0 &&
          Array.isArray(liveRecords) &&
          liveRecords.length > 0
        ) {
          for (const record of liveRecords) {
            const count = Number(record.request_count || 0);
            const app = record.app_type || "unknown";
            byAppType[app] = Math.max(byAppType[app] || 0, count);

            if (app === "eoapi-stac") {
              const ep = record.endpoint || "";
              if (record.event_category === "collection_access") {
                const colName =
                  record.event_name ||
                  (record.endpoint
                    ? record.endpoint.replace("/collections/", "")
                    : "default");
                stac.collections[colName] = Math.max(
                  stac.collections[colName] || 0,
                  count,
                );
                if (record.method === "POST")
                  stac.creates = Math.max(stac.creates, count);
                else if (record.method === "PUT" || record.method === "PATCH")
                  stac.updates = Math.max(stac.updates, count);
                else if (record.method === "DELETE")
                  stac.deletes = Math.max(stac.deletes, count);
                else
                  stac.collectionMetadata = Math.max(
                    stac.collectionMetadata || 0,
                    count,
                  );
              } else if (
                record.event_category === "search" ||
                ep.includes("/search") ||
                ep.includes("/collections?")
              ) {
                stac.searches = Math.max(stac.searches, count);
              } else if (
                record.event_category === "item_access" ||
                ep.includes("/items")
              ) {
                stac.collectionItems = Math.max(
                  stac.collectionItems || 0,
                  count,
                );
              } else if (
                record.event_category === "catalog_browse" ||
                record.endpoint === "/collections"
              ) {
                stac.collectionsList = Math.max(stac.collectionsList, count);
              }
            } else if (app === "workspace-ui") {
              const fName = record.event_name || record.endpoint || "public";
              const existingCount = fileBrowser.files[fName] || 0;
              if (count > existingCount) {
                fileBrowser.totalPresigned += count - existingCount;
                fileBrowser.files[fName] = count;
              }
            } else if (app === "matomo-spa") {
              if (record.event_category === "visit_summary") {
                let details = {};
                try {
                  details = JSON.parse(record.details_json || "{}");
                } catch (e) {}
                matomo.visits = Math.max(
                  matomo.visits,
                  Number(details.nb_visits || count || 0),
                );
                matomo.uniqueVisitors = Math.max(
                  matomo.uniqueVisitors,
                  Number(details.nb_uniq_visitors || 0),
                );
                matomo.pageviews = Math.max(
                  matomo.pageviews,
                  Number(details.nb_actions || 0),
                );
              } else if (record.event_category === "pageview") {
                const url = record.event_name || record.endpoint || "/";
                matomo.pages[url] = Math.max(matomo.pages[url] || 0, count);
                matomo.pageviews = Math.max(matomo.pageviews, count);
              } else if (record.event_category === "custom_event") {
                const cat = record.event_name || "event";
                matomo.eventsMap[cat] = Math.max(
                  matomo.eventsMap[cat] || 0,
                  count,
                );
                matomo.events = Math.max(matomo.events, count);
              }
            }
          }
          stac.totalMutations = stac.creates + stac.updates + stac.deletes;
          dayTotal = Math.max(
            dayTotal,
            Object.values(byAppType).reduce((a, b) => a + b, 0),
          );
        }

        return {
          date: dateStr,
          label: dayLabel,
          timestamp: targetDate.getTime(),
          totalRequests: dayTotal,
          byAppType,
          stac,
          titiler,
          tipg,
          fileBrowser,
          matomo,
          source: "parquet",
        };
      } catch (err) {
        // Fallback for today (offset 0): merge today's live records if Parquet archive isn't written yet
        if (
          offset === 0 &&
          Array.isArray(liveRecords) &&
          liveRecords.length > 0
        ) {
          let dayTotal = 0;
          const byAppType = {};
          const stac = {
            searches: 0,
            creates: 0,
            updates: 0,
            deletes: 0,
            totalMutations: 0,
            collections: {},
          };
          const titiler = { renders: 0, layers: {} };
          const tipg = { queries: 0, collections: {} };
          const fileBrowser = { totalPresigned: 0, files: {} };
          const matomo = {
            visits: 0,
            pageviews: 0,
            uniqueVisitors: 0,
            events: 0,
            pages: {},
            eventsMap: {},
          };

          for (const record of liveRecords) {
            const count = Number(record.request_count || 0);
            dayTotal += count;
            const app = record.app_type || "unknown";
            byAppType[app] = (byAppType[app] || 0) + count;

            if (app === "eoapi-stac") {
              const ep = record.endpoint || "";
              if (record.event_category === "collection_access") {
                const colName =
                  record.event_name ||
                  (record.endpoint
                    ? record.endpoint.replace("/collections/", "")
                    : "default");
                stac.collections[colName] =
                  (stac.collections[colName] || 0) + count;
                if (record.method === "POST") stac.creates += count;
                else if (record.method === "PUT" || record.method === "PATCH")
                  stac.updates += count;
                else if (record.method === "DELETE") stac.deletes += count;
                else
                  stac.collectionMetadata =
                    (stac.collectionMetadata || 0) + count;
              } else if (
                record.event_category === "search" ||
                ep.includes("/search") ||
                ep.includes("/collections?")
              ) {
                stac.searches += count;
              } else if (
                record.event_category === "item_access" ||
                ep.includes("/items")
              ) {
                stac.collectionItems = (stac.collectionItems || 0) + count;
              } else if (
                record.event_category === "catalog_browse" ||
                ep === "/collections" ||
                ep.endsWith("/collections")
              ) {
                stac.collectionsList = (stac.collectionsList || 0) + count;
              }
            } else if (app === "workspace-ui") {
              const fName = record.event_name || record.endpoint || "public";
              fileBrowser.files[fName] =
                (fileBrowser.files[fName] || 0) + count;
              fileBrowser.totalPresigned += count;
            } else if (app === "matomo-spa") {
              if (record.event_category === "visit_summary") {
                let details = {};
                try {
                  details = JSON.parse(record.details_json || "{}");
                } catch (e) {}
                matomo.visits += Number(details.nb_visits || count || 0);
                matomo.uniqueVisitors = Math.max(
                  matomo.uniqueVisitors,
                  Number(details.nb_uniq_visitors || 0),
                );
                matomo.pageviews += Number(details.nb_actions || 0);
              } else if (record.event_category === "pageview") {
                const url = record.event_name || record.endpoint || "/";
                matomo.pages[url] = (matomo.pages[url] || 0) + count;
                matomo.pageviews += count;
              } else if (record.event_category === "custom_event") {
                const cat = record.event_name || "event";
                matomo.eventsMap[cat] = (matomo.eventsMap[cat] || 0) + count;
                matomo.events += count;
              }
            }
          }
          stac.totalMutations = stac.creates + stac.updates + stac.deletes;

          return {
            date: dateStr,
            label: dayLabel,
            timestamp: targetDate.getTime(),
            totalRequests: dayTotal,
            byAppType,
            stac,
            titiler,
            tipg,
            fileBrowser,
            matomo,
            source: "live",
          };
        }

        return {
          date: dateStr,
          label: dayLabel,
          timestamp: targetDate.getTime(),
          totalRequests: 0,
          byAppType: {},
          stac: {
            searches: 0,
            creates: 0,
            updates: 0,
            deletes: 0,
            totalMutations: 0,
            collections: {},
          },
          titiler: { renders: 0, layers: {} },
          tipg: { queries: 0, collections: {} },
          fileBrowser: { totalPresigned: 0, files: {} },
          matomo: {
            visits: 0,
            pageviews: 0,
            uniqueVisitors: 0,
            events: 0,
            pages: {},
            eventsMap: {},
          },
          source: "none",
        };
      }
    };

    dayResults = await Promise.all(offsets.map(readAnalyticsDay));
    trends.dailyHistory = dayResults.filter(
      (d) => d.source === "parquet" || d.source === "live",
    );

    // Build chronological timelines and aggregate file browser downloads
    const allFilesMap = {};
    const allMatomoPagesMap = {};
    const allMatomoEventsMap = {};
    let total30DayPresigned = 0;
    let total30dVisits = 0;
    let total30dPageviews = 0;
    let total30dEvents = 0;
    let max30dUniqVisitors = 0;

    for (const d of dayResults) {
      trends.stacMutations.points.push({
        time: d.label,
        timestamp: d.timestamp,
        searches: d.stac.searches,
        creates: d.stac.creates,
        updates: d.stac.updates,
        deletes: d.stac.deletes,
        totalMutations: d.stac.totalMutations,
      });

      if (d.stac.collections) {
        for (const [col, cCount] of Object.entries(d.stac.collections)) {
          allCollectionsMap[col] = (allCollectionsMap[col] || 0) + cCount;
        }
      }

      if (d.fileBrowser) {
        total30DayPresigned += d.fileBrowser.totalPresigned || 0;
        if (d.fileBrowser.files) {
          for (const [fKey, fCount] of Object.entries(d.fileBrowser.files)) {
            allFilesMap[fKey] = (allFilesMap[fKey] || 0) + fCount;
          }
        }
      }

      if (d.matomo) {
        total30dVisits += d.matomo.visits || 0;
        total30dPageviews += d.matomo.pageviews || 0;
        total30dEvents += d.matomo.events || 0;
        max30dUniqVisitors = Math.max(
          max30dUniqVisitors,
          d.matomo.uniqueVisitors || 0,
        );

        if (d.matomo.pages) {
          for (const [url, hits] of Object.entries(d.matomo.pages)) {
            allMatomoPagesMap[url] = (allMatomoPagesMap[url] || 0) + hits;
          }
        }
        if (d.matomo.eventsMap) {
          for (const [cat, cnt] of Object.entries(d.matomo.eventsMap)) {
            allMatomoEventsMap[cat] = (allMatomoEventsMap[cat] || 0) + cnt;
          }
        }
      }
    }

    trends.topCollections = Object.entries(allCollectionsMap)
      .sort((a, b) => b[1] - a[1])
      .map(([collection, count]) => ({ collection, count }));

    trends.fileBrowser = {
      totalPresigned: total30DayPresigned,
      points: dayResults.map((d) => ({
        time: d.label,
        date: d.date,
        timestamp: d.timestamp,
        downloads: d.fileBrowser?.totalPresigned || 0,
        uniqueFiles: Object.keys(d.fileBrowser?.files || {}).length,
      })),
      topFiles: Object.entries(allFilesMap)
        .sort((a, b) => b[1] - a[1])
        .map(([key, count]) => ({ key, count })),
    };

    trends.matomo = {
      totalVisits: total30dVisits,
      totalPageviews: total30dPageviews,
      totalEvents: total30dEvents,
      totalUniqueVisitors: max30dUniqVisitors,
      points: dayResults.map((d) => ({
        time: d.label,
        date: d.date,
        timestamp: d.timestamp,
        visits: d.matomo?.visits || 0,
        pageviews: d.matomo?.pageviews || 0,
        uniqueVisitors: d.matomo?.uniqueVisitors || 0,
        events: d.matomo?.events || 0,
      })),
      topPages: Object.entries(allMatomoPagesMap)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 10)
        .map(([url, hits]) => ({ url, hits })),
      topEvents: Object.entries(allMatomoEventsMap)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 10)
        .map(([category, count]) => ({ category, count })),
    };
  }

  // Extract Grafana-aligned STAC access analytics:
  // In 30d mode: construct directly from 30d Parquet records in S3 (instant & zero Loki load)
  // In 24h mode: query Loki directly with strict 5s timeout and small batches
  if (timeRange === "30d") {
    let totalReq = 0;
    let s4xx = 0;
    let s5xx = 0;
    let searches = 0;
    const allMethods = {};
    const allPaths = {};
    const allErrors = {};

    for (const d of dayResults) {
      if (d.stac) {
        totalReq +=
          (d.stac.status2xx || 0) +
          (d.stac.status3xx || 0) +
          (d.stac.status4xx || 0) +
          (d.stac.status5xx || 0);
        s4xx += d.stac.status4xx || 0;
        s5xx += d.stac.status5xx || 0;
        searches += d.stac.searches || 0;

        for (const [m, c] of Object.entries(d.stac.methods || {})) {
          allMethods[m] = (allMethods[m] || 0) + c;
        }
        for (const [p, c] of Object.entries(d.stac.paths || {})) {
          allPaths[p] = (allPaths[p] || 0) + c;
        }
        for (const [e, c] of Object.entries(d.stac.errors || {})) {
          allErrors[e] = (allErrors[e] || 0) + c;
        }
      }
    }

    trends.stacAnalytics = {
      overview: {
        totalRequests: totalReq,
        avgReqPerMin: Number((totalReq / 43200).toFixed(2)),
        uniqueClients: Object.keys(allCollectionsMap).length,
        searchRequests: searches,
        clientErrors4xx: s4xx,
        serverErrors5xx: s5xx,
      },
      timeseries: dayResults.map((d) => ({
        time: d.label,
        timestamp: d.timestamp,
        search: d.stac?.searches || 0,
        collectionItems: d.stac?.collectionItems || 0,
        singleItem: d.stac?.singleItem || 0,
        collectionMetadata: d.stac?.collectionMetadata || 0,
        collectionsList: d.stac?.collectionsList || 0,
        other: d.stac?.other || 0,
        status2xx: d.stac?.status2xx || 0,
        status3xx: d.stac?.status3xx || 0,
        status4xx: d.stac?.status4xx || 0,
        status5xx: d.stac?.status5xx || 0,
      })),
      topCollections: Object.entries(allCollectionsMap)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 10)
        .map(([collection, requests]) => ({ collection, requests })),
      topClients: [],
      httpMethods: Object.entries(allMethods)
        .sort((a, b) => b[1] - a[1])
        .map(([method, count]) => ({ method, count })),
      topPaths: Object.entries(allPaths)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 15)
        .map(([key, requests]) => {
          const [m, ...pParts] = key.split(" ");
          return { method: m, path: pParts.join(" "), requests };
        }),
      errors: Object.entries(allErrors)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 15)
        .map(([key, requests]) => {
          const [code, m, ...pParts] = key.split(" ");
          return {
            status: parseInt(code, 10) || 500,
            method: m,
            path: pParts.join(" "),
            requests,
          };
        }),
    };

    // 30d TiTiler Analytics
    let totalTitilerRenders = 0;
    const allLayersMap = {};
    for (const d of dayResults) {
      if (d.titiler) {
        totalTitilerRenders += d.titiler.renders || 0;
        for (const [l, c] of Object.entries(d.titiler.layers || {})) {
          allLayersMap[l] = (allLayersMap[l] || 0) + c;
        }
      }
    }
    const topTitilerLayers = Object.entries(allLayersMap)
      .sort((a, b) => b[1] - a[1])
      .map(([layer, count]) => ({ layer, count }));

    trends.titilerAnalytics = {
      overview: {
        totalRenders: totalTitilerRenders,
        avgReqPerMin: Number((totalTitilerRenders / 43200).toFixed(2)),
        activeLayers: topTitilerLayers.length,
      },
      timeseries: dayResults.map((d) => ({
        time: d.label,
        timestamp: d.timestamp,
        renders: d.titiler?.renders || 0,
      })),
      topLayers: topTitilerLayers,
    };

    // 30d TiPg Analytics
    let totalTipgQueries = 0;
    const allTipgCollsMap = {};
    for (const d of dayResults) {
      if (d.tipg) {
        totalTipgQueries += d.tipg.queries || 0;
        for (const [col, c] of Object.entries(d.tipg.collections || {})) {
          allTipgCollsMap[col] = (allTipgCollsMap[col] || 0) + c;
        }
      }
    }
    const topTipgCollections = Object.entries(allTipgCollsMap)
      .sort((a, b) => b[1] - a[1])
      .map(([collection, count]) => ({ collection, count }));

    trends.tipgAnalytics = {
      overview: {
        totalQueries: totalTipgQueries,
        avgReqPerMin: Number((totalTipgQueries / 43200).toFixed(2)),
        activeCollections: topTipgCollections.length,
      },
      timeseries: dayResults.map((d) => ({
        time: d.label,
        timestamp: d.timestamp,
        queries: d.tipg?.queries || 0,
      })),
      topCollections: topTipgCollections,
    };
  } else {
    if (typeof eoapiPlugin.getStacAccessStats === "function") {
      try {
        trends.stacAnalytics = await eoapiPlugin.getStacAccessStats(
          targetNs,
          "24h",
        );
      } catch (err) {
        console.warn(
          "[ANALYTICS] Failed to fetch 24h STAC stats from Loki:",
          err.message,
        );
      }
    }
    if (typeof eoapiPlugin.getTitilerAccessStats === "function") {
      try {
        trends.titilerAnalytics = await eoapiPlugin.getTitilerAccessStats(
          targetNs,
          "24h",
        );
      } catch (err) {
        console.warn(
          "[ANALYTICS] Failed to fetch 24h TiTiler stats from Loki:",
          err.message,
        );
      }
    }
    if (typeof eoapiPlugin.getTipgAccessStats === "function") {
      try {
        trends.tipgAnalytics = await eoapiPlugin.getTipgAccessStats(
          targetNs,
          "24h",
        );
      } catch (err) {
        console.warn(
          "[ANALYTICS] Failed to fetch 24h TiPg stats from Loki:",
          err.message,
        );
      }
    }
  }

  return trends;
}

module.exports = {
  getTelemetryBucket,
  getTelemetryS3Client,
  getPartitionKey,
  checkObjectExists,
  archiveTelemetry,
  deleteHistoricTelemetry,
  initTelemetryScheduler,
  getOperationsTrends,
  getAnalyticsTrends,
  getArchivedWorkflows,
  extractWorkflowMetricsForDate,
  getArchivedCollections,
  extractCollectionsMetricsForDate,
};
