const express = require("express");
const {
  extractOperationsMetrics,
  extractCertificateHealth,
} = require("../lib/extractors/operationsExtractor");
const {
  extractAnalyticsMetrics,
} = require("../lib/extractors/analyticsExtractor");
const {
  archiveTelemetry,
  deleteHistoricTelemetry,
  getTelemetryS3Client,
  getTelemetryBucket,
  getOperationsTrends,
  getAnalyticsTrends,
  getArchivedWorkflows,
} = require("../lib/telemetryArchiver");
const {
  generateQuarterlyReport,
  generateAnalyticsQuarterlyReport,
} = require("../lib/reportGenerator");
const eoapiPlugin = require("../lib/plugins/eoapiPlugin");
const { getCatalogCollectionsData } = require("../lib/catalogService");

const analyticsResponseCache = new Map();
const operationsResponseCache = new Map();
const ROUTE_CACHE_TTL_MS = 60000; // 60 seconds

async function fetchWorkflowsData(customObjectsApi, namespace) {
  const result = {
    total: 0,
    running: 0,
    succeeded: 0,
    failed: 0,
    totalCpuDurationSeconds: 0,
    totalMemoryDurationBytes: 0,
    hourlyTrend: [],
    dailyTrend: [],
    items: [],
  };

  if (
    !customObjectsApi ||
    typeof customObjectsApi.listNamespacedCustomObject !== "function"
  ) {
    return result;
  }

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

    const wfItems = wfRes?.items || wfRes?.body?.items || [];
    let runningCount = 0;
    let succCount = 0;
    let failCount = 0;
    let totalCpuSec = 0;
    let totalMemByteSec = 0;

    const parseDurationSec = (val) => {
      if (!val) return 0;
      if (typeof val === "number") return val;
      const s = String(val).toLowerCase();
      if (s.endsWith("s")) return parseFloat(s);
      if (s.endsWith("m")) return parseFloat(s) * 60;
      if (s.endsWith("h")) return parseFloat(s) * 3600;
      return parseFloat(s) || 0;
    };

    const parsedWfs = wfItems.map((wf) => {
      const phase = wf.status?.phase || "Unknown";
      if (phase === "Running") runningCount++;
      else if (phase === "Succeeded") succCount++;
      else if (phase === "Failed" || phase === "Error") failCount++;

      const startedAt = wf.status?.startedAt || wf.metadata?.creationTimestamp;
      const finishedAt = wf.status?.finishedAt;
      let durationSeconds = 0;
      if (startedAt) {
        const startMs = new Date(startedAt).getTime();
        const endMs = finishedAt ? new Date(finishedAt).getTime() : Date.now();
        durationSeconds = Math.max(0, Math.floor((endMs - startMs) / 1000));
      }

      const cpuSec = parseDurationSec(wf.status?.resourcesDuration?.cpu);
      const rawMemSec = parseDurationSec(wf.status?.resourcesDuration?.memory);
      // Argo stores memory duration in MB-seconds. Scale to byte-seconds for UI formatBytes compatibility
      const memByteSec = rawMemSec * (1024 * 1024);
      totalCpuSec += cpuSec;
      totalMemByteSec += memByteSec;

      // Extract container images and resource limits/requests from templates
      const containerImages = [];
      let cpuLim = null;
      let memLim = null;
      let cpuReq = null;
      let memReq = null;

      for (const t of wf.spec?.templates || []) {
        const c = t.container || t.script;
        if (c?.image && !containerImages.includes(c.image)) {
          containerImages.push(c.image);
        }
        if (c?.resources) {
          if (c.resources.limits?.cpu) cpuLim = c.resources.limits.cpu;
          if (c.resources.limits?.memory) memLim = c.resources.limits.memory;
          if (c.resources.requests?.cpu) cpuReq = c.resources.requests.cpu;
          if (c.resources.requests?.memory)
            memReq = c.resources.requests.memory;
        }
      }

      const image =
        containerImages.length > 0
          ? containerImages.join(", ")
          : wf.metadata?.labels?.["workflows.argoproj.io/workflow-template"] ||
            "default";

      return {
        name: wf.metadata?.name || "",
        user:
          wf.metadata?.labels?.[
            "workflows.argoproj.io/creator-preferred-username"
          ] ||
          wf.metadata?.labels?.["workflows.argoproj.io/creator"] ||
          "system",
        phase: phase,
        progress: wf.status?.progress || "1/1",
        startedAt: startedAt,
        finishedAt: finishedAt,
        durationSeconds: durationSeconds,
        cpuDurationSeconds: cpuSec,
        memoryDurationBytes: memByteSec,
        image: image,
        cpu_limit: cpuLim,
        memory_limit: memLim,
        cpu_request: cpuReq,
        memory_request: memReq,
      };
    });

    let archivedWfs = [];
    try {
      archivedWfs = await getArchivedWorkflows(namespace, 30);
    } catch (e) {
      // Parquet fallback
    }

    // Merge: live workflows override archived records if both exist
    const wfMap = new Map();
    for (const awf of archivedWfs) {
      if (awf.name) wfMap.set(awf.name, awf);
    }
    for (const lwf of parsedWfs) {
      if (lwf.name) wfMap.set(lwf.name, lwf);
    }
    const combinedWfs = Array.from(wfMap.values());
    combinedWfs.sort(
      (a, b) =>
        new Date(b.startedAt || 0).getTime() -
        new Date(a.startedAt || 0).getTime(),
    );

    runningCount = 0;
    succCount = 0;
    failCount = 0;
    totalCpuSec = 0;
    totalMemByteSec = 0;

    for (const wf of combinedWfs) {
      if (wf.phase === "Running") runningCount++;
      else if (wf.phase === "Succeeded") succCount++;
      else if (wf.phase === "Failed" || wf.phase === "Error") failCount++;

      totalCpuSec += Number(wf.cpuDurationSeconds || 0);
      totalMemByteSec += Number(wf.memoryDurationBytes || 0);
    }

    // Build 24-hour hourly timeline
    const now = Date.now();
    const hourlyTrend = [];
    for (let i = 24; i >= 0; i--) {
      const ts = now - i * 3600 * 1000;
      const d = new Date(ts);
      const timeStr = `${String(d.getHours()).padStart(2, "0")}:00`;
      hourlyTrend.push({
        time: timeStr,
        timestamp: ts,
        total: 0,
        succeeded: 0,
        running: 0,
        failed: 0,
        cpuDurationSeconds: 0,
        memoryDurationBytes: 0,
      });
    }

    // Build 30-day daily timeline
    const dailyTrend = [];
    const ONE_DAY_MS = 24 * 3600 * 1000;
    for (let offset = 29; offset >= 0; offset--) {
      const targetDate = new Date(now - offset * ONE_DAY_MS);
      const dayLabel = `${String(targetDate.getUTCDate()).padStart(2, "0")}.${String(targetDate.getUTCMonth() + 1).padStart(2, "0")}`;
      dailyTrend.push({
        time: dayLabel,
        date: targetDate.toISOString().slice(0, 10),
        timestamp: targetDate.getTime(),
        total: 0,
        succeeded: 0,
        running: 0,
        failed: 0,
        cpuDurationSeconds: 0,
        memoryDurationBytes: 0,
      });
    }

    // Bin workflows into hourly and daily buckets
    for (const wf of combinedWfs) {
      const wfTime = new Date(wf.startedAt || 0).getTime();
      if (!wfTime || isNaN(wfTime)) continue;

      // 24h bucket
      if (now - wfTime <= 24 * 3600 * 1000 && wfTime <= now + 3600 * 1000) {
        let bestHPoint = null;
        let minDiff = Infinity;
        for (const hp of hourlyTrend) {
          const diff = Math.abs(hp.timestamp - wfTime);
          if (diff < minDiff) {
            minDiff = diff;
            bestHPoint = hp;
          }
        }
        if (bestHPoint && minDiff <= 3600 * 1000) {
          bestHPoint.total++;
          if (wf.phase === "Succeeded") bestHPoint.succeeded++;
          else if (wf.phase === "Running") bestHPoint.running++;
          else if (wf.phase === "Failed" || wf.phase === "Error")
            bestHPoint.failed++;
          bestHPoint.cpuDurationSeconds += Number(wf.cpuDurationSeconds || 0);
          bestHPoint.memoryDurationBytes += Number(wf.memoryDurationBytes || 0);
        }
      }

      // 30d bucket
      if (now - wfTime <= 30 * ONE_DAY_MS) {
        const wfDateStr = new Date(wfTime).toISOString().slice(0, 10);
        const dayPoint = dailyTrend.find((dp) => dp.date === wfDateStr);
        if (dayPoint) {
          dayPoint.total++;
          if (wf.phase === "Succeeded") dayPoint.succeeded++;
          else if (wf.phase === "Running") dayPoint.running++;
          else if (wf.phase === "Failed" || wf.phase === "Error")
            dayPoint.failed++;
          dayPoint.cpuDurationSeconds += Number(wf.cpuDurationSeconds || 0);
          dayPoint.memoryDurationBytes += Number(wf.memoryDurationBytes || 0);
        }
      }
    }

    result.total = combinedWfs.length;
    result.running = runningCount;
    result.succeeded = succCount;
    result.failed = failCount;
    result.totalCpuDurationSeconds = totalCpuSec;
    result.totalMemoryDurationBytes = totalMemByteSec;
    result.hourlyTrend = hourlyTrend;
    result.dailyTrend = dailyTrend;
    result.items = combinedWfs.slice(0, 50);
  } catch (err) {
    // Gracefully handle missing CRDs
  }

  return result;
}

