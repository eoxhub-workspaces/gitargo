const express = require('express');
const { extractOperationsMetrics, extractCertificateHealth } = require('../lib/extractors/operationsExtractor');
const { extractAnalyticsMetrics } = require('../lib/extractors/analyticsExtractor');
const {
  archiveTelemetry,
  deleteHistoricTelemetry,
  getTelemetryS3Client,
  getTelemetryBucket,
  getOperationsTrends,
  getAnalyticsTrends
} = require('../lib/telemetryArchiver');
const { generateQuarterlyReport, generateAnalyticsQuarterlyReport } = require('../lib/reportGenerator');
const eoapiPlugin = require('../lib/plugins/eoapiPlugin');

const analyticsResponseCache = new Map();
const operationsResponseCache = new Map();
const ROUTE_CACHE_TTL_MS = 60000; // 60 seconds

function createTelemetryRouter(ctx = {}) {
  const router = express.Router();
  const { coreV1Api, customObjectsApi } = ctx;

  /**
   * GET /api/telemetry/operations
   * Returns operational telemetry (pod status, uptimes, errors, resources, vulnerabilities).
   */
  router.get('/operations', async (req, res) => {
    try {
      const namespace = req.query.namespace || process.env.ARGO_NAMESPACE || 'default';
      const timeRange = req.query.range || req.query.timeRange || '24h';
      const cacheKey = `${namespace}:${timeRange}`;
      const now = Date.now();
      const cached = operationsResponseCache.get(cacheKey);

      if (cached && now - cached.timestamp < ROUTE_CACHE_TTL_MS) {
        return res.json(cached.data);
      }

      const records = await extractOperationsMetrics(namespace, {
        coreV1Api,
        customObjectsApi
      });

      const certificates = await extractCertificateHealth(namespace, { coreV1Api });

      const s3Client = getTelemetryS3Client();
      const bucket = getTelemetryBucket();
      const trends = await getOperationsTrends(namespace, timeRange, records);

      const activeFailing = records.filter(r => r.is_failing);
      const crashLooping = records.filter(r => r.is_crashloop);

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
      const baselineCpu = validDays > 0 ? (totalHistCpu / validDays) : 0;
      const baselineMem = validDays > 0 ? (totalHistMem / validDays) : 0;

      const currentTotalCpu = records.reduce((acc, r) => acc + (r.cpu_usage_cores || 0), 0);
      const currentTotalMemMb = Math.round(records.reduce((acc, r) => acc + (r.memory_usage_bytes || 0), 0) / (1024 * 1024));

      const cpuSpikeRatio = baselineCpu > 0 ? (currentTotalCpu / baselineCpu) : 1;
      const memSpikeRatio = baselineMem > 0 ? (currentTotalMemMb / baselineMem) : 1;

      const resourceSpikes = [];
      if (baselineCpu > 0 && cpuSpikeRatio >= 1.5 && currentTotalCpu > 0.5) {
        resourceSpikes.push({
          resource: 'CPU',
          current: Number(currentTotalCpu.toFixed(2)),
          baseline: Number(baselineCpu.toFixed(2)),
          ratio: Number(cpuSpikeRatio.toFixed(1)),
          message: `CPU usage has spiked by ${(cpuSpikeRatio * 100 - 100).toFixed(0)}% compared to past daily average.`
        });
      }
      if (baselineMem > 0 && memSpikeRatio >= 1.5 && currentTotalMemMb > 256) {
        resourceSpikes.push({
          resource: 'Memory',
          current: currentTotalMemMb,
          baseline: Math.round(baselineMem),
          ratio: Number(memSpikeRatio.toFixed(1)),
          message: `Memory usage has spiked by ${(memSpikeRatio * 100 - 100).toFixed(0)}% compared to past daily average.`
        });
      }

      // Compute aggregated summary for easy dashboard cards
      const summary = {
        totalPods: records.length,
        runningPods: records.filter(r => r.status === 'Running').length,
        failingPods: activeFailing.length,
        crashLoopingPods: crashLooping.length,
        totalRestarts: records.reduce((acc, r) => acc + (r.restart_count || 0), 0),
        totalErrors: activeFailing.length,
        vulnerabilities: {
          critical: records.reduce((acc, r) => acc + (r.vulnerabilities_critical || 0), 0),
          high: records.reduce((acc, r) => acc + (r.vulnerabilities_high || 0), 0),
          medium: records.reduce((acc, r) => acc + (r.vulnerabilities_medium || 0), 0),
          low: records.reduce((acc, r) => acc + (r.vulnerabilities_low || 0), 0)
        },
        cpuUsageCores: currentTotalCpu,
        memoryUsageBytes: records.reduce((acc, r) => acc + (r.memory_usage_bytes || 0), 0)
      };

      const responseData = {
        summary,
        items: records,
        certificates,
        resourceSpikes,
        trends,
        coldStorage: {
          enabled: Boolean(s3Client && bucket),
          bucket: bucket || null
        },
        timestamp: new Date().toISOString()
      };

      operationsResponseCache.set(cacheKey, { data: responseData, timestamp: now });
      res.json(responseData);
    } catch (err) {
      console.error('[TELEMETRY] Failed to fetch operations metrics:', err.message);
      res.status(500).json({ error: 'Failed to fetch operations telemetry: ' + err.message });
    }
  });

  /**
   * GET /api/telemetry/analytics
   * Returns workspace application analytics (eoAPI STAC, TiTiler, TiPg, Matomo).
   */
  router.get('/analytics', async (req, res) => {
    try {
      const namespace = req.query.namespace || process.env.ARGO_NAMESPACE || 'default';
      const timeRange = req.query.range || req.query.timeRange || '24h';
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
        getAnalyticsTrends(namespace, timeRange)
      ]);

      // Group metrics by application type
      const byAppType = {};
      let totalRequests = 0;

      for (const r of records) {
        if (!byAppType[r.app_type]) {
          byAppType[r.app_type] = {
            app_type: r.app_type,
            total_requests: 0,
            endpoints: {}
          };
        }
        byAppType[r.app_type].total_requests += r.request_count || 0;
        totalRequests += r.request_count || 0;

        const ep = r.endpoint || '/';
        byAppType[r.app_type].endpoints[ep] = (byAppType[r.app_type].endpoints[ep] || 0) + (r.request_count || 0);
      }

      // Check deployed service status in the namespace via Kubernetes API
      const deployedServices = {
        stac: false,
        titiler: false,
        tipg: false,
        matomo: false,
        workspaceUi: false,
        eoapi: false
      };

      if (coreV1Api && typeof coreV1Api.listNamespacedPod === 'function') {
        try {
          let podsRes = null;
          try {
            podsRes = await coreV1Api.listNamespacedPod({ namespace });
          } catch (err1) {
            podsRes = await coreV1Api.listNamespacedPod(namespace);
          }
          const podItems = podsRes?.body?.items || podsRes?.items || [];
          for (const p of podItems) {
            const name = (p.metadata?.name || '').toLowerCase();
            const labels = p.metadata?.labels || {};
            const labelStr = JSON.stringify(labels).toLowerCase();
            const phase = p.status?.phase;

            if (phase === 'Running' || phase === 'Pending') {
              if (name.includes('stac') || labelStr.includes('stac')) deployedServices.stac = true;
              if (name.includes('titiler') || name.includes('raster') || labelStr.includes('titiler') || labelStr.includes('raster')) deployedServices.titiler = true;
              if (name.includes('tipg') || name.includes('vector') || labelStr.includes('tipg') || labelStr.includes('vector')) deployedServices.tipg = true;
              if (name.includes('matomo') || labelStr.includes('matomo')) deployedServices.matomo = true;
              if (name.includes('workspace-ui') || labelStr.includes('workspace-ui')) deployedServices.workspaceUi = true;

              // If pod is named eoapi- but not specifically titiler or tipg, mark stac
              if (name.includes('eoapi') && !name.includes('titiler') && !name.includes('raster') && !name.includes('tipg') && !name.includes('vector')) {
                deployedServices.stac = true;
              }
            }
          }
          deployedServices.eoapi = Boolean(deployedServices.stac || deployedServices.titiler || deployedServices.tipg);
        } catch (e) {
          console.warn('[TELEMETRY] Failed to inspect pod deployment status in namespace:', namespace, e.message);
        }
      }

      const responseData = {
        summary: {
          totalRequests,
          activeApps: Object.keys(byAppType).length,
          byAppType
        },
        items: records,
        deployedServices,
        trends,
        coldStorage: {
          enabled: Boolean(s3Client && bucket),
          bucket: bucket || null
        },
        timestamp: new Date().toISOString()
      };

      analyticsResponseCache.set(cacheKey, { data: responseData, timestamp: now });
      res.json(responseData);
    } catch (err) {
      console.error('[TELEMETRY] Failed to fetch analytics metrics:', err.message);
      res.status(500).json({ error: 'Failed to fetch analytics telemetry: ' + err.message });
    }
  });

  /**
   * GET /api/telemetry/analytics/report
   * Generates a quarterly analytics and service usage report in Markdown.
   */
  router.get('/analytics/report', async (req, res) => {
    try {
      const namespace = req.query.namespace || process.env.ARGO_NAMESPACE || 'default';
      const quarter = req.query.quarter || null;
      const format = req.query.format || 'json';
      const download = req.query.download === 'true';

      const records = await extractAnalyticsMetrics(namespace, {
        coreV1Api,
        customObjectsApi
      });
      const trends = await getAnalyticsTrends(namespace, '90d', records);

      const byAppType = {};
      let totalRequests = 0;
      for (const r of records) {
        if (!byAppType[r.app_type]) {
          byAppType[r.app_type] = {
            app_type: r.app_type,
            total_requests: 0,
            endpoints: {}
          };
        }
        byAppType[r.app_type].total_requests += r.request_count || 0;
        totalRequests += r.request_count || 0;
      }

      const summary = {
        totalRequests,
        activeApps: Object.keys(byAppType).length,
        byAppType
      };

      const reportResult = await generateAnalyticsQuarterlyReport({
        namespace,
        quarter,
        summary,
        items: records,
        trends
      });

      if (download || format === 'markdown') {
        const safeQuarter = (reportResult.metadata?.quarter || 'quarter').replace(/\s+/g, '-').toLowerCase();
        res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
        if (download) {
          res.setHeader('Content-Disposition', `attachment; filename="analytics-report-${safeQuarter}.md"`);
        }
        return res.send(reportResult.markdown);
      }

      res.json(reportResult);
    } catch (err) {
      console.error('[TELEMETRY] Failed to generate analytics quarterly report:', err.message);
      res.status(500).json({ error: 'Failed to generate analytics quarterly report: ' + err.message });
    }
  });

  /**
   * POST /api/telemetry/archiver/trigger
   * Manually triggers the Parquet archiver & backfill.
   */
  router.post('/archiver/trigger', async (req, res) => {
    try {
      const backfillDays = parseInt(req.body?.backfillDays || process.env.TELEMETRY_BACKFILL_DAYS || '30', 10);
      const result = await archiveTelemetry({
        backfillDays,
        k8sContext: { coreV1Api, customObjectsApi },
        force: req.body?.force === true
      });
      res.json(result);
    } catch (err) {
      console.error('[TELEMETRY] Archiver trigger error:', err.message);
      res.status(500).json({ error: 'Failed to trigger archiver: ' + err.message });
    }
  });

  /**
   * POST /api/telemetry/cold-storage/clear
   * Deletes all cold Parquet telemetry in S3 and optionally triggers clean re-archiving.
   */
  router.post('/cold-storage/clear', async (req, res) => {
    try {
      analyticsResponseCache.clear();
      operationsResponseCache.clear();
      if (typeof eoapiPlugin.clearStacStatsCache === 'function') {
        eoapiPlugin.clearStacStatsCache();
      }

      const type = req.body?.type || 'all';
      const rearchive = req.body?.rearchive !== false;
      const backfillDays = parseInt(req.body?.backfillDays || process.env.TELEMETRY_BACKFILL_DAYS || '30', 10);
      const namespace = req.body?.namespace || req.query?.namespace || process.env.ARGO_NAMESPACE || 'default';

      const result = await deleteHistoricTelemetry({
        type,
        rearchive,
        backfillDays,
        namespace,
        k8sContext: { coreV1Api, customObjectsApi }
      });
      res.json(result);
    } catch (err) {
      console.error('[TELEMETRY] Failed to clear cold storage:', err.message);
      res.status(500).json({ error: 'Failed to clear cold storage: ' + err.message });
    }
  });

  /**
   * GET /api/telemetry/operations/report
   * Generates a quarterly operations and reliability report in Markdown.
   */
  router.get('/operations/report', async (req, res) => {
    try {
      const namespace = req.query.namespace || process.env.ARGO_NAMESPACE || 'default';
      const quarter = req.query.quarter || null;
      const format = req.query.format || 'json';
      const download = req.query.download === 'true';

      const records = await extractOperationsMetrics(namespace, {
        coreV1Api,
        customObjectsApi
      });
      const certificates = await extractCertificateHealth(namespace, { coreV1Api });
      const trends = await getOperationsTrends(namespace, '90d');

      const activeFailing = records.filter(r => r.is_failing);
      const crashLooping = records.filter(r => r.is_crashloop);

      const summary = {
        totalPods: records.length,
        runningPods: records.filter(r => r.status === 'Running').length,
        failingPods: activeFailing.length,
        crashLoopingPods: crashLooping.length,
        totalRestarts: records.reduce((acc, r) => acc + (r.restart_count || 0), 0),
        totalErrors: activeFailing.length,
        vulnerabilities: {
          critical: records.reduce((acc, r) => acc + (r.vulnerabilities_critical || 0), 0),
          high: records.reduce((acc, r) => acc + (r.vulnerabilities_high || 0), 0),
          medium: records.reduce((acc, r) => acc + (r.vulnerabilities_medium || 0), 0),
          low: records.reduce((acc, r) => acc + (r.vulnerabilities_low || 0), 0)
        },
        cpuUsageCores: records.reduce((acc, r) => acc + (r.cpu_usage_cores || 0), 0),
        memoryUsageBytes: records.reduce((acc, r) => acc + (r.memory_usage_bytes || 0), 0)
      };

      const reportResult = await generateQuarterlyReport({
        namespace,
        quarter,
        summary,
        items: records,
        certificates,
        resourceSpikes: [],
        trends
      });

      if (download || format === 'markdown') {
        const safeQuarter = (reportResult.metadata?.quarter || 'quarter').replace(/\s+/g, '-').toLowerCase();
        res.setHeader('Content-Type', 'text/markdown; charset=utf-8');
        if (download) {
          res.setHeader('Content-Disposition', `attachment; filename="operations-report-${safeQuarter}.md"`);
        }
        return res.send(reportResult.markdown);
      }

      res.json(reportResult);
    } catch (err) {
      console.error('[TELEMETRY] Failed to generate quarterly report:', err.message);
      res.status(500).json({ error: 'Failed to generate quarterly report: ' + err.message });
    }
  });

  return router;
}

module.exports = {
  createTelemetryRouter
};
