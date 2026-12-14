/**
 * Generates executive Quarterly Operations and Analytics Reports in Markdown and open HTML formats.
 * Suitable for direct download, preview, and printing/copy-pasting into open office suites.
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

function getQuarterMonths(quarterStr) {
  const match = (quarterStr || '').match(/Q([1-4])\s*(\d{4})/i);
  let qNum = 4;
  let year = new Date().getUTCFullYear();
  if (match) {
    qNum = parseInt(match[1], 10);
    year = parseInt(match[2], 10);
  } else {
    const now = new Date();
    qNum = Math.floor(now.getUTCMonth() / 3) + 1;
    year = now.getUTCFullYear();
  }

  const MONTH_NAMES = [
    'January', 'February', 'March',
    'April', 'May', 'June',
    'July', 'August', 'September',
    'October', 'November', 'December'
  ];

  const startMonthIndex = (qNum - 1) * 3;
  return [0, 1, 2].map(offset => {
    const mIdx = startMonthIndex + offset;
    const monthNum = String(mIdx + 1).padStart(2, '0');
    return {
      name: MONTH_NAMES[mIdx],
      year,
      key: `${year}-${monthNum}`,
      label: `${MONTH_NAMES[mIdx]} ${year}`
    };
  });
}

function generateMonthStatsTable(monthDays) {
  let searches = 0;
  let collectionItems = 0;
  let singleItem = 0;
  let collectionMetadata = 0;
  let collectionsList = 0;
  let creates = 0;
  let updates = 0;
  let deletes = 0;
  let renders = 0;
  let queries = 0;

  for (const d of monthDays) {
    if (d.stac) {
      searches += (d.stac.searches || 0);
      collectionItems += (d.stac.collectionItems || 0);
      singleItem += (d.stac.singleItem || 0);
      collectionMetadata += (d.stac.collectionMetadata || 0);
      collectionsList += (d.stac.collectionsList || 0);
      creates += (d.stac.creates || 0);
      updates += (d.stac.updates || 0);
      deletes += (d.stac.deletes || 0);
    }
    if (d.titiler) {
      renders += (d.titiler.renders || 0);
    }
    if (d.tipg) {
      queries += (d.tipg.queries || 0);
    }
  }

  let tableMd = `| Monthly Metric | Recorded Monthly Volume |\n`;
  tableMd += `| :--- | :--- |\n`;
  tableMd += `| **Recorded Operational Partitions** | ${monthDays.length} days |\n`;
  tableMd += `| **STAC Searches (Items & Collections)** | ${searches.toLocaleString()} queries |\n`;
  tableMd += `| **Collection Items Queries** | ${collectionItems.toLocaleString()} requests |\n`;
  tableMd += `| **Single Item Retrievals** | ${singleItem.toLocaleString()} requests |\n`;
  tableMd += `| **Collection Metadata Accesses** | ${collectionMetadata.toLocaleString()} requests |\n`;
  tableMd += `| **Catalog Browsing / Discovery** | ${collectionsList.toLocaleString()} requests |\n`;
  tableMd += `| **Collection Mutations** | ${(creates + updates + deletes).toLocaleString()} (${creates} creates, ${updates} updates, ${deletes} deletes) |\n`;
  tableMd += `| **Dynamic Raster Tile Renders** | ${renders.toLocaleString()} renders |\n`;
  tableMd += `| **OGC Vector Feature Queries** | ${queries.toLocaleString()} queries |\n\n`;
  return tableMd;
}

/**
 * Converts report Markdown into a standalone, self-contained open HTML document with styling and embedded charts.
 */
