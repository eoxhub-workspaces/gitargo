const { queryLokiLogs } = require('../lokiService');

/**
 * Plugin to track S3 Bucket File Browser usage (workspace-ui):
 * Extracts public presigned file share events from container logs:
 * Example log line: "2026/12/02 10:04:05 presigning (bucket: 'hub-test-ws1-xbucket', key: 'public/README.txt')"
 */
const workspaceUiPlugin = {
  name: 'workspace-ui',
  appTypes: ['workspace-ui'],

  /**
   * Extracts file browser presigning metrics from Loki log streams.
   */
  async extractMetrics(namespace, options = {}) {
    const targetNamespace = namespace || process.env.ARGO_NAMESPACE || 'default';
    const records = [];

    let startMs;
    let endMs;
    let targetMs;

    if (options.time) {
      // options.time can be seconds or ms
      const epochMs = options.time > 1e11 ? options.time : options.time * 1000;
      targetMs = epochMs;
      const targetDate = new Date(epochMs);
      const isToday = targetDate.toISOString().slice(0, 10) === new Date().toISOString().slice(0, 10);

      if (isToday) {
        startMs = new Date(Date.UTC(targetDate.getUTCFullYear(), targetDate.getUTCMonth(), targetDate.getUTCDate(), 0, 0, 0, 0)).getTime();
        endMs = Date.now() + 60000;
      } else {
        startMs = new Date(Date.UTC(targetDate.getUTCFullYear(), targetDate.getUTCMonth(), targetDate.getUTCDate(), 0, 0, 0, 0)).getTime();
        endMs = new Date(Date.UTC(targetDate.getUTCFullYear(), targetDate.getUTCMonth(), targetDate.getUTCDate(), 23, 59, 59, 999)).getTime();
      }
    } else {
      const now = new Date();
      targetMs = now.getTime();
      startMs = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate(), 0, 0, 0, 0)).getTime();
      endMs = now.getTime() + 60000;
    }

    const timestampIso = new Date(targetMs).toISOString();

    try {
      // 1. Literal line filter |= "presigning" on pod
      let data = await queryLokiLogs(
        `{namespace="${targetNamespace}", pod=~".*workspace-ui.*"} |= "presigning"`,
        startMs,
        endMs,
        5000,
        5000
      );

      // 2. Fallback: literal line filter on container="workspace-ui"
      if (!data?.result || data.result.length === 0) {
        data = await queryLokiLogs(
          `{namespace="${targetNamespace}", container="workspace-ui"} |= "presigning"`,
          startMs,
          endMs,
          5000,
          5000
        );
      }

      // 3. Fallback: broad pod stream query without filter (parse all lines in memory)
      if (!data?.result || data.result.length === 0) {
        data = await queryLokiLogs(
          `{namespace="${targetNamespace}", pod=~".*workspace-ui.*"}`,
          startMs,
          endMs,
          5000,
          5000
        );
      }

      // 4. Fallback: namespace broad match with literal filter
      if (!data?.result || data.result.length === 0) {
        data = await queryLokiLogs(
          `{namespace="${targetNamespace}"} |= "presigning"`,
          startMs,
          endMs,
          5000,
          5000
        );
      }

      if (data?.result && Array.isArray(data.result)) {
        const fileCounts = {};
        const fileBuckets = {};

        // Matches: presigning (bucket: 'hub-test-ws1-xbucket', key: 'public/README.txt')
        const presignRegex = /presigning\s*\(bucket:\s*['"]?([^'",\s]+)['"]?,\s*key:\s*['"]?([^'",\)]+)['"]?\)/i;

        for (const stream of data.result) {
          if (Array.isArray(stream.values)) {
            for (const [, line] of stream.values) {
              if (typeof line !== 'string') continue;
              if (!line.toLowerCase().includes('presigning')) continue;

              const match = line.match(presignRegex);
              if (match) {
                const bucket = match[1];
                const key = match[2];
                if (key) {
                  fileCounts[key] = (fileCounts[key] || 0) + 1;
                  fileBuckets[key] = bucket || fileBuckets[key] || '';
                }
              }
            }
          }
        }

        for (const [key, count] of Object.entries(fileCounts)) {
          const bucket = fileBuckets[key] || '';
          const filename = key.split('/').pop() || key;
          records.push({
            timestamp: targetMs,
            timestamp_iso: timestampIso,
            namespace: targetNamespace,
            app_type: 'workspace-ui',
            endpoint: `/${key}`,
            method: 'GET',
            status_code: 200,
            request_count: count,
            event_category: 'public_file_share',
            event_action: 'presign',
            event_name: key,
            details_json: JSON.stringify({
              bucket,
              key,
              filename
            })
          });
        }
      }
    } catch (err) {
      console.warn('[WORKSPACE-UI PLUGIN] Could not extract presigning logs from Loki:', err.message);
    }

    return records;
  }
};

module.exports = workspaceUiPlugin;
