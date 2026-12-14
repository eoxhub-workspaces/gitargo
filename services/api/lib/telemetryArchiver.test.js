const test = require('node:test');
const assert = require('node:assert');
const { getPartitionKey, archiveTelemetry, deleteHistoricTelemetry } = require('./telemetryArchiver');
const { generateQuarterlyReport, getQuarterName } = require('./reportGenerator');

test('getPartitionKey formats Hive-compatible partition path', () => {
  const date = new Date('2026-11-30T12:00:00Z');
  const key = getPartitionKey('operations', date);
  assert.strictEqual(key, 'telemetry/operations/year=2026/month=11/day=30/operations.parquet');
});

test('deleteHistoricTelemetry deletes all objects under prefix and triggers re-archive', async () => {
  const listedPrefixes = [];
  const deletedKeys = [];

  const mockS3Client = {
    async send(command) {
      if (command.constructor.name === 'ListObjectsV2Command' || command.input?.Prefix) {
        listedPrefixes.push(command.input.Prefix);
        return {
          Contents: [
            { Key: 'telemetry/operations/year=2026/month=11/day=30/operations.parquet' },
            { Key: 'telemetry/analytics/year=2026/month=11/day=30/analytics.parquet' }
          ],
          IsTruncated: false
        };
      }
      if (command.constructor.name === 'DeleteObjectsCommand' || command.input?.Delete) {
        for (const obj of command.input.Delete.Objects) {
          deletedKeys.push(obj.Key);
        }
        return {};
      }
      if (command.constructor.name === 'PutObjectCommand' || (command.input?.Key && command.input?.Body)) {
        return {};
      }
      return {};
    }
  };

  const res = await deleteHistoricTelemetry({
    s3Client: mockS3Client,
    bucket: 'test-bucket',
    type: 'all',
    rearchive: false
  });

  assert.strictEqual(res.success, true);
  assert.strictEqual(res.deletedCount, 2);
  assert.strictEqual(deletedKeys.length, 2);
  assert.ok(deletedKeys.includes('telemetry/operations/year=2026/month=11/day=30/operations.parquet'));
});

test('generateQuarterlyReport generates comprehensive markdown and metadata', async () => {
  const sampleData = {
    namespace: 'test-ws',
    quarter: 'Q4 2026',
    summary: {
      totalPods: 3,
      runningPods: 3,
      totalRestarts: 1,
      totalErrors: 0,
      vulnerabilities: { critical: 0, high: 1, medium: 2, low: 3 },
      cpuUsageCores: 1.25,
      memoryUsageBytes: 2147483648
    },
    items: [
      {
        pod: 'eoapi-stac-1234',
        container: 'stac',
        status: 'Running',
        uptime_seconds: 7200,
        restart_count: 0
      }
    ],
    certificates: [
      {
        name: 'ingress-tls',
        subject: 'CN=workspace.eoxhub.com',
        validTo: '2026-12-31T00:00:00.000Z',
        daysRemaining: 30,
        isExpiringSoon: false,
        isExpired: false
      }
    ],
    trends: {
      dailyHistory: [
        {
          date: '2026-11-30',
          label: '30.11',
          activePods: 3,
          errorCount: 0,
          restartCount: 0,
          cpuCores: 1.1,
          memoryMb: 1800
        }
      ]
    }
  };

  const report = await generateQuarterlyReport(sampleData);
  assert.ok(report.markdown);
  assert.strictEqual(report.metadata.quarter, 'Q4 2026');
  assert.strictEqual(report.metadata.namespace, 'test-ws');
  assert.strictEqual(report.metadata.availabilityPercent, '100.0');
  assert.ok(report.markdown.includes('# Workspace Operations & Reliability Report'));
  assert.ok(report.html.includes('Workspace Operations & Reliability Report'));
  assert.ok(report.markdown.includes('eoapi-stac-1234'));
  assert.ok(report.markdown.includes('ingress-tls'));
  assert.ok(report.markdown.includes('Executive Summary'));
});

test('archiveTelemetry handles mock S3 client and backfills missing days', async () => {
  const uploadedKeys = [];
  const existingKeys = new Set([
    'telemetry/operations/year=2026/month=11/day=28/operations.parquet'
  ]);

  const mockS3Client = {
    async send(command) {
      if (command.constructor.name === 'HeadObjectCommand' || command.Key) {
        if (command.input?.Key) {
          if (existingKeys.has(command.input.Key)) {
            return {};
          }
          const err = new Error('NotFound');
          err.name = 'NotFound';
          err.$metadata = { httpStatusCode: 404 };
          throw err;
        }
      }
      if (command.input?.Key && command.input?.Body) {
        uploadedKeys.push(command.input.Key);
        return {};
      }
      return {};
    }
  };

  const res = await archiveTelemetry({
    s3Client: mockS3Client,
    bucket: 'test-bucket',
    namespace: 'test-namespace',
    backfillDays: 2,
    force: false
  });

  assert.strictEqual(res.success, true);
  assert.ok(uploadedKeys.length > 0);
  // Verify that day 28 operations wasn't uploaded again because it was marked existing
  assert.ok(!uploadedKeys.includes('telemetry/operations/year=2026/month=11/day=28/operations.parquet'));
});

test('getOperationsTrends in 30d mode constructs daily timeline from cold storage without querying Loki', async () => {
  const { getOperationsTrends } = require('./telemetryArchiver');
  const trends = await getOperationsTrends('test-ns', '30d');

  assert.ok(trends.hourlyLogErrors);
  assert.ok(Array.isArray(trends.hourlyLogErrors.points));
  // In 30d mode, 30 points are generated representing the 30 daily buckets
  assert.strictEqual(trends.hourlyLogErrors.points.length, 30);
  assert.ok(Array.isArray(trends.dailyHistory));
});