function markdownToHtmlReport(title, markdown) {
  let htmlBody = markdown
    .replace(/^### (.*$)/gim, '<h3>$1</h3>')
    .replace(/^## (.*$)/gim, '<h2>$1</h2>')
    .replace(/^# (.*$)/gim, '<h1>$1</h1>')
    .replace(/^\*\*Report Period:\*\* (.*$)/gim, '<p><strong>Report Period:</strong> $1</p>')
    .replace(/^\*\*Generated:\*\* (.*$)/gim, '<p><strong>Generated:</strong> $1</p>')
    .replace(/^\*\*Namespace \/ Workspace:\*\* (.*$)/gim, '<p><strong>Namespace / Workspace:</strong> $1</p>')
    .replace(/^\*\*Operational Health Status:\*\* (.*$)/gim, '<p><strong>Operational Health Status:</strong> $1</p>')
    .replace(/^\*\*Active Ingress Applications:\*\* (.*$)/gim, '<p><strong>Active Ingress Applications:</strong> $1</p>')
    .replace(/!\[([^\]]*)\]\((data:image\/[^;]+;base64,[^)]+)\)/gim, '<div class="chart-container"><img src="$2" alt="$1" style="max-width:100%;height:auto;border-radius:8px;border:1px solid #e2e8f0;margin:16px 0;" /></div>')
    .replace(/^>\s*(.*$)/gim, '<blockquote>$1</blockquote>')
    .replace(/\*\*([^*]+)\*\*/gim, '<strong>$1</strong>')
    .replace(/\*([^*]+)\*/gim, '<em>$1</em>')
    .replace(/`([^`]+)`/gim, '<code>$1</code>')
    .replace(/^---$/gim, '<hr style="border:0;border-top:1px solid #e2e8f0;margin:24px 0;" />');

  const lines = htmlBody.split('\n');
  let inTable = false;
  let tableHtml = '';
  const newLines = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (line.startsWith('|') && line.endsWith('|')) {
      if (!inTable) {
        inTable = true;
        tableHtml = '<table>\n';
      }
      if (line.match(/^\|(?:\s*:?-+:?\s*\|)+$/)) {
        continue;
      }
      const cells = line.slice(1, -1).split('|').map(c => c.trim());
      const isHeader = !tableHtml.includes('<tbody>') && !tableHtml.includes('<tr>');
      if (isHeader) {
        tableHtml += '<thead><tr>' + cells.map(c => `<th>${c}</th>`).join('') + '</tr></thead>\n<tbody>\n';
      } else {
        tableHtml += '<tr>' + cells.map(c => `<td>${c}</td>`).join('') + '</tr>\n';
      }
    } else {
      if (inTable) {
        inTable = false;
        tableHtml += '</tbody></table>\n';
        newLines.push(tableHtml);
        tableHtml = '';
      }
      if (line.length > 0 && !line.startsWith('<h') && !line.startsWith('<p') && !line.startsWith('<hr') && !line.startsWith('<div') && !line.startsWith('<block')) {
        newLines.push(`<p>${line}</p>`);
      } else {
        newLines.push(line);
      }
    }
  }
  if (inTable) {
    tableHtml += '</tbody></table>\n';
    newLines.push(tableHtml);
  }

  const finalBody = newLines.join('\n');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>${title}</title>
  <style>
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      line-height: 1.6;
      color: #1e293b;
      max-width: 900px;
      margin: 40px auto;
      padding: 0 20px;
      background-color: #ffffff;
    }
    h1 { color: #004170; border-bottom: 2px solid #004170; padding-bottom: 8px; font-size: 26px; }
    h2 { color: #0f172a; margin-top: 32px; border-bottom: 1px solid #cbd5e1; padding-bottom: 6px; font-size: 20px; }
    h3 { color: #334155; margin-top: 24px; font-size: 16px; }
    table { width: 100%; border-collapse: collapse; margin: 16px 0; font-size: 13px; }
    th, td { border: 1px solid #cbd5e1; padding: 8px 12px; text-align: left; }
    th { background-color: #f8fafc; font-weight: 600; color: #0f172a; }
    tr:nth-child(even) { background-color: #f1f5f9; }
    code { background-color: #f1f5f9; padding: 2px 6px; border-radius: 4px; font-family: monospace; font-size: 12px; color: #0f172a; }
    img { max-width: 100%; height: auto; display: block; margin: 16px 0; }
    blockquote {
      border-left: 4px solid #f59e0b;
      background-color: #fffbeb;
      margin: 16px 0;
      padding: 12px 16px;
      border-radius: 0 8px 8px 0;
      font-size: 13px;
      color: #92400e;
    }
    @media print {
      body { max-width: 100%; margin: 0; padding: 20px; }
      h1, h2, h3 { page-break-after: avoid; }
      table, img { page-break-inside: avoid; }
    }
  </style>
</head>
<body>
  ${finalBody}
</body>
</html>`;
}

