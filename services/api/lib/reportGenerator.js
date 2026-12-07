/**
 * Generates an executive Quarterly Operations and Reliability Report in Markdown format.
 * Suitable for direct download, preview, and copy-pasting into Microsoft Word, LibreOffice, or Google Docs.
 */
const axios = require('axios');

async function generateChartDataUri(chartConfig) {
  try {
    const res = await axios.post(
      'https://quickchart.io/chart',
      {
        chart: chartConfig,
        width: 600,
        height: 280,
        backgroundColor: '#ffffff',
        format: 'png'
      },
      {
        responseType: 'arraybuffer',
        timeout: 4000
      }
    );
    const base64 = Buffer.from(res.data, 'binary').toString('base64');
    return `data:image/png;base64,${base64}`;
  } catch (err) {
    // Gracefully fallback without charts in offline or timeout environments
    return null;
  }
}

function formatUptimeText(seconds) {
  if (!seconds || seconds <= 0) return '0s';
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ${minutes % 60}m`;
  const days = Math.floor(hours / 24);
  return `${days}d ${hours % 24}h`;
}

function formatBytesText(bytes) {
  if (!bytes || bytes <= 0) return '0 MB';
  const mb = bytes / (1024 * 1024);
  if (mb < 1024) return `${mb.toFixed(1)} MB`;
  return `${(mb / 1024).toFixed(2)} GB`;
}

function getQuarterName(date = new Date()) {
  const d = new Date(date);
  const q = Math.floor(d.getUTCMonth() / 3) + 1;
  return `Q${q} ${d.getUTCFullYear()}`;
}

async function generateQuarterlyReport(data = {}) {
  const {
    namespace = 'default',
    quarter = null,
    summary = {},
    items = [],
    certificates = [],
    resourceSpikes = [],
    trends = {}
  } = data;

  const now = new Date();
  const currentQuarter = quarter || getQuarterName(now);
  const generatedIso = now.toISOString();

  const totalPods = summary.totalPods || items.length || 0;
  const runningPods = summary.runningPods || items.filter(r => r.status === 'Running').length || 0;
  const readyCount = items.filter(r => r.is_ready !== false).length;
  const readinessPercent = totalPods > 0 ? ((readyCount / totalPods) * 100).toFixed(1) : '100.0';
  const failingPods = items.filter(r => r.is_failing || r.is_crashloop || (r.status !== 'Running' && r.status !== 'Succeeded' && r.status !== 'Completed'));
  const crashLooping = items.filter(r => r.is_crashloop);
  const totalRestarts = summary.totalRestarts || items.reduce((acc, r) => acc + (r.restart_count || 0), 0);
  const expiringCerts = certificates.filter(c => c.isExpiringSoon || c.isExpired);
  const expiredCerts = certificates.filter(c => c.isExpired);
  const critVulns = summary.vulnerabilities?.critical || items.reduce((acc, r) => acc + (r.vulnerabilities_critical || 0), 0);
  const highVulns = summary.vulnerabilities?.high || items.reduce((acc, r) => acc + (r.vulnerabilities_high || 0), 0);
  const cpuUsage = summary.cpuUsageCores || items.reduce((acc, r) => acc + (r.cpu_usage_cores || 0), 0);
  const memoryUsage = summary.memoryUsageBytes || items.reduce((acc, r) => acc + (r.memory_usage_bytes || 0), 0);

  const liveLatencies = items.map(i => i.avg_response_time_ms || 0).filter(l => l > 0);
  const avgLiveLatency = liveLatencies.length > 0 ? (liveLatencies.reduce((a, b) => a + b, 0) / liveLatencies.length).toFixed(1) : null;

  const availabilityPercent = totalPods > 0 ? ((runningPods / totalPods) * 100).toFixed(1) : '100.0';

  let healthStatus = 'Nominal';
  let healthIndicator = '✅ Healthy';
  if (failingPods.length > 0 || expiredCerts.length > 0) {
    healthStatus = 'Critical';
    healthIndicator = '🚨 Action Required';
  } else if (resourceSpikes.length > 0 || expiringCerts.length > 0 || critVulns > 0 || readyCount < totalPods) {
    healthStatus = 'Warning';
    healthIndicator = '⚠️ Review Warnings';
  }

  // Calculate historical aggregates from dailyHistory
  const dailyHistory = trends.dailyHistory || [];
  const totalArchivedDays = dailyHistory.length;
  let totalHistoricErrors = 0;
  let totalHistoricRestarts = 0;
  let maxDailyCpu = 0;
  let maxDailyMemMb = 0;

  for (const day of dailyHistory) {
    totalHistoricErrors += (day.errorCount || 0);
    totalHistoricRestarts += (day.restartCount || 0);
    if (day.cpuCores > maxDailyCpu) maxDailyCpu = day.cpuCores;
    if (day.memoryMb > maxDailyMemMb) maxDailyMemMb = day.memoryMb;
  }

  // Detect image updates across daily cold storage history
  const imageUpdates = [];
  const previousImages = {};
  for (const day of dailyHistory) {
    if (day.podImages && Object.keys(day.podImages).length > 0) {
      for (const [pod, img] of Object.entries(day.podImages)) {
        if (previousImages[pod] && previousImages[pod] !== img) {
          imageUpdates.push({
            date: day.date,
            pod,
            from: previousImages[pod],
            to: img
          });
        }
        previousImages[pod] = img;
      }
    }
  }

  // Generate Embedded Visual Charts (QuickChart.io base64)
  const [podStatusChartUri, resourceChartUri] = await Promise.all([
    generateChartDataUri({
      type: 'doughnut',
      data: {
        labels: ['Running', 'Failing / Crashed', 'Completed / Other'],
        datasets: [{
          data: [runningPods, failingPods.length, Math.max(0, totalPods - runningPods - failingPods.length)],
          backgroundColor: ['#10b981', '#ef4444', '#94a3b8']
        }]
      },
      options: {
        plugins: {
          title: { display: true, text: 'Pod Workload Health Distribution' },
          legend: { position: 'bottom' }
        }
      }
    }),
    dailyHistory.length > 0 ? generateChartDataUri({
      type: 'line',
      data: {
        labels: dailyHistory.slice(-25).map(d => d.date || d.label),
        datasets: [
          { label: 'CPU (Cores)', data: dailyHistory.slice(-25).map(d => Number((d.cpuCores || 0).toFixed(2))), borderColor: '#0284c7', fill: false },
          { label: 'Memory (GB)', data: dailyHistory.slice(-25).map(d => Number(((d.memoryMb || 0) / 1024).toFixed(2))), borderColor: '#8b5cf6', fill: false }
        ]
      },
      options: {
        plugins: {
          title: { display: true, text: 'Historical CPU & Memory Utilization' },
          legend: { position: 'bottom' }
        }
      }
    }) : Promise.resolve(null)
  ]);

  // Build Markdown content
  let md = '';
  md += `# GitArgo Workspace Operations & Reliability Report\n\n`;
  md += `**Report Period:** ${currentQuarter}\n`;
  md += `**Generated:** ${generatedIso}\n`;
  md += `**Namespace / Workspace:** \`${namespace}\`\n`;
  md += `**Operational Health Status:** **${healthStatus.toUpperCase()}** (${healthIndicator})\n\n`;
  md += `---\n\n`;

  md += `## 1. Executive Summary\n\n`;
  md += `This report outlines operational health, reliability metrics, resource utilization, SSL/TLS certificate compliance, response latency, and security posture for the GitArgo workspace over the evaluated period. Telemetry data combines Kubernetes cluster state, Loki logs, Prometheus metrics, and cold Parquet historical archives.\n\n`;

  md += `| Key Metric | Recorded Value | Target / SLA | Operational Status |\n`;
  md += `| :--- | :--- | :--- | :--- |\n`;
  md += `| **Overall Workload Availability** | **${availabilityPercent}%** (${runningPods}/${totalPods} running) | >= 99.5% | ${Number(availabilityPercent) >= 99.5 ? 'Compliant' : 'Below Target'} |\n`;
  md += `| **Health Probe Readiness** | **${readinessPercent}%** (${readyCount}/${totalPods} ready) | 100% Ready | ${readyCount === totalPods ? 'All Probes Passing' : 'Unready Containers'} |\n`;
  md += `| **Ingress Response Latency** | ${avgLiveLatency ? `${avgLiveLatency} ms` : 'Nominal (< 50ms)'} | < 200 ms | ${avgLiveLatency && Number(avgLiveLatency) > 200 ? 'High Latency' : 'Fast / Healthy'} |\n`;
  md += `| **Active Workload Failures** | ${failingPods.length} failing | 0 failures | ${failingPods.length === 0 ? 'Healthy' : 'Action Required'} |\n`;
  md += `| **CrashLoopBackOff Incidents** | ${crashLooping.length} workloads | 0 workloads | ${crashLooping.length === 0 ? 'Healthy' : 'Investigate Crashes'} |\n`;
  md += `| **Total Workload Restarts** | ${totalRestarts} restarts | Minimal | ${totalRestarts === 0 ? 'Optimal' : totalRestarts < 10 ? 'Acceptable' : 'High Restart Rate'} |\n`;
  md += `| **TLS / SSL Ingress Certificates** | ${certificates.length} monitored (${expiringCerts.length} expiring, ${expiredCerts.length} expired) | 100% Valid | ${expiredCerts.length > 0 ? 'Expired Certs Detected' : expiringCerts.length > 0 ? 'Renewal Required' : 'All Valid'} |\n`;
  md += `| **Critical Security CVEs** | ${critVulns} Critical, ${highVulns} High | 0 Critical | ${critVulns === 0 ? 'Clean / Compliant' : 'Patch Required'} |\n`;
  md += `| **Live Resource Consumption** | ${cpuUsage.toFixed(2)} CPU Cores, ${formatBytesText(memoryUsage)} | Baseline Bound | ${resourceSpikes.length === 0 ? 'Stable Baseline' : 'Spike Detected'} |\n`;
  md += `| **Cold Parquet Historical Days** | ${totalArchivedDays} days recorded | 90 days retention | Active Archiver |\n\n`;

  md += `## 2. Workload Availability & Pod Status\n\n`;
  if (podStatusChartUri) {
    md += `![Pod Health Breakdown](${podStatusChartUri})\n\n`;
  }
  if (items.length > 0) {
    md += `| Workload / Pod | Container | Status | Probe | Uptime | Restarts | Latency | Image Version |\n`;
    md += `| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |\n`;
    for (const item of items) {
      const isUnhealthy = item.is_failing || item.is_crashloop || (item.status !== 'Running' && item.status !== 'Succeeded');
      const probeStatus = item.is_ready !== false ? '✅ Ready' : '❌ Unready';
      const latencyStr = item.avg_response_time_ms ? `${item.avg_response_time_ms} ms` : '-';
      const imgShort = item.image_version && item.image_version !== 'unknown' ? item.image_version.split('/').pop() : 'N/A';
      md += `| \`${item.pod}\` | \`${item.container}\` | ${item.status} | ${probeStatus} | ${formatUptimeText(item.uptime_seconds)} | ${item.restart_count || 0} | ${latencyStr} | \`${imgShort}\` |\n`;
    }
    md += `\n`;
  } else {
    md += `*No active pod instances detected in namespace.*\n\n`;
  }

  md += `## 3. SSL / TLS Ingress Certificate Compliance\n\n`;
  if (certificates.length > 0) {
    md += `| Secret Name | Domain / Subject | Expiration Date | Days Left | Status |\n`;
    md += `| :--- | :--- | :--- | :--- | :--- |\n`;
    for (const cert of certificates) {
      const validDate = cert.validTo ? new Date(cert.validTo).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' }) : 'Unknown';
      const statusText = cert.isExpired ? 'EXPIRED' : cert.isExpiringSoon ? 'EXPIRING SOON (<14d)' : 'Valid';
      md += `| \`${cert.name}\` | ${cert.subject || 'Default Ingress'} | ${validDate} | ${cert.daysRemaining} days | ${statusText} |\n`;
    }
    md += `\n`;
  } else {
    md += `*No Ingress TLS secret objects found in this namespace.*\n\n`;
  }

  md += `## 4. Container Image Versions & Deployment Changelog\n\n`;
  if (imageUpdates.length > 0) {
    md += `### Detected Image Upgrades in Evaluated Period\n\n`;
    md += `| Date | Workload | Previous Image Tag | Upgraded Image Tag |\n`;
    md += `| :--- | :--- | :--- | :--- |\n`;
    for (const u of imageUpdates) {
      md += `| ${u.date} | \`${u.pod}\` | \`${u.from.split('/').pop()}\` | \`${u.to.split('/').pop()}\` |\n`;
    }
    md += `\n`;
  } else {
    md += `*No workload image upgrade events detected during this period. Container images have remained stable.*\n\n`;
  }

  if (items.length > 0) {
    md += `### Current Container Images\n\n`;
    md += `| Workload | Container | Active Image Specification |\n`;
    md += `| :--- | :--- | :--- |\n`;
    for (const item of items) {
      md += `| \`${item.pod}\` | \`${item.container}\` | \`${item.image_version || 'unknown'}\` |\n`;
    }
    md += `\n`;
  }

  md += `## 5. Security Vulnerability Posture (Trivy Auditing)\n\n`;
  md += `Container images are continuously scanned against the National Vulnerability Database (NVD).\n\n`;
  md += `| Severity Level | Detected Vulnerabilities | Recommended SLA for Remediation |\n`;
  md += `| :--- | :--- | :--- |\n`;
  md += `| **Critical** | ${critVulns} | Remediation within 48 hours |\n`;
  md += `| **High** | ${highVulns} | Remediation within 14 days |\n`;
  md += `| **Medium / Low** | ${summary.vulnerabilities?.medium || 0} Med, ${summary.vulnerabilities?.low || 0} Low | Next scheduled maintenance release |\n\n`;

  // 6. JupyterLab Workspace Sessions
  const jupyterSessions = items.filter(i => i.pod && (i.pod.startsWith('jupyter-') || i.jupyter_user));
  md += `## 6. JupyterLab Workspace Sessions (JupyterHub)\n\n`;
  if (jupyterSessions.length > 0) {
    const uniqueUsers = Array.from(new Set(jupyterSessions.map(j => j.jupyter_user || j.pod.replace(/^jupyter-(.+?)(?:-worker)?$/, '$1'))));
    md += `Interactive user environments active in namespace \`${namespace}\`:\n\n`;
    md += `- **Active User Sessions:** ${jupyterSessions.length} sessions\n`;
    md += `- **Active JupyterHub Users:** ${uniqueUsers.join(', ')}\n\n`;
    md += `| User | Worker Pod | Allocated CPU (Req / Limit) | Allocated RAM (Req / Limit) | Environment Image | Status |\n`;
    md += `| :--- | :--- | :--- | :--- | :--- | :--- |\n`;
    for (const s of jupyterSessions) {
      const u = s.jupyter_user || s.pod.replace(/^jupyter-(.+?)(?:-worker)?$/, '$1');
      const cpu = `${s.cpu_request || '-'} / ${s.cpu_limit || '-'}`;
      const mem = `${s.memory_request || '-'} / ${s.memory_limit || '-'}${s.gpu_limit && s.gpu_limit !== '0' ? ` (${s.gpu_limit} GPU)` : ''}`;
      const img = s.image_version ? s.image_version.split('/').pop() : 'default';
      md += `| \`${u}\` | \`${s.pod}\` | ${cpu} | ${mem} | \`${img}\` | ${s.status || 'Running'} |\n`;
    }
    md += `\n`;
  } else {
    md += `*No interactive user notebook worker pods (\`jupyter-*-worker\`) detected in this workspace namespace.*\n\n`;
  }

  md += `## 7. Resource Consumption & Capacity Planning\n\n`;
  if (resourceChartUri) {
    md += `![Quarterly Resource Utilization](${resourceChartUri})\n\n`;
  }
  md += `- **Live CPU Allocation:** ${cpuUsage.toFixed(2)} Cores\n`;
  md += `- **Live RAM Working Set:** ${formatBytesText(memoryUsage)}\n`;
  if (dailyHistory.length > 0) {
    md += `- **Historical Peak CPU Usage:** ${maxDailyCpu.toFixed(2)} Cores\n`;
    md += `- **Historical Peak Memory Usage:** ${maxDailyMemMb} MB\n`;
  }
  if (resourceSpikes.length > 0) {
    md += `\n### Observed Resource Spikes\n`;
    for (const spike of resourceSpikes) {
      md += `- **${spike.resource}:** ${spike.message} (Baseline: ${spike.baseline}, Current: ${spike.current})\n`;
    }
  } else {
    md += `\n*No abnormal resource spikes observed against baseline.*\n`;
  }
  md += `\n`;

  md += `## 8. Strategic Recommendations & Action Items\n\n`;
  const recommendations = [];
  if (failingPods.length > 0) {
    recommendations.push(`Resolve active failing or crashlooping pods: ${failingPods.map(p => `\`${p.pod}\``).join(', ')}.`);
  }
  if (expiredCerts.length > 0) {
    recommendations.push(`**Urgent:** Replace expired TLS certificates immediately (${expiredCerts.map(c => `\`${c.name}\``).join(', ')}).`);
  }
  if (expiringCerts.filter(c => !c.isExpired).length > 0) {
    recommendations.push(`Renew TLS certificates expiring within 14 days (${expiringCerts.filter(c => !c.isExpired).map(c => `\`${c.name}\``).join(', ')}).`);
  }
  if (critVulns > 0) {
    recommendations.push(`Patch ${critVulns} Critical CVEs identified in container base images.`);
  }
  if (resourceSpikes.length > 0) {
    recommendations.push(`Investigate workload resource surges and adjust Kubernetes CPU/Memory requests/limits accordingly.`);
  }
  if (recommendations.length === 0) {
    recommendations.push(`All operational parameters are nominal. Continue daily Parquet cold storage archiving and automated weekly vulnerability scans.`);
    recommendations.push(`Review upcoming TLS certificate expiration dates at least 30 days in advance.`);
    recommendations.push(`Maintain regular cluster node patch cycles and backup routines.`);
  }

  for (let i = 0; i < recommendations.length; i++) {
    md += `${i + 1}. ${recommendations[i]}\n`;
  }
  md += `\n`;

  return {
    markdown: md,
    metadata: {
      quarter: currentQuarter,
      generatedAt: generatedIso,
      namespace,
      healthStatus,
      availabilityPercent,
      totalPods,
      failingPodsCount: failingPods.length,
      expiringCertsCount: expiringCerts.length,
      criticalVulnsCount: critVulns
    }
  };
}

/**
 * Generates an executive Quarterly Analytics and Service Usage Report in Markdown format.
 */
async function generateAnalyticsQuarterlyReport(data = {}) {
  const {
    namespace = 'default',
    quarter = null,
    summary = {},
    items = [],
    trends = {}
  } = data;

  const now = new Date();
  const currentQuarter = quarter || getQuarterName(now);
  const generatedIso = now.toISOString();

  const totalRequests = summary.totalRequests || items.reduce((acc, i) => acc + (i.request_count || 0), 0);
  const activeApps = summary.activeApps || Object.keys(summary.byAppType || {}).length;

  const dailyHistory = trends.dailyHistory || [];
  const topCollections = trends.topCollections || [];

  // STAC metrics
  let totalStacSearches = 0;
  let totalStacCreates = 0;
  let totalStacUpdates = 0;
  let totalStacDeletes = 0;
  let totalTitilerRenders = 0;
  let totalTipgQueries = 0;

  for (const day of dailyHistory) {
    if (day.stac) {
      totalStacSearches += (day.stac.searches || 0);
      totalStacCreates += (day.stac.creates || 0);
      totalStacUpdates += (day.stac.updates || 0);
      totalStacDeletes += (day.stac.deletes || 0);
    }
    if (day.titiler) {
      totalTitilerRenders += (day.titiler.renders || 0);
    }
    if (day.tipg) {
      totalTipgQueries += (day.tipg.queries || 0);
    }
  }

  // Also include today's live items
  for (const item of items) {
    if (item.app_type === 'eoapi-stac') {
      if (item.event_category === 'search') totalStacSearches += item.request_count || 0;
      else if (item.method === 'POST') totalStacCreates += item.request_count || 0;
      else if (item.method === 'PUT' || item.method === 'PATCH') totalStacUpdates += item.request_count || 0;
      else if (item.method === 'DELETE') totalStacDeletes += item.request_count || 0;
    } else if (item.app_type === 'eoapi-titiler') {
      totalTitilerRenders += item.request_count || 0;
    } else if (item.app_type === 'eoapi-tipg') {
      totalTipgQueries += item.request_count || 0;
    }
  }

  const totalStacMutations = totalStacCreates + totalStacUpdates + totalStacDeletes;

  // Generate Embedded Visual Charts (QuickChart.io base64)
  const appKeys = Object.keys(summary.byAppType || {});
  const [appTrafficChartUri, stacActivityChartUri] = await Promise.all([
    appKeys.length > 0 ? generateChartDataUri({
      type: 'doughnut',
      data: {
        labels: appKeys,
        datasets: [{
          data: appKeys.map(k => summary.byAppType[k]?.total_requests || 0),
          backgroundColor: ['#004170', '#00a3e0', '#10b981', '#f59e0b', '#8b5cf6']
        }]
      },
      options: {
        plugins: {
          title: { display: true, text: 'Requests by Application Service' },
          legend: { position: 'bottom' }
        }
      }
    }) : Promise.resolve(null),
    dailyHistory.length > 0 ? generateChartDataUri({
      type: 'bar',
      data: {
        labels: dailyHistory.slice(-25).map(d => d.date || d.label),
        datasets: [
          { label: 'Searches', data: dailyHistory.slice(-25).map(d => d.stac?.searches || 0), backgroundColor: '#0284c7' },
          { label: 'Mutations', data: dailyHistory.slice(-25).map(d => (d.stac?.creates || 0) + (d.stac?.updates || 0) + (d.stac?.deletes || 0)), backgroundColor: '#8b5cf6' }
        ]
      },
      options: {
        plugins: {
          title: { display: true, text: 'STAC Searches and Mutations Evolution' },
          legend: { position: 'bottom' }
        },
        scales: { x: { stacked: true }, y: { stacked: true } }
      }
    }) : Promise.resolve(null)
  ]);

  let md = '';
  md += `# GitArgo Workspace Analytics & Service Access Report\n\n`;
  md += `**Report Period:** ${currentQuarter}\n`;
  md += `**Generated:** ${generatedIso}\n`;
  md += `**Namespace / Workspace:** \`${namespace}\`\n`;
  md += `**Active Ingress Applications:** ${activeApps} Services\n\n`;
  md += `---\n\n`;

  md += `## 1. Executive Usage Summary\n\n`;
  md += `This report outlines workspace application traffic, STAC metadata collection access and mutations, dynamic raster tile rendering, and vector feature query volume aggregated from live telemetry and long-term S3 Parquet cold storage.\n\n`;

  md += `| Service Access Metric | Recorded Volume | Primary Ingress Protocol | Operational Activity |\n`;
  md += `| :--- | :--- | :--- | :--- |\n`;
  md += `| **Total Evaluated Requests** | **${totalRequests.toLocaleString()} requests** | HTTP / REST | ${totalRequests > 0 ? 'Active Workload Traffic' : 'Idle / Inactive'} |\n`;
  md += `| **STAC Catalog Searches** | ${totalStacSearches.toLocaleString()} queries | POST/GET /search | ${totalStacSearches > 0 ? 'Active Catalog Queries' : 'No Searches'} |\n`;
  md += `| **STAC Collection Mutations** | ${totalStacMutations.toLocaleString()} operations | POST / PUT / DELETE | ${totalStacMutations > 0 ? `${totalStacCreates} creates, ${totalStacUpdates} updates, ${totalStacDeletes} deletes` : 'Catalog Static'} |\n`;
  md += `| **Dynamic Raster Tile Renders** | ${totalTitilerRenders.toLocaleString()} renders | OGC / TiTiler | ${totalTitilerRenders > 0 ? 'Active Tile Engine' : 'Idle'} |\n`;
  md += `| **Vector Feature Queries** | ${totalTipgQueries.toLocaleString()} queries | OGC Features / TiPg | ${totalTipgQueries > 0 ? 'Active Vector Queries' : 'Idle'} |\n`;
  md += `| **Cold Parquet Historical Days** | ${dailyHistory.length} recorded partitions | S3 Hive Partitions | Cold Archive Enabled |\n\n`;

  md += `## 2. eoAPI Geospatial Suite Activity\n\n`;
  if (stacActivityChartUri) {
    md += `![STAC Activity Evolution](${stacActivityChartUri})\n\n`;
  }
  md += `### STAC Catalog Operations\n`;
  md += `- **New Collections Ingested (POST):** ${totalStacCreates}\n`;
  md += `- **Collection Updates (PUT/PATCH):** ${totalStacUpdates}\n`;
  md += `- **Collection Deletions (DELETE):** ${totalStacDeletes}\n`;
  md += `- **Catalog Item Searches:** ${totalStacSearches}\n\n`;

  if (topCollections.length > 0) {
    md += `### Most Accessed STAC Collections\n\n`;
    md += `| Collection Identifier | Total Requests | Access Share |\n`;
    md += `| :--- | :--- | :--- |\n`;
    const totalColAccess = topCollections.reduce((acc, c) => acc + c.count, 0) || 1;
    for (const c of topCollections.slice(0, 10)) {
      const share = ((c.count / totalColAccess) * 100).toFixed(1);
      md += `| \`${c.collection}\` | ${c.count.toLocaleString()} | ${share}% |\n`;
    }
    md += `\n`;
  }

  md += `## 3. Application Traffic Distribution\n\n`;
  if (appTrafficChartUri) {
    md += `![Application Traffic Distribution](${appTrafficChartUri})\n\n`;
  }
  const byAppType = summary.byAppType || {};
  if (Object.keys(byAppType).length > 0) {
    md += `| Application Service | Total Requests | Share of Traffic |\n`;
    md += `| :--- | :--- | :--- |\n`;
    for (const [app, stats] of Object.entries(byAppType)) {
      const share = totalRequests > 0 ? ((stats.total_requests / totalRequests) * 100).toFixed(1) : '0.0';
      md += `| \`${app}\` | ${stats.total_requests.toLocaleString()} | ${share}% |\n`;
    }
    md += `\n`;
  } else {
    md += `*No active ingress application requests detected in this workspace namespace during this quarter.*\n\n`;
  }

  // 4. S3 File Browser & Public Sharing
  const topFiles = trends.fileBrowser?.topFiles || [];
  const totalPresignedDownloads = trends.fileBrowser?.totalPresigned || 0;
  if (totalPresignedDownloads > 0 || topFiles.length > 0) {
    md += `## 4. S3 File Browser & Public Data Sharing (workspace-ui)\n\n`;
    md += `- **Total Presigned Downloads:** ${totalPresignedDownloads.toLocaleString()} file downloads\n`;
    md += `- **Unique Public Files Accessed:** ${topFiles.length} files\n\n`;
    if (topFiles.length > 0) {
      md += `| Public S3 File Key | Presigned Downloads |\n`;
      md += `| :--- | :--- |\n`;
      for (const f of topFiles.slice(0, 10)) {
        md += `| \`${f.key}\` | ${f.count.toLocaleString()} |\n`;
      }
      md += `\n`;
    }
  }

  md += `## 5. Recommendations for Service & Catalog Scaling\n\n`;
  if (totalRequests === 0) {
    md += `1. **Undeployed / Idle Namespace:** No active ingress services were detected in namespace \`${namespace}\`. Ensure services (e.g. STAC or TiTiler) are deployed if this workspace is intended to serve API requests.\n`;
    md += `2. **Ingress Routing:** Verify that Traefik IngressRoutes are configured with the matching namespace prefix.\n`;
  } else {
    if (totalStacSearches > 10000) {
      md += `1. **STAC Search Indexing:** High search query volume detected (${totalStacSearches.toLocaleString()}). Ensure database spatial/temporal indexes on \`items\` table in PostgreSQL are optimized.\n`;
    }
    if (totalTitilerRenders > 50000) {
      md += `2. **Raster Tile Caching:** Heavy dynamic tile rendering observed (${totalTitilerRenders.toLocaleString()}). Consider enabling CloudFront or Cloudflare CDN caching on \`/cog/tiles\` endpoints to reduce backend CPU and egress.\n`;
    }
    md += `3. **Parquet Cold Storage Retention:** Continue daily automated Hive-partition archiving to preserve analytical history across quarters.\n`;
  }
  md += `\n`;

  return {
    markdown: md,
    metadata: {
      quarter: currentQuarter,
      generatedAt: generatedIso,
      namespace,
      totalRequests,
      activeApps,
      stacSearches: totalStacSearches,
      stacMutations: totalStacMutations
    }
  };
}

module.exports = {
  formatUptimeText,
  formatBytesText,
  getQuarterName,
  generateQuarterlyReport,
  generateAnalyticsQuarterlyReport
};