function createTelemetryRouter(ctx = {}) {
  const router = express.Router();
  const { coreV1Api, customObjectsApi } = ctx;

  const requiresOperations = (req, res, next) => {
    const enabled =
      ctx.enableOperations !== undefined
        ? ctx.enableOperations
        : process.env.ENABLE_OPERATIONS === "true";
    if (!enabled) {
      return res.status(404).json({
        error: "NotEnabled",
        message: "Operations dashboard is not enabled on this instance.",
      });
    }
    next();
  };

  const requiresAnalytics = (req, res, next) => {
    const enabled =
      ctx.enableAnalytics !== undefined
        ? ctx.enableAnalytics
        : process.env.ENABLE_ANALYTICS === "true";
    if (!enabled) {
      return res.status(404).json({
        error: "NotEnabled",
        message: "Analytics dashboard is not enabled on this instance.",
      });
    }
    next();
  };

  const requiresOperationsSubgroup = (req, res, next) => {
    if (ctx.skipAuth === true) {
      return next();
    }
    const {
      hasOperationsSubgroupAccess,
      getAllowedOperationsSubgroups,
    } = require("../lib/authHelpers");
    if (!hasOperationsSubgroupAccess(req)) {
      const allowed = getAllowedOperationsSubgroups();
      return res.status(403).json({
        error: "Forbidden",
        message: `Access Denied: Operations dashboard requires membership in subgroup: ${allowed.join(", ")}.`,
      });
    }
    next();
  };

  const requiresAnalyticsSubgroup = (req, res, next) => {
    if (ctx.skipAuth === true) {
      return next();
    }
    const {
      hasAnalyticsSubgroupAccess,
      getAllowedAnalyticsSubgroups,
    } = require("../lib/authHelpers");
    if (!hasAnalyticsSubgroupAccess(req)) {
      const allowed = getAllowedAnalyticsSubgroups();
      return res.status(403).json({
        error: "Forbidden",
        message: `Access Denied: Analytics dashboard requires membership in subgroup: ${allowed.join(", ")}.`,
      });
    }
    next();
  };

  const requiresDashboardSubgroup = (req, res, next) => {
    if (ctx.skipAuth === true) {
      return next();
    }
    const {
      hasDashboardSubgroupAccess,
      getAllowedDashboardSubgroups,
    } = require("../lib/authHelpers");
    if (!hasDashboardSubgroupAccess(req)) {
      const allowed = getAllowedDashboardSubgroups();
      return res.status(403).json({
        error: "Forbidden",
        message: `Access Denied: Dashboards require membership in subgroup: ${allowed.join(", ")}.`,
      });
    }
    next();
  };

  /**
   * GET /api/telemetry/operations
   * Returns operational telemetry (pod status, uptimes, errors, resources, vulnerabilities).
   */
  router.get(
    "/operations",
    requiresOperations,
    requiresOperationsSubgroup,
    async (req, res) => {
      try {
        const namespace =
          req.query.namespace || process.env.ARGO_NAMESPACE || "default";
        const timeRange = req.query.range || req.query.timeRange || "24h";
        const cacheKey = `${namespace}:${timeRange}`;
        const now = Date.now();
        const cached = operationsResponseCache.get(cacheKey);

        if (cached && now - cached.timestamp < ROUTE_CACHE_TTL_MS) {
          return res.json(cached.data);
        }

        const records = await extractOperationsMetrics(namespace, {
          coreV1Api,
          customObjectsApi,
        });

        const certificates = await extractCertificateHealth(namespace, {
          coreV1Api,
          customObjectsApi,
          networkingV1Api: ctx.networkingV1Api || null,
        });

        const s3Client = getTelemetryS3Client();
        const bucket = getTelemetryBucket();
        const trends = await getOperationsTrends(namespace, timeRange, records);

        const activeFailing = records.filter((r) => r.is_failing);
        const crashLooping = records.filter((r) => r.is_crashloop);

        // Compute resource spikes comparing live to historical daily average
        let totalHistCpu = 0;
        let totalHistMem = 0;
        let validDays = 0;
        for (const day of trends.dailyHistory) {
          if (day.cpuCores > 0 || day.memoryMb > 0) {
            totalHistCpu += day.cpuCores;
            totalHistMem += day.memoryMb;
            validDays++;
          }
        }
        const baselineCpu = validDays > 0 ? totalHistCpu / validDays : 0;
        const baselineMem = validDays > 0 ? totalHistMem / validDays : 0;

        const currentTotalCpu = records.reduce(
          (acc, r) => acc + (r.cpu_usage_cores || 0),
          0,
        );
        const currentTotalMemMb = Math.round(
          records.reduce((acc, r) => acc + (r.memory_usage_bytes || 0), 0) /
            (1024 * 1024),
        );

        const cpuSpikeRatio =
          baselineCpu > 0 ? currentTotalCpu / baselineCpu : 1;
        const memSpikeRatio =
          baselineMem > 0 ? currentTotalMemMb / baselineMem : 1;

        const resourceSpikes = [];
        if (baselineCpu > 0 && cpuSpikeRatio >= 1.5 && currentTotalCpu > 0.5) {
          resourceSpikes.push({
            resource: "CPU",
            current: Number(currentTotalCpu.toFixed(2)),
            baseline: Number(baselineCpu.toFixed(2)),
            ratio: Number(cpuSpikeRatio.toFixed(1)),
            message: `CPU usage has spiked by ${(cpuSpikeRatio * 100 - 100).toFixed(0)}% compared to past daily average.`,
          });
        }
        if (
          baselineMem > 0 &&
          memSpikeRatio >= 1.5 &&
          currentTotalMemMb > 256
        ) {
          resourceSpikes.push({
            resource: "Memory",
            current: currentTotalMemMb,
            baseline: Math.round(baselineMem),
            ratio: Number(memSpikeRatio.toFixed(1)),
            message: `Memory usage has spiked by ${(memSpikeRatio * 100 - 100).toFixed(0)}% compared to past daily average.`,
          });
        }

        // Compute aggregated summary for easy dashboard cards
        const totalLogErrorsSum =
          records.reduce((acc, r) => acc + (r.error_count || 0), 0) ||
          (trends.hourlyLogErrors?.points || []).reduce(
            (acc, p) => acc + (p.totalErrors || 0),
            0,
          ) ||
          activeFailing.length;

        const summary = {
          totalPods: records.length,
          runningPods: records.filter((r) => r.status === "Running").length,
          failingPods: activeFailing.length,
          crashLoopingPods: crashLooping.length,
          totalRestarts: records.reduce(
            (acc, r) => acc + (r.restart_count || 0),
            0,
          ),
          totalErrors: totalLogErrorsSum,
          vulnerabilities: {
            critical: records.reduce(
              (acc, r) => acc + (r.vulnerabilities_critical || 0),
              0,
            ),
            high: records.reduce(
              (acc, r) => acc + (r.vulnerabilities_high || 0),
              0,
            ),
            medium: records.reduce(
              (acc, r) => acc + (r.vulnerabilities_medium || 0),
              0,
            ),
            low: records.reduce(
              (acc, r) => acc + (r.vulnerabilities_low || 0),
              0,
            ),
          },
          cpuUsageCores: currentTotalCpu,
          memoryUsageBytes: records.reduce(
            (acc, r) => acc + (r.memory_usage_bytes || 0),
            0,
          ),
        };

        const workflows = await fetchWorkflowsData(customObjectsApi, namespace);

        const responseData = {
          summary,
          items: records,
          certificates,
          resourceSpikes,
          trends,
          workflows,
          coldStorage: {
            enabled: Boolean(s3Client && bucket),
            bucket: bucket || null,
          },
          timestamp: new Date().toISOString(),
        };

        operationsResponseCache.set(cacheKey, {
          data: responseData,
          timestamp: now,
        });
        res.json(responseData);
      } catch (err) {
        console.error(
          "[TELEMETRY] Failed to fetch operations metrics:",
          err.message,
        );
        res.status(500).json({
          error: "Failed to fetch operations telemetry: " + err.message,
        });
      }
    },
  );

  /**
   * GET /api/telemetry/analytics
   * Returns workspace application analytics (eoAPI STAC, TiTiler, TiPg, Matomo).
   */
  router.get(
    "/analytics",
    requiresAnalytics,
    requiresAnalyticsSubgroup,
    async (req, res) => {
      try {
        const namespace =
          req.query.namespace || process.env.ARGO_NAMESPACE || "default";
        const timeRange = req.query.range || req.query.timeRange || "24h";
        const cacheKey = `${namespace}:${timeRange}`;
        const now = Date.now();
        const cached = analyticsResponseCache.get(cacheKey);

        if (cached && now - cached.timestamp < ROUTE_CACHE_TTL_MS) {
          return res.json(cached.data);
        }

        const s3Client = getTelemetryS3Client();
        const bucket = getTelemetryBucket();

        // Run live extraction and trends concurrently for fast responses
        const [records, trends] = await Promise.all([
          extractAnalyticsMetrics(namespace, { coreV1Api, customObjectsApi }),
          getAnalyticsTrends(namespace, timeRange),
        ]);

        // Group metrics by application type
        const byAppType = {};
        let totalRequests = 0;

        for (const r of records) {
          if (!byAppType[r.app_type]) {
            byAppType[r.app_type] = {
              app_type: r.app_type,
              total_requests: 0,
              endpoints: {},
            };
          }
          byAppType[r.app_type].total_requests += r.request_count || 0;
          totalRequests += r.request_count || 0;

          const ep = r.endpoint || "/";
          byAppType[r.app_type].endpoints[ep] =
            (byAppType[r.app_type].endpoints[ep] || 0) + (r.request_count || 0);
        }

        // Check deployed service status in the namespace via Kubernetes API
        const deployedServices = {
          stac: false,
          titiler: false,
          tipg: false,
          matomo: false,
          workspaceUi: false,
          eoapi: false,
        };

        if (coreV1Api && typeof coreV1Api.listNamespacedPod === "function") {
          try {
            let podsRes = null;
            try {
              podsRes = await coreV1Api.listNamespacedPod({ namespace });
            } catch (err1) {
              podsRes = await coreV1Api.listNamespacedPod(namespace);
            }
            const podItems = podsRes?.body?.items || podsRes?.items || [];
            for (const p of podItems) {
              const name = (p.metadata?.name || "").toLowerCase();
              const labels = p.metadata?.labels || {};
              const labelStr = JSON.stringify(labels).toLowerCase();
              const phase = p.status?.phase;

              if (phase === "Running" || phase === "Pending") {
                if (name.includes("stac") || labelStr.includes("stac"))
                  deployedServices.stac = true;
                if (
                  name.includes("titiler") ||
                  name.includes("raster") ||
                  labelStr.includes("titiler") ||
                  labelStr.includes("raster")
                )
                  deployedServices.titiler = true;
                if (
                  name.includes("tipg") ||
                  name.includes("vector") ||
                  labelStr.includes("tipg") ||
                  labelStr.includes("vector")
                )
                  deployedServices.tipg = true;
                if (name.includes("matomo") || labelStr.includes("matomo"))
                  deployedServices.matomo = true;
                if (
                  name.includes("workspace-ui") ||
                  labelStr.includes("workspace-ui")
                )
                  deployedServices.workspaceUi = true;

                // If pod is named eoapi- but not specifically titiler or tipg, mark stac
                if (
                  name.includes("eoapi") &&
                  !name.includes("titiler") &&
                  !name.includes("raster") &&
                  !name.includes("tipg") &&
                  !name.includes("vector")
                ) {
                  deployedServices.stac = true;
                }
              }
            }
            if (process.env.MATOMO_URL && process.env.MATOMO_TOKEN_AUTH) {
              deployedServices.matomo = true;
            }
            if (process.env.MATOMO_SEGMENT) {
              deployedServices.matomoSegment = process.env.MATOMO_SEGMENT;
            }
            deployedServices.eoapi = Boolean(
              deployedServices.stac ||
              deployedServices.titiler ||
              deployedServices.tipg,
            );
          } catch (e) {
            console.warn(
              "[TELEMETRY] Failed to inspect pod deployment status in namespace:",
              namespace,
              e.message,
            );
          }
        }

        // Attach 24h hourly Matomo breakdown if available
        if (trends && trends.matomo) {
          const hourlyRec = records.find(
            (r) => r.app_type === "matomo-spa" && r.endpoint === "/hourly",
          );
          if (hourlyRec && hourlyRec.details_json) {
            try {
              const parsed = JSON.parse(hourlyRec.details_json);
              if (Array.isArray(parsed.hourly) && parsed.hourly.length === 24) {
                trends.matomo.hourly = parsed.hourly;
              }
            } catch {}
          }
          if (!trends.matomo.hourly) {
            try {
              const matomoPlugin = require("../lib/plugins/matomoPlugin");
              if (typeof matomoPlugin.getHourlyMetrics === "function") {
                trends.matomo.hourly = await matomoPlugin.getHourlyMetrics();
              }
            } catch {}
          }
        }

        const responseData = {
          summary: {
            totalRequests,
            activeApps: Object.keys(byAppType).length,
            byAppType,
          },
          items: records,
          deployedServices,
          trends,
          coldStorage: {
            enabled: Boolean(s3Client && bucket),
            bucket: bucket || null,
          },
          timestamp: new Date().toISOString(),
        };

        analyticsResponseCache.set(cacheKey, {
          data: responseData,
          timestamp: now,
        });
        res.json(responseData);
      } catch (err) {
        console.error(
          "[TELEMETRY] Failed to fetch analytics metrics:",
          err.message,
        );
        res.status(500).json({
          error: "Failed to fetch analytics telemetry: " + err.message,
        });
      }
    },
  );

  /**
   * GET /api/telemetry/analytics/collections
   * Consolidates STAC Catalog Collections from pgstac DB, external static catalog,
   * Argo workflow annotations, and Loki STAC access telemetry.
   */
  router.get(
    "/analytics/collections",
    requiresAnalytics,
    requiresAnalyticsSubgroup,
    async (req, res) => {
      try {
        const namespace =
          req.query.namespace || process.env.ARGO_NAMESPACE || "default";
        const externalCatalogUrl =
          req.query.catalogUrl || process.env.EXTERNAL_CATALOG_URL || null;

        // Extract access counts from records or query
        const records = await extractAnalyticsMetrics(namespace, {
          coreV1Api,
          customObjectsApi,
        });

        const stacAccessCounts = {};
        for (const r of records) {
          if (
            r.app_type === "eoapi-stac" &&
            r.event_category === "collection_access"
          ) {
            const colId =
              r.event_name ||
              r.endpoint
                .replace(/^\/(?:(?:api\/)?stac\/)?collections\//, "")
                .split("/")[0];
            if (colId) {
              stacAccessCounts[colId] =
                (stacAccessCounts[colId] || 0) + (r.request_count || 0);
            }
          }
        }

        const data = await getCatalogCollectionsData({
          namespace,
          coreV1Api,
          customObjectsApi,
          externalCatalogUrl,
          stacAccessCounts,
        });

        res.json(data);
      } catch (err) {
        console.error(
          "[TELEMETRY] Failed to fetch catalog collections:",
          err.message,
        );
        res.status(500).json({
          error: "Failed to fetch catalog collections: " + err.message,
        });
      }
    },
  );

  /**
   * GET /api/telemetry/analytics/report
   * Generates a quarterly analytics and service usage report in Markdown.
   */
  router.get(
    "/analytics/report",
    requiresAnalytics,
    requiresAnalyticsSubgroup,
    async (req, res) => {
      try {
        const namespace =
          req.query.namespace || process.env.ARGO_NAMESPACE || "default";
        const quarter = req.query.quarter || null;
        const format = req.query.format || "json";
        const download = req.query.download === "true";

        const records = await extractAnalyticsMetrics(namespace, {
          coreV1Api,
          customObjectsApi,
        });
        const trends = await getAnalyticsTrends(namespace, "90d", records);

        const byAppType = {};
        let totalRequests = 0;
        for (const r of records) {
          if (!byAppType[r.app_type]) {
            byAppType[r.app_type] = {
              app_type: r.app_type,
              total_requests: 0,
              endpoints: {},
            };
          }
          byAppType[r.app_type].total_requests += r.request_count || 0;
          totalRequests += r.request_count || 0;
        }

        const summary = {
          totalRequests,
          activeApps: Object.keys(byAppType).length,
          byAppType,
        };

        const deployedServices = {
          stac: false,
          titiler: false,
          tipg: false,
          matomo: false,
          fileBrowser: false,
          eoapi: false,
        };

        if (coreV1Api && typeof coreV1Api.listNamespacedPod === "function") {
          try {
            let podsRes = null;
            try {
              podsRes = await coreV1Api.listNamespacedPod({ namespace });
            } catch (e1) {
              podsRes = await coreV1Api.listNamespacedPod(namespace);
            }
            const podList = podsRes?.items || podsRes?.body?.items || [];
            for (const pod of podList) {
              const podName = pod.metadata?.name || "";
              const labels = pod.metadata?.labels || {};
              const app = (
                labels["app.kubernetes.io/name"] ||
                labels.app ||
                podName
              ).toLowerCase();
              const phase = pod.status?.phase;
              if (phase === "Running" || phase === "Pending") {
                if (app.includes("stac") || podName.includes("stac"))
                  deployedServices.stac = true;
                if (app.includes("titiler") || podName.includes("titiler"))
                  deployedServices.titiler = true;
                if (app.includes("tipg") || podName.includes("tipg"))
                  deployedServices.tipg = true;
                if (app.includes("matomo") || podName.includes("matomo"))
                  deployedServices.matomo = true;
                if (
                  app.includes("workspace-ui") ||
                  podName.includes("workspace-ui")
                )
                  deployedServices.fileBrowser = true;
              }
            }
            deployedServices.eoapi =
              deployedServices.stac ||
              deployedServices.titiler ||
              deployedServices.tipg;
          } catch (e) {
            // ignore k8s pod list error
          }
        }

        const reportResult = await generateAnalyticsQuarterlyReport({
          namespace,
          quarter,
          summary,
          items: records,
          trends,
          deployedServices,
        });

        const safeQuarter = (reportResult.metadata?.quarter || "quarter")
          .replace(/\s+/g, "-")
          .toLowerCase();

        if (format === "html") {
          res.setHeader("Content-Type", "text/html; charset=utf-8");
          if (download) {
            res.setHeader(
              "Content-Disposition",
              `attachment; filename="analytics-report-${safeQuarter}.html"`,
            );
          }
          return res.send(reportResult.html);
        }

        if (download || format === "markdown") {
          res.setHeader("Content-Type", "text/markdown; charset=utf-8");
          if (download) {
            res.setHeader(
              "Content-Disposition",
              `attachment; filename="analytics-report-${safeQuarter}.md"`,
            );
          }
          return res.send(reportResult.markdown);
        }

        res.json(reportResult);
      } catch (err) {
        console.error(
          "[TELEMETRY] Failed to generate analytics quarterly report:",
          err.message,
        );
        res.status(500).json({
          error:
            "Failed to generate analytics quarterly report: " + err.message,
        });
      }
    },
  );

  /**
   * POST /api/telemetry/archiver/trigger
   * Manually triggers the Parquet archiver & backfill.
   */
  router.post(
    "/archiver/trigger",
    requiresDashboardSubgroup,
    async (req, res) => {
      try {
        const backfillDays = parseInt(
          req.body?.backfillDays || process.env.TELEMETRY_BACKFILL_DAYS || "30",
          10,
        );
        const result = await archiveTelemetry({
          backfillDays,
          k8sContext: { coreV1Api, customObjectsApi },
          force: req.body?.force === true,
        });
        res.json(result);
      } catch (err) {
        console.error("[TELEMETRY] Archiver trigger error:", err.message);
        res
          .status(500)
          .json({ error: "Failed to trigger archiver: " + err.message });
      }
    },
  );

  /**
   * POST /api/telemetry/cold-storage/clear
   * Deletes all cold Parquet telemetry in S3 and optionally triggers clean re-archiving.
   */
  router.post(
    "/cold-storage/clear",
    requiresDashboardSubgroup,
    async (req, res) => {
      try {
        analyticsResponseCache.clear();
        operationsResponseCache.clear();
        if (typeof eoapiPlugin.clearStacStatsCache === "function") {
          eoapiPlugin.clearStacStatsCache();
        }

        const type = req.body?.type || "all";
        const rearchive = req.body?.rearchive !== false;
        const backfillDays = parseInt(
          req.body?.backfillDays || process.env.TELEMETRY_BACKFILL_DAYS || "30",
          10,
        );
        const namespace =
          req.body?.namespace ||
          req.query?.namespace ||
          process.env.ARGO_NAMESPACE ||
          "default";

        const result = await deleteHistoricTelemetry({
          type,
          rearchive,
          backfillDays,
          namespace,
          k8sContext: { coreV1Api, customObjectsApi },
        });
        res.json(result);
      } catch (err) {
        console.error("[TELEMETRY] Failed to clear cold storage:", err.message);
        res
          .status(500)
          .json({ error: "Failed to clear cold storage: " + err.message });
      }
    },
  );

  /**
   * GET /api/telemetry/operations/report
   * Generates a quarterly operations and reliability report in Markdown.
   */
  router.get(
    "/operations/report",
    requiresOperations,
    requiresOperationsSubgroup,
    async (req, res) => {
      try {
        const namespace =
          req.query.namespace || process.env.ARGO_NAMESPACE || "default";
        const quarter = req.query.quarter || null;
        const format = req.query.format || "json";
        const download = req.query.download === "true";

        const records = await extractOperationsMetrics(namespace, {
          coreV1Api,
          customObjectsApi,
        });
        const certificates = await extractCertificateHealth(namespace, {
          coreV1Api,
          customObjectsApi,
          networkingV1Api: ctx.networkingV1Api || null,
        });
        const trends = await getOperationsTrends(namespace, "90d", records);

        const activeFailing = records.filter((r) => r.is_failing);
        const crashLooping = records.filter((r) => r.is_crashloop);

        const summary = {
          totalPods: records.length,
          runningPods: records.filter((r) => r.status === "Running").length,
          failingPods: activeFailing.length,
          crashLoopingPods: crashLooping.length,
          totalRestarts: records.reduce(
            (acc, r) => acc + (r.restart_count || 0),
            0,
          ),
          totalErrors:
            records.reduce((acc, r) => acc + (r.error_count || 0), 0) ||
            activeFailing.length,
          vulnerabilities: {
            critical: records.reduce(
              (acc, r) => acc + (r.vulnerabilities_critical || 0),
              0,
            ),
            high: records.reduce(
              (acc, r) => acc + (r.vulnerabilities_high || 0),
              0,
            ),
            medium: records.reduce(
              (acc, r) => acc + (r.vulnerabilities_medium || 0),
              0,
            ),
            low: records.reduce(
              (acc, r) => acc + (r.vulnerabilities_low || 0),
              0,
            ),
          },
          cpuUsageCores: records.reduce(
            (acc, r) => acc + (r.cpu_usage_cores || 0),
            0,
          ),
          memoryUsageBytes: records.reduce(
            (acc, r) => acc + (r.memory_usage_bytes || 0),
            0,
          ),
        };

        const workflows = await fetchWorkflowsData(customObjectsApi, namespace);

        const reportResult = await generateQuarterlyReport({
          namespace,
          quarter,
          summary,
          items: records,
          certificates,
          resourceSpikes: [],
          trends,
          workflows,
        });

        const safeQuarter = (reportResult.metadata?.quarter || "quarter")
          .replace(/\s+/g, "-")
          .toLowerCase();

        if (format === "html") {
          res.setHeader("Content-Type", "text/html; charset=utf-8");
          if (download) {
            res.setHeader(
              "Content-Disposition",
              `attachment; filename="operations-report-${safeQuarter}.html"`,
            );
          }
          return res.send(reportResult.html);
        }

        if (download || format === "markdown") {
          res.setHeader("Content-Type", "text/markdown; charset=utf-8");
          if (download) {
            res.setHeader(
              "Content-Disposition",
              `attachment; filename="operations-report-${safeQuarter}.md"`,
            );
          }
          return res.send(reportResult.markdown);
        }

        res.json(reportResult);
      } catch (err) {
        console.error(
          "[TELEMETRY] Failed to generate quarterly report:",
          err.message,
        );
        res.status(500).json({
          error: "Failed to generate quarterly report: " + err.message,
        });
      }
    },
  );

  return router;
}

module.exports = {
  createTelemetryRouter,
};