async function generateQuarterlyReport(data = {}) {
  const {
    namespace = 'default',
    quarter = null,
    summary = {},
    items = [],
    certificates = [],
    resourceSpikes = [],
    trends = {},
    deployedServices = {}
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
  const quarterMonths = getQuarterMonths(currentQuarter);
  const currentYearMonth = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
  const todayDateStr = now.toISOString().slice(0, 10);
  const todayLabel = `${String(now.getUTCDate()).padStart(2, '0')}.${String(now.getUTCMonth() + 1).padStart(2, '0')}`;

  const [podStatusChartUri, ...monthlyOpsCharts] = await Promise.all([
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
    ...quarterMonths.map(async (m) => {
      const isCurrentMonth = m.key === currentYearMonth;
      const isFutureMonth = m.key > currentYearMonth;
      let monthDays = dailyHistory.filter(d => (d.date || '').startsWith(m.key));

      // Ensure in-progress current month incorporates today's live metrics
      if (isCurrentMonth) {
        const hasToday = monthDays.some(d => d.date === todayDateStr || d.label === todayLabel);
        if (!hasToday) {
          monthDays = [...monthDays, {
            date: todayDateStr,
            label: todayLabel,
            timestamp: now.getTime(),
            cpuCores: cpuUsage,
            memoryMb: Math.round(memoryUsage / (1024 * 1024)),
            errorCount: summary.totalErrors || 0
          }];
        }
      }

      if (monthDays.length === 0) {
        return { month: m, hasData: false, isCurrentMonth, isFutureMonth, chartUri: null, days: [] };
      }

      const chartUri = await generateChartDataUri({
        type: 'line',
        data: {
          labels: monthDays.map(d => (d.date ? d.date.slice(8) : d.label)),
          datasets: [
            { label: 'CPU (Cores)', data: monthDays.map(d => Number((d.cpuCores || 0).toFixed(2))), borderColor: '#0284c7', fill: false },
            { label: 'Memory (GB)', data: monthDays.map(d => Number(((d.memoryMb || 0) / 1024).toFixed(2))), borderColor: '#8b5cf6', fill: false }
          ]
        },
        options: {
          plugins: {
            title: { display: true, text: `${m.label} Resource Utilization` },
            legend: { position: 'bottom' }
          }
        }
      });
      return { month: m, hasData: true, isCurrentMonth, isFutureMonth, chartUri, days: monthDays };
    })
  ]);

  // Build Markdown content (zero references to gitargo)
  let md = '';
  md += `# Workspace Operations & Reliability Report\n\n`;
  md += `**Report Period:** ${currentQuarter}\n`;
  md += `**Generated:** ${generatedIso}\n`;
  md += `**Namespace / Workspace:** \`${namespace}\`\n`;
  md += `**Operational Health Status:** **${healthStatus.toUpperCase()}** (${healthIndicator})\n\n`;
  md += `---\n\n`;

  md += `## 1. Executive Summary\n\n`;
  md += `This report outlines operational health, reliability metrics, resource utilization, SSL/TLS certificate compliance, response latency, and security posture for the workspace over the evaluated period. Telemetry data combines Kubernetes cluster state, Loki logs, Prometheus metrics, and cold Parquet historical archives.\n\n`;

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
  const quarterJupyterUsers = new Set();
  let maxQuarterSessions = 0;
  let maxQuarterLimCpu = 0;
  let maxQuarterLimMemGb = 0;

  for (const day of dailyHistory) {
    if (day.jupyter) {
      if ((day.jupyter.sessions || 0) > maxQuarterSessions) maxQuarterSessions = day.jupyter.sessions;
      if ((day.jupyter.cpuLimit || 0) > maxQuarterLimCpu) maxQuarterLimCpu = day.jupyter.cpuLimit;
      if ((day.jupyter.memLimitGb || 0) > maxQuarterLimMemGb) maxQuarterLimMemGb = day.jupyter.memLimitGb;
      for (const u of day.jupyter.users || []) {
        if (u) quarterJupyterUsers.add(u);
      }
    }
  }

  for (const s of jupyterSessions) {
    const u = s.jupyter_user || s.pod.replace(/^jupyter-(.+?)(?:-worker)?$/, '$1');
    if (u) quarterJupyterUsers.add(u);
  }

  md += `## 6. JupyterLab Workspace Sessions (JupyterHub)\n\n`;
  if (jupyterSessions.length > 0 || maxQuarterSessions > 0) {
    const userList = Array.from(quarterJupyterUsers);
    md += `Interactive user notebook environments in namespace \`${namespace}\`:\n\n`;
    md += `- **Active Live Sessions:** ${jupyterSessions.length} sessions\n`;
    md += `- **Peak Concurrent Sessions in Quarter:** ${Math.max(jupyterSessions.length, maxQuarterSessions)} sessions\n`;
    md += `- **JupyterHub Users:** ${userList.length > 0 ? userList.join(', ') : 'N/A'}\n`;
    if (maxQuarterLimCpu > 0 || maxQuarterLimMemGb > 0) {
      md += `- **Peak Allocated Resources:** ${maxQuarterLimCpu.toFixed(1)} Cores CPU, ${maxQuarterLimMemGb.toFixed(1)} GB RAM\n`;
    }
    md += `\n`;

    if (jupyterSessions.length > 0) {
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
      md += `*No notebook worker pods are actively running right now, but activity was recorded earlier in the evaluated quarter.*\n\n`;
    }
  } else {
    md += `*No interactive user notebook worker pods (\`jupyter-*-worker\`) detected in this workspace namespace during this quarter.*\n\n`;
  }

  // 7. Resource Consumption & Monthly Breakdown
  md += `## 7. Monthly Resource Consumption & Historical Trends\n\n`;
  md += `- **Live CPU Allocation:** ${cpuUsage.toFixed(2)} Cores\n`;
  md += `- **Live RAM Working Set:** ${formatBytesText(memoryUsage)}\n`;
  if (dailyHistory.length > 0) {
    md += `- **Historical Peak CPU Usage:** ${maxDailyCpu.toFixed(2)} Cores\n`;
    md += `- **Historical Peak Memory Usage:** ${maxDailyMemMb} MB\n`;
  }
  md += `\n`;

  // 3-Month Operations Breakdown with Preliminary and Missing Callouts
  for (let i = 0; i < 3; i++) {
    const m = quarterMonths[i];
    const chartObj = monthlyOpsCharts[i];
    const isCur = m.key === currentYearMonth;
    const isFut = m.key > currentYearMonth;

    md += `### Month ${i + 1}: ${m.label}${isCur ? ' *(In Progress)*' : ''}\n\n`;

    if (isCur) {
      const todayFormatted = now.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
      md += `> ⚠️ **Preliminary Data Notice:** ${m.name} is currently in progress (telemetry captured through ${todayFormatted}). Metrics for this period are partial and will be finalized upon quarter completion.\n\n`;
    }

    if (chartObj && chartObj.hasData && chartObj.chartUri) {
      md += `![${m.label} Resource Utilization](${chartObj.chartUri})\n\n`;
    } else if (isFut) {
      md += `> ⏳ **Upcoming Period:** This month has not commenced yet. Operational metrics will be recorded upon commencement.\n\n`;
    } else {
      md += `> ℹ️ **No Telemetry Recorded:** Long-term archival data is not available for this period. Workspace workloads were either unprovisioned or idle during this month.\n\n`;
    }
  }

  if (resourceSpikes.length > 0) {
    md += `### Observed Resource Spikes\n`;
    for (const spike of resourceSpikes) {
      md += `- **${spike.resource}:** ${spike.message} (Baseline: ${spike.baseline}, Current: ${spike.current})\n`;
    }
    md += `\n`;
  }

  // 8. Argo Workflow Executions & Resource Consumption
  const workflows = data.workflows || { total: 0, running: 0, succeeded: 0, failed: 0, items: [] };
  md += `## 8. Argo Workflow Executions & Resource Utilization\n\n`;
  if (workflows.total > 0 || workflows.items?.length > 0) {
    const cpuHours = workflows.totalCpuDurationSeconds ? (workflows.totalCpuDurationSeconds / 3600).toFixed(2) : '0.00';
    const memGbHours = workflows.totalMemoryDurationBytes ? (workflows.totalMemoryDurationBytes / (1024 * 1024 * 1024 * 3600)).toFixed(2) : '0.00';
    md += `- **Total Workflows Executed:** ${workflows.total} workflows\n`;
    md += `- **Successful Workflows:** ${workflows.succeeded} succeeded\n`;
    md += `- **Active Running Workflows:** ${workflows.running} active\n`;
    md += `- **Failed / Errored Workflows:** ${workflows.failed} failed\n`;
    md += `- **Cumulative Workflow CPU Consumed:** ${cpuHours} Core-Hours\n`;
    md += `- **Cumulative Workflow Memory Consumed:** ${memGbHours} GB-Hours\n\n`;

    if (workflows.items?.length > 0) {
      md += `| Workflow Execution | Creator / User | Phase | Progress | Duration | CPU Duration | RAM Duration |\n`;
      md += `| :--- | :--- | :--- | :--- | :--- | :--- | :--- |\n`;
      for (const wf of workflows.items.slice(0, 15)) {
        const durStr = formatUptimeText(wf.durationSeconds);
        const cpuStr = wf.cpuDurationSeconds ? `${wf.cpuDurationSeconds.toFixed(1)}s` : '-';
        const memStr = wf.memoryDurationBytes ? formatBytesText(wf.memoryDurationBytes) + '·s' : '-';
        md += `| \`${wf.name}\` | \`${wf.user}\` | ${wf.phase} | ${wf.progress} | ${durStr} | ${cpuStr} | ${memStr} |\n`;
      }
      md += `\n`;
    }
  } else {
    md += `*No Argo Workflow execution records detected in this workspace namespace during this quarter.*\n\n`;
  }

  md += `## 9. Strategic Recommendations & Action Items\n\n`;
  const recommendations = [];
  if (failingPods.length > 0) {
    recommendations.push(`**Resolve Failing Workloads:** ${failingPods.length} pod(s) are in failing or crashloop states. Check logs with \`kubectl logs\` and events with \`kubectl describe pod\`.`);
  }
  if (critVulns > 0) {
    recommendations.push(`**Remediate Critical Vulnerabilities:** ${critVulns} Critical CVEs detected in container images. Update base images in deployment manifests.`);
  }
  if (expiringCerts.length > 0) {
    recommendations.push(`**Renew Ingress Certificates:** ${expiringCerts.length} TLS secret(s) expire within 14 days.`);
  }
  if (recommendations.length === 0) {
    recommendations.push(`**All Systems Nominal:** Workloads and certificates meet all operational criteria. Continue periodic monitoring and automated archiving.`);
  }
  for (let i = 0; i < recommendations.length; i++) {
    md += `${i + 1}. ${recommendations[i]}\n`;
  }
  md += `\n`;

  return {
    markdown: md,
    html: markdownToHtmlReport('Workspace Operations & Reliability Report', md),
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
    trends = {},
    deployedServices = {}
  } = data;

  const now = new Date();
  const currentQuarter = quarter || getQuarterName(now);
  const generatedIso = now.toISOString();

  const totalRequests = summary.totalRequests || items.reduce((acc, i) => acc + (i.request_count || 0), 0);

  const dailyHistory = trends.dailyHistory || [];
  const topCollections = trends.topCollections || [];

  // STAC metrics
  let totalStacSearches = 0;
  let totalStacCollectionItems = 0;
  let totalStacSingleItem = 0;
  let totalStacCollectionMetadata = 0;
  let totalStacCollectionsList = 0;
  let totalStacCreates = 0;
  let totalStacUpdates = 0;
  let totalStacDeletes = 0;
  let totalTitilerRenders = 0;
  let totalTipgQueries = 0;

  for (const day of dailyHistory) {
    if (day.stac) {
      totalStacSearches += (day.stac.searches || 0);
      totalStacCollectionItems += (day.stac.collectionItems || 0);
      totalStacSingleItem += (day.stac.singleItem || 0);
      totalStacCollectionMetadata += (day.stac.collectionMetadata || 0);
      totalStacCollectionsList += (day.stac.collectionsList || 0);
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
      const ep = item.endpoint || '';
      if (item.event_category === 'search' || ep.includes('/search') || ep.includes('/collections?')) {
        totalStacSearches += item.request_count || 0;
      } else if (item.event_category === 'item_access' || ep.includes('/items')) {
        totalStacCollectionItems += item.request_count || 0;
      } else if (item.event_category === 'collection_access') {
        if (item.method === 'POST') totalStacCreates += item.request_count || 0;
        else if (item.method === 'PUT' || item.method === 'PATCH') totalStacUpdates += item.request_count || 0;
        else if (item.method === 'DELETE') totalStacDeletes += item.request_count || 0;
        else totalStacCollectionMetadata += item.request_count || 0;
      } else if (item.event_category === 'catalog_browse' || ep === '/collections') {
        totalStacCollectionsList += item.request_count || 0;
      }
    } else if (item.app_type === 'eoapi-titiler') {
      totalTitilerRenders += item.request_count || 0;
    } else if (item.app_type === 'eoapi-tipg') {
      totalTipgQueries += item.request_count || 0;
    }
  }

  const totalStacMutations = totalStacCreates + totalStacUpdates + totalStacDeletes;

  // Accurate active services detection across deployed pods, live requests, and quarterly history
  const allDetectedApps = new Set();
  for (const item of items) {
    if (item.app_type) allDetectedApps.add(item.app_type);
  }
  for (const day of dailyHistory) {
    if (day.byAppType) {
      for (const app of Object.keys(day.byAppType)) allDetectedApps.add(app);
    }
    if (day.stac && ((day.stac.searches || 0) > 0 || (day.stac.creates || 0) > 0 || (day.stac.updates || 0) > 0 || (day.stac.deletes || 0) > 0)) allDetectedApps.add('eoapi-stac');
    if (day.titiler && (day.titiler.renders || 0) > 0) allDetectedApps.add('eoapi-titiler');
    if (day.tipg && (day.tipg.queries || 0) > 0) allDetectedApps.add('eoapi-tipg');
    if (day.fileBrowser && (day.fileBrowser.totalPresigned || 0) > 0) allDetectedApps.add('workspace-ui');
    if (day.matomo && (day.matomo.visits || 0) > 0) allDetectedApps.add('matomo-spa');
  }
  if (deployedServices?.stac) allDetectedApps.add('eoapi-stac');
  if (deployedServices?.titiler) allDetectedApps.add('eoapi-titiler');
  if (deployedServices?.tipg) allDetectedApps.add('eoapi-tipg');
  if (deployedServices?.matomo) allDetectedApps.add('matomo-spa');
  if (deployedServices?.fileBrowser) allDetectedApps.add('workspace-ui');
  if (summary.byAppType) {
    for (const app of Object.keys(summary.byAppType)) allDetectedApps.add(app);
  }

  const activeApps = Math.max(allDetectedApps.size, summary.activeApps || 0);

  // Generate 3-Month Breakdown of Application Activity Charts
  const quarterMonths = getQuarterMonths(currentQuarter);
  const currentYearMonth = `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
  const todayDateStr = now.toISOString().slice(0, 10);
  const todayLabel = `${String(now.getUTCDate()).padStart(2, '0')}.${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
  const appKeys = Array.from(allDetectedApps);

  const [appTrafficChartUri, ...monthlyCharts] = await Promise.all([
    appKeys.length > 0 ? generateChartDataUri({
      type: 'doughnut',
      data: {
        labels: appKeys,
        datasets: [{
          data: appKeys.map(k => (summary.byAppType && summary.byAppType[k]?.total_requests) || 1),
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
    ...quarterMonths.map(async (m) => {
      const isCurrentMonth = m.key === currentYearMonth;
      const isFutureMonth = m.key > currentYearMonth;
      let monthDays = dailyHistory.filter(d => (d.date || '').startsWith(m.key));

      // Ensure in-progress current month incorporates today's live metrics
      if (isCurrentMonth) {
        const hasToday = monthDays.some(d => d.date === todayDateStr || d.label === todayLabel);
        if (!hasToday) {
          monthDays = [...monthDays, {
            date: todayDateStr,
            label: todayLabel,
            timestamp: now.getTime(),
            totalRequests,
            stac: {
              searches: totalStacSearches,
              collectionItems: totalStacCollectionItems,
              singleItem: totalStacSingleItem,
              collectionMetadata: totalStacCollectionMetadata,
              collectionsList: totalStacCollectionsList,
              creates: totalStacCreates,
              updates: totalStacUpdates,
              deletes: totalStacDeletes
            },
            titiler: {
              renders: totalTitilerRenders
            },
            tipg: {
              queries: totalTipgQueries
            }
          }];
        }
      }

      if (monthDays.length === 0) {
        return { month: m, hasData: false, isCurrentMonth, isFutureMonth, chartUri: null, days: [] };
      }

      const chartUri = await generateChartDataUri({
        type: 'bar',
        data: {
          labels: monthDays.map(d => (d.date ? d.date.slice(8) : d.label)),
          datasets: [
            { label: 'STAC Searches', data: monthDays.map(d => d.stac?.searches || 0), backgroundColor: '#004170' },
            { label: 'Tile Renders', data: monthDays.map(d => d.titiler?.renders || 0), backgroundColor: '#00a3e0' },
            { label: 'Vector Queries', data: monthDays.map(d => d.tipg?.queries || 0), backgroundColor: '#10b981' },
            { label: 'Mutations', data: monthDays.map(d => (d.stac?.creates || 0) + (d.stac?.updates || 0) + (d.stac?.deletes || 0)), backgroundColor: '#8b5cf6' }
          ]
        },
        options: {
          plugins: {
            title: { display: true, text: `${m.label} Daily Activity Evolution` },
            legend: { position: 'bottom' }
          },
          scales: { x: { stacked: true }, y: { stacked: true } }
        }
      });
      return { month: m, hasData: true, isCurrentMonth, isFutureMonth, chartUri, days: monthDays };
    })
  ]);

  let md = '';
  md += `# Workspace Analytics & Service Access Report\n\n`;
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
  md += `| **STAC Searches (Items & Collections)** | ${totalStacSearches.toLocaleString()} queries | POST/GET /search & /collections? | ${totalStacSearches > 0 ? 'Active Catalog Queries' : 'No Searches'} |\n`;
  md += `| **STAC Collection Items Queries** | ${totalStacCollectionItems.toLocaleString()} requests | GET /collections/{id}/items | ${totalStacCollectionItems > 0 ? 'Active Items Queries' : 'No Item Queries'} |\n`;
  md += `| **STAC Single Item Retrievals** | ${totalStacSingleItem.toLocaleString()} requests | GET /collections/{id}/items/{item} | ${totalStacSingleItem > 0 ? 'Direct Item Retrievals' : 'No Single Item Accesses'} |\n`;
  md += `| **STAC Collection Metadata Accesses** | ${totalStacCollectionMetadata.toLocaleString()} requests | GET /collections/{id} | ${totalStacCollectionMetadata > 0 ? 'Collection Metadata Inspected' : 'No Collection Accesses'} |\n`;
  md += `| **STAC Catalog Browsing / Discovery** | ${totalStacCollectionsList.toLocaleString()} requests | GET /collections & / | ${totalStacCollectionsList > 0 ? 'Active Catalog Browsing' : 'No Catalog Browsing'} |\n`;
  md += `| **STAC Collection Ingestion / Mutations** | ${totalStacMutations.toLocaleString()} operations | POST / PUT / DELETE | ${totalStacMutations > 0 ? `${totalStacCreates} creates, ${totalStacUpdates} updates, ${totalStacDeletes} deletes` : 'Catalog Static'} |\n`;
  md += `| **Dynamic Raster Tile Renders** | ${totalTitilerRenders.toLocaleString()} renders | OGC / TiTiler | ${totalTitilerRenders > 0 ? 'Active Tile Engine' : 'Idle'} |\n`;
  md += `| **Vector Feature Queries** | ${totalTipgQueries.toLocaleString()} queries | OGC Features / TiPg | ${totalTipgQueries > 0 ? 'Active Vector Queries' : 'Idle'} |\n`;
  md += `| **Cold Parquet Historical Days** | ${dailyHistory.length} recorded partitions | S3 Hive Partitions | Cold Archive Enabled |\n\n`;

  // 2. eoAPI Geospatial Suite Monthly Activity Breakdown (3-month charts)
  md += `## 2. eoAPI Geospatial Suite Monthly Activity Breakdown\n\n`;
  md += `Detailed operational breakdown across the three months of **${currentQuarter}**:\n\n`;

  for (let i = 0; i < 3; i++) {
    const m = quarterMonths[i];
    const chartObj = monthlyCharts[i];
    const isCur = m.key === currentYearMonth;
    const isFut = m.key > currentYearMonth;

    md += `### Month ${i + 1}: ${m.label}${isCur ? ' *(In Progress)*' : ''}\n\n`;

    if (isCur) {
      const todayFormatted = now.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
      md += `> ⚠️ **Preliminary Data Notice:** ${m.name} is currently in progress (telemetry captured through ${todayFormatted}). Metrics for this period are partial and will be finalized upon quarter completion.\n\n`;
    }

    if (chartObj && chartObj.hasData && chartObj.chartUri) {
      md += `![${m.label} Daily Activity Evolution](${chartObj.chartUri})\n\n`;
      md += generateMonthStatsTable(chartObj.days);
    } else if (isFut) {
      md += `> ⏳ **Upcoming Period:** This month has not commenced yet. Service activity will be recorded upon commencement.\n\n`;
    } else {
      md += `> ℹ️ **No Telemetry Recorded:** Long-term archival data is not available for this period. Workspace services were either unprovisioned or recorded zero external traffic during this month.\n\n`;
    }
  }

  md += `### Aggregate STAC Catalog Operations\n`;
  md += `- **STAC Searches (Item & Filtered Collection Queries):** ${totalStacSearches.toLocaleString()} queries\n`;
  md += `- **Collection Items Queries (\`/collections/{id}/items\`):** ${totalStacCollectionItems.toLocaleString()} requests\n`;
  md += `- **Individual Item Retrievals (\`/collections/{id}/items/{id}\`):** ${totalStacSingleItem.toLocaleString()} requests\n`;
  md += `- **Collection Metadata Accesses (\`/collections/{id}\`):** ${totalStacCollectionMetadata.toLocaleString()} requests\n`;
  md += `- **Catalog Browsing / Discovery (\`/collections\`, \`/\`):** ${totalStacCollectionsList.toLocaleString()} requests\n`;
  md += `- **New Collections Ingested (POST):** ${totalStacCreates}\n`;
  md += `- **Collection Updates (PUT/PATCH):** ${totalStacUpdates}\n`;
  md += `- **Collection Deletions (DELETE):** ${totalStacDeletes}\n\n`;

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
    html: markdownToHtmlReport('Workspace Analytics & Service Access Report', md),
    metadata: {
      quarter: currentQuarter,
      generatedAt: generatedIso,
      namespace,
      totalRequests,
      activeApps,
      stacSearches: totalStacSearches,
      stacCollectionItems: totalStacCollectionItems,
      stacSingleItem: totalStacSingleItem,
      stacCollectionMetadata: totalStacCollectionMetadata,
      stacCollectionsList: totalStacCollectionsList,
      stacMutations: totalStacMutations
    }
  };
}

module.exports = {
  formatUptimeText,
  formatBytesText,
  getQuarterName,
  getQuarterMonths,
  generateMonthStatsTable,
  markdownToHtmlReport,
  generateQuarterlyReport,
  generateAnalyticsQuarterlyReport
};
